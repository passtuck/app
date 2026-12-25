import { memo, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import type { ItemMeta } from '../core/index.js';
import type { Locale } from '../i18n';
import { EntryIcon } from './CardVisual';

const ANIMATED_ROWS = 40;

export interface ItemRowActions {
  click(e: MouseEvent, id: string): void;
  dragStart?(e: DragEvent, id: string): void;
  dragEnd?(): void;
}

interface Props {
  id: string;
  meta: ItemMeta;
  index: number;
  mark: '' | 'active' | 'picked';
  pressed?: boolean;
  draggable?: boolean;
  sub: string;
  locale: Locale;
  actions: ItemRowActions;
  flag: string;
  renderFlag: (flag: string, meta: ItemMeta) => ReactNode;
  aside?: ReactNode;
}

export const ItemRow = memo(function ItemRow({ id, meta, index, mark, pressed, draggable, sub, actions, flag, renderFlag, aside }: Props) {
  return (
    <button
      style={{ ['--i' as string]: Math.min(index, 14) }}
      className={`item${mark ? ` ${mark}` : ''}${index >= ANIMATED_ROWS ? ' still' : ''}`}
      aria-pressed={pressed}
      onMouseDown={actions.dragStart ? (e) => e.shiftKey && e.preventDefault() : undefined}
      onClick={(e) => actions.click(e, id)}
      draggable={draggable}
      onDragStart={actions.dragStart ? (e) => actions.dragStart!(e, id) : undefined}
      onDragEnd={actions.dragEnd}
    >
      <EntryIcon meta={meta} />
      <span className="item-text">
        <span className="item-name">{meta.name}</span>
        <span className="item-sub">{sub}</span>
      </span>
      {aside ?? renderFlag(flag, meta)}
    </button>
  );
});
