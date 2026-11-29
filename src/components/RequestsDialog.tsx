import { ITEM_TYPES, splitFields, TEMPLATES, type ItemType } from '../core/index.js';
import { useEffect, useState } from 'react';
import { api, errorMessage, UserError, type RequestRow } from '../api';
import { copySecret } from '../hooks';
import type { Session } from '../session';
import { createRequestLink, decryptSubmission, saveItem, type ProjectNode, type Submission } from '../workspace';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './Icon';
import { fmtDate, t, tp, typeLabel } from '../i18n';
import { Select } from './Select';

const statusLabel = (s: RequestRow['status']) => t(`req.status.${s}`);
const safeType = (type: ItemType) => (TEMPLATES[type] ? typeLabel(type) : '');

export function RequestsDialog({
  session,
  project,
  onClose,
  onImported,
}: {
  session: Session;
  project: ProjectNode;
  onClose: () => void;
  onImported: () => void;
}) {
  const [templates, setTemplates] = useState<ItemType[]>(['hosting', 'domain', 'cms']);
  const [message, setMessage] = useState('');
  const [hours, setHours] = useState(72);
  const [link, setLink] = useState<string | null>(null);
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [preview, setPreview] = useState<{ row: RequestRow; data: Submission } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = () => api.requests(session.token, project.id).then(setRows);

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [project.id]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const create = () =>
    run(async () => {
      if (templates.length === 0) throw new UserError(t('req.pickType'));
      setLink(await createRequestLink(session, project, templates, message.trim(), hours));
      await reload();
    });

  const open = (row: RequestRow) => run(async () => setPreview({ row, data: await decryptSubmission(project, row) }));

  const importAll = () =>
    run(async () => {
      if (!preview) return;
      for (const it of preview.data.items) {
        if (!TEMPLATES[it.type]) continue;
        const { meta, secret } = splitFields(it.type, it.fields ?? {});
        await saveItem(
          session,
          project,
          {
            id: crypto.randomUUID(),
            meta: { type: it.type, name: String(it.name || typeLabel(it.type)).slice(0, 200), fields: meta, secretKeys: Object.keys(secret), hasNotes: !!(it.notes || preview.data.comment) },
            secret: { fields: secret, notes: [it.notes, preview.data.comment].filter(Boolean).join('\n\n') },
          },
          { isNew: true, rotated: false },
        );
      }
      await api.closeRequest(session.token, preview.row.id, 'imported');
      setPreview(null);
      await reload();
      onImported();
    });

  const cancel = (row: RequestRow) =>
    run(async () => {
      await api.closeRequest(session.token, row.id, 'cancelled');
      await reload();
    });

  return (
    <Dialog title={t('req.title')} onClose={onClose} wide>
      {preview ? (
        <div className="stack">
          <p className="note">{t('req.received', { count: preview.data.items.length })}</p>
          {preview.data.comment && <p className="callout">{preview.data.comment}</p>}
          <div className="table">
            {preview.data.items.map((it, i) => (
              <div className="table-row" key={i}>
                <Icon name={(TEMPLATES[it.type]?.icon ?? 'key') as IconName} />
                <div className="table-main">
                  <span>{it.name || safeType(it.type)}</span>
                  <span className="note small">
                    {Object.entries(it.fields ?? {})
                      .filter(([k, v]) => v && !TEMPLATES[it.type]?.fields.find((f) => f.key === k)?.secret)
                      .map(([, v]) => v)
                      .join(' · ') || safeType(it.type)}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="actions">
            <button className="pill" onClick={() => setPreview(null)}>
              {t('common.back')}
            </button>
            <button className="primary pill" disabled={busy} onClick={importAll}>
              {t('req.import')}
            </button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <p className="note">
            {t('req.intro')}
          </p>
          <div className="type-picker">
            {ITEM_TYPES.filter((ty) => ty !== 'note').map((ty) => (
              <button
                key={ty}
                type="button"
                className={`chip${templates.includes(ty) ? ' on' : ''}`}
                onClick={() => setTemplates(templates.includes(ty) ? templates.filter((x) => x !== ty) : [...templates, ty])}
              >
                <Icon name={TEMPLATES[ty].icon as IconName} size={14} />
                {typeLabel(ty)}
              </button>
            ))}
          </div>
          <label>
            {t('req.message')}
            <textarea rows={2} value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} placeholder={t('req.messagePh')} />
          </label>
          <label>
            {t('req.validFor')}
            <Select
              value={String(hours)}
              onChange={(v) => setHours(Number(v))}
              options={[1, 3, 7, 30].map((d) => ({ value: String(d * 24), label: tp('dur.days', d) }))}
            />
          </label>
          <button className="primary" disabled={busy} onClick={create}>
            <Icon name="link" size={16} /> {t('team.createLink')}
          </button>
          {link && (
            <div className="link-box">
              <code>{link}</code>
              <button className="pill" onClick={() => copySecret(link)}>
                <Icon name="copy" size={16} /> {t('common.copy')}
              </button>
            </div>
          )}
          {link && <p className="note small">{t('req.linkOnce')}</p>}

          {rows.length > 0 && <h3>{t('req.sent')}</h3>}
          <div className="table">
            {rows.map((r) => (
              <div className="table-row" key={r.id}>
                <div className="table-main">
                  <span>{r.templates.map(safeType).join(', ')}</span>
                  <span className="note small">
                    {r.expired ? t('req.expired') : statusLabel(r.status)} · {fmtDate(r.createdAt)}
                    {r.createdBy && ` · ${r.createdBy}`}
                  </span>
                </div>
                {r.status === 'submitted' && (
                  <button className="primary pill" disabled={busy} onClick={() => open(r)}>
                    {t('req.open')}
                  </button>
                )}
                {r.status === 'open' && !r.expired && (
                  <button className="pill" disabled={busy} onClick={() => cancel(r)}>
                    {t('req.cancel')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </Dialog>
  );
}
