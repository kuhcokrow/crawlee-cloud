/**
 * Audit Log routes - Workspace-scoped activity trail for operators & teams.
 */

import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { query } from '../db/index.js';
import { authenticate } from '../auth/middleware.js';
import { getRequestWorkspace, buildWorkspaceWhere } from '../auth/workspace.js';
import { appendSearchCondition } from '../db/search.js';

interface AuditLogRow {
  id: string;
  user_id: string | null;
  user_email: string | null;
  org_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: Date;
}

const ListAuditLogsQuerySchema = z.object({
  action: z.string().min(1).max(100).optional(),
  resourceType: z.string().min(1).max(64).optional(),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

export const auditLogsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);

  /**
   * GET /v2/audit-logs - List audit log entries for the active workspace (personal or team).
   */
  fastify.get('/audit-logs', async (request) => {
    const q = ListAuditLogsQuerySchema.parse(request.query);
    const limit = q.limit ?? 50;
    const offset = q.offset ?? 0;

    const ws = await getRequestWorkspace(request);
    const params: unknown[] = [];
    const wsWhere = buildWorkspaceWhere(ws, request.user!.id, params);
    const where: string[] = [wsWhere];

    if (q.action) {
      params.push(q.action);
      where.push(`action = $${params.length}`);
    }
    if (q.resourceType) {
      params.push(q.resourceType);
      where.push(`resource_type = $${params.length}`);
    }

    let whereSql = where.join(' AND ');
    if (q.q) {
      whereSql = appendSearchCondition(whereSql, params, q.q, [
        'action',
        'resource_type',
        'resource_id',
        'user_email',
      ]);
    }

    const [countResult, pageResult] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM audit_logs WHERE ${whereSql}`,
        params
      ),
      query<AuditLogRow>(
        `SELECT * FROM audit_logs
         WHERE ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      ),
    ]);

    const total = parseInt(countResult.rows[0]?.total ?? '0', 10);

    return {
      data: {
        total,
        count: pageResult.rows.length,
        offset,
        limit,
        items: pageResult.rows.map(formatAuditLog),
      },
    };
  });
};

function formatAuditLog(row: AuditLogRow) {
  return {
    id: row.id,
    userId: row.user_id,
    userEmail: row.user_email,
    orgId: row.org_id,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    metadata: row.metadata ?? null,
    ipAddress: row.ip_address,
    createdAt: row.created_at,
  };
}
