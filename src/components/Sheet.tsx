import { useEffect, type ReactNode } from 'react';
import { t } from '../i18n';
import { Icon, type IconName } from './Icon';

export interface SheetAction {
  icon: IconName;
  label: string;
  onClick: () => void;
  danger?: boolean;
  active?: boolean;
  count?: number;
  hint?: string;
}

export function Sheet({ title, onClose, children }: { title?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="sheet-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : t('common.menu')}>
        <i className="sheet-grab" aria-hidden="true" />
        {title && <header className="sheet-head">{title}</header>}
        {children}
      </section>
    </div>
  );
}

export function SheetActions({ actions, onClose }: { actions: (SheetAction | false | null | undefined)[]; onClose: () => void }) {
  return (
    <div className="sheet-list">
      {actions.filter((a): a is SheetAction => !!a).map((a) => (
        <button
          key={a.label}
          className={`sheet-item${a.danger ? ' danger' : ''}${a.active ? ' active' : ''}`}
          onClick={() => {
            onClose();
            a.onClick();
          }}
        >
          <span className="sheet-icon">
            <Icon name={a.icon} size={19} />
          </span>
          <span className="sheet-label">
            {a.label}
            {a.hint && <small>{a.hint}</small>}
          </span>
          {!!a.count && <span className="nav-count">{a.count}</span>}
        </button>
      ))}
    </div>
  );
}
