import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthView, type AuthIntent } from './components/AuthView';
import { BannedView } from './components/BannedView';
import { ConfirmHost } from './components/Confirm';
import { DesktopPrompts } from './components/DesktopPrompts';
import { ExtensionLinkDialog } from './components/ExtensionLinkDialog';
import { InstallHint } from './components/InstallHint';
import { Wordmark } from './components/Brand';
import { RequestPage } from './components/RequestPage';
import { Workspace } from './components/Workspace';
import { AppSkeleton } from './components/Skeleton';
import { APP_NAME, AUTO_LOCK_MS } from './config';
import { useAutoLockMinutes } from './autolock';
import { useActivity, useIdleTimer } from './hooks';
import { clearSession, loadBannedSession, loadOtherSessions, loadSession, rememberEmail, saveBannedSession, saveSession } from './persist';
import { currentUnlockMethod } from './unlock';
import type { Session } from './session';
import { currentCredentials } from './secretKey';
import { getLocale, isLocale, localeFromSite, setLocale, t, useLocale, type Key } from './i18n';
import { api } from './api';
import { OFFLINE_TOKEN } from './offline';
import { deleteCopy } from './offlineStore';
import { forgetOfflineLogin } from './offlineVault';
import { getThemePref, isThemePref, setThemePref } from './theme';
import { isLinkRequest, type LinkRequest } from './extensionLink';
import { hasPendingCode, resetPromo, startsWithSignup, syncPromo } from './promo';
import { PromoDialog } from './components/PromoDialog';
import { isAuthRoute, navigate, parseRoute, usePath, type Route } from './route';

type Link = { kind: 'request' | 'invite'; id: string; token: string };

function parseLink(): Link | null {
  const m = /^\/(request|invite)\/([0-9a-f-]{36})\/?$/i.exec(location.pathname);
  const token = location.hash.slice(1);
  if (!m || !/^[A-Za-z0-9_-]{20,128}$/.test(token)) return null;
  return { kind: m[1] as Link['kind'], id: m[2]!, token };
}

const initialLink = parseLink();
if (initialLink?.kind === 'invite') history.replaceState(null, '', '/');

export function App() {
  useLocale();
  const [session, setSession] = useState<Session | null>(null);
  const [others, setOthers] = useState<Session[]>([]);
  const [restoring, setRestoring] = useState(initialLink?.kind !== 'request');
  const [notice, setNotice] = useState<string | null>(null);
  const [invite, setInvite] = useState(initialLink?.kind === 'invite' ? initialLink : null);
  const [authIntent, setAuthIntent] = useState<{ intent: AuthIntent; n: number }>({ intent: startsWithSignup ? { kind: 'create' } : { kind: 'unlock' }, n: 0 });
  const [noLock, setNoLock] = useState(false);
  const [banned, setBanned] = useState<Session | null>(null);
  const [linkRequest, setLinkRequest] = useState<LinkRequest | null>(null);
  const handledLinks = useRef(new Set<string>());

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.origin === location.origin && isLinkRequest(e.data) && !handledLinks.current.has(e.data.state)) {
        const request = e.data;
        setLinkRequest((cur) => (cur?.state === request.state ? cur : request));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!restoring) return;
    Promise.all([loadSession(), loadOtherSessions(), loadBannedSession()]).then(([s, rest, b]) => {
      if (b && !s) {
        setBanned(b);
        navigate('/blocked', true);
      }
      if (s) {
        setSession(s);
        setOthers(rest.filter((o) => o.email !== s.email));
        api
          .me(s.token)
          .then((me) => {
            if (localeFromSite()) api.setLocale(s.token, getLocale()).catch(() => {});
            else if (isLocale(me.locale)) setLocale(me.locale);
            if (isThemePref(me.theme)) setThemePref(me.theme);
            else api.setTheme(s.token, getThemePref()).catch(() => {});
          })
          .catch(() => {});
      }
      setRestoring(false);
    });
  }, [restoring]);

  useEffect(() => {
    if (!session) return setNoLock(false);
    let alive = true;
    const load = () => currentUnlockMethod(session.email).then((m) => alive && setNoLock(m === 'none'));
    load();
    window.addEventListener('passtuck:unlock-changed', load);
    return () => {
      alive = false;
      window.removeEventListener('passtuck:unlock-changed', load);
    };
  }, [session, authIntent.n]);

  const ttl = noLock ? 30 * 24 * 3600_000 : AUTO_LOCK_MS;

  useEffect(() => {
    if (banned) void saveBannedSession(banned);
  }, [banned]);

  useEffect(() => {
    if (session) void saveSession(session, others, ttl);
  }, [session, others, ttl]);

  useEffect(() => {
    if (session) rememberEmail(session.email);
  }, [session]);

  useEffect(() => {
    if (session) void currentCredentials(session).catch(() => {});
  }, [session?.token]);

  useEffect(() => {
    if (session) void syncPromo(session);
  }, [session?.userId]);

  useEffect(() => {
    if (!session) return;
    const onFocus = () => {
      if (hasPendingCode()) void syncPromo(session);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [session]);

  const unlock = useCallback((s: Session) => {
    setNotice(null);
    if (!localeFromSite() && isLocale(s.locale)) setLocale(s.locale);
    else api.setLocale(s.token, getLocale()).catch(() => {});
    api
      .me(s.token)
      .then(async (me) => {
        if (isThemePref(me.theme)) setThemePref(me.theme);
        else await api.setTheme(s.token, getThemePref());
      })
      .catch(() => {});
    setOthers((prev) => prev.filter((o) => o.email !== s.email));
    setSession(s);
  }, []);
  const open = useRef<Session[]>([]);
  open.current = [...(session ? [session] : []), ...others];
  const lock = useCallback(() => {
    for (const s of open.current) api.logout(s.token).catch(() => {});
    setAuthIntent((a) => ({ intent: { kind: 'unlock', locked: true }, n: a.n + 1 }));
    setSession(null);
    setOthers([]);
    void clearSession();
    resetPromo();
    forgetOfflineLogin();
  }, []);
  const switchAccount = useCallback(
    (intent: AuthIntent) => {
      const target = intent.kind === 'unlock' && intent.email ? others.find((o) => o.email === intent.email) : undefined;
      const rest = [...others.filter((o) => o.email !== target?.email), ...(session ? [session] : [])];
      if (target) {
        setOthers(rest);
        setSession(target);
        return;
      }
      setOthers(rest);
      setSession(null);
      setAuthIntent((a) => ({ intent, n: a.n + 1 }));
    },
    [session, others],
  );
  const resume = useCallback(
    (email: string) => {
      const target = others.find((o) => o.email === email);
      if (!target) return;
      setOthers(others.filter((o) => o.email !== email));
      setSession(target);
    },
    [others],
  );
  const passwordChanged = useCallback(() => {
    lock();
    setNotice(t('auth.passwordChanged'));
  }, [lock]);

  const autoLock = useAutoLockMinutes();
  useIdleTimer((session !== null || others.length > 0) && autoLock > 0 && !noLock, autoLock * 60_000, lock);
  const touch = useCallback(() => {
    if (session) void saveSession(session, others, ttl);
  }, [session, others, ttl]);
  useActivity(session !== null, 30_000, touch);

  const route = parseRoute(usePath());
  usePageMeta(initialLink?.kind === 'request' ? null : route);

  if (initialLink?.kind === 'request') return <RequestPage id={initialLink.id} token={initialLink.token} />;
  if (restoring)
    return (
      <div className="app-body">
        <AppSkeleton />
      </div>
    );
  if (route.kind === 'notFound') return <NotFound />;

  return (
    <>
      {window.desktop && <TitleBar />}
      <div className="app-body">
        {banned && !session ? (
          <BannedView
            session={banned}
            onExit={() => {
              setBanned(null);
              void clearSession();
              navigate('/login', true);
            }}
          />
        ) : session ? (
          <Workspace
            key={session.token === OFFLINE_TOKEN ? `${session.userId}:offline` : session.userId}
            session={session}
            invite={invite}
            onInviteHandled={() => setInvite(null)}
            onLock={lock}
            onSignedIn={unlock}
            onPasswordChanged={passwordChanged}
            onSwitchAccount={switchAccount}
            openAccounts={others.map((o) => o.email)}
          />
        ) : (
          <AuthView
            key={authIntent.n}
            intent={authIntent.intent}
            onUnlocked={unlock}
            invite={invite}
            notice={notice ?? (linkRequest ? t('ext.signIn') : null)}
            openAccounts={others.map((o) => o.email)}
            onResume={resume}
            onBanned={(b) => {
              void deleteCopy(b.email);
              setBanned(b);
              navigate('/blocked', true);
            }}
          />
        )}
      </div>
      {session && linkRequest && <ExtensionLinkDialog key={linkRequest.state} session={session} request={linkRequest} onClose={() => {
            handledLinks.current.add(linkRequest.state);
            setLinkRequest(null);
          }} />}
      {session && <PromoDialog session={session} />}
      <ConfirmHost />
      <InstallHint />
      {window.desktop?.prompts && <DesktopPrompts />}
    </>
  );
}

const TITLES: Partial<Record<Route['kind'], Key>> = {
  login: 'auth.loginTitle',
  signup: 'auth.registerTitle',
  recover: 'rec.title',
  settings: 'ws.settings',
  team: 'ws.team',
  trash: 'ws.trash',
  log: 'ws.log',
  favorites: 'fav.title',
  search: 'search.title',
  report: 'rep.nav',
  approvals: 'chg.nav',
  billing: 'bill.title',
  notFound: 'nf.title',
  blocked: 'ban.pageTitle',
};

function usePageMeta(route: Route | null) {
  const locale = useLocale();
  useEffect(() => {
    if (!route) return;
    const key = TITLES[route.kind];
    document.title = key ? `${t(key)} — ${APP_NAME}` : APP_NAME;
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      document.head.appendChild(robots);
    }
    robots.content = isAuthRoute(route) && route.kind !== 'recover' ? 'index, follow' : 'noindex, nofollow';
  }, [route?.kind, locale]);
}

function NotFound() {
  return (
    <div className="app-body">
      <div className="empty big">
        <h2>{t('nf.title')}</h2>
        <p>{t('nf.text')}</p>
        <button
          className="primary"
          onClick={() => navigate('/')}
        >
          {t('nf.home')}
        </button>
      </div>
    </div>
  );
}

function TitleBar() {
  return (
    <header className="titlebar">
      <Wordmark height={20} title={APP_NAME} />
    </header>
  );
}
