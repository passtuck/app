import { useEffect, useState } from 'react';
import { aad, decryptJSON, type ItemMeta } from '../core/index.js';
import { api, errorMessage } from '../api';
import { fmtDateTime, t, tp, typeLabel } from '../i18n';
import type { Session } from '../session';
import { sealLabel, type OrgState } from '../workspace';
import { confirmAction } from './Confirm';
import { SkeletonRows } from './Skeleton';
import { Icon } from './Icon';
import { Row } from './ItemDetails';
import { SiteIcon } from './SiteIcon';
import { EntryIcon } from './CardVisual';

interface Entry {
  kind: 'folder' | 'item';
  id: string;
  name: string;
  meta?: ItemMeta;
  where: string;
  deletedAt: string;
  deletedBy: string | null;
  itemCount?: number;
}

const DAY = 24 * 3600_000;

export function TrashView({
  session,
  state,
  version,
  onChanged,
  onFlash,
  onBack,
}: {
  session: Session;
  state: OrgState;
  version: number;
  onChanged: () => void;
  onFlash: (text: string) => void;
  onBack: () => void;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [days, setDays] = useState(30);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const data = await api.trash(session.token, state.org.id);
    setDays(data.retentionDays);
    const folders = await Promise.all(
      data.folders.map(async (f): Promise<Entry> => {
        let name = '—';
        try {
          name = (await decryptJSON<{ name: string }>(state.orgKey.key, f.data, aad.project(f.id))).name;
        } catch {}
        return { kind: 'folder', id: f.id, name, where: '', deletedAt: f.deletedAt, deletedBy: f.deletedBy, itemCount: f.itemCount };
      }),
    );
    const items = await Promise.all(
      data.items.map(async (i): Promise<Entry | null> => {
        const p = state.projects.find((x) => x.id === i.projectId);
        if (!p?.key) return null;
        try {
          const meta = await decryptJSON<ItemMeta>(p.key.key, i.meta, aad.itemMeta(i.id));
          return { kind: 'item', id: i.id, name: meta.name, meta, where: p.name, deletedAt: i.deletedAt, deletedBy: i.deletedBy };
        } catch {
          return null;
        }
      }),
    );
    setEntries([...folders, ...items.filter((x): x is Entry => x !== null)].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)));
  }

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [state.org.id, version]);

  const keyOf = (e: Entry) => `${e.kind}:${e.id}`;
  const selected = entries?.find((e) => keyOf(e) === selectedKey) ?? null;
  const q = query.trim().toLowerCase();
  const visible = (entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q) || e.where.toLowerCase().includes(q));
  const purgeAt = (e: Entry) => new Date(new Date(e.deletedAt).getTime() + days * DAY);
  const left = (e: Entry) => Math.max(0, Math.ceil((purgeAt(e).getTime() - Date.now()) / DAY));

  async function act(e: Entry, fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setSelectedKey(null);
      await reload();
      onChanged();
      onFlash(message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const restore = (e: Entry) =>
    act(e, () => (e.kind === 'folder' ? api.restoreProject(session.token, e.id) : api.restoreItem(session.token, e.id)), t('trash.restored', { name: e.name }));

  const purge = async (e: Entry) => {
    const ok = await confirmAction(e.kind === 'folder' ? t('trash.purgeFolderText', { name: e.name }) : t('trash.purgeItemText', { name: e.name }), {
      title: t('trash.purgeTitle'),
      confirmLabel: t('trash.purge'),
      danger: true,
    });
    if (!ok) return;
    const label = await sealLabel(state, e.name);
    act(e, () => (e.kind === 'folder' ? api.purgeProject(session.token, e.id, label) : api.purgeItem(session.token, e.id, label)), t('trash.purged'));
  };

  const icon = (e: Entry, size?: 'lg') =>
    e.kind === 'folder' ? (
      <span className={`trash-folder${size ? ' lg' : ''}`}>
        <Icon name="folder" size={size ? 24 : 16} />
      </span>
    ) : (
      e.meta ? <EntryIcon meta={e.meta} size={size} /> : <SiteIcon name={e.name} url="" size={size} />
    );

  return (
    <div className={`project${selected ? ' show-detail' : ''}`}>
      <section className="list-col" aria-label={t('trash.title')}>
        <div className="project-head">
          <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
            <Icon name="back" />
          </button>
          <div className="project-title">
            <span className="note small">{tp('trash.keepDays', days)}</span>
            <h2>{t('trash.title')}</h2>
          </div>
        </div>
        <div className="search">
          <Icon name="search" />
          <input type="search" placeholder={t('trash.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="items">
          {entries === null && !error && <SkeletonRows count={3} card />}
          {entries && visible.length === 0 && <div className="empty small">{q ? t('project.nothingFound') : t('trash.empty')}</div>}
          {visible.map((e, idx) => (
            <button
              key={keyOf(e)}
              style={{ ['--i' as string]: Math.min(idx, 14) }}
              className={`item${keyOf(e) === selectedKey ? ' active' : ''}`}
              onClick={() => setSelectedKey(keyOf(e))}
            >
              {icon(e)}
              <span className="item-text">
                <span className="item-name">{e.name}</span>
                <span className="item-sub">{e.kind === 'folder' ? tp('trash.folderItems', e.itemCount ?? 0) : e.where}</span>
              </span>
              <span className={`trash-days${left(e) <= 3 ? ' soon' : ''}`}>{tp('trash.daysShort', left(e))}</span>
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
          <article className="detail">
            <header className="detail-head">
              <button className="icon-btn back-btn" onClick={() => setSelectedKey(null)} aria-label={t('common.back')}>
                <Icon name="back" />
              </button>
              {icon(selected, 'lg')}
              <div className="detail-title">
                <h2>{selected.name}</h2>
                <span>{selected.kind === 'folder' ? t('trash.folder') : selected.meta ? typeLabel(selected.meta.type) : ''}</span>
              </div>
              <div className="detail-actions">
                <button className="icon-btn danger" disabled={busy} onClick={() => purge(selected)} title={t('trash.purge')} aria-label={t('trash.purge')}>
                  <Icon name="trash" />
                </button>
                <button className="primary pill collapsible" disabled={busy} onClick={() => restore(selected)} title={t('trash.restore')} aria-label={t('trash.restore')}>
                  <Icon name="restore" size={15} /> <span className="btn-label">{t('trash.restore')}</span>
                </button>
              </div>
            </header>
            <div className="detail-body">
              <div className="group">
                {selected.kind === 'folder' ? (
                  <Row icon="list" label={t('trash.contents')}>
                    <span className="value">{tp('trash.items', selected.itemCount ?? 0)}</span>
                  </Row>
                ) : (
                  <Row icon="folder" label={t('trash.from')}>
                    <span className="value">{selected.where}</span>
                  </Row>
                )}
                <Row icon="user" label={t('trash.by')}>
                  <span className="value">{selected.deletedBy ?? '—'}</span>
                </Row>
              </div>
              <div className="group meta-group">
                <Row icon="trash" label={t('trash.deleted')}>
                  <span className="value">{fmtDateTime(selected.deletedAt)}</span>
                </Row>
                <Row icon="clock" label={t('trash.purgeOn')}>
                  <span className="value">
                    {fmtDateTime(purgeAt(selected).toISOString())} <span className="muted">· {tp('trash.daysLeft', left(selected))}</span>
                  </span>
                </Row>
              </div>
            </div>
          </article>
        ) : (
          <div className="empty big">
            <span className="empty-icon">
              <Icon name="trash" size={40} />
            </span>
            <h2>{entries?.length ? t('trash.pick') : t('trash.empty')}</h2>
            <p>{tp('trash.hint', days)}</p>
          </div>
        )}
      </section>
    </div>
  );
}
