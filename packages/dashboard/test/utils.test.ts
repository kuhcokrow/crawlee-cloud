/**
 * Tests for cn() and formatBytes() utilities.
 */
import { describe, it, expect } from 'vitest';
import { cn, formatBytes } from '@/lib/utils';

describe('cn', () => {
  it('joins plain class strings', () => {
    expect(cn('a', 'b')).toBe('a b');
  });

  it('honors conditional clsx shapes', () => {
    expect(cn('base', { active: true, hidden: false }, ['extra'])).toBe('base active extra');
  });

  it('lets later Tailwind utilities win conflicts', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
    expect(cn('text-red-500', 'text-blue-500')).toBe('text-blue-500');
  });

  it('ignores null/undefined inputs', () => {
    expect(cn(undefined, null, 'kept')).toBe('kept');
  });
});

describe('formatBytes', () => {
  it('returns em-dash for null, undefined, negative, or non-finite inputs', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(undefined)).toBe('—');
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('formats zero and sub-kilobyte counts as B', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('formats KB, MB, GB, and TB cleanly', () => {
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(15 * 1024)).toBe('15 KB');
    expect(formatBytes(512 * 1024)).toBe('512 KB');
    expect(formatBytes(1024 * 1024)).toBe('1 MB');
    expect(formatBytes(14.8 * 1024 * 1024)).toBe('14.8 MB');
    expect(formatBytes(1.25 * 1024 * 1024 * 1024)).toBe('1.25 GB');
    expect(formatBytes(2 * 1024 ** 4)).toBe('2 TB');
  });
});
