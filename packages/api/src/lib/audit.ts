/**
 * Workspace Audit Log writer.
 *
 * Records operator and member mutating actions (abort-all, actor lifecycle,
 * task execution, team membership changes, API key management, etc.) into the
 * `audit_logs` table.
 *
 * Best-effort: audit logging must never fail or block the primary API mutation.
 */

import type { FastifyRequest } from 'fastify';
import { nanoid } from 'nanoid';
import * as db from '../db/index.js';

export interface AuditLogInput {
  action: string;
  resourceType: string;
  resourceId?: string | null;
  orgId?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Resolve orgId from explicit input or request header/query fallback.
 */
function resolveAuditOrgId(request: FastifyRequest, explicitOrgId?: string | null): string | null {
  if (explicitOrgId !== undefined) return explicitOrgId;
  const raw =
    (request.headers['x-org-id'] as string | undefined) ||
    ((request.query as Record<string, unknown> | undefined)?.orgId as string | undefined) ||
    '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'personal' || trimmed === 'null' || trimmed === 'undefined') {
    return null;
  }
  return trimmed;
}

/**
 * Safely retrieve `db.pool` without failing under Vitest partial module mocks
 * that only mock `{ query }`.
 */
function getAuditPool(): typeof db.pool | null {
  try {
    const candidate = db.pool;
    if (candidate && typeof candidate.query === 'function') {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Persist an audit log event. Safe to await or fire-and-forget; never throws.
 */
export async function recordAuditLog(
  request: FastifyRequest,
  input: AuditLogInput
): Promise<void> {
  const pool = getAuditPool();
  if (!pool) return;

  const userId = request.user?.id ?? null;
  const userEmail = request.user?.email || null;
  const orgId = resolveAuditOrgId(request, input.orgId);
  const ipAddress = request.ip || null;

  try {
    await pool.query(
      `INSERT INTO audit_logs (id, user_id, user_email, org_id, action, resource_type, resource_id, metadata, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        nanoid(),
        userId,
        userEmail,
        orgId,
        input.action,
        input.resourceType,
        input.resourceId ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
        ipAddress,
      ]
    );
  } catch (err) {
    request.log?.warn?.(
      { err, action: input.action, resourceType: input.resourceType },
      'Failed to record audit log'
    );
  }
}
