import { detectBrand, expiryState, formatCardNumber, itemUrl, maskedCardNumber, type CardBrand, type ItemMeta } from '../core/index.js';
import { t } from '../i18n';
import { Icon } from './Icon';
import { SiteIcon } from './SiteIcon';

export function BrandMark({ brand, small = false }: { brand: CardBrand; small?: boolean }) {
  const h = small ? 10 : 26;
  switch (brand) {
    case 'visa':
      return (
        <svg className="brand-mark-svg" height={h} viewBox="0 0 64 22" aria-label="Visa">
          <text x="0" y="19" fontFamily="Arial Black, Arial, sans-serif" fontSize="22" fontStyle="italic" fontWeight="900" fill="currentColor" letterSpacing="-1">
            VISA
          </text>
        </svg>
      );
    case 'mastercard':
    case 'maestro':
      return (
        <svg className="brand-mark-svg" height={h} viewBox="0 0 40 26" aria-label={brand === 'maestro' ? 'Maestro' : 'Mastercard'}>
          <circle cx="13" cy="13" r="12" fill={brand === 'maestro' ? '#0099df' : '#eb001b'} />
          <circle cx="27" cy="13" r="12" fill={brand === 'maestro' ? '#ed0006' : '#f79e1b'} fillOpacity="0.92" />
          <path d="M20 3.6a12 12 0 0 1 0 18.8 12 12 0 0 1 0-18.8Z" fill={brand === 'maestro' ? '#6c6bbd' : '#ff5f00'} />
        </svg>
      );
    case 'amex':
      return (
        <svg className="brand-mark-svg" height={h} viewBox="0 0 54 22" aria-label="American Express">
          <rect width="54" height="22" rx="3" fill="#fff" fillOpacity="0.92" />
          <text x="27" y="16" textAnchor="middle" fontFamily="Arial Black, Arial, sans-serif" fontSize="13" fontWeight="900" fill="#0b6b8a">
            AMEX
          </text>
        </svg>
      );
    case 'other':
      return null;
    default: {
      const label = { unionpay: 'UnionPay', jcb: 'JCB', discover: 'Discover', prostir: 'ПРОСТІР' }[brand];
      return (
        <span className="brand-mark-text" style={{ fontSize: small ? 7 : 14 }}>
          {label}
        </span>
      );
    }
  }
}

function Chip() {
  return (
    <svg className="card-chip" width="42" height="32" viewBox="0 0 42 32" aria-hidden="true">
      <defs>
        <linearGradient id="chip-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6e3a1" />
          <stop offset="0.5" stopColor="#d4ac4f" />
          <stop offset="1" stopColor="#f1d68a" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="41" height="31" rx="6" fill="url(#chip-gold)" stroke="#b8913a" strokeOpacity="0.6" />
      <path d="M14 0.5v31M28 0.5v31M0.5 11h13.5M28 11h13.5M0.5 21h13.5M28 21h13.5M14 16h14" stroke="#9a7428" strokeOpacity="0.55" fill="none" />
    </svg>
  );
}

function Contactless() {
  return (
    <svg className="card-contactless" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8.5 7.5a6 6 0 0 1 0 9M12 5a9.5 9.5 0 0 1 0 14M15.5 2.5a13 13 0 0 1 0 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export interface CardData {
  cardholder?: string;
  number?: string | null;
  expiry?: string;
  bank?: string;
  brand?: CardBrand;
  last4?: string;
  name?: string;
}

export function cardFromMeta(meta: ItemMeta): CardData {
  return {
    cardholder: meta.fields.cardholder,
    expiry: meta.fields.expiry,
    bank: meta.fields.bank,
    brand: (meta.card?.brand as CardBrand | undefined) ?? 'other',
    last4: meta.card?.last4,
    name: meta.name,
  };
}

export function CardVisual({ data, onToggle, onCopy, revealed = false }: { data: CardData; onToggle?: () => void; onCopy?: () => void; revealed?: boolean }) {
  const brand = data.number ? detectBrand(data.number) : (data.brand ?? 'other');
  const number = data.number
    ? formatCardNumber(data.number)
    : data.last4
      ? maskedCardNumber(data.last4, brand)
      : '•••• •••• •••• ••••';
  const state = data.expiry ? expiryState(data.expiry) : null;
  return (
    <div className={`card-visual brand-${brand}`}>
      <div className="card-shine" aria-hidden="true" />
      <div className="card-top">
        <span className="card-bank">{data.bank || data.name || t('type.card')}</span>
        <BrandMark brand={brand} />
      </div>
      <div className="card-middle">
        <Chip />
        <Contactless />
      </div>
      <div className="card-number-row">
        <span className={`card-number${revealed || data.number ? ' revealed' : ''}`}>{number}</span>
        {onToggle && (
          <button
            type="button"
            className="card-eye"
            onClick={onToggle}
            title={revealed ? t('common.hide') : t('common.show')}
            aria-label={revealed ? t('common.hide') : t('common.show')}
          >
            <Icon name={revealed ? 'eyeOff' : 'eye'} size={16} />
          </button>
        )}
        {onCopy && (
          <button type="button" className="card-eye" onClick={onCopy} title={t('card.copyNumber')} aria-label={t('card.copyNumber')}>
            <Icon name="copy" size={15} />
          </button>
        )}
      </div>
      <div className="card-bottom">
        <div className="card-holder">
          <span className="card-label">{t('card.holder')}</span>
          <span className="card-value">{data.cardholder?.toUpperCase() || '—'}</span>
        </div>
        <div className={`card-expiry${state ? ` ${state}` : ''}`}>
          <span className="card-label">{t('card.validThru')}</span>
          <span className="card-value">{data.expiry || 'MM/YY'}</span>
        </div>
      </div>
    </div>
  );
}

export function CardMini({ brand, size = 'md' }: { brand: CardBrand; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`card-mini size-${size} brand-${brand}`} aria-hidden="true">
      {brand === 'other' ? <Icon name="card" size={size === 'sm' ? 11 : size === 'lg' ? 22 : 16} /> : <BrandMark brand={brand} small />}
    </span>
  );
}

export function EntryIcon({ meta, size = 'md', debounceMs }: { meta: ItemMeta; size?: 'sm' | 'md' | 'lg'; debounceMs?: number }) {
  if (meta.type === 'card') return <CardMini brand={(meta.card?.brand as CardBrand | undefined) ?? 'other'} size={size} />;
  return <SiteIcon name={meta.name || '?'} url={itemUrl(meta)} size={size} debounceMs={debounceMs} />;
}

