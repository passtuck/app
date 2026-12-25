import { itemSubtitle, type ItemMeta } from '../core/index.js';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api';
import { useGradualList } from '../gradual';
import { t, typeLabel, useLocale } from '../i18n';
import type { Session } from '../session';
import { byName, canIn, loadItems, revealSecret, type DecryptedItem, type OrgState, type ProjectNode } from '../workspace';
import { SkeletonRows } from './Skeleton';
import { Icon, type IconName } from './Icon';
import { ItemDetails } from './ItemDetails';
import { ItemRow, type ItemRowActions } from './ItemRow';

export interface Entry {
  item: DecryptedItem;
  project: ProjectNode;
  aside?: ReactNode;
  notice?: ReactNode;
}

export function folderPath(state: OrgState, project: ProjectNode): string {
  const group = state.clients.find((c) => c.id === project.clientId);
  return group ? `${group.name} / ${project.name}` : project.name;
}

export function useAllItems(session: Session, state: OrgState, version: number) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const lists = await Promise.all(
        state.projects
          .filter((p) => p.key)
          .map(async (p) => {
            try {
              return (await loadItems(session, p)).map((item) => ({ item, project: p }));
            } catch {
              return [];
            }
          }),
      );
      if (alive) setEntries(lists.flat().sort((a, b) => byName(a.item, b.item)));
    })();
    return () => {
      alive = false;
    };
  }, [state, version]);
  return entries;
}

function renderFlag(flag: string, meta: ItemMeta) {
  if (flag === 'favorite')
    return (
      <span className="item-fav">
        <Icon name="star" size={14} filled />
      </span>
    );
  return <span className="item-type">{itemSubtitle(meta) || typeLabel(meta.type)}</span>;
}

export function matchEntry(state: OrgState, e: Entry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const tags = (e.item.meta.tags ?? []).map((tag) => tag.toLowerCase());
  if (q.startsWith('#')) {
    const want = q.slice(1);
    return want ? tags.some((tag) => tag.startsWith(want)) : tags.length > 0;
  }
  const hay = [e.item.meta.name, ...Object.values(e.item.meta.fields), ...tags, folderPath(state, e.project), typeLabel(e.item.meta.type)];
  return q.split(/\s+/).every((word) => hay.some((h) => h.toLowerCase().includes(word)));
}

interface Props {
  session: Session;
  state: OrgState;
  title: string;
  subtitle?: string;
  icon: IconName;
  entries: Entry[] | null;
  head?: ReactNode;
  emptyTitle: string;
  emptyText?: string;
  filter?: boolean;
  onBack: () => void;
  onCopy: (text: string, label: string) => void;
  favorites: Set<string>;
  onToggleFavorite: (itemId: string) => void;
  onTag: (tag: string) => void;
  onOpen: (projectId: string, itemId: string, edit: boolean) => void;
  onRotationOk?: (entry: Entry) => void;
}

export function CollectionView({
  session,
  state,
  title,
  subtitle,
  icon,
  entries,
  head,
  emptyTitle,
  emptyText,
  filter = true,
  onBack,
  onCopy,
  favorites,
  onToggleFavorite,
  onTag,
  onOpen,
  onRotationOk,
}: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const locale = useLocale();
  const visible = useMemo(() => (entries ?? []).filter((e) => !filter || matchEntry(state, e, query)), [entries, filter, state, query, locale]);
  const list = useGradualList(visible.length);
  const rowActions = useMemo<ItemRowActions>(() => ({ click: (_e, id) => setSelectedId(id) }), []);
  const selected = entries?.find((e) => e.item.id === selectedId) ?? null;

  useEffect(() => {
    if (!entries || selected) return;
    if (window.matchMedia('(min-width: 1001px)').matches && visible[0]) setSelectedId(visible[0].item.id);
  }, [entries, selected, visible[0]?.item.id]);

  return (
    <div className={`project${selected ? ' show-detail' : ''}`}>
      <section className="list-col" aria-label={title}>
        <div className="project-head">
          <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
            <Icon name="back" />
          </button>
          <div className="project-title">
            {subtitle && <span className="note small">{subtitle}</span>}
            <h2>{title}</h2>
          </div>
        </div>
        {head}
        {filter && (
          <div className="search">
            <Icon name="search" />
            <input type="search" placeholder={t('coll.filter')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        )}
        <div className="items" ref={list.box} onScroll={list.onScroll}>
          {entries === null && <SkeletonRows count={4} card />}
          {entries && visible.length === 0 && <div className="empty small">{entries.length ? t('project.nothingFound') : emptyTitle}</div>}
          {visible.slice(0, list.shown).map((e, idx) => (
            <ItemRow
              key={e.item.id}
              id={e.item.id}
              meta={e.item.meta}
              index={idx}
              mark={e.item.id === selectedId ? 'active' : ''}
              sub={folderPath(state, e.project)}
              locale={locale}
              actions={rowActions}
              flag={favorites.has(e.item.id) ? 'favorite' : ''}
              renderFlag={renderFlag}
              aside={e.aside}
            />
          ))}
          {list.spacer > 0 && <div aria-hidden="true" style={{ height: list.spacer }} />}
        </div>
      </section>

      <section className="detail-col">
        {selected ? (
          <ItemDetails
            key={selected.item.id}
            item={selected.item}
            where={folderPath(state, selected.project)}
            notice={selected.notice}
            loadSecret={(purpose) => revealSecret(session, selected.project, selected.item.id, purpose)}
            onEvent={(action, field) => api.itemEvent(session.token, selected.item.id, { action, field }).catch(() => {})}
            onBack={() => setSelectedId(null)}
            onCopy={onCopy}
            onEdit={canIn(selected.project, 'edit') ? () => onOpen(selected.project.id, selected.item.id, true) : undefined}
            onOpenFolder={() => onOpen(selected.project.id, selected.item.id, false)}
            favorite={favorites.has(selected.item.id)}
            onFavorite={() => onToggleFavorite(selected.item.id)}
            onTag={onTag}
            onRotationOk={onRotationOk && selected.item.rotateAfter && canIn(selected.project, 'edit') ? () => onRotationOk(selected) : undefined}
          />
        ) : (
          <div className="empty big">
            <span className="empty-icon">
              <Icon name={icon} size={40} />
            </span>
            <h2>{entries?.length ? t('coll.pick') : emptyTitle}</h2>
            {emptyText && <p>{emptyText}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
