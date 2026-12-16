import { aad, decryptJSON, type ItemMeta } from '../core/index.js';
import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  errorMessage,
  ACTION_PERMS,
  RES_PERMS,
  type ActionPerm,
  type GrantInfo,
  type MemberInfo,
  type OffboardingReport,
  type ResPerm,
  type RoleInfo,
  type TeamPerm,
} from '../api';
import type { Session } from '../session';
import { addMemberByEmail, can, canIn, memberRoleName, roleName, runKeyTasks, type OrgState } from '../workspace';
import { confirmAction } from './Confirm';
import { Dialog } from './Dialog';
import { SkeletonRows } from './Skeleton';
import { Icon } from './Icon';
import { UserAvatar } from './UserAvatar';
import { fmtDate, fmtDateTime, t, tp, type Key } from '../i18n';
import { Select } from './Select';
import { TeamSection } from './SettingsPage';
import { BillingView } from './BillingView';

const PERM_GROUPS: { label: Key; perms: TeamPerm[] }[] = [
  { label: 'roles.groupPeople', perms: ['members.add', 'members.remove', 'members.assign', 'roles.manage'] },
  { label: 'roles.groupFolders', perms: ['folders.create'] },
  { label: 'roles.groupOther', perms: ['changes.approve', 'log.view', 'team.settings'] },
];

interface Props {
  session: Session;
  state: OrgState;
  onFlash: (text: string) => void;
  onChanged: () => void;
  onBack: () => void;
  onOrgChanged: () => void;
  version: number;
}

export function TeamView({ session, state, onFlash, onChanged, onBack, onOrgChanged, version }: Props) {
  const canSettings = can(state.org, 'team.settings');
  const [tab, setTab] = useState<'settings' | 'members' | 'roles' | 'plan'>(canSettings ? 'settings' : 'members');
  const [members, setMembers] = useState<MemberInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [invites, setInvites] = useState<Awaited<ReturnType<typeof api.invites>>>([]);
  const [orgGrants, setOrgGrants] = useState<GrantInfo[]>([]);
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [report, setReport] = useState<{ member: MemberInfo; data: OffboardingReport } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const org = state.org;
  const isOwner = org.role === 'owner';
  const canAdd = can(org, 'members.add');
  const canAssign = can(org, 'members.assign');
  const canRemove = can(org, 'members.remove');
  const canRoles = can(org, 'roles.manage');
  const canOrgGrants = canRoles || can(org, 'access.manage');

  async function reload() {
    const [m, r, i, g] = await Promise.all([
      api.members(session.token, org.id),
      api.roles(session.token, org.id),
      canAdd ? api.invites(session.token, org.id) : Promise.resolve([]),
      canOrgGrants ? api.grants(session.token, org.id, 'org', org.id) : Promise.resolve([]),
    ]);
    setMembers(m);
    setLoaded(true);
    setRoles(r);
    setInvites(i);
    setOrgGrants(g);
    setRoleId((cur) => (cur && r.some((x) => x.id === cur) ? cur : (r.find((x) => x.preset === 'member') ?? r[0])?.id ?? ''));
  }

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [org.id, version]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const add = (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!value || !roleId) return;
    return run(async () => {
      const result = await addMemberByEmail(session, state, value, roleId);
      setEmail('');
      await runKeyTasks(session, state);
      await reload();
      onChanged();
      onFlash(t(result === 'added' ? 'team.added' : 'team.invited', { email: value }));
    });
  };

  const changeRole = (m: MemberInfo, value: string) =>
    run(async () => {
      if (value === 'owner') await api.setMemberRole(session.token, org.id, m.userId, { owner: true });
      else if (m.role === 'owner') await api.setMemberRole(session.token, org.id, m.userId, { owner: false, roleId: value });
      else await api.setMemberRole(session.token, org.id, m.userId, { roleId: value });
      await runKeyTasks(session, state);
      await reload();
      onChanged();
    });

  const remove = (m: MemberInfo) =>
    run(async () => {
      const ok = await confirmAction(t('team.removeText', { email: m.email }), { title: t('team.removeTitle') });
      if (!ok) return;
      const data = await api.removeMember(session.token, org.id, m.userId);
      await reload();
      onChanged();
      setReport({ member: m, data });
    });

  const showReport = (m: MemberInfo) => run(async () => setReport({ member: m, data: await api.offboarding(session.token, org.id, m.userId) }));

  const removable = (m: MemberInfo) => canRemove && m.userId !== session.userId && (isOwner || m.role !== 'owner');
  const assignable = (m: MemberInfo) => canAssign && m.userId !== session.userId && (isOwner || m.role !== 'owner');
  const active = members.filter((m) => m.status === 'active');
  const pending = members.filter((m) => m.status === 'pending');
  const removed = members.filter((m) => m.status === 'removed');

  return (
    <div className="page team-page">
      <header className="page-head">
        <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
          <Icon name="back" />
        </button>
        <div>
          <h1>{t('ws.team')}</h1>
          <p className="note">{tab === 'settings' ? tp('team.membersCount', active.length) : org.name}</p>
        </div>
      </header>

      <div className="tabs team-tabs" role="tablist">
        {canSettings && (
          <button role="tab" aria-selected={tab === 'settings'} className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
            <Icon name="settings" size={16} />
            {t('team.tabSettings')}
          </button>
        )}
        <button role="tab" aria-selected={tab === 'members'} className={tab === 'members' ? 'active' : ''} onClick={() => setTab('members')}>
          <Icon name="users" size={16} />
          {t('team.tabMembers')} <span className="tab-count">{active.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'roles'} className={tab === 'roles' ? 'active' : ''} onClick={() => setTab('roles')}>
          <Icon name="shield" size={16} />
          {t('team.tabRoles')} <span className="tab-count">{roles.length + 1}</span>
        </button>
        {isOwner && (
          <button role="tab" aria-selected={tab === 'plan'} className={tab === 'plan' ? 'active' : ''} onClick={() => setTab('plan')}>
            <Icon name="card" size={16} />
            {t('team.tabPlan')}
          </button>
        )}
      </div>

      {error && <p className="banner">{error}</p>}

      {!loaded && !error && <SkeletonRows count={5} card />}

      {loaded && tab === 'settings' && canSettings && (
        <div className="gh-content team-settings">
          <TeamSection session={session} state={state} onOrgChanged={onOrgChanged} heading={false} />
        </div>
      )}

      {tab === 'members' && (
        <>
          {canAdd && (
            <section className="card section">
              <h3>{t('team.addTitle')}</h3>
              <p className="note small">{t('team.addHint')}</p>
              <form className="add-member" onSubmit={add}>
                <input type="email" required placeholder={t('team.emailPh')} value={email} onChange={(e) => setEmail(e.target.value)} />
                <Select value={roleId} onChange={setRoleId} options={roles.map((r) => ({ value: r.id, label: roleName(r) }))} />
                <button className="primary pill" disabled={busy || !email.trim() || !roleId}>
                  <Icon name="plus" size={16} /> {t('team.add')}
                </button>
              </form>
            </section>
          )}

          <section className="card section">
            <h3>
              {t('team.members')} · {active.length}
            </h3>
            {org.plan && org.plan.limits.members > 0 && (
              <p className={`note small plan-usage${org.plan.usage.members >= org.plan.limits.members ? ' full' : ''}`}>
                {t('plan.membersLimit', { count: org.plan.usage.members, limit: org.plan.limits.members })}
              </p>
            )}
            {org.plan && org.plan.limits.totpItems > 0 && (
              <p className={`note small plan-usage${org.plan.usage.totpItems >= org.plan.limits.totpItems ? ' full' : ''}`}>
                {t('plan.totpLimit', { count: org.plan.usage.totpItems ?? 0, limit: org.plan.limits.totpItems })}
              </p>
            )}
            {isOwner && (
              <div>
                <button type="button" className="pill" onClick={() => setTab('plan')}>
                  <Icon name="card" size={16} /> {t('bill.title')}
                </button>
              </div>
            )}
            <div className="table">
              {active.map((m) => (
                <div className="table-row" key={m.userId}>
                  <UserAvatar userId={m.userId} email={m.email} version={m.avatarVersion} size={32} />
                  <div className="table-main">
                    <span className="table-email" title={m.email}>
                      {m.email}
                      {m.userId === session.userId && <span className="note small"> ({t('team.you')})</span>}
                    </span>
                    <span className="note small">
                      {m.twoFactorEnabled ? t('team.tfaOn') : t('team.tfaOff')} · {t('team.since', { date: fmtDate(m.joinedAt) })}
                    </span>
                  </div>
                  {assignable(m) ? (
                    <Select
                      value={m.role === 'owner' ? 'owner' : (m.roleId ?? '')}
                      disabled={busy}
                      onChange={(v) => changeRole(m, v)}
                      options={[...(isOwner ? [{ value: 'owner', label: t('role.owner') }] : []), ...roles.map((r) => ({ value: r.id, label: roleName(r) }))]}
                    />
                  ) : (
                    <span className="badge">{memberRoleName(m, roles)}</span>
                  )}
                  {removable(m) && (
                    <button className="icon-btn danger" disabled={busy} title={t('team.removeTitle')} onClick={() => remove(m)}>
                      <Icon name="logout" />
                    </button>
                  )}
                </div>
              ))}
              {pending.map((m) => (
                <div className="table-row muted" key={m.userId}>
                  <UserAvatar userId={m.userId} email={m.email} version={m.avatarVersion} size={32} />
                  <div className="table-main">
                    <span>{m.email}</span>
                    <span className="note small">{t('team.activating')}</span>
                  </div>
                  <span className="badge">{memberRoleName(m, roles)}</span>
                  {removable(m) && (
                    <button className="icon-btn danger" disabled={busy} title={t('team.removeTitle')} onClick={() => remove(m)}>
                      <Icon name="logout" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {invites.length > 0 && (
            <section className="card section">
              <h3>{t('team.awaiting')}</h3>
              <div className="table">
                {invites.map((i) => (
                  <div className="table-row" key={i.id}>
                    <span className="account-avatar">
                      <Icon name="clock" size={14} />
                    </span>
                    <div className="table-main">
                      <span>{i.email}</span>
                      <span className="note small">{roleName(roles.find((r) => r.id === i.roleId))}</span>
                    </div>
                    <button
                      className="pill"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api.revokeInvite(session.token, i.id);
                          await reload();
                        })
                      }
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {removed.length > 0 && canRemove && (
            <section className="card section">
              <h3>{t('team.former')}</h3>
              <div className="table">
                {removed.map((m) => (
                  <div className="table-row" key={m.userId}>
                    <div className="table-main">
                      <span>{m.email}</span>
                      <span className="note small">{m.removedAt && t('team.removedAt', { date: fmtDate(m.removedAt) })}</span>
                    </div>
                    <button className="pill" disabled={busy} onClick={() => showReport(m)}>
                      {t('team.report')}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'plan' && isOwner && (
        <BillingView session={session} orgs={[org]} currentOrgId={org.id} embedded onBack={onBack} onFlash={onFlash} onChanged={onOrgChanged} />
      )}

      {tab === 'roles' && (
        <RolesTab
          session={session}
          state={state}
          roles={roles}
          orgGrants={orgGrants}
          editable={canRoles}
          canOrgGrants={canOrgGrants}
          busy={busy}
          run={run}
          onError={(e) => setError(errorMessage(e))}
          reload={async () => {
            await reload();
            await runKeyTasks(session, state);
            onChanged();
          }}
        />
      )}

      {report && (
        <OffboardingDialog
          session={session}
          state={state}
          member={report.member}
          report={report.data}
          onChanged={async () => setReport({ member: report.member, data: await api.offboarding(session.token, org.id, report.member.userId) })}
          onClose={() => setReport(null)}
        />
      )}
    </div>
  );
}

function RolesTab({
  session,
  state,
  roles,
  orgGrants,
  editable,
  canOrgGrants,
  busy,
  run,
  onError,
  reload,
}: {
  session: Session;
  state: OrgState;
  roles: RoleInfo[];
  orgGrants: GrantInfo[];
  editable: boolean;
  canOrgGrants: boolean;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  onError: (e: unknown) => void;
  reload: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [teamDraft, setTeamDraft] = useState<Record<string, TeamPerm[]>>({});
  const [folderDraft, setFolderDraft] = useState<Record<string, ResPerm[]>>({});
  const org = state.org;
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const serverFolders = (roleId: string) => orgGrants.find((g) => g.subjectKind === 'role' && g.subjectId === roleId)?.perms ?? [];

  useEffect(() => {
    setTeamDraft((d) => {
      const next = { ...d };
      for (const r of roles) if (next[r.id] && same(next[r.id]!, r.perms)) delete next[r.id];
      return next;
    });
    setFolderDraft((d) => {
      const next = { ...d };
      for (const id of Object.keys(next)) if (same(next[id]!, serverFolders(id))) delete next[id];
      return next;
    });
  }, [roles, orgGrants]);

  const teamPerms = (r: RoleInfo) => teamDraft[r.id] ?? r.perms;
  const folderPerms = (r: RoleInfo) => folderDraft[r.id] ?? serverFolders(r.id);

  async function persist(fn: () => Promise<unknown>, undo: () => void) {
    try {
      await fn();
      await reload();
    } catch (e) {
      undo();
      onError(e);
    }
  }

  const create = (e: FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return;
    return run(async () => {
      await api.createRole(session.token, org.id, { name: value, perms: [] });
      setName('');
      await reload();
    });
  };

  const togglePerm = (r: RoleInfo, perm: TeamPerm) => {
    const cur = teamPerms(r);
    const perms = cur.includes(perm) ? cur.filter((p) => p !== perm) : [...cur, perm];
    setTeamDraft((d) => ({ ...d, [r.id]: perms }));
    persist(
      () => api.updateRole(session.token, org.id, r.id, { perms }),
      () =>
        setTeamDraft((d) => {
          const next = { ...d };
          delete next[r.id];
          return next;
        }),
    );
  };

  const rename = (r: RoleInfo, value: string) => {
    const v = value.trim();
    if (!v || v === roleName(r)) return;
    return run(async () => {
      await api.updateRole(session.token, org.id, r.id, { name: v });
      await reload();
    });
  };

  const del = (r: RoleInfo) =>
    run(async () => {
      const ok = await confirmAction(t('roles.deleteText', { name: roleName(r) }), {
        title: t('roles.delete'),
        confirmLabel: t('common.delete'),
        danger: true,
      });
      if (!ok) return;
      await api.deleteRole(session.token, org.id, r.id);
      await reload();
    });

  const setAllFolders = (r: RoleInfo, perms: ResPerm[]) => {
    const team = teamPerms(r);
    const wasFull = team.includes('access.manage');
    const nextTeam = team.filter((p) => p !== 'access.manage');
    setFolderDraft((d) => ({ ...d, [r.id]: perms }));
    if (wasFull) setTeamDraft((d) => ({ ...d, [r.id]: nextTeam }));
    persist(
      async () => {
        await api.setGrant(session.token, org.id, { targetKind: 'org', targetId: org.id, subjectKind: 'role', subjectId: r.id, perms });
        if (wasFull) await api.updateRole(session.token, org.id, r.id, { perms: nextTeam });
      },
      () => {
        const drop = <T,>(d: Record<string, T>) => {
          const next = { ...d };
          delete next[r.id];
          return next;
        };
        setFolderDraft(drop);
        setTeamDraft(drop);
      },
    );
  };

  return (
    <>
      {!editable && <p className="note">{t('roles.readonly')}</p>}

      <section className="card section role-card">
        <div className="role-head">
          <span className="role-dot owner">
            <Icon name="shield" size={15} />
          </span>
          <div className="table-main">
            <strong>{t('role.owner')}</strong>
            <span className="note small">{t('roles.ownerHint')}</span>
          </div>
        </div>
      </section>

      {roles.map((r) => {
        const team = teamPerms(r);
        const full = team.includes('access.manage');
        return (
          <section className="card section role-card" key={r.id}>
            <div className="role-head">
              <span className="role-dot">
                <Icon name="users" size={15} />
              </span>
              <div className="table-main">
                {editable ? (
                  <input
                    className="role-name"
                    defaultValue={roleName(r)}
                    key={roleName(r)}
                    maxLength={60}
                    onBlur={(e) => rename(r, e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                ) : (
                  <strong>{roleName(r)}</strong>
                )}
                <span className="note small">{t('roles.count', { count: r.memberCount })}</span>
              </div>
              {editable && (
                <button className="icon-btn danger" disabled={busy} title={t('roles.delete')} onClick={() => del(r)}>
                  <Icon name="trash" size={16} />
                </button>
              )}
            </div>

            <h4 className="role-sub">{t('roles.teamPerms')}</h4>
            <div className="perm-groups">
              {PERM_GROUPS.map((g) => (
                <div className="perm-group" key={g.label}>
                  <span className="perm-group-label">{t(g.label)}</span>
                  {g.perms.map((p) => (
                    <label className="check" key={p}>
                      <input type="checkbox" checked={team.includes(p)} disabled={!editable} onChange={() => togglePerm(r, p)} />
                      <span>{t(`perm.${p}` as Key)}</span>
                    </label>
                  ))}
                  {g.label === 'roles.groupFolders' && canOrgGrants && (
                    <>
                      <span className="perm-sub-label" title={t('roles.allFoldersHint')}>
                        {t('roles.allFolders')}
                      </span>
                      <PermChecks
                        vertical
                        perms={full ? [...RES_PERMS] : folderPerms(r)}
                        onChange={(actions) => setAllFolders(r, actions.length ? ['view', ...actions] : [])}
                      />
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {editable && (
        <form className="card section add-role" onSubmit={create}>
          <input placeholder={t('roles.namePh')} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <button className="primary pill" disabled={busy || !name.trim()}>
            <Icon name="plus" size={16} /> {t('roles.create')}
          </button>
        </form>
      )}
    </>
  );
}

export const actionsOf = (perms: readonly string[]) => ACTION_PERMS.filter((p) => perms.includes(p));

export function PermChecks({
  perms,
  disabled,
  onChange,
  compact,
  vertical,
}: {
  perms: readonly string[];
  disabled?: boolean;
  onChange: (actions: ActionPerm[]) => void;
  compact?: boolean;
  vertical?: boolean;
}) {
  const toggle = (p: ActionPerm) => {
    const next = new Set<ActionPerm>(actionsOf(perms));
    if (next.has(p)) next.delete(p);
    else next.add(p);
    onChange(ACTION_PERMS.filter((x) => next.has(x)));
  };
  return (
    <div className={`perm-checks${compact ? ' compact' : ''}${vertical ? ' vertical' : ''}`}>
      {ACTION_PERMS.map((p) => (
        <label className="check" key={p} title={t(`resHint.${p}` as Key)}>
          <input type="checkbox" checked={perms.includes(p)} disabled={disabled} onChange={() => toggle(p)} />
          <span>{t(`res.${p}` as Key)}</span>
        </label>
      ))}
    </div>
  );
}

function OffboardingDialog({
  session,
  state,
  member,
  report,
  onChanged,
  onClose,
}: {
  session: Session;
  state: OrgState;
  member: MemberInfo;
  report: OffboardingReport;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editable = (i: OffboardingReport['items'][number]) => canIn(state.projects.find((p) => p.id === i.projectId), 'edit');

  async function markOk(ids: string[]) {
    setBusy(true);
    setError(null);
    try {
      for (const id of ids) await api.rotationOk(session.token, id);
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    (async () => {
      const out: Record<string, string> = {};
      for (const it of report.items) {
        const key = state.projects.find((p) => p.id === it.projectId)?.key;
        if (!key) continue;
        try {
          out[it.id] = (await decryptJSON<ItemMeta>(key.key, it.meta, aad.itemMeta(it.id))).name;
        } catch {
          out[it.id] = '—';
        }
      }
      setNames(out);
    })();
  }, [report]);

  const pending = report.items.filter((i) => !i.rotated && !i.checked);
  const todo = pending.length;
  const markable = pending.filter(editable).map((i) => i.id);

  return (
    <Dialog title={t('off.title', { email: member.email })} onClose={onClose} wide>
      <p className="note">{t('off.intro')}</p>
      <div className={`callout${todo ? ' warn' : ' ok'}`}>
        <Icon name={todo ? 'alert' : 'check'} />
        <span>{todo ? t('off.left', { todo, total: report.items.length }) : t('off.allDone')}</span>
        {markable.length > 1 && (
          <button type="button" className="pill small" disabled={busy} onClick={() => markOk(markable)}>
            <Icon name="check" size={14} /> {t('off.markAll')}
          </button>
        )}
      </div>
      <p className="note small">{t('off.markHint')}</p>
      {error && <p className="error">{error}</p>}
      <div className="table">
        {report.items.map((i) => (
          <div className="table-row" key={i.id}>
            <Icon name={i.rotated || i.checked ? 'check' : 'alert'} />
            <div className="table-main">
              <span>{names[i.id] ?? '…'}</span>
              <span className="note small">
                {state.projects.find((p) => p.id === i.projectId)?.name}
                {i.lastViewedAt ? ` · ${t('off.viewed', { date: fmtDateTime(i.lastViewedAt) })}` : ` · ${t('off.hadAccess')}`}
              </span>
            </div>
            {i.rotated || i.checked ? (
              <span className="badge ok">{i.rotated ? t('off.rotated') : t('off.checked')}</span>
            ) : (
              <>
                <span className="badge warn">{t('off.rotate')}</span>
                {editable(i) && (
                  <button type="button" className="pill small" disabled={busy} onClick={() => markOk([i.id])}>
                    {t('off.markOk')}
                  </button>
                )}
              </>
            )}
          </div>
        ))}
        {report.items.length === 0 && <p className="note">{t('off.none')}</p>}
      </div>
    </Dialog>
  );
}
