import type { ReactNode } from 'react';
import { markPaths } from './Brand';

const W = 2600;
const H = 260;
const WALL = 196;

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const Rack = () => (
  <g>
    <rect x={-46} y={-118} width={92} height={130} rx={4} />
    {[0, 1, 2, 3, 4].map((u) => (
      <g key={u}>
        <rect x={-37} y={-108 + u * 20} width={74} height={14} rx={2} />
        <circle className="pt" cx={-28} cy={-101 + u * 20} r={2} />
        <path className="thin" d={`M0 ${-103 + u * 20}h28M0 ${-99 + u * 20}h28`} />
      </g>
    ))}
  </g>
);

const Browser = () => (
  <g>
    <rect x={-88} y={-124} width={176} height={136} rx={6} />
    <path d="M-88 -104H88" />
    {[0, 1, 2].map((i) => (
      <circle key={i} className="pt" cx={-76 + i * 9} cy={-114} r={2.5} />
    ))}
    <rect className="thin" x={-44} y={-119} width={120} height={10} rx={5} />
    <rect x={-50} y={-88} width={100} height={16} rx={3} />
    <rect x={-50} y={-64} width={100} height={16} rx={3} />
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <circle key={i} className="pt" cx={-38 + i * 9} cy={-56} r={2} />
    ))}
    <rect className="fill" x={-50} y={-38} width={100} height={16} rx={3} />
  </g>
);

const Database = () => (
  <g>
    <ellipse cx={0} cy={-92} rx={39} ry={11} />
    <path d="M-39 -92V12M39 -92V12" />
    <path d="M-39 -64a39 11 0 0 0 78 0M-39 -36a39 11 0 0 0 78 0" />
  </g>
);

const Terminal = () => (
  <g>
    <rect x={-76} y={-100} width={152} height={112} rx={6} />
    <path d="M-76 -82H76" />
    <circle className="pt" cx={-64} cy={-91} r={2.5} />
    <circle className="pt" cx={-55} cy={-91} r={2.5} />
    <path d="M-62 -68l6 5-6 5" />
    <text x={-48} y={-58}>
      ssh deploy@
    </text>
    <path d="M-62 -44l6 5-6 5" />
    <rect className="fill" x={-48} y={-43} width={8} height={11} />
  </g>
);

const Globe = () => (
  <g>
    <circle cx={0} cy={-52} r={44} />
    <ellipse className="thin" cx={0} cy={-52} rx={20} ry={44} />
    <path className="thin" d="M0 -96V-8M-44 -52H44M-38 -74H38M-38 -30H38" />
  </g>
);

const Phone = () => (
  <g>
    <rect x={-33} y={-112} width={66} height={124} rx={10} />
    <path className="thin" d="M-8 -104h16" />
    <text className="otp" x={0} y={-66} textAnchor="middle">
      482 913
    </text>
    <rect className="thin" x={-23} y={-56} width={46} height={4} rx={2} />
    <rect className="fill" x={-23} y={-56} width={28} height={4} rx={2} />
  </g>
);

const Padlock = () => (
  <g>
    <path d="M-23 -64V-82a23 23 0 0 1 46 0V-64" />
    <rect x={-37} y={-64} width={74} height={76} rx={8} />
    <circle cx={0} cy={-42} r={6} />
    <path d="M0 -36v10" />
  </g>
);

const Folders = () => (
  <g>
    <path d="M-37 -88h30l8 9h52a6 6 0 0 1 6 6V-8" />
    <path d="M-59 12V-68a6 6 0 0 1 6-6h30l8 9h52a6 6 0 0 1 6 6V12" />
    <path className="thin" d="M-41 -40h50M-41 -30h34" />
  </g>
);

const Admin = () => (
  <g>
    <rect x={-79} y={-110} width={158} height={122} rx={6} />
    <path d="M-79 -92H79M-39 -92V12" />
    <path className="thin" d="M-69 -78h20M-69 -66h20M-69 -54h20M-69 -42h20" />
    <rect className="fill" x={-27} y={-80} width={44} height={8} rx={2} />
    <rect x={-27} y={-64} width={94} height={30} rx={3} />
    <rect x={-27} y={-26} width={44} height={20} rx={3} />
    <rect x={23} y={-26} width={44} height={20} rx={3} />
  </g>
);

const Keys = () => (
  <g>
    <circle cx={0} cy={-80} r={13} />
    <path d="M0 -67V-60" />
    <circle cx={0} cy={-46} r={14} />
    <circle className="thin" cx={0} cy={-46} r={5} />
    <path d="M14 -46H62M46 -46v9M56 -46v6" />
  </g>
);

const Cloud = () => (
  <g>
    <path d="M-60 -30a24 24 0 0 1 10-46a32 32 0 0 1 60-8a26 26 0 0 1 38 26a20 20 0 0 1-4 28Z" />
    <path className="thin" d="M-20 -46l10 10 22-22" />
  </g>
);

const BIG: { C: () => ReactNode; t: number; l: number; r: number }[] = [
  { C: Rack, t: -118, l: -46, r: 46 },
  { C: Browser, t: -124, l: -88, r: 88 },
  { C: Database, t: -103, l: -39, r: 39 },
  { C: Terminal, t: -100, l: -76, r: 76 },
  { C: Globe, t: -96, l: -44, r: 44 },
  { C: Phone, t: -112, l: -33, r: 33 },
  { C: Padlock, t: -105, l: -37, r: 37 },
  { C: Folders, t: -88, l: -59, r: 65 },
  { C: Admin, t: -110, l: -79, r: 79 },
  { C: Keys, t: -93, l: -14, r: 62 },
  { C: Cloud, t: -84, l: -60, r: 68 },
];

const MASCOT_X = W / 2 + 120;
const MASCOT_FREE = 150;

function Mascot() {
  return (
    <g className="mascot" transform={`translate(${MASCOT_X} ${WALL + 20}) scale(0.58) translate(-160 -318)`}>
      {markPaths()}
    </g>
  );
}

const Pill = () => (
  <g>
    <rect x={-30} y={-9} width={60} height={18} rx={9} />
    {[0, 1, 2, 3, 4].map((i) => (
      <circle key={i} className="pt" cx={-18 + i * 9} cy={0} r={1.8} />
    ))}
  </g>
);
const Star = () => <path d="M0 -8V8M-7 -4L7 4M-7 4L7 -4" />;
const MiniKey = () => (
  <g>
    <circle cx={-10} cy={0} r={6} />
    <path d="M-4 0H14M9 0v5M13 0v4" />
  </g>
);
const MiniLock = () => (
  <g>
    <path d="M-6 -3v-4a6 6 0 0 1 12 0v4" />
    <rect x={-9} y={-3} width={18} height={14} rx={3} />
  </g>
);
const Label = (text: string) => () => <text className="tag">{text}</text>;
const Arc = () => <path className="dash" d="M-40 10q40 -36 80 0" />;
const Dot = () => <circle className="pt" cx={0} cy={0} r={2.2} />;
const Cursor = () => <path d="M0 -9V9M-4 -9h8M-4 9h8" />;

const SMALL: (() => ReactNode)[] = [Pill, Star, MiniKey, MiniLock, Label('2FA'), Label('@'), Label('{ }'), Label('***'), Arc, Dot, Dot, Cursor, Star, Pill, MiniKey];

function Wall({ rand }: { rand: () => number }) {
  const rows = [WALL + 12, WALL + 34, WALL + 56, H + 10];
  const joints: string[] = [];
  for (let r = 1; r < rows.length; r++) {
    let x = -rand() * 60;
    while (x < W) {
      joints.push(`M${x.toFixed(1)} ${rows[r - 1]}V${rows[r]}`);
      x += 54 + rand() * 62;
    }
  }
  const loose: string[] = [];
  for (let i = 0; i < 7; i++) {
    let x = 80 + rand() * (W - 160);
    if (Math.abs(x - MASCOT_X) < MASCOT_FREE) x += MASCOT_FREE * 2;
    const w = 38 + rand() * 28;
    const a = (rand() - 0.5) * 18;
    loose.push(`${x.toFixed(0)},${w.toFixed(0)},${a.toFixed(1)}`);
  }
  return (
    <g>
      <rect className="wall" x={-10} y={WALL} width={W + 20} height={H - WALL + 20} />
      <path d={`M-10 ${WALL}H${W + 10}M-10 ${WALL + 12}H${W + 10}`} />
      <path className="thin" d={rows.slice(1, 3).map((y) => `M-10 ${y}H${W + 10}`).join('')} />
      <path className="thin" d={joints.join('')} />
      {loose.map((l) => {
        const [x, w, a] = l.split(',').map(Number) as [number, number, number];
        return (
          <g key={l} transform={`translate(${x} ${WALL - 7}) rotate(${a})`}>
            <rect className="wall" x={-w / 2} y={-6} width={w} height={13} rx={1.5} />
            <rect x={-w / 2} y={-6} width={w} height={13} rx={1.5} />
          </g>
        );
      })}
    </g>
  );
}

type Placed = { x: number; y: number; r: number; s: number; C: () => ReactNode; tone?: string };

const TONES = ['acc-mint', 'acc-peach', 'acc-butter', '', ''];

function layout() {
  const rand = rng(20261128);
  const big: Placed[] = [];
  const spans: [number, number][] = [[MASCOT_X - MASCOT_FREE, MASCOT_X + MASCOT_FREE]];
  const boxes: { a: number; b: number; top: number }[] = [];
  const recent: (() => ReactNode)[] = [];
  const order = [...BIG, ...BIG, ...BIG].sort(() => rand() - 0.5);
  let edge = 30;
  let i = 0;
  while (edge < W - 40) {
    let o = order[i++ % order.length]!;
    for (let k = 0; k < order.length && recent.includes(o.C); k++) o = order[i++ % order.length]!;
    const s = 0.92 + rand() * 0.4;
    let x = edge + 34 + rand() * 70 - o.l * s;
    const hit = spans.find(([a, b]) => x + o.l * s < b && x + o.r * s > a);
    if (hit) x = hit[1] + 34 - o.l * s;
    if (x + o.r * s > W) break;
    const y = WALL + 4 + rand() * 24;
    big.push({ x, y, r: (rand() - 0.5) * 14, s, C: o.C });
    spans.push([x + o.l * s, x + o.r * s]);
    boxes.push({ a: x + o.l * s - 40, b: x + o.r * s + 40, top: y + o.t * s - 34 });
    recent.push(o.C);
    if (recent.length > 3) recent.shift();
    edge = x + o.r * s;
  }
  const small: Placed[] = [];
  let tries = 0;
  while (small.length < 24 && tries++ < 2000) {
    const x = rand() * W;
    const y = 18 + rand() * (WALL - 90);
    const free = !boxes.some((b) => x > b.a && x < b.b && y > b.top) && Math.abs(x - MASCOT_X) > MASCOT_FREE + 20;
    if (!free || small.some((o) => Math.hypot(o.x - x, (o.y - y) * 1.6) < 95)) continue;
    small.push({
      x,
      y,
      r: (rand() - 0.5) * 30,
      s: 1.05 + rand() * 0.5,
      C: SMALL[Math.floor(rand() * SMALL.length)]!,
      tone: TONES[Math.floor(rand() * TONES.length)],
    });
  }
  return { big, small, rand };
}

const { big, small, rand } = layout();
const wall = <Wall rand={rand} />;

const place = ({ x, y, r, s }: Placed) => `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r.toFixed(1)}) scale(${s.toFixed(2)})`;

export function AuthScenery() {
  return (
    <div className="auth-scenery" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice">
        <g className="floaters">
          {small.map((p, k) => (
            <g key={k} className={p.tone || undefined} transform={place(p)}>
              <p.C />
            </g>
          ))}
        </g>
        {big.map((p, k) => (
          <g key={k} className="obj" transform={place(p)}>
            <p.C />
          </g>
        ))}
        <Mascot />
        {wall}
      </svg>
    </div>
  );
}
