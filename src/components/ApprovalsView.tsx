import { aad, decryptJSON, TEMPLATES, type FieldDef, type ItemMeta, type ItemSecret } from '../core/index.js';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, errorMessage, type ChangeKind, type ChangeRow } from '../api';
import { fieldLabel, fmtDateTime, t, tp, typeLabel, type Key } from '../i18n';
import type { Session } from '../session';
import { revealSecret, type OrgState } from '../workspace';
import { folderPath } from './CollectionView';
import { confirmAction } from './Confirm';
import { SkeletonRows } from './Skeleton';
import { passkeyLabel } from './ItemDetails';
import { Icon, type IconName } from './Icon';
import { Row } from './ItemDetails';
import { EntryIcon } from './CardVisual';

const KIND_ICON: Record<ChangeKind, IconName> = {
  'item.create': 'plus',
  'item.import': 'upload',
  'item.update': 'edit',
  'item.move': 'folderMove',
  'item.delete': 'trash',
  'project.delete': 'trash',
};

interface Entry {
  c: ChangeRow;
  name: string;
  before: ItemMeta | null;
  after: ItemMeta | null;
  afterSecret: ItemSecret | null;
  folder: string;
  toFolder: string | null;
  importNames: string[];
}

export function ApprovalsView({
  session,
  state,
  version,
  onChanged,
  onFlash,
  onBack,
  onOpen,
}: {
  session: Session;
  state: OrgState;
  version: number;
  onChanged: () => void;
  onFlash: (text: string) => void;
  onBack: () => void;
  onOpen: (projectId: string, itemId: string) => void;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [canApprove, setCanApprove] = useState(false);
  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const project = (id: string | null | undefined) => state.projects.find((p) => p.id === id) ?? null;

  async function reload() {
    const data = await api.changes(session.token, state.org.id);
    setCanApprove(data.canApprove);
    const out: Entry[] = [];
    for (const c of data.changes) {
      const src = project(c.projectId);
      const dst = c.payload.toProjectId ? project(c.payload.toProjectId) : null;
      const cur = project(c.currentProjectId ?? c.projectId);
      const open = async <T,>(key: typeof src, data: string | null | undefined, ad: string): Promise<T | null> => {
        if (!key?.key || !data) return null;
        try {
          return await decryptJSON<T>(key.key.key, data, ad);
        } catch {
          return null;
        }
      };
      const target = c.kind === 'item.move' ? dst : src;
      const before = c.itemId ? await open<ItemMeta>(cur, c.currentMeta, aad.itemMeta(c.itemId)) : null;
      const after = c.itemId ? await open<ItemMeta>(target, c.payload.meta, aad.itemMeta(c.itemId)) : null;
      const afterSecret = c.itemId && c.kind !== 'item.move' ? await open<ItemSecret>(target, c.payload.secret, aad.itemSecret(c.itemId)) : null;
      const importNames: string[] = [];
      for (const it of c.payload.items ?? []) {
        const m = await open<ItemMeta>(src, it.meta, aad.itemMeta(it.id));
        if (m) importNames.push(m.name);
      }
      const name =
        c.kind === 'project.delete'
          ? (src?.name ?? '—')
          : c.kind === 'item.import'
            ? tp('chg.importName', c.payload.items?.length ?? 0)
            : (after?.name ?? before?.name ?? '—');
      out.push({
        c,
        name,
        before,
        after,
        afterSecret,
        folder: src ? folderPath(state, src) : '—',
        toFolder: dst ? folderPath(state, dst) : null,
        importNames,
      });
    }
    setEntries(out);
  }

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [state.org.id, version]);

  const pending = (entries ?? []).filter((e) => e.c.status === 'pending');
  const history = (entries ?? []).filter((e) => e.c.status !== 'pending');
  const list = tab === 'pending' ? pending : history;
  const selected = list.find((e) => e.c.id === selectedId) ?? null;

  useEffect(() => {
    if (!entries || selected) return;
    if (window.matchMedia('(min-width: 1001px)').matches && list[0]) setSelectedId(list[0].c.id);
  }, [entries, tab, selected]);

  async function act(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setSelectedId(null);
      await reload();
      onChanged();
      onFlash(message);
    } catch (e) {
      setError(errorMessage(e));
      await reload().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  const approve = (e: Entry) => act(() => api.approveChange(session.token, e.c.id), t('chg.approved'));
  const reject = async (e: Entry, comment: string) => act(() => api.rejectChange(session.token, e.c.id, comment || undefined), t('chg.rejected'));
  const cancel = async (e: Entry) => {
    if (!(await confirmAction(t('chg.cancelText'), { title: t('chg.cancelTitle'), confirmLabel: t('chg.cancel') }))) return;
    act(() => api.cancelChange(session.token, e.c.id), t('chg.cancelled'));
  };

  const icon = (e: Entry) =>
    e.c.kind === 'project.delete' || e.c.kind === 'item.import' ? (
      <span className="trash-folder">
        <Icon name={e.c.kind === 'item.import' ? 'upload' : 'folder'} size={16} />
      </span>
    ) : (
      <EntryIcon meta={e.after ?? e.before ?? { type: 'login', name: e.name, fields: {} }} />
    );

  return (
    <div className={`project${selected ? ' show-detail' : ''}`}>
      <section className="list-col" aria-label={t('chg.title')}>
        <div className="project-head">
          <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
            <Icon name="back" />
          </button>
          <div className="project-title">
            <span className="note small">{canApprove ? t('chg.subtitleApprover') : t('chg.subtitleMine')}</span>
            <h2>{t('chg.title')}</h2>
          </div>
        </div>
        <div className="rep-filters" role="tablist">
          {(['pending', 'history'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`chip${tab === id ? ' on' : ''}`}
              onClick={() => {
                setTab(id);
                setSelectedId(null);
              }}
            >
              {t(`chg.tab.${id}` as Key)}
              <span className="chip-count">{id === 'pending' ? pending.length : history.length}</span>
            </button>
          ))}
        </div>
        <div className="items">
          {entries === null && !error && <SkeletonRows count={3} card />}
          {entries && list.length === 0 && <div className="empty small">{tab === 'pending' ? t('chg.emptyPending') : t('chg.emptyHistory')}</div>}
          {list.map((e, idx) => (
            <button
              key={e.c.id}
              style={{ ['--i' as string]: Math.min(idx, 14) }}
              className={`item${e.c.id === selectedId ? ' active' : ''}`}
              onClick={() => setSelectedId(e.c.id)}
            >
              {icon(e)}
              <span className="item-text">
                <span className="item-name">{e.name}</span>
                <span className="item-sub">
                  {t(`chg.kind.${e.c.kind}` as Key)} · {e.c.mine ? t('chg.you') : e.c.author}
                </span>
              </span>
              {e.c.status === 'pending' ? (
                <span className={`chg-kind ${e.c.kind.split('.')[1]}`}>
                  <Icon name={KIND_ICON[e.c.kind]} size={13} />
                </span>
              ) : (
                <span className={`chg-status ${e.c.status}`}>{t(`chg.status.${e.c.status}` as Key)}</span>
              )}
            </button>
          ))}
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
        {selected ? (
          <ChangeDetails
            key={selected.c.id}
            session={session}
            state={state}
            entry={selected}
            icon={icon(selected)}
            canApprove={canApprove}
            busy={busy}
            onBack={() => setSelectedId(null)}
            onApprove={() => approve(selected)}
            onReject={(comment) => reject(selected, comment)}
            onCancel={() => cancel(selected)}
            onOpen={onOpen}
          />
        ) : (
          <div className="empty big">
            <span className="empty-icon">
              <Icon name="check" size={40} />
            </span>
            <h2>{list.length ? t('chg.pick') : tab === 'pending' ? t('chg.emptyPending') : t('chg.emptyHistory')}</h2>
            <p>{canApprove ? t('chg.hintApprover') : t('chg.hintMine')}</p>
          </div>
        )}
      </section>
    </div>
  );
}

function ChangeDetails({
  session,
  state,
  entry,
  icon,
  canApprove,
  busy,
  onBack,
  onApprove,
  onReject,
  onCancel,
  onOpen,
}: {
  session: Session;
  state: OrgState;
  entry: Entry;
  icon: ReactNode;
  canApprove: boolean;
  busy: boolean;
  onBack: () => void;
  onApprove: () => void;
  onReject: (comment: string) => void;
  onCancel: () => void;
  onOpen: (projectId: string, itemId: string) => void;
}) {
  const { c, before, after, afterSecret } = entry;
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState('');
  const [oldSecret, setOldSecret] = useState<ItemSecret | null>(null);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = c.status === 'pending';
  const stale = pending && !!c.currentUpdatedAt && !!c.baseUpdatedAt && new Date(c.currentUpdatedAt) > new Date(c.baseUpdatedAt);
  const hasSecrets = !!afterSecret && (c.kind === 'item.update' || c.kind === 'item.create');

  async function reveal() {
    if (shown) return setShown(false);
    setError(null);
    try {
      if (c.kind === 'item.update' && c.itemId && !oldSecret) {
        const p = state.projects.find((x) => x.id === (c.currentProjectId ?? c.projectId));
        if (p?.key) setOldSecret(await revealSecret(session, p, c.itemId, { action: 'show', field: 'data' }));
      }
      setShown(true);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const rows = useMemo(() => {
    const out: { key: string; label: string; before?: string; after?: string; secret?: boolean }[] = [];
    const ref = after ?? before;
    if (!ref) return out;
    const showBefore = c.kind === 'item.update' || c.kind === 'item.delete';
    const showAfter = c.kind === 'item.update' || c.kind === 'item.create';
    out.push({ key: 'name', label: t('item.name'), before: showBefore ? before?.name : undefined, after: showAfter ? after?.name : undefined });
    if (c.kind === 'item.update' && before && after && before.type !== after.type) {
      out.push({ key: 'type', label: t('chg.type'), before: typeLabel(before.type), after: typeLabel(after.type) });
    }
    const fields = new Map<string, FieldDef>();
    for (const m of [before, after]) if (m) for (const f of TEMPLATES[m.type].fields) fields.set(f.key, f);
    for (const f of fields.values()) {
      if (f.secret) {
        if (!hasSecrets) continue;
        const a = afterSecret?.fields[f.key] ?? '';
        const b = oldSecret?.fields[f.key] ?? '';
        if (!a && (c.kind === 'item.create' || !oldSecret || !b)) continue;
        out.push({ key: f.key, label: fieldLabel(f), before: showBefore ? b : undefined, after: showAfter ? a : undefined, secret: true });
      } else {
        const b = before?.fields[f.key] ?? '';
        const a = after?.fields[f.key] ?? '';
        if (!a && !b) continue;
        out.push({ key: f.key, label: fieldLabel(f), before: showBefore ? b : undefined, after: showAfter ? a : undefined });
      }
    }
    if (hasSecrets && (afterSecret?.notes || oldSecret?.notes)) {
      out.push({ key: 'notes', label: t('item.notes'), before: showBefore ? (oldSecret?.notes ?? '') : undefined, after: showAfter ? afterSecret?.notes : undefined, secret: true });
    }
    const passkeys = (m: ItemMeta | null) => (m?.passkeys ?? []).map(passkeyLabel).join('\n');
    if (passkeys(before) || passkeys(after)) out.push({ key: 'passkeys', label: 'Passkey', before: showBefore ? passkeys(before) : undefined, after: showAfter ? passkeys(after) : undefined });
    const tags = (m: ItemMeta | null) => (m?.tags ?? []).map((x) => `#${x}`).join(' ');
    if (tags(before) || tags(after)) out.push({ key: 'tags', label: t('tags.title'), before: showBefore ? tags(before) : undefined, after: showAfter ? tags(after) : undefined });
    return out;
  }, [entry, oldSecret]);

  const isUpdate = c.kind === 'item.update';
  const visibleRows = isUpdate ? rows.filter((r) => (r.secret && !oldSecret) || (r.before ?? '') !== (r.after ?? '')) : rows;
  const mask = (v: string | undefined, secret?: boolean) => {
    if (v === undefined) return null;
    if (secret && !shown) return <span className="mono">{'•'.repeat(10)}</span>;
    if (!v) return <span className="muted">—</span>;
    return <span className={secret ? 'mono pre-wrap' : 'pre-wrap'}>{v}</span>;
  };

  const status =
    c.status === 'pending' ? null : (
      <div className={`callout ${c.status === 'approved' ? 'ok' : c.status === 'rejected' ? 'danger' : ''}`}>
        <Icon name={c.status === 'approved' ? 'check' : 'close'} />
        <span>
          {t(`chg.decided.${c.status}` as Key, { by: c.decidedBy ?? '—', date: c.decidedAt ? fmtDateTime(c.decidedAt) : '' })}
          {c.comment && (
            <>
              <br />«{c.comment}»
            </>
          )}
        </span>
      </div>
    );

  return (
    <article className="detail">
      <header className="detail-head">
        <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
          <Icon name="back" />
        </button>
        <span className="chg-head-icon">{icon}</span>
        <div className="detail-title">
          <h2>{entry.name}</h2>
          <span>{t(`chg.kind.${c.kind}` as Key)}</span>
        </div>
        <div className="detail-actions">
          {c.itemId && c.kind !== 'item.create' && c.currentProjectId && (
            <button className="icon-btn" onClick={() => onOpen(c.currentProjectId!, c.itemId!)} title={t('coll.openFolder')} aria-label={t('coll.openFolder')}>
              <Icon name="folderOpen" />
            </button>
          )}
          {pending && c.mine && !canApprove && (
            <button className="pill" disabled={busy} onClick={onCancel}>
              {t('chg.cancel')}
            </button>
          )}
          {pending && canApprove && (
            <>
              <button className="pill danger collapsible" disabled={busy} onClick={() => setRejecting(!rejecting)} title={t('chg.reject')}>
                <Icon name="close" size={15} /> <span className="btn-label">{t('chg.reject')}</span>
              </button>
              <button className="primary pill collapsible" disabled={busy || rejecting} onClick={onApprove} title={t('chg.approve')}>
                <Icon name="check" size={15} /> <span className="btn-label">{t('chg.approve')}</span>
              </button>
            </>
          )}
        </div>
      </header>

      <div className="detail-body">
        {status}
        {stale && (
          <div className="callout warn">
            <Icon name="alert" />
            <span>{t('chg.stale')}</span>
          </div>
        )}
        {rejecting && (
          <form
            className="group chg-reject"
            onSubmit={(e) => {
              e.preventDefault();
              onReject(comment.trim());
            }}
          >
            <label className="gh-label" htmlFor="chg-comment">
              {t('chg.rejectComment')}
            </label>
            <textarea id="chg-comment" rows={2} maxLength={500} autoFocus value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('chg.rejectPh')} />
            <div className="actions start">
              <button type="button" className="pill" onClick={() => setRejecting(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="pill danger-solid" disabled={busy}>
                {t('chg.rejectConfirm')}
              </button>
            </div>
          </form>
        )}

        <div className="group">
          <Row icon="user" label={t('chg.author')}>
            <span className="value">{c.mine ? `${c.author} (${t('chg.you')})` : (c.author ?? '—')}</span>
          </Row>
          <Row icon="clock" label={t('chg.when')}>
            <span className="value">{fmtDateTime(c.createdAt)}</span>
          </Row>
          <Row icon="folder" label={c.kind === 'item.move' ? t('chg.from') : t('chg.folder')}>
            <span className="value">{entry.folder}</span>
          </Row>
          {entry.toFolder && (
            <Row icon="folderMove" label={t('chg.to')}>
              <span className="value">{entry.toFolder}</span>
            </Row>
          )}
        </div>

        {c.kind === 'item.import' && (
          <div className="group">
            <Row icon="list" label={tp('chg.importName', entry.importNames.length)}>
              <span className="value pre-wrap">{entry.importNames.join('\n')}</span>
            </Row>
          </div>
        )}

        {c.kind === 'project.delete' && (
          <div className="callout danger">
            <Icon name="trash" />
            <span>{t('chg.folderDeleteText')}</span>
          </div>
        )}

        {rows.length > 0 && c.kind !== 'item.move' && (
          <div className="chg-diff">
            <div className={`chg-diff-head${isUpdate ? '' : ' single'}`}>
              <span>{t('chg.field')}</span>
              {isUpdate ? (
                <>
                  <span>{t('chg.before')}</span>
                  <span>{t('chg.after')}</span>
                </>
              ) : (
                <span>{c.kind === 'item.delete' ? t('chg.willDelete') : t('chg.willCreate')}</span>
              )}
            </div>
            {visibleRows.map((r) => (
              <div key={r.key} className={`chg-diff-row${isUpdate ? '' : ' single'}`}>
                <span className="chg-diff-label">{r.label}</span>
                {isUpdate ? (
                  <>
                    <span className="chg-old">{mask(r.before, r.secret)}</span>
                    <span className="chg-new">{mask(r.after, r.secret)}</span>
                  </>
                ) : (
                  <span>{mask(r.after ?? r.before, r.secret)}</span>
                )}
              </div>
            ))}
            {isUpdate && visibleRows.length === 0 && <p className="note small chg-same">{t('chg.noDiff')}</p>}
            {hasSecrets && (
              <button type="button" className="link chg-reveal" onClick={reveal}>
                <Icon name={shown ? 'eyeOff' : 'eye'} size={14} /> {shown ? t('chg.hideSecrets') : t('chg.showSecrets')}
              </button>
            )}
            {error && <p className="error">{error}</p>}
          </div>
        )}
      </div>
    </article>
  );
}
