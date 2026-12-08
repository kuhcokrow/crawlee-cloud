/**
 * Centralized timezone helpers for the dashboard.
 *
 * Reads the configured IANA timezone at runtime from `window.__ENV__.NEXT_PUBLIC_TIMEZONE`
 * (injected by RootLayout from `NEXT_PUBLIC_TIMEZONE` or `TZ`). When unset, formatting
 * falls back to the user's browser timezone so nothing is hardcoded to UTC.
 */

declare global {
  interface Window {
    __ENV__?: {
      NEXT_PUBLIC_API_URL?: string;
      NEXT_PUBLIC_TIMEZONE?: string;
    };
  }
}

const KNOWN_TZ_LABELS: Record<string, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Pontianak': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Ujung_Pandang': 'WITA',
  'Asia/Jayapura': 'WIT',
  UTC: 'UTC',
  'Etc/UTC': 'UTC',
  GMT: 'GMT',
  'Etc/GMT': 'GMT',
};

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the configured IANA timezone (e.g. `Asia/Jakarta`), or `undefined`
 * when not configured (meaning browser/runtime local timezone should be used).
 */
export function getConfiguredTimeZone(): string | undefined {
  let raw = '';
  if (typeof window !== 'undefined') {
    const runtimeTz = window.__ENV__?.NEXT_PUBLIC_TIMEZONE;
    if (typeof runtimeTz === 'string' && runtimeTz.trim() !== '') {
      raw = runtimeTz.trim();
    }
  }
  if (!raw) {
    raw = (process.env.NEXT_PUBLIC_TIMEZONE || process.env.TZ || '').trim();
  }
  if (!raw || !isValidTimeZone(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Default timezone for new cron schedules: configured TZ -> browser TZ -> UTC.
 */
export function getDefaultScheduleTimeZone(): string {
  const configured = getConfiguredTimeZone();
  if (configured) return configured;
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && isValidTimeZone(resolved)) return resolved;
  } catch {
    // ignore
  }
  return 'UTC';
}

/**
 * Short display label for the active timezone (e.g. `WIB`, `WITA`, `WIT`, `UTC`, `GMT+7`).
 */
export function getTimeZoneLabel(date: Date = new Date()): string {
  const tz = getConfiguredTimeZone() ?? getDefaultScheduleTimeZone();
  if (KNOWN_TZ_LABELS[tz]) {
    return KNOWN_TZ_LABELS[tz];
  }
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(date);
    const label = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (label) return label;
  } catch {
    // ignore
  }
  return tz;
}

function toDate(value: string | number | Date): Date | null {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats time as `HH:mm:ss` (24-hour, 00-23) in the configured timezone.
 */
export function formatTime(value: string | number | Date): string {
  const d = toDate(value);
  if (!d) return '--:--:--';
  const timeZone = getConfiguredTimeZone();
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).format(d);
}

/**
 * Formats live header clock as `HH:mm:ss <TZ>` (e.g. `11:35:00 WIB`).
 */
export function formatClock(date: Date = new Date()): string {
  return `${formatTime(date)} ${getTimeZoneLabel(date)}`;
}

/**
 * Formats a date+time string in the configured timezone.
 */
export function formatDateTime(value: string | number | Date): string {
  const d = toDate(value);
  if (!d) return '—';
  const timeZone = getConfiguredTimeZone();
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).format(d);
}

/**
 * Formats a date-only string in the configured timezone.
 */
export function formatDate(value: string | number | Date): string {
  const d = toDate(value);
  if (!d) return '—';
  const timeZone = getConfiguredTimeZone();
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(d);
}

/**
 * Formats an hourly bucket window as `HH:00–HH:00` in the configured timezone.
 */
export function formatHourWindow(iso: string): string {
  const start = toDate(iso);
  if (!start) return '--:00–--:00';
  const end = new Date(start.getTime() + 3600_000);
  const timeZone = getConfiguredTimeZone();
  const fmt = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  });
  return `${fmt.format(start)}:00–${fmt.format(end)}:00`;
}
