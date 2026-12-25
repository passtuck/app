import {
  aad,
  decryptBytes,
  decryptJSON,
  encryptBytes,
  encryptJSON,
  generateKeyPair,
  importPrivateKey,
  newSharedKey,
  unseal,
  unwrapSharedKey,
  wrapSharedKey,
  splitFields,
  splitPasskeys,
  cardSummary,
  TEMPLATES,
  type ImportedItem,
  type ItemMeta,
  type ItemSecret,
  type ItemType,
  type SharedKey,
} from './core/index.js';
import { api, publicBase, UserError, type PendingInfo, type OrgInfo, type RequestRow, type ResPerm, type RevealPurpose, type RoleInfo, type TeamPerm } from './api';
import { t, typeLabel, type Key } from './i18n';
import { passwordStrength } from './components/StrengthMeter';
import type { Session } from './session';

export interface ClientNode {
  id: string;
  name: string;
  perms: ResPerm[];
  restricted: boolean;
}

export interface ProjectNode {
  id: string;
  clientId: string | null;
  name: string;
  key: SharedKey | null;
  perms: ResPerm[];
  restricted: boolean;
  rotateCount: number;
  submittedRequests: number;
}

export interface OrgState {
  org: OrgInfo;
  orgKey: SharedKey;
  clients: ClientNode[];
  projects: ProjectNode[];
}

export interface DecryptedItem {
  id: string;
  meta: ItemMeta;
  rotateAfter: string | null;
  createdAt: string;
  updatedAt: string;
  pending?: PendingInfo | null;
}

export interface Submission {
  items: { type: ItemType; name: string; fields: Record<string, string>; notes?: string }[];
  comment?: string;
}

export const can = (org: OrgInfo | null | undefined, perm: TeamPerm) => !!org && org.perms.includes(perm);
export const canIn = (node: { perms: ResPerm[] } | null | undefined, perm: ResPerm) => !!node && node.perms.includes(perm);

export const readOnlyOrg = (org: OrgInfo): OrgInfo => ({ ...org, perms: [], pendingApprovals: 0 });

const viewOnly = <T extends { perms: ResPerm[] }>(node: T): T => ({ ...node, perms: node.perms.filter((p) => p === 'view') });

export const readOnlyState = (s: OrgState): OrgState => ({ ...s, org: readOnlyOrg(s.org), clients: s.clients.map(viewOnly), projects: s.projects.map(viewOnly) });

export function roleName(r: { preset: string | null; name: string } | null | undefined): string {
  if (!r) return '';
  if (r.preset && !r.name) return t(`role.${r.preset}` as Key);
  return r.name;
}

export function orgRoleName(org: OrgInfo): string {
  if (org.role === 'owner') return t('role.owner');
  return roleName({ preset: org.rolePreset, name: org.roleName ?? '' });
}

export function memberRoleName(m: { role: string; roleId: string | null }, roles: RoleInfo[]): string {
  if (m.role === 'owner') return t('role.owner');
  return roleName(roles.find((r) => r.id === m.roleId)) || '—';
}

export async function loadOrg(s: Session, org: OrgInfo): Promise<OrgState> {
  const orgKey = await unwrapSharedKey(s.privateKey, org.orgKey!, aad.orgKey(org.id, s.userId));
  const tree = await api.tree(s.token, org.id);
  const clients = await Promise.all(
    tree.clients.map(async (c) => ({
      id: c.id,
      perms: c.perms,
      restricted: c.restricted,
      name: (await decryptJSON<{ name: string }>(orgKey.key, c.data, aad.client(c.id))).name,
    })),
  );
  const projects = await Promise.all(
    tree.projects.map(async (p) => ({
      id: p.id,
      clientId: p.clientId,
      name: (await decryptJSON<{ name: string }>(orgKey.key, p.data, aad.project(p.id))).name,
      key: p.myKey ? await unwrapSharedKey(s.privateKey, p.myKey, aad.projectKey(p.id, s.userId)) : null,
      perms: p.perms,
      restricted: p.restricted,
      rotateCount: p.rotateCount,
      submittedRequests: p.submittedRequests,
    })),
  );
  return { org, orgKey, clients, projects };
}

export async function runKeyTasks(s: Session, state: OrgState): Promise<boolean> {
  const { pendingMembers, projectKeys } = await api.keyTasks(s.token, state.org.id);
  for (const m of pendingMembers) await activateMember(s, state, m.userId, m.publicKey);
  const byProject = new Map<string, typeof projectKeys>();
  for (const t of projectKeys) byProject.set(t.projectId, [...(byProject.get(t.projectId) ?? []), t]);
  for (const [projectId, tasks] of byProject) {
    const key = state.projects.find((p) => p.id === projectId)?.key;
    if (!key) continue;
    const grants = await Promise.all(
      tasks.map(async (t) => ({
        userId: t.userId,
        wrappedKey: await wrapSharedKey(key, t.publicKey, aad.projectKey(projectId, t.userId)),
      })),
    );
    await api.grant(s.token, projectId, grants);
  }
  return pendingMembers.length > 0 || projectKeys.length > 0;
}

export async function createOrg(s: Session, name: string): Promise<string> {
  const id = crypto.randomUUID();
  const orgKey = await newSharedKey();
  await api.createOrg(s.token, { id, name, orgKey: await wrapSharedKey(orgKey, s.publicKey, aad.orgKey(id, s.userId)) });
  return id;
}

export const sealLabel = (state: OrgState, name: string) => encryptJSON(state.orgKey.key, { name }, aad.logLabel(state.org.id));

export async function openLabel(state: OrgState, label: string): Promise<string | null> {
  try {
    return (await decryptJSON<{ name: string }>(state.orgKey.key, label, aad.logLabel(state.org.id))).name;
  } catch {
    return null;
  }
}

export async function createClient(s: Session, state: OrgState, name: string): Promise<string> {
  const id = crypto.randomUUID();
  await api.createClient(s.token, state.org.id, { id, data: await encryptJSON(state.orgKey.key, { name }, aad.client(id)) });
  return id;
}

export async function renameClient(s: Session, state: OrgState, id: string, name: string) {
  await api.updateClient(s.token, id, await encryptJSON(state.orgKey.key, { name }, aad.client(id)));
}

export async function createProject(s: Session, state: OrgState, clientId: string | null, name: string): Promise<string> {
  return (await createProjectWithKey(s, state, clientId, name)).id;
}

export async function createProjectWithKey(s: Session, state: OrgState, clientId: string | null, name: string): Promise<{ id: string; key: SharedKey }> {
  const id = crypto.randomUUID();
  const key = await newSharedKey();
  await api.createProject(s.token, state.org.id, {
    id,
    clientId,
    data: await encryptJSON(state.orgKey.key, { name }, aad.project(id)),
    keys: [{ userId: s.userId, wrappedKey: await wrapSharedKey(key, s.publicKey, aad.projectKey(id, s.userId)) }],
  });
  return { id, key };
}

export async function updateProject(s: Session, state: OrgState, id: string, name: string, clientId: string | null) {
  await api.updateProject(s.token, id, await encryptJSON(state.orgKey.key, { name }, aad.project(id)), clientId);
}

const nameOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export const byName = (a: { meta: { name: string } }, b: { meta: { name: string } }) => nameOrder.compare(a.meta.name, b.meta.name);

export async function loadItems(s: Session, project: ProjectNode): Promise<DecryptedItem[]> {
  const rows = await api.items(s.token, project.id);
  const items = await Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      meta: await decryptJSON<ItemMeta>(project.key!.key, r.meta, aad.itemMeta(r.id)),
      rotateAfter: r.rotateAfter,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      pending: r.pending,
      hasTotp: r.hasTotp,
    })),
  );
  const unflagged = items.filter((it) => it.hasTotp === false && it.meta.secretKeys?.includes('totp')).map((it) => it.id);
  if (unflagged.length) void api.flagTotp(s.token, project.id, unflagged.slice(0, 1000)).catch(() => {});
  return items.map(({ hasTotp: _, ...it }) => it);
}

export async function revealSecret(s: Session, project: ProjectNode, itemId: string, purpose: RevealPurpose): Promise<ItemSecret> {
  const { secret } = await api.revealSecret(s.token, itemId, purpose);
  return decryptJSON<ItemSecret>(project.key!.key, secret, aad.itemSecret(itemId));
}

export async function saveItem(
  s: Session,
  project: ProjectNode,
  item: { id: string; meta: ItemMeta; secret: ItemSecret; passkeyBase?: string },
  opts: { isNew: boolean; rotated: boolean },
): Promise<boolean> {
  const meta = await encryptJSON(project.key!.key, item.meta, aad.itemMeta(item.id));
  const secret = await encryptJSON(project.key!.key, item.secret, aad.itemSecret(item.id));
  const hasTotp = !!item.secret.fields.totp;
  const passkeyTag = item.meta.passkeyTag;
  const r = opts.isNew
    ? await api.createItem(s.token, project.id, { id: item.id, meta, secret, hasTotp, passkeyTag })
    : await api.updateItem(s.token, item.id, { meta, secret, rotated: opts.rotated, hasTotp, passkeyTag, passkeyBase: item.passkeyBase });
  return !!r.pending;
}

export async function moveItem(s: Session, from: ProjectNode, to: ProjectNode, item: { id: string; meta: ItemMeta }): Promise<boolean> {
  const secret = await revealSecret(s, from, item.id, { action: 'move' });
  const r = await api.moveItem(s.token, item.id, {
    projectId: to.id,
    meta: await encryptJSON(to.key!.key, item.meta, aad.itemMeta(item.id)),
    secret: await encryptJSON(to.key!.key, secret, aad.itemSecret(item.id)),
  });
  return !!r.pending;
}

export async function addMemberByEmail(s: Session, state: OrgState, email: string, roleId: string): Promise<'added' | 'invited'> {
  const found = await api.lookupUser(s.token, state.org.id, email);
  if (!found.registered) throw new UserError(t('team.notRegistered', { email }));
  await api.addMember(s.token, state.org.id, {
    userId: found.userId,
    roleId,
    orgKey: await wrapSharedKey(state.orgKey, found.publicKey, aad.orgKey(state.org.id, found.userId)),
  });
  return 'added';
}

export async function activateMember(s: Session, state: OrgState, userId: string, publicKey: string) {
  await api.activateMember(s.token, state.org.id, userId, await wrapSharedKey(state.orgKey, publicKey, aad.orgKey(state.org.id, userId)));
}

export async function createRequestLink(
  s: Session,
  project: ProjectNode,
  templates: ItemType[],
  message: string,
  expiresInHours: number,
): Promise<string> {
  const id = crypto.randomUUID();
  const pair = await generateKeyPair({ pq: true });
  try {
    const protectedPrivateKey = await encryptBytes(project.key!.key, pair.privateKeyPkcs8, aad.requestKey(id));
    const { token } = await api.createRequest(s.token, project.id, {
      id,
      message,
      templates,
      publicKey: pair.publicKey,
      protectedPrivateKey,
      expiresInHours,
    });
    return `${publicBase()}/request/${id}#${token}`;
  } finally {
    pair.privateKeyPkcs8.fill(0);
  }
}

export async function decryptSubmission(project: ProjectNode, r: RequestRow): Promise<Submission> {
  const pkcs8 = await decryptBytes(project.key!.key, r.protectedPrivateKey, aad.requestKey(r.id));
  const privateKey = await importPrivateKey(pkcs8);
  pkcs8.fill(0);
  const data = await unseal(privateKey, r.submission!, aad.requestSubmission(r.id));
  return JSON.parse(new TextDecoder().decode(data)) as Submission;
}

export async function submittedId(sealed: string, n: number): Promise<string> {
  const seed = new TextEncoder().encode(sealed);
  const data = new Uint8Array(8 + seed.length);
  new DataView(data.buffer).setBigUint64(0, BigInt(n));
  data.set(seed, 8);
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', data)).slice(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export async function importSubmission(s: Session, project: ProjectNode, row: RequestRow, data: Submission, sent: Set<string>): Promise<void> {
  const there = new Set((await api.items(s.token, project.id)).map((i) => i.id));
  const items = data.items.filter((it) => TEMPLATES[it.type]);
  for (const [n, it] of items.entries()) {
    const id = await submittedId(row.submission!, n);
    if (there.has(id) || sent.has(id)) continue;
    await saveItem(s, project, { id, ...submittedItem(it, data.comment) }, { isNew: true, rotated: false });
    sent.add(id);
  }
  await api.closeRequest(s.token, row.id, 'imported');
}

export function submittedItem(it: Submission['items'][number], comment?: string): { meta: ItemMeta; secret: ItemSecret } {
  const { meta, secret } = splitFields(it.type, it.fields ?? {});
  const notes = [it.notes, comment].filter(Boolean).join('\n\n');
  const level = secret.password ? passwordStrength(secret.password) : null;
  const card = it.type === 'card' ? cardSummary(secret.cardNumber ?? '') : null;
  return {
    meta: {
      type: it.type,
      name: String(it.name || typeLabel(it.type)).slice(0, 200),
      fields: meta,
      secretKeys: Object.keys(secret),
      hasNotes: notes !== '',
      ...(level ? { strength: { password: level } } : {}),
      ...(card ? { card } : {}),
    },
    secret: { fields: secret, notes },
  };
}

export function inviteLink(id: string, token: string) {
  return `${publicBase()}/invite/${id}#${token}`;
}

export async function importIntoProject(
  s: Session,
  projectId: string,
  key: SharedKey,
  items: ImportedItem[],
  source: string,
  onProgress?: (done: number) => void,
  onPending?: () => void,
): Promise<number> {
  let done = 0;
  const favorites: string[] = [];
  for (let i = 0; i < items.length; i += 200) {
    const chunk = await Promise.all(
      items.slice(i, i + 200).map(async (it) => {
        const id = crypto.randomUUID();
        const { meta, secret } = splitFields(it.type, it.fields);
        const { secrets: passkeySecrets, ...passkeyMeta } = splitPasskeys(it.passkeys ?? []);
        const strength: NonNullable<ItemMeta['strength']> = {};
        if (secret.password) {
          const level = passwordStrength(secret.password);
          if (level) strength.password = level;
        }
        const metaObj: ItemMeta = {
          type: it.type,
          name: it.name.slice(0, 200),
          fields: meta,
          secretKeys: Object.keys(secret),
          hasNotes: it.notes.trim() !== '',
          ...(Object.keys(strength).length ? { strength } : {}),
          ...(it.tags?.length ? { tags: it.tags.slice(0, 20) } : {}),
          ...passkeyMeta,
        };
        if (it.type === 'card' && secret.cardNumber) {
          const summary = cardSummary(secret.cardNumber);
          if (summary) metaObj.card = summary;
        }
        if (it.favorite) favorites.push(id);
        return {
          id,
          meta: await encryptJSON(key.key, metaObj, aad.itemMeta(id)),
          secret: await encryptJSON(key.key, { fields: secret, notes: it.notes, ...(passkeySecrets ? { passkeys: passkeySecrets } : {}) } satisfies ItemSecret, aad.itemSecret(id)),
          hasTotp: !!secret.totp,
          passkeyTag: passkeyMeta.passkeyTag,
        };
      }),
    );
    const res = await api.bulkItems(s.token, projectId, chunk, source);
    if (res.pending) onPending?.();
    done += chunk.length;
    onProgress?.(done);
  }
  for (const id of favorites) await api.setFavorite(s.token, id, true).catch(() => {});
  return done;
}
