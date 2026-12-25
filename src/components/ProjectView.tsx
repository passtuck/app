import { itemSubtitle, type ItemMeta } from '../core/index.js';
import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { api, errorMessage } from '../api';
import type { Session } from '../session';
import { byName, canIn, sealLabel, loadItems, revealSecret, saveItem, type DecryptedItem, type OrgState, type ProjectNode } from '../workspace';
import { AccessBadges, AccessDialog } from './AccessDialog';
import { confirmAction } from './Confirm';
import { SkeletonRows } from './Skeleton';
import { Icon } from './Icon';
import { Dialog } from './Dialog';
import { ItemDetails } from './ItemDetails';
import { ItemEditor, type EditorValue } from './ItemEditor';
import { RequestsDialog } from './RequestsDialog';
import { EntryIcon } from './CardVisual';
import { ItemRow, type ItemRowActions } from './ItemRow';
import { useGradualList } from '../gradual';
import { fmtDateTime, t, typeLabel, useLocale } from '../i18n';
import { Select } from './Select';
import { Sheet, SheetActions } from './Sheet';
import { EmptyHint } from './EmptyHint';

interface Props {
  session: Session;
  state: OrgState;
  project: ProjectNode;
  onCopy: (text: string, label: string) => void;
  onFlash: (text: string) => void;
  onTreeChanged: () => void;
  onBack: () => void;
  onDelete: () => void;
  onEdit?: () => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onItemsLoaded: (items: DecryptedItem[]) => void;
  reloadToken: number;
  syncToken: number;
  onItemDragStart: (itemIds: string[]) => void;
  onItemDragEnd: () => void;
  onMoveItems: (itemIds: string[], toId: string) => void;
  favorites: Set<string>;
  onToggleFavorite: (itemId: string) => void;
  onTag: (tag: string) => void;
  knownTags: string[];
  editRequest: string | null;
  onEditRequestHandled: () => void;
}

function renderFlag(flag: string, meta: ItemMeta) {
  if (flag === 'pending')
    return (
      <span className="item-flag pending" title={t('chg.pendingShort')}>
        <Icon name="clock" size={15} />
      </span>
    );
  if (flag === 'rotate')
    return (
      <span className="item-flag" title={t('project.needRotate')}>
        <Icon name="alert" size={15} />
      </span>
    );
  if (flag === 'favorite')
    return (
      <span className="item-fav" title={t('fav.title')}>
        <Icon name="star" size={14} filled />
      </span>
    );
  return <span className="item-type">{typeLabel(meta.type)}</span>;
}

type Editing = { value: EditorValue; isNew: boolean } | null;

export function ProjectView({
  session,
  state,
  project,
  onCopy,
  onFlash,
  onTreeChanged,
  onBack,
  onDelete,
  onEdit,
  selectedId,
  onSelect: setSelectedId,
  onItemsLoaded,
  reloadToken,
  syncToken,
  onItemDragStart,
  onItemDragEnd,
  onMoveItems,
  favorites,
  onToggleFavorite,
  onTag,
  knownTags,
  editRequest,
  onEditRequestHandled,
}: Props) {
  const [items, setItems] = useState<DecryptedItem[] | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'access' | 'requests' | 'move' | null>(null);
  const [menu, setMenu] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const canManage = canIn(project, 'manage');
  const canCreate = canIn(project, 'create');
  const canEdit = canIn(project, 'edit');
  const canDelete = canIn(project, 'delete');
  const client = state.clients.find((c) => c.id === project.clientId);

  const reload = async () => {
    if (!project.key) return;
    try {
      setItems(await loadItems(session, project));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  useEffect(() => {
    setItems(null);
    setEditing(null);
    setError(null);
    reload();
  }, [project.id, !!project.key, reloadToken]);

  useEffect(() => {
    if (syncToken) reload();
  }, [syncToken]);

  const locale = useLocale();
  const sorted = useMemo(() => [...(items ?? [])].sort(byName), [items]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((i) => [i.meta.name, ...Object.values(i.meta.fields), ...(i.meta.tags ?? []).map((tag) => `#${tag}`)].some((f) => f.toLowerCase().includes(q)));
  }, [sorted, query]);
  const list = useGradualList(visible.length);

  const selected = items?.find((i) => i.id === selectedId) ?? null;
  const moveTargets = state.projects.filter((p) => p.id !== project.id && p.key && canIn(p, 'create'));
  const pickedList = visible.filter((i) => picked.has(i.id));
  const multi = pickedList.length > 1;

  useEffect(() => {
    if (!items) return;
    setPicked((prev) => {
      const next = new Set([...prev].filter((id) => items.some((i) => i.id === id)));
      return next.size === prev.size ? prev : next;
    });
  }, [items]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (editing || document.querySelector('.overlay')) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a' && visible.length > 0) {
        e.preventDefault();
        setPicked(new Set(visible.map((i) => i.id)));
        anchor.current = visible[0]!.id;
      } else if (e.key === 'Escape' && picked.size > 1) {
        setPicked(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, editing, picked]);

  function clickItem(e: MouseEvent, id: string) {
    if (e.shiftKey && anchor.current) {
      const a = visible.findIndex((i) => i.id === anchor.current);
      const b = visible.findIndex((i) => i.id === id);
      if (a >= 0 && b >= 0) {
        const [from, to] = a < b ? [a, b] : [b, a];
        setPicked(new Set(visible.slice(from, to + 1).map((i) => i.id)));
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(picked.size ? picked : selectedId ? [selectedId] : []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      anchor.current = id;
      setPicked(next);
      return;
    }
    anchor.current = id;
    setPicked(new Set([id]));
    setSelectedId(id);
    setEditing(null);
  }

  function dragItems(e: DragEvent, item: DecryptedItem) {
    const ids = multi && picked.has(item.id) ? pickedList.map((i) => i.id) : [item.id];
    e.dataTransfer.setData('text/plain', ids.length > 1 ? t('sel.count', { count: ids.length }) : item.meta.name);
    e.dataTransfer.effectAllowed = 'move';
    if (ids.length > 1) {
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = t('sel.count', { count: ids.length });
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 18, 18);
      window.setTimeout(() => ghost.remove());
    }
    onItemDragStart(ids);
  }

  const latest = useRef({ clickItem, dragItems, onItemDragEnd, visible });
  latest.current = { clickItem, dragItems, onItemDragEnd, visible };
  const rowActions = useMemo<ItemRowActions>(
    () => ({
      click: (e, id) => latest.current.clickItem(e, id),
      dragStart: (e, id) => {
        const item = latest.current.visible.find((i) => i.id === id);
        if (item) latest.current.dragItems(e, item);
      },
      dragEnd: () => latest.current.onItemDragEnd(),
    }),
    [],
  );

  useEffect(() => {
    if (items) onItemsLoaded(items);
  }, [items]);

  useEffect(() => {
    if (!editRequest || !items) return;
    const target = items.find((i) => i.id === editRequest);
    onEditRequestHandled();
    if (target && canEdit) startEdit(target);
  }, [editRequest, items]);

  useEffect(() => {
    if (selectedId) setEditing(null);
  }, [selectedId]);

  useEffect(() => {
    if (!items || editing || (selectedId && selected)) return;
    if (window.matchMedia('(min-width: 1001px)').matches && visible[0]) setSelectedId(visible[0].id);
  }, [items, visible, selectedId, selected, editing]);

  if (!project.key) {
    return (
      <div className="main-col">
        <div className="empty big">
          <span className="empty-icon">
            <Icon name="lock" size={40} />
          </span>
          <h2>{t('err.no_project_access')}</h2>
          <p>{t('project.noAccessText', { name: project.name })}</p>
        </div>
      </div>
    );
  }

  function startNew() {
    setEditing({
      value: { id: crypto.randomUUID(), meta: { type: 'login', name: '', fields: {} }, secret: { fields: {}, notes: '' } },
      isNew: true,
    });
  }

  async function startEdit(item: DecryptedItem) {
    try {
      const secret = await revealSecret(session, project, item.id, { action: 'edit' });
      setEditing({ value: { id: item.id, meta: item.meta, secret }, isNew: false });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function save(value: EditorValue, rotated: boolean) {
    setSaving(true);
    setError(null);
    try {
      const pending = await saveItem(session, project, value, { isNew: editing!.isNew, rotated });
      const wasNew = editing!.isNew;
      setEditing(null);
      setSelectedId(pending && wasNew ? null : value.id);
      await reload();
      onFlash(pending ? t('chg.sent') : t('set.saved'));
      if (rotated) onTreeChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: DecryptedItem) {
    if (!(await confirmAction(t('project.deleteItemText', { name: item.meta.name }), { title: t('project.deleteItemTitle') }))) return;
    try {
      const r = await api.deleteItem(session.token, item.id, await sealLabel(state, item.meta.name));
      if (!r.pending) setSelectedId(null);
      await reload();
      onFlash(r.pending ? t('chg.sent') : t('project.deleted'));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const showDetail = editing !== null || selected !== null || multi;

  return (
    <div className={`project${showDetail ? ' show-detail' : ''}`}>
      <section className="list-col" aria-label={t('project.items')}>
        <div className="project-head">
          <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
            <Icon name="back" />
          </button>
          <div className="project-title">
            <span className="note small">{client?.name}</span>
            <h2>{project.name}</h2>
          </div>
          {(canManage || canCreate) && (
            <button className="icon-btn m-only badge-host" title={t('common.menu')} aria-label={t('common.menu')} onClick={() => setMenu(true)}>
              <Icon name="more" size={20} />
              {project.submittedRequests > 0 && <span className="dot">{project.submittedRequests}</span>}
            </button>
          )}
          {canManage && (
            <button className="icon-btn d-only" title={t('project.whoSees')} onClick={() => setDialog('access')}>
              <Icon name="users" />
            </button>
          )}
          {canCreate && (
            <button className="icon-btn d-only badge-host" title={t('project.requestByLink')} onClick={() => setDialog('requests')}>
              <Icon name="send" />
              {project.submittedRequests > 0 && <span className="dot">{project.submittedRequests}</span>}
            </button>
          )}
          {canManage && (
            <button className="icon-btn d-only danger" title={t('ws.deleteFolder')} onClick={onDelete}>
              <Icon name="trash" />
            </button>
          )}
        </div>
        {menu && (
          <Sheet title={project.name} onClose={() => setMenu(false)}>
            <SheetActions
              onClose={() => setMenu(false)}
              actions={[
                canManage && { icon: 'users', label: t('project.whoSees'), onClick: () => setDialog('access') },
                canCreate && { icon: 'send', label: t('project.requestByLink'), count: project.submittedRequests, onClick: () => setDialog('requests') },
                onEdit && { icon: 'edit', label: t('ws.editFolder'), onClick: onEdit },
                canManage && { icon: 'trash', label: t('ws.deleteFolder'), danger: true, onClick: onDelete },
              ]}
            />
          </Sheet>
        )}
        <AccessBadges
          session={session}
          state={state}
          target={{ kind: 'project', id: project.id, name: project.name, restricted: project.restricted }}
          version={syncToken + reloadToken}
          onOpen={canManage ? () => setDialog('access') : undefined}
        />
        <div className="search">
          <Icon name="search" />
          <input type="search" placeholder={t('project.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {canCreate && (
          <button className="primary new-item" onClick={startNew}>
            <Icon name="plus" /> {t('project.addItem')}
          </button>
        )}
        <div className="items" ref={list.box} onScroll={list.onScroll}>
          {items === null && !error && <SkeletonRows count={4} card />}
          {items && visible.length === 0 && <div className={query ? 'empty small' : 'empty small d-only'}>{query ? t('project.nothingFound') : t('project.empty')}</div>}
          {items && items.length === 0 && !query && (
            <EmptyHint
              icon="key"
              title={canCreate ? t('m.firstEntryTitle') : t('project.empty')}
              text={t('m.firstEntryText')}
              arrow={canCreate ? 'down' : undefined}
              hint={t('m.tapHere')}
            />
          )}
          {visible.slice(0, list.shown).map((i, idx) => (
            <ItemRow
              key={i.id}
              id={i.id}
              meta={i.meta}
              index={idx}
              mark={multi ? (picked.has(i.id) ? 'picked' : '') : i.id === selectedId && !editing ? 'active' : ''}
              pressed={multi ? picked.has(i.id) : undefined}
              draggable={canDelete}
              sub={itemSubtitle(i.meta) || typeLabel(i.meta.type)}
              locale={locale}
              actions={rowActions}
              flag={i.pending ? 'pending' : i.rotateAfter ? 'rotate' : favorites.has(i.id) ? 'favorite' : ''}
              renderFlag={renderFlag}
            />
          ))}
          {list.spacer > 0 && <div aria-hidden="true" style={{ height: list.spacer }} />}
        </div>
      </section>

      <section className="detail-col">
        {error && (
          <div className="banner" role="alert">
            <span>{error}</span>
            <button className="icon-btn" onClick={() => setError(null)} aria-label={t('common.close')}>
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
        {multi && !editing ? (
          <div className="empty big multi-pick">
            <span className="multi-stack" aria-hidden="true">
              {pickedList.slice(0, 3).map((i) => (
                <EntryIcon key={i.id} meta={i.meta} />
              ))}
            </span>
            <h2>{t('sel.count', { count: pickedList.length })}</h2>
            <p>{canDelete ? t('sel.hint') : t('sel.hintRead')}</p>
            <div className="empty-actions">
              {canDelete && moveTargets.length > 0 && (
                <button className="primary" onClick={() => setDialog('move')}>
                  <Icon name="folder" size={16} /> {t('sel.move')}
                </button>
              )}
              <button className="pill" onClick={() => setPicked(new Set())}>
                {t('sel.clear')}
              </button>
            </div>
            <p className="note small multi-keys">{t('sel.keys')}</p>
          </div>
        ) : editing ? (
          <ItemEditor
            key={editing.value.id}
            initial={editing.value}
            isNew={editing.isNew}
            saving={saving}
            onSave={save}
            onCancel={() => setEditing(null)}
            knownTags={knownTags}
          />
        ) : selected ? (
          <ItemDetails
            key={selected.id}
            item={selected}
            loadSecret={(purpose) => revealSecret(session, project, selected.id, purpose)}
            onEvent={(action, field) => api.itemEvent(session.token, selected.id, { action, field }).catch(() => {})}
            onBack={() => setSelectedId(null)}
            onCopy={onCopy}
            onEdit={canEdit ? () => startEdit(selected) : undefined}
            onDelete={canDelete ? () => remove(selected) : undefined}
            onMove={canDelete && moveTargets.length > 0 ? () => setDialog('move') : undefined}
            onRotationOk={
              canEdit && selected.rotateAfter
                ? async () => {
                    if (!(await confirmAction(t('item.rotateOkText', { name: selected.meta.name }), { title: t('item.rotateOkTitle'), confirmLabel: t('item.rotateOk') }))) return;
                    try {
                      await api.rotationOk(session.token, selected.id);
                      await reload();
                      onTreeChanged();
                      onFlash(t('item.rotateOkDone'));
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                  }
                : undefined
            }
            pending={selected.pending ?? null}
            onCancelPending={
              selected.pending?.mine
                ? async () => {
                    try {
                      await api.cancelChange(session.token, selected.pending!.id);
                      await reload();
                      onFlash(t('chg.cancelled'));
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                  }
                : undefined
            }
            favorite={favorites.has(selected.id)}
            onFavorite={() => onToggleFavorite(selected.id)}
            onTag={onTag}
          />
        ) : (
          <div className="empty big">
            <span className="empty-icon">
              <Icon name="shield" size={40} />
            </span>
            <h2>{items?.length ? t('project.pickItem') : t('project.firstItem')}</h2>
            {canCreate && !items?.length && <p>{t('project.firstItemText')}</p>}
            {canCreate && !items?.length && (
              <button className="primary" onClick={() => setDialog('requests')}>
                <Icon name="send" /> {t('project.requestShort')}
              </button>
            )}
          </div>
        )}
      </section>

      {dialog === 'move' && (multi || selected) && (
        <MoveDialog
          title={multi ? t('sel.moveTitle', { count: pickedList.length }) : t('item.moveTitle', { name: selected!.meta.name })}
          folders={moveTargets}
          onClose={() => setDialog(null)}
          onMove={(toId) => {
            setDialog(null);
            const ids = multi ? pickedList.map((i) => i.id) : [selected!.id];
            setPicked(new Set());
            onMoveItems(ids, toId);
          }}
        />
      )}
      {dialog === 'access' && (
        <AccessDialog
          session={session}
          state={state}
          target={{ kind: 'project', id: project.id, name: project.name, restricted: project.restricted }}
          onChanged={onTreeChanged}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'requests' && (
        <RequestsDialog
          session={session}
          project={project}
          onClose={() => {
            setDialog(null);
            onTreeChanged();
          }}
          onImported={() => {
            reload();
            onFlash(t('project.imported'));
          }}
        />
      )}
    </div>
  );
}

function MoveDialog({
  title,
  folders,
  onClose,
  onMove,
}: {
  title: string;
  folders: ProjectNode[];
  onClose: () => void;
  onMove: (toId: string) => void;
}) {
  const [to, setTo] = useState(folders[0]?.id ?? '');
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (to) onMove(to);
        }}
      >
        <label>
          {t('item.moveTo')}
          <Select autoFocus value={to} onChange={setTo} options={folders.map((f) => ({ value: f.id, label: f.name }))} />
        </label>
        <p className="note">{t('item.moveHint')}</p>
        <div className="actions">
          <button type="button" className="pill" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="pill primary" disabled={!to}>
            {t('item.move')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
