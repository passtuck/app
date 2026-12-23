import { aad, cardDigits, formatCardNumber, formatExpiry, luhnValid, seal, TEMPLATES, type FieldDef, type ItemType } from '../core/index.js';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, UserError } from '../api';
import { APP_NAME } from '../config';
import { Wordmark } from './Brand';
import { SkeletonRows } from './Skeleton';
import { Icon, type IconName } from './Icon';
import { fieldLabel, fieldPlaceholder, fmtDateTime, t, typeLabel } from '../i18n';
import { LanguagePicker } from './LanguagePicker';

interface Info {
  orgName: string;
  message: string;
  templates: ItemType[];
  publicKey: string;
  expiresAt: string;
}

interface Entry {
  type: ItemType;
  name: string;
  fields: Record<string, string>;
}

function format(f: FieldDef, value: string, previous: string): string {
  if (f.kind === 'cardNumber') return formatCardNumber(value);
  if (f.kind === 'expiry') return formatExpiry(value, previous);
  if (f.kind === 'code') return cardDigits(value).slice(0, f.key === 'cvv' ? 4 : 8);
  return value;
}

const NUMERIC = new Set<FieldDef['kind']>(['cardNumber', 'expiry', 'code']);
const badCard = (f: FieldDef, value: string) => f.kind === 'cardNumber' && cardDigits(value).length >= 13 && !luhnValid(value);

export function RequestPage({ id, token }: { id: string; token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    history.replaceState(null, '', location.pathname);
    api
      .openRequest(id, token)
      .then((i) => {
        setInfo(i);
        setEntries(i.templates.map((type) => ({ type, name: typeLabel(type), fields: {} })));
      })
      .catch((e) => setError(errorMessage(e)));
  }, [id, token]);

  const update = (idx: number, patch: Partial<Entry>) => setEntries((prev) => prev.map((e, i) => (i === idx ? { ...e, ...patch } : e)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!info) return;
    setBusy(true);
    setError(null);
    try {
      const filled = entries.filter((x) => Object.values(x.fields).some((v) => v.trim()));
      if (filled.length === 0) throw new UserError(t('pub.fillOne'));
      const payload = new TextEncoder().encode(JSON.stringify({ items: filled, comment: comment.trim() || undefined }));
      const sealed = await seal(info.publicKey, payload, aad.requestSubmission(id));
      await api.submitRequest(id, token, sealed);
      setDone(true);
      setEntries([]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="public">
      <div className="public-card card">
        <LanguagePicker />
        <div className="auth-brand">
          <Wordmark height={58} title={APP_NAME} />
          {info ? <h1>{info.orgName}</h1> : <h1>{APP_NAME}</h1>}
          {info && <p>{t('pub.requests')}</p>}
        </div>

        {done ? (
          <div className="stack center">
            <span className="empty-icon">
              <Icon name="check" size={40} />
            </span>
            <h2>{t('pub.doneTitle')}</h2>
            <p className="note">{t('pub.doneText', { org: info?.orgName ?? '' })}</p>
          </div>
        ) : info ? (
          <form className="stack" onSubmit={submit}>
            {info.message && <p className="callout">{info.message}</p>}
            {entries.map((entry, idx) => (
              <section key={idx} className="group request-entry">
                <div className="request-entry-head">
                  <Icon name={TEMPLATES[entry.type].icon as IconName} />
                  <input value={entry.name} onChange={(e) => update(idx, { name: e.target.value })} aria-label={t('item.name')} />
                </div>
                {TEMPLATES[entry.type].fields.map((f) => (
                  <label key={f.key} className="request-field">
                    {fieldLabel(f)}
                    {f.kind === 'textarea' ? (
                      <textarea
                        rows={3}
                        className="mono"
                        value={entry.fields[f.key] ?? ''}
                        onChange={(e) => update(idx, { fields: { ...entry.fields, [f.key]: e.target.value } })}
                      />
                    ) : (
                      <input
                        type={f.kind === 'password' || f.kind === 'code' ? 'password' : 'text'}
                        inputMode={NUMERIC.has(f.kind) ? 'numeric' : undefined}
                        autoComplete="off"
                        placeholder={fieldPlaceholder(f)}
                        value={entry.fields[f.key] ?? ''}
                        onChange={(e) => update(idx, { fields: { ...entry.fields, [f.key]: format(f, e.target.value, entry.fields[f.key] ?? '') } })}
                      />
                    )}
                    {badCard(f, entry.fields[f.key] ?? '') && <span className="field-warn">{t('card.badNumber')}</span>}
                  </label>
                ))}
              </section>
            ))}
            <label>
              {t('pub.comment')}
              <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy}>
              <Icon name="send" size={16} /> {busy ? t('pub.sending') : t('pub.send')}
            </button>
            <p className="note small center">{t('pub.oneTime', { date: fmtDateTime(info.expiresAt) })}</p>
          </form>
        ) : (
          error ? <p className="error center">{error}</p> : <SkeletonRows count={3} compact />
        )}
      </div>
    </div>
  );
}
