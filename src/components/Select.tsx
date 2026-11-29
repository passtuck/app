import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export interface SelectOption<V extends string = string> {
  value: V;
  label: ReactNode;
  text?: string;
  group?: string;
  disabled?: boolean;
}

interface Props<V extends string> {
  value: V;
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  id?: string;
  autoFocus?: boolean;
  title?: string;
  display?: ReactNode;
  popClassName?: string;
  minWidth?: number;
  align?: 'start' | 'end';
}

const textOf = (o: SelectOption) => o.text ?? (typeof o.label === 'string' ? o.label : '');

export function Select<V extends string>({
  value,
  options,
  onChange,
  placeholder,
  disabled,
  className,
  ariaLabel,
  id,
  autoFocus,
  title,
  display,
  popClassName,
  minWidth = 160,
  align = 'start',
}: Props<V>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<CSSProperties>({});
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();
  const current = options.find((o) => o.value === value);
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

  const place = () => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const want = Math.min(options.length * 34 + 40, 300);
    const below = window.innerHeight - r.bottom - 8;
    const up = below < want && r.top > below;
    const width = Math.min(Math.max(r.width, minWidth), window.innerWidth - 16);
    const left = Math.min(r.width < width ? r.right - width : r.left, window.innerWidth - width - 8);
    setPos({
      ...(align === 'end' ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, left) }),
      minWidth: width,
      maxHeight: Math.max(120, Math.min(300, (up ? r.top : below) - 8)),
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
  };

  useLayoutEffect(() => {
    if (open) place();
  }, [open]);

  useLayoutEffect(() => {
    const el = pop.current;
    if (!open || !el) return;
    const b = el.getBoundingClientRect();
    const over = b.right - (window.innerWidth - 8);
    if (over > 0) {
      el.style.left = `${Math.max(8, b.left - over)}px`;
      el.style.right = 'auto';
    }
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!trigger.current?.contains(t) && !pop.current?.contains(t)) setOpen(false);
    };
    const onMove = (e: Event) => {
      if (pop.current?.contains(e.target as Node)) return;
      place();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || active < 0) return;
    pop.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  useEffect(() => {
    if (autoFocus) trigger.current?.focus();
  }, []);

  function show() {
    if (disabled) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function choose(i: number) {
    const o = options[i];
    if (!o || o.disabled) return;
    setOpen(false);
    trigger.current?.focus();
    if (o.value !== value) onChange(o.value);
  }

  function step(dir: 1 | -1) {
    if (!enabled.length) return;
    const pos = enabled.indexOf(active);
    const next = pos < 0 ? enabled[0]! : enabled[Math.min(enabled.length - 1, Math.max(0, pos + dir))]!;
    setActive(next);
  }

  function onKey(e: KeyboardEvent) {
    if (disabled) return;
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show();
      step(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (e.key === 'Home' || e.key === 'End') {
      if (!open) return;
      e.preventDefault();
      setActive(e.key === 'Home' ? enabled[0]! : enabled[enabled.length - 1]!);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) choose(active);
      else show();
      return;
    }
    if (e.key.length === 1 && /\S/.test(e.key)) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = options.findIndex((o) => !o.disabled && textOf(o).toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) {
        if (open) setActive(hit);
        else if (options[hit]!.value !== value) onChange(options[hit]!.value);
      }
    }
  }

  let lastGroup: string | undefined;
  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        className={`select${open ? ' open' : ''}${className ? ` ${className}` : ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        title={title}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
      >
        <span className={`select-value${current ? '' : ' placeholder'}`}>{current ? (display ?? current.label) : placeholder}</span>
        <Icon name="chevron" size={13} />
      </button>
      {open &&
        createPortal(
          <div ref={pop} className={`select-pop${popClassName ? ` ${popClassName}` : ""}`} style={pos} role="listbox" id={listId} aria-label={ariaLabel}>
            {options.map((o, i) => {
              const header = o.group && o.group !== lastGroup ? o.group : null;
              lastGroup = o.group;
              return (
                <div key={`${o.group ?? ''}:${o.value}`}>
                  {header && <div className="select-group">{header}</div>}
                  <div
                    data-i={i}
                    role="option"
                    aria-selected={o.value === value}
                    aria-disabled={o.disabled || undefined}
                    className={`select-option${i === active ? ' active' : ''}${o.value === value ? ' selected' : ''}${o.disabled ? ' disabled' : ''}`}
                    onMouseEnter={() => !o.disabled && setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                  >
                    <span className="select-option-label">{o.label}</span>
                    {o.value === value && <Icon name="check" size={14} />}
                  </div>
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
