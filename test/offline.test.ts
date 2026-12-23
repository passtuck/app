import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api';
import { cached, enableOfflineCache, isOffline, reportNetwork } from '../src/offline';

describe('offline cache', () => {
  it('passes through until enabled', async () => {
    await expect(cached('k', () => Promise.reject(new ApiError(0, 'network_error')))).rejects.toThrow('network_error');
  });

  it('serves the last response when the server is unreachable, per user', async () => {
    const data = new Map<string, unknown>();
    enableOfflineCache({ get: async (k) => data.get(k), set: async (k, v) => void data.set(k, v) }, 'user-1');
    expect(await cached('orgs', async () => ['a'])).toEqual(['a']);
    expect(isOffline()).toBe(false);
    expect(await cached('orgs', () => Promise.reject(new ApiError(0, 'network_error')))).toEqual(['a']);
    expect(isOffline()).toBe(true);
    await expect(cached('other', () => Promise.reject(new ApiError(403, 'forbidden')))).rejects.toThrow('forbidden');
    expect(await cached('orgs', async () => ['b'])).toEqual(['a']);
    reportNetwork(true);
    expect(await cached('orgs', async () => ['b'])).toEqual(['b']);
    expect(isOffline()).toBe(false);
    enableOfflineCache({ get: async (k) => data.get(k), set: async (k, v) => void data.set(k, v) }, 'user-2');
    await expect(cached('orgs', () => Promise.reject(new ApiError(0, 'network_error')))).rejects.toThrow('network_error');
  });
});
