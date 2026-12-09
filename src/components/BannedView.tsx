import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage, type BanInfo, type OrgInfo } from '../api';
import { APP_NAME } from '../config';
import { fmtDate, fmtDateTime, t } from '../i18n';
import type { Session } from '../session';
import { loadOrg, type OrgState } from '../workspace';
import { AuthScenery } from './AuthScenery';
import { AutoTextarea } from './AutoTextarea';
import { Wordmark } from './Brand';
import { Dialog } from './Dialog';
import { ExportSection } from './ExportSection';
import { Icon } from './Icon';
import { LanguagePicker } from './LanguagePicker';
import { Select } from './Select';

const POLL_MS = 15_000;
const MAX_MESSAGE = 2000;

export function BannedView({ session, onExit }: { session: Session; onExit: () => void }) {
  const [ban, setBan] = useState<BanInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [backup, setBackup] = useState(false);
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .ban(session.token)
        .then((b) => alive && setBan(b))
        .catch((err) => {
          if (!alive) return;
          if (err instanceof ApiError && (err.status === 401 || err.code === 'not_banned')) onExit();
          else setError(errorMessage(err));
        });
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [session.token]);

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [ban?.messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      await api.appealBan(session.token, body);
      setText('');
      setBan(await api.ban(session.token));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  async function exit() {
    await api.logout(session.token).catch(() => {});
    onExit();
  }

  return (
    <main className="auth banned">
      <AuthScenery />
      <div className="card auth-card banned-card">
        <LanguagePicker />
        <div className="auth-brand">
          <Wordmark height={30} title={APP_NAME} />
          <h1>{t('ban.title')}</h1>
          <p>{t('ban.lead', { email: session.email })}</p>
        </div>

        {!ban ? (
          error ? <p className="error">{error}</p> : <p className="empty small">{t('common.loading')}</p>
        ) : (
          <>
            <article className="ban-letter" aria-label={t('ban.letterTitle')}>
              <header>
                <span className="ban-letter-icon" aria-hidden="true">
                  <Icon name="shield" size={16} />
                </span>
                <span>
                  <strong>{t('ban.letterTitle')}</strong>
                  <time dateTime={ban.createdAt}>{fmtDate(ban.createdAt)}</time>
                </span>
              </header>
              <p className="ban-letter-body">{ban.message || t('ban.defaultLetter')}</p>
              <footer>{t('ban.signature')}</footer>
            </article>

            {ban.messages.length > 0 && (
              <div className="ban-thread" aria-live="polite">
                {ban.messages.map((m) => (
                  <div key={m.id} className={`ban-msg ${m.fromSupport ? 'support' : 'mine'}`}>
                    <span className="ban-msg-who">{m.fromSupport ? t('ban.support') : t('ban.you')}</span>
                    <p>{m.body}</p>
                    <time dateTime={m.at}>{fmtDateTime(m.at)}</time>
                  </div>
                ))}
                <div ref={threadEnd} />
              </div>
            )}

            {ban.status === 'open' ? (
              <form className="ban-reply" onSubmit={send}>
                <label htmlFor="ban-reply">{ban.messages.some((m) => !m.fromSupport) ? t('ban.replyMore') : t('ban.replyLabel')}</label>
                <AutoTextarea
                  id="ban-reply"
                  minRows={3}
                  maxLength={MAX_MESSAGE}
                  value={text}
                  placeholder={t('ban.replyPh')}
                  onChange={(e) => setText(e.target.value)}
                />
                <button className="primary" type="submit" disabled={sending || !text.trim()}>
                  {sending ? t('ban.sending') : t('ban.send')}
                </button>
              </form>
            ) : (
              <p className="callout warn">{t('ban.final')}</p>
            )}

            {error && <p className="error">{error}</p>}

            {ban.allowBackup && (
              <section className="ban-backup">
                <div>
                  <strong>{t('ban.backupTitle')}</strong>
                  <p>{t('ban.backupText')}</p>
                </div>
                {!backup && (
                  <button type="button" className="pill" onClick={() => setBackup(true)}>
                    <Icon name="download" size={15} /> {t('ban.backupOpen')}
                  </button>
                )}
              </section>
            )}
          </>
        )}

        <button type="button" className="link auth-switch" onClick={exit}>
          {t('ban.exit')}
        </button>
      </div>
      {backup && ban?.allowBackup && <BackupDialog session={session} onClose={() => setBackup(false)} />}
    </main>
  );
}

function BackupDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const [orgs, setOrgs] = useState<OrgInfo[] | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [state, setState] = useState<OrgState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .orgs(session.token)
      .then((list) => {
        const usable = list.filter((o) => o.status === 'active' && o.orgKey);
        setOrgs(usable);
        setOrgId(usable[0]?.id ?? null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [session.token]);

  useEffect(() => {
    const org = orgs?.find((o) => o.id === orgId);
    if (!org) return;
    setState(null);
    loadOrg(session, org)
      .then(setState)
      .catch((err) => setError(errorMessage(err)));
  }, [orgId, orgs]);

  return (
    <Dialog title={t('ban.backupTitle')} onClose={onClose} wide>
      <div className="stack">
        {error && <p className="error">{error}</p>}
        {orgs && orgs.length === 0 && <p className="empty small">{t('ban.backupEmpty')}</p>}
        {orgs && orgs.length > 1 && (
          <Select
            ariaLabel={t('ban.backupTeam')}
            value={orgId ?? ''}
            onChange={setOrgId}
            options={orgs.map((o) => ({ value: o.id, label: o.name }))}
          />
        )}
        {orgId && !state && !error && <p className="empty small">{t('common.loading')}</p>}
        {state && <ExportSection key={state.org.id} session={session} state={state} favorites={new Set()} />}
      </div>
    </Dialog>
  );
}
