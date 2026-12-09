import { useEffect, useRef, useState } from 'react';
import type { OrgInfo } from '../api';
import { t } from '../i18n';
import { Icon } from './Icon';
import { OrgAvatar } from './OrgAvatar';
import { orgRoleName } from '../workspace';

export function OrgSwitcher({
  orgs,
  current,
  onSelect,
  onCreate,
}: {
  orgs: OrgInfo[];
  current: OrgInfo | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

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

  if (!current) return null;

  return (
    <div className="org-switcher" data-tour="org" ref={box}>
      <button
        className={`nav-item org-current${open ? ' open' : ''}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={orgRoleName(current)}
      >
        <OrgAvatar org={current} size="sm" />
        <span className="nav-label org-name">{current.name}</span>
        <Icon name="chevron" size={14} />
      </button>
      {open && (
        <div className="org-menu" role="menu">
          {orgs.map((o) => (
            <button
              key={o.id}
              role="menuitemradio"
              aria-checked={o.id === current.id}
              className={o.id === current.id ? 'current' : ''}
              onClick={() => {
                setOpen(false);
                onSelect(o.id);
              }}
            >
              <OrgAvatar org={o} size="sm" />
              <span className="org-menu-name">
                {o.name}
                {o.status === 'pending' && <span className="note small"> · {t('ws.pendingSuffix')}</span>}
              </span>
              {o.id === current.id && <Icon name="check" size={15} />}
            </button>
          ))}
          <div className="org-menu-sep" />
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onCreate();
            }}
          >
            <span className="org-menu-plus">
              <Icon name="plus" size={14} />
            </span>
            <span className="org-menu-name">{t('ws.newOrg')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
