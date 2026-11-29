import { describe, expect, it } from 'vitest';
import {
  aad,
  changeMasterPassword,
  createAccount,
  decryptBytes,
  decryptJSON,
  deriveLogin,
  encryptBytes,
  encryptJSON,
  fingerprint,
  generatePassword,
  importAesKey,
  newSharedKey,
  parseTotp,
  randomBytes,
  seal,
  splitFields,
  totpCode,
  unlockAccount,
  unseal,
  unwrapSharedKey,
  wrapSharedKey,
  type KdfParams,
} from '../src/core/index.js';

const FAST: KdfParams = { alg: 'argon2id', memoryKiB: 19 * 1024, iterations: 2, parallelism: 1 };

describe('account', () => {
  it('смена мастер-пароля сохраняет ключи и не пускает со старым паролем', async () => {
    const acc = await createAccount('old password 123', FAST);
    await expect(
      changeMasterPassword({ password: 'wrong password', salt: acc.salt, kdf: acc.kdf, protectedKey: acc.protectedKey }, 'x', FAST),
    ).rejects.toThrow();

    const ch = await changeMasterPassword(
      { password: 'old password 123', salt: acc.salt, kdf: acc.kdf, protectedKey: acc.protectedKey },
      'new password 456',
      FAST,
    );
    expect(ch.authHash).toBe(acc.authHash);
    expect(ch.salt).not.toBe(acc.salt);

    const login = await deriveLogin('new password 456', ch.salt, ch.kdf);
    expect(login.authHash).toBe(ch.newAuthHash);
    const { privateKey } = await unlockAccount(login.encKey, ch.protectedKey, acc.protectedPrivateKey);
    const sealed = await seal(acc.publicKey, new Uint8Array([7]), 't');
    expect([...(await unseal(privateKey, sealed, 't'))]).toEqual([7]);

    const oldLogin = await deriveLogin('old password 123', ch.salt, ch.kdf);
    await expect(unlockAccount(oldLogin.encKey, ch.protectedKey, acc.protectedPrivateKey)).rejects.toThrow();
  });

  it('создаёт аккаунт и разблокирует ключи тем же паролем', async () => {
    const acc = await createAccount('correct horse battery staple', FAST);
    const login = await deriveLogin('correct horse battery staple', acc.salt, acc.kdf);
    expect(login.authHash).toBe(acc.authHash);
    const { privateKey } = await unlockAccount(login.encKey, acc.protectedKey, acc.protectedPrivateKey);

    const sealed = await seal(acc.publicKey, new Uint8Array([1, 2, 3]), 'test');
    expect([...(await unseal(privateKey, sealed, 'test'))]).toEqual([1, 2, 3]);
  });

  it('неверный пароль даёт другой authHash и не расшифровывает ключи', async () => {
    const acc = await createAccount('right password!!', FAST);
    const wrong = await deriveLogin('wrong password!!', acc.salt, acc.kdf);
    expect(wrong.authHash).not.toBe(acc.authHash);
    await expect(unlockAccount(wrong.encKey, acc.protectedKey, acc.protectedPrivateKey)).rejects.toThrow();
  });
});

describe('cipher', () => {
  it('шифртекст с другим AAD не расшифровывается', async () => {
    const key = await importAesKey(randomBytes(32));
    const ct = await encryptBytes(key, new TextEncoder().encode('hello'), 'a');
    await expect(decryptBytes(key, ct, 'b')).rejects.toThrow();
    expect(new TextDecoder().decode(await decryptBytes(key, ct, 'a'))).toBe('hello');
  });

  it('изменённый шифртекст отвергается', async () => {
    const key = await importAesKey(randomBytes(32));
    const ct = await encryptBytes(key, new Uint8Array([1, 2, 3, 4]), 'x');
    const [v, iv, body] = ct.split('.');
    await expect(decryptBytes(key, `${v}.${iv}.${body!.slice(0, -4)}AAAA`, 'x')).rejects.toThrow();
  });
});

describe('общие ключи (организация, проект)', () => {
  it('ключ проекта, запечатанный для участника, открывается только им и только с тем же AAD', async () => {
    const alice = await createAccount('alice password', FAST);
    const bob = await createAccount('bob password!!', FAST);
    const projectKey = await newSharedKey();

    const forAlice = await wrapSharedKey(projectKey, alice.publicKey, aad.projectKey('p1', 'alice'));
    const opened = await unwrapSharedKey(alice.privateKey, forAlice, aad.projectKey('p1', 'alice'));
    expect([...opened.raw]).toEqual([...projectKey.raw]);

    await expect(unwrapSharedKey(bob.privateKey, forAlice, aad.projectKey('p1', 'alice'))).rejects.toThrow();
    await expect(unwrapSharedKey(alice.privateKey, forAlice, aad.projectKey('p2', 'alice'))).rejects.toThrow();

    const secret = await encryptJSON(projectKey.key, { password: 's3cret' }, aad.itemSecret('i1'));
    expect(await decryptJSON(opened.key, secret, aad.itemSecret('i1'))).toEqual({ password: 's3cret' });
  });

  it('отпечаток ключа стабилен и читаем', async () => {
    const acc = await createAccount('fingerprint pw', FAST);
    const fp = await fingerprint(acc.publicKey);
    expect(fp).toMatch(/^[0-9A-F]{4}( [0-9A-F]{4}){4}$/);
    expect(await fingerprint(acc.publicKey)).toBe(fp);
  });
});

describe('TOTP', () => {
  const rfc = { secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', digits: 8, period: 30, algorithm: 'SHA-1' as const };

  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ])('T=%i → %s', async (t, code) => {
    expect(await totpCode(rfc, t * 1000)).toBe(code);
  });

  it('разбирает otpauth-ссылки и голые ключи', () => {
    expect(parseTotp('otpauth://totp/GitHub:me?secret=JBSWY3DPEHPK3PXP&issuer=GitHub')).toMatchObject({
      secret: 'JBSWY3DPEHPK3PXP',
      digits: 6,
      period: 30,
    });
    expect(parseTotp('jbsw y3dp ehpk 3pxp')?.secret).toBe('JBSWY3DPEHPK3PXP');
    expect(parseTotp('not a secret!')).toBeNull();
  });
});

describe('шаблоны', () => {
  it('разделяют поля на публичные и секретные', () => {
    const { meta, secret } = splitFields('ssh', { host: 'h', port: '22', username: 'root', password: 'p', privateKey: '' });
    expect(meta).toEqual({ host: 'h', port: '22', username: 'root' });
    expect(secret).toEqual({ password: 'p' });
  });
});

describe('generator', () => {
  it('соблюдает длину и наборы символов', () => {
    for (let i = 0; i < 100; i++) {
      const p = generatePassword({ length: 16, lower: true, upper: true, digits: true, symbols: false });
      expect(p).toHaveLength(16);
      expect(p).toMatch(/^[a-zA-Z0-9]+$/);
    }
  });
});
