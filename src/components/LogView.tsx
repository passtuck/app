import { useEffect, useState, type ReactNode } from 'react';
import { api, errorMessage, type LogEntry, type MemberInfo, type Role, type RoleInfo } from '../api';
import type { Session } from '../session';
import { loadItems, openLabel, roleName, type OrgState } from '../workspace';
import { SkeletonRows } from './Skeleton';
import { Icon, type IconName } from './Icon';
import { fmtDate, fmtDateTime, t, type Key } from '../i18n';
import { Select } from './Select';

const ACTIONS: Record<string, IconName> = {
  'item.reveal': 'eye',
  'item.create': 'plus',
  'item.update': 'edit',
  'item.delete': 'trash',
  'item.import': 'upload',
  'item.restored': 'restore',
  'item.checked': 'check',
  'change.requested': 'clock',
  'change.rejected': 'close',
  'change.cancelled': 'close',
  'item.purged': 'trash',
  'project.restored': 'restore',
  'project.purged': 'trash',
  'item.move': 'folderMove',
  'item.copy': 'copy',
  'item.open': 'external',
  'project.created': 'folder',
  'project.deleted': 'trash',
  'project.grant': 'key',
  'project.revoke': 'lock',
  'client.created': 'group',
  'client.deleted': 'trash',
  'member.joined': 'users',
  'member.added': 'users',
  'role.created': 'users',
  'role.updated': 'users',
  'role.deleted': 'trash',
  'access.grant': 'key',
  'access.revoke': 'lock',
  'access.restrict': 'lock',
  'member.activated': 'check',
  'member.role': 'users',
  'member.removed': 'logout',
  'invite.created': 'link',
  'request.created': 'send',
  'request.submitted': 'send',
  'request.imported': 'check',
  'request.cancelled': 'close',
  'org.created': 'users',
  'org.updated': 'settings',
  'org.export': 'download',
  'org.audit': 'shield',
  'org.offline': 'offline',
};

const REVEAL_ICON: Record<string, IconName> = {
  show: 'eye',
  copy: 'copy',
  totp: 'clock',
  notes: 'note',
  edit: 'edit',
  move: 'folderMove',
  passkey: 'fingerprint',
};

const FIELD_KEYS = new Set(['url', 'username', 'password', 'totp', 'host', 'port', 'privateKey', 'database', 'domain']);

function describe(e: LogEntry): { label: string; icon: IconName } {
  const d = e.details as { action?: string; field?: string };
  if (e.action === 'org.updated') {
    const o = e.details as { name?: string; require2fa?: boolean; avatar?: boolean };
    if (o.avatar !== undefined) return { label: o.avatar ? t('log.org.logoSet') : t('log.org.logoRemoved'), icon: 'settings' };
    if (o.name) return { label: t('log.org.renamed', { name: o.name }), icon: 'settings' };
    if (o.require2fa !== undefined) return { label: o.require2fa ? t('log.org.2faOn') : t('log.org.2faOff'), icon: 'shield' };
  }
  const field = typeof d.field === 'string' && FIELD_KEYS.has(d.field) ? t(`log.f.${d.field}` as Key) : t('log.f.data');
  if (e.action === 'item.reveal' && d.action && d.action in REVEAL_ICON) {
    return { label: t(`log.reveal.${d.action}` as Key, { field }), icon: REVEAL_ICON[d.action]! };
  }
  if (e.action === 'item.copy') return { label: t('log.item.copy', { field }), icon: 'copy' };
  if (e.action === 'item.open') return { label: t('log.item.open'), icon: 'external' };
  return {
    label: e.action in ACTIONS ? t(`log.${e.action}` as Key) : e.action,
    icon: ACTIONS[e.action] ?? 'list',
  };
}

const ACTION_FILTERS: { id: string; actions: string; label: Key }[] = [
  { id: 'reveal', actions: 'item.reveal', label: 'logf.reveal' },
  { id: 'copy', actions: 'item.copy,item.open', label: 'logf.copy' },
  { id: 'items', actions: 'item.create,item.update,item.delete,item.move', label: 'logf.items' },
  { id: 'folders', actions: 'project.*,client.*', label: 'logf.folders' },
  { id: 'access', actions: 'access.*', label: 'logf.access' },
  { id: 'members', actions: 'member.*,invite.*', label: 'logf.members' },
  { id: 'roles', actions: 'role.*', label: 'logf.roles' },
  { id: 'requests', actions: 'request.*', label: 'logf.requests' },
  { id: 'changes', actions: 'change.*', label: 'logf.changes' },
  { id: 'settings', actions: 'org.*', label: 'logf.settings' },
];

const PERIODS: { id: string; label: Key }[] = [
  { id: '', label: 'logf.allTime' },
  { id: 'today', label: 'logf.today' },
  { id: '7', label: 'logf.days7' },
  { id: '30', label: 'logf.days30' },
  { id: 'custom', label: 'logf.custom' },
];

function periodRange(period: string, from: string, to: string): { from?: string; to?: string } {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const now = new Date();
  if (period === 'today') return { from: startOfDay(now).toISOString() };
  if (period === '7' || period === '30') {
    const d = startOfDay(now);
    d.setDate(d.getDate() - Number(period) + 1);
    return { from: d.toISOString() };
  }
  if (period === 'custom') {
    const out: { from?: string; to?: string } = {};
    if (from) out.from = new Date(from + 'T00:00:00').toISOString();
    if (to) {
      const end = new Date(to + 'T00:00:00');
      end.setDate(end.getDate() + 1);
      out.to = end.toISOString();
    }
    return out;
  }
  return {};
}

export function LogView({ session, state, onBack }: { session: Session; state: OrgState; onBack: () => void }) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [members, setMembers] = useState<MemberInfo[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [userId, setUserId] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [period, setPeriod] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [itemNames, setItemNames] = useState<Record<string, string>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [more, setMore] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(before?: number) {
    try {
      const page = await api.log(session.token, state.org.id, {
        before,
        userId: userId || undefined,
        actions: ACTION_FILTERS.find((f) => f.id === actionFilter)?.actions,
        ...periodRange(period, fromDate, toDate),
      });
      setEntries((prev) => (before ? [...prev, ...page] : page));
      setLoaded(true);
      setMore(page.length === 100);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    load();
  }, [state.org.id, userId, actionFilter, period, fromDate, toDate]);

  useEffect(() => {
    api.members(session.token, state.org.id).then(setMembers).catch(() => {});
    api.roles(session.token, state.org.id).then(setRoles).catch(() => {});
    (async () => {
      const names: Record<string, string> = {};
      for (const p of state.projects) {
        if (!p.key) continue;
        try {
          for (const it of await loadItems(session, p)) names[it.id] = it.meta.name;
        } catch {}
      }
      setItemNames(names);
    })();
  }, [state]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out: Record<string, string> = {};
      for (const e of entries) {
        const label = (e.details as { label?: unknown }).label;
        if (typeof label !== 'string') continue;
        const name = await openLabel(state, label);
        if (!name) continue;
        if (e.action === 'item.delete' && e.itemId) out[`i:${e.itemId}`] = name;
        if (e.action === 'project.deleted' && e.projectId) out[`p:${e.projectId}`] = name;
        const clientId = (e.details as { clientId?: unknown }).clientId;
        if (e.action === 'client.deleted' && typeof clientId === 'string') out[`c:${clientId}`] = name;
      }
      if (alive) setLabels(out);
    })();
    return () => {
      alive = false;
    };
  }, [entries, state]);

  const emailOf = (id: unknown) => members.find((m) => m.userId === id)?.email ?? t('log.member');
  const folderName = (id: unknown) =>
    typeof id === 'string' ? (state.projects.find((p) => p.id === id)?.name ?? labels[`p:${id}`] ?? null) : null;
  const itemName = (id: string) => itemNames[id] ?? labels[`i:${id}`] ?? null;
  const groupName = (id: unknown) =>
    typeof id === 'string' ? (state.clients.find((c) => c.id === id)?.name ?? labels[`c:${id}`] ?? null) : null;
  const q = (name: string | null) => (name ? <> «{name}»</> : null);

  function object(e: LogEntry): ReactNode {
    const d = e.details as Record<string, unknown>;
    const roleOf = (id: unknown) => roleName(roles.find((r) => r.id === id)) || null;
    const role = d.role === 'owner' ? t('role.owner') : typeof d.roleId === 'string' ? roleOf(d.roleId) : typeof d.role === 'string' ? t(`role.${d.role as Role}`) : null;
    if (e.action.startsWith('role.')) return q(typeof d.name === 'string' ? d.name : roleOf(d.roleId));
    if (e.action.startsWith('access.')) {
      const target = d.targetKind === 'org' ? t('access.viaOrg') : d.targetKind === 'client' ? `«${groupName(d.targetId) ?? ''}»` : `«${folderName(d.targetId) ?? t('log.deletedFolder')}»`;
      const who = d.subjectKind === 'role' ? roleOf(d.subjectId) : emailOf(d.subjectId);
      const perms = Array.isArray(d.perms) && d.perms.length ? ` (${d.perms.map((p) => t(`res.${p}` as Key).toLowerCase()).join(', ')})` : '';
      return <> {target} · {who}{perms}</>;
    }
    if (e.action.startsWith('change.')) {
      const kind = typeof d.kind === 'string' ? t(`chg.kind.${d.kind}` as Key).toLowerCase() : '';
      const target = e.itemId ? (itemName(e.itemId) ?? labels[`i:${e.itemId}`] ?? null) : folderName(e.projectId);
      return (
        <>
          {target && q(target)} {kind && <>({kind})</>}
          {e.action === 'change.rejected' && typeof d.author === 'string' && <> {t('log.for', { email: emailOf(d.author) })}</>}
        </>
      );
    }
    if (e.action.startsWith('item.') && e.itemId) {
      const name = itemName(e.itemId);
      return (
        <>
          {name ? q(name) : <> «{t('log.deletedItem')}»</>}
          {e.action === 'item.move' && <> {t('log.fromTo', { from: folderName(d.from) ?? t('log.deletedFolder'), to: folderName(e.projectId) ?? t('log.deletedFolder') })}</>}
          {e.action === 'item.update' && d.rotated === true && <> · {t('log.rotated')}</>}
        </>
      );
    }
    if (e.action.startsWith('project.')) {
      return (
        <>
          {q(folderName(e.projectId) ?? t('log.deletedFolder'))}
          {typeof d.userId === 'string' && <> {t('log.for', { email: emailOf(d.userId) })}</>}
          {e.action === 'project.grant' && typeof d.expiresAt === 'string' && <> {t('log.until', { date: fmtDate(d.expiresAt) })}</>}
        </>
      );
    }
    if (e.action.startsWith('client.')) return q(groupName(d.clientId));
    if (e.action === 'member.joined') return role && <> {t('log.asRole', { role })}</>;
    if (e.action.startsWith('member.') && typeof d.userId === 'string') {
      return (
        <>
          {d.userId !== e.userId && <> {emailOf(d.userId)}</>}
          {e.action === 'member.role' && role && <> {t('log.toRole', { role })}</>}
        </>
      );
    }
    if (e.action === 'invite.created') {
      return <> ({[role, typeof d.email === 'string' ? d.email : t('team.anyEmail')].filter(Boolean).join(', ')})</>;
    }
    return null;
  }

  return (
    <div className="page">
      <header className="page-head">
        <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
          <Icon name="back" />
        </button>
        <div>
          <h1>{t('ws.log')}</h1>
          <p className="note">{t('log.subtitle')}</p>
          {state.org.plan && state.org.plan.limits.logDays > 0 && <p className="note small">{t('plan.logNote', { days: state.org.plan.limits.logDays })}</p>}
        </div>
      </header>

      <div className="log-filters">
        <Select
          value={userId}
          onChange={setUserId}
          ariaLabel={t('logf.member')}
          options={[{ value: '', label: t('log.allMembers') }, ...members.map((m) => ({ value: m.userId, label: m.email }))]}
        />
        <Select
          value={actionFilter}
          onChange={setActionFilter}
          ariaLabel={t('logf.action')}
          options={[{ value: '', label: t('logf.allActions') }, ...ACTION_FILTERS.map((f) => ({ value: f.id, label: t(f.label) }))]}
        />
        <Select value={period} onChange={setPeriod} ariaLabel={t('logf.period')} options={PERIODS.map((p) => ({ value: p.id, label: t(p.label) }))} />
        {period === 'custom' && (
          <span className="log-dates">
            <input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} aria-label={t('logf.from')} />
            <span className="note">—</span>
            <input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} aria-label={t('logf.to')} />
          </span>
        )}
        {(userId || actionFilter || period) && (
          <button
            type="button"
            className="link log-reset"
            onClick={() => {
              setUserId('');
              setActionFilter('');
              setPeriod('');
              setFromDate('');
              setToDate('');
            }}
          >
            {t('logf.reset')}
          </button>
        )}
      </div>

      {error && <p className="banner">{error}</p>}

      {!loaded && !error && <SkeletonRows count={6} card />}

      <section className={loaded ? 'card section' : 'card section sk-hidden'}>
        <div className="table log">
          {entries.map((e) => {
            const { label, icon } = describe(e);
            const folder = folderName(e.projectId);
            return (
              <div className={`table-row${e.action === 'item.reveal' || e.action === 'item.copy' ? ' reveal' : ''}`} key={e.id}>
                <Icon name={icon} />
                <div className="table-main">
                  <span>
                    <b>{e.email ?? (e.action === 'request.submitted' ? t('log.guest') : t('log.system'))}</b> {label}
                    {object(e)}
                    {typeof (e.details as { approvedBy?: unknown }).approvedBy === 'string' && (
                      <span className="log-approved"> · {t('log.approvedBy', { email: emailOf((e.details as { approvedBy: string }).approvedBy) })}</span>
                    )}
                  </span>
                  <span className="note small">
                    {fmtDateTime(e.at)}
                    {typeof (e.details as { offlineAt?: unknown }).offlineAt === 'string' && ` · ${t('log.offlineAt', { time: fmtDateTime((e.details as { offlineAt: string }).offlineAt) })}`}
                    {folder && !e.action.startsWith('project.') && ` · ${t('log.folder', { name: folder })}`}
                    {e.ip && ` · ${e.ip}`}
                  </span>
                </div>
              </div>
            );
          })}
          {entries.length === 0 && !error && <p className="note">{userId || actionFilter || period ? t('logf.empty') : t('log.empty')}</p>}
        </div>
        {more && entries.length > 0 && (
          <button className="pill" onClick={() => load(entries[entries.length - 1]!.id)}>
            {t('log.more')}
          </button>
        )}
      </section>
    </div>
  );
}
