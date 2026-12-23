import { expiryState, formatCardNumber, itemUrl, TEMPLATES, type FieldDef, type ItemSecret, type PasskeyInfo } from '../core/index.js';
import { useEffect, useState, type ReactNode } from 'react';
import { errorMessage, type PendingInfo, type RevealPurpose } from '../api';
import { safeHttpUrl } from '../hooks';
import type { DecryptedItem } from '../workspace';
import { Icon, type IconName } from './Icon';
import { passwordStrength, StrengthBadge } from './StrengthMeter';
import { CardVisual, cardFromMeta, EntryIcon } from './CardVisual';
import { TotpCode } from './TotpCode';
import { fieldLabel, fmtDate, fmtDateTime, t, tp, typeLabel, type Key } from '../i18n';

interface Props {
  item: DecryptedItem;
  loadSecret: (purpose: RevealPurpose) => Promise<ItemSecret>;
  onEvent: (action: 'copy' | 'open', field: string) => void;
  onBack: () => void;
  onCopy: (text: string, label: string) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onMove?: () => void;
  favorite?: boolean;
  onFavorite?: () => void;
  onTag?: (tag: string) => void;
  where?: string;
  onOpenFolder?: () => void;
  notice?: ReactNode;
  headExtra?: ReactNode;
  onRotationOk?: () => void;
  pending?: PendingInfo | null;
  onCancelPending?: () => void;
}

export const FIELD_ICON: Record<string, IconName> = {
  url: 'globe',
  username: 'user',
  password: 'key',
  totp: 'clock',
  host: 'server',
  port: 'server',
  database: 'database',
  domain: 'globe',
  privateKey: 'terminal',
  cardholder: 'user',
  cardNumber: 'card',
  expiry: 'clock',
  cvv: 'key',
  pin: 'grid',
  bank: 'briefcase',
};

export const passkeyLabel = (p: PasskeyInfo) => [p.rpId, p.userName || p.displayName].filter(Boolean).join(' · ');

function monthsLeft(expiry: string, now = new Date()): number | null {
  const m = /^(\d{2})\/(\d{2})$/.exec(expiry.trim());
  if (!m) return null;
  return (2000 + Number(m[2]) - now.getFullYear()) * 12 + Number(m[1]) - (now.getMonth() + 1);
}

function ExpiryStatus({ value }: { value?: string }) {
  const months = value ? monthsLeft(value) : null;
  if (months === null) {
    return (
      <div className="card-status">
        <Icon name="clock" size={18} />
        <span>{t('card.noExpiry')}</span>
      </div>
    );
  }
  const state = months < 0 ? 'expired' : months <= 1 ? 'soon' : 'valid';
  const text =
    months < 0
      ? t('card.expired')
      : months === 0
        ? t('card.lastMonth')
        : months >= 12
          ? tp('card.validYears', Math.floor(months / 12))
          : tp('card.validMonths', months);
  return (
    <div className={`card-status ${state}`}>
      <Icon name={state === 'valid' ? 'check' : 'alert'} size={18} />
      <span>{text}</span>
    </div>
  );
}

function QuickCopy({ icon, label, hint, onClick }: { icon: IconName; label: string; hint?: string; onClick: () => void }) {
  return (
    <button type="button" className="quick-copy" onClick={onClick}>
      <span className="quick-copy-icon">
        <Icon name={icon} size={16} />
      </span>
      <span className="quick-copy-text">
        <span className="quick-copy-label">{label}</span>
        {hint && <span className="quick-copy-hint">{hint}</span>}
      </span>
      <Icon name="copy" size={15} />
    </button>
  );
}

function ExpiryBadge({ value }: { value: string }) {
  const state = expiryState(value);
  if (state !== 'expired' && state !== 'soon') return null;
  return <span className={`expiry-badge ${state}`}>{t(state === 'expired' ? 'card.expired' : 'card.expiresSoon')}</span>;
}

export function ItemDetails({ item, loadSecret, onEvent, onBack, onCopy, onEdit, onDelete, onMove, favorite, onFavorite, onTag, where, onOpenFolder, notice, headExtra, onRotationOk, pending, onCancelPending }: Props) {
  const [secret, setSecret] = useState<ItemSecret | null>(null);
  const [notesShown, setNotesShown] = useState(false);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const template = TEMPLATES[item.meta.type];
  const href = safeHttpUrl(itemUrl(item.meta));

  async function fetchSecret(purpose: RevealPurpose): Promise<ItemSecret | null> {
    try {
      const s = await loadSecret(purpose);
      setSecret(s);
      return s;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    }
  }

  async function copySecret(f: FieldDef) {
    const s = await fetchSecret({ action: 'copy', field: f.key });
    const v = s?.fields[f.key];
    if (v) onCopy(v, fieldLabel(f));
  }

  async function toggle(f: FieldDef) {
    if (shown.has(f.key)) {
      setShown((prev) => {
        const next = new Set(prev);
        next.delete(f.key);
        return next;
      });
      return;
    }
    if (!(await fetchSecret({ action: 'show', field: f.key }))) return;
    setShown((prev) => new Set(prev).add(f.key));
  }

  function copyPublic(f: FieldDef, v: string) {
    onCopy(v, fieldLabel(f));
    onEvent('copy', f.key);
  }

  function openSite(url: string) {
    onEvent('open', 'url');
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function showNotes() {
    if (await fetchSecret({ action: 'notes' })) setNotesShown(true);
  }

  const publicFields = template.fields.filter((f) => !f.secret && item.meta.fields[f.key]);
  const secretFields = template.fields.filter((f) => f.secret && (!item.meta.secretKeys || item.meta.secretKeys.includes(f.key)));
  const isCard = item.meta.type === 'card';
  const ordered = template.fields.filter((f) => (f.secret ? secretFields.includes(f) : publicFields.includes(f)) && !(isCard && f.key === 'cardNumber'));
  const numberField = secretFields.find((f) => f.key === 'cardNumber');
  const cvvField = secretFields.find((f) => f.key === 'cvv');
  const expiryField = publicFields.find((f) => f.key === 'expiry');
  const holderField = publicFields.find((f) => f.key === 'cardholder');
  const hasTotp = secretFields.some((f) => f.kind === 'totp');

  useEffect(() => {
    if (hasTotp) fetchSecret({ action: 'totp' });
  }, [hasTotp]);

  function renderPublic(f: FieldDef) {
    const v = item.meta.fields[f.key]!;
    const link = f.kind === 'url' ? safeHttpUrl(v) : null;
    return (
      <Row key={f.key} icon={FIELD_ICON[f.key] ?? 'note'} label={fieldLabel(f)} onClick={() => copyPublic(f, v)}>
        {link ? (
          <a
            className="value link-value"
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.stopPropagation();
              onEvent('open', f.key);
            }}
          >
            {v}
          </a>
        ) : (
          <span className="value">{v}</span>
        )}
        {f.kind === 'expiry' && <ExpiryBadge value={v} />}
        <RowAction icon="copy" label={t('common.copy')} onClick={() => copyPublic(f, v)} />
      </Row>
    );
  }

  function renderSecret(f: FieldDef) {
    const loaded = secret !== null;
    const v = secret?.fields[f.key];
    if (loaded && !v) return null;
    const isShown = shown.has(f.key);
    if (f.kind === 'totp') {
      return (
        <Row key={f.key} icon="clock" label={fieldLabel(f)}>
          {v ? (
            <TotpCode
              value={v}
              onCopy={(code) => {
                onCopy(code, t('set.tfaCode'));
                onEvent('copy', 'totp');
              }}
            />
          ) : (
            <span className="value muted mono">••• •••</span>
          )}
        </Row>
      );
    }
    return (
      <Row key={f.key} icon={FIELD_ICON[f.key] ?? 'key'} label={fieldLabel(f)} onClick={() => copySecret(f)}>
        <span className={`value mono${f.kind === 'textarea' && isShown ? ' pre' : ''}${isShown && v ? '' : ' masked'}`}>
          {isShown && v ? (f.kind === 'cardNumber' ? formatCardNumber(v) : v) : f.kind === 'code' ? '•'.repeat(4) : '•'.repeat(12)}
        </span>
        {f.kind === 'password' && <StrengthBadge level={v ? passwordStrength(v) : item.meta.strength?.[f.key]} />}
        <RowAction icon={isShown ? 'eyeOff' : 'eye'} label={isShown ? t('common.hide') : t('common.show')} onClick={() => toggle(f)} />
        <RowAction icon="copy" label={t('common.copy')} onClick={() => copySecret(f)} />
      </Row>
    );
  }

  return (
    <article className="detail">
      <header className="detail-head">
        <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
          <Icon name="back" />
        </button>
        <EntryIcon meta={item.meta} size="lg" />
        <div className="detail-title">
          <h2>{item.meta.name}</h2>
          <span>{where ? `${typeLabel(item.meta.type)} · ${where}` : typeLabel(item.meta.type)}</span>
        </div>
        {headExtra}
        <div className="detail-actions">
          {onFavorite && (
            <button
              className={`icon-btn fav-btn${favorite ? ' on' : ''}`}
              onClick={onFavorite}
              title={favorite ? t('fav.remove') : t('fav.add')}
              aria-label={favorite ? t('fav.remove') : t('fav.add')}
              aria-pressed={!!favorite}
            >
              <Icon name="star" filled={!!favorite} />
            </button>
          )}
          {onOpenFolder && (
            <button className="icon-btn" onClick={onOpenFolder} title={t('coll.openFolder')} aria-label={t('coll.openFolder')}>
              <Icon name="folderOpen" />
            </button>
          )}
          {onMove && (
            <button className="icon-btn" onClick={onMove} title={t('item.move')} aria-label={t('item.move')}>
              <Icon name="folderMove" />
            </button>
          )}
          {onDelete && (
            <button className="icon-btn danger" onClick={onDelete} title={t('common.delete')} aria-label={t('common.delete')}>
              <Icon name="trash" />
            </button>
          )}
          {href && (
            <button className="pill collapsible" onClick={() => openSite(href)} title={t('item.openSite')} aria-label={t('item.openSite')}>
              <Icon name="external" size={15} /> <span className="btn-label">{t('item.openSite')}</span>
            </button>
          )}
          {onEdit && (
            <button className="primary pill collapsible" onClick={onEdit} title={t('common.edit')} aria-label={t('common.edit')}>
              <Icon name="edit" size={15} /> <span className="btn-label">{t('common.edit')}</span>
            </button>
          )}
        </div>
      </header>

      <div className="detail-body">
        {pending && (
          <div className="callout pending-callout">
            <Icon name="clock" />
            <span>
              {t(`chg.pendingItem.${pending.kind}` as Key, { by: pending.mine ? t('chg.you') : (pending.by ?? '—') })}
            </span>
            {onCancelPending && (
              <button type="button" className="pill small" onClick={onCancelPending}>
                {t('chg.cancel')}
              </button>
            )}
          </div>
        )}
        {notice}
        {item.rotateAfter && (
          <div className="callout warn rotate-callout">
            <Icon name="alert" />
            <span>{t('item.rotateWarning')}</span>
            {onRotationOk && (
              <button type="button" className="pill small" onClick={onRotationOk}>
                <Icon name="check" size={14} /> {t('item.rotateOk')}
              </button>
            )}
          </div>
        )}

        {isCard && (
          <div className="card-layout">
            <CardVisual
              data={{ ...cardFromMeta(item.meta), number: shown.has('cardNumber') ? (secret?.fields.cardNumber ?? null) : null }}
              revealed={shown.has('cardNumber')}
              onToggle={numberField ? () => toggle(numberField) : undefined}
              onCopy={numberField ? () => copySecret(numberField) : undefined}
            />
            <div className="card-panel">
              <ExpiryStatus value={item.meta.fields.expiry} />
              <div className="card-quick">
                {numberField && (
                  <QuickCopy icon="card" label={t('card.copyNumber')} hint={item.meta.card ? `•••• ${item.meta.card.last4}` : undefined} onClick={() => copySecret(numberField)} />
                )}
                {cvvField && <QuickCopy icon="key" label={t('card.copyCvv')} onClick={() => copySecret(cvvField)} />}
                {expiryField && (
                  <QuickCopy icon="clock" label={t('card.copyExpiry')} hint={item.meta.fields.expiry} onClick={() => copyPublic(expiryField, item.meta.fields.expiry!)} />
                )}
                {holderField && (
                  <QuickCopy icon="user" label={t('card.copyHolder')} hint={item.meta.fields.cardholder} onClick={() => copyPublic(holderField, item.meta.fields.cardholder!)} />
                )}
              </div>
            </div>
          </div>
        )}

        {ordered.length > 0 && (
          <div className="group">
            {ordered.map((f) => (f.secret ? renderSecret(f) : renderPublic(f)))}
          </div>
        )}

        {!!item.meta.passkeys?.length && (
          <div className="group">
            {item.meta.passkeys.map((p) => (
              <Row key={p.id} icon="fingerprint" label="Passkey">
                <span className="value">
                  {passkeyLabel(p)}
                  <span className="note small passkey-note">{t('item.passkeyHint', { date: fmtDate(p.createdAt) })}</span>
                </span>
              </Row>
            ))}
          </div>
        )}

        {item.meta.hasNotes !== false && (
          <div className="group">
            <Row icon="note" label={t('item.notes')}>
              {notesShown && secret ? (
                <p className="value notes">{secret.notes || <span className="muted">{t('item.noNotes')}</span>}</p>
              ) : (
                <button className="link" onClick={showNotes}>
                  {t('item.showNotes')}
                </button>
            )}
          </Row>
        </div>
        )}

        {error && <p className="error">{error}</p>}

        {item.meta.tags && item.meta.tags.length > 0 && (
          <div className="group">
            <Row icon="tag" label={t('tags.title')}>
              <span className="tag-list">
                {item.meta.tags.map((tag) =>
                  onTag ? (
                    <button key={tag} type="button" className="tag-chip" onClick={() => onTag(tag)}>
                      #{tag}
                    </button>
                  ) : (
                    <span key={tag} className="tag-chip">
                      #{tag}
                    </span>
                  ),
                )}
              </span>
            </Row>
          </div>
        )}

        <div className="group meta-group">
          <Row icon="edit" label={t('item.updated')}>
            <span className="value">{fmtDateTime(item.updatedAt)}</span>
          </Row>
          <Row icon="clock" label={t('item.created')}>
            <span className="value">{fmtDateTime(item.createdAt)}</span>
          </Row>
        </div>
      </div>
    </article>
  );
}

export function Row({
  icon,
  label,
  badge,
  onClick,
  children,
}: {
  icon: IconName;
  label: string;
  badge?: ReactNode;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <div className={`row${onClick ? ' clickable' : ''}`} onClick={onClick}>
      <span className="row-icon">
        <Icon name={icon} />
      </span>
      <div className="row-main">
        <span className="row-label">
          {label}
          {badge}
        </span>
        <div className="row-value">{children}</div>
      </div>
    </div>
  );
}

function RowAction({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  const [done, setDone] = useState(false);
  const confirmable = icon === 'copy';
  return (
    <button
      className={`icon-btn row-action${done ? ' done' : ''}`}
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
        if (confirmable) {
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        }
      }}
    >
      <Icon name={done ? 'check' : icon} size={16} />
    </button>
  );
}
