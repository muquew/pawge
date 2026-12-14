/**
 * Bookmark sprite — authoring source for the v2 pet pack.
 *
 * The art and every keyframe live here as plain numbers; running this script
 * writes the pure-data pack. (Studio's timeline editor will replace this file
 * as the authoring surface.)
 *
 *   node pets/bookmark/author.mjs [out.json]
 *
 * Design follows the approved sheets in pets/bookmark/design/: a pale paper
 * card with a fold line and a V notch, a tilted paperclip on top, a coral
 * ribbon tied at the top-right corner hanging to the floor (physics, one
 * smooth skinned strip), ringed eyes, mitten hands and little boots. Three
 * drawn views: front, three-quarter (walks; faces right, the ribbon swings to
 * the back), back (privacy: it turns away).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.argv[2] || path.join(HERE, 'petpack.json');

/* ------------------------------------------------------------ geometry */
const r2 = (v) => Math.round(v * 100) / 100;
const RAD = Math.PI / 180;

/** Split long straight segments so skinned outlines bend smoothly. */
function subdiv(d, step = 7) {
  const tok = d.match(/[MLQCZ]|-?(?:\d+\.?\d*|\.\d+)/g);
  let out = '';
  let i = 0;
  let cur = null;
  let start = null;
  let cmd = null;
  while (i < tok.length) {
    if (/[MLQCZ]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'Z') { out += 'Z '; cur = start; continue; }
    const n = { M: 1, L: 1, Q: 2, C: 3 }[cmd];
    const p = [];
    for (let k = 0; k < n; k++) { p.push([+tok[i], +tok[i + 1]]); i += 2; }
    if (cmd === 'L' && cur) {
      const [x, y] = p[0];
      const len = Math.hypot(x - cur[0], y - cur[1]);
      const parts = Math.max(1, Math.ceil(len / step));
      for (let s = 1; s <= parts; s++) {
        out += `L${r2(cur[0] + ((x - cur[0]) * s) / parts)} ${r2(cur[1] + ((y - cur[1]) * s) / parts)} `;
      }
    } else {
      out += cmd + p.map((q) => `${r2(q[0])} ${r2(q[1])}`).join(' ') + ' ';
    }
    cur = p[p.length - 1];
    if (cmd === 'M') { start = cur; cmd = 'L'; }
  }
  return out.trim();
}

/** Transform every point of an M/L/Q/C/Z path. */
function tf(d, fn) {
  return d.replace(/(-?(?:\d+\.?\d*|\.\d+))\s+(-?(?:\d+\.?\d*|\.\d+))/g, (_, x, y) => {
    const [a, b] = fn(+x, +y);
    return `${r2(a)} ${r2(b)}`;
  });
}
const place = (d, x, y, sx = 1, sy = 1) => tf(d, (a, b) => [x + a * sx, y + b * sy]);
const mirrorX = (d) => tf(d, (a, b) => [-a, b]);

function ellipse(cx, cy, rx, ry) {
  const k = 0.5523;
  return `M${r2(cx + rx)} ${r2(cy)} C${r2(cx + rx)} ${r2(cy + ry * k)} ${r2(cx + rx * k)} ${r2(cy + ry)} ${r2(cx)} ${r2(cy + ry)} ` +
    `C${r2(cx - rx * k)} ${r2(cy + ry)} ${r2(cx - rx)} ${r2(cy + ry * k)} ${r2(cx - rx)} ${r2(cy)} ` +
    `C${r2(cx - rx)} ${r2(cy - ry * k)} ${r2(cx - rx * k)} ${r2(cy - ry)} ${r2(cx)} ${r2(cy - ry)} ` +
    `C${r2(cx + rx * k)} ${r2(cy - ry)} ${r2(cx + rx)} ${r2(cy - ry * k)} ${r2(cx + rx)} ${r2(cy)} Z`;
}

/** Closed outline around a polyline with round ends (limbs, cords). */
function capsule(pts, w0, w1 = w0, step = 3) {
  const dense = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let s = 0; s < n; s++) dense.push([a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n]);
  }
  dense.push(pts[pts.length - 1]);
  const L = [];
  const R = [];
  dense.forEach((p, i) => {
    const a = dense[Math.max(0, i - 1)];
    const b = dense[Math.min(dense.length - 1, i + 1)];
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    const w = (w0 + ((w1 - w0) * i) / (dense.length - 1)) / 2;
    L.push([p[0] - ty * w, p[1] + tx * w, tx, ty, w]);
    R.push([p[0] + ty * w, p[1] - tx * w, tx, ty, w]);
  });
  const f = (q) => `${r2(q[0])} ${r2(q[1])}`;
  const e = L[L.length - 1];
  const s0 = L[0];
  let d = `M${f(L[0])}`;
  for (let i = 1; i < L.length; i++) d += ` L${f(L[i])}`;
  d += ` Q${f([dense[dense.length - 1][0] + e[2] * e[4] * 1.3, dense[dense.length - 1][1] + e[3] * e[4] * 1.3])} ${f(R[R.length - 1])}`;
  for (let i = R.length - 2; i >= 0; i--) d += ` L${f(R[i])}`;
  d += ` Q${f([dense[0][0] - s0[2] * s0[4] * 1.3, dense[0][1] - s0[3] * s0[4] * 1.3])} ${f(L[0])} Z`;
  return d;
}

/* ------------------------------------------------------------ skeleton */
// Bones are authored by setup WORLD position/rotation; local values are derived.
const bones = [];
const W = new Map();
function bone(name, parent, wx, wy, wrot = 0, length = 0) {
  const b = { name };
  if (parent) {
    const p = W.get(parent);
    const dx = wx - p.x;
    const dy = wy - p.y;
    const c = Math.cos(-p.rot * RAD);
    const s = Math.sin(-p.rot * RAD);
    b.parent = parent;
    b.x = r2(dx * c - dy * s);
    b.y = r2(dx * s + dy * c);
    b.rotation = r2(wrot - p.rot);
  } else {
    b.x = wx; b.y = wy; b.rotation = wrot;
  }
  if (length) b.length = length;
  for (const k of ['x', 'y', 'rotation']) if (b[k] === 0) delete b[k];
  bones.push(b);
  W.set(name, { x: wx, y: wy, rot: wrot, length });
}
const tipOf = (n) => { const b = W.get(n); return [b.x + Math.cos(b.rot * RAD) * b.length, b.y + Math.sin(b.rot * RAD) * b.length]; };

// Proportions follow the approved design sheets (pets/bookmark/design/).
const TOP = -112; // card top
const BOT = -15; // card bottom (legs below)
const CREASE = -57; // the fold line: the hinge between the two card bones
bone('root', null, 0, 0);
bone('footL', 'root', -14, 0);
bone('footR', 'root', 14, 0);
bone('hip', 'root', 0, BOT, -90, BOT - CREASE); // lower card, pointing up
bone('chest', 'hip', 0, CREASE, -90, CREASE - TOP); // upper card
bone('face', 'chest', 0, -70, 0);
bone('eyes', 'face', 0, -78, 0);
bone('thighL', 'hip', -14, -16, 90, 8);
bone('shinL', 'thighL', -14, -8, 90, 8);
bone('thighR', 'hip', 14, -16, 90, 8);
bone('shinR', 'thighR', 14, -8, 90, 8);
bone('armL', 'chest', -28.5, -55, 116, 10);
bone('handL', 'armL', ...tipOf('armL'), 104, 8);
bone('armR', 'chest', 28.5, -55, 64, 10);
bone('handR', 'armR', ...tipOf('armR'), 76, 8);
bone('clip', 'chest', 8, TOP, 14); // paperclip, tilted like the sheet
// ribbon: tied at the top-right corner, hangs to the floor in an S
bone('knot', 'chest', 30, -108, 0);
const RIB = [[28, 15], [64, 27], [102, 27], [80, 27], [98, 28]];
let rp = [31, -107];
RIB.forEach(([ang, len], i) => {
  bone(`rib${i + 1}`, i ? `rib${i}` : 'knot', rp[0], rp[1], ang, len);
  rp = tipOf(`rib${i + 1}`);
});

/* ------------------------------------------------------------ palette */
const palette = {
  paper: '#FEF1E9',
  paperShade: '#F3DED1',
  paperBack: '#EFDACB',
  edge: '#E4C9B7',
  ink: '#3C3633',
  coral: '#EA6B58',
  coralDark: '#C84B3C',
  coralLight: '#F28A79',
  blush: '#F6A096',
  mouth: '#B4473C',
  metal: '#A7AEB6',
  metalDark: '#6E757D',
  shine: '#FFFFFF',
};
const SW = 3.2;
const stroke = { stroke: '$ink', 'stroke-width': SW, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };

/* ------------------------------------------------------------ art */
const CARD_SKIN = ['hip', 'chest'];

// Front card: rounded top-left, a small curl at the top-right where the ribbon
// is tied, slightly wider at the bottom, V notch between the legs.
const cardFront = subdiv(
  `M-20 ${TOP} L25 ${TOP} Q29.5 ${TOP - 0.6} 29.6 ${TOP + 3} Q29.4 ${TOP + 5} 28.6 ${TOP + 5.6} L30 ${BOT} L9 ${BOT} L0 ${BOT - 11} L-9 ${BOT} L-30 ${BOT} L-28.6 ${TOP + 8} Q-28.6 ${TOP} -20 ${TOP} Z`,
);
const creaseFront = subdiv(`M-29.2 ${CREASE} Q0 ${CREASE + 0.8} 29.2 ${CREASE}`);
const creaseTicks = `M-29.2 ${CREASE} L-23 ${CREASE + 3} M29.2 ${CREASE} L23 ${CREASE + 3} M-29.2 ${CREASE - 0.6} L-25 ${CREASE - 2.4} M29.2 ${CREASE - 0.6} L25 ${CREASE - 2.4}`;
const shadeFront = subdiv(`M20 ${TOP + 3} L27.6 ${TOP + 5.6} L29 ${BOT + 1} L21.6 ${BOT + 1} Z`);
const shineFront = subdiv(`M-25 ${CREASE - 4} L-24.8 ${TOP + 9} Q-24.6 ${TOP + 4} -19 ${TOP + 4} L-4 ${TOP + 4}`);

// Three-quarter (facing right): narrower, near (left) edge shows its thickness.
const cardThree = subdiv(
  `M-17 ${TOP} L20.5 ${TOP} Q24.6 ${TOP - 0.4} 24.7 ${TOP + 3} Q24.6 ${TOP + 5} 23.8 ${TOP + 5.4} L25 ${BOT} L7.5 ${BOT} L-0.5 ${BOT - 10} L-8.5 ${BOT} L-28 ${BOT} L-26.6 ${TOP + 8} Q-26.6 ${TOP} -18 ${TOP} Z`,
);
const bandThree = subdiv(`M-26.6 ${TOP + 8} Q-26.6 ${TOP} -18 ${TOP} L-15.5 ${TOP} Q-23 ${TOP + 0.5} -23 ${TOP + 8} L-24.2 ${BOT} L-28 ${BOT} Z`);
const bandLine = subdiv(`M-23 ${TOP + 8} L-24.2 ${BOT}`);
const creaseThree = subdiv(`M-23.6 ${CREASE} Q0 ${CREASE + 0.8} 24.4 ${CREASE}`);
const cardBack = mirrorX(cardFront);
const creaseBack = mirrorX(creaseFront);

// Boots: front view toes point outward; three-quarter view toes point forward.
const boot = (s, fwd) => {
  const x = s * 14;
  const t = fwd ? 1 : s; // toe direction
  return subdiv(`M${x - 4.6 * t} -19 L${x - 4.3 * t} -1.5 Q${x - 4.3 * t} 0.8 ${x - 2 * t} 0.8 L${x + 6.6 * t} 0.8 Q${x + 9.4 * t} 0.8 ${x + 9 * t} -1.8 Q${x + 8.4 * t} -5 ${x + 4.2 * t} -5.2 L${x + 4.6 * t} -19 Z`, 5);
};
const bootCuff = (s, fwd) => {
  const x = s * 14;
  const t = fwd ? 1 : s;
  return `M${x - 4.6 * t} -19 L${x + 4.6 * t} -19 L${x + 4.5 * t} -14.5 L${x - 4.5 * t} -14.5 Z`;
};

// Arms: short tubes; hands are little mittens with a thumb.
const armArt = (name) => {
  const a = W.get(name);
  const h = name === 'armL' ? 'handL' : 'handR';
  const s = name === 'armL' ? -1 : 1;
  const [hx, hy] = tipOf(h);
  const pts = [[a.x, a.y], tipOf(name), [hx, hy]];
  const mitten = `M${hx - 3.8} ${hy - 1} Q${hx - 4.2} ${hy + 4.6} ${hx} ${hy + 4.6} Q${hx + 4.2} ${hy + 4.6} ${hx + 3.8} ${hy - 1} Q${hx + 3.2} ${hy - 3.6} ${hx} ${hy - 3.6} Q${hx - 3.2} ${hy - 3.6} ${hx - 3.8} ${hy - 1} Z`;
  const thumb = `M${hx - s * 2.8} ${hy + 1} Q${hx - s * 6.4} ${hy + 0.6} ${hx - s * 5.2} ${hy + 3.6} Q${hx - s * 4.2} ${hy + 5} ${hx - s * 2} ${hy + 3.4}`;
  return { arm: capsule(pts, 5.8, 5.4), hand: mitten, thumb };
};

// Paperclip: back loop (behind the card) + front loop (over it), tilted 14°.
const rot = (d, ang, cx, cy) => tf(d, (x, y) => {
  const c = Math.cos(ang * RAD);
  const sn = Math.sin(ang * RAD);
  return [cx + (x - cx) * c - (y - cy) * sn, cy + (x - cx) * sn + (y - cy) * c];
});
const clipBack = rot(`M1 ${TOP + 10} L1 ${TOP - 30} Q1 ${TOP - 40} 9.5 ${TOP - 40} Q18 ${TOP - 40} 18 ${TOP - 30} L18 ${TOP - 6}`, 14, 8, TOP);
const clipFront = rot(`M15 ${TOP - 10} L15 ${TOP + 14} Q15 ${TOP + 21} 9.5 ${TOP + 21} Q4 ${TOP + 21} 4 ${TOP + 14} L4 ${TOP - 24} Q4 ${TOP - 31} 9.5 ${TOP - 31} Q14 ${TOP - 31} 14 ${TOP - 24} L14 ${TOP - 15}`, 14, 8, TOP);
const metal = (d) => [
  { attrs: { d, fill: 'none', stroke: '$metalDark', 'stroke-width': 5.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
  { attrs: { d, fill: 'none', stroke: '$metal', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
  { attrs: { d, fill: 'none', stroke: '$shine', 'stroke-width': 0.9, 'stroke-linecap': 'round', opacity: 0.85 } },
];

// Ribbon: one continuous two-tone strip along the rib bones, swallowtail end.
const ribPts = [[31, -107], ...RIB.map((_, i) => tipOf(`rib${i + 1}`))];
const ribW = [8, 12, 14.5, 15.5, 15, 14];
function ribbonPath() {
  const dense = [];
  for (let i = 0; i < ribPts.length - 1; i++) {
    for (let k = 0; k < 4; k++) {
      const u = k / 4;
      const a = ribPts[i];
      const b = ribPts[i + 1];
      dense.push({ p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], w: ribW[i] + (ribW[i + 1] - ribW[i]) * u });
    }
  }
  dense.push({ p: ribPts[ribPts.length - 1], w: ribW[ribW.length - 1] });
  const L = [];
  const R = [];
  dense.forEach((d, i) => {
    const a = dense[Math.max(0, i - 1)].p;
    const b = dense[Math.min(dense.length - 1, i + 1)].p;
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    L.push([d.p[0] - ty * d.w / 2, d.p[1] + tx * d.w / 2]);
    R.push([d.p[0] + ty * d.w / 2, d.p[1] - tx * d.w / 2]);
  });
  const end = dense[dense.length - 1].p;
  const pre = dense[dense.length - 2].p;
  let ex = end[0] - pre[0];
  let ey = end[1] - pre[1];
  const el = Math.hypot(ex, ey) || 1;
  ex /= el; ey /= el;
  const notch = [end[0] - ex * 7, end[1] - ey * 7];
  const f = (q) => `${r2(q[0])} ${r2(q[1])}`;
  const smooth = (arr) => {
    let d = '';
    for (let i = 1; i < arr.length - 1; i++) d += ` Q${f(arr[i])} ${f([(arr[i][0] + arr[i + 1][0]) / 2, (arr[i][1] + arr[i + 1][1]) / 2])}`;
    return d + ` L${f(arr[arr.length - 1])}`;
  };
  const body = `M${f(L[0])}` + smooth(L) + ` L${f(notch)} L${f(R[R.length - 1])}` + smooth([...R].reverse()) + ' Z';
  const mid = dense.map((d, i) => [(d.p[0] * 0.4 + R[i][0] * 0.6), (d.p[1] * 0.4 + R[i][1] * 0.6)]);
  const shade = `M${f(mid[0])}` + smooth(mid.slice(0, -1)) + ` L${f(R[R.length - 1])}` + smooth([...R].reverse()) + ' Z';
  return { body, shade };
}
const ribbon = ribbonPath();
const RIB_SKIN = ['knot', ...RIB.map((_, i) => `rib${i + 1}`)];
const knotArt = [
  `M31 -111 Q24 -116 23.5 -110 Q24 -104.5 30 -106.5 Z`,
  `M31.5 -110.6 Q36 -117 39 -111.5 Q38.6 -106 32 -106.6 Z`,
];

/* faces: shapes centred on (0,0), placed per view ------------------- */
// the sheet's eyes: white ring, big dark iris, two highlights; lashes on closed eyes
const ring = (s, rx = 6.6, ry = 6.8) => [
  { d: ellipse(0, 0, rx, ry), fill: '$shine', line: 2.2 },
  { d: ellipse(0.6 * s, 0.8, rx * 0.72, ry * 0.74), fill: '$ink' },
  { d: ellipse(-1.2 * s, -1.6, 1.8, 1.8), fill: '$shine' },
  { d: ellipse(2 * s, 2.6, 0.8, 0.8), fill: '$shine' },
];
const lash = (s) => ({ d: `M${-5.6 * s} -1.2 L${-7.6 * s} -2.8 M${-5.2 * s} -2.6 L${-6.6 * s} -4.8`, fill: 'none', line: 1.6 });
const EYE = {
  open: (s) => ring(s),
  wide: (s) => [
    { d: ellipse(0, 0, 7, 7.2), fill: '$shine', line: 2.2 },
    { d: ellipse(0, 0.4, 3.6, 3.8), fill: '$ink' },
    { d: ellipse(-1, -0.8, 1.3, 1.3), fill: '$shine' },
    { d: s > 0 ? 'M-6 -11 Q-1 -14.5 4 -11.6' : 'M6 -11 Q1 -14.5 -4 -11.6', fill: 'none', line: 2 },
  ],
  up: (s) => [
    { d: ellipse(0, 0, 6.6, 6.8), fill: '$shine', line: 2.2 },
    { d: ellipse(1.2 * s, -1.6, 4.4, 4.6), fill: '$ink' },
    { d: ellipse(-0.2 * s, -3.4, 1.6, 1.6), fill: '$shine' },
  ],
  closed: (s) => [{ d: 'M-5.4 -0.4 Q0 4 5.4 -0.4', fill: 'none', line: 2.4 }, lash(s)],
  happy: (s) => [{ d: 'M-5.4 2 Q0 -4.6 5.4 2', fill: 'none', line: 2.4 }, lash(s)],
  smug: (s) => [
    { d: 'M-6.6 -1.2 L6.6 -1.2 Q6.6 6.8 0 6.8 Q-6.6 6.8 -6.6 -1.2 Z', fill: '$shine', line: 2.2 },
    { d: `M${2.2 * s - 3.6} -1.2 L${2.2 * s + 3.6} -1.2 Q${2.2 * s + 3.6} 4.8 ${2.2 * s} 4.8 Q${2.2 * s - 3.6} 4.8 ${2.2 * s - 3.6} -1.2 Z`, fill: '$ink' },
    { d: 'M-7.6 -1.4 L7.6 -1.4', fill: 'none', line: 3 },
    ...(s < 0 ? [{ d: 'M-6 -9.6 Q0 -13.6 6.4 -9', fill: 'none', line: 2 }] : []),
  ],
  sad: (s) => [
    ...ring(s).map((p, i) => (i === 1 ? { ...p, d: ellipse(0.6 * s, 1.8, 4.6, 4.8) } : p)),
    { d: s > 0 ? 'M-6.8 -3.6 Q-1 -8.6 5.6 -6' : 'M6.8 -3.6 Q1 -8.6 -5.6 -6', fill: 'none', line: 2.2 },
  ],
  angry: (s) => [
    ...ring(s),
    { d: s > 0 ? 'M-7.6 -9.6 L5.6 -4.6' : 'M7.6 -9.6 L-5.6 -4.6', fill: 'none', line: 2.8 },
  ],
  dizzy: (s) => (s > 0
    ? [{ d: 'M0 0 Q2.2 -1.4 1.6 1.6 Q0 3.6 -2.6 1.6 Q-4.4 -1.8 -0.8 -4.2 Q4 -5.6 5.2 -0.6 Q5.6 4.6 0.4 6', fill: 'none', line: 2 }]
    : [{ d: 'M-4.6 -4.6 L4.6 4.6 M4.6 -4.6 L-4.6 4.6', fill: 'none', line: 2.4 }]),
};
const MOUTH = {
  smile: { d: 'M-4.4 -0.8 Q0 3.4 4.4 -0.8', fill: 'none', line: 2.2 },
  small: { d: 'M-2 -0.2 Q0 1.4 2 -0.2', fill: 'none', line: 2 },
  open: { d: 'M-4.6 -1.4 Q0 7 4.6 -1.4 Z', fill: '$mouth', line: 2 },
  o: { d: ellipse(0, 0.6, 2, 2.6), fill: '$ink' },
  flat: { d: 'M-3 0.4 L3 0.4', fill: 'none', line: 2.2 },
  sad: { d: 'M-3.6 2 Q0 -1.8 3.6 2', fill: 'none', line: 2.2 },
  wavy: { d: 'M-6 0.4 Q-4.5 -1.6 -3 0.4 Q-1.5 2.4 0 0.4 Q1.5 -1.6 3 0.4 Q4.5 2.4 6 0.4', fill: 'none', line: 2 },
  cat: { d: 'M-4.4 -0.8 Q-2.2 2.6 0 -0.2 Q2.2 2.6 4.4 -0.8', fill: 'none', line: 2 },
  smug: { d: 'M-5.4 -1 Q0 4 5.4 -1.6 M4.6 -2.6 L6.2 -0.6', fill: 'none', line: 2.2 },
};

// per-view placement of facial features
const VIEW_FACE = {
  front: { eyes: [[-12.5, -78, 1], [12.5, -78, 1]], mouth: [0, -66, 1], blush: [[-19, -68.5, 1], [19, -68.5, 1]] },
  three: { eyes: [[0, -78, 1], [16, -78, 0.74]], mouth: [9.5, -66, 0.85], blush: [[-8.5, -68.5, 1], [21.4, -68.5, 0.5]] },
};

function shapes(list, x, y, sx) {
  return list.map((p) => ({
    attrs: {
      d: place(p.d, x, y, sx, 1),
      fill: p.fill,
      ...(p.line ? { stroke: '$ink', 'stroke-width': p.line, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } : {}),
    },
  }));
}
function eyesAtt(view, kind) {
  const [l, r] = VIEW_FACE[view].eyes;
  return { skin: ['eyes'], parts: [...shapes(EYE[kind](1), l[0], l[1], l[2]), ...shapes(EYE[kind](-1), r[0], r[1], r[2])] };
}
function mouthAtt(view, kind) {
  const m = VIEW_FACE[view].mouth;
  return { skin: ['face'], parts: shapes([MOUTH[kind]], m[0], m[1], m[2]) };
}
function blushAtt(view) {
  return { skin: ['face'], parts: VIEW_FACE[view].blush.map(([x, y, s]) => ({ attrs: { d: ellipse(x, y, 5 * s, 2.8), fill: '$blush', opacity: 0.85 } })) };
}

const EYE_KINDS = Object.keys(EYE);
const MOUTH_KINDS = Object.keys(MOUTH);
const arms = { L: armArt('armL'), R: armArt('armR') };
const limb = (skin, art) => ({
  skin,
  parts: [
    { attrs: { d: art.arm, fill: '$paper', ...stroke } },
    { attrs: { d: art.hand, fill: '$paper', ...stroke } },
    { attrs: { d: art.thumb, fill: '$paper', ...stroke, 'stroke-width': 2.4 } },
  ],
});
const legAtt = (s, fwd, skin) => ({
  skin,
  parts: [
    { attrs: { d: boot(s, fwd), fill: '$paper', ...stroke } },
    { attrs: { d: bootCuff(s, fwd), fill: '$paperShade' } },
    { attrs: { d: boot(s, fwd), fill: 'none', ...stroke } },
  ],
});

const attachments = {
  ribbon: {
    on: {
      skin: RIB_SKIN,
      parts: [
        { attrs: { d: ribbon.body, fill: '$coral', ...stroke, 'stroke-width': 2.8 } },
        { attrs: { d: ribbon.shade, fill: '$coralDark', opacity: 0.55 } },
        { attrs: { d: ribbon.body, fill: 'none', ...stroke, 'stroke-width': 2.8 } },
      ],
    },
  },
  clipBack: { on: { skin: ['clip'], parts: metal(clipBack) } },
  clipFront: { on: { skin: ['clip'], parts: metal(clipFront) } },
  legL: { front: legAtt(-1, false, ['thighL', 'shinL']), three: legAtt(-1, true, ['thighL', 'shinL']) },
  legR: { front: legAtt(1, false, ['thighR', 'shinR']), three: legAtt(1, true, ['thighR', 'shinR']) },
  armL: { arm: limb(['armL', 'handL'], arms.L) },
  armR: { arm: limb(['armR', 'handR'], arms.R) },
  body: {
    front: {
      skin: CARD_SKIN,
      parts: [
        { attrs: { d: cardFront, fill: '$paper', ...stroke } },
        { attrs: { d: shadeFront, fill: '$paperShade', opacity: 0.7 } },
        { attrs: { d: shineFront, fill: 'none', stroke: '$shine', 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0.8 } },
        { attrs: { d: cardFront, fill: 'none', ...stroke } },
        { attrs: { d: creaseFront, fill: 'none', stroke: '$ink', 'stroke-width': 2.2, 'stroke-linecap': 'round' } },
        { attrs: { d: creaseTicks, fill: 'none', stroke: '$ink', 'stroke-width': 1.7, 'stroke-linecap': 'round', opacity: 0.8 } },
      ],
    },
    three: {
      skin: CARD_SKIN,
      parts: [
        { attrs: { d: cardThree, fill: '$paper', ...stroke } },
        { attrs: { d: bandThree, fill: '$edge' } },
        { attrs: { d: bandLine, fill: 'none', stroke: '$ink', 'stroke-width': 1.6, opacity: 0.6 } },
        { attrs: { d: cardThree, fill: 'none', ...stroke } },
        { attrs: { d: creaseThree, fill: 'none', stroke: '$ink', 'stroke-width': 2.2, 'stroke-linecap': 'round' } },
      ],
    },
    back: {
      skin: CARD_SKIN,
      parts: [
        { attrs: { d: cardBack, fill: '$paperBack', ...stroke } },
        { attrs: { d: creaseBack, fill: 'none', stroke: '$ink', 'stroke-width': 2.2, 'stroke-linecap': 'round' } },
      ],
    },
  },
  knot: { on: { skin: ['knot'], parts: knotArt.map((d) => ({ attrs: { d, fill: '$coral', ...stroke, 'stroke-width': 2.4 } })).concat([{ attrs: { d: ellipse(31, -108.6, 3.4, 3.4), fill: '$coralDark', ...stroke, 'stroke-width': 2.4 } }]) } },
  blushF: { on: blushAtt('front') },
  blushT: { on: blushAtt('three') },
  eyesF: Object.fromEntries(EYE_KINDS.map((k) => [k, eyesAtt('front', k)])),
  eyesT: Object.fromEntries(EYE_KINDS.map((k) => [k, eyesAtt('three', k)])),
  mouthF: Object.fromEntries(MOUTH_KINDS.map((k) => [k, mouthAtt('front', k)])),
  mouthT: Object.fromEntries(MOUTH_KINDS.map((k) => [k, mouthAtt('three', k)])),
};

const slots = [
  { name: 'clipBack', bone: 'clip', attachment: 'on' },
  { name: 'ribbon', bone: 'rib1', attachment: 'on' },
  { name: 'armR', bone: 'armR', attachment: 'arm' },
  { name: 'legL', bone: 'thighL', attachment: 'front' },
  { name: 'legR', bone: 'thighR', attachment: 'front' },
  { name: 'armL', bone: 'armL', attachment: 'arm' },
  { name: 'body', bone: 'hip', attachment: 'front' },
  { name: 'knot', bone: 'knot', attachment: 'on' },
  { name: 'blushF', bone: 'face', attachment: 'on' },
  { name: 'eyesF', bone: 'eyes', attachment: 'open' },
  { name: 'mouthF', bone: 'face', attachment: 'smile' },
  { name: 'blushT', bone: 'face', attachment: 'on' },
  { name: 'eyesT', bone: 'eyes', attachment: 'open' },
  { name: 'mouthT', bone: 'face', attachment: 'smile' },
  { name: 'clipFront', bone: 'clip', attachment: 'on' },
];
const ALL = slots.map((s) => s.name);
const orderWith = (front) => [[0, [...ALL.filter((n) => !front.includes(n)), ...front]]];

/* ------------------------------------------------------------ views */
const FACE_F = ['blushF', 'eyesF', 'mouthF'];
const FACE_T = ['blushT', 'eyesT', 'mouthT'];
function view(v) {
  // hidden by attachment (discrete) rather than alpha, so view switches never ghost
  const hide = (list) => Object.fromEntries(list.map((n) => [n, { attachment: [[0, null]] }]));
  if (v === 'front') return { body: { attachment: [[0, 'front']] }, legL: { attachment: [[0, 'front']] }, legR: { attachment: [[0, 'front']] }, ...hide(FACE_T) };
  if (v === 'three') return { body: { attachment: [[0, 'three']] }, legL: { attachment: [[0, 'three']] }, legR: { attachment: [[0, 'three']] }, ...hide(FACE_F) };
  return { body: { attachment: [[0, 'back']] }, legL: { attachment: [[0, 'front']] }, legR: { attachment: [[0, 'front']] }, ...hide([...FACE_F, ...FACE_T]) };
}
// where the ribbon is tied in each view: top-right corner facing us, the
// trailing (back) corner in the three-quarter view, mirrored on the back
// (the knot's parent is the chest, whose local +y points along world +x)
const KNOT_AT = { front: [0, 0], three: [0, -54], back: [0, -59] };
// the ribbon's rest shape mirrored to trail behind (left) when the knot is at the back
const RIB_BACK = { rib1: 124, rib2: -72, rib3: -76, rib4: 44, rib5: -36 };
const ribRest = (v) => (v === 'front' ? {} : Object.fromEntries(Object.entries(RIB_BACK).map(([b, r]) => [b, { rotate: [[0, r]] }])));
const face = (eyes, mouth) => ({
  eyesF: { attachment: [[0, eyes]] }, eyesT: { attachment: [[0, eyes]] },
  mouthF: { attachment: [[0, mouth]] }, mouthT: { attachment: [[0, mouth]] },
});
function mergeSlots(...parts) {
  const out = {};
  for (const p of parts) for (const [k, v] of Object.entries(p)) out[k] = { ...(out[k] || {}), ...v };
  return out;
}
// knees: bow outward in front/back views, bend forward in the three-quarter view
const viewIk = (v) => (v === 'three' ? { legL: [[0, 1, 1]], legR: [[0, 1, 1]] } : { legL: [[0, 1, -1]], legR: [[0, 1, 1]] });
const clip = (duration, v, bonesTl, extra = {}) => ({
  duration,
  ik: viewIk(v),
  ...(extra.loop === false ? { loop: false } : {}),
  bones: { knot: { translate: [[0, ...KNOT_AT[v]]] }, ...ribRest(v), ...bonesTl },
  slots: mergeSlots(extra.face ? face(...extra.face) : {}, extra.slots || {}, view(v)),
  ...(extra.order ? { order: orderWith(extra.order) } : {}),
});
// smooth looping wave: keys at quarter periods
const osc = (dur, a, b, n = 2) => {
  const k = [];
  for (let i = 0; i <= n * 2; i++) k.push([r2((dur * i) / (n * 2)), i % 2 ? b : a, 'smooth']);
  k[k.length - 1] = [dur, a];
  return k;
};
const hold = (v) => [[0, v]];
const hold2 = (x, y) => [[0, x, y]];

/* ------------------------------------------------------------ clips */
const animations = {};

animations.idle = clip(3.2, 'front', {
  hip: { translate: [[0, 0, 0, 'smooth'], [1.6, 0, 0.9, 'smooth'], [3.2, 0, 0]] },
  chest: { rotate: osc(3.2, -0.8, 0.8, 1), scale: osc(3.2, 1, 1.014, 1).map((k) => (k[2] ? [k[0], k[1], 1, k[2]] : [k[0], k[1], 1])) },
  armL: { rotate: osc(3.2, 0, 3, 1) },
  armR: { rotate: osc(3.2, 0, -3, 1) },
});

const gait = (dur, stride, lift, lean, swing, bob) => ({
  footL: { translate: [[0, stride, 0], [dur / 2, -stride, 0, 'out'], [dur * 0.75, 0, -lift, 'in'], [dur, stride, 0]] },
  footR: { translate: [[0, -stride, 0, 'out'], [dur / 4, 0, -lift, 'in'], [dur / 2, stride, 0], [dur, -stride, 0]] },
  hip: {
    translate: [[0, 0, bob, 'smooth'], [dur / 4, 0, -bob * 0.6, 'smooth'], [dur / 2, 0, bob, 'smooth'], [dur * 0.75, 0, -bob * 0.6, 'smooth'], [dur, 0, bob]],
    rotate: hold(lean),
  },
  chest: { rotate: [[0, -1.5, 'smooth'], [dur / 4, 1.5, 'smooth'], [dur / 2, -1.5, 'smooth'], [dur * 0.75, 1.5, 'smooth'], [dur, -1.5]] },
  armL: { rotate: [[0, swing, 'smooth'], [dur / 2, -swing, 'smooth'], [dur, swing]] },
  armR: { rotate: [[0, -swing, 'smooth'], [dur / 2, swing, 'smooth'], [dur, -swing]] },
  handL: { rotate: hold(-14) },
  handR: { rotate: hold(-14) },
});
animations.walk = clip(0.6, 'three', gait(0.6, 7.5, 5, 5, 22, 1.4), { order: ['armL'] });
animations.run = clip(0.42, 'three', gait(0.42, 10.5, 8, 11, 38, 2.4), { order: ['armL'] });

animations.sit = clip(2.8, 'three', {
  hip: { translate: [[0, 0, 13, 'smooth'], [1.4, 0, 13.5, 'smooth'], [2.8, 0, 13]], rotate: hold(-14) },
  chest: { rotate: osc(2.8, 10, 11.5, 1) },
  footL: { translate: hold2(20, 0) },
  footR: { translate: hold2(15, 0) },
  armL: { rotate: hold(-22) },
  handL: { rotate: hold(-30) },
  armR: { rotate: hold(-8) },
}, { order: ['legR', 'legL', 'armL'] });

// sleeping: tipped over onto its side in the front view, legs tucked
const lie = { hip: { rotate: hold(-90), translate: hold2(-2, -16.5) }, chest: { rotate: osc(3, 1, 2.5, 1) }, footL: { translate: hold2(21, -2) }, footR: { translate: hold2(3, -22) }, armL: { rotate: hold(-60) }, handL: { rotate: hold(-30) }, armR: { rotate: hold(40) } };
animations.sleep = clip(3, 'front', lie, { face: ['closed', 'small'] });
animations.sleep_enter = clip(0.9, 'front', {
  hip: { rotate: [[0, 0, 'in'], [0.35, -8, 'out'], [0.9, -90]], translate: [[0, 0, 0, 'smooth'], [0.35, 0, 5, 'smooth'], [0.9, -2, -16.5]] },
  footL: { translate: [[0, 0, 0, 'smooth'], [0.9, 21, -2]] },
  footR: { translate: [[0, 0, 0, 'smooth'], [0.9, 3, -22]] },
  armL: { rotate: [[0, 0, 'smooth'], [0.9, -60]] },
  armR: { rotate: [[0, 0, 'smooth'], [0.9, 40]] },
}, { loop: false, slots: { eyesF: { attachment: [[0, 'happy'], [0.3, 'closed']] }, mouthF: { attachment: [[0, 'small']] } } });
animations.sleep_wake = clip(0.8, 'front', {
  hip: { rotate: [[0, -90, 'smooth'], [0.55, -6, 'out'], [0.8, 0]], translate: [[0, -2, -16.5, 'smooth'], [0.55, 0, 4, 'smooth'], [0.8, 0, 0]] },
  footL: { translate: [[0, 21, -2, 'smooth'], [0.55, 0, 0]] },
  footR: { translate: [[0, 3, -22, 'smooth'], [0.55, 0, 0]] },
  armL: { rotate: [[0, -60, 'smooth'], [0.5, 30, 'smooth'], [0.8, 0]] },
  armR: { rotate: [[0, 40, 'smooth'], [0.5, -30, 'smooth'], [0.8, 0]] },
}, { loop: false, slots: { eyesF: { attachment: [[0, 'closed'], [0.45, 'open']] }, mouthF: { attachment: [[0, 'small'], [0.45, 'o']] } } });

// carried by the top edge: dangling, arms up
animations.drag = clip(1.6, 'front', {
  hip: { rotate: osc(1.6, -5, 5, 1), translate: hold2(0, -3) },
  chest: { rotate: osc(1.6, 2, -2, 1) },
  footL: { translate: [[0, -1, 4, 'smooth'], [0.8, 1, 3, 'smooth'], [1.6, -1, 4]] },
  footR: { translate: [[0, 1, 3, 'smooth'], [0.8, -1, 4, 'smooth'], [1.6, 1, 3]] },
  armL: { rotate: osc(1.6, 78, 92, 1) },
  handL: { rotate: hold(20) },
  armR: { rotate: osc(1.6, -78, -92, 1) },
  handR: { rotate: hold(-20) },
}, { face: ['wide', 'o'] });

animations.fall = clip(0.5, 'front', {
  hip: { translate: hold2(0, -2) },
  chest: { scale: [[0, 1.03, 0.98]] },
  footL: { translate: hold2(-2, -5) },
  footR: { translate: hold2(2, -3) },
  armL: { rotate: osc(0.5, 118, 132, 1) },
  handL: { rotate: hold(16) },
  armR: { rotate: osc(0.5, -118, -132, 1) },
  handR: { rotate: hold(-16) },
}, { face: ['wide', 'o'] });

animations.jump = clip(0.4, 'three', {
  hip: { translate: [[0, 0, 0, 'out'], [0.18, 0, 6, 'in'], [0.32, 0, -5], [0.4, 0, -5]], rotate: [[0, 0, 'out'], [0.18, 12, 'in'], [0.32, -2], [0.4, -2]] },
  armL: { rotate: [[0, 0, 'out'], [0.18, 40, 'in'], [0.32, -120], [0.4, -120]] },
  armR: { rotate: [[0, 0, 'out'], [0.18, 40, 'in'], [0.32, -100], [0.4, -100]] },
}, { loop: false, face: ['happy', 'open'], order: ['armL'] });

animations.land = clip(0.36, 'front', {
  hip: { translate: [[0, 0, 7, 'out'], [0.36, 0, 0]] },
  chest: { scale: [[0, 0.94, 1.05, 'out'], [0.36, 1, 1]] },
  armL: { rotate: [[0, 50, 'out'], [0.36, 0]] },
  armR: { rotate: [[0, -50, 'out'], [0.36, 0]] },
}, { loop: false });

// privacy: it turns its back and hides its face in its hands
animations.cover_eyes = clip(1.2, 'back', {
  hip: { translate: hold2(0, 2.2) },
  chest: { rotate: [[0, -1.2], [0.1, 1.2], [0.2, -1.2], [0.3, 1.2], [0.4, -1], [1.2, -1.2]] },
  armL: { rotate: hold(-36) },
  handL: { rotate: hold(-118) },
  armR: { rotate: hold(36) },
  handR: { rotate: hold(118) },
});

animations.wave = clip(0.9, 'front', {
  chest: { rotate: osc(0.9, -2, -4, 1) },
  armR: { rotate: hold(-150) },
  handR: { rotate: osc(0.9, -40, 10, 2) },
  armL: { rotate: hold(4) },
}, { face: ['happy', 'open'], order: ['armR'] });

animations.bounce = clip(0.56, 'front', {
  hip: { translate: [[0, 0, 4, 'out'], [0.12, 0, -9, 'in'], [0.28, 0, -13, 'in'], [0.44, 0, -2, 'out'], [0.56, 0, 4]] },
  footL: { translate: [[0, 0, 0, 'out'], [0.12, 0, -2, 'in'], [0.28, 0, -10, 'in'], [0.44, 0, 0], [0.56, 0, 0]] },
  footR: { translate: [[0, 0, 0, 'out'], [0.12, 0, -2, 'in'], [0.28, 0, -10, 'in'], [0.44, 0, 0], [0.56, 0, 0]] },
  chest: { scale: [[0, 0.95, 1.04, 'out'], [0.2, 1.04, 0.98, 'smooth'], [0.44, 1, 1, 'out'], [0.56, 0.95, 1.04]] },
  armL: { rotate: [[0, 20, 'smooth'], [0.28, 110, 'smooth'], [0.56, 20]] },
  armR: { rotate: [[0, -20, 'smooth'], [0.28, -110, 'smooth'], [0.56, -20]] },
}, { face: ['happy', 'open'] });

animations.startle = clip(0.7, 'front', {
  hip: { translate: [[0, 0, 0, 'out'], [0.12, 0, -8, 'in'], [0.3, 0, 0, 'out'], [0.7, 0, 0]] },
  footL: { translate: [[0, 0, 0, 'out'], [0.12, -3, -5, 'in'], [0.3, -2, 0], [0.7, -2, 0]] },
  footR: { translate: [[0, 0, 0, 'out'], [0.12, 3, -5, 'in'], [0.3, 2, 0], [0.7, 2, 0]] },
  armL: { rotate: [[0, 0, 'out'], [0.12, 120], [0.5, 110, 'smooth'], [0.7, 40]] },
  armR: { rotate: [[0, 0, 'out'], [0.12, -120], [0.5, -110, 'smooth'], [0.7, -40]] },
}, { loop: false, face: ['wide', 'o'] });

animations.look_around = clip(3.6, 'front', {
  eyes: { translate: [[0, 0, 0, 'smooth'], [0.6, -2.4, -0.4], [1.6, -2.4, -0.4, 'smooth'], [2.2, 2.4, -0.4], [3.2, 2.4, -0.4, 'smooth'], [3.6, 0, 0]] },
  chest: { rotate: [[0, 0, 'smooth'], [0.6, -3], [1.6, -3, 'smooth'], [2.2, 3], [3.2, 3, 'smooth'], [3.6, 0]] },
});

animations.read = clip(3.2, 'three', {
  hip: { rotate: hold(3) },
  chest: { rotate: osc(3.2, 9, 10, 1) },
  eyes: { translate: [[0, -1, 1.6, 'smooth'], [1.4, 1.8, 1.6, 'step'], [1.6, -1, 2.2, 'smooth'], [3, 1.8, 2.2, 'step'], [3.2, -1, 1.6]] },
  armL: { rotate: hold(-62) },
  handL: { rotate: hold(-70) },
  armR: { rotate: hold(-35) },
  handR: { rotate: hold(-75) },
}, { order: ['armL'] });

animations.yawn_stretch = clip(2.2, 'front', {
  hip: { translate: [[0, 0, 0, 'smooth'], [0.7, 0, -3, 'smooth'], [1.6, 0, -3, 'smooth'], [2.2, 0, 0]] },
  chest: { scale: [[0, 1, 1, 'smooth'], [0.7, 1.05, 0.97, 'smooth'], [1.6, 1.05, 0.97, 'smooth'], [2.2, 1, 1]] },
  armL: { rotate: [[0, 0, 'smooth'], [0.7, 150, 'smooth'], [1.6, 158, 'smooth'], [2.2, 0]] },
  handL: { rotate: [[0, 0, 'smooth'], [0.7, -30, 'smooth'], [2.2, 0]] },
  armR: { rotate: [[0, 0, 'smooth'], [0.7, -150, 'smooth'], [1.6, -158, 'smooth'], [2.2, 0]] },
  handR: { rotate: [[0, 0, 'smooth'], [0.7, 30, 'smooth'], [2.2, 0]] },
}, { loop: false, slots: { eyesF: { attachment: [[0, 'closed']] }, mouthF: { attachment: [[0, 'small'], [0.4, 'o'], [1.7, 'smile']] } } });

animations.peek = clip(2.4, 'three', {
  hip: { rotate: osc(2.4, 18, 22, 1), translate: hold2(0, 3) },
  chest: { rotate: osc(2.4, 12, 16, 1) },
  footL: { translate: hold2(-4, 0) },
  footR: { translate: hold2(6, 0) },
  armL: { rotate: hold(-55) },
  armR: { rotate: hold(-40) },
}, { order: ['armL'] });

animations.groom = clip(1.6, 'front', {
  chest: { rotate: osc(1.6, -3, -5, 1) },
  armR: { rotate: [[0, -95, 'smooth'], [0.4, -120, 'smooth'], [0.8, -95, 'smooth'], [1.2, -120, 'smooth'], [1.6, -95]] },
  handR: { rotate: [[0, -100, 'smooth'], [0.4, -60, 'smooth'], [0.8, -100, 'smooth'], [1.2, -60, 'smooth'], [1.6, -100]] },
}, { face: ['closed', 'smile'], order: ['armR'] });

animations.pounce = clip(1.5, 'three', {
  hip: {
    translate: [[0, 0, 7, 'smooth'], [0.8, 0, 7.5, 'in'], [1.0, 6, -12, 'out'], [1.2, 9, 0, 'out'], [1.5, 0, 7]],
    rotate: [[0, 16], [0.15, 13], [0.3, 17], [0.45, 13], [0.6, 17], [0.8, 15, 'in'], [1.0, 4, 'out'], [1.2, 12], [1.5, 16]],
  },
  chest: { rotate: hold(6) },
  armL: { rotate: [[0, -40, 'smooth'], [0.8, -40, 'in'], [1.0, -120, 'out'], [1.2, -50], [1.5, -40]] },
  armR: { rotate: [[0, -30, 'smooth'], [0.8, -30, 'in'], [1.0, -110, 'out'], [1.2, -40], [1.5, -30]] },
}, { face: ['open', 'smile'], order: ['armL'] });

// climbing a tall block's side; the wall is to the pet's front (right)
animations.climb_edge = clip(0.9, 'three', {
  hip: { rotate: hold(8), translate: [[0, 0, 0, 'smooth'], [0.45, 0, -4, 'smooth'], [0.9, 0, 0]] },
  armL: { rotate: [[0, -150, 'smooth'], [0.45, -110, 'smooth'], [0.9, -150]] },
  handL: { rotate: hold(-30) },
  armR: { rotate: [[0, -110, 'smooth'], [0.45, -150, 'smooth'], [0.9, -110]] },
  handR: { rotate: hold(-30) },
  footL: { translate: [[0, 6, -10, 'smooth'], [0.45, 6, -2, 'smooth'], [0.9, 6, -10]] },
  footR: { translate: [[0, 6, -2, 'smooth'], [0.45, 6, -10, 'smooth'], [0.9, 6, -2]] },
}, { order: ['armL'] });
animations.climb_hold = clip(2, 'three', {
  hip: { rotate: hold(8) },
  armL: { rotate: osc(2, -140, -136, 1) },
  handL: { rotate: hold(-30) },
  armR: { rotate: osc(2, -128, -124, 1) },
  handR: { rotate: hold(-30) },
  footL: { translate: hold2(6, -8) },
  footR: { translate: hold2(6, -3) },
}, { order: ['armL'] });
animations.climb_crest = clip(0.6, 'three', {
  hip: { rotate: [[0, 8, 'smooth'], [0.6, 30]], translate: [[0, 0, 0, 'smooth'], [0.6, 6, -10]] },
  armL: { rotate: [[0, -140, 'smooth'], [0.6, -60]] },
  armR: { rotate: [[0, -128, 'smooth'], [0.6, -50]] },
  footL: { translate: [[0, 6, -8, 'smooth'], [0.6, 4, -2]] },
  footR: { translate: [[0, 6, -3, 'smooth'], [0.6, 8, -1]] },
}, { loop: false, order: ['armL'] });

// faces (track 0) — both view slot sets carry the same expression
const EXPR = {
  neutral: ['open', 'smile', 0.45],
  happy: ['happy', 'open', 0.7],
  sad: ['sad', 'sad', 0.2],
  angry: ['angry', 'flat', 0.5],
  surprised: ['wide', 'o', 0.3],
  sleepy: ['closed', 'small', 0.4],
  shy: ['happy', 'cat', 1],
  dizzy: ['dizzy', 'wavy', 0.35],
  smug: ['smug', 'smug', 0.5],
  thinking: ['up', 'flat', 0.3],
  content: ['closed', 'smile', 0.6],
};
for (const [name, [e, m, b]] of Object.entries(EXPR)) {
  animations[`face_${name}`] = {
    duration: 1,
    slots: { ...face(e, m), blushF: { alpha: [[0, b]] }, blushT: { alpha: [[0, b]] } },
  };
}
animations.blink = { duration: 0.13, loop: false, slots: { eyesF: { attachment: [[0, 'closed']] }, eyesT: { attachment: [[0, 'closed']] } } };
animations.react_poke = {
  duration: 0.42,
  loop: false,
  bones: { chest: { scale: [[0, 1, 1, 'out'], [0.07, 0.92, 1.07, 'in'], [0.2, 1.04, 0.97, 'smooth'], [0.42, 1, 1]] }, hip: { scale: [[0, 1, 1, 'out'], [0.07, 0.95, 1.04, 'in'], [0.42, 1, 1]] } },
};
animations.react_pet = {
  duration: 0.7,
  loop: false,
  bones: { chest: { rotate: [[0, 0, 'smooth'], [0.2, -4, 'smooth'], [0.45, 3, 'smooth'], [0.7, 0]] } },
};

/* ------------------------------------------------------------ pack */
const pack = {
  formatVersion: 2,
  id: 'bookmark',
  name: { en: 'Bookmark Sprite', 'zh-CN': '书签纸灵' },
  description: 'A bookmark come to life: a folded paper card with a paperclip and a coral ribbon.',
  canvas: { width: 240, height: 220, originX: 116, originY: 186 },
  facing: 1,
  palette,
  skeleton: { bones },
  slots,
  attachments,
  animations,
  constraints: {
    ik: [
      { name: 'legL', bones: ['thighL', 'shinL'], target: 'footL', bend: 1 },
      { name: 'legR', bones: ['thighR', 'shinR'], target: 'footR', bend: 1 },
    ],
    physics: [{ name: 'ribbon', bones: ['rib1', 'rib2', 'rib3', 'rib4', 'rib5'], gravity: 650, damping: 0.9, stiffness: 9, inertia: 1, limit: 48 }],
  },
  look: [{ bone: 'eyes', x: [-2, 2], y: [-1.4, 1.2] }],
  actions: {
    stand: { idle: 'idle', walk: { anim: 'walk', from: 4, rate: [0.75, 1.35] }, run: { anim: 'run', from: 62, rate: [0.9, 1.3] } },
    sit: { anim: 'sit' },
    sleep: { enter: 'sleep_enter', anim: 'sleep', exit: 'sleep_wake', face: 'action', look: false },
    drag: { anim: 'drag', look: false },
    fall: { anim: 'fall', look: false },
    jump: { anim: 'jump', then: 'fall' },
    land: { anim: 'land', then: 'stand' },
    cover_eyes: { anim: 'cover_eyes', face: 'action', look: false },
    wave: { anim: 'wave' },
    bounce: { anim: 'bounce' },
    startle: { anim: 'startle', then: 'stand' },
    look_around: { anim: 'look_around', look: false },
    read: { anim: 'read', look: false },
    yawn_stretch: { anim: 'yawn_stretch', then: 'stand', face: 'action', look: false },
    peek: { anim: 'peek' },
    groom: { anim: 'groom', face: 'action', look: false },
    pounce: { anim: 'pounce' },
    climb_edge: { anim: 'climb_edge', look: [0.6, -0.8] },
    climb_hold: { anim: 'climb_hold', look: [0.6, -0.8] },
    climb_crest: { anim: 'climb_crest', then: 'stand' },
  },
  expressions: Object.fromEntries(Object.keys(EXPR).map((n) => [n, ['sleepy', 'happy', 'shy', 'content', 'dizzy'].includes(n) ? { anim: `face_${n}`, eyesClosed: true } : `face_${n}`])),
  blink: 'blink',
  reactions: { poke: 'react_poke', pet: 'react_pet' },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(pack) + '\n');
console.log(`wrote ${path.relative(process.cwd(), OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(1)} KB)`);
