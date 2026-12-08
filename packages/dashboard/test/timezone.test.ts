import { describe, it, expect, afterEach } from 'vitest';
import {
  formatClock,
  formatHourWindow,
  formatTime,
  getConfiguredTimeZone,
  getDefaultScheduleTimeZone,
  getTimeZoneLabel,
} from '../src/lib/timezone';

describe('dashboard timezone helpers', () => {
  const originalTz = process.env.TZ;
  const originalPublicTz = process.env.NEXT_PUBLIC_TIMEZONE;

  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;

    if (originalPublicTz === undefined) delete process.env.NEXT_PUBLIC_TIMEZONE;
    else process.env.NEXT_PUBLIC_TIMEZONE = originalPublicTz;

    if (typeof window !== 'undefined') {
      delete (window as { __ENV__?: unknown }).__ENV__;
    }
  });

  it('uses NEXT_PUBLIC_TIMEZONE for WIB formatting (Asia/Jakarta)', () => {
    process.env.NEXT_PUBLIC_TIMEZONE = 'Asia/Jakarta';
    const instant = new Date('2026-12-08T04:30:15.000Z');

    expect(getConfiguredTimeZone()).toBe('Asia/Jakarta');
    expect(getDefaultScheduleTimeZone()).toBe('Asia/Jakarta');
    expect(getTimeZoneLabel(instant)).toBe('WIB');
    expect(formatTime(instant)).toBe('11:30:15');
    expect(formatClock(instant)).toBe('11:30:15 WIB');
    expect(formatHourWindow('2026-12-08T17:00:00.000Z')).toBe('00:00–01:00');
  });

  it('falls back to TZ when NEXT_PUBLIC_TIMEZONE is unset', () => {
    delete process.env.NEXT_PUBLIC_TIMEZONE;
    process.env.TZ = 'Asia/Makassar';
    const instant = new Date('2026-12-08T04:30:15.000Z');

    expect(getConfiguredTimeZone()).toBe('Asia/Makassar');
    expect(getTimeZoneLabel(instant)).toBe('WITA');
    expect(formatTime(instant)).toBe('12:30:15');
  });

  it('returns undefined for invalid timezone without throwing', () => {
    process.env.NEXT_PUBLIC_TIMEZONE = 'Not/A_Real_Zone';
    expect(getConfiguredTimeZone()).toBeUndefined();
  });
});
