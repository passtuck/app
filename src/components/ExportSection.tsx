import { aad, decryptJSON, deriveLogin, encryptExport, exportUserKeyRaw, type ItemMeta, type ItemSecret, type PasstuckExport, type PasstuckExportItem } from '../core/index.js';
import { useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage, UserError } from '../api';
import { APP_NAME } from '../config';
import { t, tp } from '../i18n';
import type { Session } from '../session';
import type { OrgState } from '../workspace';
import { folderPath } from './CollectionView';
import { Icon, type IconName } from './Icon';
import { downloadBlob } from './SecretSheet';
import { StrengthMeter } from './StrengthMeter';

type Format = 'encrypted' | 'json' | 'csv';

const FORMATS: { id: Format; icon: IconName; title: Parameters<typeof t>[0]; hint: Parameters<typeof t>[0] }[] = [
  { id: 'encrypted', icon: 'lock', title: 'exp.encrypted', hint: 'exp.encryptedHint' },
  { id: 'json', icon: 'note', title: 'exp.json', hint: 'exp.jsonHint' },
  { id: 'csv', icon: 'list', title: 'exp.csv', hint: 'exp.csvHint' },
];

const MIN_FILE_PASSWORD = 8;

function csvCell(v: string) {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function toCsv(items: PasstuckExportItem[]): string {
  const head = ['folder', 'favorite', 'type', 'name', 'notes', 'fields', 'reprompt', 'login_uri', 'login_username', 'login_password', 'login_totp'];
  const rows = items.map((it) => {
    const { url = '', username = '', password = '', totp = '', ...rest } = it.fields;
    const login = !!(url || username || password || totp);
    const extra = Object.entries(rest)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`);
    if (it.tags?.length) extra.push(`tags: ${it.tags.join(', ')}`);
    return [it.folder ?? '', it.favorite ? '1' : '', login ? 'login' : 'note', it.name, it.notes, extra.join('\n'), '0', url, username, password, totp];
  });
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'team';

export function ExportSection({ session, state, favorites }: { session: Session; state: OrgState; favorites: Set<string> }) {
  const [format, setFormat] = useState<Format>('encrypted');
  const [master, setMaster] = useState('');
  const [filePw, setFilePw] = useState('');
  const [filePw2, setFilePw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      if (format === 'encrypted') {
        if (filePw.length < MIN_FILE_PASSWORD) throw new UserError(t('exp.pwShort', { min: MIN_FILE_PASSWORD }));
        if (filePw !== filePw2) throw new UserError(t('set.pwMismatch'));
      }
      const { encKey } = await deriveLogin(master, session.salt, session.kdf);
      try {
        (await exportUserKeyRaw(encKey, session.protectedKey)).fill(0);
      } catch {
        throw new ApiError(401, 'invalid_password');
      }
      const { items: rows } = await api.vaultDump(session.token, state.org.id, 'export');
      const items: PasstuckExportItem[] = [];
      for (const r of rows) {
        const project = state.projects.find((p) => p.id === r.projectId);
        if (!project?.key) continue;
        const meta = await decryptJSON<ItemMeta>(project.key.key, r.meta, aad.itemMeta(r.id));
        const secret = await decryptJSON<ItemSecret>(project.key.key, r.secret, aad.itemSecret(r.id));
        items.push({
          type: meta.type,
          name: meta.name,
          folder: folderPath(state, project),
          fields: { ...meta.fields, ...secret.fields },
          notes: secret.notes,
          ...(meta.tags?.length ? { tags: meta.tags } : {}),
          ...(favorites.has(r.id) ? { favorite: true } : {}),
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        });
      }
      const data: PasstuckExport = { format: 'passtuck', version: 1, exportedAt: new Date().toISOString(), team: state.org.name, items };
      const base = `${APP_NAME.toLowerCase()}-${slug(state.org.name)}-${new Date().toISOString().slice(0, 10)}`;
      if (format === 'csv') downloadBlob(`${base}.csv`, toCsv(items), 'text/csv;charset=utf-8');
      else if (format === 'json') downloadBlob(`${base}.json`, JSON.stringify(data, null, 2), 'application/json');
      else downloadBlob(`${base}.encrypted.json`, JSON.stringify(await encryptExport(data, filePw), null, 2), 'application/json');
      setMaster('');
      setFilePw('');
      setFilePw2('');
      setDone(tp('exp.done', items.length));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="gh-stack" onSubmit={submit}>
      <p className="gh-note">{t('exp.intro', { team: state.org.name })}</p>
      <div className="unlock-options" role="radiogroup">
        {FORMATS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={format === o.id}
            className={`unlock-option${format === o.id ? ' active' : ''}`}
            onClick={() => setFormat(o.id)}
            disabled={busy}
          >
            <span className="unlock-radio" aria-hidden="true" />
            <span className="unlock-icon">
              <Icon name={o.icon} size={16} />
            </span>
            <span className="unlock-text">
              <span className="unlock-title">{t(o.title)}</span>
              <span className="gh-note">{t(o.hint)}</span>
            </span>
          </button>
        ))}
      </div>

      {format !== 'encrypted' && (
        <div className="callout warn">
          <Icon name="alert" />
          <span>{t('exp.plainWarn')}</span>
        </div>
      )}

      <div className="gh-fields narrow">
        {format === 'encrypted' && (
          <>
            <div className="gh-field">
              <label htmlFor="exp-pw" className="gh-label">
                {t('exp.filePassword')}
              </label>
              <input id="exp-pw" type="password" autoComplete="new-password" required value={filePw} onChange={(e) => setFilePw(e.target.value)} />
              <StrengthMeter value={filePw} />
            </div>
            <div className="gh-field">
              <label htmlFor="exp-pw2" className="gh-label">
                {t('auth.repeatPassword')}
              </label>
              <input id="exp-pw2" type="password" autoComplete="new-password" required value={filePw2} onChange={(e) => setFilePw2(e.target.value)} />
              <p className="gh-note">{t('exp.filePasswordHint')}</p>
            </div>
          </>
        )}
        <div className="gh-field">
          <label htmlFor="exp-master" className="gh-label">
            {t('exp.master')}
          </label>
          <input id="exp-master" type="password" autoComplete="current-password" required value={master} onChange={(e) => setMaster(e.target.value)} />
          <p className="gh-note">{t('exp.masterHint')}</p>
        </div>
      </div>

      <div className="imp-run">
        <button type="submit" className="pill primary" disabled={busy || !master}>
          <Icon name="download" size={15} /> {busy ? t('exp.busy') : t('exp.run')}
        </button>
        <span className="gh-note">{t('exp.logged')}</span>
      </div>
      {done && <p className="callout ok">{done}</p>}
      {error && <p className="error">{error}</p>}
    </form>
  );
}
