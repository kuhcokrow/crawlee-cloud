'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { Search } from 'lucide-react';
import { AppLink } from '@/components/app-link';
import { openCommandPalette } from '@/components/command-palette';
import { MobileNavButton } from '@/components/mobile-nav';
import { getApiUrl } from '@/lib/api';
import { ROUTE_PREFIX } from '@/lib/path-prefix';
import { cn } from '@/lib/utils';

/*
  Theme toggle reads localStorage to render the correct icon, which the server
  can't know about. Loading client-only avoids hydration mismatch on every page.
  Placeholder reserves the same 28px slot to prevent layout shift.
*/
const ThemeToggle = dynamic(() => import('@/components/theme-toggle').then((m) => m.ThemeToggle), {
  ssr: false,
  loading: () => <div className="h-7 w-[58px] border border-border rounded-sm" />,
});

function useClock() {
  const [time, setTime] = useState<string>('');
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mm = String(d.getUTCMinutes()).padStart(2, '0');
      const ss = String(d.getUTCSeconds()).padStart(2, '0');
      setTime(`${hh}:${mm}:${ss}Z`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return time;
}

function useSystemHealth() {
  const [state, setState] = useState<{
    status: 'ok' | 'degraded' | 'offline';
    latencyMs: number | null;
  }>({ status: 'ok', latencyMs: null });

  useEffect(() => {
    let alive = true;
    async function probe() {
      const started = performance.now();
      try {
        const res = await fetch(`${getApiUrl()}/health`, { cache: 'no-store' });
        const latencyMs = Math.round(performance.now() - started);
        if (!alive) return;
        setState({ status: res.ok ? 'ok' : 'degraded', latencyMs });
      } catch {
        if (!alive) return;
        setState({ status: 'offline', latencyMs: null });
      }
    }
    void probe();
    const id = setInterval(() => void probe(), 30_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  return state;
}

function useBreadcrumb() {
  const raw = usePathname();
  const path =
    ROUTE_PREFIX && raw.startsWith(ROUTE_PREFIX) ? raw.slice(ROUTE_PREFIX.length) || '/' : raw;
  if (path === '/') return [{ label: 'console', href: '/' }];
  const parts = path.split('/').filter(Boolean);
  return parts.map((segment, idx) => ({
    label: segment.length > 24 ? `${segment.slice(0, 8)}…${segment.slice(-4)}` : segment,
    href: `/${parts.slice(0, idx + 1).join('/')}`,
  }));
}

export function Header() {
  const time = useClock();
  const health = useSystemHealth();
  const crumbs = useBreadcrumb();

  const healthTitle =
    health.status === 'ok'
      ? `API healthy${health.latencyMs !== null ? ` · ${health.latencyMs}ms` : ''}`
      : health.status === 'degraded'
        ? `API degraded${health.latencyMs !== null ? ` · ${health.latencyMs}ms` : ''}`
        : 'API unreachable';

  return (
    <header className="h-10 shrink-0 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-4 border-b border-border bg-surface-2 sticky top-0 z-10">
      {/* Mobile nav trigger — hidden on lg+ where the sidebar is visible */}
      <MobileNavButton />

      {/* Clickable breadcrumb path */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 font-mono text-[11px] tracking-wide min-w-0 flex-1 lg:flex-initial"
      >
        <AppLink
          href="/"
          className="text-muted-foreground hover:text-signal transition-colors shrink-0"
          title="Console overview"
        >
          ~/
        </AppLink>
        {crumbs.map((c, i) => {
          const isLast = i === crumbs.length - 1;
          return (
            <span key={c.href} className="flex items-center gap-1.5 min-w-0">
              {isLast ? (
                <span className="text-foreground truncate">{c.label}</span>
              ) : (
                <AppLink
                  href={c.href}
                  className="text-muted-foreground hover:text-signal transition-colors truncate"
                >
                  {c.label}
                </AppLink>
              )}
              {!isLast && <span className="text-muted-foreground/50">/</span>}
            </span>
          );
        })}
      </nav>

      <div className="flex items-center gap-2 sm:gap-3">
        {/* Command Palette trigger (desktop bar + mobile icon) */}
        <button
          type="button"
          onClick={openCommandPalette}
          aria-label="Open command palette"
          className="hidden md:flex items-center justify-between h-7 w-56 px-2 rounded-sm border border-border bg-secondary/40 text-[12px] font-mono text-muted-foreground hover:text-foreground hover:border-signal/40 transition-colors"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="h-3 w-3 shrink-0" />
            <span className="text-muted-foreground/70 truncate">search or jump…</span>
          </span>
          <span className="font-mono text-[9px] text-muted-foreground tracking-widest border border-border/80 px-1 rounded-xs">
            ⌘K
          </span>
        </button>
        <button
          type="button"
          onClick={openCommandPalette}
          aria-label="Open command palette"
          className="md:hidden h-7 w-7 grid place-items-center border border-border rounded-sm text-muted-foreground hover:text-foreground hover:border-signal/40"
        >
          <Search className="h-3.5 w-3.5" />
        </button>

        {/* Theme cycle */}
        <ThemeToggle />

        {/* Live system health + clock */}
        <div
          title={healthTitle}
          className="flex items-center gap-2 font-mono text-[10px] tracking-wider text-muted-foreground"
        >
          {health.status === 'ok' ? (
            <span className="live-dot" aria-hidden />
          ) : (
            <span
              className={cn(
                'inline-block h-1.5 w-1.5 rounded-full',
                health.status === 'degraded' ? 'bg-warn' : 'bg-fail'
              )}
              aria-hidden
            />
          )}
          <span
            className={cn(
              'hidden sm:inline',
              health.status === 'degraded' && 'text-warn',
              health.status === 'offline' && 'text-fail'
            )}
          >
            {health.status === 'ok'
              ? 'SYS·OK'
              : health.status === 'degraded'
                ? 'SYS·WARN'
                : 'OFFLINE'}
          </span>
          <span className="text-foreground tnum">{time}</span>
        </div>
      </div>
    </header>
  );
}
