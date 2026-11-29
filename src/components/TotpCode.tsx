import { parseTotp, totpCode, totpRemaining } from '../core/index.js';
import { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';

export function TotpCode({ value, onCopy }: { value: string; onCopy: (code: string) => void }) {
  const params = useMemo(() => parseTotp(value), [value]);
  const [code, setCode] = useState<string | null>(null);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!params) return;
    let alive = true;
    const tick = async () => {
      const c = await totpCode(params);
      if (!alive) return;
      setCode(c);
      setLeft(totpRemaining(params));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [params]);

  if (!params) return <span className="value muted">{t('totp.invalid')}</span>;
  return (
    <span className="totp" onClick={() => code && onCopy(code)}>
      <span className="totp-code mono">{code ? `${code.slice(0, code.length / 2)} ${code.slice(code.length / 2)}` : '••• •••'}</span>
      <span className={`totp-timer${left <= 5 ? ' low' : ''}`}>{left}</span>
    </span>
  );
}
