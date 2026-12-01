/**
 * Workspace Audit Log Tests
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import Fastify from 'fastify';

vi.mock('../src/auth/middleware.js', () => ({
  authenticate: async (request: { user?: { id: string; email: string; role: string } }) => {
    request.user = { id: 'test-user-id', email: 'operator@example.com', role: 'user' };
  },
}));

const mockQuery = vi.fn();
const mockPoolQuery = vi.fn();
vi.mock('../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  pool: {
    query: (...args: unknown[]) => mockPoolQuery(...args),
  },
}));

import { auditLogsRoutes } from '../src/routes/audit-logs.js';
import { recordAuditLog } from '../src/lib/audit.js';

describe('recordAuditLog', () => {
  beforeEach(() => {
    mockPoolQuery.mockReset();
  });

  it('inserts an audit log row via pool.query', async () => {
    mockPoolQuery.mockResolvedValueOnce({ rows: [] });
    const fakeReq = {
      user: { id: 'u-1', email: 'ops@example.com', role: 'user' },
      headers: { 'x-org-id': 'org-1' },
      query: {},
      ip: '10.0.0.1',
    } as unknown as FastifyRequest;

    await recordAuditLog(fakeReq, {
      action: 'run.abort_all',
      resourceType: 'run',
      metadata: { abortedCount: 5 },
    });

    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockPoolQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO audit_logs');
    expect(params[1]).toBe('u-1');
    expect(params[2]).toBe('ops@example.com');
    expect(params[3]).toBe('org-1');
    expect(params[4]).toBe('run.abort_all');
    expect(params[5]).toBe('run');
    expect(params[7]).toBe(JSON.stringify({ abortedCount: 5 }));
  });

  it('swallows DB write errors so callers never fail', async () => {
    mockPoolQuery.mockRejectedValueOnce(new Error('db unavailable'));
    const warn = vi.fn();
    const fakeReq = {
      user: { id: 'u-1', email: 'ops@example.com', role: 'user' },
      headers: {},
      query: {},
      ip: '127.0.0.1',
      log: { warn },
    } as unknown as FastifyRequest;

    await expect(
      recordAuditLog(fakeReq, { action: 'actor.delete', resourceType: 'actor', resourceId: 'a-1' })
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('GET /v2/audit-logs', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify();
    app.register(auditLogsRoutes, { prefix: '/v2' });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('lists audit log entries scoped to active workspace with filters', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'log-1',
            user_id: 'test-user-id',
            user_email: 'operator@example.com',
            org_id: null,
            action: 'run.abort_all',
            resource_type: 'run',
            resource_id: null,
            metadata: { abortedCount: 3 },
            ip_address: '127.0.0.1',
            created_at: new Date('2026-12-01T01:00:00Z'),
          },
        ],
      });

    const res = await app.inject({
      method: 'GET',
      url: '/v2/audit-logs?action=run.abort_all&resourceType=run&limit=25',
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.data.total).toBe(1);
    expect(body.data.items[0]).toMatchObject({
      id: 'log-1',
      action: 'run.abort_all',
      resourceType: 'run',
      metadata: { abortedCount: 3 },
    });
    const params = mockQuery.mock.calls[0]?.[1] as unknown[];
    expect(params).toEqual(['test-user-id', 'run.abort_all', 'run']);
  });
});
