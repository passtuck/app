import { changeMasterPassword, deriveLogin, fingerprint } from '../core/index.js';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage, UserError, type DesktopSettings } from '../api';
import { APP_BUILD, APP_NAME, MIN_MASTER_PASSWORD } from '../config';
import { DesktopUpdates } from './DesktopUpdates';
import { fmtDate, getLocale, isLocale, LOCALES, setLocale, t, tp, useLocale } from '../i18n';
import type { Session } from '../session';
import { setThemePref, useThemePref, type ThemePref } from '../theme';
import { can, canIn, type OrgState } from '../workspace';
import { ImportSection } from './ImportSection';
import { ExportSection } from './ExportSection';
import { BackupCodesBlock, RecoveryBlock, SessionsBlock } from './AccountSecurity';
import { AvatarCropper } from './AvatarCropper';
import { Icon, type IconName } from './Icon';
import { OrgAvatar } from './OrgAvatar';
import { TwoFactorSetup } from './TwoFactorSetup';
import { UserAvatar } from './UserAvatar';
import { Select } from './Select';
import { StrengthMeter } from './StrengthMeter';
import { AUTO_LOCK_CHOICES, setAutoLockMinutes, useAutoLockMinutes } from '../autolock';
import { Dialog } from './Dialog';
import type { UnlockMethod } from '../persist';
import { currentUnlockMethod, passkeySupported, setUnlockMethod } from '../unlock';
import { inTelegram } from '../telegram';
import { clearSecurityTab, peekSecurityTab, startTour, type SecurityTab } from '../tour';

export type Section = 'profile' | 'security' | 'appearance' | 'desktop' | 'team' | 'import';

interface Props {
  session: Session;
  state: OrgState | null;
  avatarVersion: number | null;
  onAvatarChanged: (version: number | null) => void;
  showIcons: boolean;
  onShowIconsChange: (value: boolean) => void;
  onOrgChanged: () => void;
  onPasswordChanged: () => void;
  onBack: () => void;
  initialSection?: Section;
  onSectionChange?: (section: Section) => void;
  onImported: (count: number, projectId: string | null, pending?: boolean) => void;
  favorites: Set<string>;
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const msg = await fn();
      if (msg) setMessage(msg);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const status =
    message || error ? (
      <div className="gh-status">
        {message && <p className="note ok">{message}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    ) : null;
  return { busy, run, status };
}

function Heading({ children, danger }: { children: ReactNode; danger?: boolean }) {
  return <h2 className={`gh-heading${danger ? ' danger' : ''}`}>{children}</h2>;
}

function Sub({ children }: { children: ReactNode }) {
  return <h3 className="gh-subheading">{children}</h3>;
}

function AvatarEditor({
  session,
  version,
  onChanged,
}: {
  session: Session;
  version: number | null;
  onChanged: (v: number | null) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { run, status } = useAction();

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return run(async () => {
      throw new UserError(t('set.avatarBadFile'));
    });
    if (f.size > 10 * 1024 * 1024) return run(async () => {
      throw new UserError(t('set.avatarTooBig'));
    });
    setFile(f);
  };

  return (
    <div className="gh-avatar" ref={box}>
      <span className="gh-label">{t('set.avatar')}</span>
      <div className="gh-avatar-frame">
        <UserAvatar userId={session.userId} email={session.email} version={version} size={180} />
        <button type="button" className="pill gh-avatar-edit" onClick={() => setMenu(!menu)} aria-expanded={menu}>
          <Icon name="edit" size={14} /> {t('common.edit')}
        </button>
        {menu && (
          <div className="gh-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                input.current?.click();
              }}
            >
              {t('set.avatarUpload')}
            </button>
            {version && (
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  setMenu(false);
                  run(async () => {
                    await api.deleteAvatar(session.token);
                    onChanged(null);
                  });
                }}
              >
                {t('set.avatarRemove')}
              </button>
            )}
          </div>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {status}
      {file && (
        <AvatarCropper
          file={file}
          onCancel={() => setFile(null)}
          onSave={async (image) => {
            try {
              const r = await api.uploadAvatar(session.token, image);
              onChanged(r.avatarVersion);
              setFile(null);
            } catch (e) {
              throw new Error(errorMessage(e));
            }
          }}
        />
      )}
    </div>
  );
}

function TelegramBlock({ session }: { session: Session }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.telegram>> | null>(null);
  const [link, setLink] = useState<{ code: string; url: string } | null>(null);
  const { busy, run, status } = useAction();
  const load = () => run(async () => setInfo(await api.telegram(session.token)));

  useEffect(() => {
    load();
  }, [session]);

  useEffect(() => {
    if (!link || info?.linked) return;
    const timer = window.setInterval(async () => {
      const next = await api.telegram(session.token).catch(() => null);
      if (next?.linked) {
        setInfo(next);
        setLink(null);
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [link, info?.linked]);

  if (!info?.available) return null;

  const connect = () =>
    run(async () => {
      const res = await api.telegramLink(session.token);
      setLink(res);
      window.open(res.url, '_blank', 'noopener');
    });

  const unlink = () =>
    run(async () => {
      await api.telegramUnlink(session.token);
      setInfo({ ...info, linked: false });
      return t('tg.unlinked');
    });

  return (
    <div className="gh-box">
      <div className="gh-box-row">
        <div className="gh-box-text">
          <span className="gh-box-title">
            Telegram
            <span className={`gh-pill${info.linked ? ' on' : ''}`}>{info.linked ? t('tg.linked') : t('tg.notLinked')}</span>
          </span>
          <span className="gh-note">
            {info.linked
              ? [info.username ? '@' + info.username : '', info.phone ?? ''].filter(Boolean).join(' · ') || t('tg.linkedHint')
              : t('tg.hint')}
          </span>
        </div>
        {info.linked ? (
          <button className="pill danger" disabled={busy} onClick={unlink}>
            {t('tg.unlink')}
          </button>
        ) : (
          <button className="pill" disabled={busy} onClick={connect}>
            {t('tg.connect')}
          </button>
        )}
      </div>
      {link && !info.linked && (
        <div className="gh-box-body">
          <p className="gh-note">{t('tg.codeHint', { bot: '@' + info.bot })}</p>
          <code className="gh-code">{link.code}</code>
          <p className="gh-note">
            <a href={link.url} target="_blank" rel="noopener">
              {t('tg.openBot')}
            </a>
          </p>
        </div>
      )}
      {status}
    </div>
  );
}

function ProfileSection({ session, version, onChanged }: { session: Session; version: number | null; onChanged: (v: number | null) => void }) {
  const locale = useLocale();
  const [print, setPrint] = useState('');
  const { run, status } = useAction();

  useEffect(() => {
    fingerprint(session.publicKey).then(setPrint);
  }, [session]);

  const changeLocale = (value: string) => {
    if (!isLocale(value)) return;
    const prev = getLocale();
    setLocale(value);
    run(async () => {
      try {
        await api.setLocale(session.token, value);
      } catch (e) {
        setLocale(prev);
        throw e;
      }
    });
  };

  return (
    <>
      <Heading>{t('set.nav.profile')}</Heading>
      <div className="gh-profile">
        <div className="gh-fields">
          <div className="gh-field">
            <label htmlFor="set-email" className="gh-label">
              {t('set.email')}
            </label>
            <input id="set-email" value={session.email} readOnly />
            <p className="gh-note">{t('set.emailHint')}</p>
          </div>
          <div className="gh-field">
            <label htmlFor="set-lang" className="gh-label">
              {t('set.language')}
            </label>
            <Select id="set-lang" className="gh-select" value={locale} onChange={changeLocale} options={LOCALES.map((l) => ({ value: l.id, label: l.label }))} />
            <p className="gh-note">{t('set.languageHint')}</p>
          </div>
          <div className="gh-field">
            <span className="gh-label">{t('set.fingerprint')}</span>
            <code className="gh-code">{print || '…'}</code>
            <p className="gh-note">{t('set.fingerprintHint')}</p>
          </div>
          {status}
        </div>
        <AvatarEditor session={session} version={version} onChanged={onChanged} />
      </div>
      <Sub>{t('tg.title')}</Sub>
      <TelegramBlock session={session} />
      <Sub>{t('tour.setTitle')}</Sub>
      <div className="gh-box">
        <div className="gh-box-row">
          <div className="gh-box-text">
            <span className="gh-box-title">{t('tour.setName')}</span>
            <span className="gh-note">{t('tour.setHint')}</span>
          </div>
          <button className="pill" onClick={startTour}>
            {t('tour.setStart')}
          </button>
        </div>
      </div>
    </>
  );
}

function PasswordBlock({ session, onPasswordChanged }: { session: Session; onPasswordChanged: () => void }) {
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const { busy, run, status } = useAction();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      if (pw.next.length < MIN_MASTER_PASSWORD) throw new UserError(t('auth.tooShort', { min: MIN_MASTER_PASSWORD }));
      if (pw.next !== pw.confirm) throw new UserError(t('set.pwMismatch'));
      if (pw.next === pw.current) throw new UserError(t('set.pwSame'));
      let change;
      try {
        change = await changeMasterPassword(
          { password: pw.current, salt: session.salt, kdf: session.kdf, protectedKey: session.protectedKey },
          pw.next,
        );
      } catch {
        throw new UserError(t('err.invalid_password'));
      }
      await api.changePassword(session.token, change);
      onPasswordChanged();
    });
  };

  return (
    <>
      <Sub>{t('set.changePassword')}</Sub>
      <form onSubmit={submit} className="gh-fields narrow">
        <div className="gh-field">
          <label htmlFor="pw-current" className="gh-label">
            {t('set.pwCurrent')}
          </label>
          <input id="pw-current" type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
        </div>
        <div className="gh-field">
          <label htmlFor="pw-new" className="gh-label">
            {t('set.pwNew')}
          </label>
          <input id="pw-new" type="password" autoComplete="new-password" required minLength={MIN_MASTER_PASSWORD} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <StrengthMeter value={pw.next} />
        </div>
        <div className="gh-field">
          <label htmlFor="pw-repeat" className="gh-label">
            {t('set.pwRepeat')}
          </label>
          <input id="pw-repeat" type="password" autoComplete="new-password" required value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
          <p className="gh-note">{t('set.masterPasswordHint')}</p>
        </div>
        {status}
        <div>
          <button className="pill" type="submit" disabled={busy}>
            {busy ? t('set.changing') : t('set.changePassword')}
          </button>
        </div>
      </form>
    </>
  );
}

function TwoFactorBlock({ session, onOrgChanged }: { session: Session; onOrgChanged: () => void }) {
  const [tfa, setTfa] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'idle' | 'setup' | 'disable'>('idle');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const { busy, run, status } = useAction();

  useEffect(() => {
    run(async () => setTfa((await api.me(session.token)).twoFactorEnabled));
  }, [session]);

  useEffect(() => {
    const onSetup = () => setMode((m) => (m === 'idle' ? 'setup' : m));
    window.addEventListener('passtuck:tfa-setup', onSetup);
    return () => window.removeEventListener('passtuck:tfa-setup', onSetup);
  }, []);

  const disable = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      const { authHash } = await deriveLogin(password, session.salt, session.kdf);
      await api.disable2fa(session.token, authHash, code);
      setTfa(false);
      window.dispatchEvent(new Event('passtuck:tfa-changed'));
      setMode('idle');
      setPassword('');
      setCode('');
      return t('set.tfaDisabled');
    });
  };

  return (
    <>
      <div className="gh-box" data-tour="tfa">
        <div className="gh-box-row">
          <div className="gh-box-text">
            <span className="gh-box-title">
              {t('set.tfaApp')}
              {tfa !== null && <span className={`gh-pill${tfa ? ' on' : ''}`}>{tfa ? t('set.enabled') : t('set.disabled')}</span>}
            </span>
            <span className="gh-note">{tfa ? t('set.tfaOn') : t('tfa.intro')}</span>
          </div>
          {tfa === false && mode === 'idle' && (
            <button className="pill" onClick={() => setMode('setup')}>
              {t('set.enable')}
            </button>
          )}
          {tfa === true && mode === 'idle' && (
            <button className="pill danger" onClick={() => setMode('disable')}>
              {t('set.disable')}
            </button>
          )}
        </div>
        {mode === 'setup' && tfa === false && (
          <div className="gh-box-body">
            <TwoFactorSetup
              token={session.token}
              email={session.email}
              autoStart
              onEnabled={() => {
                setTfa(true);
                window.dispatchEvent(new Event('passtuck:tfa-changed'));
                setMode('idle');
                onOrgChanged();
              }}
            />
            <div>
              <button type="button" className="pill" onClick={() => setMode('idle')}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
        {mode === 'disable' && (
          <form onSubmit={disable} className="gh-box-body gh-fields narrow">
            <div className="gh-field">
              <label htmlFor="tfa-pw" className="gh-label">
                {t('auth.masterPassword')}
              </label>
              <input id="tfa-pw" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="gh-field">
              <label htmlFor="tfa-code" className="gh-label">
                {t('set.tfaCode')}
              </label>
              <input
                id="tfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </div>
            <div className="actions start">
              <button type="button" className="pill" onClick={() => setMode('idle')} disabled={busy}>
                {t('common.cancel')}
              </button>
              <button className="pill danger-solid" type="submit" disabled={busy}>
                {t('set.disable')}
              </button>
            </div>
          </form>
        )}
      </div>
      {status}
    </>
  );
}



function SecuritySection({ session, onOrgChanged, onPasswordChanged }: { session: Session; onOrgChanged: () => void; onPasswordChanged: () => void }) {
  const [tab, setTab] = useState<SecurityTab>(() => peekSecurityTab() ?? 'password');
  useEffect(() => {
    clearSecurityTab();
    const onTab = (e: Event) => {
      clearSecurityTab();
      setTab((e as CustomEvent<SecurityTab>).detail);
    };
    window.addEventListener('passtuck:security-tab', onTab);
    return () => window.removeEventListener('passtuck:security-tab', onTab);
  }, []);
  const tabs: { id: SecurityTab; icon: IconName; label: Parameters<typeof t>[0] }[] = [
    { id: 'password', icon: 'key', label: 'sec.tabPassword' },
    { id: 'unlock', icon: 'lock', label: 'sec.tabUnlock' },
    { id: 'login', icon: 'shield', label: 'sec.tabLogin' },
    { id: 'recovery', icon: 'help', label: 'sec.tabRecovery' },
    { id: 'sessions', icon: 'monitor', label: 'sec.tabSessions' },
  ];
  return (
    <>
      <Heading>{t('set.nav.security')}</Heading>
      <div className="tabs sec-tabs" role="tablist">
        {tabs.map((x) => (
          <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'active' : ''} onClick={() => setTab(x.id)}>
            <Icon name={x.icon} size={16} />
            {t(x.label)}
          </button>
        ))}
      </div>
      {tab === 'password' && <PasswordBlock session={session} onPasswordChanged={onPasswordChanged} />}
      {tab === 'unlock' && (
        <>
          <UnlockBlock session={session} />
          <Sub>{t('set.autoLock')}</Sub>
          <AutoLockField session={session} />
        </>
      )}
      {tab === 'login' && (
        <>
          <p className="gh-note">{t('sec.loginHint')}</p>
          <TwoFactorBlock session={session} onOrgChanged={onOrgChanged} />
          <BackupCodesBlock session={session} />
          <LoginPolicy session={session} />
        </>
      )}
      {tab === 'recovery' && <RecoveryBlock session={session} />}
      {tab === 'sessions' && <SessionsBlock session={session} />}
    </>
  );
}

function Toggle({ id, title, hint, checked, disabled, onChange }: { id: string; title: string; hint: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="gh-check">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>
        <span className="gh-label">{title}</span>
        <span className="gh-note">{hint}</span>
      </label>
    </div>
  );
}

const UNLOCK_METHODS: { id: UnlockMethod; icon: IconName; title: Parameters<typeof t>[0]; hint: Parameters<typeof t>[0] }[] = [
  { id: 'none', icon: 'shield', title: 'unl.none', hint: 'unl.noneHint' },
  { id: 'pin', icon: 'grid', title: 'unl.pin', hint: 'unl.pinHint' },
  { id: 'totp', icon: 'clock', title: 'unl.totp', hint: 'unl.totpHint' },
  { id: 'passkey', icon: 'fingerprint', title: 'unl.passkey', hint: 'unl.passkeyHint' },
  { id: 'password', icon: 'key', title: 'unl.password', hint: 'unl.passwordHint' },
];

function useUnlockMethod(email: string) {
  const [method, setMethod] = useState<UnlockMethod | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => currentUnlockMethod(email).then((m) => alive && setMethod(m));
    load();
    window.addEventListener('passtuck:unlock-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('passtuck:unlock-changed', load);
    };
  }, [email]);
  return method;
}

function UnlockBlock({ session }: { session: Session }) {
  const method = useUnlockMethod(session.email);
  const [tfa, setTfa] = useState(false);
  const [pending, setPending] = useState<UnlockMethod | null>(null);
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const { busy, run, status } = useAction();

  useEffect(() => {
    const load = () =>
      api
        .me(session.token)
        .then((me) => setTfa(me.twoFactorEnabled))
        .catch(() => {});
    load();
    window.addEventListener('passtuck:tfa-changed', load);
    return () => window.removeEventListener('passtuck:tfa-changed', load);
  }, [session]);

  const changed = () => window.dispatchEvent(new Event('passtuck:unlock-changed'));

  const choose = (m: UnlockMethod) => {
    if (m === method || busy) return;
    if (m === 'password') {
      return run(async () => {
        await setUnlockMethod(session, 'password', null);
        changed();
        return t('unl.saved');
      });
    }
    setPassword('');
    setPin('');
    setPin2('');
    setPending(m);
  };

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    const m = pending!;
    return run(async () => {
      if (m === 'pin' && pin !== pin2) throw new UserError(t('unl.pinMismatch'));
      await setUnlockMethod(session, m, password, m === 'pin' ? pin : undefined);
      setPending(null);
      setPassword('');
      changed();
      return t('unl.saved');
    });
  };

  return (
    <>
      <p className="gh-note">{t('unl.hint')}</p>
      <div className="unlock-options" role="radiogroup" aria-label={t('unl.title')}>
        {UNLOCK_METHODS.filter((o) => o.id !== 'passkey' || passkeySupported() || inTelegram || method === 'passkey').map((o) => {
          const noPasskey = o.id === 'passkey' && inTelegram;
          const off = (o.id === 'totp' && !tfa) || noPasskey;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={method === o.id}
              className={`unlock-option${method === o.id ? ' active' : ''}`}
              disabled={off || method === null}
              onClick={() => choose(o.id)}
            >
              <span className="unlock-radio" aria-hidden="true" />
              <span className="unlock-icon">
                <Icon name={o.icon} size={16} />
              </span>
              <span className="unlock-text">
                <span className="unlock-title">{t(o.title)}</span>
                <span className="gh-note">{noPasskey ? t('unl.passkeyTelegram') : off ? t('unl.totpOff') : t(o.hint)}</span>
              </span>
            </button>
          );
        })}
      </div>
      {status}
      {pending && (
        <Dialog title={t('unl.confirmTitle')} onClose={() => setPending(null)}>
          <form className="stack" onSubmit={confirm}>
            <p className="note">{t('unl.confirmText')}</p>
            {pending === 'pin' && (
              <>
                <label>
                  {t('unl.newPin')}
                  <input
                    autoFocus
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="\d{4,8}"
                    minLength={4}
                    maxLength={8}
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <label>
                  {t('unl.repeatPin')}
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    minLength={4}
                    maxLength={8}
                    required
                    value={pin2}
                    onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
              </>
            )}
            <label>
              {t('auth.masterPassword')}
              <input
                autoFocus={pending !== 'pin'}
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {status}
            <div className="actions">
              <button type="button" className="pill" onClick={() => setPending(null)}>
                {t('common.cancel')}
              </button>
              <button className="pill primary" disabled={busy}>
                {busy ? t('common.saving') : t('common.confirm')}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

function LoginPolicy({ session }: { session: Session }) {
  const [state, setState] = useState<{ tfa: boolean; policy: 'always' | 'new_ip' } | null>(null);
  const { run, status } = useAction();
  useEffect(() => {
    const load = () =>
      api
        .me(session.token)
        .then((me) => setState({ tfa: me.twoFactorEnabled, policy: me.totpPolicy }))
        .catch(() => {});
    load();
    window.addEventListener('passtuck:tfa-changed', load);
    return () => window.removeEventListener('passtuck:tfa-changed', load);
  }, [session]);
  if (!state?.tfa) return null;
  return (
    <div className="gh-field">
      <label htmlFor="set-tfa-policy" className="gh-label">
        {t('login.policy')}
      </label>
      <Select
        id="set-tfa-policy"
        className="gh-select"
        value={state.policy}
        onChange={(v) =>
          run(async () => {
            await api.setTotpPolicy(session.token, v);
            setState({ ...state, policy: v });
            return t('set.saved');
          })
        }
        options={[
          { value: 'always', label: t('login.always') },
          { value: 'new_ip', label: t('login.newIp') },
        ]}
      />
      <p className="gh-note">{t('login.policyHint')}</p>
      {status}
    </div>
  );
}

function AutoLockField({ session }: { session: Session }) {
  const minutes = useAutoLockMinutes();
  const method = useUnlockMethod(session.email);
  if (method === 'none') return <p className="gh-note">{t('set.autoLockOff')}</p>;
  const label = (m: number) => (m === 0 ? t('set.autoLockNever') : m < 60 ? tp('dur.minutes', m) : tp('dur.hours', m / 60));
  return (
    <div className="gh-field">
      <label htmlFor="set-autolock" className="gh-label">
        {t('set.autoLockAfter')}
      </label>
      <Select
        id="set-autolock"
        className="gh-select"
        value={String(minutes)}
        onChange={(v) => setAutoLockMinutes(Number(v))}
        options={AUTO_LOCK_CHOICES.map((m) => ({ value: String(m), label: label(m) }))}
      />
      <p className="gh-note">{minutes === 0 ? t('set.autoLockNeverHint') : t('set.autoLockHint', { minutes })}</p>
    </div>
  );
}

const THEMES: ThemePref[] = ['system', 'dark', 'light'];

function MiniApp({ mode }: { mode: 'light' | 'dark' }) {
  return (
    <span className={`mini mini-${mode}`}>
      <span className="mini-side">
        <span className="mini-logo" />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`mini-nav${i === 1 ? ' on' : ''}`} />
        ))}
        <span className="mini-gap" />
        <span className="mini-nav" />
        <span className="mini-nav" />
      </span>
      <span className="mini-list">
        {['mint', 'peach', 'butter', 'lav', 'mint'].map((c, i) => (
          <span key={i} className="mini-row">
            <span className={`mini-dot ${c}`} />
            <span className="mini-text">
              <span />
              <span />
            </span>
          </span>
        ))}
      </span>
      <span className="mini-main">
        <span className="mini-btn" />
        <span className="mini-line w70" />
        <span className="mini-line w50" />
        <span className="mini-line w60" />
      </span>
    </span>
  );
}

function ThemePicker({ token }: { token: string }) {
  const theme = useThemePref();
  return (
    <div className="gh-field">
      <span className="gh-label">{t('set.theme')}</span>
      <div className="theme-picker" role="radiogroup" aria-label={t('set.theme')}>
        {THEMES.map((id) => (
          <label key={id} className={`theme-option${theme === id ? ' active' : ''}`}>
            <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => {
                setThemePref(id);
                api.setTheme(token, id).catch(() => {});
              }}
            />
            <span className={`theme-shot ${id}`} aria-hidden="true">
              {id === 'system' ? (
                <>
                  <MiniApp mode="light" />
                  <span className="theme-half">
                    <MiniApp mode="dark" />
                  </span>
                </>
              ) : (
                <MiniApp mode={id} />
              )}
            </span>
            <span className="theme-name">
              {t(`set.theme.${id}`)}
              {id === 'system' && (
                <span className="theme-help" title={t('set.themeHint')}>
                  <Icon name="help" size={13} />
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

function AppearanceSection({ token, showIcons, onChange }: { token: string; showIcons: boolean; onChange: (v: boolean) => void }) {
  return (
    <>
      <Heading>{t('set.nav.appearance')}</Heading>
      <ThemePicker token={token} />
      <Sub>{t('set.display')}</Sub>
      <Toggle id="set-icons" title={t('set.siteIcons')} hint={t('set.siteIconsHint')} checked={showIcons} onChange={onChange} />
    </>
  );
}

function DesktopSection() {
  const bridge = window.desktop!;
  const [prefs, setPrefs] = useState<DesktopSettings | null>(null);

  useEffect(() => {
    let alive = true;
    bridge.settings
      ?.get()
      .then((p) => alive && setPrefs(p))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bridge]);

  const change = (patch: Partial<Pick<DesktopSettings, 'launchAtLogin' | 'startHidden' | 'closeToTray'>>) => {
    if (!prefs || !bridge.settings) return;
    setPrefs({ ...prefs, ...patch });
    bridge.settings
      .set(patch)
      .then(setPrefs)
      .catch(() => bridge.settings?.get().then(setPrefs));
  };

  return (
    <>
      <Heading>{t('desk.title')}</Heading>
      {prefs && (
        <>
          <Sub>{t('desk.startup')}</Sub>
          <Toggle
            id="set-launch"
            title={t('desk.launch')}
            hint={prefs.launchSupported ? t('desk.launchHint') : t('desk.launchUnsupported')}
            checked={prefs.launchAtLogin}
            disabled={!prefs.launchSupported}
            onChange={(v) => change({ launchAtLogin: v })}
          />
          <Toggle
            id="set-start-hidden"
            title={t('desk.startHidden')}
            hint={t('desk.startHiddenHint')}
            checked={prefs.startHidden}
            disabled={!prefs.launchAtLogin}
            onChange={(v) => change({ startHidden: v })}
          />
          <Toggle id="set-close-tray" title={t('desk.closeToTray')} hint={t('desk.closeToTrayHint')} checked={prefs.closeToTray} onChange={(v) => change({ closeToTray: v })} />
          {bridge.quit && (
            <div className="desk-actions">
              <button type="button" className="pill" onClick={() => void bridge.quit?.()}>
                <Icon name="logout" size={16} />
                {t('desk.quit')}
              </button>
            </div>
          )}
        </>
      )}
      {bridge.updates && (
        <>
          <Sub>{t('desk.updates')}</Sub>
          <DesktopUpdates bridge={bridge.updates} />
        </>
      )}
    </>
  );
}

function TeamLogoEditor({ session, state, onChanged }: { session: Session; state: OrgState; onChanged: () => void }) {
  const [menu, setMenu] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { run, status } = useAction();
  const org = state.org;

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return run(async () => {
      throw new UserError(t('set.avatarBadFile'));
    });
    if (f.size > 10 * 1024 * 1024) return run(async () => {
      throw new UserError(t('set.avatarTooBig'));
    });
    setFile(f);
  };

  return (
    <div className="gh-avatar team-logo" ref={box}>
      <span className="gh-label">{t('set.teamLogo')}</span>
      <div className="gh-avatar-frame">
        <OrgAvatar org={org} size="lg" px={140} />
        <button type="button" className="pill gh-avatar-edit" onClick={() => setMenu(!menu)} aria-expanded={menu}>
          <Icon name="edit" size={14} /> {t('common.edit')}
        </button>
        {menu && (
          <div className="gh-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                input.current?.click();
              }}
            >
              {t('set.teamLogoUpload')}
            </button>
            {org.avatarVersion && (
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  setMenu(false);
                  run(async () => {
                    await api.deleteOrgAvatar(session.token, org.id);
                    onChanged();
                  });
                }}
              >
                {t('set.teamLogoRemove')}
              </button>
            )}
          </div>
        )}
      </div>
      <p className="gh-note">{t('set.teamLogoHint')}</p>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {status}
      {file && (
        <AvatarCropper
          file={file}
          square
          title={t('set.teamLogoCropTitle')}
          saveLabel={t('set.teamLogoSave')}
          onCancel={() => setFile(null)}
          onSave={async (image) => {
            try {
              await api.uploadOrgAvatar(session.token, org.id, image);
              onChanged();
              setFile(null);
            } catch (e) {
              throw new Error(errorMessage(e));
            }
          }}
        />
      )}
    </div>
  );
}

type TeamProfile = { name: string; description: string; website: string; contactEmail: string };

export function TeamSection({ session, state, onOrgChanged, heading = true }: { session: Session; state: OrgState; onOrgChanged: () => void; heading?: boolean }) {
  const org = state.org;
  const saved: TeamProfile = { name: org.name, description: org.description ?? '', website: org.website ?? '', contactEmail: org.contactEmail ?? '' };
  const [form, setForm] = useState<TeamProfile>(saved);
  const [flags, setFlags] = useState({ require2fa: org.require2fa, requireApproval: org.requireApproval });
  const { busy, run, status } = useAction();

  useEffect(() => {
    setFlags({ require2fa: org.require2fa, requireApproval: org.requireApproval });
  }, [org.require2fa, org.requireApproval]);

  const save = (patch: Partial<TeamProfile> & { require2fa?: boolean; requireApproval?: boolean }) =>
    run(async () => {
      await api.updateOrg(session.token, org.id, patch);
      onOrgChanged();
      return t('set.saved');
    });

  const commit = (key: keyof TeamProfile) => {
    const value = form[key].trim();
    if (value === saved[key] || busy) return;
    if (key === 'name' && !value) return setForm((f) => ({ ...f, name: saved.name }));
    if (key === 'website' && value && !/^https?:\/\/\S+$/i.test(value)) {
      const fixed = /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(value) ? `https://${value}` : null;
      if (!fixed) return run(async () => {
        throw new UserError(t('team.badWebsite'));
      });
      setForm((f) => ({ ...f, website: fixed }));
      return save({ website: fixed });
    }
    save({ [key]: value });
  };

  const field = (key: keyof TeamProfile) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
    onBlur: () => commit(key),
    onKeyDown: (e: { key: string; currentTarget: HTMLElement }) => {
      if (e.key === 'Enter' && e.currentTarget.tagName === 'INPUT') e.currentTarget.blur();
    },
    disabled: busy,
  });

  const toggle = (key: 'require2fa' | 'requireApproval', value: boolean) => {
    setFlags((f) => ({ ...f, [key]: value }));
    save({ [key]: value }).then((ok) => {
      if (!ok) setFlags((f) => ({ ...f, [key]: !value }));
    });
  };

  return (
    <>
      {heading && <Heading>{t('set.nav.team')}</Heading>}
      <div className="team-profile">
        <div className="team-profile-main gh-fields">
          <div className="gh-field">
            <label htmlFor="org-name" className="gh-label">
              {t('set.teamName')}
            </label>
            <input id="org-name" maxLength={100} {...field('name')} />
          </div>
          <div className="gh-field">
            <label htmlFor="org-desc" className="gh-label">
              {t('team.description')}
            </label>
            <textarea id="org-desc" rows={3} maxLength={300} placeholder={t('team.descriptionPh')} {...field('description')} />
            <p className="gh-note team-count">{form.description.length}/300</p>
          </div>
          <div className="team-profile-pair">
            <div className="gh-field">
              <label htmlFor="org-site" className="gh-label">
                {t('team.website')}
              </label>
              <input id="org-site" type="url" inputMode="url" placeholder="https://studio.com" maxLength={200} {...field('website')} />
            </div>
            <div className="gh-field">
              <label htmlFor="org-mail" className="gh-label">
                {t('team.contactEmail')}
              </label>
              <input id="org-mail" type="email" placeholder="hello@studio.com" maxLength={254} {...field('contactEmail')} />
            </div>
          </div>
          <p className="gh-note">{t('team.autosave')}</p>
          {status}
        </div>
        <aside className="team-profile-side">
          <TeamLogoEditor session={session} state={state} onChanged={onOrgChanged} />
          <dl className="team-facts">
            <div>
              <dt>{t('team.owner')}</dt>
              <dd title={org.ownerEmail ?? ''}>{org.ownerEmail ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('team.created')}</dt>
              <dd>{org.createdAt ? fmtDate(org.createdAt) : '—'}</dd>
            </div>
            <div>
              <dt>{t('team.membersShort')}</dt>
              <dd>{org.memberCount ?? '—'}</dd>
            </div>
          </dl>
        </aside>
      </div>
      <Sub>{t('set.security')}</Sub>
      <div className="setting-cards">
        <SettingCard
          icon="shield"
          title={t('set.require2fa')}
          hint={t('set.require2faHint')}
          checked={flags.require2fa}
          disabled={busy}
          onChange={(v) => toggle('require2fa', v)}
        />
        <SettingCard
          icon="check"
          title={t('chg.setting')}
          hint={t('chg.settingHint')}
          checked={flags.requireApproval}
          disabled={busy}
          onChange={(v) => toggle('requireApproval', v)}
        />
      </div>
    </>
  );
}

function SettingCard({
  icon,
  title,
  hint,
  checked,
  disabled,
  onChange,
}: {
  icon: IconName;
  title: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={checked ? 'setting-card on' : 'setting-card'}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="unlock-icon">
        <Icon name={icon} size={16} />
      </span>
      <span className="unlock-text">
        <span className="unlock-title">{title}</span>
        <span className="gh-note">{hint}</span>
      </span>
      <span className="switch" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}

export function SettingsPage(props: Props) {
  const { session, state, avatarVersion, onAvatarChanged, showIcons, onShowIconsChange, onOrgChanged, onPasswordChanged, onBack, onImported } = props;
  const [section, setSectionState] = useState<Section>(props.initialSection ?? 'profile');
  const setSection = (next: Section) => {
    setSectionState(next);
    props.onSectionChange?.(next);
  };
  useEffect(() => {
    if (props.initialSection) setSectionState(props.initialSection);
  }, [props.initialSection]);
  const isOwner = !!state?.org.perms.includes('team.settings');
  const canImport = !!state && (can(state.org, 'folders.create') || state.projects.some((p) => p.key && canIn(p, 'create')));
  const [dataTab, setDataTab] = useState<'import' | 'export'>(canImport ? 'import' : 'export');

  const nav: { id: Section; icon: IconName; label: string }[] = [
    { id: 'profile', icon: 'user', label: t('set.nav.profile') },
    { id: 'security', icon: 'shield', label: t('set.nav.security') },
    { id: 'appearance', icon: 'layout', label: t('set.nav.appearance') },
    ...(window.desktop ? [{ id: 'desktop' as const, icon: 'monitor' as const, label: t('set.nav.desktop') }] : []),
  ];

  return (
    <div className="page settings">
      <header className="gh-head">
        <button className="icon-btn back-btn" onClick={onBack} aria-label={t('common.back')}>
          <Icon name="back" />
        </button>
        <UserAvatar userId={session.userId} email={session.email} version={avatarVersion} size={48} />
        <div className="gh-head-text">
          <h1 title={session.email}>{session.email}</h1>
          <p className="note">{t('set.personal')}</p>
        </div>
      </header>

      <div className="gh-layout">
        <nav className="gh-nav" aria-label={t('set.title')}>
          {nav.map((n) => (
            <button key={n.id} className={section === n.id ? 'active' : ''} onClick={() => setSection(n.id)}>
              <Icon name={n.icon} size={16} />
              {n.label}
            </button>
          ))}
          {state && (
            <>
              <span className="gh-nav-group">{state!.org.name}</span>
              <button data-tour="import" className={section === 'import' ? 'active' : ''} onClick={() => setSection('import')}>
                <Icon name="upload" size={16} />
                {t('set.nav.data')}
              </button>
            </>
          )}
          <span className="gh-version">{APP_NAME} · {t('set.version', { version: APP_BUILD })}</span>
        </nav>

        <section className="gh-content">
          {section === 'profile' && <ProfileSection session={session} version={avatarVersion} onChanged={onAvatarChanged} />}
          {section === 'security' && <SecuritySection session={session} onOrgChanged={onOrgChanged} onPasswordChanged={onPasswordChanged} />}
          {section === 'desktop' && window.desktop && <DesktopSection />}
          {section === 'appearance' && <AppearanceSection token={session.token} showIcons={showIcons} onChange={onShowIconsChange} />}
          {section === 'import' && state && (
            <>
              <Heading>{t('set.nav.data')}</Heading>
              <div className="tabs sec-tabs" role="tablist">
                {canImport && (
                  <button role="tab" aria-selected={dataTab === 'import'} className={dataTab === 'import' ? 'active' : ''} onClick={() => setDataTab('import')}>
                    <Icon name="upload" size={16} />
                    {t('data.import')}
                  </button>
                )}
                <button role="tab" aria-selected={dataTab === 'export'} className={dataTab === 'export' ? 'active' : ''} onClick={() => setDataTab('export')}>
                  <Icon name="download" size={16} />
                  {t('data.export')}
                </button>
              </div>
              {dataTab === 'import' && canImport && <ImportSection key={state.org.id} session={session} state={state} onDone={onImported} />}
              {dataTab === 'export' && <ExportSection key={state.org.id} session={session} state={state} favorites={props.favorites} />}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
