import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAccount,
  createRecoveryKit,
  decryptBytes,
  deriveLogin,
  exportUserKeyRaw,
  importAesKey,
  newSecretKey,
  normalizeSecretKey,
  protectUserKey,
  secretKeyId,
  unwrapSecretKey,
  wrapSecretKey,
  type KdfParams,
} from '../src/core/index.js';
import { ApiError, type Credentials, type SecretKeyChange } from '../src/api';
import type { Session } from '../src/session';

const FAST: KdfParams = { alg: 'argon2id', memoryKiB: 19456, iterations: 2, parallelism: 1 };
const EMAIL = 'user@example.com';
const PASSWORD = 'correct horse battery';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { api } = await import('../src/api');
const sk = await import('../src/secretKey');
const { pendingSecretKey, storedSecretKey, storeSecretKey, forgetAccount } = await import('../src/persist');

let server: Credentials & { authHash: string; protectedKey: string };
let session: Session;
let raw: Uint8Array;

async function setup() {
  const acc = await createAccount(PASSWORD, FAST);
  const { encKey, authHash } = await deriveLogin(PASSWORD, acc.salt, acc.kdf);
  raw = await exportUserKeyRaw(encKey, acc.protectedKey);
  server = { salt: acc.salt, kdf: acc.kdf, protectedKey: acc.protectedKey, secretKeyId: null, protectedSecretKey: null, authHash };
  session = { userId: 'u', email: EMAIL, token: 't', userKey: acc.userKey, privateKey: acc.privateKey, publicKey: acc.publicKey, salt: acc.salt, kdf: acc.kdf, protectedKey: acc.protectedKey, locale: null };
}

const accept = async (_t: string, c: SecretKeyChange) => {
  if (c.authHash !== server.authHash) throw new ApiError(401, 'invalid_password');
  server = { ...c, authHash: c.newAuthHash };
  return { ok: true as const };
};

beforeEach(async () => {
  vi.restoreAllMocks();
  store.clear();
  await setup();
  vi.spyOn(api, 'credentials').mockImplementation(async () => {
    const { salt, kdf, secretKeyId, protectedSecretKey } = server;
    return { salt, kdf, secretKeyId, protectedSecretKey };
  });
  vi.spyOn(api, 'checkCredentials').mockImplementation(async (_t, authHash) => {
    if (authHash !== server.authHash) throw new ApiError(401, 'invalid_password');
    return { protectedKey: server.protectedKey };
  });
  vi.spyOn(api, 'setSecretKey').mockImplementation(accept);
});

describe('секретний ключ: криптографія', () => {
  it('змінює обидва похідні ключі й не чіпає вхід без нього', async () => {
    const { salt } = server;
    const plain = await deriveLogin(PASSWORD, salt, FAST);
    const key = newSecretKey();
    const a = await deriveLogin(PASSWORD, salt, FAST, key);
    const b = await deriveLogin(PASSWORD, salt, FAST, newSecretKey());
    expect(new Set([plain.authHash, a.authHash, b.authHash]).size).toBe(3);
    expect(plain.authHash).toBe(server.authHash);
    const sealed = await protectUserKey(PASSWORD, raw, FAST, key);
    const wrong = await deriveLogin(PASSWORD, sealed.salt, FAST);
    await expect(decryptBytes(wrong.encKey, sealed.protectedKey, 'user/key/v1')).rejects.toThrow();
  });

  it('старий вхід має сталий результат', async () => {
    const r = await deriveLogin('test password 123', btoa('0123456789abcdef'), FAST);
    expect(r.authHash).toMatchInlineSnapshot(`"zF3Ab+82DrkbcoYgAvVSQZ89fLGinAf/JSaqMk3t8qg="`);
  });

  it('терпить неточне введення, але не приймає сміття', async () => {
    const key = newSecretKey();
    expect(key).toMatch(/^SK(-[A-Z0-9]{4}){8}$/);
    const id = await secretKeyId(key);
    expect(id).toMatch(/^[A-Z0-9]{6}$/);
    for (const v of [key.toLowerCase(), key.replace(/-/g, ' '), key.slice(3), ` ${key}\n`, key.replace(/0/g, 'O').replace(/1/g, 'l')]) {
      expect(normalizeSecretKey(v)).toBe(key);
      expect(await secretKeyId(v)).toBe(id);
    }
    fc.assert(fc.property(fc.string(), (s) => {
      const n = normalizeSecretKey(s);
      expect(n === null || normalizeSecretKey(n) === n).toBe(true);
    }), { numRuns: 5000 });
    await expect(deriveLogin(PASSWORD, server.salt, FAST, 'nonsense')).rejects.toThrow('bad_secret_key');
    await expect(deriveLogin(PASSWORD, server.salt, FAST, '')).rejects.toThrow('bad_secret_key');
  });

  it('помилка в одному символі завжди помітна', async () => {
    const key = newSecretKey();
    const id = await secretKeyId(key);
    for (let i = 3; i < key.length; i++) {
      if (key[i] === '-') continue;
      const typo = key.slice(0, i) + (key[i] === 'A' ? 'B' : 'A') + key.slice(i + 1);
      expect(await secretKeyId(typo)).not.toBe(id);
    }
  });

  it('обгортається ключем користувача', async () => {
    const key = newSecretKey();
    const userKey = await importAesKey(raw);
    const wrapped = await wrapSecretKey(userKey, key);
    expect(await unwrapSecretKey(userKey, wrapped)).toBe(key);
    await expect(unwrapSecretKey(await importAesKey(crypto.getRandomValues(new Uint8Array(32))), wrapped)).rejects.toThrow();
  });
});

describe('секретний ключ: увімкнення і синхронізація', () => {
  const enable = async () => {
    const p = await sk.prepareSecretKey(session, PASSWORD);
    await sk.enableSecretKey(session, p);
    return p.key;
  };

  it('нічого не змінює, доки не підтверджено', async () => {
    const before = { ...server };
    await sk.prepareSecretKey(session, PASSWORD);
    expect(server).toEqual(before);
    expect(storedSecretKey(EMAIL)).toBeNull();
  });

  it('вмикається, відкриває той самий ключ і вимикається', async () => {
    const key = await enable();
    expect(storedSecretKey(EMAIL)).toBe(key);
    const v = await sk.verifyMaster(session, PASSWORD);
    expect([...v.raw]).toEqual([...raw]);
    await expect(sk.verifyMaster(session, 'wrong password')).rejects.toMatchObject({ code: 'invalid_password' });
    expect(await sk.revealSecretKey(session, PASSWORD)).toBe(key);
    await sk.disableSecretKey(session, PASSWORD);
    expect(server.secretKeyId).toBeNull();
    expect(storedSecretKey(EMAIL)).toBeNull();
    expect([...(await sk.verifyMaster(session, PASSWORD)).raw]).toEqual([...raw]);
  });

  it('хибний пароль нічого не вмикає', async () => {
    await expect(sk.prepareSecretKey(session, 'nope nope nope')).rejects.toMatchObject({ code: 'invalid_password' });
    expect(api.setSecretKey).not.toHaveBeenCalled();
  });

  it('інший пристрій зі старим сеансом отримує ключ сам', async () => {
    const key = await enable();
    storeSecretKey(EMAIL, null);
    await sk.currentCredentials(session);
    expect(storedSecretKey(EMAIL)).toBe(key);
  });

  it('відмова сервера прибирає ключ, обрив після успіху — залишає', async () => {
    vi.mocked(api.setSecretKey).mockRejectedValueOnce(new ApiError(409, 'recovery_required'));
    await expect(enable()).rejects.toMatchObject({ code: 'recovery_required' });
    expect(storedSecretKey(EMAIL)).toBeNull();
    vi.mocked(api.setSecretKey).mockImplementationOnce(async (t, c) => {
      await accept(t, c);
      throw new ApiError(0, 'network_error');
    });
    const key = await enable();
    expect(storedSecretKey(EMAIL)).toBe(key);
    expect(await secretKeyId(key)).toBe(server.secretKeyId);
  });

  it('повний обрив зв’язку не губить ключ і не вважає його ввімкненим', async () => {
    const p = await sk.prepareSecretKey(session, PASSWORD);
    const credentials = vi.mocked(api.credentials).getMockImplementation()!;
    vi.mocked(api.setSecretKey).mockRejectedValue(new ApiError(0, 'network_error'));
    vi.mocked(api.credentials).mockRejectedValue(new ApiError(0, 'network_error'));
    await expect(sk.enableSecretKey(session, p)).rejects.toMatchObject({ code: 'network_error' });
    expect(storedSecretKey(EMAIL)).toBeNull();
    expect(pendingSecretKey(EMAIL)).toBe(p.key);
    expect(await sk.resolveSecretKey(EMAIL, null)).toBeNull();
    expect(await sk.resolveSecretKey(EMAIL, p.change.secretKeyId)).toBe(p.key);
    vi.mocked(api.credentials).mockImplementation(credentials);
    expect([...(await sk.verifyMaster(session, PASSWORD)).raw]).toEqual([...raw]);
    await accept('t', p.change);
    const bare = { ...session, userKey: undefined };
    expect([...(await sk.verifyMaster(bare, PASSWORD)).raw]).toEqual([...raw]);
    expect(storedSecretKey(EMAIL)).toBe(p.key);
    expect(pendingSecretKey(EMAIL)).toBeNull();
  });

  it('сервер не може тихо вимкнути ключ у відкритому сеансі', async () => {
    await enable();
    const was = await createRecoveryKit(raw);
    expect(was.code).toBeTruthy();
    server = { ...server, secretKeyId: null, protectedSecretKey: null };
    await expect(sk.verifyMaster(session, PASSWORD)).rejects.toMatchObject({ code: 'secret_key_changed' });
  });

  it('зміна пароля зберігає секретний ключ', async () => {
    const key = await enable();
    const spy = vi.spyOn(api, 'changePassword').mockResolvedValue({ ok: true });
    await sk.changePassword(session, PASSWORD, 'another long password');
    const body = spy.mock.calls[0]![1];
    expect(body.secretKeyId).toBe(await secretKeyId(key));
    const next = await deriveLogin('another long password', body.salt, body.kdf, key);
    expect(next.authHash).toBe(body.newAuthHash);
    expect([...(await exportUserKeyRaw(next.encKey, body.protectedKey))]).toEqual([...raw]);
  });
});

describe('секретний ключ: вхід', () => {
  it('питає ключ лише тоді, коли треба', async () => {
    const key = newSecretKey();
    const id = await secretKeyId(key);
    expect(await sk.resolveSecretKey(EMAIL, null)).toBeNull();
    expect(await sk.resolveSecretKey(EMAIL, undefined)).toBeNull();
    await expect(sk.resolveSecretKey(EMAIL, id)).rejects.toMatchObject({ reason: 'required' });
    await expect(sk.resolveSecretKey(EMAIL, id, { key: newSecretKey() })).rejects.toMatchObject({ reason: 'required' });
    expect(await sk.resolveSecretKey(EMAIL, id, { key: key.toLowerCase() })).toBe(key);
    storeSecretKey(EMAIL, key);
    expect(await sk.resolveSecretKey(EMAIL, id)).toBe(key);
    await expect(sk.resolveSecretKey(EMAIL, id, { withoutKey: true })).resolves.toBe(key);
    await expect(sk.resolveSecretKey(EMAIL, null)).rejects.toMatchObject({ reason: 'off' });
    expect(await sk.resolveSecretKey(EMAIL, null, { withoutKey: true })).toBeNull();
    storeSecretKey(EMAIL, newSecretKey());
    await expect(sk.resolveSecretKey(EMAIL, id)).rejects.toMatchObject({ reason: 'required' });
    expect(await sk.resolveSecretKey(EMAIL, id, { key })).toBe(key);
  });

  it('ключі акаунтів не змішуються', () => {
    storeSecretKey(EMAIL, 'a');
    storeSecretKey('b@example.com', 'b');
    storeSecretKey('__proto__', 'c');
    forgetAccount(EMAIL);
    expect(storedSecretKey(EMAIL)).toBeNull();
    expect(storedSecretKey('b@example.com')).toBe('b');
    expect(storedSecretKey('constructor')).toBeNull();
    store.set('passtuck.secretKeys', '{broken');
    expect(storedSecretKey(EMAIL)).toBeNull();
  });

  it('посилання з QR розбирається лише повним', () => {
    const key = newSecretKey();
    const link = sk.secretKeyLink('https://app.passtuck.com', 'a+b@example.com', key);
    expect(sk.parseSecretKeyLink(new URL(link).hash)).toEqual({ key, email: 'a+b@example.com' });
    expect(new URL(link).search).toBe('');
    for (const bad of ['', '#sk=', '#sk=abc&e=a@b.c', `#sk=${key}`, `#sk=${key}&e=nope`]) expect(sk.parseSecretKeyLink(bad)).toBeNull();
  });
});

describe('секретний ключ: відновлення', () => {
  it('зберігає ключ і не дає серверу тихо його прибрати', async () => {
    const key = newSecretKey();
    const id = await secretKeyId(key);
    const wrapped = await wrapSecretKey(await importAesKey(raw), key);
    expect(await sk.keyForRecovery(EMAIL, raw, { secretKeyId: id, protectedSecretKey: wrapped }, false)).toBe(key);
    expect(await sk.keyForRecovery(EMAIL, raw, {}, false)).toBeNull();
    await expect(sk.keyForRecovery(EMAIL, raw, { secretKeyId: id, protectedSecretKey: 'v1.bad.bad' }, false)).rejects.toMatchObject({ reason: 'off' });
    const foreign = await wrapSecretKey(await importAesKey(raw), newSecretKey());
    await expect(sk.keyForRecovery(EMAIL, raw, { secretKeyId: id, protectedSecretKey: foreign }, false)).rejects.toMatchObject({ reason: 'off' });
    expect(await sk.keyForRecovery(EMAIL, raw, { secretKeyId: id, protectedSecretKey: null }, true)).toBeNull();
    storeSecretKey(EMAIL, key);
    expect(await sk.keyForRecovery(EMAIL, raw, { secretKeyId: id, protectedSecretKey: 'v1.bad.bad' }, false)).toBe(key);
    await expect(sk.keyForRecovery(EMAIL, raw, { secretKeyId: null }, false)).rejects.toMatchObject({ reason: 'off' });
    expect(await sk.keyForRecovery(EMAIL, raw, { secretKeyId: null }, true)).toBeNull();
  });
});

describe('секретний ключ: Telegram', () => {
  it('відповідь для іншої пошти відхиляється і не чіпає чужий ключ', async () => {
    vi.stubGlobal('location', new URL('http://localhost/login'));
    const { telegramLogin } = await import('../src/session');
    const other = newSecretKey();
    storeSecretKey('other@example.com', other);
    vi.spyOn(api, 'telegramLogin').mockResolvedValue({ token: 't', userId: 'u', email: 'other@example.com', protectedKey: server.protectedKey, publicKey: session.publicKey, protectedPrivateKey: '', locale: null });
    await expect(telegramLogin('init', PASSWORD, { email: EMAIL, salt: server.salt, kdf: server.kdf })).rejects.toMatchObject({ code: 'telegram_invalid' });
    expect(storedSecretKey('other@example.com')).toBe(other);
  });
});
