/**
 * Tests for networkUsageBytesFromStats (docker.ts) — extracting cumulative
 * container network RX/TX byte counters from Docker stats snapshots.
 */
import { describe, it, expect } from 'vitest';
import { networkUsageBytesFromStats } from '../src/docker.js';

describe('networkUsageBytesFromStats', () => {
  it('reads rx_bytes and tx_bytes from a single eth0 interface', () => {
    const stats = {
      networks: {
        eth0: { rx_bytes: 1_500_000, tx_bytes: 250_000 },
      },
    };
    expect(networkUsageBytesFromStats(stats)).toEqual({
      rxBytes: 1_500_000,
      txBytes: 250_000,
      totalBytes: 1_750_000,
    });
  });

  it('sums multiple non-loopback interfaces and ignores loopback (lo)', () => {
    const stats = {
      networks: {
        lo: { rx_bytes: 999_999, tx_bytes: 999_999 },
        eth0: { rx_bytes: 1000, tx_bytes: 400 },
        eth1: { rx_bytes: 2500, tx_bytes: 600 },
      },
    };
    expect(networkUsageBytesFromStats(stats)).toEqual({
      rxBytes: 3500,
      txBytes: 1000,
      totalBytes: 4500,
    });
  });

  it('falls back to legacy singular stats.network when stats.networks is absent', () => {
    const stats = {
      network: { rx_bytes: 8192, tx_bytes: 1024 },
    };
    expect(networkUsageBytesFromStats(stats)).toEqual({
      rxBytes: 8192,
      txBytes: 1024,
      totalBytes: 9216,
    });
  });

  it('handles zero counters as valid measurements', () => {
    expect(
      networkUsageBytesFromStats({
        networks: { eth0: { rx_bytes: 0, tx_bytes: 0 } },
      })
    ).toEqual({
      rxBytes: 0,
      txBytes: 0,
      totalBytes: 0,
    });
  });

  it('returns null when network stats are missing, empty, or malformed', () => {
    expect(networkUsageBytesFromStats(undefined)).toBeNull();
    expect(networkUsageBytesFromStats(null)).toBeNull();
    expect(networkUsageBytesFromStats({})).toBeNull();
    expect(networkUsageBytesFromStats({ networks: {} })).toBeNull();
    expect(
      networkUsageBytesFromStats({ networks: { lo: { rx_bytes: 100, tx_bytes: 100 } } })
    ).toBeNull();
    expect(
      networkUsageBytesFromStats({
        networks: { eth0: { rx_bytes: -5, tx_bytes: Number.NaN } },
      })
    ).toBeNull();
    expect(
      networkUsageBytesFromStats({
        networks: { eth0: { rx_bytes: 'bad', tx_bytes: Infinity } },
      })
    ).toBeNull();
  });
});
