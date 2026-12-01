'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Edit3,
  ListChecks,
  Loader2,
  Play,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AppLink } from '@/components/app-link';
import { Pagination } from '@/components/pagination';
import { CopyButton } from '@/components/ui/copy-button';
import { useConfirm } from '@/components/ui/confirm';
import { useToast } from '@/components/ui/toast';
import {
  createTask,
  deleteTask,
  getActors,
  listTasks,
  runTask,
  updateTask,
  type Actor,
  type ActorTask,
} from '@/lib/api';
import { FETCH_ALL_LIMIT, PAGE_SIZE } from '@/lib/constants';
import { prefixPath } from '@/lib/path-prefix';
import { usePageParam } from '@/lib/use-page-param';

function TasksContent() {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const { offset, setOffset, query, setQuery } = usePageParam();

  const [tasks, setTasks] = useState<ActorTask[]>([]);
  const [total, setTotal] = useState(0);
  const [actors, setActors] = useState<Actor[]>([]);
  const [loading, setLoading] = useState(true);
  const [actorFilter, setActorFilter] = useState('');
  const [searchDraft, setSearchDraft] = useState(query);
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null);

  // Create / edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingTask, setEditingTask] = useState<ActorTask | null>(null);

  useEffect(() => {
    setSearchDraft(query);
  }, [query]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void Promise.all([
      listTasks({
        offset,
        limit: PAGE_SIZE,
        q: query || undefined,
        actorId: actorFilter || undefined,
      }).catch(() => null),
      getActors({ limit: FETCH_ALL_LIMIT }).catch(() => null),
    ]).then(([t, a]) => {
      if (!alive) return;
      if (t) {
        setTasks(t.items);
        setTotal(t.total);
      }
      if (a) setActors(a.items);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [offset, query, actorFilter]);

  const actorById = useMemo(() => new Map(actors.map((a) => [a.id, a])), [actors]);

  async function handleRun(task: ActorTask) {
    if (runningTaskId) return;
    setRunningTaskId(task.id);
    try {
      const run = await runTask(task.id);
      toast.success(`Started "${task.title || task.name}"`);
      router.push(prefixPath(`/runs/${run.id}`));
    } catch (err) {
      toast.error('Failed to start task', { description: (err as Error).message });
      setRunningTaskId(null);
    }
  }

  async function handleDelete(task: ActorTask) {
    const ok = await confirm({
      tone: 'danger',
      title: `Delete task "${task.title || task.name}"?`,
      description: 'Saved input and option presets will be removed. Past runs are not affected.',
      confirmLabel: 'delete task',
    });
    if (!ok) return;
    try {
      await deleteTask(task.id);
      setTasks((prev) => prev.filter((x) => x.id !== task.id));
      setTotal((prev) => Math.max(0, prev - 1));
      if (editingTask?.id === task.id) {
        setEditingTask(null);
        setShowForm(false);
      }
      toast.success('Task deleted');
    } catch (err) {
      toast.error('Failed to delete task', { description: (err as Error).message });
    }
  }

  function openCreate() {
    setEditingTask(null);
    setShowForm(true);
  }

  function openEdit(task: ActorTask) {
    setEditingTask(task);
    setShowForm(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-border">
        <div>
          <p className="eyebrow mb-2">RUN · ACTOR TASKS</p>
          <h1 className="text-[28px] leading-none font-medium tracking-tight">Actor Tasks</h1>
          <p className="text-muted-foreground mt-2 text-[13px]">
            Reusable input &amp; runtime presets for your actors — launch complex crawls with one
            click or <code className="font-mono text-foreground">crc task run</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          disabled={actors.length === 0}
          className="h-8 px-3 inline-flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider bg-signal text-background hover:brightness-110 rounded-sm disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> new task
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
            placeholder="Search tasks by name, title, or ID…"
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
          value={actorFilter}
          onChange={(e) => {
            setActorFilter(e.target.value);
            setOffset(0);
          }}
          aria-label="Filter by actor"
          className="h-8 px-2.5 bg-input border border-border rounded-sm text-[12px] font-mono text-foreground focus:outline-none focus:border-signal/60"
        >
          <option value="">All actors</option>
          {actors.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title || a.name}
            </option>
          ))}
        </select>
      </div>

      {showForm && (
        <TaskForm
          actors={actors}
          initial={editingTask}
          onSaved={(saved, isEdit) => {
            if (isEdit) {
              setTasks((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
              toast.success('Task updated');
            } else {
              setTasks((prev) => [saved, ...prev]);
              setTotal((prev) => prev + 1);
              toast.success('Task created');
            }
            setShowForm(false);
            setEditingTask(null);
          }}
          onCancel={() => {
            setShowForm(false);
            setEditingTask(null);
          }}
        />
      )}

      {loading ? (
        <div className="grid place-items-center py-24">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : actors.length === 0 ? (
        <div className="panel grid-bg p-16 text-center">
          <ListChecks className="h-6 w-6 text-muted-foreground/40 mx-auto mb-3" />
          <p className="font-mono text-[11px] tracking-wider text-muted-foreground">
            [ NO ACTORS YET ]
          </p>
          <p className="text-[13px] text-muted-foreground mt-2">
            Create an actor first — tasks save input &amp; runtime presets for an actor.
          </p>
        </div>
      ) : tasks.length === 0 ? (
        <div className="panel grid-bg p-16 text-center">
          <ListChecks className="h-6 w-6 text-muted-foreground/40 mx-auto mb-3" />
          <p className="font-mono text-[11px] tracking-wider text-muted-foreground">
            [ NO TASKS FOUND ]
          </p>
          <p className="text-[13px] text-muted-foreground mt-2">
            Save frequently used JSON inputs, memory limits, and timeouts as reusable tasks.
          </p>
        </div>
      ) : (
        <>
          <ul className="space-y-2.5">
            {tasks.map((task) => {
              const actor = actorById.get(task.actId);
              const actorHref = `/actors/${task.actorName || actor?.name || task.actId}`;
              const actorLabel = task.actorTitle || task.actorName || actor?.title || actor?.name;
              const isRunning = runningTaskId === task.id;
              const inputPreview = formatInputPreview(task.input);

              return (
                <li
                  key={task.id}
                  className="panel p-4 flex flex-col md:flex-row md:items-start gap-4 justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[14px] font-medium text-foreground truncate">
                        {task.title || task.name}
                      </h3>
                      {task.title && (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          ({task.name})
                        </span>
                      )}
                      <CopyButton value={task.id} label="Task ID" />
                    </div>

                    {task.description && (
                      <p className="text-[12px] text-muted-foreground">{task.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 font-mono text-[10px] tracking-wider text-muted-foreground">
                      <AppLink href={actorHref} className="hover:text-signal text-foreground/90">
                        actor · {actorLabel || task.actId.slice(0, 12)}
                      </AppLink>
                      {task.options?.memoryMbytes && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-secondary border border-border">
                          {task.options.memoryMbytes} MB
                        </span>
                      )}
                      {task.options?.timeoutSecs && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-secondary border border-border">
                          timeout {task.options.timeoutSecs}s
                        </span>
                      )}
                      {task.options?.build && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-secondary border border-border">
                          build · {task.options.build}
                        </span>
                      )}
                      <span>updated · {new Date(task.modifiedAt).toLocaleString()}</span>
                    </div>

                    {inputPreview && (
                      <pre className="font-mono text-[11px] text-muted-foreground bg-secondary/40 border border-border/70 rounded-sm px-2.5 py-1.5 overflow-x-auto max-w-2xl truncate">
                        {inputPreview}
                      </pre>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={runningTaskId !== null}
                      onClick={() => void handleRun(task)}
                      className="h-8 px-3 inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider bg-signal text-background hover:brightness-110 rounded-sm disabled:opacity-50"
                    >
                      {isRunning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      Run
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(task)}
                      title="Edit task"
                      className="h-8 w-8 grid place-items-center border border-border text-muted-foreground hover:text-foreground hover:border-signal/40 rounded-sm"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(task)}
                      title="Delete task"
                      className="h-8 w-8 grid place-items-center border border-border text-muted-foreground hover:text-fail hover:border-fail/40 rounded-sm"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <Pagination total={total} offset={offset} limit={PAGE_SIZE} onChange={setOffset} />
        </>
      )}
    </div>
  );
}

function TaskForm({
  actors,
  initial,
  onSaved,
  onCancel,
}: {
  actors: Actor[];
  initial: ActorTask | null;
  onSaved: (task: ActorTask, isEdit: boolean) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const isEdit = Boolean(initial);

  const [actId, setActId] = useState(initial?.actId ?? actors[0]?.id ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [inputText, setInputText] = useState(() =>
    initial?.input ? JSON.stringify(initial.input, null, 2) : '{\n  \n}'
  );
  const [memoryMbytes, setMemoryMbytes] = useState(
    initial?.options?.memoryMbytes ? String(initial.options.memoryMbytes) : ''
  );
  const [timeoutSecs, setTimeoutSecs] = useState(
    initial?.options?.timeoutSecs ? String(initial.options.timeoutSecs) : ''
  );
  const [build, setBuild] = useState(initial?.options?.build ?? '');
  const [saving, setSaving] = useState(false);

  const jsonError = useMemo(() => {
    const trimmed = inputText.trim();
    if (!trimmed) return null;
    try {
      JSON.parse(trimmed);
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  }, [inputText]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (jsonError) {
      toast.error('Invalid JSON input', { description: jsonError });
      return;
    }
    const parsedInput = inputText.trim() ? JSON.parse(inputText) : {};
    const options: { memoryMbytes?: number; timeoutSecs?: number; build?: string } = {};
    if (memoryMbytes.trim()) options.memoryMbytes = parseInt(memoryMbytes, 10);
    if (timeoutSecs.trim()) options.timeoutSecs = parseInt(timeoutSecs, 10);
    if (build.trim()) options.build = build.trim();

    setSaving(true);
    try {
      if (isEdit && initial) {
        const updated = await updateTask(initial.id, {
          name: name.trim(),
          title: title.trim() || null,
          description: description.trim() || null,
          input: parsedInput,
          options,
        });
        onSaved(updated, true);
      } else {
        const created = await createTask({
          actId,
          name: name.trim(),
          title: title.trim() || undefined,
          description: description.trim() || undefined,
          input: parsedInput,
          options,
        });
        onSaved(created, false);
      }
    } catch (err) {
      toast.error(isEdit ? 'Failed to update task' : 'Failed to create task', {
        description: (err as Error).message,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="panel p-5 space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-border">
        <p className="eyebrow">{isEdit ? 'EDIT ACTOR TASK' : 'NEW ACTOR TASK'}</p>
        <button
          type="button"
          onClick={onCancel}
          className="text-muted-foreground hover:text-foreground"
          aria-label="Close form"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="eyebrow block">Actor</label>
          <select
            required
            disabled={isEdit}
            value={actId}
            onChange={(e) => setActId(e.target.value)}
            className="w-full h-9 px-2.5 bg-input border border-border rounded-sm text-[13px] text-foreground disabled:opacity-60"
          >
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title || a.name} ({a.name})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="eyebrow block">Task name (identifier)</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. daily-product-scrape"
            className="w-full h-9 px-2.5 bg-input border border-border rounded-sm text-[13px] font-mono text-foreground"
          />
        </div>

        <div className="space-y-1.5">
          <label className="eyebrow block">Display title (optional)</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Daily Product Scrape (US)"
            className="w-full h-9 px-2.5 bg-input border border-border rounded-sm text-[13px] text-foreground"
          />
        </div>

        <div className="space-y-1.5">
          <label className="eyebrow block">Description (optional)</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short note about this preset"
            className="w-full h-9 px-2.5 bg-input border border-border rounded-sm text-[13px] text-foreground"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="eyebrow block">Memory (MB · optional)</label>
          <input
            type="number"
            min={128}
            max={65536}
            step={128}
            value={memoryMbytes}
            onChange={(e) => setMemoryMbytes(e.target.value)}
            placeholder="Actor default"
            className="w-full h-9 px-2.5 bg-input border border-border rounded-sm text-[13px] font-mono text-foreground"
          />
        </div>
        <div className="space-y-1.5">
          <label className="eyebrow block">Timeout (secs · optional)</label>
          <input
            type="number"
            min={1}
            max={86400}
            value={timeoutSecs}
            onChange={(e) => setTimeoutSecs(e.target.value)}
            placeholder="Actor default"
            className="w-full h-9 px-2.5 bg-input border border-border rounded-sm text-[13px] font-mono text-foreground"
          />
        </div>
        <div className="space-y-1.5">
          <label className="eyebrow block">Build tag (optional)</label>
          <input
            type="text"
            value={build}
            onChange={(e) => setBuild(e.target.value)}
            placeholder="latest"
            className="w-full h-9 px-2.5 bg-input border border-border rounded-sm text-[13px] font-mono text-foreground"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="eyebrow block">Saved Input (JSON)</label>
          {jsonError && <span className="font-mono text-[10px] text-fail">{jsonError}</span>}
        </div>
        <textarea
          rows={6}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          spellCheck={false}
          className="w-full p-3 bg-input border border-border rounded-sm font-mono text-[12px] text-foreground focus:outline-none focus:border-signal/60"
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 px-3 text-[12px] font-mono uppercase tracking-wider border border-border text-muted-foreground hover:text-foreground rounded-sm"
        >
          cancel
        </button>
        <button
          type="submit"
          disabled={saving || Boolean(jsonError) || !name.trim() || !actId}
          className="h-8 px-3 inline-flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider bg-signal text-background hover:brightness-110 rounded-sm disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {isEdit ? 'save changes' : 'create task'}
        </button>
      </div>
    </form>
  );
}

function formatInputPreview(input: unknown): string | null {
  if (!input || (typeof input === 'object' && Object.keys(input as object).length === 0)) {
    return null;
  }
  try {
    const raw = JSON.stringify(input);
    return raw.length > 180 ? `${raw.slice(0, 180)}…` : raw;
  } catch {
    return null;
  }
}

export default function TasksPage() {
  return (
    <Suspense
      fallback={
        <div className="grid place-items-center py-24">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <TasksContent />
    </Suspense>
  );
}
