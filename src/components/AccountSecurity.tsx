import { createRecoveryKit } from '../core/index.js';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type SessionInfo } from '../api';
import { fmtDate, fmtDateTime, t, tp } from '../i18n';
import { getUnlock } from '../persist';
import type { Session } from '../session';
import { confirmAction } from './Confirm';
import { SkeletonRows } from './Skeleton';
import { Icon, type IconName } from './Icon';
import { SecretSheet } from './SecretSheet';
import { verifyMaster } from '../secretKey';

type Me = Awaited<ReturnType<typeof api.me>>;

export function useMe(session: Session) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .me(session.token)
        .then((m) => alive && setMe(m))
        .catch(() => {});
    load();
    window.addEventListener('passtuck:tfa-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('passtuck:tfa-changed', load);
    };
  }, [session.token]);
  return [me, setMe] as const;
}

export function PasswordConfirm({
  id,
  busy,
  label,
  onSubmit,
  onCancel,
}: {
  id: string;
  busy: boolean;
  label: string;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState('');
  return (
    <form
      className="gh-box-body gh-fields"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit(password);
      }}
    >
      <div className="gh-field">
        <label htmlFor={id} className="gh-label">
          {t('auth.masterPassword')}
        </label>
        <input id={id} type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="actions start">
        <button type="button" className="pill" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </button>
        <button className="pill primary" type="submit" disabled={busy || !password}>
          {busy ? t('common.loading') : label}
        </button>
      </div>
    </form>
  );
}

export function RecoveryBlock({ session }: { session: Session }) {
  const [me, setMe] = useMe(session);
  const [mode, setMode] = useState<'idle' | 'password' | 'show'>('idle');
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const created = me?.recoveryCreatedAt ?? null;

  async function generate(password: string) {
    setBusy(true);
    setError(null);
    try {
      const { authHash, raw } = await verifyMaster(session, password);
      const kit = await createRecoveryKit(raw);
      raw.fill(0);
      await api.setRecovery(session.token, { authHash, recoveryAuth: kit.recoveryAuth, recoveryKey: kit.recoveryKey });
      setCode(kit.code);
      setMode('show');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="gh-note">{t('rk.hint')}</p>
      <div className="gh-box">
        <div className="gh-box-row">
          <div className="gh-box-text">
            <span className="gh-box-title">
              {t('rk.title')}
              {me && <span className={`gh-pill${created ? ' on' : ' warn'}`}>{created ? t('rk.on') : t('rk.off')}</span>}
            </span>
            <span className="gh-note">{created ? t('rk.created', { date: fmtDate(created) }) : t('rk.missing')}</span>
          </div>
          {mode === 'idle' && me && (
            <button className={created ? 'pill' : 'pill primary'} onClick={() => setMode('password')}>
              {created ? t('rk.regenerate') : t('rk.create')}
            </button>
          )}
        </div>
        {mode === 'password' && (
          <PasswordConfirm id="rk-pw" busy={busy} label={created ? t('rk.regenerate') : t('rk.create')} onSubmit={generate} onCancel={() => setMode('idle')} />
        )}
        {mode === 'show' && code && (
          <div className="gh-box-body">
            <p className="gh-note">{created ? t('rk.replaced') : t('rk.showHint')}</p>
            <SecretSheet
              kind="key"
              values={[code]}
              email={session.email}
              doneLabel={t('common.done')}
              onDone={() => {
                setCode(null);
                setMode('idle');
                setMe(me ? { ...me, recoveryCreatedAt: new Date().toISOString() } : me);
              }}
            />
          </div>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </>
  );
}

export function BackupCodesBlock({ session }: { session: Session }) {
  const [me, setMe] = useMe(session);
  const [mode, setMode] = useState<'idle' | 'password' | 'show'>('idle');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me?.twoFactorEnabled) return null;
  const left = me.backupCodesLeft;

  async function generate(password: string) {
    setBusy(true);
    setError(null);
    try {
      const { authHash, raw } = await verifyMaster(session, password);
      raw.fill(0);
      const r = await api.backupCodes(session.token, authHash);
      setCodes(r.codes);
      setMode('show');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="gh-box">
        <div className="gh-box-row">
          <div className="gh-box-text">
            <span className="gh-box-title">
              {t('bc.title')}
              <span className={`gh-pill${left > 2 ? ' on' : ' warn'}`}>{t('bc.left', { count: left })}</span>
            </span>
            <span className="gh-note">{t('bc.hint')}</span>
          </div>
          {mode === 'idle' && (
            <button className="pill" onClick={() => setMode('password')}>
              {t('bc.regenerate')}
            </button>
          )}
        </div>
        {mode === 'password' && <PasswordConfirm id="bc-pw" busy={busy} label={t('bc.regenerate')} onSubmit={generate} onCancel={() => setMode('idle')} />}
        {mode === 'show' && codes && (
          <div className="gh-box-body">
            <p className="gh-note">{t('bc.replaced')}</p>
            <SecretSheet
              kind="codes"
              values={codes}
              email={session.email}
              doneLabel={t('common.done')}
              onDone={() => {
                setCodes(null);
                setMode('idle');
                setMe({ ...me, backupCodesLeft: codes.length });
              }}
            />
          </div>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </>
  );
}

export function describeAgent(ua: string | null, kind?: SessionInfo['kind']): { name: string; icon: IconName } {
  const s = ua ?? '';
  const mobile = /Android|iPhone|iPad|Mobile/i.test(s);
  const os = /Windows/i.test(s)
    ? 'Windows'
    : /iPhone|iPad/i.test(s)
      ? 'iOS'
      : /Mac OS X|Macintosh/i.test(s)
        ? 'macOS'
        : /Android/i.test(s)
          ? 'Android'
          : /Linux/i.test(s)
            ? 'Linux'
            : '';
  const desktop = /Electron|Passtuck/i.test(s);
  const browser = /Edg\//.test(s)
      ? 'Edge'
      : /OPR\//.test(s)
        ? 'Opera'
        : /Firefox\//.test(s)
          ? 'Firefox'
          : /Chrome\//.test(s)
            ? 'Chrome'
            : /Safari\//.test(s)
              ? 'Safari'
              : t('ses.unknown');
  if (desktop) return { name: [t('ses.desktopApp'), os].filter(Boolean).join(' · '), icon: 'monitor' };
  const client = kind === 'extension' ? t('ses.extension') : t('ses.web');
  return { name: [client, browser, os].filter(Boolean).join(' · '), icon: kind === 'extension' ? 'link' : mobile ? 'phone' : 'globe' };
}

export function SessionsBlock({ session }: { session: Session }) {
  const [list, setList] = useState<SessionInfo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [noting, setNoting] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = () =>
    api
      .sessions(session.token)
      .then(setList)
      .catch((e) => setError(errorMessage(e)));

  useEffect(() => {
    load();
  }, [session.token]);

  async function revoke(s: SessionInfo) {
    setBusy(s.id);
    setError(null);
    setMessage(null);
    try {
      await api.revokeSession(session.token, s.id);
      await load();
      setMessage(t('ses.revoked'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function saveNote(id: string) {
    setBusy(id);
    setError(null);
    setMessage(null);
    try {
      await api.labelSession(session.token, id, note.trim());
      await load();
      setNoting(null);
      setMessage(t('ses.noteSaved'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function revokeOthers() {
    if (!(await confirmAction(t('ses.othersText'), { title: t('ses.othersTitle'), confirmLabel: t('ses.othersConfirm'), danger: true }))) return;
    setBusy('all');
    setError(null);
    setMessage(null);
    try {
      const keep = (await getUnlock(session.email))?.deviceId;
      const r = await api.revokeOtherSessions(session.token, keep);
      await load();
      setMessage(r.count ? tp('ses.othersDone', r.count) : t('ses.othersLocked'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <p className="gh-note">{t('ses.hint')}</p>
      <div className="ses-list">
        {list === null && <SkeletonRows count={3} />}
        {list?.map((s) => {
          const agent = describeAgent(s.userAgent, s.kind);
          return (
            <div key={s.id} className={`ses-row${s.current ? ' current' : ''}`}>
              <span className="unlock-icon">
                <Icon name={agent.icon} size={16} />
              </span>
              <span className="ses-text">
                <span className="ses-title">
                  {agent.name}
                  {s.current && <span className="gh-pill on">{t('ses.current')}</span>}
                  {s.label && noting !== s.id && <span className="gh-pill ses-note">{s.label}</span>}
                </span>
                {noting === s.id && (
                  <form
                    className="ses-note-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveNote(s.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return;
                      e.stopPropagation();
                      setNoting(null);
                    }}
                  >
                    <input autoFocus maxLength={40} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('ses.notePh')} aria-label={t('ses.note')} />
                    <button type="submit" className="primary pill" disabled={busy !== null}>
                      {t('common.save')}
                    </button>
                    <button type="button" className="pill" onClick={() => setNoting(null)}>
                      {t('common.cancel')}
                    </button>
                  </form>
                )}
                <span className="gh-note">
                  {[s.ip, s.current ? t('ses.activeNow') : t('ses.lastSeen', { date: fmtDateTime(s.lastSeenAt) }), t('ses.since', { date: fmtDateTime(s.createdAt) })]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              {noting !== s.id && (
                <button
                  className="icon-btn"
                  disabled={busy !== null}
                  onClick={() => {
                    setNoting(s.id);
                    setNote(s.label ?? '');
                  }}
                  title={t('ses.note')}
                  aria-label={t('ses.note')}
                >
                  <Icon name="tag" size={16} />
                </button>
              )}
              {!s.current && noting !== s.id && (
                <button className="pill" disabled={busy !== null} onClick={() => revoke(s)}>
                  {t('ses.revoke')}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {list && (
        <div>
          <button className="pill danger" disabled={busy !== null} onClick={revokeOthers}>
            <Icon name="logout" size={15} /> {t('ses.revokeOthers')}
          </button>
        </div>
      )}
      {message && <p className="callout ok">{message}</p>}
      {error && <p className="error">{error}</p>}
    </>
  );
}
