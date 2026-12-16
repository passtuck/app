import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { t } from '../i18n';
import { SecretSheet } from './SecretSheet';
import { SkeletonRows } from './Skeleton';

export function TwoFactorSetup({ token, email = '', onEnabled, autoStart = false }: { token: string; email?: string; onEnabled: () => void; autoStart?: boolean }) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const start = () =>
    run(async () => {
      const r = await api.setup2fa(token);
      setSetup({ qr: r.qr, secret: r.secret });
    });

  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    start();
  }, []);

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      const r = await api.enable2fa(token, code);
      setCodes(r.backupCodes);
    });
  };

  if (codes) {
    return (
      <div className="stack">
        <p className="callout ok">{t('bc.enabledTitle')}</p>
        <p className="note">{t('bc.intro')}</p>
        <SecretSheet kind="codes" values={codes} email={email} doneLabel={t('common.done')} onDone={onEnabled} />
      </div>
    );
  }

  if (!setup && autoStart) return error ? <p className="error">{error}</p> : <SkeletonRows count={2} compact />;

  if (!setup) {
    return (
      <div className="stack">
        <p className="note">
          {t('tfa.intro')}
        </p>
        <button className="primary" onClick={start} disabled={busy}>
          {t('tfa.setup')}
        </button>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={confirm} className="stack totp-setup">
      <p className="note">{t('tfa.step1')}</p>
      <img src={setup.qr} alt={t('tfa.qrAlt')} width={220} height={220} />
      <p className="note">
        {t('tfa.manual')} <code className="secret">{setup.secret}</code>
      </p>
      <label>
        {t('tfa.step2')}
        <input
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          placeholder="123456"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      <button className="primary" type="submit" disabled={busy}>
        {t('common.confirm')}
      </button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
