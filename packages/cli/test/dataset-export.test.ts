import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import fs from 'fs-extra';
import path from 'path';
import os from 'os';
import { formatDatasetItems } from '../src/commands/dataset.js';
import { buildAuthHeaders } from '../src/utils/config.js';

describe('formatDatasetItems', () => {
  it('formats items as pretty JSON', () => {
    const out = formatDatasetItems([{ a: 1 }, { a: 2 }], 'json');
    expect(JSON.parse(out)).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('formats items as JSONL (one JSON object per line)', () => {
    const out = formatDatasetItems([{ id: 1 }, { id: 2 }], 'jsonl');
    expect(out).toBe('{"id":1}\n{"id":2}');
  });

  it('formats heterogeneous objects as RFC-4180 CSV with full column union and escaping', () => {
    const out = formatDatasetItems(
      [
        { title: 'Hello, "World"', price: 10 },
        { title: 'Line1\nLine2', extra: { nested: true } },
      ],
      'csv'
    );
    const lines = out.split('\n');
    expect(lines[0]).toBe('title,price,extra');
    expect(lines[1]).toBe('"Hello, ""World""",10,');
    // Second row has an embedded newline inside quotes
    expect(out).toContain('"Line1\nLine2",,"{""nested"":true}"');
  });

  it('returns empty string for empty CSV export', () => {
    expect(formatDatasetItems([], 'csv')).toBe('');
  });

  it('handles primitive array items in CSV format', () => {
    expect(formatDatasetItems(['alpha', 'beta,gamma'], 'csv')).toBe('value\nalpha\n"beta,gamma"');
  });
});

describe('buildAuthHeaders & profile orgId resolution', () => {
  const SAVED = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    CRAWLEE_CLOUD_ORG_ID: process.env.CRAWLEE_CLOUD_ORG_ID,
  };
  const scratchRoots: string[] = [];

  beforeEach(() => {
    delete process.env.CRAWLEE_CLOUD_ORG_ID;
  });

  afterAll(async () => {
    if (SAVED.HOME === undefined) delete process.env.HOME;
    else process.env.HOME = SAVED.HOME;
    if (SAVED.USERPROFILE === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = SAVED.USERPROFILE;
    if (SAVED.CRAWLEE_CLOUD_ORG_ID === undefined) delete process.env.CRAWLEE_CLOUD_ORG_ID;
    else process.env.CRAWLEE_CLOUD_ORG_ID = SAVED.CRAWLEE_CLOUD_ORG_ID;
    await Promise.all(scratchRoots.map((d) => fs.remove(d)));
  });

  it('omits x-org-id when neither config nor override specifies an org', () => {
    expect(buildAuthHeaders({ token: 'tok-1' })).toEqual({
      Authorization: 'Bearer tok-1',
    });
  });

  it('includes x-org-id from config and lets explicit override win (or personal clear it)', () => {
    expect(buildAuthHeaders({ token: 'tok-1', orgId: 'org-default' })).toEqual({
      Authorization: 'Bearer tok-1',
      'x-org-id': 'org-default',
    });
    expect(buildAuthHeaders({ token: 'tok-1', orgId: 'org-default' }, 'org-override')).toEqual({
      Authorization: 'Bearer tok-1',
      'x-org-id': 'org-override',
    });
    expect(buildAuthHeaders({ token: 'tok-1', orgId: 'org-default' }, 'personal')).toEqual({
      Authorization: 'Bearer tok-1',
    });
  });

  it('persists orgId via setProfileOrg and respects CRAWLEE_CLOUD_ORG_ID env override', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'crc-org-test-'));
    scratchRoots.push(home);
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    vi.resetModules();
    const mod = await import('../src/utils/config.js');

    await mod.saveConfig({ apiBaseUrl: 'https://api.example.com', token: 'tok-abc' });
    await mod.setProfileOrg('org-team-1');
    expect((await mod.getConfig()).orgId).toBe('org-team-1');

    const listed = await mod.listProfiles();
    expect(listed[0]?.orgId).toBe('org-team-1');

    // Env override beats profile
    process.env.CRAWLEE_CLOUD_ORG_ID = 'org-ci-override';
    expect((await mod.getConfig()).orgId).toBe('org-ci-override');

    // Clearing orgId reverts to personal workspace
    delete process.env.CRAWLEE_CLOUD_ORG_ID;
    await mod.setProfileOrg(undefined);
    expect((await mod.getConfig()).orgId).toBeUndefined();
  });
});
