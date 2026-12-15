import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, errorMessage, type BillingOrder, type OrgInfo, type PlanCatalog, type PlanTier, type Promo } from '../api';
import { fmtDate, t, useLocale, type Key } from '../i18n';
import type { Session } from '../session';
import { inTelegram } from '../telegram';
import { CheckoutDialog } from './CheckoutDialog';
import { confirmAction } from './Confirm';
import { Icon } from './Icon';

type PlanId = 'pro' | 'agency';
type Period = 'month' | 'year';

const usd = (uah: number, rate: number) => (uah > 0 ? Math.floor(uah / (rate > 0 ? rate : 45)) + 0.99 : 0);
const seatYear = (c: PlanCatalog) => (c.pro.month > 0 ? Math.round((c.pro.seatPrice * c.pro.year) / c.pro.month) : c.pro.seatPrice * 12);
const yearSaving = (tier: PlanTier) => (tier.month > 0 && tier.year > 0 ? Math.round((1 - tier.year / (tier.month * 12)) * 100) : 0);

function readQuery() {
  const q = new URLSearchParams(location.search);
  const plan = q.get('plan');
  const period = q.get('period');
  const promo = q.get('promo');
  return {
    plan: plan === 'pro' || plan === 'agency' ? (plan as PlanId) : null,
    period: period === 'month' || period === 'year' ? (period as Period) : null,
    promo: promo && /^[A-Za-z0-9-]{4,32}$/.test(promo) ? promo.toUpperCase() : null,
  };
}

function openExternal(url: string) {
  if (window.desktop || inTelegram) window.open(url, '_blank', 'noopener');
  else location.assign(url);
}

function features(tier: PlanTier): string[] {
  const l = tier.limits;
  return [
    l.members ? t('bill.f.members', { n: l.members }) : t('bill.f.membersAll'),
    l.totpItems ? t('bill.f.totp', { n: l.totpItems }) : t('bill.f.totpAll'),
    l.logDays ? t('bill.f.log', { n: l.logDays }) : t('bill.f.logAll'),
  ];
}

const isOwner = (o: OrgInfo) => o.role === 'owner' && o.status === 'active';

export function BillingView({
  session,
  orgs,
  currentOrgId,
  embedded = false,
  onBack,
  onFlash,
  onChanged,
}: {
  session: Session;
  orgs: OrgInfo[];
  currentOrgId: string | null;
  embedded?: boolean;
  onBack: () => void;
  onFlash: (text: string) => void;
  onChanged: () => void;
}) {
  const locale = useLocale();
  const query = useMemo(readQuery, []);
  const owned = orgs.filter(isOwner);
  const [orgId, setOrgId] = useState<string | null>(() => owned.find((o) => o.id === currentOrgId)?.id ?? owned[0]?.id ?? null);
  const [plan, setPlan] = useState<PlanId>(query.plan ?? 'pro');
  const [period, setPeriod] = useState<Period>(query.period ?? 'year');
  const [seats, setSeats] = useState(0);
  const [catalog, setCatalog] = useState<PlanCatalog | null>(null);
  const [promo, setPromo] = useState<Promo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState<'paddle' | 'gumroad'>('paddle');
  const [checkout, setCheckout] = useState<{ url: string; transactionId: string; orgId: string; title: string; doneText: string } | null>(null);

  const org = owned.find((o) => o.id === orgId) ?? null;
  const billing = org?.plan?.billing?.live ? org.plan.billing : null;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [c, p, cfg] = await Promise.all([api.plans(), api.promo(session.token), api.billingConfig().catch(() => null)]);
        if (alive && cfg) setProvider(cfg.provider === 'gumroad' ? 'gumroad' : 'paddle');
        let mine = p.promo;
        if (query.promo && (!mine || mine.code !== query.promo)) {
          mine = await api.activatePromo(session.token, query.promo).then((r) => r.promo, () => mine);
        }
        if (!alive) return;
        setCatalog(c);
        setPromo(mine && !mine.usedAt ? mine : null);
      } catch (e) {
        if (alive) setError(errorMessage(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [session.token, query.promo]);

  useEffect(() => {
    if (!org || !catalog) return;
    if (billing) {
      setPlan(billing.plan);
      setPeriod(billing.period);
      setSeats(billing.seats);
      return;
    }
    const included = catalog.pro.limits.members;
    const members = org.plan?.usage.members ?? 0;
    setSeats(included > 0 ? Math.max(0, members - included) : 0);
  }, [org?.id, catalog, billing?.plan, billing?.period, billing?.seats]);

  const inUsd = locale === 'en';
  const rate = catalog?.usdRate ?? 45;
  const uah = (n: number) => `${Math.round(n).toLocaleString(locale)} ₴`;
  const dollars = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const money = (uahAmount: number) => (inUsd ? dollars(usd(uahAmount, rate)) : uah(uahAmount));
  const wrap = (body: ReactNode) =>
    embedded ? (
      <div className="billing-embed">{body}</div>
    ) : (
      <div className="page billing-page">
        <Head onBack={onBack} />
        {body}
      </div>
    );

  const teams =
    orgs.length > 1 || owned.length === 0 ? (
      <div className="bill-teams" role="radiogroup" aria-label={t('bill.team')}>
        <span className="bill-label">{t('bill.team')}</span>
        <div className="bill-team-list">
          {orgs.map((o) => {
            const own = isOwner(o);
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={o.id === orgId}
                disabled={!own}
                className={`bill-team${o.id === orgId ? ' active' : ''}`}
                title={own ? undefined : t('bill.teamHint')}
                onClick={() => setOrgId(o.id)}
              >
                {o.name}
                {!own && <small>{t('bill.notOwner')}</small>}
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  if (owned.length === 0)
    return wrap(
      <>
        {teams}
        <div className="bill-empty">
          <Icon name="lock" size={22} />
          <p>{t('bill.ownerOnly')}</p>
        </div>
      </>,
    );

  const tier = catalog?.[plan];
  const base = tier ? (period === 'year' ? tier.year : tier.month) : 0;
  const seatUah = catalog ? (period === 'year' ? seatYear(catalog) : catalog.pro.seatPrice) : 0;
  const planDiscount = tier && tier.discount.percent > 0 && (!tier.discount.until || new Date(tier.discount.until) > new Date()) ? tier.discount.percent : 0;
  const promoPercent = promo && (!promo.plan || promo.plan === plan) ? promo.percent : 0;
  const percent = billing ? 0 : Math.max(planDiscount, promoPercent);
  const gumroad = provider === 'gumroad' && !billing;
  const extra = plan === 'pro' && !gumroad ? seats : 0;
  const totalUah = base - Math.round((base * percent) / 100) + extra * seatUah;
  const totalUsd = Math.round((usd(base, rate) * (1 - percent / 100) + extra * usd(seatUah, rate)) * 100) / 100;
  const discountText = inUsd ? dollars(Math.round(usd(base, rate) * percent) / 100) : uah(Math.round((base * percent) / 100));
  const totalText = inUsd ? dollars(totalUsd) : uah(totalUah);
  const perMonthText = period === 'year' ? (inUsd ? dollars(Math.round((totalUsd / 12) * 100) / 100) : uah(totalUah / 12)) : '';
  const saving = catalog ? yearSaving(catalog[plan]) : 0;
  const included = catalog?.pro.limits.members ?? 0;
  const members = org?.plan?.usage.members ?? 0;
  const unchanged = !!billing && billing.plan === plan && billing.period === period && billing.seats === extra;
  const planName = (id: PlanId) => (locale === 'uk' && catalog?.[id].name) || t(`plan.${id}` as Key);
  const order = (): BillingOrder | null => (org ? { orgId: org.id, plan, period, seats: extra, currency: inUsd ? 'USD' : '' } : null);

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

  const pay = () =>
    run(async () => {
      const o = order();
      if (!o || !org) return;
      const r = await api.billingCheckout(session.token, o);
      if (r.provider === 'gumroad' || !r.embedUrl || !r.transactionId) return openExternal(r.url);
      if (window.desktop) return openExternal(r.url);
      setCheckout({
        url: `${r.embedUrl}&lang=${locale}`,
        transactionId: r.transactionId,
        orgId: org.id,
        title: `${planName(plan)} · ${t(period === 'year' ? 'bill.yearShort' : 'bill.monthShort')}`,
        doneText: t('co.doneText', { plan: planName(plan), team: org.name }),
      });
    });

  const change = () =>
    run(async () => {
      const o = order();
      if (!o) return;
      const p = await api.billingPreview(session.token, o);
      const amount = Number(p.amount) / 100;
      const sum = new Intl.NumberFormat(locale, { style: 'currency', currency: p.currency || 'USD' }).format(amount);
      const ok = await confirmAction(amount > 0 ? t('bill.changeCharge', { sum }) : t('bill.changeFree'), {
        title: t('bill.changeTitle'),
        confirmLabel: t('bill.changeConfirm'),
      });
      if (!ok) return;
      await api.billingChange(session.token, o);
      onFlash(t('bill.changed'));
      onChanged();
    });

  const cancel = () =>
    run(async () => {
      if (!org || !billing) return;
      const ok = await confirmAction(t('bill.cancelText', { date: billing.nextBilledAt ? fmtDate(billing.nextBilledAt) : '—' }), {
        title: t('bill.cancelTitle'),
        confirmLabel: t('bill.cancel'),
        danger: true,
      });
      if (!ok) return;
      await api.billingCancel(session.token, org.id);
      onFlash(t('bill.cancelDone'));
      onChanged();
    });

  const resume = () =>
    run(async () => {
      if (!org) return;
      await api.billingResume(session.token, org.id);
      onFlash(t('bill.resumeDone'));
      onChanged();
    });

  const portal = () =>
    run(async () => {
      if (!org) return;
      openExternal((await api.billingPortal(session.token, org.id)).url);
    });

  return wrap(
    <>
      {error && <p className="banner">{error}</p>}
      {teams}

      {billing && (
        <section className="bill-current">
          <div className="bill-current-main">
            <span className="bill-label">{t('bill.current')}</span>
            <b>
              {planName(billing.plan)} · {t(billing.period === 'year' ? 'bill.yearly' : 'bill.monthly')}
              {billing.seats > 0 && <> · {t('bill.seatsN', { n: billing.seats })}</>}
            </b>
            {billing.status === 'past_due' ? (
              <span className="bill-note warn">{t('bill.pastDue')}</span>
            ) : billing.cancelAt ? (
              <span className="bill-note warn">{t('bill.cancelAt', { date: fmtDate(billing.cancelAt) })}</span>
            ) : (
              billing.nextBilledAt && <span className="bill-note">{t('bill.nextAt', { date: fmtDate(billing.nextBilledAt) })}</span>
            )}
          </div>
          <div className="bill-current-actions">
            <button type="button" className="pill" disabled={busy} onClick={() => void portal()}>
              <Icon name="card" size={16} /> {t('bill.cards')}
            </button>
            {billing.cancelAt ? (
              <button type="button" className="pill primary" disabled={busy} onClick={() => void resume()}>
                {t('bill.resume')}
              </button>
            ) : (
              <button type="button" className="pill bill-cancel" disabled={busy} onClick={() => void cancel()}>
                {t('bill.cancel')}
              </button>
            )}
          </div>
        </section>
      )}

      <div className="bill-layout">
        <div className="bill-main">
          <div className="bill-step">
            <div className="bill-step-head">
              <span className="bill-label">{billing ? t('bill.changeHead') : t('bill.choose')}</span>
              <div className="bill-period" role="radiogroup" aria-label={t('bill.period')}>
                {(['month', 'year'] as Period[]).map((p) => (
                  <button key={p} type="button" role="radio" aria-checked={period === p} className={period === p ? 'active' : ''} onClick={() => setPeriod(p)}>
                    {t(p === 'year' ? 'bill.yearly' : 'bill.monthly')}
                    {p === 'year' && saving > 0 && <span className="bill-save">−{saving}%</span>}
                  </button>
                ))}
              </div>
            </div>
            <div className="bill-plans" role="radiogroup" aria-label={t('bill.plan')}>
              {(['pro', 'agency'] as PlanId[]).map((id) => {
                const tr = catalog?.[id];
                const monthly = tr ? (period === 'year' ? (inUsd ? usd(tr.year, rate) / 12 : tr.year / 12) : inUsd ? usd(tr.month, rate) : tr.month) : 0;
                return (
                  <button key={id} type="button" role="radio" aria-checked={plan === id} className={`bill-plan${plan === id ? ' active' : ''}`} onClick={() => setPlan(id)}>
                    <span className="bill-plan-top">
                      <b>{planName(id)}</b>
                      {billing?.plan === id ? <span className="bill-tag">{t('bill.yours')}</span> : <span className="bill-radio" aria-hidden="true" />}
                    </span>
                    <span className="bill-plan-price">
                      {tr ? (inUsd ? dollars(Math.round(monthly * 100) / 100) : uah(monthly)) : '—'}
                      <small>{t('bill.per.month')}</small>
                    </span>
                    <span className="bill-plan-bill">{tr ? (period === 'year' ? t('bill.billedYear', { sum: money(tr.year) }) : t('bill.billedMonth')) : ''}</span>
                    {tr && (
                      <ul>
                        {features(tr).map((f) => (
                          <li key={f}>
                            <Icon name="check" size={14} />
                            {f}
                          </li>
                        ))}
                      </ul>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {plan === 'pro' && included > 0 && !gumroad && (
            <div className="bill-step bill-seats">
              <div>
                <span className="bill-label">{t('bill.extraSeats')}</span>
                <p className="bill-note">{t('bill.seatsHint', { included, price: money(seatUah), members })}</p>
              </div>
              <div className="bill-stepper">
                <button type="button" aria-label={t('bill.fewer')} disabled={seats <= 0} onClick={() => setSeats((n) => Math.max(0, n - 1))}>
                  <Icon name="minus" size={16} />
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={seats}
                  aria-label={t('bill.extraSeats')}
                  onChange={(e) => setSeats(Math.min(1000, Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 0))))}
                />
                <button type="button" aria-label={t('bill.more')} disabled={seats >= 1000} onClick={() => setSeats((n) => Math.min(1000, n + 1))}>
                  <Icon name="plus" size={16} />
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="bill-summary" aria-live="polite">
          <span className="bill-label">{t('bill.summary')}</span>
          <dl>
            <div>
              <dt>
                {tier ? planName(plan) : ''} · {t(period === 'year' ? 'bill.yearShort' : 'bill.monthShort')}
              </dt>
              <dd>{money(base)}</dd>
            </div>
            {extra > 0 && (
              <div>
                <dt>{t('bill.sum.seats', { n: extra })}</dt>
                <dd>{inUsd ? dollars(Math.round(extra * usd(seatUah, rate) * 100) / 100) : uah(extra * seatUah)}</dd>
              </div>
            )}
            {percent > 0 && (
              <div className="bill-discount">
                <dt>{promoPercent >= planDiscount && promo ? t('bill.promo', { code: promo.code, p: percent }) : t('bill.discount', { p: percent })}</dt>
                <dd>−{discountText}</dd>
              </div>
            )}
          </dl>
          <div className="bill-total">
            <span>{t(period === 'year' ? 'bill.perYear' : 'bill.perMonth')}</span>
            <b>{catalog ? totalText : '—'}</b>
          </div>
          {catalog && (
            <p className="bill-note">
              {perMonthText && t('bill.eqMonth', { sum: perMonthText })}
              {perMonthText && !inUsd && ' · '}
              {!inUsd && t('bill.orUsd', { sum: dollars(totalUsd) })}
            </p>
          )}
          {planDiscount > 0 && promoPercent > 0 && <p className="bill-note">{t('bill.noStack')}</p>}
          {billing ? (
            <button type="button" className="primary bill-pay" disabled={busy || !catalog || unchanged} onClick={() => void change()}>
              {unchanged ? t('bill.sameAsNow') : t('bill.changeApply')}
            </button>
          ) : (
            <button type="button" className="primary bill-pay" disabled={busy || !catalog || !org} onClick={() => void pay()}>
              {t('bill.pay')}
              <Icon name="arrowRight" size={16} />
            </button>
          )}
          <p className="bill-secure">
            <Icon name="lock" size={14} />
            {t(gumroad ? 'bill.secureGumroad' : 'bill.secure')}
          </p>
          <p className="bill-fine">{gumroad ? t('bill.gumroad', { team: org?.name ?? '' }) : t('bill.paddle')}</p>
        </aside>
      </div>

      {checkout && (
        <CheckoutDialog
          session={session}
          url={checkout.url}
          orgId={checkout.orgId}
          transactionId={checkout.transactionId}
          title={checkout.title}
          doneText={checkout.doneText}
          onClose={() => setCheckout(null)}
          onPaid={onChanged}
        />
      )}
    </>,
  );
}

function Head({ onBack }: { onBack: () => void }) {
  return (
    <header className="page-head">
      <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
        <Icon name="back" />
      </button>
      <div>
        <h1>{t('bill.title')}</h1>
        <p className="note">{t('bill.subtitle')}</p>
      </div>
    </header>
  );
}
