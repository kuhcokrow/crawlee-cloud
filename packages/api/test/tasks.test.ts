/**
 * Actor Tasks Routes Tests
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';

vi.mock('../src/auth/middleware.js', () => ({
  authenticate: async (request: { user?: { id: string; email: string; role: string } }) => {
    request.user = { id: 'test-user-id', email: 'test@example.com', role: 'user' };
  },
}));

const mockQuery = vi.fn();
vi.mock('../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

const mockPutKVRecord = vi.fn().mockResolvedValue(undefined);
vi.mock('../src/storage/s3.js', () => ({
  putKVRecord: (...args: unknown[]) => mockPutKVRecord(...args),
}));

const mockPublish = vi.fn().mockResolvedValue(1);
const mockRedisSet = vi.fn().mockResolvedValue('OK');
vi.mock('../src/storage/redis.js', () => ({
  redis: {
    publish: (...args: unknown[]) => mockPublish(...args),
    set: (...args: unknown[]) => mockRedisSet(...args),
  },
}));

import { tasksRoutes, mergeTaskInput } from '../src/routes/tasks.js';

const createTaskRow = (overrides = {}) => ({
  id: 'task-1',
  user_id: 'test-user-id',
  org_id: null,
  actor_id: 'actor-1',
  actor_name: 'price-scraper',
  actor_title: 'Price Scraper',
  name: 'shopee-daily',
  title: 'Shopee Daily Crawl',
  description: 'Daily prices',
  input: { store: 'shopee', maxPages: 10 },
  options: { timeoutSecs: 1800, memoryMbytes: 2048 },
  created_at: new Date('2026-12-01T00:00:00Z'),
  modified_at: new Date('2026-12-01T00:00:00Z'),
  ...overrides,
});

describe('mergeTaskInput', () => {
  it('merges plain objects with runtime overrides winning', () => {
    expect(mergeTaskInput({ a: 1, b: 2 }, { b: 9, c: 3 })).toEqual({ a: 1, b: 9, c: 3 });
  });

  it('returns saved input when override is undefined', () => {
    expect(mergeTaskInput({ a: 1 }, undefined)).toEqual({ a: 1 });
  });

  it('replaces non-object values cleanly', () => {
    expect(mergeTaskInput({ a: 1 }, [1, 2])).toEqual([1, 2]);
  });
});

describe('Actor Tasks Routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify();
    app.register(tasksRoutes, { prefix: '/v2' });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    mockQuery.mockReset();
    mockPutKVRecord.mockClear();
    mockPublish.mockClear();
    mockRedisSet.mockClear();
  });

  it('GET /v2/actor-tasks lists workspace tasks with pagination', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({ rows: [createTaskRow()] });

    const res = await app.inject({ method: 'GET', url: '/v2/actor-tasks?actorId=actor-1' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.data.total).toBe(1);
    expect(body.data.items[0]).toMatchObject({
      id: 'task-1',
      name: 'shopee-daily',
      actId: 'actor-1',
      actorName: 'price-scraper',
    });
  });

  it('POST /v2/actor-tasks creates a saved task preset', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'actor-1',
            name: 'price-scraper',
            title: 'Price Scraper',
            org_id: null,
            priority: false,
            default_run_options: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [createTaskRow()] });

    const res = await app.inject({
      method: 'POST',
      url: '/v2/actor-tasks',
      payload: {
        actId: 'actor-1',
        name: 'shopee-daily',
        title: 'Shopee Daily Crawl',
        input: { store: 'shopee', maxPages: 10 },
        options: { timeoutSecs: 1800, memoryMbytes: 2048 },
      },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.data.name).toBe('shopee-daily');
    expect(body.data.options).toEqual({ timeoutSecs: 1800, memoryMbytes: 2048 });
  });

  it('POST /v2/actor-tasks returns 404 when actor does not exist', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const res = await app.inject({
      method: 'POST',
      url: '/v2/actor-tasks',
      payload: { actId: 'missing', name: 'my-task' },
    });

    expect(res.statusCode).toBe(404);
  });

  it('PUT /v2/actor-tasks/:taskId updates saved input and options', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [createTaskRow({ input: { store: 'tokopedia' } })],
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/v2/actor-tasks/task-1',
      payload: { input: { store: 'tokopedia' } },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).data.input).toEqual({ store: 'tokopedia' });
  });

  it('DELETE /v2/actor-tasks/:taskId deletes a task (204)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'task-1', name: 'shopee-daily', org_id: null }] });

    const res = await app.inject({ method: 'DELETE', url: '/v2/actor-tasks/task-1' });
    expect(res.statusCode).toBe(204);
  });

  it('POST /v2/actor-tasks/:taskId/runs executes task with merged input + options', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [createTaskRow()] }) // task lookup
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'actor-1',
            name: 'price-scraper',
            title: 'Price Scraper',
            org_id: null,
            priority: false,
            default_run_options: { timeoutSecs: 3600, memoryMbytes: 1024 },
          },
        ],
      }) // actor lookup
      .mockResolvedValueOnce({ rows: [] }) // INSERT dataset
      .mockResolvedValueOnce({ rows: [] }) // INSERT kv store
      .mockResolvedValueOnce({ rows: [] }) // INSERT request queue
      .mockResolvedValueOnce({ rows: [{ build_id: 'b-1', version_number: '1.0.0' }] }) // build lookup
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'run-from-task',
            actor_id: 'actor-1',
            status: 'READY',
            started_at: null,
            default_dataset_id: 'ds-1',
            default_key_value_store_id: 'kv-1',
            default_request_queue_id: 'rq-1',
            timeout_secs: 1800,
            memory_mbytes: 4096,
            created_at: new Date(),
          },
        ],
      }); // INSERT run

    const res = await app.inject({
      method: 'POST',
      url: '/v2/actor-tasks/task-1/runs',
      payload: {
        input: { maxPages: 25 },
        memory: 4096,
      },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.data.actorTaskId).toBe('task-1');
    expect(body.data.options).toEqual({ timeoutSecs: 1800, memoryMbytes: 4096 });
    expect(mockPutKVRecord).toHaveBeenCalledWith(
      expect.any(String),
      'INPUT',
      JSON.stringify({ store: 'shopee', maxPages: 25 }),
      'application/json'
    );
    expect(mockPublish).toHaveBeenCalledWith('run:new', expect.any(String));
  });
});
