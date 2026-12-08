'use client';

import { formatDateTime } from '@/lib/timezone';
import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Code2,
  Database,
  Download,
  Eye,
  FileJson,
  Loader2,
  Table2,
  Trash2,
} from 'lucide-react';
import { AppLink } from '@/components/app-link';
import {
  downloadDatasetItems,
  RowInspectorDrawer,
  type DatasetExportFormat,
} from '@/components/dataset-inspector';
import { CopyButton } from '@/components/ui/copy-button';
import { TableSkeleton } from '@/components/ui/skeleton';
import { prefixPath } from '@/lib/path-prefix';
import { useConfirm } from '@/components/ui/confirm';
import { useToast } from '@/components/ui/toast';
import {
  deleteDataset,
  downloadAsBlob,
  findProducingRun,
  getActor,
  getDataset,
  getDatasetItems,
  type Actor,
  type Dataset,
  type Run,
} from '@/lib/api';
import { cn } from '@/lib/utils';

function fmtCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return '';
}

function DatasetDetailContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const id = params.id as string;
  const page = Number(searchParams.get('page') ?? '1');
  const limit = Number(searchParams.get('limit') ?? '50');

  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [producingRun, setProducingRun] = useState<Run | null>(null);
  const [producingActor, setProducingActor] = useState<Actor | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'json'>('table');
  const [inspectedRow, setInspectedRow] = useState<{ item: unknown; rowNumber: number } | null>(
    null
  );

  // resolvedKey tracks the page/limit pair we have data for.
  const requestKey = `${page}:${limit}`;
  const [resolvedKey, setResolvedKey] = useState<string | null>(null);
  const itemsLoading = resolvedKey !== requestKey;

  useEffect(() => {
    let alive = true;
    getDataset(id)
      .then((d) => alive && setDataset(d))
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (!dataset) return;
    let alive = true;
    findProducingRun('dataset', dataset.id)
      .then(async (r) => {
        if (!alive || !r) return;
        setProducingRun(r);
        const a = await getActor(r.actId).catch(() => null);
        if (alive) setProducingActor(a);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [dataset]);

  useEffect(() => {
    if (!dataset) return;
    let alive = true;
    const offset = (page - 1) * limit;
    getDatasetItems(id, { offset, limit })
      .then((data) => {
        if (!alive) return;
        const rows = data.filter(
          (i): i is Record<string, unknown> =>
            typeof i === 'object' && i !== null && !Array.isArray(i)
        );
        setItems(rows);
        setResolvedKey(`${page}:${limit}`);
      })
      .catch(() => {
        if (alive) setResolvedKey(`${page}:${limit}`);
      });
    return () => {
      alive = false;
    };
  }, [id, page, limit, dataset]);

  function updatePage(newPage: number) {
    const p = new URLSearchParams(searchParams.toString());
    p.set('page', String(newPage));
    router.push(`?${p.toString()}`);
  }

  async function handleDelete() {
    const ok = await confirm({
      tone: 'danger',
      title: 'Delete dataset?',
      description: 'Items and metadata are deleted permanently. Cannot be undone.',
      confirmLabel: 'delete dataset',
    });
    if (!ok) return;
    try {
      await deleteDataset(id);
      toast.success('Dataset deleted');
      router.push(prefixPath('/datasets'));
    } catch (err) {
      toast.error('Failed to delete dataset', { description: (err as Error).message });
    }
  }

  function handleExportPage(format: DatasetExportFormat) {
    downloadDatasetItems(items, format, `dataset-${id.slice(0, 8)}-page-${page}`);
    toast.success(`Page exported (${format.toUpperCase()})`, {
      description: `${items.length} items`,
    });
  }

  if (loading) {
    return (
      <div className="space-y-6 max-w-7xl">
        <div className="panel">
          <TableSkeleton rows={8} cols={5} />
        </div>
      </div>
    );
  }
  if (!dataset) {
    return (
      <div className="grid place-items-center min-h-[40vh] text-center">
        <div>
          <p className="font-mono text-[11px] tracking-widest text-muted-foreground mb-2">
            [ DATASET NOT FOUND ]
          </p>
          <AppLink href="/datasets" className="text-[13px] hover:text-signal">
            ← back to datasets
          </AppLink>
        </div>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(dataset.itemCount / limit));
  // Union of keys across the visible page (up to 12 columns) so heterogeneous records stay visible
  const columns = Array.from(
    items.reduce((set, row) => {
      Object.keys(row).forEach((k) => set.add(k));
      return set;
    }, new Set<string>())
  ).slice(0, 12);

  return (
    <div className="space-y-6 max-w-7xl">
      <AppLink
        href="/datasets"
        className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-widest text-muted-foreground hover:text-foreground uppercase"
      >
        <ArrowLeft className="h-3 w-3" /> datasets
      </AppLink>

      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pb-5 border-b border-border">
        <div className="space-y-2 min-w-0">
          <p className="eyebrow">DATASET · {dataset.id.slice(0, 12)}</p>
          <h1 className="text-[28px] leading-none font-medium tracking-tight truncate">
            {dataset.name || 'Untitled dataset'}
          </h1>
          <p className="font-mono text-[11px] text-muted-foreground inline-flex items-center gap-1.5">
            {dataset.id}
            <CopyButton value={dataset.id} label="Dataset ID" />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-sm border border-border overflow-hidden">
            {(['json', 'csv', 'jsonl'] as const).map((fmt, idx) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleExportPage(fmt)}
                disabled={items.length === 0}
                title={`Export current page as ${fmt.toUpperCase()}`}
                className={cn(
                  'h-8 px-2.5 inline-flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-muted-foreground hover:text-signal hover:bg-secondary/50 disabled:opacity-40 transition-colors',
                  idx > 0 && 'border-l border-border'
                )}
              >
                {idx === 0 && <Download className="h-3 w-3" />}
                {fmt}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              void downloadAsBlob(
                `/v2/datasets/${id}/items?download=1`,
                `dataset-${id}.json`
              ).catch((err) =>
                toast.error('Download failed', { description: (err as Error).message })
              );
            }}
            title="Download the full dataset as JSON"
            className="h-8 px-3 inline-flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider border border-border hover:border-signal/40 hover:text-signal rounded-sm"
          >
            <Download className="h-3.5 w-3.5" /> download all
          </button>
          <button
            type="button"
            onClick={() => void handleDelete()}
            className="h-8 px-3 inline-flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider border border-border text-muted-foreground hover:border-fail/40 hover:text-fail rounded-sm"
          >
            <Trash2 className="h-3.5 w-3.5" /> delete
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-border border border-border rounded-md overflow-hidden">
        <Tile label="Total items">{dataset.itemCount.toLocaleString()}</Tile>
        <Tile label="Created">{formatDateTime(dataset.createdAt)}</Tile>
        <Tile label="Modified">{formatDateTime(dataset.modifiedAt)}</Tile>
      </div>

      {/* Producer backlink */}
      {producingRun && (
        <section className="panel p-5 space-y-3">
          <p className="eyebrow">PRODUCED · BY</p>
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            <AppLink
              href={`/runs/${producingRun.id}`}
              className="font-mono text-foreground hover:text-signal"
            >
              run · {producingRun.id.slice(0, 12)}
            </AppLink>
            <span className="text-muted-foreground">/</span>
            {producingActor ? (
              <AppLink
                href={`/actors/${producingActor.name}`}
                className="text-foreground hover:text-signal"
              >
                {producingActor.title || producingActor.name}
              </AppLink>
            ) : (
              <span className="font-mono text-muted-foreground text-[12px]">
                actor · {producingRun.actId.slice(0, 12)}
              </span>
            )}
          </div>
        </section>
      )}

      {/* Data viewer */}
      <section className="panel">
        <header className="px-5 py-3 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[13px]">
            <FileJson className="h-3.5 w-3.5 text-signal" />
            <span className="text-foreground">Records</span>
            <span className="text-muted-foreground">
              · page {page} of {totalPages}
            </span>
            {viewMode === 'table' && items.length > 0 && (
              <span className="hidden sm:inline font-mono text-[10px] text-muted-foreground/70">
                (click a row to inspect)
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {/* Table / JSON view switcher */}
            <div className="inline-flex items-center border border-border rounded-sm overflow-hidden font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={cn(
                  'h-7 px-2 inline-flex items-center gap-1 uppercase tracking-wider transition-colors',
                  viewMode === 'table'
                    ? 'bg-signal/15 text-signal'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Table2 className="h-3 w-3" /> table
              </button>
              <button
                type="button"
                onClick={() => setViewMode('json')}
                className={cn(
                  'h-7 px-2 inline-flex items-center gap-1 uppercase tracking-wider border-l border-border transition-colors',
                  viewMode === 'json'
                    ? 'bg-signal/15 text-signal'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Code2 className="h-3 w-3" /> json
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => updatePage(page - 1)}
                disabled={page <= 1 || itemsLoading}
                aria-label="Previous page"
                className="h-7 w-7 grid place-items-center border border-border rounded-sm text-muted-foreground hover:text-foreground disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updatePage(page + 1)}
                disabled={page >= totalPages || itemsLoading}
                aria-label="Next page"
                className="h-7 w-7 grid place-items-center border border-border rounded-sm text-muted-foreground hover:text-foreground disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>

        <div className="relative min-h-[400px] overflow-auto max-h-[640px]">
          {itemsLoading && (
            <div className="absolute inset-0 grid place-items-center bg-card/70 backdrop-blur-[1px] z-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}
          {items.length === 0 ? (
            <div className="grid-bg h-[400px] grid place-items-center text-center">
              <div>
                <Database className="h-6 w-6 text-muted-foreground/40 mx-auto mb-2" />
                <p className="font-mono text-[11px] tracking-widest text-muted-foreground">
                  [ NO RECORDS ]
                </p>
              </div>
            </div>
          ) : viewMode === 'json' ? (
            <div className="relative p-4">
              <div className="absolute top-3 right-3">
                <CopyButton
                  value={JSON.stringify(items, null, 2)}
                  label="Page JSON"
                  variant="button"
                />
              </div>
              <pre className="font-mono text-[11px] text-foreground whitespace-pre-wrap break-all pr-16">
                {JSON.stringify(items, null, 2)}
              </pre>
            </div>
          ) : (
            <table className="w-full text-[12px]">
              <thead className="bg-secondary/60 sticky top-0 z-10">
                <tr className="text-left font-mono text-[10px] tracking-widest text-muted-foreground uppercase border-b border-border">
                  <th className="px-4 py-2 font-normal w-12 tnum">#</th>
                  {columns.map((k) => (
                    <th key={k} className="px-4 py-2 font-normal whitespace-nowrap">
                      {k}
                    </th>
                  ))}
                  <th className="px-2 py-2 font-normal w-8" aria-label="Inspect" />
                </tr>
              </thead>
              <tbody>
                {items.map((row, idx) => {
                  const rowNum = (page - 1) * limit + idx + 1;
                  return (
                    <tr
                      key={idx}
                      onClick={() => setInspectedRow({ item: row, rowNumber: rowNum })}
                      className="border-b border-border/60 last:border-0 hover:bg-secondary/50 cursor-pointer align-top group transition-colors"
                    >
                      <td className="px-4 py-2 font-mono text-[10px] text-muted-foreground tnum">
                        {rowNum}
                      </td>
                      {columns.map((k) => {
                        const display = fmtCell(row[k]);
                        return (
                          <td
                            key={k}
                            title={display}
                            className="px-4 py-2 font-mono text-[11px] text-foreground max-w-[280px] truncate"
                          >
                            {display}
                          </td>
                        );
                      })}
                      <td className="px-2 py-2 text-center">
                        <Eye className="h-3.5 w-3.5 text-muted-foreground/40 group-hover:text-signal inline transition-colors" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <footer className="px-4 py-2 border-t border-border bg-secondary/40 text-center font-mono text-[10px] tracking-widest text-muted-foreground tnum uppercase">
          showing {(page - 1) * limit + 1} – {Math.min(page * limit, dataset.itemCount)} of{' '}
          {dataset.itemCount.toLocaleString()}
        </footer>
      </section>

      <RowInspectorDrawer
        item={inspectedRow?.item}
        rowNumber={inspectedRow?.rowNumber ?? null}
        onClose={() => setInspectedRow(null)}
      />
    </div>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-card px-5 py-4">
      <p className="eyebrow mb-2">{label}</p>
      <div className="text-foreground text-[15px] leading-tight tnum truncate">{children}</div>
    </div>
  );
}

export default function DatasetDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="grid place-items-center min-h-[40vh]">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <DatasetDetailContent />
    </Suspense>
  );
}
