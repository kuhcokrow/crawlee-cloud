'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Building2,
  CornerDownLeft,
  Drama,
  ListChecks,
  Loader2,
  Moon,
  Play,
  Plus,
  Search,
  Sun,
  User,
  Zap,
} from 'lucide-react';
import { navGroups } from '@/components/sidebar';
import { getActors, listRuns, listTasks, type Actor, type ActorTask, type Run } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { prefixPath } from '@/lib/path-prefix';
import { useWorkspace } from '@/lib/workspace-context';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

const OPEN_EVENT = 'crawlee-open-command-palette';

/** Open the global command palette programmatically (e.g. from Header search button). */
export function openCommandPalette(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_EVENT));
  }
}

interface PaletteItem {
  id: string;
  group: 'Navigation' | 'Quick Actions' | 'Actors' | 'Tasks' | 'Recent Runs' | 'Workspaces';
  label: string;
  hint?: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function CommandPalette() {
  const router = useRouter();
  const { user } = useAuth();
  const { setTheme, resolvedTheme } = useTheme();
  const { activeOrgId, organizations, setActiveOrgId } = useWorkspace();
  const toast = useToast();

  const [open, setOpen] = useState(false);
  const [openSeq, setOpenSeq] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const [actors, setActors] = useState<Actor[]>([]);
  const [tasks, setTasks] = useState<ActorTask[]>([]);
  const [recentRuns, setRecentRuns] = useState<Run[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const isAdmin = user?.role === 'admin';

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setSelectedIndex(0);
  }, []);

  const openPalette = useCallback(() => {
    setOpen(true);
    setOpenSeq((n) => n + 1);
    setSelectedIndex(0);
  }, []);

  // Global keyboard shortcut (Cmd+K / Ctrl+K) + custom open event
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) {
          close();
        } else {
          openPalette();
        }
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        close();
      }
    };
    const onOpen = () => openPalette();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [open, close, openPalette]);

  const fetchKey = `${openSeq}:${activeOrgId ?? 'personal'}`;
  const loadingLive = open && loadedKey !== fetchKey;

  // Fetch live actors, tasks, and recent runs lazily when palette opens
  useEffect(() => {
    if (!open) return;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 10);

    let alive = true;
    void Promise.all([
      getActors({ limit: 30 }).catch(() => null),
      listTasks({ limit: 20 }).catch(() => null),
      listRuns({ limit: 10 }).catch(() => null),
    ]).then(([a, t, r]) => {
      if (!alive) return;
      if (a) setActors(a.items);
      if (t) setTasks(t.items);
      if (r) setRecentRuns(r.items);
      setLoadedKey(fetchKey);
    });
    return () => {
      alive = false;
      clearTimeout(focusTimer);
    };
  }, [open, fetchKey]);

  const navigate = useCallback(
    (href: string) => {
      close();
      router.push(prefixPath(href));
    },
    [close, router]
  );

  const allItems = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    // 1. Quick Actions
    list.push(
      {
        id: 'action-start-run',
        group: 'Quick Actions',
        label: 'Start a new run',
        hint: '/runs/new',
        keywords: 'run execute launch actor',
        icon: Zap,
        action: () => navigate('/runs/new'),
      },
      {
        id: 'action-new-actor',
        group: 'Quick Actions',
        label: 'Create new actor',
        hint: '/actors/new',
        keywords: 'deploy scraper build',
        icon: Plus,
        action: () => navigate('/actors/new'),
      },
      {
        id: 'action-toggle-theme',
        group: 'Quick Actions',
        label: resolvedTheme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme',
        hint: 'appearance',
        keywords: 'dark light theme color mode',
        icon: resolvedTheme === 'dark' ? Sun : Moon,
        action: () => {
          const next = resolvedTheme === 'dark' ? 'light' : 'dark';
          setTheme(next);
          toast.info(`Theme switched to ${next}`);
          close();
        },
      }
    );

    // 2. Navigation
    for (const group of navGroups) {
      for (const item of group.items) {
        if ((item.href === '/runners' || item.href === '/retention') && !isAdmin) continue;
        list.push({
          id: `nav-${item.href}`,
          group: 'Navigation',
          label: item.label,
          hint: item.href,
          keywords: `${group.label} ${item.label} ${item.href}`,
          icon: item.icon,
          action: () => navigate(item.href),
        });
      }
    }

    // 3. Actors
    for (const a of actors) {
      list.push({
        id: `actor-${a.id}`,
        group: 'Actors',
        label: a.title || a.name,
        hint: a.name,
        keywords: `${a.id} ${a.name} ${a.title ?? ''}`,
        icon: Drama,
        action: () => navigate(`/actors/${a.name}`),
      });
    }

    // 4. Tasks
    for (const t of tasks) {
      list.push({
        id: `task-${t.id}`,
        group: 'Tasks',
        label: t.title || t.name,
        hint: t.actorName ? `actor · ${t.actorName}` : t.id.slice(0, 10),
        keywords: `${t.id} ${t.name} ${t.title ?? ''} ${t.actorName ?? ''}`,
        icon: ListChecks,
        action: () => navigate('/tasks'),
      });
    }

    // 5. Recent Runs
    for (const r of recentRuns) {
      list.push({
        id: `run-${r.id}`,
        group: 'Recent Runs',
        label: `Run ${r.id.slice(0, 12)}`,
        hint: r.status,
        keywords: `${r.id} ${r.status} ${r.actId}`,
        icon: Play,
        action: () => navigate(`/runs/${r.id}`),
      });
    }

    // 6. Workspaces
    list.push({
      id: 'ws-personal',
      group: 'Workspaces',
      label: 'Personal Workspace',
      hint: !activeOrgId ? 'active' : 'switch',
      keywords: 'workspace personal account',
      icon: User,
      action: () => {
        if (activeOrgId !== null) {
          setActiveOrgId(null);
          toast.info('Workspace switched', { description: 'Switched to Personal Workspace' });
        }
        close();
      },
    });
    for (const org of organizations) {
      list.push({
        id: `ws-${org.id}`,
        group: 'Workspaces',
        label: org.name,
        hint: activeOrgId === org.id ? 'active' : `${org.member_role || 'member'} · team`,
        keywords: `workspace team org ${org.name} ${org.slug}`,
        icon: Building2,
        action: () => {
          if (activeOrgId !== org.id) {
            setActiveOrgId(org.id);
            toast.info('Workspace switched', { description: `Switched to ${org.name}` });
          }
          close();
        },
      });
    }

    return list;
  }, [
    actors,
    tasks,
    recentRuns,
    organizations,
    activeOrgId,
    isAdmin,
    resolvedTheme,
    navigate,
    setTheme,
    setActiveOrgId,
    toast,
    close,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show a crisp default slice before typing: Quick Actions, Navigation, top 4 Actors, top 3 Runs
      return [
        ...allItems.filter((i) => i.group === 'Quick Actions'),
        ...allItems.filter((i) => i.group === 'Navigation'),
        ...allItems.filter((i) => i.group === 'Actors').slice(0, 4),
        ...allItems.filter((i) => i.group === 'Tasks').slice(0, 3),
        ...allItems.filter((i) => i.group === 'Recent Runs').slice(0, 3),
      ];
    }
    const tokens = q.split(/\s+/);
    return allItems.filter((item) => {
      const hay =
        `${item.label} ${item.hint ?? ''} ${item.group} ${item.keywords ?? ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [allItems, query]);

  const safeSelectedIndex =
    filtered.length === 0 ? 0 : Math.min(selectedIndex, filtered.length - 1);

  // Keep selected item visible when navigating with arrow keys
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${safeSelectedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [safeSelectedIndex]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[safeSelectedIndex];
      if (target) target.action();
    }
  }

  if (!open) return null;

  // Group filtered items while preserving flat index for keyboard highlight
  const sections: {
    group: PaletteItem['group'];
    items: Array<PaletteItem & { flatIdx: number }>;
  }[] = [];
  const byGroup = new Map<PaletteItem['group'], Array<PaletteItem & { flatIdx: number }>>();
  filtered.forEach((item, flatIdx) => {
    let arr = byGroup.get(item.group);
    if (!arr) {
      arr = [];
      byGroup.set(item.group, arr);
      sections.push({ group: item.group, items: arr });
    }
    arr.push({ ...item, flatIdx });
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/60 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl bg-card border border-border rounded-md shadow-2xl overflow-hidden animate-in fade-in-0 zoom-in-95 duration-100"
      >
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-border bg-surface-2">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Jump to page, actor, task, run, or action…"
            className="flex-1 bg-transparent text-[13px] font-mono text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />
          {loadingLive && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded-sm border border-border text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[55vh] overflow-y-auto p-2 space-y-2">
          {sections.length === 0 ? (
            <div className="py-12 text-center font-mono text-[11px] text-muted-foreground">
              [ NO MATCHING COMMANDS ]
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.group}>
                <p className="eyebrow px-2.5 py-1">{section.group}</p>
                <ul className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = item.flatIdx === safeSelectedIndex;
                    return (
                      <li key={item.id} data-idx={item.flatIdx}>
                        <button
                          type="button"
                          onMouseEnter={() => setSelectedIndex(item.flatIdx)}
                          onClick={item.action}
                          className={cn(
                            'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-sm text-left transition-colors',
                            active
                              ? 'bg-signal/12 text-foreground'
                              : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                          )}
                        >
                          <Icon
                            className={cn(
                              'h-3.5 w-3.5 shrink-0',
                              active ? 'text-signal' : 'text-muted-foreground'
                            )}
                          />
                          <span className="flex-1 text-[13px] truncate">{item.label}</span>
                          {item.hint && (
                            <span className="font-mono text-[10px] text-muted-foreground/80 truncate max-w-[160px]">
                              {item.hint}
                            </span>
                          )}
                          {active && <CornerDownLeft className="h-3 w-3 text-signal shrink-0" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>

        <footer className="px-4 py-2 border-t border-border bg-secondary/30 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span>↑↓ navigate</span>
            <span>↵ select</span>
            <span>esc close</span>
          </div>
          <span>⌘K</span>
        </footer>
      </div>
    </div>
  );
}
