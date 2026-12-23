import { createRecoveryKit, exportUserKeyRaw } from '../core/index.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, apiBase, ApiError, UserError, errorMessage } from '../api';
import { APP_NAME, MIN_MASTER_PASSWORD } from '../config';
import { markTour } from '../tour';
import { t } from '../i18n';
import { deleteUnlock, forgetAccount, getUnlock, rememberedAccounts, rememberedEmail, rememberEmail, type UnlockRecord } from '../persist';
import { unreachable } from '../offline';
import { deleteCopy, hasCopy } from '../offlineStore';
import { openOffline, serverReachable } from '../offlineVault';
import { unlockWithDevice } from '../unlock';
import { BannedError, completeLogin, normalizeEmail, prepareLogin, signUp, telegramLogin, type PreparedLogin, type Session } from '../session';
import { telegramInitData } from '../telegram';
import type { KdfParams } from '../core/index.js';
import { Wordmark } from './Brand';
import { Avatar, Icon } from './Icon';
import { StrengthMeter } from './StrengthMeter';
import { TwoFactorSetup } from './TwoFactorSetup';
import { AuthScenery } from './AuthScenery';
import { LanguagePicker } from './LanguagePicker';
import { ServerSetting } from './ServerSetting';
import { RecoverAccount } from './RecoverAccount';
import { SecretSheet } from './SecretSheet';
import { SecretKeyStep } from './SecretKeyStep';
import { clearScannedSecretKey, scannedSecretKey, SecretKeyNeeded, type SecretKeyInput } from '../secretKey';
import { forgetMeCookie } from '../promo';
import { goToAuth, parseRoute, usePath } from '../route';
import { Turnstile } from './Turnstile';

type Mode = 'login' | 'register';

interface InviteInfo {
  orgName: string;
  role: string;
  email: string | null;
}

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  autoFocus?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <label>
      {label}
      <span className="field-with-btn">
        <input
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          required
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setShown(!shown)}
          aria-label={shown ? t('auth.hidePassword') : t('auth.showPassword')}
          title={shown ? t('auth.hidePassword') : t('auth.showPassword')}
        >
          <Icon name={shown ? 'eyeOff' : 'eye'} size={16} />
        </button>
      </span>
    </label>
  );
}

export type AuthIntent = { kind: 'unlock'; email?: string; locked?: boolean } | { kind: 'add' } | { kind: 'create' } | { kind: 'pick' };

export function AuthView({
  onUnlocked,
  invite,
  notice,
  intent = { kind: 'unlock' },
  openAccounts = [],
  onResume,
  onBanned,
}: {
  onUnlocked: (s: Session) => void;
  invite: { id: string; token: string } | null;
  notice?: string | null;
  intent?: AuthIntent;
  openAccounts?: string[];
  onResume?: (email: string) => void;
  onBanned?: (s: Session) => void;
}) {
  const [mode, setMode] = useState<Mode>(intent.kind === 'create' ? 'register' : 'login');
  const [accounts, setAccounts] = useState<string[]>(() => rememberedAccounts());
  const [manual, setManual] = useState(intent.kind === 'add' || intent.kind === 'create' || scannedSecretKey() !== null);
  const [account, setAccount] = useState<string | null>(() =>
    intent.kind === 'unlock' && !scannedSecretKey() ? (intent.email ?? rememberedEmail()) : null,
  );
  const [scanned] = useState(scannedSecretKey);
  const [email, setEmail] = useState(scanned?.email ?? '');
  const [askKey, setAskKey] = useState<'required' | 'off' | null>(null);
  const keyInput = useRef<(SecretKeyInput & { email: string }) | null>(scanned);
  const [orgName, setOrgName] = useState('');
  const [inviteInfo, setInviteInfo] = useState<InviteInfo | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [totp, setTotp] = useState('');
  const [needTotp, setNeedTotp] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offer2fa, setOffer2fa] = useState<Session | null>(null);
  const [recoveryStep, setRecoveryStep] = useState<{ session: Session; code: string } | null>(null);
  const [recovering, setRecovering] = useState(() => parseRoute(location.pathname).kind === 'recover');
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [useBackup, setUseBackup] = useState(false);
  const [serverDown, setServerDown] = useState(false);
  const [saved, setSaved] = useState(false);
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState('');
  const [captchaRun, setCaptchaRun] = useState(0);

  useEffect(() => {
    if (mode !== 'register' || siteKey !== null) return;
    api
      .captchaConfig()
      .then((c) => setSiteKey(c.siteKey))
      .catch(() => setSiteKey(''));
  }, [mode, siteKey]);

  useEffect(() => {
    if (!window.desktop) return;
    let alive = true;
    let timer = 0;
    const check = async () => {
      const up = await serverReachable();
      if (!alive) return;
      setServerDown(!up);
      if (!up) timer = window.setTimeout(check, 10_000);
    };
    void check();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [serverDown]);
  useEffect(() => clearScannedSecretKey, []);
  const prepared = useRef<PreparedLogin | null>(null);
  const [tg, setTg] = useState<{ email: string; salt: string; kdf: KdfParams; secretKeyId?: string | null } | null>(null);

  useEffect(() => {
    if (!telegramInitData || intent.kind !== 'unlock') return;
    api
      .telegramPrelogin(telegramInitData)
      .then((r) => {
        const e = normalizeEmail(r.email);
        setTg({ ...r, email: e });
        setMode('login');
        setManual(false);
        setAccount(e);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!invite) return;
    api
      .inviteInfo(invite.id, invite.token)
      .then((i) => {
        setInviteInfo(i);
        if (i.email && normalizeEmail(i.email) !== account) {
          setAccount(null);
          setEmail(i.email);
        }
      })
      .catch((e) => setInviteError(errorMessage(e)));
  }, [invite]);

  const unlocking = mode === 'login' && account !== null;
  const loginEmail = normalizeEmail(unlocking ? account! : email);
  const local = mode === 'login' && serverDown && saved;

  useEffect(() => {
    let alive = true;
    setSaved(false);
    if (loginEmail) hasCopy(loginEmail).then((ok) => alive && setSaved(ok));
    return () => {
      alive = false;
    };
  }, [loginEmail]);

  const resetPrepared = () => {
    prepared.current = null;
    setNeedTotp(false);
    setTotp('');
    setUseBackup(false);
  };

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setPassword('');
    setConfirm('');
    resetPrepared();
  }

  const path = usePath();
  useEffect(() => {
    const r = parseRoute(path);
    if (r.kind === 'recover') {
      if (!recovering) setRecovering(true);
      return;
    }
    if (r.kind !== 'login' && r.kind !== 'signup') return;
    if (recovering) {
      setRecovering(false);
      setError(null);
    }
    if (r.kind === 'signup' && mode !== 'register') {
      setManual(true);
      switchMode('register');
    } else if (r.kind === 'login' && mode !== 'login') switchMode('login');
  }, [path]);

  useEffect(() => {
    if (busy || recoveryStep || offer2fa) return;
    goToAuth(recovering ? '/recover' : mode === 'register' ? '/signup' : '/login');
  }, [mode, recovering, busy, recoveryStep, offer2fa]);

  function useAnotherAccount() {
    setAccount(null);
    setManual(false);
    setEmail('');
    setPassword('');
    setError(null);
    resetPrepared();
  }

  function loginOther() {
    setMode('login');
    setAccount(null);
    setManual(true);
    setEmail('');
    setPassword('');
    setError(null);
    resetPrepared();
  }

  function pickAccount(e: string) {
    if (openAccounts.includes(e) && onResume) return onResume(e);
    setAccount(e);
    setManual(false);
    setPassword('');
    setError(null);
    resetPrepared();
  }

  function forget(e: string) {
    forgetAccount(e);
    void deleteUnlock(e);
    void deleteCopy(e);
    forgetMeCookie(e);
    setAccounts(rememberedAccounts());
  }

  const picking = mode === 'login' && account === null && !manual && accounts.length > 0 && !inviteInfo?.email;

  const [device, setDevice] = useState<UnlockRecord | null>(null);
  const [quick, setQuick] = useState('');
  const [autoOpening, setAutoOpening] = useState(false);

  useEffect(() => {
    setDevice(null);
    setQuick('');
    if (!account || mode !== 'login') return;
    let alive = true;
    getUnlock(account).then(async (rec) => {
      if (!alive) return;
      setDevice(rec);
      if (rec?.method === 'none' && !(intent.kind === 'unlock' && intent.locked)) {
        setAutoOpening(true);
        try {
          const s = await unlockWithDevice(rec, {});
          if (alive) onUnlocked(s);
        } catch (err) {
          if (alive) {
            setDevice(null);
            if (unreachable(err)) setServerDown(true);
            if (!(err instanceof ApiError && err.code === 'unlock_revoked') && !(unreachable(err) && (await hasCopy(rec.email)))) setError(errorMessage(err));
          }
        } finally {
          if (alive) setAutoOpening(false);
        }
      }
    });
    return () => {
      alive = false;
    };
  }, [account, mode]);

  async function quickUnlock(e: FormEvent) {
    e.preventDefault();
    if (!device) return;
    setError(null);
    setBusy(t('auth.busyOpening'));
    try {
      const s = await unlockWithDevice(device, device.method === 'pin' ? { pin: quick } : device.method === 'totp' ? { code: quick } : {});
      rememberEmail(s.email);
      onUnlocked(s);
    } catch (err) {
      setQuick('');
      if (err instanceof ApiError && err.code === 'unlock_revoked') {
        setDevice(null);
        setError(t('auth.unlockRevoked'));
      } else {
        if (unreachable(err)) setServerDown(true);
        if (!(unreachable(err) && saved)) setError(errorMessage(err));
      }
    } finally {
      setBusy(null);
    }
  }

  async function currentTelegram(expected: string) {
    const r = await api.telegramPrelogin(telegramInitData!);
    if (normalizeEmail(r.email) !== expected) throw new ApiError(401, 'telegram_invalid');
    return r;
  }

  async function submit(e?: FormEvent, retried = false): Promise<void> {
    e?.preventDefault();
    setError(null);
    const input = keyInput.current?.email === loginEmail ? keyInput.current : undefined;
    const registering = mode === 'register';
    let sentCaptcha = false;
    try {
      if (registering) {
        if (password.length < MIN_MASTER_PASSWORD) {
          throw new UserError(t('auth.tooShort', { min: MIN_MASTER_PASSWORD }));
        }
        if (password !== confirm) throw new UserError(t('auth.mismatch'));
        if (siteKey && !captcha) throw new UserError(t('auth.captchaWait'));
        setBusy(t('auth.busyCreating'));
        sentCaptcha = !!captcha;
        await signUp(email, password, orgName, captcha || undefined);
        setMode('login');
        setConfirm('');
      }
      if (!registering && tg && telegramInitData && loginEmail === tg.email) {
        setBusy(t('auth.busyOpening'));
        const session = await telegramLogin(telegramInitData, password, await currentTelegram(tg.email), needTotp ? totp.trim() : undefined, input);
        rememberEmail(session.email);
        setPassword('');
        onUnlocked(session);
        return;
      }
      const openCopy = async () => {
        setBusy(t('auth.busyOpening'));
        const session = await openOffline(loginEmail, password, input);
        if (!session) return false;
        rememberEmail(session.email);
        setPassword('');
        setAskKey(null);
        prepared.current = null;
        onUnlocked(session);
        return true;
      };
      if (local && (await openCopy())) return;
      let prep: PreparedLogin;
      let session: Session;
      try {
        if (!prepared.current) {
          setBusy(t('auth.busyChecking'));
          prepared.current = await prepareLogin(loginEmail, password, input);
          setAskKey(null);
        }
        setBusy(t('auth.busyOpening'));
        prep = prepared.current;
        session = await completeLogin(prep, needTotp ? totp.trim() : undefined);
      } catch (err) {
        if (!registering && unreachable(err) && (await openCopy())) return;
        throw err;
      }
      rememberEmail(session.email);
      setPassword('');
      prepared.current = null;
      if (registering) {
        markTour(session.userId);
        try {
          setBusy(t('rk.busy'));
          const raw = await exportUserKeyRaw(prep.encKey, session.protectedKey);
          const kit = await createRecoveryKit(raw);
          raw.fill(0);
          await api.setRecovery(session.token, { authHash: prep.authHash, recoveryAuth: kit.recoveryAuth, recoveryKey: kit.recoveryKey });
          setRecoveryStep({ session, code: kit.code });
        } catch {
          setOffer2fa(session);
        }
      } else onUnlocked(session);
    } catch (err) {
      if (sentCaptcha) {
        setCaptcha('');
        setCaptchaRun((n) => n + 1);
      }
      if (err instanceof SecretKeyNeeded) {
        if (input?.key && err.reason === 'required') setError(t('sk.mismatch'));
        setAskKey(err.reason);
        return;
      }
      if (err instanceof BannedError) {
        setPassword('');
        resetPrepared();
        onBanned?.(err.session);
        return;
      }
      setAskKey(null);
      if (err instanceof ApiError && err.code === 'app_outdated' && !retried) {
        prepared.current = null;
        return await submit(undefined, true);
      }
      if (err instanceof ApiError && err.code === 'totp_required') {
        setNeedTotp(true);
      } else {
        setError(errorMessage(err));
        if (unreachable(err)) setServerDown(true);
        if (err instanceof ApiError && err.code === 'invalid_totp') setTotp('');
        else resetPrepared();
      }
    } finally {
      setBusy(null);
    }
  }

  const callouts = (
    <>
      {(localNotice ?? notice) && <p className="callout ok">{localNotice ?? notice}</p>}
      {inviteInfo && (
        <p className="callout">
          {t('auth.invitedPre')} <b>{inviteInfo.orgName}</b>. {t('auth.invitedPost')}
        </p>
      )}
      {inviteError && <p className="callout warn">{inviteError}</p>}
      {scanned && normalizeEmail(email) === scanned.email && !account && <p className="callout ok">{t('sk.scanned')}</p>}
      {local && <p className="callout">{t('offline.login')}</p>}
      {tg && account === tg.email && !device && <p className="callout ok">{t('auth.telegram')}</p>}
    </>
  );

  if (recovering) {
    return (
      <RecoverAccount
        initialEmail={account ?? email}
        onCancel={() => {
          setRecovering(false);
          setError(null);
        }}
        onDone={(em) => {
          void deleteCopy(em);
          setRecovering(false);
          setError(null);
          setMode('login');
          setManual(false);
          setAccount(em);
          setPassword('');
          resetPrepared();
          setLocalNotice(t('rec.success'));
        }}
      />
    );
  }

  if (askKey) {
    const target = normalizeEmail(unlocking ? account! : email);
    return (
      <SecretKeyStep
        reason={askKey}
        email={target}
        busy={busy}
        error={error}
        onKey={(key) => {
          keyInput.current = { email: target, key };
          void submit();
        }}
        onWithoutKey={() => {
          keyInput.current = { email: target, withoutKey: true };
          void submit();
        }}
        onRecover={() => {
          setAskKey(null);
          setError(null);
          setRecovering(true);
        }}
        onBack={() => {
          keyInput.current = null;
          setAskKey(null);
          setError(null);
          resetPrepared();
        }}
      />
    );
  }

  if (recoveryStep) {
    return (
      <main className="auth">
        <AuthScenery />
        <div className="card auth-card">
          <LanguagePicker />
          <div className="auth-brand">
            <span className="auth-step-icon">
              <Icon name="key" size={22} />
            </span>
            <h1>{t('rk.offerTitle')}</h1>
            <p>{t('rk.offerText')}</p>
          </div>
          <SecretSheet
            kind="key"
            values={[recoveryStep.code]}
            email={recoveryStep.session.email}
            doneLabel={t('rk.continue')}
            onDone={() => {
              setOffer2fa(recoveryStep.session);
              setRecoveryStep(null);
            }}
          />
        </div>
      </main>
    );
  }

  if (offer2fa) {
    return (
      <main className="auth">
        <AuthScenery />
        <div className="card auth-card tfa-offer">
          <LanguagePicker />
          <div className="auth-brand">
            <span className="auth-step-icon">
              <Icon name="shield" size={22} />
            </span>
            <h1>{t('auth.tfaOfferTitle')}</h1>
            <p>{t('auth.tfaOfferText')}</p>
          </div>
          <TwoFactorSetup token={offer2fa.token} email={offer2fa.email} autoStart onEnabled={() => onUnlocked(offer2fa)} />
          <button type="button" className="link auth-switch" onClick={() => onUnlocked(offer2fa)}>
            {t('auth.maybeLater')}
          </button>
        </div>
      </main>
    );
  }

  if (needTotp) {
    return (
      <main className="auth">
        <AuthScenery />
        <form className="card auth-card" onSubmit={submit}>
          <LanguagePicker />
          <div className="auth-brand">
            <span className="auth-step-icon">
              <Icon name="shield" size={22} />
            </span>
            <h1>{t('auth.tfaTitle')}</h1>
            <p>{useBackup ? t('bc.loginText') : t('auth.tfaText')}</p>
          </div>
          {useBackup ? (
            <input
              key="backup"
              className="otp-input backup-input"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={11}
              required
              placeholder="xxxxx-xxxxx"
              aria-label={t('bc.code')}
              value={totp}
              onChange={(e) => setTotp(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
            />
          ) : (
            <input
              key="totp"
              className="otp-input"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              placeholder="000000"
              aria-label={t('set.tfaCode')}
              value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
            />
          )}
          {error && <p className="error">{error}</p>}
          <button className="primary" type="submit" disabled={busy !== null || (useBackup ? totp.replace(/-/g, '').length !== 10 : totp.length !== 6)}>
            {busy ?? t('common.confirm')}
          </button>
          <button
            type="button"
            className="link auth-switch"
            onClick={() => {
              setUseBackup(!useBackup);
              setTotp('');
              setError(null);
            }}
          >
            {useBackup ? t('bc.useApp') : t('bc.useCode')}
          </button>
          <button
            type="button"
            className="link auth-switch"
            onClick={() => {
              resetPrepared();
              setError(null);
            }}
          >
            {t('common.back')}
          </button>
        </form>
      </main>
    );
  }

  if (unlocking && !local && (autoOpening || device)) {
    const pin = device?.method === 'pin';
    const oneClick = device?.method === 'none' || device?.method === 'passkey';
    return (
      <main className="auth">
        <AuthScenery />
        <form className="card auth-card" onSubmit={quickUnlock}>
          <LanguagePicker />
          <div className="auth-brand">
            <Wordmark height={58} title={APP_NAME} />
            <h1>{t('auth.welcomeBack')}</h1>
            <p>{autoOpening ? t('auth.busyOpening') : device?.method === 'passkey' ? t('auth.passkeyText') : oneClick ? t('auth.lockedText') : pin ? t('auth.pinText') : t('auth.codeText')}</p>
          </div>
          <div className="account-chip">
            <Avatar name={account!} />
            <span className="account-chip-email" title={account!}>
              {account}
            </span>
            <button type="button" className="link" onClick={useAnotherAccount}>
              {t('auth.switchAccount')}
            </button>
          </div>
          {!autoOpening && (
            <>
              {!oneClick && (
              <input
                className="otp-input"
                autoFocus
                type={pin ? 'password' : 'text'}
                inputMode="numeric"
                autoComplete={pin ? 'off' : 'one-time-code'}
                maxLength={pin ? 8 : 6}
                placeholder={pin ? '••••' : '000000'}
                aria-label={pin ? t('auth.pin') : t('set.tfaCode')}
                value={quick}
                onChange={(e) => setQuick(e.target.value.replace(/\D/g, ''))}
              />
              )}
              {error && <p className="error">{error}</p>}
              <button className="primary" type="submit" disabled={busy !== null || (!oneClick && (pin ? quick.length < 4 : quick.length !== 6))}>
                {busy ?? t('auth.unlock')}
              </button>
              <p className="auth-switch">
                <button type="button" className="link" onClick={loginOther}>
                  {t('auth.otherAccountShort')}
                </button>
              </p>
            </>
          )}
        </form>
      </main>
    );
  }

  if (picking) {
    return (
      <main className="auth">
        <AuthScenery />
        <div className="card auth-card">
          <LanguagePicker />
          <div className="auth-brand">
            <Wordmark height={58} title={APP_NAME} />
            <h1>{t('auth.pickTitle')}</h1>
            <p>{t('auth.pickText')}</p>
          </div>
          {callouts}
          <div className="account-list">
            {accounts.map((a) => (
              <div className="account-pick" key={a}>
                <button type="button" className="account-pick-main" onClick={() => pickAccount(a)}>
                  <Avatar name={a} />
                  <span className="account-chip-email" title={a}>
                    {a}
                  </span>
                  <Icon name="chevron" size={14} />
                </button>
                <button type="button" className="icon-btn account-forget" onClick={() => forget(a)} title={t('auth.forget')} aria-label={t('auth.forget')}>
                  <Icon name="close" size={14} />
                </button>
              </div>
            ))}
          </div>
          <button type="button" className="pill account-other" onClick={loginOther}>
            <Icon name="plus" size={15} /> {t('auth.otherAccount')}
          </button>
          <p className="auth-switch">
            <button type="button" className="link" onClick={() => { setManual(true); switchMode('register'); }}>
              {t('auth.createNew')}
            </button>
          </p>
          {window.desktop && serverDown && <ServerSetting />}
        </div>
      </main>
    );
  }

  if (mode === 'register' && window.desktop && siteKey) {
    return (
      <main className="auth">
        <AuthScenery />
        <div className="card auth-card">
          <LanguagePicker />
          <div className="auth-brand">
            <Wordmark height={58} title={APP_NAME} />
            <h1>{t('auth.registerTitle')}</h1>
            <p>{t('auth.browserSignup')}</p>
          </div>
          <button type="button" className="primary" onClick={() => window.open(`${apiBase()}/signup`, '_blank', 'noopener')}>
            {t('auth.openBrowser')}
          </button>
          <p className="auth-switch">
            {t('auth.haveAccount')}{' '}
            <button type="button" className="link" onClick={() => switchMode('login')}>
              {t('auth.signIn')}
            </button>
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="auth">
      <AuthScenery />
      <form className="card auth-card" onSubmit={submit}>
        <LanguagePicker />
        <div className="auth-brand">
          <Wordmark height={58} title={APP_NAME} />
          <h1>{mode === 'register' ? t('auth.registerTitle') : unlocking ? t('auth.welcomeBack') : t('auth.loginTitle')}</h1>
          <p>
            {mode === 'register'
              ? t('auth.registerText', { app: APP_NAME })
              : unlocking
                ? t('auth.unlockText')
                : t('auth.loginText', { app: APP_NAME })}
          </p>
        </div>

        {callouts}

        {unlocking ? (
          <div className="account-chip">
            <Avatar name={account!} />
            <span className="account-chip-email" title={account!}>
              {account}
            </span>
            <button type="button" className="link" onClick={useAnotherAccount}>
              {t('auth.switchAccount')}
            </button>
            <input type="email" autoComplete="username" value={account!} readOnly hidden />
          </div>
        ) : (
          <label>
            {t('auth.email')}
            <input
              type="email"
              autoComplete="username"
              autoFocus={mode === 'login'}
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                resetPrepared();
              }}
            />
          </label>
        )}

        {mode === 'register' && (
          <label>
            {t('auth.orgName')}
            <input value={orgName} maxLength={100} placeholder={t('auth.orgNamePh')} onChange={(e) => setOrgName(e.target.value)} />
          </label>
        )}

        <PasswordField
          label={t('auth.masterPassword')}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          autoFocus={unlocking}
          value={password}
          onChange={(v) => {
            setPassword(v);
            resetPrepared();
          }}
        />

        {mode === 'register' && <StrengthMeter value={password} />}

        {mode === 'register' && (
          <PasswordField label={t('auth.repeatPassword')} autoComplete="new-password" value={confirm} onChange={setConfirm} />
        )}

        {mode === 'register' && siteKey && (
          <Turnstile key={captchaRun} siteKey={siteKey} onToken={setCaptcha} onError={() => setError(t('auth.captchaError'))} />
        )}

        {error && <p className="error">{error}</p>}

        <button className="primary" type="submit" disabled={busy !== null}>
          {busy ?? (mode === 'login' ? t('auth.signIn') : t('auth.createAccount'))}
        </button>

        {mode === 'login' && (
          <button
            type="button"
            className="link forgot-link"
            onClick={() => {
              setError(null);
              setRecovering(true);
            }}
          >
            {t('rec.forgot')}
          </button>
        )}

        <p className="auth-switch">
          {unlocking ? (
            <>
              {t('auth.haveOther')}{' '}
              <button type="button" className="link" onClick={loginOther}>
                {t('auth.signIn')}
              </button>
            </>
          ) : mode === 'login' ? (
            <>
              {accounts.length > 0 && (
                <>
                  <button type="button" className="link" onClick={useAnotherAccount}>
                    {t('auth.backToAccounts')}
                  </button>
                  {' · '}
                </>
              )}
              {t('auth.noAccount')}{' '}
              <button type="button" className="link" onClick={() => switchMode('register')}>
                {t('auth.create')}
              </button>
            </>
          ) : (
            <>
              {t('auth.haveAccount')}{' '}
              <button type="button" className="link" onClick={() => switchMode('login')}>
                {t('auth.signIn')}
              </button>
            </>
          )}
        </p>

        {window.desktop && serverDown && !local && <ServerSetting />}
      </form>
    </main>
  );
}
