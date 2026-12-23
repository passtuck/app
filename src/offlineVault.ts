import { decryptJSON, deriveLogin, encryptJSON, unlockAccount } from './core/index.js';
import { api, ApiError, apiBase, type ItemRow, type OfflineEvent, type OfflineRow } from './api';
import { disableOfflineCache, enableOfflineCache, isOffline, OFFLINE_TOKEN, unreachable } from './offline';
import {
  deleteCopy,
  getCopy,
  getOfflineLog,
  OFFLINE_MAX_AGE_MS,
  offlineEnabled,
  putCopy,
  putOfflineLog,
  type OfflineCopy,
  type OfflineCredentials,
} from './offlineStore';
import { resolveSecretKey, type SecretKeyInput } from './secretKey';
import { completeLogin, type PreparedLogin, type Session } from './session';

interface Contents {
  values: Record<string, unknown>;
  items: Record<string, { org: string; updatedAt: string }>;
}

type QueuedEvent = OfflineEvent & { org: string };

interface Active {
  session: Session;
  contents: Contents;
  saved: string;
  events: QueuedEvent[];
}

const MAX_EVENTS = 5000;
const EVENT_BATCH = 500;
const HEALTH_TIMEOUT_MS = 6000;

const copyAad = (userId: string) => `offline-copy|${userId}`;
const logAad = (userId: string) => `offline-log|${userId}`;
const empty = (): Contents => ({ values: {}, items: {} });

let active: Active | null = null;
let resume: { userId: string; login: PreparedLogin } | null = null;
let writing: Promise<unknown> = Promise.resolve();

export async function serverReachable(): Promise<boolean> {
  try {
    const res = await fetch(apiBase() + '/api/health', { cache: 'no-store', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    return res.ok && typeof (await res.json()) === 'object';
  } catch {
    return false;
  }
}

export async function openOffline(email: string, password: string, input?: SecretKeyInput): Promise<Session | null> {
  const copy = offlineEnabled() ? await getCopy(email) : null;
  if (!copy) return null;
  if (Date.now() - copy.savedAt > OFFLINE_MAX_AGE_MS) {
    await deleteCopy(email);
    throw new ApiError(0, 'offline_expired');
  }
  const secretKey = await resolveSecretKey(email, copy.secretKeyId, input);
  const { encKey, authHash } = await deriveLogin(password, copy.salt, copy.kdf, secretKey);
  let keys;
  try {
    keys = await unlockAccount(encKey, copy.protectedKey, copy.protectedPrivateKey);
  } catch {
    throw new ApiError(401, 'invalid_credentials');
  }
  resume = { userId: copy.userId, login: { email, salt: copy.salt, kdf: copy.kdf, encKey, authHash, secretKey } };
  return {
    userId: copy.userId,
    email,
    token: OFFLINE_TOKEN,
    ...keys,
    publicKey: copy.publicKey,
    protectedPrivateKey: copy.protectedPrivateKey,
    salt: copy.salt,
    kdf: copy.kdf,
    protectedKey: copy.protectedKey,
    locale: copy.locale,
  };
}

export async function signInAgain(session: Session): Promise<Session | 'offline' | 'password'> {
  if (!(await serverReachable())) return 'offline';
  const login = resume?.userId === session.userId ? resume.login : null;
  if (!login) return 'password';
  try {
    const now = await api.prelogin(login.email);
    if (now.salt !== login.salt) {
      await deleteCopy(login.email);
      return 'password';
    }
    const next = await completeLogin(login);
    resume = null;
    return next;
  } catch (err) {
    return unreachable(err) ? 'offline' : 'password';
  }
}

export function forgetOfflineLogin() {
  resume = null;
}

export async function attachOffline(session: Session): Promise<() => void> {
  if (!offlineEnabled() || !session.userKey) return () => {};
  const key = session.userKey;
  const copy = await getCopy(session.email);
  let contents = empty();
  if (copy?.userId === session.userId) contents = await decryptJSON<Contents>(key, copy.data, copyAad(session.userId)).catch(empty);
  const log = await getOfflineLog(session.userId);
  const events = log ? await decryptJSON<QueuedEvent[]>(key, log, logAad(session.userId)).catch(() => []) : [];
  const mine: Active = { session, contents, saved: JSON.stringify(contents), events };
  active = mine;
  enableOfflineCache(
    {
      get: async (k) => mine.contents.values[k],
      set: async (k, v) => {
        mine.contents.values[k] = v;
      },
    },
    session.userId,
    (event) => noteView(mine, event),
  );
  return () => {
    if (active !== mine) return;
    active = null;
    disableOfflineCache();
  };
}

function noteView(mine: Active, event: Omit<OfflineEvent, 'at'>) {
  const org = mine.contents.items[event.itemId]?.org;
  if (!org) return;
  mine.events = [...mine.events, { ...event, org, at: new Date().toISOString() }].slice(-MAX_EVENTS);
  saveEvents(mine);
}

function saveEvents(mine: Active) {
  writing = writing.then(async () => {
    const sealed = mine.events.length ? await encryptJSON(mine.session.userKey!, mine.events, logAad(mine.session.userId)) : null;
    await putOfflineLog(mine.session.userId, sealed);
  }).catch(() => {});
}

async function sendEvents(mine: Active, token: string) {
  while (mine.events.length) {
    const org = mine.events[0]!.org;
    const batch = mine.events.filter((e) => e.org === org).slice(0, EVENT_BATCH);
    try {
      await api.offlineEvents(token, org, batch.map(({ org: _, ...e }) => e));
    } catch (err) {
      if (!(err instanceof ApiError) || ![400, 403, 404].includes(err.status)) throw err;
    }
    mine.events = mine.events.filter((e) => !batch.includes(e));
    saveEvents(mine);
  }
}

async function credentialsFor(session: Session, copy: OfflineCopy | null): Promise<OfflineCredentials | null> {
  const now = await api.credentials(session.token);
  const secretKeyId = now.secretKeyId ?? null;
  const from = copy?.userId === session.userId && copy.salt === now.salt ? copy : session.salt === now.salt ? session : null;
  return from && { salt: from.salt, kdf: from.kdf, protectedKey: from.protectedKey, secretKeyId };
}

const complete = (rows: OfflineRow[], known: Contents, k: (s: string) => string) =>
  rows.every((r) => r.secret !== undefined || (known.items[r.id]?.updatedAt === r.updatedAt && known.values[k(`secret:${r.id}`)] !== undefined));

export async function syncOffline(session: Session): Promise<void> {
  const mine = active;
  if (!mine || mine.session.userId !== session.userId || session.token === OFFLINE_TOKEN || !session.userKey || !session.protectedPrivateKey) return;
  const { token, userId, userKey, email, protectedPrivateKey } = session;
  await sendEvents(mine, token);
  const copy = await getCopy(email);
  const creds = await credentialsFor(session, copy);
  if (!creds) return deleteCopy(email);

  const k = (s: string) => `${userId}:${s}`;
  const known = mine.contents;
  const next = empty();
  const orgs = await api.orgs(token);
  next.values[k('orgs')] = orgs;
  for (const org of orgs) {
    if (org.status !== 'active' || org.twofaMissing) continue;
    const [tree, favorites] = await Promise.all([api.tree(token, org.id), api.favorites(token, org.id)]);
    const since = Object.values(known.items).reduce((max, i) => (i.org === org.id && i.updatedAt > max ? i.updatedAt : max), '');
    let { items: rows } = await api.offlineCopy(token, org.id, since || undefined);
    if (!complete(rows, known, k)) rows = (await api.offlineCopy(token, org.id)).items;
    next.values[k(`tree:${org.id}`)] = tree;
    next.values[k(`favorites:${org.id}`)] = favorites;
    const lists = new Map<string, ItemRow[]>(tree.projects.filter((p) => p.myKey).map((p) => [p.id, []]));
    const metas = new Map<string, string>();
    for (const p of tree.projects) for (const it of (known.values[k(`items:${p.id}`)] as ItemRow[] | undefined) ?? []) metas.set(it.id, it.meta);
    for (const r of rows) {
      const meta = r.meta ?? metas.get(r.id);
      const list = lists.get(r.projectId);
      if (!meta || !list) continue;
      list.push({ id: r.id, meta, rotateAfter: r.rotateAfter, createdAt: r.createdAt, updatedAt: r.updatedAt, hasTotp: r.hasTotp, pending: null });
      next.values[k(`secret:${r.id}`)] = r.secret !== undefined ? { secret: r.secret } : known.values[k(`secret:${r.id}`)];
      next.items[r.id] = { org: org.id, updatedAt: r.updatedAt };
    }
    for (const [id, list] of lists) next.values[k(`items:${id}`)] = list;
  }
  if (isOffline() || active !== mine || !offlineEnabled()) return;
  mine.contents = next;
  const text = JSON.stringify(next);
  const reuse = copy?.userId === userId && text === mine.saved;
  const data = reuse ? copy.data : await encryptJSON(userKey, next, copyAad(userId));
  if (active !== mine || !offlineEnabled()) return;
  await putCopy({ email, userId, ...creds, publicKey: session.publicKey, protectedPrivateKey, locale: session.locale, savedAt: Date.now(), data });
  mine.saved = text;
}
