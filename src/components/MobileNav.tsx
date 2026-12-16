import { Fragment, useState, type CSSProperties } from 'react';
import type { OrgInfo } from '../api';
import { t } from '../i18n';
import type { Session } from '../session';
import { startTour } from '../tour';
import type { AuthIntent } from './AuthView';
import { Icon, type IconName } from './Icon';
import { OrgAvatar } from './OrgAvatar';
import { PlanRow } from './PlanBadge';
import { PromoBadge } from './PromoDialog';
import { Sheet, SheetActions } from './Sheet';
import { UserAvatar } from './UserAvatar';

export type TabPlace = 'home' | 'favorites' | 'report' | 'team' | 'approvals' | 'trash' | 'log' | 'settings' | 'billing';

const VAULT_KINDS = new Set(['home', 'project', 'group', 'search']);
const MORE_KINDS = new Set(['team', 'approvals', 'trash', 'log', 'settings', 'billing']);

interface Props {
  viewKind: string;
  session: Session;
  avatarVersion: number | null;
  orgs: OrgInfo[] | null;
  org: OrgInfo | null;
  ready: boolean;
  showTeam: boolean;
  showLog: boolean;
  showApprovals: boolean;
  onGo: (place: TabPlace) => void;
  onSelectOrg: (id: string) => void;
  onCreateOrg: () => void;
  onLock: () => void;
  onSwitchAccount: (intent: AuthIntent) => void;
}

export function MobileNav(p: Props) {
  const [more, setMore] = useState(false);
  const pending = p.org?.pendingApprovals ?? 0;
  const tabs: [string, IconName, string, boolean, () => void, number][] = [
    ['vault', 'folder', t('m.vault'), VAULT_KINDS.has(p.viewKind), () => p.onGo('home'), 0],
    ...(p.ready
      ? ([
          ['fav', 'star', t('fav.title'), p.viewKind === 'favorites', () => p.onGo('favorites'), 0],
          ['report', 'shield', t('m.check'), p.viewKind === 'report', () => p.onGo('report'), 0],
        ] as [string, IconName, string, boolean, () => void, number][])
      : []),
    ['more', 'menu', t('m.more'), more || MORE_KINDS.has(p.viewKind), () => setMore(true), pending],
  ];
  const activeAt = more ? tabs.length - 1 : tabs.findIndex((x) => x[3]);
  const tab = (id: string, icon: IconName, label: string, active: boolean, onClick: () => void, badge = 0) => (
    <button className={`m-tab${active ? ' active' : ''}`} data-tour={`m-${id}`} onClick={onClick} aria-current={active ? 'page' : undefined}>
      <span className="m-tab-icon">
        <Icon name={icon} size={20} />
        {badge > 0 && <span className="m-tab-badge">{badge}</span>}
      </span>
      <span className="m-tab-label">{label}</span>
    </button>
  );

  return (
    <>
      <nav className="m-tabs" aria-label={t('common.menu')} style={{ ['--n' as string]: tabs.length, ['--i' as string]: Math.max(activeAt, 0) } as CSSProperties}>
        {activeAt >= 0 && <i className="m-tab-ind" aria-hidden="true" />}
        {tabs.map(([id, icon, label, active, onClick, badge]) => (
          <Fragment key={id}>{tab(id, icon, label, active && (!more || id === 'more'), onClick, badge)}</Fragment>
        ))}
      </nav>
      {more && (
        <Sheet onClose={() => setMore(false)}>
          <button
            className="m-account"
            onClick={() => {
              setMore(false);
              p.onGo('settings');
            }}
          >
            <UserAvatar userId={p.session.userId} email={p.session.email} version={p.avatarVersion} size={40} />
            <span className="m-account-text">
              <b>{p.session.email}</b>
              <span>{t('ws.settings')}</span>
            </span>
            <Icon name="chevron" size={16} />
          </button>
          {p.org?.plan && (
            <div className="m-plan">
              <PlanRow plan={p.org.plan} />
              <PromoBadge session={p.session} />
            </div>
          )}
          <SheetActions
            onClose={() => setMore(false)}
            actions={[
              p.ready && p.showTeam && { icon: 'users', label: t('ws.team'), active: p.viewKind === 'team', onClick: () => p.onGo('team') },
              p.ready && p.showApprovals && { icon: 'check', label: t('chg.nav'), active: p.viewKind === 'approvals', count: pending, onClick: () => p.onGo('approvals') },
              p.ready && { icon: 'trash', label: t('ws.trash'), active: p.viewKind === 'trash', onClick: () => p.onGo('trash') },
              p.ready && p.showLog && { icon: 'list', label: t('ws.log'), active: p.viewKind === 'log', onClick: () => p.onGo('log') },
              { icon: 'card', label: t('bill.title'), active: p.viewKind === 'billing', onClick: () => p.onGo('billing') },
              { icon: 'settings', label: t('ws.settings'), active: p.viewKind === 'settings', onClick: () => p.onGo('settings') },
              p.ready && { icon: 'help', label: t('tour.setStart'), onClick: () => {
                p.onGo('home');
                window.setTimeout(startTour, 50);
              } },
            ]}
          />
          {p.orgs && p.orgs.length > 0 && (
            <>
              <h3 className="sheet-section">{t('m.spaces')}</h3>
              <div className="sheet-list">
                {p.orgs.map((o) => (
                  <button
                    key={o.id}
                    className={`sheet-item${o.id === p.org?.id ? ' active' : ''}`}
                    onClick={() => {
                      setMore(false);
                      p.onSelectOrg(o.id);
                    }}
                  >
                    <OrgAvatar org={o} size="sm" />
                    <span className="sheet-label">
                      {o.name}
                      {o.status === 'pending' && <small>{t('ws.pendingSuffix')}</small>}
                    </span>
                    {o.id === p.org?.id && <Icon name="check" size={17} />}
                  </button>
                ))}
                <button
                  className="sheet-item"
                  onClick={() => {
                    setMore(false);
                    p.onCreateOrg();
                  }}
                >
                  <span className="sheet-icon">
                    <Icon name="plus" size={18} />
                  </span>
                  <span className="sheet-label">{t('ws.newOrg')}</span>
                </button>
              </div>
            </>
          )}
          <SheetActions
            onClose={() => setMore(false)}
            actions={[
              { icon: 'user', label: t('acc.add'), onClick: () => p.onSwitchAccount({ kind: 'add' }) },
              { icon: 'lock', label: t('ws.lock'), danger: true, onClick: p.onLock },
            ]}
          />
        </Sheet>
      )}
    </>
  );
}
