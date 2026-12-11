import { describe, it, expect } from 'vitest';
import {
  isoToLocalInput,
  localInputToIso,
  parseTimeRangePreset,
  resolveTimeBounds,
} from '../src/lib/run-time-filter';

describe('run-time-filter helpers', () => {
  it('parses valid presets and falls back cleanly', () => {
    expect(parseTimeRangePreset('24h')).toBe('24h');
    expect(parseTimeRangePreset('today')).toBe('today');
    expect(parseTimeRangePreset('custom')).toBe('custom');
    expect(parseTimeRangePreset('invalid')).toBe('all');
    expect(parseTimeRangePreset(null, true)).toBe('custom');
    expect(parseTimeRangePreset(null, false)).toBe('all');
  });

  it('converts datetime-local input to ISO UTC in WIB (Asia/Jakarta) and round-trips', () => {
    const startIso = localInputToIso('2026-12-11T09:00', { timeZone: 'Asia/Jakarta' });
    expect(startIso).toBe('2026-12-11T02:00:00.000Z');
    expect(isoToLocalInput(startIso, 'Asia/Jakarta')).toBe('2026-12-11T09:00');

    const endIso = localInputToIso('2026-12-11T10:30', {
      endOfMinute: true,
      timeZone: 'Asia/Jakarta',
    });
    expect(endIso).toBe('2026-12-11T03:30:59.999Z');
    expect(isoToLocalInput(endIso, 'Asia/Jakarta')).toBe('2026-12-11T10:30');
  });

  it('resolves "today" preset using midnight in the configured timezone', () => {
    // 2026-12-11 09:45 WIB = 2026-12-11 02:45 UTC
    // Midnight WIB is 2026-12-10 17:00:00.000Z
    const nowMs = Date.parse('2026-12-11T02:45:00.000Z');
    const bounds = resolveTimeBounds('today', null, null, {
      nowMs,
      timeZone: 'Asia/Jakarta',
    });
    expect(bounds).toEqual({ since: '2026-12-10T17:00:00.000Z' });
  });

  it('resolves rolling presets relative to nowMs', () => {
    const nowMs = Date.parse('2026-12-11T12:00:00.000Z');
    expect(resolveTimeBounds('all', null, null, { nowMs })).toEqual({});
    expect(resolveTimeBounds('1h', null, null, { nowMs })).toEqual({
      since: '2026-12-11T11:00:00.000Z',
    });
    expect(resolveTimeBounds('6h', null, null, { nowMs })).toEqual({
      since: '2026-12-11T06:00:00.000Z',
    });
    expect(resolveTimeBounds('24h', null, null, { nowMs })).toEqual({
      since: '2026-12-10T12:00:00.000Z',
    });
    expect(resolveTimeBounds('7d', null, null, { nowMs })).toEqual({
      since: '2026-12-04T12:00:00.000Z',
    });
    expect(resolveTimeBounds('30d', null, null, { nowMs })).toEqual({
      since: '2026-11-11T12:00:00.000Z',
    });
  });

  it('resolves custom bounds and ignores invalid ISO strings', () => {
    expect(
      resolveTimeBounds('custom', '2026-12-11T02:00:00.000Z', '2026-12-11T05:00:00.000Z')
    ).toEqual({
      since: '2026-12-11T02:00:00.000Z',
      until: '2026-12-11T05:00:00.000Z',
    });
    expect(resolveTimeBounds('custom', 'not-a-date', null)).toEqual({});
  });
});
