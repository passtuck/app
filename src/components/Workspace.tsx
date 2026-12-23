import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from 'react';
import { api, ApiError, errorMessage, subscribeEvents, type OrgInfo } from '../api';
import { APP_NAME, CLIPBOARD_CLEAR_MS } from '../config';
import { copySecret } from '../hooks';
import { t } from '../i18n';
import { OFFLINE_TOKEN, reportNetwork, useOffline } from '../offline';
import { offlineEnabled } from '../offlineStore';
import { attachOffline, serverReachable, signInAgain, syncOffline } from '../offlineVault';
import type { Session } from '../session';
import { AvatarContext, clearAvatars } from '../avatars';
import { clearIcons, getShowIcons, IconContext, saveShowIcons } from '../siteIcons';
import {
  createClient,
  createOrg,
  byName,
  createProject,
  can,
  canIn,
  loadItems,
  moveItem,
  loadOrg,
  readOnlyOrg,
  readOnlyState,
  renameClient,
  runKeyTasks,
  sealLabel,
  updateProject,
  type ClientNode,
  type DecryptedItem,
  type OrgState,
  type ProjectNode,
} from '../workspace';
import { AccessDialog } from './AccessDialog';
import type { Section as SettingsSection } from './SettingsPage';
import { TrashView } from './TrashView';
import { BillingView } from './BillingView';
import { CollectionView, matchEntry, useAllItems } from './CollectionView';
import { SecurityReport } from './SecurityReport';
import { ApprovalsView } from './ApprovalsView';
import { AccountMenu } from './AccountMenu';
import { PromoBadge } from './PromoDialog';
import { PlanTop } from './PlanBadge';
import type { AuthIntent } from './AuthView';
import { confirmAction } from './Confirm';
import { Dialog } from './Dialog';
import { Wordmark } from './Brand';
import { Icon } from './Icon';
import { LogView } from './LogView';
import { ProjectView } from './ProjectView';
import { OrgSwitcher } from './OrgSwitcher';
import { SettingsPage } from './SettingsPage';
import { EntryIcon } from './CardVisual';
import { TeamView } from './TeamView';
import { TwoFactorSetup } from './TwoFactorSetup';
import { Tour } from './Tour';
import { MobileNav } from './MobileNav';
import { EmptyHint } from './EmptyHint';
import { PageSkeleton, SkeletonRows, VaultSkeleton } from './Skeleton';
import { Sheet, SheetActions } from './Sheet';
import { clearTour, tourPending } from '../tour';
import { UserAvatar } from './UserAvatar';
import { Select } from './Select';
import { leaveAuth, navigate, parseRoute, routePath, usePath } from '../route';

type View =
  | { kind: 'home' }
  | { kind: 'project'; id: string; itemId?: string | null }
  | { kind: 'group'; id: string }
  | { kind: 'team' }
  | { kind: 'log' }
  | { kind: 'settings'; section?: SettingsSection }
  | { kind: 'trash' }
  | { kind: 'favorites' }
  | { kind: 'search' }
  | { kind: 'report' }
  | { kind: 'approvals' }
  | { kind: 'billing' };
type Editor =
  | { kind: 'org' }
  | { kind: 'group'; id?: string; name: string }
  | { kind: 'folder'; id?: string; name: string; groupId: string | null }
  | { kind: 'groupFrom'; folders: [string, string]; name: string };

type Drag = { kind: 'folder'; id: string } | { kind: 'item'; ids: string[]; from: string };

const ORG_KEY = 'passtuck.org';
const ONLINE_ONLY = new Set<View['kind']>(['team', 'log', 'trash', 'report', 'approvals', 'billing']);

function hueOf(name: string): number {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 360;
}

function rememberOrg(id: string) {
  try {
    localStorage.setItem(ORG_KEY, id);
  } catch {}
}

function rememberedOrg(): string | null {
  try {
    return localStorage.getItem(ORG_KEY);
  } catch {
    return null;
  }
}

interface Props {
  session: Session;
  invite: { id: string; token: string } | null;
  onInviteHandled: () => void;
  onLock: () => void;
  onSignedIn: (s: Session) => void;
  onPasswordChanged: () => void;
  onSwitchAccount: (intent: AuthIntent) => void;
  openAccounts: string[];
}

export function Workspace({ session, invite, onInviteHandled, onLock, onSignedIn, onPasswordChanged, onSwitchAccount, openAccounts }: Props) {
  const cold = session.token === OFFLINE_TOKEN;
  const offline = useOffline() || cold;
  const [allOrgs, setOrgs] = useState<OrgInfo[] | null>(null);
  const orgs = useMemo(() => (offline ? (allOrgs?.map(readOnlyOrg) ?? null) : allOrgs), [allOrgs, offline]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [loaded, setState] = useState<OrgState | null>(null);
  const state = useMemo(() => (offline && loaded ? readOnlyState(loaded) : loaded), [loaded, offline]);
  const [mustSignIn, setMustSignIn] = useState(false);
  const [attached, setAttached] = useState(false);
  const path = usePath();
  const view = useMemo<View>(() => {
    const r = parseRoute(path);
    return r.kind === 'login' || r.kind === 'signup' || r.kind === 'recover' || r.kind === 'blocked' || r.kind === 'notFound' ? { kind: 'home' } : r;
  }, [path]);
  const setView = useCallback((v: View) => navigate(routePath(v), v.kind === 'search' && view.kind === 'search'), [view.kind]);
  useEffect(() => leaveAuth(), []);
  const prevOrg = useRef<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [showIcons, setShowIcons] = useState(getShowIcons);
  const [avatarVersion, setAvatarVersion] = useState<number | null>(null);
  const [twoFactor, setTwoFactor] = useState<boolean | null>(null);
  const [tour, setTour] = useState(() => tourPending(session.userId));

  useEffect(() => {
    const onTour = () => setTour(true);
    const onTfa = () =>
      api
        .me(session.token)
        .then((me) => setTwoFactor(me.twoFactorEnabled))
        .catch(() => {});
    window.addEventListener('passtuck:tour', onTour);
    window.addEventListener('passtuck:tfa-changed', onTfa);
    return () => {
      window.removeEventListener('passtuck:tour', onTour);
      window.removeEventListener('passtuck:tfa-changed', onTfa);
    };
  }, [session.token]);
  const [openFolders, setOpenFolders] = useState<Set<string>>(new Set());
  const [folderItems, setFolderItems] = useState<Record<string, DecryptedItem[]>>({});
  const [drag, setDrag] = useState<Drag | null>(null);
  const [itemsVersion, setItemsVersion] = useState(0);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);
  const [groupAccess, setGroupAccess] = useState<ClientNode | null>(null);
  const [groupMenu, setGroupMenu] = useState<ClientNode | null>(null);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [editRequest, setEditRequest] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number>();
  const ready = useRef<Promise<void>>(Promise.resolve());

  const org = orgs?.find((o) => o.id === orgId) ?? null;
  const canCreateFolders = can(org, 'folders.create');
  const showTeam = (['members.add', 'members.remove', 'members.assign', 'roles.manage', 'team.settings'] as const).some((p) => can(org, p));
  const showLog = can(org, 'log.view');
  const canImport = canCreateFolders || !!state?.projects.some((p) => p.key && canIn(p, 'create'));

  const flash = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const handleError = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) onLock();
      else setError(errorMessage(e));
    },
    [onLock],
  );

  const reloadOrgs = useCallback(
    async (prefer?: string) => {
      const list = await api.orgs(session.token);
      setOrgs(list);
      setOrgId((cur) => {
        const want = prefer ?? cur ?? rememberedOrg();
        return list.find((o) => o.id === want)?.id ?? list[0]?.id ?? null;
      });
      return list;
    },
    [session.token],
  );

  useEffect(() => {
    let alive = true;
    let detach = () => {};
    const attach = () =>
      attachOffline(session).then((off) => {
        if (!alive) return off();
        detach = off;
        setAttached(true);
      });
    const onPref = () => {
      detach();
      detach = () => {};
      setAttached(false);
      if (offlineEnabled()) void attach();
    };
    ready.current = attach();
    window.addEventListener('passtuck:offline-changed', onPref);
    return () => {
      alive = false;
      detach();
      window.removeEventListener('passtuck:offline-changed', onPref);
    };
  }, []);

  useEffect(() => {
    if (!attached || offline || !allOrgs) return;
    const timer = window.setTimeout(() => void syncOffline(session).catch(() => {}), 3000);
    return () => window.clearTimeout(timer);
  }, [attached, offline, allOrgs, loaded, syncVersion, itemsVersion, favorites, session]);

  useEffect(() => {
    if (!offline || mustSignIn) return;
    let alive = true;
    let timer = 0;
    const check = async () => {
      if (cold) {
        const next = await signInAgain(session);
        if (!alive) return;
        if (next === 'password') return setMustSignIn(true);
        if (next !== 'offline') return onSignedIn(next);
      } else if (await serverReachable()) {
        if (!alive) return;
        reportNetwork(true);
        setSyncVersion((v) => v + 1);
        return;
      }
      if (alive) timer = window.setTimeout(check, 10_000);
    };
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(check, 1000);
    };
    timer = window.setTimeout(check, 5000);
    window.addEventListener('online', soon);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener('online', soon);
    };
  }, [offline, cold, mustSignIn, session, onSignedIn]);

  useEffect(() => {
    (async () => {
      await ready.current;
      let prefer: string | undefined;
      if (invite) {
        try {
          prefer = (await api.acceptInvite(session.token, invite.id, invite.token)).orgId;
          flash(t('ws.inviteAccepted'));
        } catch (e) {
          setError(errorMessage(e));
        }
        onInviteHandled();
      }
      api
        .me(session.token)
        .then((me) => {
          setAvatarVersion(me.avatarVersion);
          setTwoFactor(me.twoFactorEnabled);
        })
        .catch(() => {});
      await reloadOrgs(prefer);
    })().catch(handleError);
    return () => {
      window.clearTimeout(toastTimer.current);
      clearIcons();
      clearAvatars();
    };
  }, []);

  const reloadState = useCallback(async () => {
    if (!org || org.status !== 'active' || org.twofaMissing) {
      setState(null);
      return;
    }
    try {
      const s = await loadOrg(session, org);
      setState(s);
      runKeyTasks(session, s).catch(() => {});
    } catch (e) {
      handleError(e);
    }
  }, [org, session, handleError]);

  useEffect(() => {
    if (!orgId) return;
    rememberOrg(orgId);
    if (prevOrg.current && prevOrg.current !== orgId) setView({ kind: 'home' });
    prevOrg.current = orgId;
    setState(null);
    setOpenFolders(new Set());
    setFolderItems({});
    setFavorites(new Set());
    setQuery('');
  }, [orgId]);

  useEffect(() => {
    reloadState();
  }, [reloadState]);

  const reloadFavorites = useCallback(async () => {
    if (!orgId) return;
    try {
      setFavorites(new Set(await api.favorites(session.token, orgId)));
    } catch {}
  }, [orgId, session.token]);

  useEffect(() => {
    if (state) reloadFavorites();
  }, [state?.org.id]);

  async function toggleFavorite(itemId: string) {
    if (offline) return flash(t('offline.readonly'));
    const on = !favorites.has(itemId);
    setFavorites((prev) => {
      const next = new Set(prev);
      if (on) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
    try {
      await api.setFavorite(session.token, itemId, on);
      flash(on ? t('fav.added') : t('fav.removed'));
    } catch (e) {
      reloadFavorites();
      handleError(e);
    }
  }

  const knownTags = useMemo(() => {
    const all = new Set<string>();
    for (const list of Object.values(folderItems)) for (const it of list) for (const tag of it.meta.tags ?? []) all.add(tag);
    return [...all].sort((a, b) => a.localeCompare(b));
  }, [folderItems]);

  const searchTag = useCallback((tag: string) => {
    setQuery('#' + tag);
    setView({ kind: 'search' });
  }, []);

  const openEntry = useCallback((projectId: string, itemId: string, edit: boolean) => {
    setQuery('');
    setEditRequest(edit ? itemId : null);
    setView({ kind: 'project', id: projectId, itemId });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const live = useRef({ orgId, reloadOrgs, reloadState, reloadFavorites, onLock });
  live.current = { orgId, reloadOrgs, reloadState, reloadFavorites, onLock };

  useEffect(
    () =>
      subscribeEvents(
        session.token,
        (e) => {
          const cur = live.current;
          if (e.type === 'orgs') cur.reloadOrgs().catch(() => {});
          else if (e.type === 'favorites') cur.reloadFavorites();
          else if (e.type === 'sessions')
            api.me(session.token).catch((err) => {
              if (err instanceof ApiError && err.status === 401) cur.onLock();
            });
          else if (e.type === 'org' && e.orgId === cur.orgId) {
            cur.reloadOrgs().catch(() => {});
            setSyncVersion((v) => v + 1);
          }
        },
        () => {
          live.current.reloadOrgs().catch(() => {});
          setSyncVersion((v) => v + 1);
        },
      ),
    [session.token],
  );

  useEffect(() => {
    if (!syncVersion) return;
    reloadState();
    for (const id of openFolders) {
      const p = state?.projects.find((x) => x.id === id);
      if (!p?.key) continue;
      loadItems(session, p)
        .then((items) => setFolderItems((prev) => ({ ...prev, [id]: items })))
        .catch(() => {});
    }
  }, [syncVersion]);

  const iconCtx = useMemo(() => ({ token: showIcons ? session.token : null }), [showIcons, session.token]);
  const avatarCtx = useMemo(() => ({ token: session.token }), [session.token]);

  async function copy(text: string, label: string) {
    try {
      await copySecret(text);
      flash(t('ws.copied', { label, seconds: CLIPBOARD_CLEAR_MS / 1000 }));
    } catch {
      setError(t('ws.copyFailed'));
    }
  }

  async function saveEditor(name: string, groupId: string | null) {
    if (!editor) return;
    try {
      if (editor.kind === 'org') {
        const id = await createOrg(session, name);
        setEditor(null);
        await reloadOrgs(id);
        return;
      }
      if (!state) return;
      if (editor.kind === 'groupFrom') {
        const groupId = await createClient(session, state, name);
        for (const id of editor.folders) {
          const f = state.projects.find((x) => x.id === id);
          if (f) await updateProject(session, state, id, f.name, groupId);
        }
        flash(t('ws.groupCreated', { name }));
      } else if (editor.kind === 'group') {
        if (editor.id) await renameClient(session, state, editor.id, name);
        else await createClient(session, state, name);
      } else if (editor.id) {
        await updateProject(session, state, editor.id, name, groupId);
      } else {
        const id = await createProject(session, state, groupId, name);
        setView({ kind: 'project', id });
      }
      setEditor(null);
      await reloadState();
    } catch (e) {
      handleError(e);
    }
  }


  function toggleFolder(p: ProjectNode) {
    const open = openFolders.has(p.id);
    const next = new Set(openFolders);
    if (open) next.delete(p.id);
    else next.add(p.id);
    setOpenFolders(next);
    if (!open && !folderItems[p.id] && p.key) {
      loadItems(session, p)
        .then((items) => setFolderItems((prev) => ({ ...prev, [p.id]: items })))
        .catch(handleError);
    }
  }

  const storeItems = useCallback((projectId: string, items: DecryptedItem[]) => {
    setFolderItems((prev) => (prev[projectId] === items ? prev : { ...prev, [projectId]: items }));
  }, []);

  async function moveFolder(id: string, groupId: string | null) {
    const p = state?.projects.find((x) => x.id === id);
    if (!state || !p || p.clientId === groupId) return;
    try {
      await updateProject(session, state, id, p.name, groupId);
      await reloadState();
      const group = state.clients.find((c) => c.id === groupId);
      flash(group ? t('ws.movedTo', { name: p.name, group: group.name }) : t('ws.movedOut', { name: p.name }));
    } catch (e) {
      handleError(e);
    }
  }

  async function moveEntries(itemIds: string[], fromId: string, toId: string) {
    const from = state?.projects.find((x) => x.id === fromId);
    const to = state?.projects.find((x) => x.id === toId);
    const items = itemIds.map((id) => folderItems[fromId]?.find((x) => x.id === id)).filter((x): x is DecryptedItem => !!x);
    if (!state || !from?.key || !to?.key || items.length === 0 || fromId === toId) return;
    const moved: string[] = [];
    let pending = 0;
    let failure: unknown = null;
    for (const item of items) {
      try {
        if (await moveItem(session, from, to, item)) pending++;
        else moved.push(item.id);
      } catch (e) {
        failure = e;
        break;
      }
    }
    if (moved.length) {
      setFolderItems((prev) => {
        const next = { ...prev, [fromId]: (prev[fromId] ?? []).filter((x) => !moved.includes(x.id)) };
        delete next[toId];
        return next;
      });
      if (openFolders.has(toId)) {
        loadItems(session, to)
          .then((list) => setFolderItems((prev) => ({ ...prev, [toId]: list })))
          .catch(() => {});
      }
    }
    if (moved.length || pending) setItemsVersion((v) => v + 1);
    if (failure) {
      handleError(failure);
      return;
    }
    if (pending && !moved.length) {
      flash(t('chg.sent'));
      return;
    }
    if (view.kind === 'project' && view.id === fromId && view.itemId && moved.includes(view.itemId)) {
      setView({ kind: 'project', id: fromId });
    }
    if (items.length === 1) {
      flash(t('ws.itemMoved', { name: items[0]!.meta.name, folder: to.name }));
      return;
    }
    flash(pending ? t('sel.movedPartly', { count: moved.length, pending, folder: to.name }) : t('sel.moved', { count: moved.length, folder: to.name }));
  }

  function dropFolderOnFolder(srcId: string, target: ProjectNode) {
    const src = state?.projects.find((x) => x.id === srcId);
    if (!src || src.id === target.id) return;
    if (target.clientId) moveFolder(srcId, target.clientId);
    else setEditor({ kind: 'groupFrom', folders: [target.id, srcId], name: '' });
  }

  const endDrag = () => {
    setDrag(null);
    setDropTarget(null);
  };

  const folderDropProps = (p: ProjectNode) => {
    const target = `f:${p.id}`;
    const accepts = (d: Drag | null) =>
      !!d && (d.kind === 'item' ? d.from !== p.id && !!p.key : d.id !== p.id);
    return {
      onDragOver: (e: DragEvent) => {
        if (!accepts(drag)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (dropTarget !== target) setDropTarget(target);
      },
      onDrop: (e: DragEvent) => {
        if (!accepts(drag)) return;
        e.preventDefault();
        e.stopPropagation();
        const d = drag!;
        endDrag();
        if (d.kind === 'item') moveEntries(d.ids, d.from, p.id);
        else dropFolderOnFolder(d.id, p);
      },
    };
  };

  const dropProps = (target: string) => ({
    onDragOver: (e: DragEvent) => {
      if (drag?.kind !== 'folder') return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      if (dropTarget !== target) setDropTarget(target);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const d = drag;
      endDrag();
      if (d?.kind === 'folder') moveFolder(d.id, target === '__root' ? null : target);
    },
  });

  async function deleteFolder(id: string, name: string) {
    const ok = await confirmAction(t('ws.deleteFolderText', { name }), {
      title: t('ws.deleteFolderTitle'),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await api.deleteProject(session.token, id, state ? await sealLabel(state, name) : undefined);
      if (r.pending) {
        flash(t('chg.sent'));
        return;
      }
      if (view.kind === 'project' && view.id === id) setView({ kind: 'home' });
      await reloadState();
    } catch (e) {
      handleError(e);
    }
  }

  async function deleteGroup(id: string, name: string) {
    if (!(await confirmAction(t('ws.deleteGroupText', { name }), { title: t('ws.deleteGroupTitle') }))) return;
    try {
      await api.deleteClient(session.token, id, state ? await sealLabel(state, name) : undefined);
      await reloadState();
    } catch (e) {
      handleError(e);
    }
  }

  const project = view.kind === 'project' ? (state?.projects.find((p) => p.id === view.id) ?? null) : null;
  const latestView = useRef(view);
  latestView.current = view;
  useEffect(() => {
    const v = latestView.current;
    if (!state) return;
    if ((v.kind === 'project' && !state.projects.some((p) => p.id === v.id)) || (v.kind === 'group' && !state.clients.some((c) => c.id === v.id))) navigate('/', true);
  }, [state]);

  function renderMain() {
    if (!orgs) return <PageSkeleton />;
    if (!org) return <div className="empty big">{t('ws.noOrgs')}</div>;
    if (view.kind === 'settings')
      return (
        <SettingsPage
          session={session}
          state={state}
          avatarVersion={avatarVersion}
          onAvatarChanged={setAvatarVersion}
          showIcons={showIcons}
          onShowIconsChange={(v) => {
            setShowIcons(v);
            saveShowIcons(v);
          }}
          onOrgChanged={() => reloadOrgs()}
          onPasswordChanged={onPasswordChanged}
          onBack={() => setView({ kind: 'home' })}
          initialSection={view.section}
          onSectionChange={(section) => navigate(routePath({ kind: 'settings', section }), true)}
          favorites={favorites}
          onImported={async (count, projectId, pending) => {
            await reloadState();
            setItemsVersion((v) => v + 1);
            setView(projectId ? { kind: 'project', id: projectId } : { kind: 'home' });
            flash(pending ? t('chg.importSent') : t('imp.done', { count }));
          }}
        />
      );
    if (org.twofaMissing) return <TwoFactorGate session={session} org={org} onDone={() => reloadOrgs()} />;
    if (org.status === 'pending') return <PendingGate org={org} onRetry={() => reloadOrgs()} />;
    if (!state) return <PageSkeleton />;
    if (offline && ONLINE_ONLY.has(view.kind)) return <OnlineOnly onBack={() => setView({ kind: 'home' })} />;
    if (view.kind === 'team' && showTeam)
      return (
        <TeamView
          session={session}
          state={state}
          version={syncVersion}
          onFlash={flash}
          onChanged={reloadState}
          onOrgChanged={() => reloadOrgs()}
          onBack={() => setView({ kind: 'home' })}
        />
      );
    if (view.kind === 'billing')
      return <BillingView session={session} orgs={orgs} currentOrgId={orgId} onBack={() => setView({ kind: 'home' })} onFlash={flash} onChanged={() => reloadOrgs()} />;
    if (view.kind === 'log' && !showLog) return null;
    if (view.kind === 'trash')
      return (
        <TrashView
          session={session}
          state={state}
          version={syncVersion}
          onChanged={() => setSyncVersion((v) => v + 1)}
          onFlash={flash}
          onBack={() => setView({ kind: 'home' })}
        />
      );
    if (view.kind === 'log') return <LogView session={session} state={state} onBack={() => setView({ kind: 'home' })} />;
    const collectionProps = {
      session,
      state,
      onBack: () => setView({ kind: 'home' }),
      onCopy: copy,
      favorites,
      onToggleFavorite: toggleFavorite,
      onTag: searchTag,
      onOpen: openEntry,
      onRotationOk: async (e: { item: { id: string; meta: { name: string } } }) => {
        if (!(await confirmAction(t('item.rotateOkText', { name: e.item.meta.name }), { title: t('item.rotateOkTitle'), confirmLabel: t('item.rotateOk') }))) return false;
        try {
          await api.rotationOk(session.token, e.item.id);
          await reloadState();
          setItemsVersion((v) => v + 1);
          flash(t('item.rotateOkDone'));
          return true;
        } catch (err) {
          handleError(err);
          return false;
        }
      },
    };
    if (view.kind === 'report') return <SecurityReport {...collectionProps} />;
    if (view.kind === 'approvals')
      return (
        <ApprovalsView
          session={session}
          state={state}
          version={syncVersion}
          onChanged={() => {
            reloadOrgs().catch(() => {});
            reloadState();
            setItemsVersion((v) => v + 1);
          }}
          onFlash={flash}
          onBack={() => setView({ kind: 'home' })}
          onOpen={(projectId, itemId) => openEntry(projectId, itemId, false)}
        />
      );
    if (view.kind === 'favorites') return <FavoritesView {...collectionProps} version={itemsVersion + syncVersion} />;
    const group = view.kind === 'group' ? state.clients.find((c) => c.id === view.id) : undefined;
    if (group) return <GroupView key={group.id} {...collectionProps} group={group} version={itemsVersion + syncVersion} />;
    if (view.kind === 'search')
      return (
        <SearchView
          {...collectionProps}
          version={itemsVersion + syncVersion}
          query={query}
          onBack={() => {
            setQuery('');
            setView({ kind: 'home' });
          }}
        />
      );
    if (project) {
      return (
        <ProjectView
          key={project.id}
          session={session}
          state={state}
          project={project}
          onCopy={copy}
          onFlash={flash}
          onTreeChanged={reloadState}
          onBack={() => setView({ kind: 'home' })}
          onDelete={() => deleteFolder(project.id, project.name)}
          onEdit={canIn(project, 'manage') && project.key ? () => setEditor({ kind: 'folder', id: project.id, name: project.name, groupId: project.clientId }) : undefined}
          selectedId={view.kind === 'project' ? (view.itemId ?? null) : null}
          onSelect={(itemId) => setView({ kind: 'project', id: project.id, itemId })}
          onItemsLoaded={(items) => storeItems(project.id, items)}
          reloadToken={itemsVersion}
          syncToken={syncVersion}
          onItemDragStart={(itemIds) => setDrag({ kind: 'item', ids: itemIds, from: project.id })}
          onItemDragEnd={endDrag}
          onMoveItems={(itemIds, toId) => moveEntries(itemIds, project.id, toId)}
          favorites={favorites}
          onToggleFavorite={toggleFavorite}
          onTag={searchTag}
          knownTags={knownTags}
          editRequest={editRequest}
          onEditRequestHandled={() => setEditRequest(null)}
        />
      );
    }
    const empty = state.projects.length === 0;
    return (
      <div className="empty big">
        <span className="empty-icon">
          <Icon name="folder" size={40} />
        </span>
        <h2>{empty ? t('ws.emptyTitle') : t('ws.pickTitle')}</h2>
        <p>
          {empty
            ? canCreateFolders
              ? t('ws.emptyAdmin')
              : t('ws.emptyMember')
            : t('ws.pickText')}
        </p>
        {canCreateFolders && empty && (
          <div className="empty-actions">
            <button className="primary" onClick={() => setEditor({ kind: 'folder', name: '', groupId: null })}>
              <Icon name="plus" /> {t('ws.newFolder')}
            </button>
            <button className="pill" onClick={() => setView({ kind: 'settings', section: 'import' })}>
              <Icon name="upload" size={15} /> {t('imp.button')}
            </button>
          </div>
        )}
      </div>
    );
  }

  const folderRow = (p: ProjectNode, nested: boolean) => {
    const open = openFolders.has(p.id);
    const items = folderItems[p.id];
    const activeItem = view.kind === 'project' && view.id === p.id ? view.itemId : null;
    return (
      <div key={p.id} className={`tree-folder${nested ? ' nested' : ''}`}>
        <div
          className={`tree-row${drag?.kind === 'folder' && drag.id === p.id ? ' dragging' : ''}${dropTarget === `f:${p.id}` ? ' drop-target' : ''}`}
          {...folderDropProps(p)}
        >
          {p.key ? (
            <button
              className={`tree-caret${open ? ' open' : ''}`}
              onClick={() => toggleFolder(p)}
              aria-expanded={open}
              aria-label={open ? t('ws.collapse') : t('ws.expand')}
            >
              <Icon name="chevron" size={13} />
            </button>
          ) : (
            <span className="tree-caret" />
          )}
          <button
            className={`tree-project${view.kind === 'project' && view.id === p.id && !(open && activeItem) ? ' active' : ''}${p.key ? '' : ' locked'}`}
            onClick={() => setView({ kind: 'project', id: p.id })}
            style={{ ['--hue' as string]: hueOf(p.name) } as CSSProperties}
            draggable={canIn(p, 'manage')}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', p.name);
              e.dataTransfer.effectAllowed = 'move';
              setDrag({ kind: 'folder', id: p.id });
            }}
            onDragEnd={endDrag}
          >
            <Icon name={p.key ? (open ? 'folderOpen' : 'folder') : 'lock'} size={15} />
            <span className="tree-label">{p.name}</span>
            {p.restricted && p.key && (
              <span className="tree-lock" title={t('access.selected')}>
                <Icon name="lock" size={12} />
              </span>
            )}
            {p.rotateCount > 0 && (
              <span className="dot warn" title={t('ws.needRotate')}>
                {p.rotateCount}
              </span>
            )}
            {p.submittedRequests > 0 && (
              <span className="dot" title={t('ws.formSubmitted')}>
                {p.submittedRequests}
              </span>
            )}
            <span className="m-only m-chev">
              <Icon name="chevron" size={16} />
            </span>
          </button>
          {canIn(p, 'manage') && p.key && (
            <button
              className="icon-btn tree-action"
              title={t('common.edit')}
              onClick={() => setEditor({ kind: 'folder', id: p.id, name: p.name, groupId: p.clientId })}
            >
              <Icon name="edit" size={14} />
            </button>
          )}
          {canIn(p, 'manage') && (
            <button className="icon-btn tree-action danger" title={t('ws.deleteFolder')} onClick={() => deleteFolder(p.id, p.name)}>
              <Icon name="trash" size={14} />
            </button>
          )}
        </div>
        {open && p.key && (
          <div className="tree-items">
            {!items && <SkeletonRows count={2} compact />}
            {items && items.length === 0 && <div className="tree-empty">{t('ws.folderEmpty')}</div>}
            {items &&
              [...items].sort(byName).map((it) => (
                <button
                  key={it.id}
                  className={`tree-item${activeItem === it.id ? ' active' : ''}${drag?.kind === 'item' && drag.ids.includes(it.id) ? ' dragging' : ''}`}
                  onClick={() => setView({ kind: 'project', id: p.id, itemId: it.id })}
                  draggable={canIn(p, 'delete')}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', it.meta.name);
                    e.dataTransfer.effectAllowed = 'move';
                    setDrag({ kind: 'item', ids: [it.id], from: p.id });
                  }}
                  onDragEnd={endDrag}
                  title={it.meta.name}
                >
                  <EntryIcon meta={it.meta} size="sm" />
                  <span className="tree-label">{it.meta.name}</span>
                  {it.pending ? (
                    <span className="tree-pending" title={t('chg.pendingShort')}>
                      <Icon name="clock" size={13} />
                    </span>
                  ) : (
                    it.rotateAfter && <Icon name="alert" size={13} />
                  )}
                </button>
              ))}
          </div>
        )}
      </div>
    );
  };

  const editorTitle = !editor
    ? ''
    : editor.kind === 'org'
      ? t('ws.newOrg')
      : editor.kind === 'group'
        ? editor.id
          ? t('ws.renameGroup')
          : t('ws.newGroup')
        : editor.kind === 'groupFrom'
          ? t('ws.groupFromTitle')
          : editor.id
            ? t('ws.editFolder')
            : t('ws.newFolder');

  const editorNote =
    editor?.kind === 'groupFrom'
      ? t('ws.groupFromText', {
          a: state?.projects.find((x) => x.id === editor.folders[0])?.name ?? '',
          b: state?.projects.find((x) => x.id === editor.folders[1])?.name ?? '',
        })
      : undefined;

  return (
    <AvatarContext.Provider value={avatarCtx}>
      <IconContext.Provider value={iconCtx}>
        <div className={`ws${view.kind !== 'home' ? ' show-main' : ''}`}>
          <aside className="sidebar">
            <div className="brand">
              <Wordmark fluid title={APP_NAME} />
              <button className="icon-btn m-only m-lock" data-tour="m-lock" onClick={onLock} title={t('ws.lock')} aria-label={t('ws.lock')}>
                <Icon name="lock" />
              </button>
            </div>

            {!state && (!org || (org.status === 'active' && !org.twofaMissing)) && <VaultSkeleton />}

            {state && (
              <div className="side-search" data-tour="search">
                <Icon name="search" size={15} />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder={t('search.placeholder')}
                  aria-label={t('search.placeholder')}
                  onChange={(e) => {
                    const v = e.target.value;
                    setQuery(v);
                    if (v.trim()) setView({ kind: 'search' });
                    else if (view.kind === 'search') setView({ kind: 'home' });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setQuery('');
                      if (view.kind === 'search') setView({ kind: 'home' });
                      e.currentTarget.blur();
                    }
                  }}
                />
                {!query && <kbd>Ctrl K</kbd>}
                {window.desktop && org?.plan && <PlanTop plan={org.plan} />}
              </div>
            )}

            {state && (
              <nav
              className={`tree${drag ? ` drag-active drag-${drag.kind}` : ''}${dropTarget === '__root' ? ' drop-target' : ''}`}
              aria-label={t('ws.folders')}
              data-tour="tree"
              {...dropProps('__root')}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null);
              }}
            >
                <div className="tree-head">
                  <span>{t('ws.folders')}</span>
                  {canCreateFolders && (
                    <span className="tree-head-actions">
                      <button className="icon-btn" data-tour="new-group" title={t('ws.newGroup')} onClick={() => setEditor({ kind: 'group', name: '' })}>
                        <Icon name="group" size={16} />
                        <span className="m-only">{t('m.group')}</span>
                      </button>
                      <button className="icon-btn" data-tour="new-folder" title={t('ws.newFolder')} onClick={() => setEditor({ kind: 'folder', name: '', groupId: null })}>
                        <Icon name="folder" size={16} />
                        <span className="m-only">{t('m.folder')}</span>
                      </button>
                    </span>
                  )}
                </div>

                <div className="tree-row">
                  <button data-tour="favorites" className={`tree-project tree-fav${view.kind === 'favorites' ? ' active' : ''}`} onClick={() => setView({ kind: 'favorites' })}>
                    <Icon name="star" size={15} />
                    <span className="tree-label">{t('fav.title')}</span>
                    {favorites.size > 0 && <span className="tree-count">{favorites.size}</span>}
                  </button>
                </div>

                {state.projects.filter((p) => !p.clientId).map((p) => folderRow(p, false))}

                {state.clients.map((c) => {
                  const folders = state.projects.filter((p) => p.clientId === c.id);
                  const open = openGroups.has(c.id);
                  return (
                    <div key={c.id} className={`tree-client${dropTarget === c.id ? ' drop-target' : ''}`} {...dropProps(c.id)}>
                      <div className="tree-row">
                        <button
                          className={`tree-caret${open ? ' open' : ''}`}
                          onClick={() => {
                            const next = new Set(openGroups);
                            if (open) next.delete(c.id);
                            else next.add(c.id);
                            setOpenGroups(next);
                          }}
                          aria-expanded={open}
                          aria-label={open ? t('ws.collapse') : t('ws.expand')}
                        >
                          <Icon name="chevron" size={13} />
                        </button>
                        <button
                          className={`tree-project tree-group${view.kind === 'group' && view.id === c.id ? ' active' : ''}`}
                          onClick={() => setView({ kind: 'group', id: c.id })}
                        >
                          <Icon name="group" size={15} />
                          <span className="tree-label">{c.name}</span>
                          {c.restricted && (
                            <span className="tree-lock" title={t('access.selected')}>
                              <Icon name="lock" size={12} />
                            </span>
                          )}
                        </button>
                        {canIn(c, 'manage') && (
                          <>
                            <button className="icon-btn tree-action" title={t('ws.groupAccess')} onClick={() => setGroupAccess(c)}>
                              <Icon name="users" size={14} />
                            </button>
                            <button className="icon-btn tree-action" title={t('common.rename')} onClick={() => setEditor({ kind: 'group', id: c.id, name: c.name })}>
                              <Icon name="edit" size={14} />
                            </button>
                            <button className="icon-btn tree-action" title={t('ws.deleteGroup')} onClick={() => deleteGroup(c.id, c.name)}>
                              <Icon name="trash" size={14} />
                            </button>
                          </>
                        )}
                        {(canCreateFolders || canIn(c, 'manage')) && (
                          <button className="icon-btn m-only m-row-menu" title={t('common.menu')} aria-label={t('common.menu')} onClick={() => setGroupMenu(c)}>
                            <Icon name="more" size={18} />
                          </button>
                        )}
                        {(canCreateFolders || canIn(c, 'manage')) && (
                          <button className="icon-btn tree-action" title={t('ws.newFolderInGroup')} onClick={() => setEditor({ kind: 'folder', name: '', groupId: c.id })}>
                            <Icon name="folder" size={14} />
                          </button>
                        )}
                      </div>
                      {open && folders.map((p) => folderRow(p, true))}
                      {open && folders.length === 0 && <div className="tree-empty">{t('ws.groupEmpty')}</div>}
                    </div>
                  );
                })}

                {state.projects.length === 0 && state.clients.length === 0 && (
                  <>
                    <div className="tree-empty top d-only">{t('ws.noFolders')}</div>
                    <EmptyHint
                      icon="folder"
                      title={canCreateFolders ? t('ws.emptyTitle') : t('ws.noFolders')}
                      text={canCreateFolders ? t('m.firstFolderText') : t('m.emptyMember')}
                      arrow={canCreateFolders ? 'up' : undefined}
                      hint={t('m.startHere')}
                    />
                  </>
                )}
              </nav>
            )}

            <div className="sidebar-footer">
              {orgs && orgs.length > 0 && (
                <OrgSwitcher orgs={orgs} current={org} onSelect={setOrgId} onCreate={() => setEditor({ kind: 'org' })} />
              )}
              {state && showTeam && (
                <button data-tour="team" className={`nav-item${view.kind === 'team' ? ' active' : ''}`} onClick={() => setView({ kind: 'team' })}>
                  <Icon name="users" />
                  <span className="nav-label">{t('ws.team')}</span>
                </button>
              )}
              {state && (org?.requireApproval || (org?.pendingApprovals ?? 0) > 0) && (
                <button className={`nav-item${view.kind === 'approvals' ? ' active' : ''}`} onClick={() => setView({ kind: 'approvals' })}>
                  <Icon name="check" />
                  <span className="nav-label">{t('chg.nav')}</span>
                  {(org?.pendingApprovals ?? 0) > 0 && <span className="nav-count">{org!.pendingApprovals}</span>}
                </button>
              )}
              {state && (
                <button data-tour="report" className={`nav-item${view.kind === 'report' ? ' active' : ''}`} onClick={() => setView({ kind: 'report' })}>
                  <Icon name="shield" />
                  <span className="nav-label">{t('rep.nav')}</span>
                </button>
              )}
              {state && (
                <button data-tour="trash" className={`nav-item${view.kind === 'trash' ? ' active' : ''}`} onClick={() => setView({ kind: 'trash' })}>
                  <Icon name="trash" />
                  <span className="nav-label">{t('ws.trash')}</span>
                </button>
              )}
              {state && showLog && (
                <button data-tour="log" className={`nav-item${view.kind === 'log' ? ' active' : ''}`} onClick={() => setView({ kind: 'log' })}>
                  <Icon name="list" />
                  <span className="nav-label">{t('ws.log')}</span>
                </button>
              )}
              <PromoBadge session={session} />
              <div className="account-row" data-tour="account">
                <AccountMenu session={session} avatarVersion={avatarVersion} onSwitch={onSwitchAccount} openAccounts={openAccounts} plan={org?.plan} />
                <button
                  className={`icon-btn${view.kind === 'settings' ? ' active' : ''}`}
                  onClick={() => setView({ kind: 'settings' })}
                  title={t('ws.settings')}
                  aria-label={t('ws.settings')}
                >
                  <Icon name="settings" />
                </button>
                <button className="icon-btn" data-tour="lock" onClick={onLock} title={t('ws.lock')} aria-label={t('ws.lock')}>
                  <Icon name="lock" />
                </button>
              </div>
            </div>
          </aside>

          <main className="main">
            {error && (
              <div className="banner" role="alert">
                <span>{error}</span>
                <button className="icon-btn" onClick={() => setError(null)} aria-label={t('common.close')}>
                  <Icon name="close" size={16} />
                </button>
              </div>
            )}
            {offline && (
              <div className={`offline-bar${mustSignIn ? ' ready' : ''}`} role="status">
                <Icon name={mustSignIn ? 'check' : 'offline'} size={16} />
                <span>{mustSignIn ? t('offline.back') : t('offline.bar')}</span>
                {mustSignIn && (
                  <button className="pill small" onClick={onLock}>
                    {t('auth.signIn')}
                  </button>
                )}
              </div>
            )}
            {renderMain()}
          </main>

          <MobileNav
            viewKind={view.kind}
            session={session}
            avatarVersion={avatarVersion}
            orgs={orgs}
            org={org}
            ready={!!state}
            showTeam={showTeam}
            showLog={showLog}
            showApprovals={!!org?.requireApproval || (org?.pendingApprovals ?? 0) > 0}
            onGo={(place) => {
              if (place === 'home') setQuery('');
              setView({ kind: place });
            }}
            onSelectOrg={setOrgId}
            onCreateOrg={() => setEditor({ kind: 'org' })}
            onLock={onLock}
            onSwitchAccount={onSwitchAccount}
          />
          {groupMenu && (
            <Sheet title={groupMenu.name} onClose={() => setGroupMenu(null)}>
              <SheetActions
                onClose={() => setGroupMenu(null)}
                actions={[
                  { icon: 'folder', label: t('ws.newFolderInGroup'), onClick: () => setEditor({ kind: 'folder', name: '', groupId: groupMenu.id }) },
                  canIn(groupMenu, 'manage') && { icon: 'users', label: t('ws.groupAccess'), onClick: () => setGroupAccess(groupMenu) },
                  canIn(groupMenu, 'manage') && { icon: 'edit', label: t('common.rename'), onClick: () => setEditor({ kind: 'group', id: groupMenu.id, name: groupMenu.name }) },
                  canIn(groupMenu, 'manage') && { icon: 'trash', label: t('ws.deleteGroup'), danger: true, onClick: () => deleteGroup(groupMenu.id, groupMenu.name) },
                ]}
              />
            </Sheet>
          )}
          {toast && <div className="toast">{toast}</div>}
          {tour && state && twoFactor !== null && (
            <Tour
              twoFactor={twoFactor}
              onNavigate={(place) => {
                if (place === 'home') setView({ kind: 'home' });
                else setView({ kind: 'settings', section: place });
              }}
              onClose={() => {
                clearTour();
                setTour(false);
              }}
            />
          )}
          {groupAccess && state && (
            <AccessDialog
              session={session}
              state={state}
              target={{ kind: 'client', id: groupAccess.id, name: groupAccess.name, restricted: groupAccess.restricted }}
              onChanged={reloadState}
              onClose={() => setGroupAccess(null)}
            />
          )}
          {editor && (
            <EditorDialog
              title={editorTitle}
              note={editorNote}
              editor={editor}
              groups={state?.clients ?? []}
              onSubmit={saveEditor}
              onClose={() => setEditor(null)}
            />
          )}
        </div>
      </IconContext.Provider>
    </AvatarContext.Provider>
  );
}

type CollectionProps = Omit<Parameters<typeof CollectionView>[0], 'title' | 'subtitle' | 'icon' | 'entries' | 'emptyTitle' | 'emptyText' | 'head' | 'filter'> & {
  version: number;
};

function FavoritesView(props: CollectionProps) {
  const all = useAllItems(props.session, props.state, props.version);
  const entries = all ? all.filter((e) => props.favorites.has(e.item.id)) : null;
  return (
    <CollectionView
      {...props}
      title={t('fav.title')}
      icon="star"
      entries={entries}
      emptyTitle={t('fav.empty')}
      emptyText={t('fav.emptyText')}
    />
  );
}

function GroupView({ group, ...props }: CollectionProps & { group: { id: string; name: string } }) {
  const all = useAllItems(props.session, props.state, props.version);
  const folders = props.state.projects.filter((p) => p.clientId === group.id).length;
  const entries = all ? all.filter((e) => e.project.clientId === group.id) : null;
  return (
    <CollectionView
      {...props}
      title={group.name}
      subtitle={t('ws.groupFolders', { count: folders })}
      icon="group"
      entries={entries}
      emptyTitle={t('ws.groupNoItems')}
      emptyText={t('ws.groupNoItemsText')}
    />
  );
}

function SearchView(props: CollectionProps & { query: string }) {
  const all = useAllItems(props.session, props.state, props.version);
  const entries = all ? all.filter((e) => matchEntry(props.state, e, props.query)) : null;
  return (
    <CollectionView
      {...props}
      title={props.query.trim().startsWith('#') ? props.query.trim() : t('search.title')}
      subtitle={entries ? t('search.found', { count: entries.length }) : undefined}
      icon="search"
      entries={entries}
      filter={false}
      emptyTitle={t('search.empty')}
      emptyText={t('search.emptyText')}
    />
  );
}

function EditorDialog({
  title,
  note,
  editor,
  groups,
  onSubmit,
  onClose,
}: {
  title: string;
  note?: string;
  editor: Editor;
  groups: { id: string; name: string }[];
  onSubmit: (name: string, groupId: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(editor.kind === 'org' ? '' : editor.name);
  const [groupId, setGroupId] = useState(editor.kind === 'folder' ? editor.groupId : null);
  const [busy, setBusy] = useState(false);
  const placeholder = editor.kind === 'org' ? t('ws.orgNamePh') : editor.kind === 'folder' ? t('ws.folderNamePh') : t('ws.groupNamePh');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    await onSubmit(name.trim(), groupId);
    setBusy(false);
  };

  return (
    <Dialog title={title} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {note && <p className="note">{note}</p>}
        <input autoFocus value={name} maxLength={100} placeholder={placeholder} onChange={(e) => setName(e.target.value)} />
        {editor.kind === 'folder' && groups.length > 0 && (
          <label>
            {t('ws.group')}
            <Select
              value={groupId ?? ''}
              onChange={(v) => setGroupId(v || null)}
              options={[{ value: '', label: t('ws.noGroup') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
            />
          </label>
        )}
        <button className="primary" disabled={busy || !name.trim()}>
          {busy ? t('common.saving') : editor.kind === 'groupFrom' ? t('ws.createGroup') : t('common.save')}
        </button>
      </form>
    </Dialog>
  );
}

function TwoFactorGate({ session, org, onDone }: { session: Session; org: OrgInfo; onDone: () => void }) {
  return (
    <div className="gate">
      <div className="card gate-card">
        <span className="empty-icon">
          <Icon name="shield" size={40} />
        </span>
        <h2>{t('gate.tfaTitle')}</h2>
        <p className="note">{t('gate.tfaText', { org: org.name })}</p>
        <TwoFactorSetup token={session.token} email={session.email} onEnabled={onDone} />
      </div>
    </div>
  );
}

function OnlineOnly({ onBack }: { onBack: () => void }) {
  return (
    <div className="empty big">
      <span className="empty-icon">
        <Icon name="offline" size={40} />
      </span>
      <h2>{t('offline.sectionTitle')}</h2>
      <p>{t('offline.sectionText')}</p>
      <button className="pill" onClick={onBack}>
        {t('common.back')}
      </button>
    </div>
  );
}

function PendingGate({ org, onRetry }: { org: OrgInfo; onRetry: () => void }) {
  return (
    <div className="gate">
      <div className="card gate-card">
        <span className="empty-icon">
          <Icon name="clock" size={40} />
        </span>
        <h2>{t('gate.pendingTitle')}</h2>
        <p className="note">{t('gate.pendingText', { org: org.name })}</p>
        <button className="pill" onClick={onRetry}>
          <Icon name="refresh" size={16} /> {t('gate.retry')}
        </button>
      </div>
    </div>
  );
}
