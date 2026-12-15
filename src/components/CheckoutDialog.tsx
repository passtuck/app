import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { t, useLocale } from '../i18n';
import type { Session } from '../session';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

type Totals = { total?: number };
type Message = { source?: string; event?: string; totals?: Totals; currency?: string };

export function CheckoutDialog({
  session,
  url,
  orgId,
  transactionId,
  title,
  doneText,
  onClose,
  onPaid,
}: {
  session: Session;
  url: string;
  orgId: string;
  transactionId: string;
  title: string;
  doneText: string;
  onClose: () => void;
  onPaid: () => void;
}) {
  const locale = useLocale();
  const [phase, setPhase] = useState<'loading' | 'paying' | 'confirming' | 'done' | 'pending' | 'failed'>('loading');
  const [total, setTotal] = useState<string | null>(null);
  const origin = useRef(new URL(url).origin);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const onMessage = (e: MessageEvent<Message>) => {
      if (e.origin !== origin.current || e.data?.source !== 'passtuck-checkout') return;
      const { event, totals, currency } = e.data;
      if ((event === 'loaded' || event === 'updated') && totals?.total !== undefined && currency) {
        setTotal(new Intl.NumberFormat(locale, { style: 'currency', currency }).format(totals.total));
      }
      if (event === 'loaded') setPhase((p) => (p === 'loading' ? 'paying' : p));
      if (event === 'error') setPhase('failed');
      if (event === 'completed') void confirm();
    };
    window.addEventListener('message', onMessage);
    return () => {
      alive.current = false;
      window.removeEventListener('message', onMessage);
    };
  }, []);

  async function confirm() {
    setPhase('confirming');
    for (let i = 0; i < 15 && alive.current; i++) {
      try {
        const r = await api.billingConfirm(session.token, orgId, transactionId);
        if (r.active) {
          setPhase('done');
          onPaid();
          return;
        }
      } catch {}
      await new Promise((res) => setTimeout(res, 2000));
    }
    if (alive.current) {
      setPhase('pending');
      onPaid();
    }
  }

  const finished = phase === 'done' || phase === 'pending';

  return (
    <Dialog title={t('co.title')} onClose={onClose} wide>
      <div className="co-dialog">
        {!finished && (
          <div className="co-head">
            <div>
              <span className="bill-label">{title}</span>
              {total && (
                <b>
                  {total}
                  <small>{t('co.withTax')}</small>
                </b>
              )}
            </div>
            <span className="co-secure">
              <Icon name="lock" size={14} />
              Paddle
            </span>
          </div>
        )}
        {finished ? (
          <div className="co-result">
            <span className="co-check">
              <Icon name="check" size={26} />
            </span>
            <h3>{t('co.done')}</h3>
            <p className="bill-note">{phase === 'done' ? doneText : t('co.pending')}</p>
            <button type="button" className="primary" onClick={onClose}>
              {t('co.close')}
            </button>
          </div>
        ) : phase === 'failed' ? (
          <p className="banner">{t('co.failed')}</p>
        ) : (
          <div className={`co-frame${phase === 'confirming' ? ' busy' : ''}`}>
            {phase === 'loading' && <p className="bill-note co-wait">{t('co.loading')}</p>}
            {phase === 'confirming' && <p className="bill-note co-wait">{t('co.confirming')}</p>}
            <iframe title={t('co.title')} src={url} allow="payment" />
          </div>
        )}
      </div>
    </Dialog>
  );
}
