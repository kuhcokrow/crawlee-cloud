'use client';

import { useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Ban,
  BookmarkPlus,
  Code2,
  Copy,
  Eye,
  Maximize2,
  Minimize2,
  Table2,
  WrapText,
  Boxes,
  Clock,
  Database,
  FileInput,
  ListOrdered,
  Loader2,
  RotateCcw,
  Search,
  Terminal,
  Webhook as WebhookIcon,
  X,
} from 'lucide-react';
import { AppLink } from '@/components/app-link';
import { CostAnalysisCard } from '@/components/cost-analysis-card';
import { downloadDatasetItems, RowInspectorDrawer } from '@/components/dataset-inspector';
import { RunRamUsage } from '@/components/run-ram-usage';
import { StatusChip } from '@/components/ui/badge';
import { CopyButton } from '@/components/ui/copy-button';
import {
  abortRun,
  createTask,
  rerunRun,
  downloadAsBlob,
  getActor,
  getRun,
  getRunDatasetItems,
  getRunInput,
  getLogStreamUrl,
  getRunLogs,
  getWebhookDeliveries,
  getWebhooks,
  openInTabAsBlob,
  type Actor,
  type Run,
  type Webhook,
  type WebhookDelivery,
} from '@/lib/api';
import { DATASET_PREVIEW_LIMIT, LOG_TAIL_LIMIT } from '@/lib/constants';
import { prefixPath } from '@/lib/path-prefix';
import { RERUNNABLE } from '@/lib/rerun-targets';
import { cn } from '@/lib/utils';
import { useConfirm } from '@/components/ui/confirm';
import { useToast } from '@/components/ui/toast';

type Tab = 'logs' | 'input' | 'output' | 'webhooks';

const TERMINAL = new Set<Run['status']>(['SUCCEEDED', 'FAILED', 'TIMED-OUT', 'ABORTED']);

function RunDetail() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const confirm = useConfirm();
  const toast = useToast();

  const [run, setRun] = useState<Run | null>(null);
  // Resolved actor for display name. Loaded once when run is first known.
  const [actor, setActor] = useState<Actor | null>(null);
  const [logs, setLogs] = useState<{ timestamp: string; level: string; message: string }[]>([]);
  // Total log lines stored server-side (Redis llen). May exceed `logs.length`
  // (we only render the tail 500). Surfaced in UI so operators see "showing
  // 500 of N" honestly — and prompts them to click "View raw" for full log.
  const [logTotal, setLogTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('logs');
  // In-flight rerun. The success path navigates away, so this only ever
  // clears on failure — but it has to exist: without it a second click
  // during the POST fires a second rerun, and the API's one-active-clone-
  // per-chain lock answers it with 409 rerun-already-active, i.e. the
  // operator sees "failed" for a rerun that actually started.
  const [rerunning, setRerunning] = useState(false);

  const [input, setInput] = useState<unknown>(undefined); // undefined = not fetched
  const [inputLoading, setInputLoading] = useState(false);
  const [dataset, setDataset] = useState<unknown[] | null>(null); // null = not fetched
  const [datasetLoading, setDatasetLoading] = useState(false);
  // Per-run hooks are immutable post-dispatch — one fetch on run-load is
  // enough. `null` distinguishes "not fetched yet" from "fetched, empty".
  const [runWebhooks, setRunWebhooks] = useState<Webhook[] | null>(null);
  // Deliveries per webhook, lazy-loaded when the Webhooks tab is opened.
  // Keyed by webhook id so multiple hooks can have their delivery history
  // shown simultaneously without re-fetching as the user expands rows.
  const [deliveriesByWebhook, setDeliveriesByWebhook] = useState<Record<string, WebhookDelivery[]>>(
    {}
  );

  const [wsConnected, setWsConnected] = useState(false);
  const wsConnectedRef = useRef(false);
  const [logLevelFilter, setLogLevelFilter] = useState<'ALL' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG'>(
    'ALL'
  );
  const [logSearch, setLogSearch] = useState('');
  const [followLogs, setFollowLogs] = useState(true);
  const [wrapLines, setWrapLines] = useState(true);
  const [consoleFullscreen, setConsoleFullscreen] = useState(false);

  // Input → Save as Task mini-form
  const [showSaveTask, setShowSaveTask] = useState(false);
  const [taskNameDraft, setTaskNameDraft] = useState('');
  const [savingTask, setSavingTask] = useState(false);

  // Output view mode & row inspector drawer
  const [outputViewMode, setOutputViewMode] = useState<'table' | 'json'>('table');
  const [inspectedOutputRow, setInspectedOutputRow] = useState<{
    item: unknown;
    rowNumber: number;
  } | null>(null);

  const logScrollRef = useRef<HTMLDivElement>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const firstErrorRef = useRef<HTMLDivElement>(null);

  /*
    Polling — single self-scheduling chain that:
    - reschedules itself only while status is non-terminal
    - cancels cleanly on unmount (timer ref + alive flag)
    - skips redundant HTTP log polling while the live WebSocket stream is connected,
      and automatically falls back to HTTP log polling if WS drops or run finishes
  */
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let initialLoaded = false;

    async function tick() {
      try {
        const r = await getRun(id);
        if (!alive) return;
        setRun(r);

        const shouldFetchLogs = !initialLoaded || !wsConnectedRef.current || TERMINAL.has(r.status);
        if (shouldFetchLogs) {
          const l = await getRunLogs(id, { limit: LOG_TAIL_LIMIT, tail: true }).catch((err) => {
            console.warn('Failed to load run logs', err);
            return { items: [], total: 0, offset: 0, limit: LOG_TAIL_LIMIT, count: 0 };
          });
          if (!alive) return;
          setLogs(l.items || []);
          setLogTotal(l.total ?? l.items.length);
          initialLoaded = true;
        }

        setLoading(false);
        if (alive && !TERMINAL.has(r.status)) {
          timer = setTimeout(() => {
            void tick();
          }, 2000);
        }
      } catch (err) {
        console.error('Failed to load run', err);
        if (alive) setLoading(false);
      }
    }

    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [id]);

  // Real-time WebSocket log streaming while the run is active.
  // Automatically falls back to the 2s HTTP poll above if WS fails or closes.
  const isRunLive = run ? !TERMINAL.has(run.status) : false;
  useEffect(() => {
    if (!isRunLive) {
      wsConnectedRef.current = false;
      setWsConnected(false);
      return;
    }

    const wsUrl = getLogStreamUrl(id);
    if (!wsUrl || typeof WebSocket === 'undefined') return;

    let closed = false;
    let socket: WebSocket | null = null;

    try {
      socket = new WebSocket(wsUrl);
    } catch {
      return;
    }

    socket.onopen = () => {
      if (closed) return;
      wsConnectedRef.current = true;
      setWsConnected(true);
    };

    socket.onmessage = (event) => {
      if (closed) return;
      try {
        const payload = JSON.parse(String(event.data)) as
          | {
              type: 'snapshot';
              items: { timestamp: string; level: string; message: string }[];
              total: number;
            }
          | { type: 'log'; entry: { timestamp: string; level: string; message: string } };
        if (payload.type === 'snapshot' && Array.isArray(payload.items)) {
          setLogs(payload.items.slice(-1000));
          setLogTotal(typeof payload.total === 'number' ? payload.total : payload.items.length);
        } else if (payload.type === 'log' && payload.entry) {
          setLogs((prev) => {
            const next = [...prev, payload.entry];
            return next.length > 1000 ? next.slice(-1000) : next;
          });
          setLogTotal((prev) => prev + 1);
        }
      } catch {
        // Ignore malformed frames
      }
    };

    socket.onerror = () => {
      wsConnectedRef.current = false;
      if (!closed) setWsConnected(false);
    };

    socket.onclose = () => {
      wsConnectedRef.current = false;
      if (!closed) setWsConnected(false);
    };

    return () => {
      closed = true;
      wsConnectedRef.current = false;
      setWsConnected(false);
      if (
        socket &&
        (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
      ) {
        socket.close();
      }
    };
  }, [id, isRunLive]);

  // Exit fullscreen console on Escape
  useEffect(() => {
    if (!consoleFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConsoleFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [consoleFullscreen]);

  // Reset run-scoped lazy state when navigating to a different run.
  useEffect(() => {
    setInput(undefined);
    setDataset(null);
    setRunWebhooks(null);
    setDeliveriesByWebhook({});
    setLogLevelFilter('ALL');
    setLogSearch('');
    setFollowLogs(true);
    setShowSaveTask(false);
    setInspectedOutputRow(null);
  }, [id]);

  // Resolve the actor lazily once we know which one this run targeted.
  // Depend on the stable actId primitive, NOT the `run` object: the 2s
  // poll loop replaces the run reference on every tick, which re-fired
  // this effect (a fresh GET /v2/acts/:id) ~1800×/hour per open tab.
  const actId = run?.actId;
  useEffect(() => {
    if (!actId) return;
    let alive = true;
    getActor(actId)
      .then((a) => alive && setActor(a))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [actId]);

  // Per-run webhooks: fetch once on first load. They can't be mutated after
  // dispatch (PUT is rejected server-side via `run_id IS NULL`), so polling
  // adds no value — only the deliveries can change, and operators see those
  // on /webhooks if they need detail.
  const loadedRunId = run?.id;
  useEffect(() => {
    // `loadedRunId !== id` gate: right after navigation, `run` still holds
    // the PREVIOUS run (its poll hasn't resolved) while the reset effect
    // has already nulled runWebhooks — without the gate this effect would
    // fetch the old run's webhooks and, once stored, the runWebhooks
    // sentinel would block the new run's fetch forever.
    if (!loadedRunId || loadedRunId !== id || runWebhooks !== null) return;
    let alive = true;
    getWebhooks({ scope: 'run', runId: loadedRunId, limit: 50 })
      .then((page) => alive && setRunWebhooks(page.items))
      .catch(() => alive && setRunWebhooks([]));
    return () => {
      alive = false;
    };
  }, [loadedRunId, runWebhooks]);

  // Lazy-load tab data on demand
  useEffect(() => {
    if (tab === 'input' && input === undefined && !inputLoading) {
      setInputLoading(true);
      getRunInput(id)
        .then((d) => setInput(d ?? null))
        .catch(() => setInput(null))
        .finally(() => setInputLoading(false));
    }
    if (tab === 'output' && dataset === null && !datasetLoading) {
      setDatasetLoading(true);
      getRunDatasetItems(id, { limit: DATASET_PREVIEW_LIMIT })
        .then((d) => setDataset(d || []))
        .catch(() => setDataset([]))
        .finally(() => setDatasetLoading(false));
    }
    // Fetch deliveries for every per-run webhook the first time the
    // Webhooks tab is opened. Parallel — webhook count is small (1-3
    // typically). Subsequent tab visits reuse the cached results.
    if (tab === 'webhooks' && runWebhooks && runWebhooks.length > 0) {
      const missing = runWebhooks.filter((w) => !(w.id in deliveriesByWebhook));
      if (missing.length > 0) {
        void Promise.all(
          missing.map((w) =>
            getWebhookDeliveries(w.id)
              .then((items) => [w.id, items] as const)
              .catch(() => [w.id, [] as WebhookDelivery[]] as const)
          )
        ).then((results) => {
          setDeliveriesByWebhook((prev) => {
            const next = { ...prev };
            for (const [id, items] of results) next[id] = items;
            return next;
          });
        });
      }
    }
  }, [tab, id, input, inputLoading, dataset, datasetLoading, runWebhooks, deliveriesByWebhook]);

  // Precompute per-level log counts and filtered lines
  const logCounts = useMemo(() => {
    const counts = { ALL: logs.length, ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0 };
    for (const l of logs) {
      const lvl = (l.level || '').toUpperCase();
      if (lvl === 'ERROR' || lvl === 'FATAL') counts.ERROR += 1;
      else if (lvl === 'WARN' || lvl === 'WARNING') counts.WARN += 1;
      else if (lvl === 'DEBUG') counts.DEBUG += 1;
      else counts.INFO += 1;
    }
    return counts;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const needle = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      const lvl = (l.level || '').toUpperCase();
      if (logLevelFilter === 'ERROR' && lvl !== 'ERROR' && lvl !== 'FATAL') return false;
      if (logLevelFilter === 'WARN' && lvl !== 'WARN' && lvl !== 'WARNING') return false;
      if (logLevelFilter === 'INFO' && lvl !== 'INFO') return false;
      if (logLevelFilter === 'DEBUG' && lvl !== 'DEBUG') return false;
      if (
        needle &&
        !l.message.toLowerCase().includes(needle) &&
        !lvl.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, logLevelFilter, logSearch]);

  const firstErrorIndex = useMemo(
    () =>
      filteredLogs.findIndex((l) => {
        const lvl = (l.level || '').toUpperCase();
        return lvl === 'ERROR' || lvl === 'FATAL';
      }),
    [filteredLogs]
  );

  // Auto-scroll log tail only while followLogs is enabled and no active filter/search
  useEffect(() => {
    if (
      tab === 'logs' &&
      followLogs &&
      run &&
      !TERMINAL.has(run.status) &&
      logLevelFilter === 'ALL' &&
      logSearch.trim() === ''
    ) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, tab, followLogs, run, logLevelFilter, logSearch]);

  function handleLogScroll() {
    const el = logScrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom > 48) {
      if (followLogs) setFollowLogs(false);
    } else if (!followLogs) {
      setFollowLogs(true);
    }
  }

  async function handleCopyVisibleLogs() {
    if (filteredLogs.length === 0) return;
    const text = filteredLogs.map((l) => `${l.timestamp} [${l.level}] ${l.message}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success(
        `Copied ${filteredLogs.length} log line${filteredLogs.length === 1 ? '' : 's'}`
      );
    } catch {
      toast.error('Could not copy logs to clipboard');
    }
  }

  async function handleSaveAsTask(e: React.FormEvent) {
    e.preventDefault();
    if (!run || !taskNameDraft.trim() || savingTask) return;
    setSavingTask(true);
    try {
      const created = await createTask({
        actId: run.actId,
        name: taskNameDraft.trim(),
        input: input ?? {},
        options: {
          ...(run.options?.memoryMbytes ? { memoryMbytes: run.options.memoryMbytes } : {}),
          ...(run.options?.timeoutSecs ? { timeoutSecs: run.options.timeoutSecs } : {}),
        },
      });
      setShowSaveTask(false);
      setTaskNameDraft('');
      toast.success(`Saved task "${created.name}"`, {
        description: 'Available now under Run → Tasks.',
      });
    } catch (err) {
      toast.error('Failed to save task', { description: (err as Error).message });
    } finally {
      setSavingTask(false);
    }
  }

  async function handleAbort() {
    const isQueued = run?.status === 'READY';
    const ok = await confirm({
      tone: 'warn',
      title: isQueued ? 'Cancel this queued run?' : 'Abort this run?',
      description: isQueued
        ? 'This queued run will be aborted before a runner picks it up.'
        : 'The container will be sent SIGTERM and given a short grace period before being killed. Data already written stays.',
      confirmLabel: 'abort run',
    });
    if (!ok) return;
    try {
      // Abort returns 200 with the run unchanged when it finished before
      // the request landed (Apify parity) — say so instead of "aborted".
      const updated = await abortRun(id);
      setRun(updated);
      if (updated.status === 'ABORTED') {
        toast.success('Run aborted');
      } else {
        toast.info(`Run already finished (${updated.status})`);
      }
    } catch (err) {
      toast.error('Failed to abort run', { description: (err as Error).message });
    }
  }

  async function handleRerun() {
    // Guard before the dialog, not just on the button: the window that
    // actually produces a duplicate POST is the in-flight one, where the
    // dialog is closed and the button is live again.
    if (rerunning) return;
    const ok = await confirm({
      title: 'Rerun this run?',
      description:
        'Starts a NEW run with the same input and settings (fresh storages, fresh run ID). This run and its logs stay untouched for debugging.',
      confirmLabel: 'rerun',
    });
    if (!ok) return;
    setRerunning(true);
    try {
      const newRun = await rerunRun(id);
      toast.success('Rerun started');
      // The rerun is a different run — navigate to it. All run-scoped
      // state on this page resets on the [id] change.
      router.push(prefixPath(`/runs/${newRun.id}`));
    } catch (err) {
      toast.error('Failed to rerun', { description: (err as Error).message });
    } finally {
      setRerunning(false);
    }
  }

  if (loading) {
    return (
      <div className="grid place-items-center min-h-[60vh]">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!run) {
    return (
      <div className="grid place-items-center min-h-[60vh] text-center">
        <div>
          <p className="font-mono text-[11px] tracking-widest text-muted-foreground mb-3">
            [ RUN NOT FOUND ]
          </p>
          <p className="text-[13px] text-muted-foreground mb-4">
            ID <code className="font-mono text-foreground">{id.slice(0, 16)}</code> doesn&apos;t map
            to any run on this cluster.
          </p>
          <AppLink
            href="/runs"
            className="inline-flex items-center gap-1.5 h-8 px-3 text-[11px] font-mono uppercase tracking-wider border border-border text-muted-foreground hover:text-foreground hover:border-signal/40 rounded-sm"
          >
            ← back to runs
          </AppLink>
        </div>
      </div>
    );
  }

  const isLive = !TERMINAL.has(run.status);
  const tabs: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'logs', label: 'Logs', icon: Terminal },
    { id: 'input', label: 'Input', icon: FileInput },
    { id: 'output', label: 'Output', icon: Database },
    // Show Webhooks tab only when this run actually has per-run hooks.
    // Most runs don't, so a permanent tab would be dead UI on every page.
    // Conditional rendering matches the "negative space = no hooks" pattern
    // — when the tab is absent, no hooks; when present, it's a strong
    // affordance to look there.
    ...((runWebhooks?.length ?? 0) > 0
      ? [{ id: 'webhooks' as Tab, label: 'Webhooks', icon: WebhookIcon }]
      : []),
  ];

  return (
    <div className="space-y-6">
      {/* Crumb */}
      <AppLink
        href="/runs"
        className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-widest text-muted-foreground hover:text-foreground transition-colors uppercase"
      >
        <ArrowLeft className="h-3 w-3" /> runs
      </AppLink>

      {/* Header strip */}
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pb-5 border-b border-border">
        <div className="space-y-2 min-w-0">
          <p className="eyebrow inline-flex items-center gap-1.5">
            RUN · {run.id.slice(0, 12)}
            <CopyButton value={run.id} label="Run ID" />
          </p>
          <div className="flex items-center gap-3">
            <h1 className="text-[28px] leading-none font-medium tracking-tight">Execution</h1>
            <StatusChip status={run.status} />
          </div>
          <p className="font-mono text-[11px] text-muted-foreground inline-flex items-center gap-1.5">
            actor ·{' '}
            {actor ? (
              <AppLink href={`/actors/${actor.name}`} className="text-foreground hover:text-signal">
                {actor.title || actor.name}
              </AppLink>
            ) : (
              <AppLink href={`/actors/${run.actId}`} className="text-foreground hover:text-signal">
                {run.actId}
              </AppLink>
            )}
            {/* Copy the ACTOR ID (nanoid) not the slug — the ID is what the
                SDK / API consumers need; slug is for human-readable URLs.
                Falls back to run.actId when the actor resolution hasn't
                completed; same value either way (Actor.id == run.actId). */}
            <CopyButton value={actor?.id ?? run.actId} label="Actor ID" />
          </p>
          {run.originRunId && (
            <p className="font-mono text-[11px] text-muted-foreground">
              {/* Chains are collapsed server-side: originRunId is always the
                  FIRST run, so one link is the whole lineage. */}
              {run.retryCount > 0 ? `retry #${run.retryCount} of` : 'rerun of'}{' '}
              <AppLink
                href={`/runs/${run.originRunId}`}
                className="text-foreground hover:text-signal"
              >
                {run.originRunId.slice(0, 12)}
              </AppLink>
            </p>
          )}
        </div>
        {isLive && (
          <button
            type="button"
            onClick={() => void handleAbort()}
            className="h-8 px-3 self-start md:self-auto inline-flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider border border-fail/40 text-fail hover:bg-fail/10 rounded-sm"
          >
            <Ban className="h-3.5 w-3.5" /> Abort
          </button>
        )}
        {RERUNNABLE.has(run.status) && (
          <button
            type="button"
            disabled={rerunning}
            onClick={() => void handleRerun()}
            className="h-8 px-3 self-start md:self-auto inline-flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider border border-signal/40 text-signal hover:bg-signal/10 rounded-sm disabled:opacity-50"
          >
            <RotateCcw className={cn('h-3.5 w-3.5', rerunning && 'animate-spin')} /> Rerun
          </button>
        )}
      </div>

      {/* key: remount per run so stale cost from a previous run never renders */}
      <CostAnalysisCard key={id} runId={id} status={run.status} />

      {/* Realtime RAM & Bandwidth Usage Card */}
      <RunRamUsage
        key={`ram-${id}`}
        runId={id}
        status={run.status}
        memoryLimitMbytes={run.options?.memoryMbytes}
        initialNetworkRxBytes={run.networkRxBytes}
        initialNetworkTxBytes={run.networkTxBytes}
      />

      {/* Two-column: meta + console */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <aside className="panel p-5 md:col-span-1 space-y-4 h-fit">
          <p className="eyebrow">RUNTIME</p>
          <DefRow icon={Clock} label="Started">
            {run.startedAt ? new Date(run.startedAt).toLocaleString() : '—'}
          </DefRow>
          <DefRow icon={Clock} label="Finished">
            {run.finishedAt ? new Date(run.finishedAt).toLocaleString() : '—'}
          </DefRow>
          <div className="pt-2 pb-1 border-t border-border/60">
            <RunRamUsage
              key={`sidebar-ram-${id}`}
              runId={id}
              status={run.status}
              memoryLimitMbytes={run.options?.memoryMbytes}
              initialNetworkRxBytes={run.networkRxBytes}
              initialNetworkTxBytes={run.networkTxBytes}
              compact
            />
          </div>
          <DefRow icon={Clock} label="Timeout">
            {run.options?.timeoutSecs ? `${run.options.timeoutSecs}s` : '—'}
          </DefRow>
          {run.defaultDatasetId && (
            <DefRow icon={Database} label="Dataset" copyValue={run.defaultDatasetId}>
              <AppLink
                href={`/datasets/${run.defaultDatasetId}`}
                className="font-mono text-[11px] text-foreground hover:text-signal break-all"
              >
                {run.defaultDatasetId}
              </AppLink>
            </DefRow>
          )}
          {run.defaultKeyValueStoreId && (
            <DefRow icon={Boxes} label="KV store" copyValue={run.defaultKeyValueStoreId}>
              <AppLink
                href={`/key-value-stores/${run.defaultKeyValueStoreId}`}
                className="font-mono text-[11px] text-foreground hover:text-signal break-all"
              >
                {run.defaultKeyValueStoreId}
              </AppLink>
            </DefRow>
          )}
          {run.defaultRequestQueueId && (
            <DefRow icon={ListOrdered} label="Request queue" copyValue={run.defaultRequestQueueId}>
              <AppLink
                href={`/request-queues/${run.defaultRequestQueueId}`}
                className="font-mono text-[11px] text-foreground hover:text-signal break-all"
              >
                {run.defaultRequestQueueId}
              </AppLink>
            </DefRow>
          )}
        </aside>

        <section
          className={cn(
            'panel flex flex-col overflow-hidden',
            consoleFullscreen
              ? 'fixed inset-3 sm:inset-5 z-50 h-auto shadow-2xl bg-card'
              : 'md:col-span-3 h-[640px]'
          )}
        >
          <div className="flex items-center justify-between border-b border-border bg-secondary/40 pr-2">
            <div className="flex items-center overflow-x-auto">
              {tabs.map((t) => {
                const Icon = t.icon;
                const isActive = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={cn(
                      'inline-flex items-center gap-2 px-4 h-10 text-[12px] font-mono uppercase tracking-wider transition-colors -mb-px border-b',
                      isActive
                        ? 'text-signal border-signal'
                        : 'text-muted-foreground border-transparent hover:text-foreground'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                    {t.id === 'logs' && isLive && <span className="live-dot ml-1" />}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setConsoleFullscreen((v) => !v)}
              title={consoleFullscreen ? 'Exit fullscreen (ESC)' : 'Expand console fullscreen'}
              aria-label={consoleFullscreen ? 'Exit fullscreen' : 'Expand console fullscreen'}
              className="h-7 px-2 inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground border border-transparent hover:border-border rounded-sm shrink-0"
            >
              {consoleFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">exit</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">expand</span>
                </>
              )}
            </button>
          </div>

          <div className="flex-1 overflow-hidden relative">
            {tab === 'logs' && (
              <div className="absolute inset-0 flex flex-col bg-background/60">
                {/* Log toolbar: level filter pills, search input, jump-to-first-error, live indicator & raw link */}
                <div className="px-3 py-2 border-b border-border/60 bg-secondary/30 flex flex-wrap items-center gap-2 text-[10px] font-mono">
                  <div className="flex items-center gap-1">
                    {(['ALL', 'ERROR', 'WARN', 'INFO', 'DEBUG'] as const).map((lvl) => {
                      const active = logLevelFilter === lvl;
                      const count = logCounts[lvl];
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setLogLevelFilter(lvl)}
                          className={cn(
                            'px-1.5 py-0.5 rounded-sm border transition-colors inline-flex items-center gap-1 tracking-wider',
                            active
                              ? lvl === 'ERROR'
                                ? 'border-fail/60 bg-fail/15 text-fail'
                                : lvl === 'WARN'
                                  ? 'border-warn/60 bg-warn/15 text-warn'
                                  : 'border-signal/60 bg-signal/15 text-signal'
                              : 'border-border/70 text-muted-foreground hover:text-foreground'
                          )}
                        >
                          <span>{lvl}</span>
                          {count > 0 && (
                            <span
                              className={cn(
                                'tnum text-[9px]',
                                lvl === 'ERROR' && !active && 'text-fail',
                                lvl === 'WARN' && !active && 'text-warn'
                              )}
                            >
                              {count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative flex-1 min-w-[140px] max-w-[260px]">
                    <Search className="h-3 w-3 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={logSearch}
                      onChange={(e) => setLogSearch(e.target.value)}
                      placeholder="Filter logs..."
                      aria-label="Filter logs"
                      className="w-full h-6 pl-6 pr-6 bg-background border border-border rounded-sm text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-signal/60"
                    />
                    {logSearch && (
                      <button
                        type="button"
                        onClick={() => setLogSearch('')}
                        aria-label="Clear log search"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {logCounts.ERROR > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (logLevelFilter !== 'ALL' && logLevelFilter !== 'ERROR') {
                          setLogLevelFilter('ALL');
                          setTimeout(() => {
                            firstErrorRef.current?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'center',
                            });
                          }, 50);
                        } else {
                          firstErrorRef.current?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-fail/50 text-fail hover:bg-fail/10 tracking-wider uppercase"
                      title="Scroll to the first error line in the log"
                    >
                      <AlertTriangle className="h-3 w-3" /> first error
                    </button>
                  )}

                  <div className="ml-auto flex items-center gap-3 text-muted-foreground tracking-wider">
                    {isLive && (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-sm border text-[9px] uppercase',
                          wsConnected
                            ? 'border-ok/40 text-ok bg-ok/10'
                            : 'border-border text-muted-foreground'
                        )}
                        title={
                          wsConnected
                            ? 'Streaming live over WebSocket'
                            : 'Falling back to HTTP polling'
                        }
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            wsConnected ? 'bg-ok animate-pulse' : 'bg-muted-foreground'
                          )}
                        />
                        {wsConnected ? 'WS LIVE' : 'POLLING'}
                      </span>
                    )}
                    {logTotal > 0 && (
                      <span className="tnum">
                        {filteredLogs.length !== logs.length
                          ? `${filteredLogs.length.toLocaleString()} matched / ${logTotal.toLocaleString()}`
                          : logs.length < logTotal
                            ? `last ${logs.length.toLocaleString()} of ${logTotal.toLocaleString()}`
                            : `${logTotal.toLocaleString()} lines`}
                      </span>
                    )}
                    {isLive && (
                      <button
                        type="button"
                        onClick={() => {
                          setFollowLogs((v) => {
                            const next = !v;
                            if (next) {
                              setTimeout(
                                () => logsEndRef.current?.scrollIntoView({ behavior: 'smooth' }),
                                20
                              );
                            }
                            return next;
                          });
                        }}
                        title={
                          followLogs
                            ? 'Auto-scroll enabled (click to pause)'
                            : 'Auto-scroll paused (click to follow)'
                        }
                        className={cn(
                          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border text-[9px] uppercase transition-colors',
                          followLogs
                            ? 'border-signal/50 text-signal bg-signal/10'
                            : 'border-border text-muted-foreground hover:text-foreground'
                        )}
                      >
                        <ArrowDown className="h-2.5 w-2.5" /> {followLogs ? 'follow' : 'paused'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setWrapLines((w) => !w)}
                      title={wrapLines ? 'Disable line wrap' : 'Enable line wrap'}
                      className={cn(
                        'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border text-[9px] uppercase transition-colors',
                        wrapLines
                          ? 'border-border text-foreground bg-secondary/60'
                          : 'border-border/60 text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <WrapText className="h-2.5 w-2.5" /> wrap
                    </button>
                    {filteredLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleCopyVisibleLogs()}
                        title="Copy visible log lines"
                        className="inline-flex items-center gap-1 hover:text-signal"
                      >
                        <Copy className="h-3 w-3" /> copy
                      </button>
                    )}
                    {logTotal > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          void openInTabAsBlob(
                            `/v2/actor-runs/${id}/logs/raw`,
                            'text/plain; charset=utf-8'
                          ).catch((err) =>
                            toast.error('Could not open raw log', {
                              description: (err as Error).message,
                            })
                          );
                        }}
                        className="inline-flex items-center gap-1 hover:text-signal"
                      >
                        raw ↗
                      </button>
                    )}
                  </div>
                </div>

                {/* Scrollable log output */}
                <div
                  ref={logScrollRef}
                  onScroll={handleLogScroll}
                  className="flex-1 overflow-auto p-4 font-mono text-[11px] relative"
                >
                  {logs.length === 0 ? (
                    <div className="h-full grid place-items-center text-muted-foreground/60">
                      [ NO LOG OUTPUT ]
                    </div>
                  ) : filteredLogs.length === 0 ? (
                    <div className="h-full grid place-items-center text-muted-foreground/60 text-center">
                      <div>
                        <p>[ NO MATCHING LOG LINES ]</p>
                        <button
                          type="button"
                          onClick={() => {
                            setLogLevelFilter('ALL');
                            setLogSearch('');
                          }}
                          className="mt-2 text-[10px] text-signal hover:underline uppercase tracking-wider"
                        >
                          reset filters
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      {filteredLogs.map((log, i) => {
                        const lvl = (log.level || '').toUpperCase();
                        const isError = lvl === 'ERROR' || lvl === 'FATAL';
                        const isFirstError = i === firstErrorIndex;
                        return (
                          <div
                            key={i}
                            ref={isFirstError ? firstErrorRef : undefined}
                            className={cn(
                              'flex gap-3 hover:bg-secondary/40 px-1 py-0.5 rounded-sm',
                              isError && 'bg-fail/5'
                            )}
                          >
                            <span className="text-muted-foreground/60 shrink-0 w-[80px] tnum">
                              {(() => {
                                try {
                                  return new Date(log.timestamp)
                                    .toISOString()
                                    .split('T')[1]
                                    .slice(0, 8);
                                } catch {
                                  return '--:--:--';
                                }
                              })()}
                            </span>
                            <span
                              className={cn(
                                'shrink-0 w-[52px] tracking-wider',
                                lvl === 'INFO' && 'text-info',
                                (lvl === 'WARN' || lvl === 'WARNING') && 'text-warn',
                                isError && 'text-fail font-semibold',
                                lvl === 'DEBUG' && 'text-muted-foreground'
                              )}
                            >
                              {log.level}
                            </span>
                            <span
                              className={cn(
                                'text-foreground',
                                wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                              )}
                            >
                              {log.message}
                            </span>
                          </div>
                        );
                      })}
                      <div ref={logsEndRef} />
                    </div>
                  )}
                </div>
                {!followLogs && filteredLogs.length > 10 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFollowLogs(true);
                      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="absolute bottom-3 right-4 z-10 h-7 px-2.5 inline-flex items-center gap-1.5 rounded-sm bg-card border border-signal/60 text-signal shadow-lg font-mono text-[10px] uppercase tracking-wider hover:bg-signal hover:text-background transition-colors"
                  >
                    <ArrowDown className="h-3 w-3" /> jump to bottom
                  </button>
                )}
              </div>
            )}

            {tab === 'input' && (
              <div className="absolute inset-0 overflow-auto p-4">
                {inputLoading ? (
                  <div className="h-full grid place-items-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : input && Object.keys(input).length > 0 ? (
                  // Wrap the pre in a relative container so the copy button
                  // can sit in the top-right corner regardless of content
                  // length. Pretty-printed JSON is stored once and reused
                  // for both display and copy — keeps the visible text and
                  // clipboard payload byte-identical.
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="eyebrow">RUN INPUT PAYLOAD</p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!showSaveTask) {
                              const base = (actor?.name || 'actor').replace(/[^a-zA-Z0-9_-]/g, '-');
                              setTaskNameDraft(`${base}-${run.id.slice(0, 6)}`);
                            }
                            setShowSaveTask((v) => !v);
                          }}
                          className="h-7 px-2.5 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider border border-signal/50 text-signal hover:bg-signal/10 rounded-sm"
                        >
                          <BookmarkPlus className="h-3 w-3" /> save as task
                        </button>
                        <CopyButton
                          value={JSON.stringify(input, null, 2)}
                          label="Input JSON"
                          variant="button"
                          title="Copy run input as pretty-printed JSON"
                        />
                      </div>
                    </div>

                    {showSaveTask && (
                      <form
                        onSubmit={(e) => void handleSaveAsTask(e)}
                        className="p-3 border border-signal/40 bg-signal/5 rounded-sm flex flex-wrap items-center gap-2"
                      >
                        <input
                          type="text"
                          required
                          autoFocus
                          value={taskNameDraft}
                          onChange={(e) => setTaskNameDraft(e.target.value)}
                          placeholder="Task identifier (e.g. daily-us-scrape)"
                          className="flex-1 min-w-[180px] h-7 px-2.5 bg-input border border-border rounded-sm font-mono text-[11px] text-foreground focus:outline-none focus:border-signal"
                        />
                        <button
                          type="submit"
                          disabled={savingTask || !taskNameDraft.trim()}
                          className="h-7 px-3 font-mono text-[10px] uppercase tracking-wider bg-signal text-background rounded-sm hover:brightness-110 disabled:opacity-50"
                        >
                          {savingTask ? 'saving…' : 'save preset'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowSaveTask(false)}
                          className="h-7 px-2 font-mono text-[10px] uppercase tracking-wider border border-border text-muted-foreground hover:text-foreground rounded-sm"
                        >
                          cancel
                        </button>
                      </form>
                    )}

                    <pre className="font-mono text-[12px] text-foreground whitespace-pre-wrap p-4 border border-border rounded-sm bg-background/60">
                      {JSON.stringify(input, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <div className="h-full grid place-items-center text-center">
                    <div>
                      <FileInput className="h-6 w-6 text-muted-foreground/40 mx-auto mb-2" />
                      <p className="font-mono text-[11px] tracking-wider text-muted-foreground">
                        [ NO INPUT ]
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'output' && (
              <div className="absolute inset-0 overflow-auto">
                {datasetLoading || dataset === null ? (
                  <div className="h-full grid place-items-center">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : dataset.length === 0 ? (
                  <div className="h-full grid place-items-center text-center">
                    <div>
                      <Database className="h-6 w-6 text-muted-foreground/40 mx-auto mb-2" />
                      <p className="font-mono text-[11px] tracking-wider text-muted-foreground">
                        [ NO OUTPUT ]
                      </p>
                      <p className="text-[12px] text-muted-foreground mt-1">
                        {isLive
                          ? 'Run is in progress. Records will appear once produced.'
                          : 'This run did not write to the default dataset.'}
                      </p>
                    </div>
                  </div>
                ) : outputViewMode === 'json' ? (
                  <div className="relative p-4">
                    <div className="absolute top-3 right-3">
                      <CopyButton
                        value={JSON.stringify(dataset, null, 2)}
                        label="Output JSON"
                        variant="button"
                      />
                    </div>
                    <pre className="font-mono text-[11px] text-foreground whitespace-pre-wrap break-all pr-16">
                      {JSON.stringify(dataset, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <DatasetTable
                    items={dataset}
                    onInspect={(item, rowNumber) => setInspectedOutputRow({ item, rowNumber })}
                  />
                )}
              </div>
            )}

            {tab === 'webhooks' && (
              <div className="absolute inset-0 overflow-auto p-4 space-y-3">
                {runWebhooks && runWebhooks.length > 0 ? (
                  runWebhooks.map((w) => (
                    <RunWebhookCard key={w.id} webhook={w} deliveries={deliveriesByWebhook[w.id]} />
                  ))
                ) : (
                  <div className="h-full grid place-items-center text-center">
                    <div>
                      <WebhookIcon className="h-6 w-6 text-muted-foreground/40 mx-auto mb-2" />
                      <p className="font-mono text-[11px] tracking-wider text-muted-foreground">
                        [ NO PER-RUN WEBHOOKS ]
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {tab === 'output' && run.defaultDatasetId && dataset && dataset.length > 0 && (
            <div className="px-4 py-2 border-t border-border bg-secondary/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="inline-flex items-center border border-border rounded-sm overflow-hidden font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => setOutputViewMode('table')}
                    className={cn(
                      'h-6 px-2 inline-flex items-center gap-1 uppercase tracking-wider',
                      outputViewMode === 'table'
                        ? 'bg-signal/15 text-signal'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Table2 className="h-3 w-3" /> table
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputViewMode('json')}
                    className={cn(
                      'h-6 px-2 inline-flex items-center gap-1 uppercase tracking-wider border-l border-border',
                      outputViewMode === 'json'
                        ? 'bg-signal/15 text-signal'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Code2 className="h-3 w-3" /> json
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    downloadDatasetItems(dataset, 'csv', `run-${run.id.slice(0, 8)}-preview`);
                    toast.success('Exported CSV', { description: `${dataset.length} items` });
                  }}
                  className="font-mono text-[10px] tracking-widest text-muted-foreground hover:text-signal uppercase"
                >
                  ↓ csv
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadDatasetItems(dataset, 'jsonl', `run-${run.id.slice(0, 8)}-preview`);
                    toast.success('Exported JSONL', { description: `${dataset.length} items` });
                  }}
                  className="font-mono text-[10px] tracking-widest text-muted-foreground hover:text-signal uppercase"
                >
                  ↓ jsonl
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!run.defaultDatasetId) return;
                    void downloadAsBlob(
                      `/v2/datasets/${run.defaultDatasetId}/items?download=1`,
                      `dataset-${run.defaultDatasetId}.json`
                    ).catch((err) =>
                      toast.error('Download failed', {
                        description: (err as Error).message,
                      })
                    );
                  }}
                  className="font-mono text-[10px] tracking-widest text-muted-foreground hover:text-signal uppercase"
                >
                  ↓ download all
                </button>
              </div>
              <AppLink
                href={`/datasets/${run.defaultDatasetId}`}
                className="font-mono text-[10px] tracking-widest text-muted-foreground hover:text-foreground uppercase"
              >
                view full dataset · {dataset.length} shown →
              </AppLink>
            </div>
          )}
        </section>
      </div>

      <RowInspectorDrawer
        item={inspectedOutputRow?.item}
        rowNumber={inspectedOutputRow?.rowNumber ?? null}
        onClose={() => setInspectedOutputRow(null)}
      />
    </div>
  );
}

function DatasetTable({
  items,
  onInspect,
}: {
  items: unknown[];
  onInspect: (item: unknown, rowNumber: number) => void;
}) {
  const sample = (items[0] ?? {}) as Record<string, unknown>;
  const keys = Object.keys(sample).slice(0, 8);
  if (keys.length === 0) {
    return (
      <pre className="p-4 font-mono text-[11px] text-foreground whitespace-pre-wrap">
        {JSON.stringify(items, null, 2)}
      </pre>
    );
  }
  return (
    <table className="w-full text-[12px]">
      <thead className="bg-secondary/60 sticky top-0 z-10">
        <tr className="text-left font-mono text-[10px] tracking-widest text-muted-foreground uppercase border-b border-border">
          <th className="px-4 py-2 font-normal w-12 tnum">#</th>
          {keys.map((k) => (
            <th key={k} className="px-4 py-2 font-normal whitespace-nowrap">
              {k}
            </th>
          ))}
          <th className="px-2 py-2 font-normal w-8" aria-label="Inspect" />
        </tr>
      </thead>
      <tbody>
        {items.map((it, i) => (
          <tr
            key={i}
            onClick={() => onInspect(it, i + 1)}
            className="border-b border-border/60 last:border-0 hover:bg-secondary/50 cursor-pointer align-top group transition-colors"
          >
            <td className="px-4 py-2 font-mono text-[10px] text-muted-foreground tnum">{i + 1}</td>
            {keys.map((k) => {
              const v = (it as Record<string, unknown>)[k];
              const display =
                typeof v === 'object' && v !== null
                  ? JSON.stringify(v)
                  : v === null || v === undefined
                    ? ''
                    : String(v);
              return (
                <td
                  key={k}
                  className="px-4 py-2 font-mono text-[11px] text-foreground max-w-[280px] truncate"
                  title={display}
                >
                  {display}
                </td>
              );
            })}
            <td className="px-2 py-2 text-center">
              <Eye className="h-3.5 w-3.5 text-muted-foreground/40 group-hover:text-signal inline transition-colors" />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DefRow({
  icon: Icon,
  label,
  copyValue,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  /**
   * When provided, a small copy-to-clipboard button appears on the right of
   * the label row. Use the same string that the user would want to paste
   * into a curl / SDK call (e.g., the full ID, not its truncated display
   * form). Omit for non-identifier rows (Started / Finished / Memory etc).
   */
  copyValue?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="eyebrow flex items-center gap-1.5">
          <Icon className="h-3 w-3" /> {label}
        </p>
        {copyValue && <CopyButton value={copyValue} label={label} />}
      </div>
      <p className="text-[12px] text-foreground">{children}</p>
    </div>
  );
}

/**
 * Full-detail card for one per-run webhook on the run page's Webhooks tab.
 * Focused on debug-by-evidence: the rendered request body (what we sent)
 * is the centerpiece, paired with the response (what came back) for each
 * delivery attempt. Headers are kept inline at the top; the configured
 * template is only shown as a fallback when no deliveries exist yet
 * (because once a delivery exists, the rendered body is strictly more
 * useful than the unresolved template).
 *
 * Read-only: editing/deletion lives on /webhooks.
 */
function RunWebhookCard({
  webhook,
  deliveries,
}: {
  webhook: Webhook;
  deliveries: WebhookDelivery[] | undefined;
}) {
  return (
    <article className="panel">
      <header className="px-4 py-3 border-b border-border space-y-2">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'shrink-0 font-mono text-[10px] tracking-widest px-1.5 py-0.5 rounded-sm border',
              webhook.isEnabled
                ? 'text-signal border-signal/40'
                : 'text-muted-foreground border-border'
            )}
          >
            {webhook.isEnabled ? '[LIVE]' : '[OFF]'}
          </span>
          <p className="font-mono text-[12px] text-foreground break-all flex-1">
            {webhook.requestUrl}
          </p>
        </div>
        {webhook.description && (
          <p className="text-[12px] text-muted-foreground">{webhook.description}</p>
        )}
        <div className="flex flex-wrap items-center gap-1">
          {webhook.eventTypes.map((e) => (
            <span
              key={e}
              className="font-mono text-[10px] text-muted-foreground border border-border px-1.5 py-0.5 rounded-sm"
            >
              {e}
            </span>
          ))}
        </div>
        <p className="font-mono text-[10px] tracking-wider text-muted-foreground">
          id · {webhook.id}
        </p>
      </header>

      <section className="px-4 py-3 border-b border-border">
        <p className="eyebrow mb-2">HEADERS</p>
        {webhook.headers && Object.keys(webhook.headers).length > 0 ? (
          <ul className="space-y-1">
            {Object.entries(webhook.headers).map(([k, v]) => (
              <li key={k} className="font-mono text-[11px]">
                <span className="text-muted-foreground">{k}</span>
                <span className="text-muted-foreground/60"> · </span>
                <span className="text-foreground break-all">
                  {/* Mask values whose key NAME suggests a credential.
                      Substring match (no anchors) covers the long tail:
                      `x-hub-signature`, `x-webhook-secret`,
                      `x-amz-security-token`, `cookie`, `x-shopify-hmac-sha256`,
                      etc. False positives (e.g. masking `event-key` when
                      harmless) are much cheaper than false negatives that
                      leak credentials into a debug surface. Last 4 chars
                      stay visible so the operator can still tell which
                      credential is configured. KEEP IN SYNC with the
                      runner/API redactSecretsForStorage heuristic. */}
                  {/auth|token|password|secret|cookie|signature|hmac|key$/i.test(k)
                    ? `••• ${v.slice(-4)}`
                    : v}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="font-mono text-[11px] text-muted-foreground">none configured</p>
        )}
      </section>

      <section>
        <p className="eyebrow px-4 pt-3 pb-2">DELIVERIES</p>
        {deliveries === undefined ? (
          <div className="px-4 py-6 grid place-items-center">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        ) : deliveries.length === 0 ? (
          // Fallback: no deliveries yet, so we show the configured template
          // as a stand-in. This is the only case where the template (with
          // unresolved {{placeholders}}) is genuinely useful — once a real
          // delivery exists, its rendered body supersedes it for debugging.
          <NoDeliveriesFallback template={webhook.payloadTemplate} />
        ) : (
          <ul className="divide-y divide-border">
            {deliveries.map((d) => (
              <DeliveryRowExpanded key={d.id} delivery={d} />
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}

function NoDeliveriesFallback({ template }: { template?: string | null }) {
  const pretty = (() => {
    if (!template) return null;
    try {
      return JSON.stringify(JSON.parse(template), null, 2);
    } catch {
      // Templates contain `{{placeholders}}` which break JSON.parse —
      // show the raw form so the operator can read what's configured.
      return template;
    }
  })();
  return (
    <div className="px-4 pb-4 space-y-2">
      <p className="font-mono text-[11px] text-muted-foreground">no deliveries yet</p>
      <p className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
        configured payload template
      </p>
      {pretty ? (
        <pre className="font-mono text-[11px] text-foreground bg-secondary/40 border border-border rounded-sm p-3 overflow-auto max-h-64 whitespace-pre-wrap break-all">
          {pretty}
        </pre>
      ) : (
        <p className="font-mono text-[11px] text-muted-foreground">
          default — Apify-shape payload (resource, eventData, …)
        </p>
      )}
    </div>
  );
}

/**
 * Single delivery row showing what was sent and what came back. Both bodies
 * are pretty-printed when they parse as JSON — operators reading webhook
 * payloads expect indented form, and the receiver's response is often JSON
 * too. Fallback to raw on parse failure.
 */
function DeliveryRowExpanded({ delivery: d }: { delivery: WebhookDelivery }) {
  const prettyRequest = prettyJson(d.requestBody);
  const prettyResponse = prettyJson(d.responseBody);

  return (
    <li className="px-4 py-3 space-y-3">
      <div className="flex items-center gap-2 flex-wrap font-mono text-[11px]">
        <DeliveryBadge status={d.status} />
        <span className="text-foreground">{d.eventType}</span>
        {d.responseStatus !== null && (
          <span
            className={cn(
              'px-1.5 py-0.5 rounded-sm border',
              d.responseStatus >= 200 && d.responseStatus < 300
                ? 'border-signal/40 text-signal'
                : 'border-fail/40 text-fail'
            )}
          >
            HTTP {d.responseStatus}
          </span>
        )}
        <span className="text-muted-foreground">
          attempt {d.attemptCount}/{d.maxAttempts}
        </span>
        <span className="text-muted-foreground">{new Date(d.createdAt).toLocaleString()}</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-1">
          <p className="eyebrow">REQUEST BODY · sent</p>
          {d.requestBody ? (
            <pre className="font-mono text-[11px] text-foreground bg-secondary/40 border border-border rounded-sm p-2 overflow-auto max-h-64 whitespace-pre-wrap break-all">
              {prettyRequest}
            </pre>
          ) : (
            // Null body means the delivery failed before render — usually
            // a template-rendering exception or the private-URL guard.
            // Explicit messaging beats a blank pre.
            <p className="font-mono text-[11px] text-muted-foreground">
              not recorded (delivery failed before render)
            </p>
          )}
        </div>
        <div className="space-y-1">
          <p className="eyebrow">RESPONSE BODY · received</p>
          {d.responseBody ? (
            <pre className="font-mono text-[11px] text-muted-foreground bg-secondary/40 border border-border rounded-sm p-2 overflow-auto max-h-64 whitespace-pre-wrap break-all">
              {prettyResponse}
            </pre>
          ) : (
            <p className="font-mono text-[11px] text-muted-foreground">no response body</p>
          )}
        </div>
      </div>
    </li>
  );
}

function prettyJson(s: string | null | undefined): string {
  if (!s) return '';
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

function DeliveryBadge({ status }: { status: string }) {
  const cls =
    status === 'DELIVERED'
      ? 'border-signal/40 text-signal'
      : status === 'FAILED'
        ? 'border-fail/40 text-fail'
        : 'border-border text-muted-foreground';
  return (
    <span
      className={cn('font-mono text-[10px] tracking-wider border px-1.5 py-0.5 rounded-sm', cls)}
    >
      {status}
    </span>
  );
}

export default function RunDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="grid place-items-center min-h-[60vh]">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <RunDetail />
    </Suspense>
  );
}
