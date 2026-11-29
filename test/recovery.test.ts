import { describe, expect, it } from 'vitest';
import {
  createRecoveryKit,
  decryptExport,
  encryptExport,
  importFile,
  ImportError,
  isRecoveryKey,
  openRecovery,
  recoveryAuthFor,
  type KdfParams,
  type PasstuckExport,
} from '../src/core/index.js';

const FAST: KdfParams = { alg: 'argon2id', memoryKiB: 19456, iterations: 2, parallelism: 1 };

describe('ключ відновлення', () => {
  it('відкриває ключ користувача і терпить неточне введення', async () => {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const kit = await createRecoveryKit(raw);
    expect(kit.code).toMatch(/^([A-Z0-9]{4}-){7}[A-Z0-9]{4}$/);
    expect(isRecoveryKey(kit.code)).toBe(true);
    const sloppy = kit.code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    expect(isRecoveryKey(sloppy)).toBe(true);
    expect(await recoveryAuthFor(sloppy)).toBe(kit.recoveryAuth);
    expect([...(await openRecovery(sloppy, kit.recoveryKey))]).toEqual([...raw]);
    expect(isRecoveryKey(kit.code.slice(0, -2))).toBe(false);
    const other = await createRecoveryKit(raw);
    await expect(openRecovery(other.code, kit.recoveryKey)).rejects.toThrow();
  });
});

describe('експорт Passtuck', () => {
  const data: PasstuckExport = {
    format: 'passtuck',
    version: 1,
    exportedAt: '2026-11-29T00:00:00.000Z',
    team: 'Studio',
    items: [
      { type: 'login', name: 'GitHub', folder: 'Work / Dev', fields: { url: 'https://github.com', username: 'max', password: 's3cret' }, notes: 'n', tags: ['dev'], favorite: true },
      { type: 'bogus', name: 'Skip me', folder: null, fields: {}, notes: '' },
    ],
  };

  it('відкритий JSON імпортується назад з тегами й обраним', async () => {
    const r = await importFile('passtuck.json', new TextEncoder().encode(JSON.stringify(data)));
    expect(r.source).toBe('passtuck');
    expect(r.skipped).toBe(1);
    expect(r.items).toEqual([
      { type: 'login', name: 'GitHub', folder: 'Work / Dev', fields: { url: 'https://github.com', username: 'max', password: 's3cret' }, notes: 'n', tags: ['dev'], favorite: true },
    ]);
  });

  it('зашифрований файл потребує правильного пароля', async () => {
    const file = await encryptExport(data, 'file password', FAST);
    expect(JSON.stringify(file)).not.toContain('s3cret');
    expect((await decryptExport(file, 'file password')).items[0]!.name).toBe('GitHub');
    const bytes = new TextEncoder().encode(JSON.stringify(file));
    await expect(importFile('x.json', bytes)).rejects.toMatchObject({ code: 'password_required' });
    await expect(importFile('x.json', bytes, 'nope')).rejects.toBeInstanceOf(ImportError);
    const r = await importFile('x.json', bytes, 'file password');
    expect(r.items).toHaveLength(1);
  });
});
