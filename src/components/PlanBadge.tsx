import type { PlanInfo } from '../api';
import { PRICING_URL } from '../config';
import { t } from '../i18n';
import { Icon } from './Icon';

const LABEL = { free: 'Free', pro: 'Pro', agency: 'Agency' } as const;

export function PlanRow({ plan }: { plan: PlanInfo }) {
  return (
    <a className={`plan-row plan-${plan.plan}`} href={PRICING_URL} target="_blank" rel="noopener noreferrer" title={t('plan.open')}>
      <Icon name="star" size={13} />
      {LABEL[plan.plan]}
    </a>
  );
}

export function PlanTop({ plan }: { plan: PlanInfo }) {
  if (plan.plan !== 'free')
    return (
      <a className={`plan-top plan-${plan.plan}`} href={PRICING_URL} target="_blank" rel="noopener noreferrer" title={t('plan.open')}>
        <span className="plan-chip">{LABEL[plan.plan]}</span>
      </a>
    );
  return (
    <a className="plan-top plan-upgrade" href={PRICING_URL} target="_blank" rel="noopener noreferrer">
      <Icon name="star" size={13} />
      {t('plan.upgrade')}
    </a>
  );
}
