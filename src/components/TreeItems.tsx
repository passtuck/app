import { memo, useMemo, useRef, type DragEvent } from 'react';
import { t, type Locale } from '../i18n';
import { byName, type DecryptedItem } from '../workspace';
import { EntryIcon } from './CardVisual';
import { Icon } from './Icon';

interface RowProps {
  item: DecryptedItem;
  active: boolean;
  dragging: boolean;
  draggable: boolean;
  locale: Locale;
  onOpen: (id: string) => void;
  onDrag: (id: string) => void;
  onDragEnd: () => void;
}

const TreeItem = memo(function TreeItem({ item, active, dragging, draggable, onOpen, onDrag, onDragEnd }: RowProps) {
  return (
    <button
      className={`tree-item${active ? ' active' : ''}${dragging ? ' dragging' : ''}`}
      onClick={() => onOpen(item.id)}
      draggable={draggable}
      onDragStart={(e: DragEvent) => {
        e.dataTransfer.setData('text/plain', item.meta.name);
        e.dataTransfer.effectAllowed = 'move';
        onDrag(item.id);
      }}
      onDragEnd={onDragEnd}
      title={item.meta.name}
    >
      <EntryIcon meta={item.meta} size="sm" />
      <span className="tree-label">{item.meta.name}</span>
      {item.pending ? (
        <span className="tree-pending" title={t('chg.pendingShort')}>
          <Icon name="clock" size={13} />
        </span>
      ) : (
        item.rotateAfter && <Icon name="alert" size={13} />
      )}
    </button>
  );
});

interface Props {
  items: DecryptedItem[];
  activeId: string | null | undefined;
  dragged: string[] | null;
  draggable: boolean;
  locale: Locale;
  onOpen: (id: string) => void;
  onDrag: (id: string) => void;
  onDragEnd: () => void;
}

export function TreeItems({ items, activeId, dragged, draggable, locale, onOpen, onDrag, onDragEnd }: Props) {
  const sorted = useMemo(() => [...items].sort(byName), [items]);
  const latest = useRef({ onOpen, onDrag, onDragEnd });
  latest.current = { onOpen, onDrag, onDragEnd };
  const actions = useMemo(
    () => ({
      open: (id: string) => latest.current.onOpen(id),
      drag: (id: string) => latest.current.onDrag(id),
      end: () => latest.current.onDragEnd(),
    }),
    [],
  );
  return sorted.map((it) => (
    <TreeItem
      key={it.id}
      item={it}
      active={activeId === it.id}
      dragging={!!dragged?.includes(it.id)}
      draggable={draggable}
      locale={locale}
      onOpen={actions.open}
      onDrag={actions.drag}
      onDragEnd={actions.end}
    />
  ));
}
