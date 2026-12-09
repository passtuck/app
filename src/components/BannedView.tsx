import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, ApiError, errorMessage, subscribeEvents, type BanInfo, type OrgInfo } from '../api';
import { APP_NAME } from '../config';
import { fmtDate, fmtTime, t } from '../i18n';
import type { Session } from '../session';
import { loadOrg, type OrgState } from '../workspace';
import { AuthScenery } from './AuthScenery';
import { Wordmark } from './Brand';
import { Dialog } from './Dialog';
import { ExportSection } from './ExportSection';
import { Icon } from './Icon';
import { LanguagePicker } from './LanguagePicker';
import { Select } from './Select';

const POLL_MS = 60_000;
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
    const stop = subscribeEvents(
      session.token,
      (e) => {
        if (e.type === 'ban' || e.type === 'sessions') load();
      },
      load,
    );
    return () => {
      alive = false;
      window.clearInterval(timer);
      stop();
    };
  }, [session.token]);

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [ban?.messages.length]);

  async function send(e: FormEvent | KeyboardEvent) {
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

  const open = ban?.status === 'open';

  return (
    <main className="auth banned">
      <AuthScenery />
      <div className="card banned-card">
        <LanguagePicker />
        <header className="banned-head">
          <Wordmark height={44} title={APP_NAME} />
          <h1>{t('ban.title')}</h1>
          <p>{t('ban.lead', { email: session.email })}</p>
          {ban && <span className={`banned-status${open ? '' : ' final'}`}>{open ? t('ban.statusOpen') : t('ban.statusFinal')}</span>}
        </header>

        {!ban ? (
          error ? <p className="error">{error}</p> : <p className="banned-loading">{t('common.loading')}</p>
        ) : (
          <>
            <section className="banned-section" aria-labelledby="ban-letter-title">
              <div className="banned-section-head">
                <h2 id="ban-letter-title">{t('ban.letterTitle')}</h2>
                <time dateTime={ban.createdAt}>{fmtDate(ban.createdAt)}</time>
              </div>
              <article className="ban-letter">
                <p className="ban-letter-body">{ban.message || t('ban.defaultLetter')}</p>
                <footer>{t('ban.signature')}</footer>
              </article>
            </section>

            <section className="banned-section" aria-labelledby="ban-chat-title">
              <div className="banned-section-head">
                <h2 id="ban-chat-title">{t('ban.chatTitle')}</h2>
              </div>
              <div className="ban-chat">
                <div className="ban-thread" aria-live="polite">
                  {ban.messages.length === 0 ? (
                    <p className="ban-thread-empty">{open ? t('ban.chatEmpty') : t('ban.chatEmptyClosed')}</p>
                  ) : (
                    ban.messages.map((m, i) => {
                      const day = fmtDate(m.at);
                      const newDay = i === 0 || fmtDate(ban.messages[i - 1]!.at) !== day;
                      return (
                        <Fragment key={m.id}>
                          {newDay && <span className="ban-day">{day}</span>}
                          <div className={`ban-msg ${m.fromSupport ? 'support' : 'mine'}`}>
                            <span className="ban-msg-who">{m.fromSupport ? t('ban.support') : t('ban.you')}</span>
                            <p>{m.body}</p>
                            <time dateTime={m.at} title={day}>
                              {fmtTime(m.at)}
                            </time>
                          </div>
                        </Fragment>
                      );
                    })
                  )}
                  <div ref={threadEnd} />
                </div>
                {open ? (
                  <form className="ban-composer" onSubmit={send}>
                    <textarea
                      id="ban-reply"
                      rows={3}
                      maxLength={MAX_MESSAGE}
                      value={text}
                      placeholder={t('ban.replyPh')}
                      aria-label={t('ban.replyLabel')}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(e);
                      }}
                    />
                    <div className="ban-composer-foot">
                      <span>{t('ban.replyHint')}</span>
                      <button className="primary" type="submit" disabled={sending || !text.trim()}>
                        {sending ? t('ban.sending') : t('ban.send')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="ban-closed">{t('ban.chatClosed')}</p>
                )}
              </div>
              {error && <p className="error">{error}</p>}
            </section>

            {ban.allowBackup && (
              <section className="banned-section" aria-labelledby="ban-backup-title">
                <div className="banned-section-head">
                  <h2 id="ban-backup-title">{t('ban.backupTitle')}</h2>
                </div>
                <p className="banned-note">{t('ban.backupText')}</p>
                <button type="button" className="banned-wide banned-backup" onClick={() => setBackup(true)}>
                  <Icon name="download" size={16} /> {t('ban.backupOpen')}
                </button>
              </section>
            )}
          </>
        )}

        <button type="button" className="banned-wide banned-exit" onClick={exit}>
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
