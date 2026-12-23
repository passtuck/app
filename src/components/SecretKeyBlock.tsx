import { Fragment, type FormEvent, useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { api, apiBase, errorMessage } from '../api';
import { APP_NAME } from '../config';
import { copySecret } from '../hooks';
import { fmtDateTime, t } from '../i18n';
import { disableSecretKey, enableSecretKey, prepareSecretKey, revealSecretKey, secretKeyLink, type PreparedSecretKey } from '../secretKey';
import type { Session } from '../session';
import { requestSecurityTab } from '../tour';
import { PasswordConfirm, useMe } from './AccountSecurity';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { downloadText } from './SecretSheet';

const FIRST_DESKTOP = [1, 0, 3];

function outdatedDesktop(ua: string | null): boolean {
  const m = /Passtuck\/(\d+)\.(\d+)\.(\d+)/i.exec(ua ?? '');
  if (!m) return false;
  for (let i = 0; i < 3; i++) {
    const d = Number(m[i + 1]) - FIRST_DESKTOP[i]!;
    if (d !== 0) return d < 0;
  }
  return false;
}

function sheetText(email: string, key: string): string {
  return [t('sk.fileTitle', { app: APP_NAME }), `${t('rk.fileAccount')}: ${email}`, `${t('rk.fileCreated')}: ${fmtDateTime(new Date().toISOString())}`, '', key, '', t('sk.fileHint'), ''].join('\n');
}

function printSheet(text: string) {
  const frame = document.createElement('iframe');
  frame.className = 'print-frame';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.title = t('sk.fileTitle', { app: APP_NAME });
  const pre = doc.createElement('pre');
  pre.textContent = text;
  pre.style.cssText = 'font:16px/1.7 monospace;white-space:pre-wrap;margin:32px';
  doc.body.appendChild(pre);
  const win = frame.contentWindow!;
  win.addEventListener('afterprint', () => frame.remove());
  win.focus();
  win.print();
  setTimeout(() => frame.remove(), 60_000);
}

function KeyCard({ email, value, onSaved }: { email: string; value: string; onSaved?: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = sheetText(email, value);
  return (
    <>
      <div className="secret-key sk-key">
        <code>
          {value.split('-').map((group, i) => (
            <Fragment key={i}>
              {i > 0 && <wbr />}
              <span>{i > 0 ? `-${group}` : group}</span>
            </Fragment>
          ))}
        </code>
      </div>
      <div className="secret-actions">
        <button
          type="button"
          className="pill"
          onClick={() => {
            downloadText(`${APP_NAME.toLowerCase()}-secret-key.txt`, text);
            onSaved?.();
          }}
        >
          <Icon name="download" size={15} /> {t('sk.download')}
        </button>
        <button
          type="button"
          className="pill"
          onClick={() => {
            printSheet(text);
            onSaved?.();
          }}
        >
          <Icon name="note" size={15} /> {t('sk.print')}
        </button>
        <button
          type="button"
          className="pill"
          onClick={() => {
            copySecret(value)
              .then(() => {
                setCopied(true);
                onSaved?.();
                setTimeout(() => setCopied(false), 2000);
              })
              .catch(() => {});
          }}
        >
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? t('rk.copied') : t('common.copy')}
        </button>
      </div>
    </>
  );
}

function KeyQr({ email, value }: { email: string; value: string }) {
  const src = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(secretKeyLink(apiBase() || location.origin, email, value));
    qr.make();
    return qr.createDataURL(5, 20);
  }, [email, value]);
  return (
    <figure className="sk-qr">
      <img src={src} width={196} height={196} alt={t('sk.qrAlt')} />
      <figcaption className="gh-note">{t('sk.qrHint')}</figcaption>
    </figure>
  );
}

export function TwoKeys() {
  return (
    <dl className="sk-two">
      <div>
        <dt>{t('sk.title')}</dt>
        <dd>{t('sk.twoSecret')}</dd>
      </div>
      <div>
        <dt>{t('rk.title')}</dt>
        <dd>{t('sk.twoRecovery')}</dd>
      </div>
    </dl>
  );
}

function EnableDialog({ session, onClose, onEnabled }: { session: Session; onClose: () => void; onEnabled: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [password, setPassword] = useState('');
  const [prepared, setPrepared] = useState<PreparedSecretKey | null>(null);
  const [tail, setTail] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oldApp, setOldApp] = useState(false);

  useEffect(() => {
    api
      .sessions(session.token)
      .then((list) => setOldApp(list.some((s) => outdatedDesktop(s.userAgent))))
      .catch(() => {});
  }, [session.token]);

  async function prepare(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setPrepared(await prepareSecretKey(session, password));
      setPassword('');
      setStep(2);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function finish(e: FormEvent) {
    e.preventDefault();
    if (tail.toUpperCase() !== prepared!.key.slice(-4)) return setError(t('sk.tailWrong'));
    setBusy(true);
    setError(null);
    try {
      await enableSecretKey(session, prepared!);
      onEnabled();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={t('sk.enableTitle')} onClose={busy ? () => {} : onClose}>
      <p className="gh-note">{t('sk.step', { n: step })}</p>
      {step === 1 && (
        <form className="stack" onSubmit={prepare}>
          <p className="note">{t('sk.step1')}</p>
          <TwoKeys />
          <p className="callout warn">{t('sk.warning')}</p>
          {oldApp && <p className="callout warn">{t('sk.oldDesktop')}</p>}
          <label>
            {t('auth.masterPassword')}
            <input type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button type="button" className="pill" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </button>
            <button className="pill primary" type="submit" disabled={busy || !password}>
              {busy ? t('common.loading') : t('common.continue')}
            </button>
          </div>
        </form>
      )}
      {step === 2 && prepared && (
        <div className="stack">
          <p className="note">{t('sk.step2')}</p>
          <KeyCard email={session.email} value={prepared.key} onSaved={() => setSaved(true)} />
          <label className="secret-confirm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
            <span>{t('sk.savedCheck')}</span>
          </label>
          <div className="actions">
            <button type="button" className="pill" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="pill primary" disabled={!saved} onClick={() => setStep(3)}>
              {t('common.continue')}
            </button>
          </div>
        </div>
      )}
      {step === 3 && prepared && (
        <form className="stack" onSubmit={finish}>
          <p className="note">{t('sk.step3')}</p>
          <input
            className="otp-input"
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={4}
            required
            placeholder="••••"
            aria-label={t('sk.tail')}
            value={tail}
            onChange={(e) => {
              setTail(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
              setError(null);
            }}
          />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button
              type="button"
              className="pill"
              disabled={busy}
              onClick={() => {
                setError(null);
                setTail('');
                setStep(2);
              }}
            >
              {t('common.back')}
            </button>
            <button className="pill primary" type="submit" disabled={busy || tail.length !== 4}>
              {busy ? t('common.loading') : t('sk.enable')}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function SecretKeyBlock({ session }: { session: Session }) {
  const [me, setMe] = useMe(session);
  const [mode, setMode] = useState<'idle' | 'enable' | 'reveal' | 'show' | 'disable'>('idle');
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (!me || me.secretKeyOffered !== true) return null;
  const on = me.secretKey === true;

  const open = (m: typeof mode) => {
    setError(null);
    setMessage(null);
    setKey(null);
    setMode(m);
  };

  async function withPassword(fn: () => Promise<void>) {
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

  return (
    <>
      <p className="gh-note">{t('sk.hint')}</p>
      <div className="gh-box">
        <div className="gh-box-row">
          <div className="gh-box-text">
            <span className="gh-box-title">
              {t('sk.title')}
              <span className={`gh-pill${on ? ' on' : ''}`}>{on ? t('sk.on') : t('sk.off')}</span>
            </span>
            <span className="gh-note">{on ? t('sk.onHint') : me.recoveryCreatedAt ? t('sk.offHint') : t('sk.needRecovery')}</span>
          </div>
          {mode === 'idle' && on && (
            <div className="actions sk-buttons">
              <button className="pill" onClick={() => open('reveal')}>
                {t('sk.show')}
              </button>
              <button className="pill danger" onClick={() => open('disable')}>
                {t('set.disable')}
              </button>
            </div>
          )}
          {mode === 'idle' && !on && me.recoveryCreatedAt && (
            <button className="pill primary" onClick={() => open('enable')}>
              {t('sk.enable')}
            </button>
          )}
          {mode === 'idle' && !on && !me.recoveryCreatedAt && (
            <button className="pill primary" onClick={() => requestSecurityTab('recovery')}>
              {t('rk.create')}
            </button>
          )}
        </div>
        {mode === 'reveal' && (
          <PasswordConfirm
            id="sk-pw"
            busy={busy}
            label={t('sk.show')}
            onCancel={() => open('idle')}
            onSubmit={(pw) =>
              withPassword(async () => {
                setKey(await revealSecretKey(session, pw));
                setMode('show');
              })
            }
          />
        )}
        {mode === 'show' && key && (
          <div className="gh-box-body">
            <KeyQr email={session.email} value={key} />
            <KeyCard email={session.email} value={key} />
            <div>
              <button type="button" className="pill" onClick={() => open('idle')}>
                {t('common.done')}
              </button>
            </div>
          </div>
        )}
        {mode === 'disable' && (
          <>
            <p className="gh-note sk-disable">{t('sk.disableText')}</p>
            <PasswordConfirm
              id="sk-off-pw"
              busy={busy}
              label={t('set.disable')}
              onCancel={() => open('idle')}
              onSubmit={(pw) =>
                withPassword(async () => {
                  await disableSecretKey(session, pw);
                  setMe({ ...me, secretKey: false });
                  open('idle');
                  setMessage(t('sk.disabled'));
                })
              }
            />
          </>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="callout ok" role="status">{message}</p>}
      {mode === 'enable' && (
        <EnableDialog
          session={session}
          onClose={() => open('idle')}
          onEnabled={() => {
            setMe({ ...me, secretKey: true });
            open('idle');
            setMessage(t('sk.enabled'));
          }}
        />
      )}
    </>
  );
}
