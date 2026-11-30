import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { rememberedAccounts } from '../persist';
import type { PlanInfo } from '../api';
import type { Session } from '../session';
import type { AuthIntent } from './AuthView';
import { Avatar, Icon } from './Icon';
import { PlanRow } from './PlanBadge';
import { UserAvatar } from './UserAvatar';

export function AccountMenu({
  session,
  avatarVersion,
  onSwitch,
  openAccounts,
  plan,
}: {
  session: Session;
  avatarVersion: number | null;
  onSwitch: (intent: AuthIntent) => void;
  openAccounts: string[];
  plan?: PlanInfo;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const others = open ? [...new Set([...openAccounts, ...rememberedAccounts()])].filter((e) => e !== session.email) : [];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const go = (intent: AuthIntent) => {
    setOpen(false);
    onSwitch(intent);
  };

  return (
    <div className={`account-menu${plan ? ' with-plan' : ''}`} ref={box}>
      <button
        className={`account-trigger${open ? ' open' : ''}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('acc.title')}
      >
        <UserAvatar userId={session.userId} email={session.email} version={avatarVersion} size={26} />
        <span className="account-email">{session.email}</span>
      </button>
      {plan && <PlanRow plan={plan} />}
      {open && (
        <div className="org-menu account-pop" role="menu">
          <div className="select-group">{t('acc.title')}</div>
          <button role="menuitemradio" aria-checked className="current" onClick={() => setOpen(false)}>
            <UserAvatar userId={session.userId} email={session.email} version={avatarVersion} size={18} />
            <span className="org-menu-name">{session.email}</span>
            <Icon name="check" size={15} />
          </button>
          {others.map((e) => (
            <button key={e} role="menuitem" onClick={() => go({ kind: 'unlock', email: e })}>
              <Avatar name={e} size="sm" />
              <span className="org-menu-name">{e}</span>
              {openAccounts.includes(e) ? <span className="acc-open" title={t('acc.open')} /> : <Icon name="lock" size={13} />}
            </button>
          ))}
          <div className="org-menu-sep" />
          <button role="menuitem" onClick={() => go({ kind: 'add' })}>
            <span className="org-menu-plus">
              <Icon name="plus" size={14} />
            </span>
            <span className="org-menu-name">{t('acc.add')}</span>
          </button>
          <button role="menuitem" onClick={() => go({ kind: 'create' })}>
            <span className="org-menu-plus">
              <Icon name="user" size={13} />
            </span>
            <span className="org-menu-name">{t('acc.create')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
