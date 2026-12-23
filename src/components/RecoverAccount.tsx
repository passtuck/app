import { createRecoveryKit, isRecoveryKey, openRecovery, protectUserKey, recoveryAuthFor, secretKeyId } from '../core/index.js';
import { useState, type FormEvent } from 'react';
import { api, errorMessage, UserError } from '../api';
import { MIN_MASTER_PASSWORD } from '../config';
import { t } from '../i18n';
import { storeSecretKey } from '../persist';
import { keyForRecovery, SecretKeyNeeded } from '../secretKey';
import { normalizeEmail } from '../session';
import { AuthScenery } from './AuthScenery';
import { Icon } from './Icon';
import { LanguagePicker } from './LanguagePicker';
import { SecretSheet } from './SecretSheet';
import { StrengthMeter } from './StrengthMeter';

export function RecoverAccount({ initialEmail, onDone, onCancel }: { initialEmail: string; onDone: (email: string) => void; onCancel: () => void }) {
  const [step, setStep] = useState<'key' | 'password' | 'saved'>('key');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [started, setStarted] = useState<Awaited<ReturnType<typeof api.recoverStart>> | null>(null);
  const [askWithout, setAskWithout] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function checkKey(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isRecoveryKey(code)) return setError(t('rec.badFormat'));
    setBusy(t('rec.checking'));
    try {
      const r = await api.recoverStart({ email: normalizeEmail(email), recoveryAuth: await recoveryAuthFor(code) });
      (await openRecovery(code, r.recoveryKey)).fill(0);
      setStarted(r);
      setStep('password');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function reset(e: FormEvent, withoutKey = false) {
    e.preventDefault();
    setError(null);
    try {
      if (password.length < MIN_MASTER_PASSWORD) throw new UserError(t('auth.tooShort', { min: MIN_MASTER_PASSWORD }));
      if (password !== confirm) throw new UserError(t('auth.mismatch'));
      setBusy(t('rec.saving'));
      const raw = await openRecovery(code, started!.recoveryKey);
      try {
        const target = normalizeEmail(email);
        const kept = await keyForRecovery(target, raw, started!, withoutKey);
        if (kept) storeSecretKey(target, kept);
        const next = await protectUserKey(password, raw, undefined, kept);
        const kit = await createRecoveryKit(raw);
        await api.recoverComplete({
          email: normalizeEmail(email),
          recoveryAuth: await recoveryAuthFor(code),
          ...next,
          newRecoveryAuth: kit.recoveryAuth,
          newRecoveryKey: kit.recoveryKey,
          ...(kept ? { secretKeyId: await secretKeyId(kept) } : {}),
        });
        storeSecretKey(normalizeEmail(email), kept);
        setNewCode(kit.code);
        setStep('saved');
      } finally {
        raw.fill(0);
      }
    } catch (err) {
      if (err instanceof SecretKeyNeeded) return setAskWithout(true);
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const head = (title: string, text: string) => (
    <div className="auth-brand">
      <span className="auth-step-icon">
        <Icon name={step === 'saved' ? 'check' : 'key'} size={22} />
      </span>
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );

  if (step === 'saved' && newCode) {
    return (
      <main className="auth">
        <AuthScenery />
        <div className="card auth-card">
          <LanguagePicker />
          {head(t('rec.doneTitle'), t('rec.doneText'))}
          <SecretSheet kind="key" values={[newCode]} email={normalizeEmail(email)} doneLabel={t('rec.toLogin')} onDone={() => onDone(normalizeEmail(email))} />
        </div>
      </main>
    );
  }

  if (step === 'password') {
    return (
      <main className="auth">
        <AuthScenery />
        <form className="card auth-card" onSubmit={(e) => reset(e, askWithout)}>
          <LanguagePicker />
          {head(t('rec.newTitle'), t('rec.newText'))}
          <label>
            {t('set.pwNew')}
            <input type="password" autoComplete="new-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <StrengthMeter value={password} />
          <label>
            {t('auth.repeatPassword')}
            <input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
          <p className="note small">{t('rec.newNote')}</p>
          {askWithout && <p className="callout warn" role="alert">{t('sk.recoverWithout')}</p>}
          {error && <p className="error">{error}</p>}
          <button className="primary" type="submit" disabled={busy !== null}>
            {busy ?? (askWithout ? t('sk.recoverContinue') : t('rec.save'))}
          </button>
          <button type="button" className="link auth-switch" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="auth">
      <AuthScenery />
      <form className="card auth-card" onSubmit={checkKey}>
        <LanguagePicker />
        {head(t('rec.title'), t('rec.text'))}
        <label>
          {t('auth.email')}
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus={!initialEmail} />
        </label>
        <label>
          {t('rk.title')}
          <input
            className="mono recovery-input"
            autoComplete="off"
            spellCheck={false}
            required
            autoFocus={!!initialEmail}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit" disabled={busy !== null || !code.trim()}>
          {busy ?? t('rec.next')}
        </button>
        <p className="note small">{t('rec.noKey')}</p>
        <button type="button" className="link auth-switch" onClick={onCancel}>
          {t('rec.back')}
        </button>
      </form>
    </main>
  );
}
