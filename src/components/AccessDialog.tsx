import { useEffect, useState } from 'react';
import { api, errorMessage, type ActionPerm, type GrantInfo, type MemberInfo, type ResPerm, type RoleInfo } from '../api';
import type { Session } from '../session';
import { roleName, runKeyTasks, type OrgState } from '../workspace';
import { Dialog } from './Dialog';
import { SkeletonRows } from './Skeleton';
import { Icon } from './Icon';
import { actionsOf, PermChecks } from './TeamView';
import { UserAvatar } from './UserAvatar';
import { fmtDateTime, t, tp, type Key } from '../i18n';
import { Select } from './Select';

const durations = (): { label: string; hours: number | null }[] => [
  { label: t('access.forever'), hours: null },
  { label: tp('dur.hours', 1), hours: 1 },
  { label: tp('dur.days', 1), hours: 24 },
  { label: tp('dur.days', 7), hours: 24 * 7 },
  { label: tp('dur.days', 30), hours: 24 * 30 },
];

export interface AccessTarget {
  kind: 'project' | 'client';
  id: string;
  name: string;
  restricted: boolean;
}

export function subjectLabel(g: { subjectKind: string; subjectId: string }, roles: RoleInfo[], members: MemberInfo[]) {
  if (g.subjectKind === 'role') return roleName(roles.find((r) => r.id === g.subjectId)) || '—';
  return members.find((m) => m.userId === g.subjectId)?.email ?? '—';
}

export function actionsLabel(perms: readonly string[]) {
  const a = actionsOf(perms);
  return a.length ? a.map((p) => t(`res.${p}` as Key).toLowerCase()).join(', ') : t('access.viewOnly');
}

export function AccessDialog({
  session,
  state,
  target,
  onChanged,
  onClose,
}: {
  session: Session;
  state: OrgState;
  target: AccessTarget;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [grants, setGrants] = useState<GrantInfo[] | null>(null);
  const [members, setMembers] = useState<MemberInfo[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [restricted, setRestricted] = useState(target.restricted);
  const [pick, setPick] = useState('');
  const [hours, setHours] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const org = state.org;
  const parentRestricted =
    target.kind === 'project' && !!state.clients.find((c) => c.id === state.projects.find((p) => p.id === target.id)?.clientId)?.restricted;
  const closed = restricted || parentRestricted;

  const reload = async () => {
    const [g, m, r] = await Promise.all([
      api.grants(session.token, org.id, target.kind, target.id),
      api.members(session.token, org.id),
      api.roles(session.token, org.id),
    ]);
    setGrants(g);
    setMembers(m.filter((x) => x.status === 'active'));
    setRoles(r);
  };

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [target.id]);

  async function after() {
    await reload();
    await runKeyTasks(session, state).catch(() => {});
    onChanged();
  }

  async function save(subjectKind: 'user' | 'role', subjectId: string, perms: ResPerm[], expiresAt: string | null = null) {
    setError(null);
    const before = grants;
    setGrants((gs) =>
      perms.length
        ? (gs ?? []).map((g) => (!g.inherited && g.subjectKind === subjectKind && g.subjectId === subjectId ? { ...g, perms } : g))
        : (gs ?? []).filter((g) => g.inherited || g.subjectKind !== subjectKind || g.subjectId !== subjectId),
    );
    try {
      await api.setGrant(session.token, org.id, { targetKind: target.kind, targetId: target.id, subjectKind, subjectId, perms, expiresAt });
      await after();
    } catch (e) {
      setGrants(before);
      setError(errorMessage(e));
    }
  }

  async function add() {
    const [kind, id] = pick.split(':') as ['user' | 'role', string];
    if (!id) return;
    setPick('');
    setBusy(true);
    setError(null);
    try {
      const expiresAt = kind === 'user' && hours ? new Date(Date.now() + hours * 3600_000).toISOString() : null;
      await api.setGrant(session.token, org.id, {
        targetKind: target.kind,
        targetId: target.id,
        subjectKind: kind,
        subjectId: id,
        perms: closed ? ['view'] : ['view', 'create', 'edit'],
        expiresAt,
      });
      await after();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function setVisibility(value: boolean) {
    if (value === restricted) return;
    setRestricted(value);
    setError(null);
    try {
      await api.setRestricted(session.token, org.id, { targetKind: target.kind, targetId: target.id, restricted: value });
      await after();
    } catch (e) {
      setRestricted(!value);
      setError(errorMessage(e));
    }
  }

  const changeActions = (g: GrantInfo, actions: ActionPerm[]) => {
    if (!actions.length && !closed) return save(g.subjectKind, g.subjectId, []);
    save(g.subjectKind, g.subjectId, ['view', ...actions], g.expiresAt);
  };

  const direct = (grants ?? []).filter((g) => !g.inherited);
  const inherited = (grants ?? []).filter((g) => g.inherited && !(closed && g.targetKind === 'org'));
  const taken = new Set(direct.map((g) => `${g.subjectKind}:${g.subjectId}`));
  const fullRoles = roles.filter((r) => r.perms.includes('access.manage'));
  const fullNames = [t('role.owner'), ...fullRoles.map((r) => roleName(r))];
  const candidates = {
    roles: roles.filter((r) => !taken.has(`role:${r.id}`) && !r.perms.includes('access.manage')),
    people: members.filter((m) => !taken.has(`user:${m.userId}`) && m.role !== 'owner' && !fullRoles.some((r) => r.id === m.roleId)),
  };

  const subject = (g: { subjectKind: string; subjectId: string }) => {
    if (g.subjectKind === 'role') {
      return (
        <>
          <span className="role-dot">
            <Icon name="users" size={14} />
          </span>
          <div className="table-main">
            <span>{subjectLabel(g, roles, members)}</span>
            <span className="note small">{t('access.roleTag')}</span>
          </div>
        </>
      );
    }
    const m = members.find((x) => x.userId === g.subjectId);
    return (
      <>
        <UserAvatar userId={g.subjectId} email={m?.email ?? '?'} version={m?.avatarVersion ?? null} size={28} />
        <div className="table-main">
          <span>{m?.email ?? '—'}</span>
        </div>
      </>
    );
  };

  const via = (g: GrantInfo) =>
    g.targetKind === 'org'
      ? t('access.viaOrg')
      : t('access.viaGroup', { name: state.clients.find((c) => c.id === g.targetId)?.name ?? '' });

  return (
    <Dialog
      title={target.kind === 'client' ? t('access.titleGroup', { name: target.name }) : t('access.title', { name: target.name })}
      onClose={onClose}
      wide
    >
      <div className="visibility">
        <span className="perm-sub-label">{t('access.visibility')}</span>
        <div className="tabs visibility-tabs" role="radiogroup">
          <button
            role="radio"
            aria-checked={!closed}
            className={!closed ? 'active' : ''}
            aria-selected={!closed}
            disabled={parentRestricted}
            onClick={() => setVisibility(false)}
          >
            <Icon name="users" size={15} /> {t('access.everyone')}
          </button>
          <button role="radio" aria-checked={closed} className={closed ? 'active' : ''} aria-selected={closed} onClick={() => setVisibility(true)}>
            <Icon name="lock" size={15} /> {t('access.selected')}
          </button>
        </div>
        <p className="note small">
          {parentRestricted ? t('access.parentClosed') : closed ? t('access.selectedHint', { names: fullNames.join(', ') }) : t('access.everyoneHint')}
        </p>
      </div>

      {!grants && !error && <SkeletonRows count={3} compact />}

      {grants && (
        <>
          <span className="perm-sub-label">{closed ? t('access.whoSees') : t('access.whoMore')}</span>
          <div className="table access-table">
            {direct.length === 0 && inherited.length === 0 && <p className="note">{t('access.none')}</p>}
            {direct.map((g) => (
              <div className="table-row access-row" key={`${g.subjectKind}:${g.subjectId}`}>
                <div className="access-who">
                  {subject(g)}
                  {g.expiresAt && <span className="note small">{t('access.until', { date: fmtDateTime(g.expiresAt) })}</span>}
                </div>
                <PermChecks perms={g.perms} compact onChange={(a) => changeActions(g, a)} />
                <button className="icon-btn danger" title={t('access.revoke')} onClick={() => save(g.subjectKind, g.subjectId, [])}>
                  <Icon name="close" size={15} />
                </button>
              </div>
            ))}
            {inherited.map((g) => (
              <div className="table-row access-row muted" key={`i:${g.targetKind}:${g.subjectKind}:${g.subjectId}`}>
                <div className="access-who">
                  {subject(g)}
                  <span className="note small">{via(g)}</span>
                </div>
                <PermChecks perms={g.perms} disabled compact onChange={() => {}} />
                <span className="icon-btn-spacer" />
              </div>
            ))}
          </div>
        </>
      )}

      {grants && (candidates.roles.length > 0 || candidates.people.length > 0) && (
        <div className="access-add">
          <Select
            className="grow"
            value={pick}
            placeholder={t('access.pickPh')}
            onChange={setPick}
            options={[
              ...candidates.roles.map((r) => ({ value: `role:${r.id}`, label: roleName(r), group: t('access.roles') })),
              ...candidates.people.map((m) => ({ value: `user:${m.userId}`, label: m.email, group: t('access.people') })),
            ]}
          />
          {pick.startsWith('user:') && (
            <Select
              value={String(hours ?? '')}
              onChange={(v) => setHours(v ? Number(v) : null)}
              options={durations().map((d) => ({ value: String(d.hours ?? ''), label: d.label }))}
            />
          )}
          <button className="primary pill" disabled={busy || !pick} onClick={add}>
            <Icon name="plus" size={16} /> {t('access.add')}
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </Dialog>
  );
}

export function AccessBadges({
  session,
  state,
  target,
  version,
  onOpen,
}: {
  session: Session;
  state: OrgState;
  target: AccessTarget;
  version: number;
  onOpen?: () => void;
}) {
  const [grants, setGrants] = useState<GrantInfo[]>([]);
  const [members, setMembers] = useState<MemberInfo[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const parentRestricted =
    target.kind === 'project' && !!state.clients.find((c) => c.id === state.projects.find((p) => p.id === target.id)?.clientId)?.restricted;
  const closed = target.restricted || parentRestricted;

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.grants(session.token, state.org.id, target.kind, target.id),
      api.members(session.token, state.org.id),
      api.roles(session.token, state.org.id),
    ])
      .then(([g, m, r]) => {
        if (!alive) return;
        setGrants(g);
        setMembers(m);
        setRoles(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [target.id, target.restricted, version]);

  const shown = grants.filter((g) => !(closed && g.targetKind === 'org'));
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag className={`access-badges${onOpen ? ' clickable' : ''}`} onClick={onOpen} title={onOpen ? t('project.whoSees') : undefined}>
      <span className={`access-badge${closed ? ' closed' : ''}`}>
        <Icon name={closed ? 'lock' : 'users'} size={12} />
        {closed ? t('access.selected') : t('access.everyone')}
      </span>
      {shown.slice(0, 3).map((g) => (
        <span className="access-badge" key={`${g.targetKind}:${g.subjectKind}:${g.subjectId}`} title={`${subjectLabel(g, roles, members)}: ${actionsLabel(g.perms)}`}>
          <b>{subjectLabel(g, roles, members)}</b>
          <span>{actionsLabel(g.perms)}</span>
        </span>
      ))}
      {shown.length > 3 && (
        <span className="access-badge more" title={shown.slice(3).map((g) => `${subjectLabel(g, roles, members)}: ${actionsLabel(g.perms)}`).join('\n')}>
          +{shown.length - 3}
        </span>
      )}
    </Tag>
  );
}
