import { createHash, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPasskey, derSignature, fromB64Url, joinPasskeys, parsePasskeys, signPasskey, splitPasskeys, toB64Url } from '../src/core/passkey';

const site = { rpId: 'example.com', origin: 'https://login.example.com' };
const challenge = toB64Url(new Uint8Array(32).fill(7));
const make = () => createPasskey({ ...site, challenge, userHandle: toB64Url(new Uint8Array([1, 2, 3])), userName: 'anna', displayName: 'Anna' });

describe('website passkeys', () => {
  it('signs with the registered key', async () => {
    for (let i = 0; i < 40; i++) {
      const { secret, registration } = await make();
      const a = await signPasskey(secret, { ...site, challenge });
      const authData = fromB64Url(a.authenticatorData);
      const client = fromB64Url(a.clientDataJSON);
      const key = createPublicKey({ key: Buffer.from(fromB64Url(registration.publicKey)), format: 'der', type: 'spki' });
      const signed = Buffer.concat([authData, createHash('sha256').update(client).digest()]);
      expect(verify('sha256', signed, key, fromB64Url(a.signature))).toBe(true);
      expect(Buffer.from(authData.slice(0, 32)).equals(createHash('sha256').update('example.com').digest())).toBe(true);
      expect(authData[32]).toBe(0x1d);
      expect(JSON.parse(new TextDecoder().decode(client))).toEqual({ type: 'webauthn.get', challenge, origin: site.origin, crossOrigin: false });
    }
  });

  it('encodes short and high-bit integers in signatures', () => {
    const raw = new Uint8Array(64);
    raw[31] = 5;
    raw[32] = 0x80;
    const der = derSignature(raw);
    expect([...der.slice(0, 7)]).toEqual([0x30, 38, 0x02, 1, 5, 0x02, 33]);
    expect([...der.slice(7, 9)]).toEqual([0, 0x80]);
  });

  it('keeps the private key out of the public part', async () => {
    const { info, secret } = await make();
    const joined = joinPasskeys([info], [secret]);
    const { passkeys, secrets, passkeyTag } = splitPasskeys(joined);
    expect(JSON.stringify(passkeys)).not.toContain(secret.privateKey);
    expect(passkeys).toEqual([info]);
    expect(secrets).toEqual([secret]);
    expect(passkeyTag).toMatch(/^[a-f0-9]{16}$/);
  });

  it('survives an export file and drops broken records', async () => {
    const { info, secret } = await make();
    const joined = joinPasskeys([info], [secret]);
    expect(parsePasskeys(JSON.parse(JSON.stringify(joined)))).toEqual(joined);
    expect(parsePasskeys([null, 1, {}, { ...joined[0], id: '<b>' }, { ...joined[0], privateKey: '' }])).toEqual([]);
    expect(parsePasskeys('x')).toEqual([]);
    expect(splitPasskeys([])).toEqual({});
  });
});
