'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { AppLink } from '@/components/app-link';
import { prefixPath, ROUTE_PREFIX } from '@/lib/path-prefix';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Play,
  Drama,
  Database,
  Settings,
  BookOpen,
  LogOut,
  Webhook,
  Hammer,
  CalendarClock,
  Boxes,
  ListOrdered,
  Cpu,
  Trash2,
  Users,
  ListChecks,
  ScrollText,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { APP_VERSION } from '@/lib/constants';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';
import { useAuth } from '@/lib/auth';
import { useWorkspace } from '@/lib/workspace-context';
import { getSystemResources, listRuns, type SystemResources } from '@/lib/api';

type Item = { href: string; label: string; icon: LucideIcon; soon?: boolean };
type Group = { id: string; label: string; items: Item[] };

/*
  Single source of truth for the dashboard navigation. Used by both the
  desktop sidebar, mobile drawer, and command palette.
*/
export const navGroups: Group[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [{ href: '/', label: 'Console', icon: LayoutDashboard }],
  },
  {
    id: 'run',
    label: 'Run',
    items: [
      { href: '/runs', label: 'Runs', icon: Play },
      { href: '/tasks', label: 'Tasks', icon: ListChecks },
      { href: '/schedules', label: 'Schedules', icon: CalendarClock },
    ],
  },
  {
    id: 'build',
    label: 'Build',
    items: [
      { href: '/actors', label: 'Actors', icon: Drama },
      { href: '/builds', label: 'Builds', icon: Hammer },
    ],
  },
  {
    id: 'data',
    label: 'Data',
    items: [
      { href: '/datasets', label: 'Datasets', icon: Database },
      { href: '/key-value-stores', label: 'KV Stores', icon: Boxes },
      { href: '/request-queues', label: 'Queues', icon: ListOrdered },
    ],
  },
  {
    id: 'collab',
    label: 'Workspace',
    items: [
      { href: '/teams', label: 'Teams & Org', icon: Users },
      { href: '/audit-logs', label: 'Audit Log', icon: ScrollText },
    ],
  },
  {
    id: 'integrate',
    label: 'Integrate',
    // API Keys management lives inside the Settings page; not duplicated here.
    items: [{ href: '/webhooks', label: 'Webhooks', icon: Webhook }],
  },
  {
    id: 'system',
    label: 'System',
    items: [
      { href: '/runners', label: 'Runners', icon: Cpu },
      { href: '/retention', label: 'Retention', icon: Trash2 },
      { href: '/settings', label: 'Settings', icon: Settings },
      { href: '/docs', label: 'Docs', icon: BookOpen },
    ],
  },
];

function useActiveRunsCount(): number {
  const { activeOrgId } = useWorkspace();
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const [running, queued] = await Promise.all([
          listRuns({ status: 'RUNNING', limit: 1 }),
          listRuns({ status: 'READY', limit: 1 }),
        ]);
        if (alive) setCount(running.total + queued.total);
      } catch {
        // Silent fallback
      }
    }
    void load();
    const id = setInterval(() => void load(), 10_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [activeOrgId]);

  return count;
}

/*
  Brand strip — repeated by both the desktop sidebar and the mobile drawer header.
*/
export function BrandStrip({
  collapsed = false,
  onToggleCollapse,
}: {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  return (
    <div
      className={cn(
        'h-14 flex items-center border-b border-border shrink-0',
        collapsed ? 'px-2 justify-center' : 'px-4 justify-between gap-2'
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <AppLink
          href="/"
          className="shrink-0 h-7 w-7 grid place-items-center rounded-sm hover:bg-secondary/40 transition-colors"
          aria-label="Crawlee Cloud — back to console"
        >
          <Image
            src={prefixPath('/logo-icon.svg')}
            alt="Crawlee Cloud"
            width={28}
            height={28}
            priority
            className="block"
          />
        </AppLink>
        {!collapsed && (
          <div className="flex flex-col leading-none min-w-0">
            <span className="font-mono text-[11px] tracking-widest text-foreground truncate">
              CRAWLEE CLOUD
            </span>
            <span className="font-mono text-[9px] tracking-[0.22em] text-muted-foreground">
              OPERATOR · v{APP_VERSION}
            </span>
          </div>
        )}
      </div>
      {onToggleCollapse && !collapsed && (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="h-6 w-6 grid place-items-center text-muted-foreground hover:text-foreground hover:bg-secondary/60 rounded-sm transition-colors shrink-0"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/*
  The actual nav list — shared between sidebar and mobile drawer.
  `onNavigate` lets the mobile drawer close itself when a link is clicked.
*/
export function NavContents({
  onNavigate,
  collapsed = false,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const { user } = useAuth();
  const activeRuns = useActiveRunsCount();
  const isAdmin = user?.role === 'admin';
  const rawPathname = usePathname();
  const pathname =
    ROUTE_PREFIX && rawPathname.startsWith(ROUTE_PREFIX)
      ? rawPathname.slice(ROUTE_PREFIX.length) || '/'
      : rawPathname;

  return (
    <nav className="flex-1 overflow-y-auto py-4">
      {navGroups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) => {
            if ((item.href === '/runners' || item.href === '/retention') && !isAdmin) {
              return false;
            }
            return true;
          }),
        }))
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <div key={group.id} className={cn('mb-5', collapsed ? 'px-2' : 'px-3')}>
            {!collapsed && (
              <div className="px-2 mb-1.5 flex items-center gap-2">
                <span className="eyebrow">{group.label}</span>
                <span className="flex-1 h-px bg-border" />
              </div>
            )}
            <ul className="space-y-px">
              {group.items.map((item) => {
                const isActive =
                  !item.soon &&
                  (pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href)));
                const Icon = item.icon;
                const showRunBadge = item.href === '/runs' && activeRuns > 0;
                const baseRow = cn(
                  'group flex items-center text-[13px] rounded-sm transition-colors relative',
                  collapsed ? 'justify-center p-2' : 'gap-2.5 px-2 py-1.5'
                );

                if (item.soon) {
                  return (
                    <li key={item.href}>
                      <span
                        aria-disabled="true"
                        className={cn(
                          baseRow,
                          'text-muted-foreground/70 cursor-not-allowed select-none'
                        )}
                        title="Coming soon"
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                        {!collapsed && (
                          <>
                            <span className="flex-1">{item.label}</span>
                            <span className="font-mono text-[9px] tracking-wider text-muted-foreground/70 border border-border px-1 rounded-sm">
                              SOON
                            </span>
                          </>
                        )}
                      </span>
                    </li>
                  );
                }

                return (
                  <li key={item.href}>
                    <AppLink
                      href={item.href}
                      onClick={onNavigate}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        baseRow,
                        isActive
                          ? 'text-foreground bg-signal/5'
                          : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                      )}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[2px] h-3.5 bg-signal" />
                      )}
                      <Icon
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          isActive
                            ? 'text-signal'
                            : 'text-muted-foreground group-hover:text-foreground'
                        )}
                      />
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                      {showRunBadge &&
                        (collapsed ? (
                          <span
                            className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-signal"
                            aria-label={`${activeRuns} active runs`}
                          />
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 font-mono text-[9px] px-1.5 py-0.5 rounded-sm bg-signal/15 text-signal border border-signal/30 tnum leading-none"
                            title={`${activeRuns} active (running/queued)`}
                          >
                            <span className="h-1 w-1 rounded-full bg-signal animate-pulse" />
                            {activeRuns}
                          </span>
                        ))}
                    </AppLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
    </nav>
  );
}

/*
  Sidebar RAM Usage — monitors real-time host/runner memory usage above operator identity.
*/
function SidebarRamUsage({ collapsed = false }: { collapsed?: boolean }) {
  const [resources, setResources] = useState<SystemResources | null>(null);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const data = await getSystemResources();
        if (alive) setResources(data);
      } catch {
        // Quiet fallback
      }
    }
    void load();
    const interval = setInterval(() => void load(), 5000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, []);

  if (!resources) return null;

  const mem = resources.runners || resources.host;
  const usedMb = mem.usedMb;
  const totalMb = mem.totalMb;
  const percent =
    'usagePercent' in mem
      ? mem.usagePercent
      : (mem.percent ?? (totalMb > 0 ? Math.round((usedMb / totalMb) * 1000) / 10 : 0));

  const isHigh = percent >= 85;
  const isWarn = percent >= 70 && percent < 85;

  const toneColor = isHigh ? 'text-fail' : isWarn ? 'text-warn' : 'text-signal';
  const toneBg = isHigh ? 'bg-fail' : isWarn ? 'bg-warn' : 'bg-signal';

  if (collapsed) {
    return (
      <div
        title={`RAM Usage: ${percent}% (${usedMb} / ${totalMb} MB)`}
        className="px-1.5 py-1.5 bg-secondary/40 border border-border rounded-sm font-mono mb-2 text-center"
      >
        <span className={cn('text-[10px] font-bold tnum block leading-none', toneColor)}>
          {Math.round(percent)}%
        </span>
        <div className="w-full bg-secondary h-1 rounded-full overflow-hidden mt-1">
          <div
            className={cn('h-full rounded-full', toneBg)}
            style={{ width: `${Math.max(4, Math.min(100, percent))}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="px-2.5 py-2 bg-secondary/40 border border-border rounded-sm font-mono mb-2">
      <div className="flex items-center justify-between text-[11px] mb-1.5">
        <span className="flex items-center gap-1.5 text-muted-foreground font-medium text-[10px] tracking-wider uppercase">
          <Cpu className="h-3 w-3 text-signal" />
          <span>RAM USAGE</span>
        </span>
        <span className={cn('font-bold tnum text-[11px]', toneColor)}>{percent}%</span>
      </div>

      <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden relative">
        <div
          className={cn('h-full rounded-full transition-all duration-500 ease-out', toneBg)}
          style={{ width: `${Math.max(2, Math.min(100, percent))}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[9px] text-muted-foreground tnum mt-1">
        <span>{usedMb >= 1024 ? `${(usedMb / 1024).toFixed(1)} GB` : `${usedMb} MB`}</span>
        <span>{totalMb >= 1024 ? `${(totalMb / 1024).toFixed(1)} GB` : `${totalMb} MB`}</span>
      </div>
    </div>
  );
}

/*
  Operator footer — identity card with sign-out.
*/
export function OperatorFooter({
  collapsed = false,
  onToggleCollapse,
}: {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const displayName = user?.name || user?.email?.split('@')[0] || 'User';
  const initial = (user?.email || 'U').slice(0, 2).toUpperCase();

  function signOut() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    document.cookie = 'token=; path=/; max-age=0';
    window.location.href = prefixPath('/login');
  }

  if (collapsed) {
    return (
      <div className="border-t border-border px-2 py-2.5 shrink-0 flex flex-col items-center gap-2">
        <SidebarRamUsage collapsed />
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="h-7 w-7 grid place-items-center text-muted-foreground hover:text-foreground border border-border rounded-sm hover:border-signal/40 transition-colors"
          >
            <PanelLeftOpen className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          aria-label="Sign out"
          onClick={signOut}
          title={`Sign out (${user?.email || displayName})`}
          className="h-7 w-7 grid place-items-center text-muted-foreground hover:text-fail border border-border rounded-sm transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="border-t border-border px-3 py-3 shrink-0">
      <SidebarRamUsage />
      <div className="flex items-center gap-2.5 px-2 py-2 bg-secondary/40 border border-border rounded-sm">
        <div className="h-7 w-7 rounded-sm bg-signal/10 border border-signal/40 grid place-items-center shrink-0">
          <span className="font-mono text-[10px] text-signal font-bold">{initial}</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-[12px] text-foreground truncate leading-tight font-medium">
              {displayName}
            </p>
            <span
              className={cn(
                'text-[8px] font-mono uppercase px-1 py-0.5 rounded-xs border leading-none shrink-0',
                isAdmin
                  ? 'bg-signal/15 text-signal border-signal/30 font-bold'
                  : 'bg-secondary text-muted-foreground border-border'
              )}
            >
              {user?.role || 'user'}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground font-mono leading-tight truncate mt-0.5">
            {user?.email || 'self-hosted'}
          </p>
        </div>
        <button
          type="button"
          aria-label="Sign out"
          onClick={signOut}
          className="text-muted-foreground hover:text-fail transition-colors p-1"
          title="Sign out"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

const SIDEBAR_STORAGE_EVENT = 'crawlee:sidebar-collapsed';

function subscribeSidebarCollapsed(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(SIDEBAR_STORAGE_EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(SIDEBAR_STORAGE_EVENT, cb);
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  try {
    return localStorage.getItem('sidebar_collapsed') === '1';
  } catch {
    return false;
  }
}

export function Sidebar() {
  const collapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsedSnapshot,
    () => false
  );

  function toggleCollapse() {
    const next = !collapsed;
    try {
      localStorage.setItem('sidebar_collapsed', next ? '1' : '0');
      window.dispatchEvent(new Event(SIDEBAR_STORAGE_EVENT));
    } catch {
      // Ignore storage access errors
    }
  }

  return (
    <aside
      className={cn(
        'hidden lg:flex shrink-0 flex-col h-screen sticky top-0 border-r border-border bg-surface-2 transition-[width] duration-150',
        collapsed ? 'w-16' : 'w-60'
      )}
    >
      <BrandStrip collapsed={collapsed} onToggleCollapse={toggleCollapse} />
      <WorkspaceSwitcher compact={collapsed} />
      <NavContents collapsed={collapsed} />
      <OperatorFooter collapsed={collapsed} onToggleCollapse={toggleCollapse} />
    </aside>
  );
}
