import { useState, type FormEvent } from 'react';
import { normalizeSecretKey } from '../core/index.js';
import { t } from '../i18n';
import { AuthScenery } from './AuthScenery';
import { Icon } from './Icon';
import { LanguagePicker } from './LanguagePicker';

export function SecretKeyStep({
  reason,
  email,
  busy,
  error,
  onKey,
  onWithoutKey,
  onRecover,
  onBack,
}: {
  reason: 'required' | 'off';
  email: string;
  busy: string | null;
  error: string | null;
  onKey: (key: string) => void;
  onWithoutKey: () => void;
  onRecover: () => void;
  onBack: () => void;
}) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const [lost, setLost] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (reason === 'off') return onWithoutKey();
    if (!normalizeSecretKey(text)) return setBad(t('sk.badFormat'));
    setBad(null);
    onKey(text);
  }

  const looksLikeRecovery = !!error && !/^\s*sk/i.test(text);

  return (
    <main className="auth">
      <AuthScenery />
      <form className="card auth-card" onSubmit={submit}>
        <LanguagePicker />
        <div className="auth-brand">
          <span className="auth-step-icon">
            <Icon name={reason === 'off' ? 'help' : 'key'} size={22} />
          </span>
          <h1>{reason === 'off' ? t('sk.offTitle') : t('sk.newTitle')}</h1>
          <p>{reason === 'off' ? t('sk.offText', { email }) : t('sk.newText')}</p>
        </div>
        {reason === 'required' && (
          <>
            <label>
              {t('sk.title')}
              <textarea
                className="sk-input"
                rows={2}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }}
                autoFocus
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                required
                maxLength={80}
                placeholder="SK-XXXX-XXXX-…"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setBad(null);
                }}
              />
            </label>
            <div className="sk-where">
              <b>{t('sk.where')}</b>
              <ul>
                <li>{t('sk.whereDevice')}</li>
                <li>{t('sk.whereFile')}</li>
              </ul>
            </div>
          </>
        )}
        {(bad ?? error) && <p className="error" role="alert">{bad ?? (looksLikeRecovery ? t('sk.isRecovery') : error)}</p>}
        <button className="primary" type="submit" disabled={busy !== null}>
          {busy ?? (reason === 'off' ? t('sk.offContinue') : t('common.continue'))}
        </button>
        {reason === 'required' && !lost && (
          <button type="button" className="link auth-switch" onClick={() => setLost(true)}>
            {t('sk.lost')}
          </button>
        )}
        {lost && (
          <div className="callout sk-lost">
            <span>{t('sk.lostText')}</span>
            <button type="button" className="pill small" onClick={onRecover}>
              {t('sk.useRecovery')}
            </button>
          </div>
        )}
        <button type="button" className="link auth-switch" onClick={onBack}>
          {t('common.back')}
        </button>
      </form>
    </main>
  );
}
