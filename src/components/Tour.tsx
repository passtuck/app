import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import guide from '../assets/guide-maksym.webp';
import { CLIPBOARD_CLEAR_MS } from '../config';
import { isMobile } from '../hooks';
import { getLocale, t, type Key } from '../i18n';
import { requestSecurityTab, requestTfaSetup, type SecurityTab } from '../tour';
import { EntryIcon } from './CardVisual';
import { Icon } from './Icon';
import type { Section } from './SettingsPage';

export type TourPlace = 'home' | Section;

type SceneId = 'folder' | 'group' | 'entries' | 'details' | 'access' | 'request' | 'move' | 'multi' | 'search';

interface Step {
  id: string;
  title: Key;
  text: Key;
  target?: string | string[];
  place?: TourPlace;
  tab?: SecurityTab;
  scene?: SceneId;
  point?: boolean;
  optional?: boolean;
  warn?: boolean;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GFolder {
  id: string;
  name: string;
  typing?: boolean;
  fresh?: boolean;
  active?: boolean;
  drop?: boolean;
  dragging?: boolean;
}

interface GItem {
  id: string;
  name: string;
  active?: boolean;
  picked?: boolean;
  dragging?: boolean;
}

interface GMain {
  folder: string;
  items: GItem[];
  detail: 'item' | 'multi' | null;
  revealed?: boolean;
  copied?: boolean;
  fav?: boolean;
  pop?: 'access' | 'request' | null;
}

interface Ghost {
  tree: GFolder[] | null;
  group: string | null;
  main: GMain | null;
  toast: string | null;
  query: string | null;
  chip: string | null;
  key: string | null;
}

interface Api {
  wait: (ms: number) => Promise<void>;
  move: (selector: string, ms?: number) => Promise<void>;
  click: (selector?: string) => Promise<void>;
  press: () => void;
  release: () => void;
  set: (fn: (g: Ghost) => Ghost) => void;
  type: (text: string, apply: (s: string) => (g: Ghost) => Ghost) => Promise<void>;
}

const DEMO = {
  ru: { f1: 'Соцсети', f2: 'Сервера', group: 'Клиент «Ромашка»', items: ['Instagram', 'Facebook', 'TikTok', 'YouTube'], login: 'smm@romashka.ru', site: 'instagram.com', you: 'Вы', owner: 'Владелец', p1: 'Мария', r1: 'Только просмотр', p2: 'Андрей', r2: 'До 15 декабря', link: 'passtuck.com/r/7Hk2qXw', linkNote: 'Ссылка действует 24 часа', query: '#prod' },
  uk: { f1: 'Соцмережі', f2: 'Сервери', group: 'Клієнт «Ромашка»', items: ['Instagram', 'Facebook', 'TikTok', 'YouTube'], login: 'smm@romashka.ua', site: 'instagram.com', you: 'Ви', owner: 'Власник', p1: 'Марія', r1: 'Лише перегляд', p2: 'Андрій', r2: 'До 15 грудня', link: 'passtuck.com/r/7Hk2qXw', linkNote: 'Посилання діє 24 години', query: '#prod' },
  en: { f1: 'Social', f2: 'Servers', group: 'Client “Daisy”', items: ['Instagram', 'Facebook', 'TikTok', 'YouTube'], login: 'smm@daisy.co', site: 'instagram.com', you: 'You', owner: 'Owner', p1: 'Mariia', r1: 'View only', p2: 'Andrii', r2: 'Until 15 December', link: 'passtuck.com/r/7Hk2qXw', linkNote: 'The link works for 24 hours', query: '#prod' },
};
type Demo = (typeof DEMO)['en'];

const EMPTY: Ghost = { tree: null, group: null, main: null, toast: null, query: null, chip: null, key: null };
const TREE = '[data-tour="tree"]';
const LIST = '[data-g="list"]';

const mark = (list: GFolder[] | null, id: string, patch: Partial<GFolder>) => (list ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f));
const folders = (d: Demo, active = false): GFolder[] => [
  { id: 'f1', name: d.f1, active },
  { id: 'f2', name: d.f2 },
];
const entries = (d: Demo, n: number, active = 0): GItem[] => d.items.slice(0, n).map((name, i) => ({ id: `e${i}`, name, active: i === active }));
const withMain = (d: Demo, main: Partial<GMain>): Ghost => ({
  ...EMPTY,
  tree: folders(d, true),
  main: { folder: d.f1, items: entries(d, 3), detail: 'item', ...main },
});
const patchMain = (patch: Partial<GMain>) => (g: Ghost): Ghost => (g.main ? { ...g, main: { ...g.main, ...patch } } : g);
const patchItems = (fn: (items: GItem[]) => GItem[]) => (g: Ghost): Ghost => (g.main ? { ...g, main: { ...g.main, items: fn(g.main.items) } } : g);

const SCENES: Record<SceneId, { init: (d: Demo) => Ghost; play: (a: Api, d: Demo) => Promise<void> }> = {
  folder: {
    init: () => ({ ...EMPTY, tree: [] }),
    async play(a, d) {
      for (const [id, name] of [
        ['f1', d.f1],
        ['f2', d.f2],
      ] as const) {
        await a.move('[data-tour="new-folder"]', 800);
        await a.click('[data-tour="new-folder"]');
        a.set((g) => ({ ...g, tree: [...(g.tree ?? []), { id, name: '', typing: true }] }));
        await a.wait(250);
        await a.type(name, (s) => (g) => ({ ...g, tree: mark(g.tree, id, { name: s }) }));
        await a.wait(350);
        a.set((g) => ({ ...g, tree: mark(g.tree, id, { typing: false, fresh: true }) }));
        await a.wait(700);
      }
    },
  },
  group: {
    init: (d) => ({ ...EMPTY, tree: folders(d) }),
    async play(a, d) {
      await a.move('[data-g="f-f2"]', 900);
      a.press();
      await a.wait(200);
      a.set((g) => ({ ...g, chip: d.f2, tree: mark(g.tree, 'f2', { dragging: true }) }));
      await a.move('[data-g="f-f1"]', 900);
      a.set((g) => ({ ...g, tree: mark(g.tree, 'f1', { drop: true }) }));
      await a.wait(600);
      a.release();
      a.set((g) => ({ ...g, chip: null, group: d.group, tree: (g.tree ?? []).map((f) => ({ ...f, drop: false, dragging: false })) }));
      await a.wait(500);
    },
  },
  entries: {
    init: (d) => ({ ...EMPTY, tree: folders(d, true), main: { folder: d.f1, items: [], detail: null } }),
    async play(a, d) {
      for (let i = 0; i < 3; i++) {
        await a.move('[data-g="new-item"]', i ? 450 : 900);
        await a.click('[data-g="new-item"]');
        a.set(patchItems((items) => [...items.map((x) => ({ ...x, active: false })), { id: `e${i}`, name: d.items[i]!, active: true }]));
        a.set(patchMain({ detail: 'item' }));
        await a.wait(800);
      }
    },
  },
  details: {
    init: (d) => withMain(d, {}),
    async play(a) {
      await a.move('[data-g="eye"]', 900);
      await a.click('[data-g="eye"]');
      a.set(patchMain({ revealed: true }));
      await a.wait(1200);
      await a.move('[data-g="copy"]', 450);
      await a.click('[data-g="copy"]');
      a.set((g) => ({ ...patchMain({ copied: true })(g), toast: t('ws.copied', { label: t('field.password'), seconds: CLIPBOARD_CLEAR_MS / 1000 }) }));
      await a.wait(1400);
      a.set(patchMain({ revealed: false, copied: false }));
      await a.move('[data-g="fav"]', 700);
      await a.click('[data-g="fav"]');
      a.set(patchMain({ fav: true }));
      await a.wait(900);
    },
  },
  access: {
    init: (d) => withMain(d, {}),
    async play(a) {
      await a.move('[data-g="access"]', 900);
      await a.click('[data-g="access"]');
      a.set(patchMain({ pop: 'access' }));
      await a.wait(600);
      await a.move('[data-g="pop-row"]', 700);
    },
  },
  request: {
    init: (d) => withMain(d, {}),
    async play(a) {
      await a.move('[data-g="request"]', 900);
      await a.click('[data-g="request"]');
      a.set(patchMain({ pop: 'request' }));
      await a.wait(600);
      await a.move('[data-g="pop-copy"]', 700);
      await a.click('[data-g="pop-copy"]');
    },
  },
  move: {
    init: (d) => withMain(d, {}),
    async play(a, d) {
      const name = d.items[2]!;
      await a.move('[data-g="i-e2"]', 900);
      a.press();
      await a.wait(200);
      a.set((g) => ({ ...patchItems((items) => items.map((x) => (x.id === 'e2' ? { ...x, dragging: true } : x)))(g), chip: name }));
      await a.move('[data-g="f-f2"]', 1000);
      a.set((g) => ({ ...g, tree: mark(g.tree, 'f2', { drop: true }) }));
      await a.wait(500);
      a.release();
      a.set((g) => ({
        ...patchItems((items) => items.filter((x) => x.id !== 'e2'))(g),
        chip: null,
        tree: mark(g.tree, 'f2', { drop: false }),
        toast: t('ws.itemMoved', { name, folder: d.f2 }),
      }));
      await a.wait(1200);
    },
  },
  multi: {
    init: (d) => withMain(d, { items: entries(d, 4, -1), detail: null }),
    async play(a, d) {
      await a.move('[data-g="i-e0"]', 800);
      await a.click('[data-g="i-e0"]');
      a.set(patchMain({ items: entries(d, 4, 0), detail: 'item' }));
      await a.wait(500);
      a.set((g) => ({ ...g, key: 'Ctrl' }));
      for (const id of ['e1', 'e2']) {
        await a.move(`[data-g="i-${id}"]`, 500);
        await a.click(`[data-g="i-${id}"]`);
        a.set(patchItems((items) => items.map((x) => (x.id === id || x.id === 'e0' ? { ...x, picked: true, active: false } : x))));
        a.set(patchMain({ detail: 'multi' }));
        await a.wait(350);
      }
      a.set((g) => ({ ...g, key: null }));
      await a.wait(500);
      await a.move('[data-g="i-e1"]', 400);
      a.press();
      await a.wait(200);
      a.set((g) => ({ ...patchItems((items) => items.map((x) => (x.picked ? { ...x, dragging: true } : x)))(g), chip: t('sel.count', { count: 3 }) }));
      await a.move('[data-g="f-f2"]', 1000);
      a.set((g) => ({ ...g, tree: mark(g.tree, 'f2', { drop: true }) }));
      await a.wait(500);
      a.release();
      a.set((g) => ({
        ...patchMain({ items: (g.main?.items ?? []).filter((x) => !x.picked), detail: null })(g),
        chip: null,
        tree: mark(g.tree, 'f2', { drop: false }),
        toast: t('sel.moved', { count: 3, folder: d.f2 }),
      }));
      await a.wait(1200);
    },
  },
  search: {
    init: () => ({ ...EMPTY, query: '' }),
    async play(a, d) {
      await a.move('[data-tour="search"]', 900);
      await a.click('[data-tour="search"]');
      await a.wait(200);
      await a.type(d.query, (s) => (g) => ({ ...g, query: s }));
      await a.wait(600);
    },
  },
};

function buildSteps(twoFactor: boolean | null): Step[] {
  const tfaOff = twoFactor !== true;
  const steps: (Step | false)[] = [
    { id: 'hello', title: 'tour.helloTitle', text: 'tour.helloText', place: 'home' },
    { id: 'space', title: 'tour.spaceTitle', text: 'tour.spaceText', target: '[data-tour="org"]', place: 'home', point: true, optional: true },
    { id: 'folder', title: 'tour.folderTitle', text: 'tour.folderText', target: TREE, place: 'home', scene: 'folder' },
    { id: 'group', title: 'tour.groupTitle', text: 'tour.groupText', target: TREE, place: 'home', scene: 'group' },
    { id: 'entries', title: 'tour.entriesTitle', text: 'tour.entriesText', target: LIST, place: 'home', scene: 'entries' },
    { id: 'details', title: 'tour.detailsTitle', text: 'tour.detailsText', target: '[data-g="detail"]', place: 'home', scene: 'details' },
    { id: 'access', title: 'tour.accessTitle', text: 'tour.accessText', target: ['[data-g="head"]', '[data-g="pop"]'], place: 'home', scene: 'access' },
    { id: 'request', title: 'tour.requestTitle', text: 'tour.requestText', target: ['[data-g="head"]', '[data-g="pop"]'], place: 'home', scene: 'request' },
    { id: 'move', title: 'tour.moveTitle', text: 'tour.moveText', target: [TREE, LIST], place: 'home', scene: 'move' },
    { id: 'multi', title: 'tour.multiTitle', text: 'tour.multiText', target: [TREE, LIST], place: 'home', scene: 'multi' },
    { id: 'search', title: 'tour.searchTitle', text: 'tour.searchText', target: '[data-tour="search"]', place: 'home', scene: 'search' },
    { id: 'fav', title: 'tour.favTitle', text: 'tour.favText', target: '[data-tour="favorites"]', place: 'home', point: true, optional: true },
    { id: 'team', title: 'tour.teamTitle', text: 'tour.teamText', target: '[data-tour="team"]', place: 'home', point: true, optional: true },
    { id: 'report', title: 'tour.reportTitle', text: 'tour.reportText', target: '[data-tour="report"]', place: 'home', point: true, optional: true },
    { id: 'trash', title: 'tour.trashTitle', text: 'tour.trashText', target: '[data-tour="trash"]', place: 'home', point: true, optional: true },
    { id: 'log', title: 'tour.logTitle', text: 'tour.logText', target: '[data-tour="log"]', place: 'home', point: true, optional: true },
    { id: 'account', title: 'tour.accountTitle', text: 'tour.accountText', target: '[data-tour="account"]', place: 'home', point: true, optional: true },
    { id: 'lock', title: 'tour.lockTitle', text: 'tour.lockText', target: '[data-tour="lock"]', place: 'home', point: true, optional: true },
    { id: 'profile', title: 'tour.profileTitle', text: 'tour.profileText', target: '.gh-content', place: 'profile' },
    { id: 'look', title: 'tour.lookTitle', text: 'tour.lookText', target: '.gh-content', place: 'appearance' },
    { id: 'password', title: 'tour.passwordTitle', text: 'tour.passwordText', target: '.gh-content', place: 'security', tab: 'password' },
    { id: 'unlock', title: 'tour.unlockTitle', text: 'tour.unlockText', target: '.gh-content', place: 'security', tab: 'unlock' },
    {
      id: 'tfa',
      title: tfaOff ? 'tour.tfaOffTitle' : 'tour.tfaOnTitle',
      text: tfaOff ? 'tour.tfaOffText' : 'tour.tfaOnText',
      target: '[data-tour="tfa"]',
      place: 'security',
      tab: 'login',
      point: true,
      warn: tfaOff,
    },
    { id: 'recovery', title: 'tour.recoveryTitle', text: 'tour.recoveryText', target: '.gh-content', place: 'security', tab: 'recovery' },
    { id: 'sessions', title: 'tour.sessionsTitle', text: 'tour.sessionsText', target: '.gh-content', place: 'security', tab: 'sessions' },
    !!window.desktop && { id: 'desktop', title: 'tour.desktopTitle', text: 'tour.desktopText', target: '.gh-content', place: 'desktop' },
    { id: 'import', title: 'tour.importTitle', text: 'tour.importText', target: '.gh-content', place: 'import', optional: true },
    { id: 'apps', title: 'tour.appsTitle', text: 'tour.appsText', place: 'home' },
    { id: 'done', title: 'tour.doneTitle', text: 'tour.doneText', place: 'home' },
  ];
  return steps.filter((s): s is Step => !!s);
}

function buildMobileSteps(twoFactor: boolean | null): Step[] {
  const tfaOff = twoFactor !== true;
  return [
    { id: 'hello', title: 'tour.helloTitle', text: 'tour.mHelloText', place: 'home' },
    { id: 'folder', title: 'tour.folderTitle', text: 'tour.mFolderText', target: '[data-tour="new-folder"]', place: 'home' },
    { id: 'entries', title: 'tour.entriesTitle', text: 'tour.mEntriesText', target: '[data-tour="tree"] .tree-folder', place: 'home' },
    { id: 'folderMenu', title: 'tour.mFolderMenuTitle', text: 'tour.mFolderMenuText', place: 'home' },
    { id: 'search', title: 'tour.searchTitle', text: 'tour.mSearchText', target: '[data-tour="search"]', place: 'home' },
    { id: 'fav', title: 'tour.favTitle', text: 'tour.favText', target: '[data-tour="m-fav"]', place: 'home', optional: true },
    { id: 'report', title: 'tour.reportTitle', text: 'tour.reportText', target: '[data-tour="m-report"]', place: 'home', optional: true },
    { id: 'more', title: 'tour.mMoreTitle', text: 'tour.mMoreText', target: '[data-tour="m-more"]', place: 'home' },
    { id: 'lock', title: 'tour.lockTitle', text: 'tour.lockText', target: '[data-tour="m-lock"]', place: 'home', optional: true },
    {
      id: 'tfa',
      title: tfaOff ? 'tour.tfaOffTitle' : 'tour.tfaOnTitle',
      text: tfaOff ? 'tour.tfaOffText' : 'tour.tfaOnText',
      target: '[data-tour="tfa"]',
      place: 'security',
      tab: 'login',
      warn: tfaOff,
    },
    { id: 'recovery', title: 'tour.recoveryTitle', text: 'tour.recoveryText', place: 'security', tab: 'recovery' },
    { id: 'apps', title: 'tour.appsTitle', text: 'tour.appsText', place: 'home' },
    { id: 'done', title: 'tour.doneTitle', text: 'tour.mDoneText', place: 'home' },
  ];
}

const PAD = 6;
const GAP = 20;
const EDGE = 12;
const FACE = 42;

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function rectOf(selector: string): DOMRect | null {
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width < 2 || r.height < 2 ? null : r;
}

function measure(target: string | string[] | undefined): Box | null {
  if (!target) return null;
  const rects = (Array.isArray(target) ? target : [target]).map(rectOf).filter((r): r is DOMRect => !!r);
  if (!rects.length) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = Math.max(Math.min(...rects.map((r) => r.left)) - PAD, 4);
  const y = Math.max(Math.min(...rects.map((r) => r.top)) - PAD, 4);
  const w = Math.min(Math.max(...rects.map((r) => r.right)) + PAD, vw - 4) - x;
  const h = Math.min(Math.max(...rects.map((r) => r.bottom)) + PAD, vh - 4) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

function treeAnchor(): Box | null {
  const nav = document.querySelector(TREE);
  if (!nav) return null;
  const r = nav.getBoundingClientRect();
  const empty = nav.querySelector('.tree-empty.top');
  const last = nav.lastElementChild;
  const top = empty ? empty.getBoundingClientRect().top : last ? last.getBoundingClientRect().bottom + 1 : r.top;
  return { x: r.left, y: top, w: r.width, h: Math.max(r.bottom - top, 0) };
}

function boxOf(selector: string): Box | null {
  const r = rectOf(selector);
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

function placeCard(hole: Box | null, cw: number, ch: number, mobile: boolean) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (mobile) {
    const low = !!hole && hole.y + hole.h / 2 > vh / 2;
    return low ? { left: 8, top: 8, side: 'dock-top' } : { left: 8, top: Math.max(vh - ch - 8, 8), side: 'dock-bottom' };
  }
  const full = ch + FACE;
  const clampX = (x: number) => Math.min(Math.max(x, EDGE), vw - cw - EDGE);
  const clampY = (y: number) => Math.min(Math.max(y, EDGE), vh - full - EDGE) + FACE;
  if (!hole) return { left: (vw - cw) / 2, top: clampY((vh - full) / 2), side: 'center' };
  if (hole.x + hole.w + GAP + cw <= vw - EDGE) return { left: hole.x + hole.w + GAP, top: clampY(hole.y + hole.h / 2 - full / 2), side: 'right' };
  if (hole.x - GAP - cw >= EDGE) return { left: hole.x - GAP - cw, top: clampY(hole.y + hole.h / 2 - full / 2), side: 'left' };
  if (hole.y + hole.h + GAP + full <= vh - EDGE) return { left: clampX(hole.x + hole.w / 2 - cw / 2), top: hole.y + hole.h + GAP + FACE, side: 'below' };
  if (hole.y - GAP - full >= EDGE) return { left: clampX(hole.x + hole.w / 2 - cw / 2), top: hole.y - GAP - ch, side: 'above' };
  return { left: clampX(vw - cw - EDGE), top: clampY(vh - full - EDGE), side: 'center' };
}

interface Layout {
  hole: Box | null;
  tree: Box | null;
  main: Box | null;
  search: Box | null;
}

const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y) && Math.round(a.w) === Math.round(b.w) && Math.round(a.h) === Math.round(b.h));

export function Tour({
  twoFactor,
  onNavigate,
  onClose,
}: {
  twoFactor: boolean | null;
  onNavigate: (place: TourPlace) => void;
  onClose: () => void;
}) {
  const [mobile] = useState(isMobile);
  const [steps] = useState(() => (mobile ? buildMobileSteps(twoFactor) : buildSteps(twoFactor)));
  const d = DEMO[getLocale()] ?? DEMO.en;
  const [index, setIndex] = useState(0);
  const [round, setRound] = useState(0);
  const [layout, setLayout] = useState<Layout>({ hole: null, tree: null, main: null, search: null });
  const [pos, setPos] = useState<{ left: number; top: number; side: string } | null>(null);
  const [typed, setTyped] = useState(0);
  const [ghost, setGhost] = useState<Ghost>(EMPTY);
  const [played, setPlayed] = useState(false);
  const dir = useRef(1);
  const at = useRef(0);
  const card = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const cursorAt = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const step = steps[index]!;
  const text = t(step.text);
  const last = index === steps.length - 1;
  const counted = useMemo(() => steps.filter((s) => s.id !== 'hello' && s.id !== 'done'), [steps]);
  const order = counted.findIndex((s) => s.id === step.id);
  const sceneOn = !!step.scene;

  useEffect(() => {
    if (step.place) onNavigate(step.place);
    if (step.tab) requestSecurityTab(step.tab);
  }, [index]);

  useEffect(() => {
    let raf = 0;
    let seen = false;
    let fresh = true;
    let prev: Layout = { hole: null, tree: null, main: null, search: null };
    const started = performance.now();
    const tick = () => {
      const next: Layout = {
        hole: measure(step.target),
        tree: sceneOn ? treeAnchor() : null,
        main: sceneOn ? boxOf('main.main') : null,
        search: step.scene === 'search' ? boxOf('[data-tour="search"] input') : null,
      };
      if (next.hole) seen = true;
      if (fresh || !sameBox(prev.hole, next.hole) || !sameBox(prev.tree, next.tree) || !sameBox(prev.main, next.main) || !sameBox(prev.search, next.search)) {
        fresh = false;
        prev = next;
        setLayout(next);
      }
      if (!seen && step.optional && performance.now() - started > 900) {
        go(dir.current);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const first = Array.isArray(step.target) ? step.target[0] : step.target;
    if (first) document.querySelector(first)?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    tick();
    return () => cancelAnimationFrame(raf);
  }, [index]);

  useEffect(() => {
    const scene = step.scene ? SCENES[step.scene] : null;
    setGhost(scene ? scene.init(d) : EMPTY);
    setPlayed(false);
    const el = cursor.current;
    if (!el || reduced() || mobile || (!scene && !step.point)) {
      el?.classList.remove('on');
      setPlayed(true);
      return;
    }
    let alive = true;
    const gate = () => {
      if (!alive) throw new Error('stop');
    };
    const place = (ms: number) => {
      el.style.transitionDuration = `${ms}ms`;
      el.style.transform = `translate(${cursorAt.current.x}px, ${cursorAt.current.y}px)`;
    };
    const wait = async (ms: number) => {
      gate();
      await new Promise((r) => window.setTimeout(r, ms));
      gate();
    };
    const api: Api = {
      wait,
      async move(selector, ms = 800) {
        gate();
        await frame();
        await frame();
        const r = rectOf(selector);
        if (!r) return;
        cursorAt.current = { x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 };
        place(ms);
        await wait(ms);
      },
      async click(selector) {
        gate();
        const target = selector ? document.querySelector(selector) : null;
        el.classList.add('down');
        target?.classList.add('tour-press');
        await wait(150);
        el.classList.remove('down', 'ring');
        target?.classList.remove('tour-press');
        void el.offsetWidth;
        el.classList.add('ring');
      },
      press() {
        el.classList.add('down');
      },
      release() {
        el.classList.remove('down', 'ring');
        void el.offsetWidth;
        el.classList.add('ring');
      },
      set(fn) {
        gate();
        setGhost(fn);
      },
      async type(value, apply) {
        for (let i = 1; i <= value.length; i++) {
          gate();
          setGhost(apply(value.slice(0, i)));
          await wait(75);
        }
      },
    };
    (async () => {
      await wait(round ? 200 : 650);
      el.classList.add('on');
      if (scene) await scene.play(api, d);
      else if (step.point) {
        const sel = Array.isArray(step.target) ? step.target[0]! : step.target!;
        await api.move(sel, 900);
      }
      setPlayed(true);
    })().catch(() => {});
    return () => {
      alive = false;
      el.classList.remove('down');
    };
  }, [index, round]);

  useEffect(() => {
    if (!ghost.toast) return;
    const id = window.setTimeout(() => setGhost((g) => ({ ...g, toast: null })), 2600);
    return () => window.clearTimeout(id);
  }, [ghost.toast]);

  useEffect(() => {
    if (reduced()) {
      setTyped(text.length);
      return;
    }
    setTyped(0);
    const id = window.setInterval(() => {
      setTyped((n) => {
        if (n >= text.length) {
          window.clearInterval(id);
          return n;
        }
        return Math.min(n + 2, text.length);
      });
    }, 14);
    return () => window.clearInterval(id);
  }, [index, text]);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const fit = () => setPos(placeCard(layout.hole, el.offsetWidth, el.offsetHeight, mobile));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [layout.hole, index]);

  function go(delta: number) {
    dir.current = delta;
    const n = at.current + delta;
    if (n >= steps.length) {
      finish();
      return;
    }
    at.current = Math.max(n, 0);
    setIndex(at.current);
    setRound(0);
  }

  function finish() {
    onNavigate('home');
    onClose();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (typed < text.length) setTyped(text.length);
        else if (last) finish();
        else go(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        go(-1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [typed, text, last]);

  const hole = layout.hole ?? { x: window.innerWidth / 2, y: window.innerHeight / 2, w: 0, h: 0 };
  const done = typed >= text.length;
  const progress = order >= 0 ? (order + 1) / counted.length : 0;

  return (
    <div className={`tour${mobile ? ' mobile' : ''}`} role="dialog" aria-modal="true" aria-label={t('tour.aria')}>
      <div className="tour-catch" onClick={() => !done && setTyped(text.length)} />
      {ghost.tree && layout.tree && <GhostTree box={layout.tree} folders={ghost.tree} group={ghost.group} />}
      {ghost.main && layout.main && <GhostMain box={layout.main} main={ghost.main} d={d} />}
      {ghost.query !== null && layout.search && <GhostQuery box={layout.search} value={ghost.query} />}
      <div
        className={`tour-hole${layout.hole ? ' on' : ''}${step.warn ? ' warn' : ''}`}
        style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }}
        onClick={() => (done ? (last ? finish() : go(1)) : setTyped(text.length))}
      />
      {ghost.toast && <div className="toast tour-toast">{ghost.toast}</div>}
      <div
        ref={card}
        key={step.id}
        className={`tour-card side-${pos?.side ?? 'center'}${step.warn ? ' warn' : ''}`}
        style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
      >
        <button className="icon-btn tour-x" onClick={finish} aria-label={t('tour.skip')} title={t('tour.skip')}>
          <Icon name="close" size={16} />
        </button>
        <span className="tour-face">
          <img src={guide} alt="" draggable={false} />
          <i className={`tour-talk${done ? '' : ' on'}`} />
        </span>
        <span className="tour-who">
          <b>{t('tour.name')}</b>
          <span>{t('tour.role')}</span>
        </span>
        <h3 className="tour-title">
          {step.warn && <Icon name="alert" size={18} />}
          {t(step.title)}
        </h3>
        <p className="tour-text" onClick={() => setTyped(text.length)}>
          {text.slice(0, typed)}
          <span className="tour-ghost" aria-hidden="true">
            {text.slice(typed)}
          </span>
        </p>
        {order >= 0 && (
          <div className="tour-progress">
            <span>{t('tour.step', { n: order + 1, total: counted.length })}</span>
            <i style={{ ['--p' as string]: progress } as CSSProperties} />
          </div>
        )}
        <footer className="tour-foot">
          {index === 0 ? (
            <>
              <button className="pill" onClick={finish}>
                {t('tour.skip')}
              </button>
              <button className="primary pill" onClick={() => go(1)} autoFocus>
                {t('tour.start')} <Icon name="chevron" size={14} />
              </button>
            </>
          ) : last ? (
            <>
              <button className="pill" onClick={() => go(-1)}>
                {t('tour.back')}
              </button>
              <button className="primary pill" onClick={finish} autoFocus>
                {t('tour.finish')}
              </button>
            </>
          ) : step.id === 'tfa' && step.warn ? (
            <>
              <button className="pill" onClick={() => go(1)}>
                {t('tour.later')}
              </button>
              <button
                className="primary pill"
                onClick={() => {
                  onClose();
                  window.setTimeout(requestTfaSetup, 50);
                }}
              >
                <Icon name="shield" size={15} /> {t('tour.tfaNow')}
              </button>
            </>
          ) : (
            <>
              <button className="pill" onClick={() => go(-1)}>
                {t('tour.back')}
              </button>
              <button className="primary pill" onClick={() => go(1)} autoFocus>
                {t('tour.next')} <Icon name="chevron" size={14} />
              </button>
            </>
          )}
        </footer>
        {step.scene && (
          <button className="link tour-replay" disabled={!played} onClick={() => setRound((r) => r + 1)}>
            <Icon name="refresh" size={13} /> {t('tour.replay')}
          </button>
        )}
      </div>
      <div ref={cursor} className="tour-cursor" aria-hidden="true">
        <i className="tour-ripple" />
        <svg viewBox="0 0 24 24">
          <path d="M4 2.6v17.6l4.7-4.5 3.1 6.9 3.2-1.4-3.1-6.8h6.7z" />
        </svg>
        {ghost.key && <kbd className="tour-key">{ghost.key}</kbd>}
        {ghost.chip && <span className="tour-chip">{ghost.chip}</span>}
      </div>
    </div>
  );
}

function GhostTree({ box, folders, group }: { box: Box; folders: GFolder[]; group: string | null }) {
  const row = (f: GFolder, nested: boolean) => (
    <div key={f.id} className={`tree-folder${nested ? ' nested' : ''}`}>
      <div className={`tree-row${f.drop ? ' drop-target' : ''}${f.dragging ? ' dragging' : ''}${f.fresh ? ' tour-fresh' : ''}`} data-g={`f-${f.id}`}>
        <span className="tree-caret">
          <Icon name="chevron" size={13} />
        </span>
        <button tabIndex={-1} className={`tree-project${f.active ? ' active' : ''}`}>
          <Icon name="folder" size={15} />
          {f.typing ? (
            <span className="tree-label tour-typing">{f.name}</span>
          ) : (
            <span className="tree-label">{f.name}</span>
          )}
        </button>
      </div>
    </div>
  );
  return (
    <div className="tour-layer tree tour-gtree" style={{ left: box.x, top: box.y, width: box.w }} aria-hidden="true">
      {group ? (
        <div className="tree-client tour-fresh">
          <div className="tree-row">
            <span className="tree-caret open">
              <Icon name="chevron" size={13} />
            </span>
            <button tabIndex={-1} className="tree-project tree-group">
              <Icon name="group" size={15} />
              <span className="tree-label">{group}</span>
            </button>
          </div>
          {folders.map((f) => row(f, true))}
        </div>
      ) : (
        folders.map((f) => row(f, false))
      )}
    </div>
  );
}

function GhostTotp() {
  const [left, setLeft] = useState(24);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((n) => (n <= 1 ? 30 : n - 1)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="totp">
      <span className="totp-code mono">482 913</span>
      <span className={`totp-timer${left <= 5 ? ' low' : ''}`}>{left}</span>
    </div>
  );
}

function GhostMain({ box, main, d }: { box: Box; main: GMain; d: Demo }) {
  const active = main.items.find((x) => x.active) ?? null;
  const picked = main.items.filter((x) => x.picked);
  const meta = (name: string) => ({ type: 'login' as const, name, fields: {} });
  return (
    <div className="tour-layer tour-gmain" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true">
      <div className={`project${main.detail ? ' show-detail' : ''}`}>
        <section className="list-col" data-g="list">
          <div className="project-head" data-g="head">
            <div className="project-title">
              <span className="note small" />
              <h2>{main.folder}</h2>
            </div>
            <button tabIndex={-1} className="icon-btn" data-g="access">
              <Icon name="users" />
            </button>
            <button tabIndex={-1} className="icon-btn" data-g="request">
              <Icon name="send" />
            </button>
            <button tabIndex={-1} className="icon-btn danger">
              <Icon name="trash" />
            </button>
          </div>
          <div className="search">
            <Icon name="search" />
            <input readOnly tabIndex={-1} placeholder={t('project.search')} />
          </div>
          <button tabIndex={-1} className="primary new-item" data-g="new-item">
            <Icon name="plus" /> {t('project.addItem')}
          </button>
          <div className="items">
            {main.items.length === 0 && <div className="empty small">{t('project.empty')}</div>}
            {main.items.map((i, idx) => (
              <button
                key={i.id}
                tabIndex={-1}
                data-g={`i-${i.id}`}
                style={{ ['--i' as string]: idx } as CSSProperties}
                className={`item${i.picked ? ' picked' : i.active && !picked.length ? ' active' : ''}${i.dragging ? ' tour-dragging' : ''}`}
              >
                <EntryIcon meta={meta(i.name)} />
                <span className="item-text">
                  <span className="item-name">{i.name}</span>
                  <span className="item-sub">{d.login}</span>
                </span>
                <span className="item-type">{t('type.login')}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="detail-col" data-g="detail">
          {main.detail === 'multi' ? (
            <div className="empty big multi-pick">
              <span className="multi-stack">
                {picked.slice(0, 3).map((i) => (
                  <EntryIcon key={i.id} meta={meta(i.name)} />
                ))}
              </span>
              <h2>{t('sel.count', { count: picked.length })}</h2>
              <p>{t('sel.hint')}</p>
              <div className="empty-actions">
                <button tabIndex={-1} className="primary">
                  <Icon name="folder" size={16} /> {t('sel.move')}
                </button>
                <button tabIndex={-1} className="pill">
                  {t('sel.clear')}
                </button>
              </div>
            </div>
          ) : main.detail === 'item' && active ? (
            <article className="detail" key={active.id}>
              <header className="detail-head">
                <EntryIcon meta={meta(active.name)} size="lg" />
                <div className="detail-title">
                  <h2>{active.name}</h2>
                  <span>{t('type.login')}</span>
                </div>
                <div className="detail-actions">
                  <button tabIndex={-1} className={`icon-btn fav-btn${main.fav ? ' on' : ''}`} data-g="fav">
                    <Icon name="star" filled={!!main.fav} />
                  </button>
                  <button tabIndex={-1} className="icon-btn">
                    <Icon name="folderMove" />
                  </button>
                  <button tabIndex={-1} className="icon-btn danger">
                    <Icon name="trash" />
                  </button>
                  <button tabIndex={-1} className="primary pill">
                    <Icon name="edit" size={15} /> {t('common.edit')}
                  </button>
                </div>
              </header>
              <div className="detail-body">
                <div className="group">
                  <GRow icon="globe" label={t('field.url')}>
                    <span className="value link-value">{d.site}</span>
                  </GRow>
                  <GRow icon="user" label={t('field.username')}>
                    <span className="value">{d.login}</span>
                    <span className="icon-btn row-action">
                      <Icon name="copy" size={16} />
                    </span>
                  </GRow>
                  <GRow icon="key" label={t('field.password')}>
                    <span className={`value mono${main.revealed ? '' : ' masked'}`}>{main.revealed ? 'Gr4ph!te-Sky-29' : '••••••••••••'}</span>
                    <span className="icon-btn row-action" data-g="eye">
                      <Icon name={main.revealed ? 'eyeOff' : 'eye'} size={16} />
                    </span>
                    <span className={`icon-btn row-action${main.copied ? ' done' : ''}`} data-g="copy">
                      <Icon name={main.copied ? 'check' : 'copy'} size={16} />
                    </span>
                  </GRow>
                  <GRow icon="shield" label={t('field.totp')}>
                    <GhostTotp />
                  </GRow>
                </div>
              </div>
            </article>
          ) : null}
        </section>
      </div>
      {main.pop === 'access' && (
        <div className="card tour-gpop" data-g="pop">
          <h3>{t('project.whoSees')}</h3>
          {[
            [d.you, d.owner],
            [d.p1, d.r1],
            [d.p2, d.r2],
          ].map(([name, role], i) => (
            <div key={name} className="tour-gpop-row" data-g={i === 2 ? 'pop-row' : undefined}>
              <span className="user-avatar">{name!.charAt(0)}</span>
              <span className="tour-gpop-name">{name}</span>
              <span className={`tour-gpop-role${i === 2 ? ' temp' : ''}`}>
                {i === 2 && <Icon name="clock" size={12} />}
                {role}
              </span>
            </div>
          ))}
        </div>
      )}
      {main.pop === 'request' && (
        <div className="card tour-gpop" data-g="pop">
          <h3>{t('project.requestByLink')}</h3>
          <div className="tour-gpop-link">
            <Icon name="link" size={14} />
            <span className="mono">{d.link}</span>
            <span className="icon-btn" data-g="pop-copy">
              <Icon name="copy" size={15} />
            </span>
          </div>
          <p className="note small">{d.linkNote}</p>
        </div>
      )}
    </div>
  );
}

function GRow({ icon, label, children }: { icon: 'globe' | 'user' | 'key' | 'shield'; label: string; children: ReactNode }) {
  return (
    <div className="row">
      <span className="row-icon">
        <Icon name={icon} />
      </span>
      <div className="row-main">
        <span className="row-label">{label}</span>
        <div className="row-value">{children}</div>
      </div>
    </div>
  );
}

function GhostQuery({ box, value }: { box: Box; value: string }) {
  const [bg, setBg] = useState('transparent');
  useEffect(() => {
    const host = document.querySelector('[data-tour="search"]');
    if (host) setBg(getComputedStyle(host).backgroundColor);
  }, []);
  return (
    <span className="tour-layer tour-gquery" style={{ left: box.x, top: box.y, width: box.w, height: box.h, background: bg }} aria-hidden="true">
      {value}
      <i />
    </span>
  );
}
