'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, ScrollText, Search, X } from 'lucide-react';
import { Pagination } from '@/components/pagination';
import { listAuditLogs, type AuditLogEntry } from '@/lib/api';
import { PAGE_SIZE } from '@/lib/constants';
import { usePageParam } from '@/lib/use-page-param';
import { cn } from '@/lib/utils';

const RESOURCE_TYPES = [
  { value: '', label: 'All resources' },
  { value: 'run', label: 'Runs' },
  { value: 'actor', label: 'Actors' },
  { value: 'task', label: 'Tasks' },
  { value: 'schedule', label: 'Schedules' },
  { value: 'webhook', label: 'Webhooks' },
  { value: 'organization', label: 'Teams / Orgs' },
  { value: 'member', label: 'Members' },
] as const;

function AuditLogsContent() {
  const { offset, setOffset, query, setQuery } = usePageParam();
  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [resourceType, setResourceType] = useState('');
  const [searchDraft, setSearchDraft] = useState(query);

  useEffect(() => {
    setSearchDraft(query);
  }, [query]);

  const load = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      try {
        const page = await listAuditLogs({
          offset,
          limit: PAGE_SIZE,
          q: query || undefined,
          resourceType: resourceType || undefined,
        });
        setItems(page.items);
        setTotal(page.total);
      } catch (err) {
        console.error('Failed to load audit logs', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [offset, query, resourceType]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-border">
        <div>
          <p className="eyebrow mb-2">WORKSPACE · AUDIT LOG</p>
          <h1 className="text-[28px] leading-none font-medium tracking-tight">Audit Log</h1>
          <p className="text-muted-foreground mt-2 text-[13px]">
            Immutable activity trail of mutating operations in the active workspace.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          className="h-8 px-3 inline-flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider border border-border text-muted-foreground hover:text-foreground hover:border-signal/40 rounded-sm disabled:opacity-50"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} /> refresh
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(searchDraft);
          }}
          className="relative flex-1 min-w-[220px] max-w-sm"
        >
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search action, user email, or resource ID…"
            className="w-full h-8 pl-8 pr-8 bg-input border border-border rounded-sm text-[12px] font-mono text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-signal/60"
          />
          {searchDraft && (
            <button
              type="button"
              onClick={() => {
                setSearchDraft('');
                setQuery('');
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        <select
          value={resourceType}
          onChange={(e) => {
            setResourceType(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter by resource type"
          className="h-8 px-2.5 bg-input border border-border rounded-sm text-[12px] font-mono text-foreground focus:outline-none focus:border-signal/60"
        >
          {RESOURCE_TYPES.map((rt) => (
            <option key={rt.value} value={rt.value}>
              {rt.label}
            </option>
          ))}
        </select>

        <span className="ml-auto font-mono text-[11px] text-muted-foreground tnum">
          {total.toLocaleString()} {total === 1 ? 'event' : 'events'}
        </span>
      </div>

      {loading ? (
        <div className="grid place-items-center py-24">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <div className="panel grid-bg p-16 text-center">
          <ScrollText className="h-6 w-6 text-muted-foreground/40 mx-auto mb-3" />
          <p className="font-mono text-[11px] tracking-wider text-muted-foreground">
            [ NO AUDIT EVENTS ]
          </p>
          <p className="text-[13px] text-muted-foreground mt-2">
            Mutating actions such as aborting runs, editing actors, managing tasks, or updating team
            members will appear here.
          </p>
        </div>
      ) : (
        <>
          <div className="panel overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left font-mono text-[10px] tracking-widest text-muted-foreground uppercase border-b border-border">
                  <th className="px-4 py-2.5 font-normal">Time</th>
                  <th className="px-4 py-2.5 font-normal">User</th>
                  <th className="px-4 py-2.5 font-normal">Action</th>
                  <th className="px-4 py-2.5 font-normal">Resource</th>
                  <th className="px-4 py-2.5 font-normal">Details</th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-border/60 last:border-0 hover:bg-secondary/40 transition-colors align-top"
                  >
                    <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground tnum whitespace-nowrap">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-foreground whitespace-nowrap">
                      {entry.userEmail || entry.userId?.slice(0, 12) || 'system'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <ActionBadge action={entry.action} />
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                      <span className="text-foreground">{entry.resourceType}</span>
                      {entry.resourceId && (
                        <span className="text-muted-foreground">
                          {' '}
                          · {entry.resourceId.slice(0, 14)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground max-w-[360px] truncate">
                      {formatMetadata(entry.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination total={total} offset={offset} limit={PAGE_SIZE} onChange={setOffset} />
        </>
      )}
    </div>
  );
}

function ActionBadge({ action }: { action: string }) {
  const isDestructive =
    action.includes('delete') || action.includes('abort') || action.includes('remove');
  const isCreate = action.includes('create') || action.includes('add') || action.includes('run');

  return (
    <span
      className={cn(
        'inline-block font-mono text-[10px] tracking-wider px-1.5 py-0.5 rounded-sm border',
        isDestructive
          ? 'border-fail/40 bg-fail/10 text-fail'
          : isCreate
            ? 'border-ok/40 bg-ok/10 text-ok'
            : 'border-signal/40 bg-signal/10 text-signal'
      )}
    >
      {action}
    </span>
  );
}

function formatMetadata(meta: Record<string, unknown> | null): string {
  if (!meta) return '—';
  const entries = Object.entries(meta).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return '—';
  return entries
    .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}

export default function AuditLogsPage() {
  return (
    <Suspense
      fallback={
        <div className="grid place-items-center py-24">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <AuditLogsContent />
    </Suspense>
  );
}
