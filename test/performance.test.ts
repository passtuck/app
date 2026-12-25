import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeMasterKey, deriveMasterKey, setMasterKeyRunner } from '../src/core/kdf';
import { limitForScroll, nextLimit } from '../src/gradual';

const KDF = { alg: 'argon2id', memoryKiB: 19 * 1024, iterations: 2, parallelism: 1 } as const;
const SALT = 'AAAAAAAAAAAAAAAAAAAAAA==';

afterEach(() => {
  setMasterKeyRunner(null);
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('master key runner', () => {
  it('rejects weak parameters before calling the runner', async () => {
    const runner = vi.fn();
    setMasterKeyRunner(runner);
    await expect(deriveMasterKey('password', SALT, { ...KDF, iterations: 1 })).rejects.toThrow('weak_kdf');
    expect(runner).not.toHaveBeenCalled();
  });

  it('falls back to the same key when the worker fails to start', async () => {
    const terminate = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        onerror: (() => void) | null = null;
        terminate = terminate;
        postMessage() {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    const { runMasterKey } = await import('../src/kdfThread');
    expect(await runMasterKey('password', SALT, KDF)).toEqual(await computeMasterKey('password', SALT, KDF));
    expect(terminate).toHaveBeenCalledOnce();
  });
});

describe('gradual list', () => {
  it('starts over after the list shrinks', () => {
    expect(nextLimit(1000, 0)).toBe(60);
    expect(nextLimit(1000, 300)).toBe(300);
    expect(nextLimit(60, 1000)).toBe(60);
  });

  it('covers the scrolled area and never exceeds the total', () => {
    expect(limitForScroll(60, 1000, 50, 10_000)).toBe(240);
    expect(limitForScroll(60, 1000, 50, 50_000)).toBe(1000);
    expect(limitForScroll(500, 1000, 50, 1000)).toBe(500);
    expect(limitForScroll(60, 1000, 0, 10_000)).toBe(60);
  });
});
