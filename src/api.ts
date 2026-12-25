import type { ItemType, KdfParams } from './core/index.js';
import { t, type Key } from './i18n';
import { cached, noteOffline, OFFLINE_TOKEN, reportNetwork, unreachable } from './offline';
import type { ThemePref } from './theme';

declare global {
  interface Window {
    desktop?: {
      apiBase: string;
      version?: string;
      platform?: string;
      arch?: string;
      setApiBase(url: string): Promise<void>;
      setTheme?(theme: 'system' | 'light' | 'dark'): void;
      setLocale?(locale: string): void;
      openLogs?(): Promise<void>;
      updates?: DesktopUpdates;
      prompts?: {
        ready(): Promise<DesktopPrompt | null>;
        subscribe(fn: (prompt: DesktopPrompt) => void): () => void;
      };
      settings?: {
        get(): Promise<DesktopSettings>;
        set(patch: Partial<Pick<DesktopSettings, 'launchAtLogin' | 'startHidden' | 'closeToTray'>>): Promise<DesktopSettings>;
      };
      quit?(): Promise<void>;
    };
  }
}

export type DesktopUpdateState = {
  status: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'downloaded' | 'error' | 'unsupported';
  version: string | null;
  percent: number;
  error: string | null;
  current: string;
  supported: boolean;
  autoUpdate: boolean;
};

export type DesktopPrompt =
  | { kind: 'ready'; version: string }
  | { kind: 'available'; version: string; url: string }
  | { kind: 'latest'; version: string }
  | { kind: 'error'; error: string };

export type DesktopSettings = {
  launchAtLogin: boolean;
  startHidden: boolean;
  closeToTray: boolean;
  launchSupported: boolean;
};

export type DesktopUpdates = {
  initial: DesktopUpdateState | null;
  get(): Promise<DesktopUpdateState>;
  check(): Promise<DesktopUpdateState>;
  install(): Promise<boolean>;
  setAuto(enabled: boolean): Promise<DesktopUpdateState>;
  subscribe(fn: (state: DesktopUpdateState) => void): () => void;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly data: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export interface BanMessage {
  id: number;
  fromSupport: boolean;
  body: string;
  at: string;
}

export interface BanInfo {
  id: string;
  message: string;
  status: 'open' | 'final' | 'lifted';
  allowBackup: boolean;
  createdAt: string;
  closedAt: string | null;
  messages: BanMessage[];
}

export class UserError extends Error {}

export type Role = 'owner' | 'manager' | 'member';

export const TEAM_PERMS = [
  'members.add',
  'members.remove',
  'members.assign',
  'roles.manage',
  'folders.create',
  'access.manage',
  'log.view',
  'team.settings',
  'changes.approve',
] as const;
export type TeamPerm = (typeof TEAM_PERMS)[number];
export const RES_PERMS = ['view', 'create', 'edit', 'delete', 'manage'] as const;
export type ResPerm = (typeof RES_PERMS)[number];
export const ACTION_PERMS = ['create', 'edit', 'delete', 'manage'] as const;
export type ActionPerm = (typeof ACTION_PERMS)[number];

export interface RoleInfo {
  id: string;
  name: string;
  preset: string | null;
  perms: TeamPerm[];
  memberCount: number;
}

export type TargetKind = 'org' | 'client' | 'project';
export type SubjectKind = 'user' | 'role';

export interface GrantInfo {
  targetKind: TargetKind;
  targetId: string;
  subjectKind: SubjectKind;
  subjectId: string;
  perms: ResPerm[];
  expiresAt: string | null;
  inherited: boolean;
}

let apiBaseOverride: string | null = null;
export const setApiBase = (url: string | null) => {
  apiBaseOverride = url;
};
export const apiBase = (): string => apiBaseOverride ?? window.desktop?.apiBase ?? '';
export const publicBase = (): string => window.desktop?.apiBase ?? location.origin;

async function request<T>(method: string, path: string, opts: { body?: unknown; token?: string } = {}): Promise<T> {
  if (opts.token === OFFLINE_TOKEN) throw new ApiError(0, 'network_error');
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let res: Response;
  try {
    res = await fetch(apiBase() + path, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    reportNetwork(false);
    throw new ApiError(0, 'network_error');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data);
  return data as T;
}

export interface PlanInfo {
  plan: 'free' | 'pro' | 'agency';
  until: string | null;
  limits: { members: number; logDays: number; requestsPerMonth: number; teamsPerUser: number; totpItems: number };
  usage: { members: number; requestsThisMonth: number; totpItems: number };
  billing?: Billing;
}

export interface Billing {
  provider: string;
  status: string;
  plan: 'pro' | 'agency';
  period: 'month' | 'year';
  seats: number;
  nextBilledAt: string | null;
  cancelAt: string | null;
  live: boolean;
}

export interface PlanTier {
  name: string;
  month: number;
  year: number;
  seatPrice: number;
  limits: { members: number; logDays: number; totpItems?: number; requestsPerMonth: number; teamsPerUser: number };
  discount: { percent: number; until: string | null };
}
export type PlanCatalog = Record<'free' | 'pro' | 'agency', PlanTier> & { usdRate: number };
export type BillingOrder = { orgId: string; plan: 'pro' | 'agency'; period: 'month' | 'year'; seats: number; currency?: 'USD' | '' };

export interface OrgInfo {
  id: string;
  name: string;
  role: Role;
  roleId: string | null;
  roleName: string | null;
  rolePreset: string | null;
  perms: TeamPerm[];
  status: 'pending' | 'active';
  orgKey: string | null;
  require2fa: boolean;
  twofaMissing: boolean;
  avatarVersion: number | null;
  requireApproval: boolean;
  pendingApprovals: number;
  description?: string;
  website?: string;
  contactEmail?: string;
  createdAt?: string;
  ownerEmail?: string | null;
  memberCount?: number;
  plan?: PlanInfo;
}

export interface TreeData {
  clients: { id: string; data: string; createdAt: string; perms: ResPerm[]; restricted: boolean }[];
  projects: {
    id: string;
    clientId: string | null;
    data: string;
    createdAt: string;
    myKey: string | null;
    perms: ResPerm[];
    restricted: boolean;
    rotateCount: number;
    submittedRequests: number;
  }[];
}

export interface MemberInfo {
  userId: string;
  email: string;
  publicKey: string;
  role: Role;
  roleId: string | null;
  status: 'pending' | 'active' | 'removed';
  joinedAt: string;
  removedAt: string | null;
  twoFactorEnabled: boolean;
  avatarVersion: number | null;
}

export interface PendingInfo {
  id: string;
  kind: ChangeKind;
  by: string | null;
  mine: boolean;
  at: string;
}

export type ChangeKind = 'item.create' | 'item.import' | 'item.update' | 'item.move' | 'item.delete' | 'project.delete';

export interface ChangeRow {
  id: string;
  kind: ChangeKind;
  projectId: string;
  itemId: string | null;
  payload: { meta?: string; secret?: string; rotated?: boolean; toProjectId?: string; items?: { id: string; meta: string; secret: string }[]; source?: string | null };
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  comment: string | null;
  createdAt: string;
  decidedAt: string | null;
  baseUpdatedAt: string | null;
  authorId: string | null;
  author: string | null;
  decidedBy: string | null;
  currentMeta: string | null;
  currentUpdatedAt: string | null;
  currentProjectId: string | null;
  mine: boolean;
}

export interface ItemRow {
  id: string;
  meta: string;
  rotateAfter: string | null;
  createdAt: string;
  updatedAt: string;
  pending: PendingInfo | null;
  hasTotp?: boolean;
}

export interface OfflineRow {
  id: string;
  projectId: string;
  meta?: string;
  secret?: string;
  rotateAfter: string | null;
  createdAt: string;
  updatedAt: string;
  hasTotp: boolean;
}

export interface OfflineEvent {
  itemId: string;
  type: 'reveal' | 'copy' | 'open';
  action?: RevealPurpose['action'];
  field?: string;
  at: string;
}

export interface Grant {
  userId: string;
  wrappedKey: string;
}

export interface RequestRow {
  id: string;
  message: string;
  templates: ItemType[];
  status: 'open' | 'submitted' | 'imported' | 'cancelled';
  expiresAt: string;
  createdAt: string;
  submittedAt: string | null;
  submission: string | null;
  protectedPrivateKey: string;
  createdBy: string | null;
  expired: boolean;
}

export interface LogEntry {
  id: number;
  userId: string | null;
  email: string | null;
  projectId: string | null;
  itemId: string | null;
  action: string;
  details: Record<string, unknown>;
  ip: string | null;
  at: string;
}

export interface OffboardingReport {
  userId: string;
  removedAt: string | null;
  projects: string[];
  items: { id: string; projectId: string; meta: string; lastViewedAt: string | null; rotated: boolean; checked: boolean }[];
}

export type RevealPurpose =
  | { action: 'show' | 'copy'; field: string }
  | { action: 'totp' | 'notes' | 'edit' | 'move' | 'passkey' };

export interface SessionInfo {
  id: string;
  kind: 'password' | 'unlock' | 'extension';
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
  label?: string | null;
}

export interface Credentials {
  salt: string;
  kdf: KdfParams;
  secretKeyId: string | null;
  protectedSecretKey: string | null;
}

export interface SecretKeyChange {
  authHash: string;
  newAuthHash: string;
  salt: string;
  kdf: KdfParams;
  protectedKey: string;
  secretKeyId: string | null;
  protectedSecretKey: string | null;
}

export interface RegisterBody {
  userId: string;
  email: string;
  salt: string;
  kdf: KdfParams;
  authHash: string;
  protectedKey: string;
  publicKey: string;
  protectedPrivateKey: string;
  org: { id: string; name: string; orgKey: string };
  locale?: string;
  captcha?: string;
  from?: string;
}

type T = string;

export interface Promo {
  code: string;
  percent: number;
  story: string;
  plan: string;
  createdAt: string;
  usedAt: string | null;
}

export const api = {
  plans: () => request<PlanCatalog>('GET', '/api/plans', {}),
  billingConfig: () => request<{ provider: string; environment?: string }>('GET', '/api/billing/config', {}),
  billingCheckout: (token: T, order: BillingOrder) =>
    request<{ provider: 'paddle' | 'gumroad'; url: string; embedUrl?: string; transactionId?: string; discount?: number }>('POST', '/api/billing/checkout', { token, body: order }),
  billingConfirm: (token: T, orgId: string, transactionId: string) =>
    request<{ status: string; active: boolean }>('POST', '/api/billing/confirm', { token, body: { orgId, transactionId } }),
  billingCancel: (token: T, orgId: string) => request<{ ok: true }>('POST', '/api/billing/cancel', { token, body: { orgId } }),
  billingResume: (token: T, orgId: string) => request<{ ok: true }>('POST', '/api/billing/resume', { token, body: { orgId } }),
  billingPreview: (token: T, order: BillingOrder) =>
    request<{ amount: string; currency: string; nextBilledAt: string | null }>('POST', '/api/billing/change', { token, body: { ...order, preview: true } }),
  billingChange: (token: T, order: BillingOrder) => request<{ ok: true }>('POST', '/api/billing/change', { token, body: order }),
  billingPortal: (token: T, orgId: string) => request<{ url: string }>('POST', '/api/billing/portal', { token, body: { orgId } }),
  promo: (token: T) => request<{ promo: Promo | null; eligible: boolean; claimed: boolean }>('GET', '/api/promo', { token }),
  declinePromo: (token: T) => request<{ ok: true }>('DELETE', '/api/promo', { token }),
  activatePromo: (token: T, code: string) => request<{ promo: Promo }>('POST', '/api/promo/activate', { token, body: { code } }),
  claimPromo: (token: T, story: string, score: number) =>
    request<{ promo: Promo; existing: boolean }>('POST', '/api/promo/claim', { token, body: { story, score } }),
  prelogin: (email: string) => request<{ salt: string; kdf: KdfParams; secretKeyId?: string | null }>('POST', '/api/auth/prelogin', { body: { email } }),
  captchaConfig: () => request<{ siteKey: string }>('GET', '/api/auth/captcha', {}),
  register: (body: RegisterBody) => request<{ ok: true }>('POST', '/api/auth/register', { body }),
  telegramPrelogin: (initData: string) =>
    request<{ email: string; salt: string; kdf: KdfParams; secretKeyId?: string | null }>('POST', '/api/auth/telegram/prelogin', { body: { initData } }),
  telegramLogin: (body: { initData: string; authHash: string; totp?: string; secretKeyId?: string }) =>
    request<{ token: string; userId: string; email: string; protectedKey: string; publicKey: string; protectedPrivateKey: string; locale: string | null }>(
      'POST',
      '/api/auth/telegram/login',
      { body },
    ),
  login: (body: { email: string; authHash: string; totp?: string; secretKeyId?: string }) =>
    request<{ token: string; userId: string; protectedKey: string; publicKey: string; protectedPrivateKey: string; locale: string | null }>(
      'POST',
      '/api/auth/login',
      { body },
    ),
  me: (token: T) =>
    request<{
      userId: string;
      email: string;
      publicKey: string;
      twoFactorEnabled: boolean;
      locale: string | null;
      theme: ThemePref | null;
      avatarVersion: number | null;
      totpPolicy: 'always' | 'new_ip';
      recoveryCreatedAt: string | null;
      secretKey?: boolean;
      secretKeyOffered?: boolean;
      backupCodesLeft: number;
    }>(
      'GET',
      '/api/me',
      { token },
    ),
  setTotpPolicy: (token: T, policy: 'always' | 'new_ip') => request<{ ok: true }>('PUT', '/api/me/totp-policy', { token, body: { policy } }),
  createUnlockDevice: (
    token: T,
    body:
      | { method: 'none' }
      | { method: 'pin'; pin: string }
      | { method: 'totp' }
      | { method: 'passkey'; passkey: { credentialId: string; publicKey: string; alg: number; clientData: string } },
  ) =>
    request<{ id: string; secret: string }>('POST', '/api/unlock-devices', { token, body }),
  deleteUnlockDevice: (token: T, id: string) => request<{ ok: true }>('DELETE', `/api/unlock-devices/${id}`, { token }),
  unlockChallenge: (id: string) => request<{ challenge: string }>('POST', `/api/unlock-devices/${id}/challenge`, { body: {} }),
  unlockDevice: (id: string, body: { pin?: string; code?: string; secret?: string; passkey?: { clientData: string; authData: string; signature: string } }) =>
    request<{
      secret: string;
      token: string;
      userId: string;
      email: string;
      salt: string;
      kdf: unknown;
      protectedKey: string;
      publicKey: string;
      protectedPrivateKey: string;
      locale: string | null;
    }>('POST', `/api/unlock-devices/${id}/unlock`, { body }),
  uploadAvatar: (token: T, image: string) => request<{ avatarVersion: number }>('PUT', '/api/me/avatar', { token, body: { image } }),
  deleteAvatar: (token: T) => request<{ ok: true }>('DELETE', '/api/me/avatar', { token }),
  uploadOrgAvatar: (token: T, orgId: string, image: string) =>
    request<{ avatarVersion: number }>('PUT', `/api/orgs/${orgId}/avatar`, { token, body: { image } }),
  deleteOrgAvatar: (token: T, orgId: string) => request<{ ok: true }>('DELETE', `/api/orgs/${orgId}/avatar`, { token }),
  setLocale: (token: T, locale: string) => request<{ ok: true }>('PUT', '/api/me/locale', { token, body: { locale } }),
  setTheme: (token: T, theme: ThemePref) => request<{ ok: true }>('PUT', '/api/me/theme', { token, body: { theme } }),
  setup2fa: (token: T) => request<{ otpauth: string; secret: string; qr: string }>('POST', '/api/2fa/setup', { token, body: {} }),
  enable2fa: (token: T, code: string) => request<{ ok: true; backupCodes: string[] }>('POST', '/api/2fa/enable', { token, body: { code } }),
  backupCodes: (token: T, authHash: string) => request<{ codes: string[] }>('POST', '/api/2fa/backup-codes', { token, body: { authHash } }),
  telegram: (token: T) =>
    request<{ available: boolean; bot: string; linked: boolean; username?: string; phone?: string; linkedAt?: string }>('GET', '/api/telegram', { token }),
  telegramLink: (token: T) => request<{ code: string; url: string; bot: string; expiresAt: string }>('POST', '/api/telegram/link', { token }),
  telegramUnlink: (token: T) => request<{ ok: true }>('DELETE', '/api/telegram', { token }),
  upgradeKeys: (token: T, body: { publicKey: string; protectedPrivateKey: string }) =>
    request<{ ok: true }>('PUT', '/api/me/keys', { token, body }),
  credentials: (token: T) => request<Credentials>('GET', '/api/me/credentials', { token }),
  checkCredentials: (token: T, authHash: string) => request<{ protectedKey: string }>('POST', '/api/me/credentials', { token, body: { authHash } }),
  setSecretKey: (token: T, body: SecretKeyChange) => request<{ ok: true }>('PUT', '/api/me/secret-key', { token, body }),
  setRecovery: (token: T, body: { authHash: string; recoveryAuth: string; recoveryKey: string }) =>
    request<{ ok: true }>('PUT', '/api/me/recovery', { token, body }),
  recoverStart: (body: { email: string; recoveryAuth: string }) => request<{ recoveryKey: string; secretKeyId?: string | null; protectedSecretKey?: string | null }>('POST', '/api/auth/recover/start', { body }),
  recoverComplete: (body: {
    email: string;
    recoveryAuth: string;
    salt: string;
    kdf: KdfParams;
    authHash: string;
    protectedKey: string;
    newRecoveryAuth: string;
    newRecoveryKey: string;
    secretKeyId?: string;
  }) => request<{ ok: true }>('POST', '/api/auth/recover/complete', { body }),
  sessions: (token: T) => request<SessionInfo[]>('GET', '/api/sessions', { token }),
  revokeSession: (token: T, id: string) => request<{ ok: true }>('DELETE', `/api/sessions/${id}`, { token }),
  labelSession: (token: T, id: string, label: string) => request<{ ok: true }>('PUT', `/api/sessions/${id}/label`, { token, body: { label } }),
  revokeOtherSessions: (token: T, keepDevice?: string) =>
    request<{ ok: true; count: number }>('POST', '/api/sessions/revoke-others', { token, body: { keepDevice } }),
  extensionSession: (token: T) =>
    request<{
      token: string;
      userId: string;
      email: string;
      salt: string;
      kdf: KdfParams;
      protectedKey: string;
      publicKey: string;
      protectedPrivateKey: string;
      locale: string | null;
    }>('POST', '/api/sessions/extension', { token, body: {} }),
  setSessionKey: (token: T, key: string) => request<{ ok: true }>('PUT', '/api/sessions/current/key', { token, body: { key } }),
  sessionKey: (token: T) => request<{ key: string }>('GET', '/api/sessions/current/key', { token }),
  logout: (token: T) => request<{ ok: true }>('POST', '/api/auth/logout', { token, body: {} }),
  vaultDump: (token: T, orgId: string, purpose: 'export' | 'audit') =>
    request<{ items: { id: string; projectId: string; meta: string; secret: string; rotateAfter: string | null; createdAt: string; updatedAt: string }[] }>(
      'POST',
      `/api/orgs/${orgId}/vault-dump`,
      { token, body: { purpose } },
    ),
  favorites: (token: T, orgId: string) => cached(`favorites:${orgId}`, () => request<string[]>('GET', `/api/orgs/${orgId}/favorites`, { token })),
  setFavorite: (token: T, itemId: string, on: boolean) => request<{ ok: true }>('PUT', `/api/items/${itemId}/favorite`, { token, body: { on } }),
  async breachRange(token: T, prefix: string): Promise<string> {
    let res: Response;
    try {
      res = await fetch(apiBase() + `/api/breach/${prefix}`, { headers: { authorization: `Bearer ${token}` } });
    } catch {
      throw new ApiError(0, 'network_error');
    }
    if (!res.ok) throw new ApiError(res.status, 'breach_unavailable');
    return res.text();
  },
  changePassword: (token: T, body: { authHash: string; newAuthHash: string; salt: string; kdf: KdfParams; protectedKey: string; secretKeyId?: string }) =>
    request<{ ok: true }>('POST', '/api/auth/password', { token, body }),
  disable2fa: (token: T, authHash: string, code: string) =>
    request<{ ok: true }>('POST', '/api/2fa/disable', { token, body: { authHash, code } }),

  orgs: (token: T) => cached('orgs', () => request<OrgInfo[]>('GET', '/api/orgs', { token })),
  ban: (token: T) => request<BanInfo>('GET', '/api/ban', { token }),
  appealBan: (token: T, text: string) => request<{ ok: true }>('POST', '/api/ban/messages', { token, body: { text } }),
  createOrg: (token: T, body: { id: string; name: string; orgKey: string }) => request('POST', '/api/orgs', { token, body }),
  updateOrg: (token: T, orgId: string, body: { name?: string; require2fa?: boolean; requireApproval?: boolean; description?: string; website?: string; contactEmail?: string }) =>
    request('PATCH', `/api/orgs/${orgId}`, { token, body }),
  members: (token: T, orgId: string) => request<MemberInfo[]>('GET', `/api/orgs/${orgId}/members`, { token }),
  keyTasks: (token: T, orgId: string) =>
    request<{
      pendingMembers: { userId: string; email: string; publicKey: string; role: Role }[];
      projectKeys: { projectId: string; userId: string; publicKey: string }[];
    }>('GET', `/api/orgs/${orgId}/key-tasks`, { token }),
  activateMember: (token: T, orgId: string, userId: string, orgKey: string) =>
    request('POST', `/api/orgs/${orgId}/members/${userId}/activate`, { token, body: { orgKey } }),
  setMemberRole: (token: T, orgId: string, userId: string, body: { owner?: boolean; roleId?: string }) =>
    request('PATCH', `/api/orgs/${orgId}/members/${userId}`, { token, body }),
  lookupUser: (token: T, orgId: string, email: string) =>
    request<{ registered: false } | { registered: true; userId: string; email: string; publicKey: string }>(
      'POST',
      `/api/orgs/${orgId}/lookup`,
      { token, body: { email } },
    ),
  addMember: (token: T, orgId: string, body: { userId: string; roleId: string; orgKey: string }) =>
    request('POST', `/api/orgs/${orgId}/members`, { token, body }),
  roles: (token: T, orgId: string) => request<RoleInfo[]>('GET', `/api/orgs/${orgId}/roles`, { token }),
  createRole: (token: T, orgId: string, body: { name: string; perms: TeamPerm[] }) =>
    request<{ id: string }>('POST', `/api/orgs/${orgId}/roles`, { token, body }),
  updateRole: (token: T, orgId: string, roleId: string, body: { name?: string; perms?: TeamPerm[] }) =>
    request('PUT', `/api/orgs/${orgId}/roles/${roleId}`, { token, body }),
  deleteRole: (token: T, orgId: string, roleId: string) => request('DELETE', `/api/orgs/${orgId}/roles/${roleId}`, { token }),
  grants: (token: T, orgId: string, targetKind: TargetKind, targetId: string) =>
    request<GrantInfo[]>('GET', `/api/orgs/${orgId}/grants?${new URLSearchParams({ targetKind, targetId })}`, { token }),
  setGrant: (
    token: T,
    orgId: string,
    body: { targetKind: TargetKind; targetId: string; subjectKind: SubjectKind; subjectId: string; perms: ResPerm[]; expiresAt?: string | null },
  ) => request('PUT', `/api/orgs/${orgId}/grants`, { token, body }),
  setRestricted: (token: T, orgId: string, body: { targetKind: 'client' | 'project'; targetId: string; restricted: boolean }) =>
    request('PUT', `/api/orgs/${orgId}/restricted`, { token, body }),
  removeMember: (token: T, orgId: string, userId: string) =>
    request<OffboardingReport>('POST', `/api/orgs/${orgId}/members/${userId}/remove`, { token, body: {} }),
  offboarding: (token: T, orgId: string, userId: string) =>
    request<OffboardingReport>('GET', `/api/orgs/${orgId}/offboarding/${userId}`, { token }),
  createInvite: (token: T, orgId: string, body: { roleId: string; email: string }) =>
    request<{ id: string }>('POST', `/api/orgs/${orgId}/invites`, { token, body }),
  invites: (token: T, orgId: string) =>
    request<{ id: string; roleId: string | null; email: string; expiresAt: string; createdAt: string }[]>(
      'GET',
      `/api/orgs/${orgId}/invites`,
      { token },
    ),
  revokeInvite: (token: T, id: string) => request('DELETE', `/api/invites/${id}`, { token }),
  inviteInfo: (id: string, inviteToken: string) =>
    request<{ orgName: string; role: Role; email: string | null; expiresAt: string }>('POST', `/api/invites/${id}/info`, {
      body: { token: inviteToken },
    }),
  acceptInvite: (token: T, id: string, inviteToken: string) =>
    request<{ orgId: string }>('POST', `/api/invites/${id}/accept`, { token, body: { token: inviteToken } }),
  log: (
    token: T,
    orgId: string,
    q: { before?: number; userId?: string; itemId?: string; projectId?: string; actions?: string; from?: string; to?: string } = {},
  ) => {
    const params = new URLSearchParams({ limit: '100' });
    for (const [k, v] of Object.entries(q)) if (v !== undefined) params.set(k, String(v));
    return request<LogEntry[]>('GET', `/api/orgs/${orgId}/log?${params}`, { token });
  },

  tree: (token: T, orgId: string) => cached(`tree:${orgId}`, () => request<TreeData>('GET', `/api/orgs/${orgId}/tree`, { token })),
  createClient: (token: T, orgId: string, body: { id: string; data: string }) =>
    request('POST', `/api/orgs/${orgId}/clients`, { token, body }),
  updateClient: (token: T, id: string, data: string) => request('PUT', `/api/clients/${id}`, { token, body: { data } }),
  deleteClient: (token: T, id: string, label?: string) => request('DELETE', `/api/clients/${id}`, { token, body: { label } }),
  createProject: (token: T, orgId: string, body: { id: string; clientId: string | null; data: string; keys: Grant[] }) =>
    request('POST', `/api/orgs/${orgId}/projects`, { token, body }),
  updateProject: (token: T, id: string, data: string, clientId: string | null) =>
    request('PUT', `/api/projects/${id}`, { token, body: { data, clientId } }),
  deleteProject: (token: T, id: string, label?: string) => request<{ ok: true; pending?: boolean; changeId?: string }>('DELETE', `/api/projects/${id}`, { token, body: { label } }),
  changes: (token: T, orgId: string) => request<{ canApprove: boolean; changes: ChangeRow[] }>('GET', `/api/orgs/${orgId}/changes`, { token }),
  approveChange: (token: T, id: string) => request<{ ok: true }>('POST', `/api/changes/${id}/approve`, { token, body: {} }),
  rejectChange: (token: T, id: string, comment?: string) => request<{ ok: true }>('POST', `/api/changes/${id}/reject`, { token, body: { comment } }),
  cancelChange: (token: T, id: string) => request<{ ok: true }>('DELETE', `/api/changes/${id}`, { token }),
  grant: (token: T, id: string, grants: Grant[]) => request('POST', `/api/projects/${id}/keys`, { token, body: { grants } }),

  bulkItems: (token: T, projectId: string, items: { id: string; meta: string; secret: string; hasTotp: boolean; passkeyTag?: string }[], source?: string) =>
    request<{ ok: true; count?: number; pending?: boolean }>('POST', `/api/projects/${projectId}/items/bulk`, { token, body: { items, source } }),
  trash: (token: T, orgId: string) =>
    request<{
      retentionDays: number;
      folders: { id: string; data: string; deletedAt: string; deletedBy: string | null; myKey: string | null; itemCount: number }[];
      items: { id: string; projectId: string; meta: string; deletedAt: string; deletedBy: string | null }[];
    }>('GET', `/api/orgs/${orgId}/trash`, { token }),
  restoreItem: (token: T, id: string) => request('POST', `/api/items/${id}/restore`, { token, body: {} }),
  purgeItem: (token: T, id: string, label?: string) => request('DELETE', `/api/items/${id}/purge`, { token, body: { label } }),
  restoreProject: (token: T, id: string) => request('POST', `/api/projects/${id}/restore`, { token, body: {} }),
  purgeProject: (token: T, id: string, label?: string) => request('DELETE', `/api/projects/${id}/purge`, { token, body: { label } }),
  items: (token: T, projectId: string) => cached(`items:${projectId}`, () => request<ItemRow[]>('GET', `/api/projects/${projectId}/items`, { token })),
  createItem: (token: T, projectId: string, body: { id: string; meta: string; secret: string; hasTotp: boolean; passkeyTag?: string }) =>
    request<{ ok: true; pending?: boolean; changeId?: string }>('POST', `/api/projects/${projectId}/items`, { token, body }),
  moveItem: (token: T, id: string, body: { projectId: string; meta: string; secret: string }) =>
    request<{ ok: true; pending?: boolean; changeId?: string }>('PUT', `/api/items/${id}/move`, { token, body }),
  flagTotp: (token: T, projectId: string, ids: string[]) => request<{ ok: true }>('POST', `/api/projects/${projectId}/items/totp`, { token, body: { ids } }),
  updateItem: (token: T, id: string, body: { meta: string; secret: string; rotated: boolean; hasTotp: boolean; passkeyTag?: string; passkeyBase?: string }) =>
    request<{ ok: true; pending?: boolean; changeId?: string }>('PUT', `/api/items/${id}`, { token, body }),
  rotationOk: (token: T, id: string) => request<{ ok: true }>('POST', `/api/items/${id}/rotation-ok`, { token, body: {} }),
  deleteItem: (token: T, id: string, label?: string) => request<{ ok: true; pending?: boolean; changeId?: string }>('DELETE', `/api/items/${id}`, { token, body: { label } }),
  revealSecret: (token: T, id: string, purpose: RevealPurpose) =>
    cached(
      `secret:${id}`,
      () => request<{ secret: string }>('GET', `/api/items/${id}/secret?${new URLSearchParams(purpose)}`, { token }),
      () => noteOffline({ itemId: id, type: 'reveal', ...purpose }),
    ),
  itemEvent: (token: T, id: string, body: { action: 'copy' | 'open'; field: string }) =>
    request<{ ok: true }>('POST', `/api/items/${id}/events`, { token, body }).catch((err) => {
      if (unreachable(err)) noteOffline({ itemId: id, type: body.action, field: body.field });
      throw err;
    }),
  offlineCopy: (token: T, orgId: string, since?: string) =>
    request<{ items: OfflineRow[] }>('POST', `/api/orgs/${orgId}/offline`, { token, body: since ? { since } : {} }),
  offlineEvents: (token: T, orgId: string, events: OfflineEvent[]) =>
    request<{ ok: true }>('POST', `/api/orgs/${orgId}/offline/events`, { token, body: { events } }),

  createRequest: (
    token: T,
    projectId: string,
    body: { id: string; message: string; templates: ItemType[]; publicKey: string; protectedPrivateKey: string; expiresInHours: number },
  ) => request<{ token: string; expiresAt: string }>('POST', `/api/projects/${projectId}/requests`, { token, body }),
  requests: (token: T, projectId: string) => request<RequestRow[]>('GET', `/api/projects/${projectId}/requests`, { token }),
  closeRequest: (token: T, id: string, status: 'imported' | 'cancelled') =>
    request('POST', `/api/requests/${id}/close`, { token, body: { status } }),
  openRequest: (id: string, requestToken: string) =>
    request<{ orgName: string; message: string; templates: ItemType[]; publicKey: string; expiresAt: string }>(
      'POST',
      `/api/requests/${id}/open`,
      { body: { token: requestToken } },
    ),
  submitRequest: (id: string, requestToken: string, submission: string) =>
    request('POST', `/api/requests/${id}/submit`, { body: { token: requestToken, submission } }),
};

const KNOWN = new Set([
  'app_outdated',
  'recovery_required',
  'secret_key_changed',
  'secret_key_missing',
  'secret_key_unavailable',
  'role_above_yours',
  'own_role',
  'promo_not_first',
  'promo_already_claimed',
  'promo_invalid',
  'promo_user_has',
  'promo_unavailable',
  'billing_unavailable',
  'billing_owner_only',
  'subscription_exists',
  'subscription_missing',
  'billing_payment_failed',
  'invalid_credentials',
  'banned',
  'invalid_password',
  'totp_required',
  'invalid_totp',
  'email_taken',
  'network_error',
  'offline_expired',
  'unauthorized',
  'invalid_request',
  'rate_limited',
  'totp_already_enabled',
  'twofa_enforced',
  'twofa_required',
  'membership_pending',
  'no_project_access',
  'forbidden',
  'not_found',
  'invite_invalid',
  'invite_email_mismatch',
  'already_member',
  'plan_members_limit',
  'plan_requests_limit',
  'plan_teams_limit',
  'plan_totp_limit',
  'last_owner',
  'request_invalid',
  'cannot_revoke_admin',
  'invalid_expiry',
  'invalid_image',
  'invalid_role',
  'role_in_use',
  'last_role',
  'already_registered',
  'not_a_member',
  'invalid_pin',
  'invalid_passkey',
  'unlock_revoked',
  'totp_not_enabled',
  'invalid_recovery',
  'breach_unavailable',
  'change_pending',
  'change_stale',
  'passkey_changed',
  'change_decided',
]);

export type ServerEvent = { type: 'orgs' } | { type: 'org'; orgId: string } | { type: 'sessions' } | { type: 'favorites' } | { type: 'ban' };

export function subscribeEvents(token: T, onEvent: (e: ServerEvent) => void, onReconnect: () => void): () => void {
  if (token === OFFLINE_TOKEN) return () => {};
  let stopped = false;
  let ctrl: AbortController | null = null;
  let first = true;
  (async () => {
    while (!stopped) {
      ctrl = new AbortController();
      try {
        const res = await fetch(apiBase() + '/api/events', { headers: { authorization: `Bearer ${token}` }, signal: ctrl.signal });
        if (res.status === 401) return;
        if (!res.ok || !res.body) throw new Error('events');
        if (!first) onReconnect();
        first = false;
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            for (const line of chunk.split('\n')) {
              if (!line.startsWith('data: ')) continue;
              try {
                onEvent(JSON.parse(line.slice(6)) as ServerEvent);
              } catch {}
            }
          }
        }
      } catch {}
      if (!stopped) await new Promise((r) => setTimeout(r, 3000));
    }
  })();
  return () => {
    stopped = true;
    ctrl?.abort();
  };
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return KNOWN.has(err.code) ? t(`err.${err.code}` as Key) : t('err.generic', { status: err.status });
  if (err instanceof UserError) return err.message;
  if (err instanceof DOMException && err.name === 'OperationError') return t('err.decrypt');
  if (err instanceof DOMException && err.name === 'NotAllowedError') return t('err.passkeyCancelled');
  if (err instanceof DOMException && ['SecurityError', 'NotSupportedError', 'InvalidStateError'].includes(err.name))
    return t('err.passkeyUnavailable', { reason: err.name });
  if (err instanceof Error && err.message === 'no_charset') return t('gen.noCharset');
  console.error(err);
  return t('err.unexpected');
}
