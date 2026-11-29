import type { KdfParams } from './core/index.js';
import type { ThemePref } from './theme';

export const LINK_REQUEST = 'passtuck:link-request';
export const LINK_RESPONSE = 'passtuck:link-response';
export const LINK_RESULT = 'passtuck:link-result';
export const LINK_HASH = 'extension-link';

export interface LinkRequest {
  type: typeof LINK_REQUEST;
  state: string;
  publicKey: string;
}

export type LinkResponse = { type: typeof LINK_RESPONSE; state: string; sealed: string } | { type: typeof LINK_RESPONSE; state: string; cancelled: true };

export interface LinkResult {
  type: typeof LINK_RESULT;
  state: string;
  ok: boolean;
}

export interface LinkPayload {
  token: string;
  userId: string;
  email: string;
  salt: string;
  kdf: KdfParams;
  protectedKey: string;
  publicKey: string;
  protectedPrivateKey: string;
  locale: string | null;
  privateKey: string;
  theme: ThemePref;
}

export const linkAad = (state: string) => `extension-link|${state}`;

const STATE_RE = /^[A-Za-z0-9_-]{22,64}$/;
const KEY_RE = /^[A-Za-z0-9+/=]{60,400}$/;

export function isLinkRequest(v: unknown): v is LinkRequest {
  const r = v as LinkRequest | null;
  return !!r && r.type === LINK_REQUEST && STATE_RE.test(r.state) && KEY_RE.test(r.publicKey);
}

export function isLinkResponse(v: unknown): v is LinkResponse {
  const r = v as { type?: unknown; state?: unknown; sealed?: unknown; cancelled?: unknown } | null;
  return !!r && r.type === LINK_RESPONSE && typeof r.state === 'string' && STATE_RE.test(r.state) && (typeof r.sealed === 'string' || r.cancelled === true);
}

export function isLinkResult(v: unknown, state: string): v is LinkResult {
  const r = v as LinkResult | null;
  return !!r && r.type === LINK_RESULT && r.state === state && typeof r.ok === 'boolean';
}

export function linkHash(req: Omit<LinkRequest, 'type'>): string {
  return `#${new URLSearchParams({ [LINK_HASH]: req.state, key: req.publicKey })}`;
}

export function parseLinkHash(hash: string): LinkRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const req = { type: LINK_REQUEST, state: params.get(LINK_HASH) ?? '', publicKey: params.get('key') ?? '' };
  return isLinkRequest(req) ? req : null;
}
