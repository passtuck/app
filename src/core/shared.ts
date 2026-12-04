import { seal, unseal, type PrivateKey } from './asym.js';
import { decryptBytes, encryptBytes, importAesKey } from './cipher.js';
import { randomBytes, utf8Decoder, utf8Encoder } from './encoding.js';

export interface SharedKey {
  raw: Uint8Array;
  key: CryptoKey;
}

export async function newSharedKey(): Promise<SharedKey> {
  const raw = randomBytes(32);
  return { raw, key: await importAesKey(raw) };
}

export async function sharedKeyFromRaw(raw: Uint8Array): Promise<SharedKey> {
  if (raw.length !== 32) throw new Error('Invalid key length');
  return { raw, key: await importAesKey(raw) };
}

export function wrapSharedKey(key: SharedKey, recipientPublicKey: string, aad: string): Promise<string> {
  return seal(recipientPublicKey, key.raw, aad);
}

export async function unwrapSharedKey(privateKey: PrivateKey, wrapped: string, aad: string): Promise<SharedKey> {
  return sharedKeyFromRaw(await unseal(privateKey, wrapped, aad));
}

export async function encryptJSON(key: CryptoKey, value: unknown, aad: string): Promise<string> {
  return encryptBytes(key, utf8Encoder.encode(JSON.stringify(value)), aad);
}

export async function decryptJSON<T>(key: CryptoKey, payload: string, aad: string): Promise<T> {
  return JSON.parse(utf8Decoder.decode(await decryptBytes(key, payload, aad))) as T;
}

export const aad = {
  orgKey: (orgId: string, userId: string) => `org-key|${orgId}|${userId}`,
  projectKey: (projectId: string, userId: string) => `project-key|${projectId}|${userId}`,
  client: (id: string) => `client|${id}`,
  project: (id: string) => `project|${id}`,
  itemMeta: (id: string) => `item-meta|${id}`,
  itemSecret: (id: string) => `item-secret|${id}`,
  requestKey: (id: string) => `request-key|${id}`,
  requestSubmission: (id: string) => `request|${id}`,
  logLabel: (orgId: string) => `log-label|${orgId}`,
};
