import { cardDigits, cardSummary, formatCardNumber, formatExpiry, ITEM_TYPES, luhnValid, newPasskeyTag, parseTotp, splitFields, TEMPLATES, type ItemMeta, type ItemSecret, type ItemType } from '../core/index.js';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Generator } from './Generator';
import { passwordStrength, StrengthMeter } from './StrengthMeter';
import { Icon, type IconName } from './Icon';
import { CardVisual, EntryIcon } from './CardVisual';
import { fieldLabel, fieldPlaceholder, namePlaceholder, t, typeLabel } from '../i18n';
import { FIELD_ICON, passkeyLabel } from './ItemDetails';
import { AutoTextarea } from './AutoTextarea';

export interface EditorValue {
  id: string;
  meta: ItemMeta;
  secret: ItemSecret;
  passkeyBase?: string;
}

interface Props {
  initial: EditorValue;
  isNew: boolean;
  saving: boolean;
  onSave: (value: EditorValue, rotated: boolean) => void;
  onCancel: () => void;
  knownTags?: string[];
  onScanTotp?: (draft: EditorValue) => Promise<string | null>;
}

export const cleanTag = (s: string) => s.replace(/^#+/, '').replace(/[\s,]+/g, ' ').trim().slice(0, 30);

export function ItemEditor({ initial, isNew, saving, onSave, onCancel, knownTags = [], onScanTotp }: Props) {
  const [type, setType] = useState<ItemType>(initial.meta.type);
  const [name, setName] = useState(initial.meta.name);
  const [values, setValues] = useState<Record<string, string>>({ ...initial.meta.fields, ...initial.secret.fields });
  const [notes, setNotes] = useState(initial.secret.notes);
  const [passkeys, setPasskeys] = useState(initial.meta.passkeys ?? []);
  const [tags, setTags] = useState<string[]>(initial.meta.tags ?? []);
  const [visible, setVisible] = useState<Set<string>>(new Set(isNew ? ['password'] : []));
  const [generatorFor, setGeneratorFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [error]);

  async function scanTotp(key: string) {
    if (!onScanTotp || scanning) return;
    setScanning(true);
    try {
      const { meta, secret } = splitFields(type, values);
      const found = await onScanTotp({ id: initial.id, meta: { ...initial.meta, type, name, fields: meta, tags }, secret: { ...initial.secret, fields: secret, notes } });
      if (found) {
        set(key, found);
        setError(null);
      }
    } finally {
      setScanning(false);
    }
  }

  const template = TEMPLATES[type];
  const set = (key: string, v: string) => setValues((prev) => ({ ...prev, [key]: v }));
  const toggle = (key: string) =>
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (values.totp && !parseTotp(values.totp)) {
      setError(t('item.badTotp'));
      return;
    }
    setError(null);
    const { meta, secret } = splitFields(type, values);
    const strength: NonNullable<ItemMeta['strength']> = {};
    for (const f of template.fields) {
      const level = f.kind === 'password' ? passwordStrength(secret[f.key] ?? '') : null;
      if (level) strength[f.key] = level;
    }
    const metaObj: ItemMeta = {
      type,
      name: name.trim() || meta.url || meta.domain || meta.host || typeLabel(type),
      fields: meta,
      secretKeys: Object.keys(secret),
      hasNotes: notes.trim() !== '',
      ...(Object.keys(strength).length ? { strength } : {}),
      ...(tags.length ? { tags } : {}),
    };
    const secretObj: ItemSecret = { fields: secret, notes };
    const passkeySecrets = initial.secret.passkeys ?? [];
    const removed = (initial.meta.passkeys ?? []).filter((p) => !passkeys.includes(p)).map((p) => p.id);
    const kept = passkeySecrets.filter((p) => !removed.includes(p.id));
    if (kept.length) {
      secretObj.passkeys = kept;
      metaObj.passkeys = passkeys;
      metaObj.passkeyTag = removed.length ? newPasskeyTag() : initial.meta.passkeyTag;
    }
    const summary = type === 'card' ? cardSummary(secret.cardNumber ?? '') : null;
    if (summary) metaObj.card = summary;
    const rotated = !isNew && Object.keys({ ...secret, ...initial.secret.fields }).some((k) => (secret[k] ?? '') !== (initial.secret.fields[k] ?? ''));
    onSave({ id: initial.id, meta: metaObj, secret: secretObj, passkeyBase: initial.meta.passkeyTag }, rotated);
  }

  return (
    <form className="detail" onSubmit={submit}>
      <header className="detail-head">
        <button type="button" className="icon-btn back-btn" onClick={onCancel} aria-label={t('common.back')}>
          <Icon name="back" />
        </button>
        <EntryIcon
          meta={{ type, name: name || '?', fields: values, ...(type === 'card' ? { card: cardSummary(values.cardNumber ?? '') ?? undefined } : {}) }}
          size="lg"
          debounceMs={700}
        />
        <div className="detail-title">
          <h2>{isNew ? t('item.newTitle') : t('item.editTitle')}</h2>
          <span>{typeLabel(type)}</span>
        </div>
        <div className="detail-actions">
          <button type="button" className="pill" onClick={onCancel} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="primary pill" disabled={saving}>
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </header>

      <div className="detail-body">
        {isNew && (
          <div className="type-picker">
            {ITEM_TYPES.map((ty) => (
              <button
                key={ty}
                type="button"
                className={`chip${ty === type ? ' on' : ''}`}
                onClick={() => setType(ty)}
              >
                <Icon name={TEMPLATES[ty].icon as IconName} size={14} />
                {typeLabel(ty)}
              </button>
            ))}
          </div>
        )}

        {type === 'card' && (
          <CardVisual data={{ cardholder: values.cardholder, number: values.cardNumber || null, expiry: values.expiry, bank: values.bank, name }} revealed />
        )}

        <div className="group">
          <Field icon="note" label={t('item.name')}>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={namePlaceholder(type)} />
          </Field>
        </div>

        {template.fields.length > 0 && (
          <div className="group">
            {template.fields.map((f) => {
              const v = values[f.key] ?? '';
              if (f.kind === 'textarea') {
                return (
                  <Field key={f.key} icon="terminal" label={fieldLabel(f)}>
                    <AutoTextarea minRows={2} className="mono" value={v} onChange={(e) => set(f.key, e.target.value)} placeholder={fieldPlaceholder(f)} spellCheck={false} />
                  </Field>
                );
              }
              if (f.kind === 'cardNumber') {
                const bad = cardDigits(v).length >= 13 && !luhnValid(v);
                return (
                  <div key={f.key}>
                    <Field icon={FIELD_ICON[f.key] ?? 'card'} label={fieldLabel(f)}>
                      <input
                        className="mono"
                        inputMode="numeric"
                        autoComplete="cc-number"
                        value={v}
                        placeholder={fieldPlaceholder(f)}
                        onChange={(e) => set(f.key, formatCardNumber(e.target.value))}
                      />
                    </Field>
                    {bad && <p className="field-warn">{t('card.badNumber')}</p>}
                  </div>
                );
              }
              if (f.kind === 'expiry') {
                return (
                  <Field key={f.key} icon={FIELD_ICON[f.key] ?? 'clock'} label={fieldLabel(f)}>
                    <input
                      className="mono"
                      inputMode="numeric"
                      autoComplete="cc-exp"
                      maxLength={5}
                      value={v}
                      placeholder={fieldPlaceholder(f)}
                      onChange={(e) => set(f.key, formatExpiry(e.target.value, v))}
                    />
                  </Field>
                );
              }
              if (f.kind === 'code') {
                const masked = !visible.has(f.key);
                return (
                  <Field key={f.key} icon={FIELD_ICON[f.key] ?? 'key'} label={fieldLabel(f)}>
                    <input
                      type={masked ? 'password' : 'text'}
                      className="mono"
                      inputMode="numeric"
                      autoComplete={f.key === 'cvv' ? 'cc-csc' : 'off'}
                      maxLength={f.key === 'cvv' ? 4 : 8}
                      value={v}
                      placeholder={fieldPlaceholder(f)}
                      onChange={(e) => set(f.key, cardDigits(e.target.value))}
                    />
                    <button type="button" className="icon-btn row-action" onClick={() => toggle(f.key)} title={masked ? t('common.show') : t('common.hide')}>
                      <Icon name={masked ? 'eye' : 'eyeOff'} size={16} />
                    </button>
                  </Field>
                );
              }
              const hidden = f.kind === 'password' && !visible.has(f.key);
              return (
                <div key={f.key}>
                  <Field icon={FIELD_ICON[f.key] ?? (f.secret ? 'key' : 'user')} label={fieldLabel(f)}>
                    <input
                      type={hidden ? 'password' : f.kind === 'number' ? 'number' : 'text'}
                      autoComplete={f.kind === 'password' ? 'new-password' : 'off'}
                      className={f.secret ? 'mono' : undefined}
                      value={v}
                      placeholder={fieldPlaceholder(f)}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                    {f.kind === 'totp' && onScanTotp && (
                      <button type="button" className="icon-btn row-action" onClick={() => scanTotp(f.key)} disabled={scanning} title={t('totp.scan')} aria-label={t('totp.scan')}>
                        <Icon name="qr" size={16} />
                      </button>
                    )}
                    {f.kind === 'password' && (
                      <>
                        <button type="button" className="icon-btn row-action" onClick={() => toggle(f.key)} title={hidden ? t('common.show') : t('common.hide')}>
                          <Icon name={hidden ? 'eye' : 'eyeOff'} size={16} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn row-action${generatorFor === f.key ? ' active' : ''}`}
                          onClick={() => setGeneratorFor(generatorFor === f.key ? null : f.key)}
                          title={t('gen.generate')}
                        >
                          <Icon name="wand" size={16} />
                        </button>
                      </>
                    )}
                  </Field>
                  {f.kind === 'password' && v && (
                    <div className="strength-row">
                      <StrengthMeter value={v} />
                    </div>
                  )}
                  {generatorFor === f.key && (
                    <Generator
                      onUse={(p) => {
                        set(f.key, p);
                        setVisible((prev) => new Set(prev).add(f.key));
                        setGeneratorFor(null);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {passkeys.length > 0 && (
          <div className="group">
            {passkeys.map((p) => (
              <Field key={p.id} icon="fingerprint" label="Passkey">
                <span className="value">{passkeyLabel(p)}</span>
                <button
                  type="button"
                  className="icon-btn row-action"
                  onClick={() => setPasskeys((prev) => prev.filter((x) => x !== p))}
                  title={t('item.passkeyRemove')}
                  aria-label={t('item.passkeyRemove')}
                >
                  <Icon name="trash" size={16} />
                </button>
              </Field>
            ))}
          </div>
        )}
        {(initial.meta.passkeys?.length ?? 0) > passkeys.length && (
          <div className="callout warn">
            <Icon name="alert" />
            <span>{t('item.passkeyRemoveWarn')}</span>
          </div>
        )}

        <div className="group">
          <Field icon="note" label={t('item.notes')}>
            <AutoTextarea minRows={type === 'note' ? 5 : 1} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('ph.notes')} />
          </Field>
        </div>

        <div className="group">
          <Field icon="tag" label={t('tags.title')}>
            <TagInput value={tags} onChange={setTags} known={knownTags} />
          </Field>
        </div>

        {error && (
          <p className="error" ref={errorRef}>
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

function TagInput({ value, onChange, known }: { value: string[]; onChange: (v: string[]) => void; known: string[] }) {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const tag = cleanTag(raw);
    if (tag && !value.some((v) => v.toLowerCase() === tag.toLowerCase()) && value.length < 20) onChange([...value, tag]);
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (draft.trim()) add(draft);
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };
  const suggestions = known.filter((k) => !value.includes(k));
  return (
    <span className="tag-input">
      {value.map((tag) => (
        <span key={tag} className="tag-chip">
          #{tag}
          <button type="button" onClick={() => onChange(value.filter((v) => v !== tag))} aria-label={t('tags.remove', { tag })}>
            <Icon name="close" size={11} />
          </button>
        </span>
      ))}
      <input
        list="known-tags"
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          if (suggestions.includes(v)) add(v);
          else setDraft(v);
        }}
        onKeyDown={onKey}
        onBlur={() => draft.trim() && add(draft)}
        placeholder={value.length ? '' : t('tags.placeholder')}
      />
      <datalist id="known-tags">
        {suggestions.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
    </span>
  );
}

function Field({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <label className="row field">
      <span className="row-icon">
        <Icon name={icon} />
      </span>
      <div className="row-main">
        <span className="row-label">{label}</span>
        <div className="row-value">{children}</div>
      </div>
    </label>
  );
}
