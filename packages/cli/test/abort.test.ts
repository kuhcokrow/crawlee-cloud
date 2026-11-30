import { describe, it, expect } from 'vitest';
import { resolveAbortStatuses, abortCommand } from '../src/commands/abort.js';

describe('resolveAbortStatuses', () => {
  it('defaults to both READY and RUNNING', () => {
    expect(resolveAbortStatuses()).toEqual(['READY', 'RUNNING']);
    expect(resolveAbortStatuses('all')).toEqual(['READY', 'RUNNING']);
    expect(resolveAbortStatuses('ALL')).toEqual(['READY', 'RUNNING']);
  });

  it('maps running and queued/ready individually', () => {
    expect(resolveAbortStatuses('running')).toEqual(['RUNNING']);
    expect(resolveAbortStatuses('queued')).toEqual(['READY']);
    expect(resolveAbortStatuses('ready')).toEqual(['READY']);
  });

  it('rejects unknown status filters', () => {
    expect(() => resolveAbortStatuses('succeeded')).toThrow(/Invalid --status/);
  });
});

describe('abortCommand definition', () => {
  it('exposes --all, --actor, --status, --org, and --yes options', () => {
    const flags = abortCommand.options.map((o) => o.long);
    expect(flags).toEqual(
      expect.arrayContaining(['--all', '--actor', '--status', '--org', '--yes'])
    );
  });
});
