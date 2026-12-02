import { useState } from 'react';
import { PRICING_URL } from '../config';
import { t } from '../i18n';
import { closePromoDialog, usePromo } from '../promo';
import type { Promo } from '../api';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

export const pricingWithPromo = (p: Promo) => `${PRICING_URL}?promo=${encodeURIComponent(p.code)}`;

export function PromoCard({ promo }: { promo: Promo }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(promo.code).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => {},
    );
  };
  return (
    <div className="promo-card">
      <div className="promo-ticket">
        <span className="promo-percent">−{promo.percent}%</span>
        <span className="promo-sub">{t('promo.off', { percent: promo.percent })}</span>
        <button type="button" className="promo-code mono" onClick={copy} title={t('promo.copy')}>
          {promo.code}
          <Icon name={copied ? 'check' : 'copy'} size={15} />
        </button>
      </div>
      <p className="note small">{promo.usedAt ? t('promo.used') : t('promo.once')}</p>
      {!promo.usedAt && (
        <div className="actions">
          <button type="button" className="pill" onClick={copy}>
            {copied ? t('promo.copied') : t('promo.copy')}
          </button>
          <button type="button" className="pill primary" onClick={() => window.open(pricingWithPromo(promo), '_blank', 'noopener')}>
            {t('promo.use')}
            <Icon name="external" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

export function PromoDialog() {
  const { dialog } = usePromo();
  if (!dialog) return null;
  if (dialog.kind === 'claiming') {
    return (
      <Dialog title={t('promo.title')} onClose={closePromoDialog}>
        <p className="note">{t('promo.claiming')}</p>
      </Dialog>
    );
  }
  if (dialog.kind === 'error') {
    return (
      <Dialog title={t('promo.title')} onClose={closePromoDialog}>
        <p className="callout warn">{dialog.message}</p>
      </Dialog>
    );
  }
  return (
    <Dialog title={t('promo.title')} onClose={closePromoDialog}>
      <p className="note">{dialog.kind === 'won' ? t('promo.won') : t('promo.existing')}</p>
      <PromoCard promo={dialog.promo} />
    </Dialog>
  );
}

export function PromoBadge() {
  const { promo } = usePromo();
  const [open, setOpen] = useState(false);
  if (!promo || promo.usedAt) return null;
  return (
    <>
      <button type="button" className="promo-badge" onClick={() => setOpen(true)}>
        <span aria-hidden="true">🎁</span>
        <span className="promo-badge-text">{t('promo.badge', { percent: promo.percent })}</span>
        <span className="promo-badge-code mono">{promo.code}</span>
      </button>
      {open && (
        <Dialog title={t('promo.title')} onClose={() => setOpen(false)}>
          <PromoCard promo={promo} />
        </Dialog>
      )}
    </>
  );
}
