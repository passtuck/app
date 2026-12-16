import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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

type Drag = { y: number; t: number; dy: number; moved: boolean };

export function Sheet({ title, onClose, children }: { title?: ReactNode; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const close = useCallback(() => {
    if (leaving) return;
    setLeaving(true);
    const el = box.current;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
    }
    window.setTimeout(onClose, 230);
  }, [leaving, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, t: performance.now(), dy: 0, moved: false };
    if (box.current) box.current.style.transition = 'none';
  };

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const el = box.current;
    if (!d || !el) return;
    d.dy = e.clientY - d.y;
    if (Math.abs(d.dy) > 4) d.moved = true;
    const shift = d.dy > 0 ? d.dy : expanded ? d.dy * 0.15 : d.dy * 0.4;
    el.style.transform = `translateY(${shift}px)`;
  };

  const up = () => {
    const d = drag.current;
    const el = box.current;
    drag.current = null;
    if (!d || !el) return;
    el.style.transition = '';
    el.style.transform = '';
    const speed = d.dy / Math.max(performance.now() - d.t, 1);
    if (!d.moved) {
      setExpanded((x) => !x);
      return;
    }
    if (d.dy > 0 && (speed > 0.7 || d.dy > (expanded ? 220 : 90))) close();
    else if (d.dy > 60 && expanded) setExpanded(false);
    else if (d.dy < -40) setExpanded(true);
  };

  return createPortal(
    <div className={`sheet-overlay${leaving ? ' leaving' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section
        ref={box}
        className={`sheet${expanded ? ' expanded' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : t('common.menu')}
      >
        <div className="sheet-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <i className="sheet-grab" aria-hidden="true" />
          {title && <header className="sheet-head">{title}</header>}
        </div>
        <div className="sheet-body">{children}</div>
      </section>
    </div>,
    document.body,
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
