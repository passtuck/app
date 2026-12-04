import { describe, expect, it } from 'vitest';
import {
  encryptBytes,
  fingerprint,
  fromB64,
  generateKeyPair,
  generateUserKeys,
  importAesKey,
  importPrivateKey,
  isHybridPublicKey,
  randomBytes,
  seal,
  toB64,
  unlockPrivateKey,
  unseal,
  upgradeUserKeys,
} from '../src/core/index.js';

async function legacyAccount() {
  const userKey = await importAesKey(randomBytes(32));
  const pair = await generateKeyPair();
  const protectedPrivateKey = await encryptBytes(userKey, pair.privateKeyPkcs8, 'user/private-key/v1');
  return { userKey, publicKey: pair.publicKey, protectedPrivateKey };
}

function flipByte(sealed: string, part: number): string {
  const parts = sealed.split('.');
  const bytes = fromB64(parts[part]!);
  bytes[0] = bytes[0]! ^ 1;
  parts[part] = toB64(bytes);
  return parts.join('.');
}

describe('постквантовая гибридная схема', () => {
  it('новые ключи гибридные, запечатка s2 открывается', async () => {
    const userKey = await importAesKey(randomBytes(32));
    const keys = await generateUserKeys(userKey);
    expect(isHybridPublicKey(keys.publicKey)).toBe(true);
    expect(keys.privateKey.pq).not.toBeNull();

    const sealed = await seal(keys.publicKey, new Uint8Array([1, 2, 3]), 'aad');
    expect(sealed.startsWith('s2.')).toBe(true);
    const priv = await unlockPrivateKey(userKey, keys.protectedPrivateKey);
    expect([...(await unseal(priv, sealed, 'aad'))]).toEqual([1, 2, 3]);
    await expect(unseal(priv, sealed, 'other')).rejects.toThrow();
  });

  it('подмена шифртекста ML-KEM или ECDH ломает расшифровку', async () => {
    const userKey = await importAesKey(randomBytes(32));
    const keys = await generateUserKeys(userKey);
    const sealed = await seal(keys.publicKey, new Uint8Array([9]), 'aad');
    await expect(unseal(keys.privateKey, flipByte(sealed, 2), 'aad')).rejects.toThrow();
    await expect(unseal(keys.privateKey, flipByte(sealed, 1), 'aad')).rejects.toThrow();
  });

  it('апгрейд старого ключа сохраняет EC-часть, старые s1 открываются, новые идут в s2', async () => {
    const legacy = await legacyAccount();
    const oldSealed = await seal(legacy.publicKey, new Uint8Array([4, 2]), 'k');
    expect(oldSealed.startsWith('s1.')).toBe(true);

    const up = await upgradeUserKeys(legacy.userKey, legacy.publicKey, legacy.protectedPrivateKey);
    expect(up).not.toBeNull();
    expect(up!.publicKey.split('.')[1]).toBe(legacy.publicKey);
    expect(await fingerprint(up!.publicKey)).toBe(await fingerprint(legacy.publicKey));

    const priv = await unlockPrivateKey(legacy.userKey, up!.protectedPrivateKey);
    expect([...(await unseal(priv, oldSealed, 'k'))]).toEqual([4, 2]);
    const fresh = await seal(up!.publicKey, new Uint8Array([5]), 'k');
    expect(fresh.startsWith('s2.')).toBe(true);
    expect([...(await unseal(priv, fresh, 'k'))]).toEqual([5]);

    expect(await upgradeUserKeys(legacy.userKey, up!.publicKey, up!.protectedPrivateKey)).toBeNull();
  });

  it('старый приватный ключ без ML-KEM не открывает s2', async () => {
    const legacy = await legacyAccount();
    const up = await upgradeUserKeys(legacy.userKey, legacy.publicKey, legacy.protectedPrivateKey);
    const oldPriv = await unlockPrivateKey(legacy.userKey, legacy.protectedPrivateKey);
    const sealed = await seal(up!.publicKey, new Uint8Array([1]), 'k');
    await expect(unseal(oldPriv, sealed, 'k')).rejects.toThrow('pq_key_missing');
  });

  it('гибридная пара для ссылок-запросов переживает экспорт и импорт', async () => {
    const pair = await generateKeyPair({ pq: true });
    expect(isHybridPublicKey(pair.publicKey)).toBe(true);
    const priv = await importPrivateKey(pair.privateKeyPkcs8);
    const sealed = await seal(pair.publicKey, new Uint8Array([8, 8]), 'req');
    expect([...(await unseal(priv, sealed, 'req'))]).toEqual([8, 8]);
  });
});
