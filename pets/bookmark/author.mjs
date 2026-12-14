/**
 * Bookmark sprite — authoring source for the v2 pet pack.
 *
 * The art and every keyframe live here as plain numbers; running this script
 * writes the pure-data pack. (Studio's timeline editor will replace this file
 * as the authoring surface.)
 *
 *   node pets/bookmark/author.mjs [out.json]
 *
 * Design: a tall bookmark card with a dog-eared corner and a swallowtail
 * bottom, short legs under each tail, a coral tassel through a punched hole
 * (physics), big solid eyes. Three drawn views: front, three-quarter (walks,
 * faces right), back (privacy: it turns away).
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

bone('root', null, 0, 0);
bone('footL', 'root', -11, 0);
bone('footR', 'root', 11, 0);
bone('hip', 'root', 0, -16, -90, 34); // lower card, pointing up
bone('chest', 'hip', 0, -50, -90, 54); // upper card
bone('face', 'chest', 0, -60, 0);
bone('eyes', 'face', 0, -60, 0);
bone('thighL', 'hip', -11, -15, 90, 7.5);
bone('shinL', 'thighL', -11, -7.5, 90, 7.5);
bone('thighR', 'hip', 11, -15, 90, 7.5);
bone('shinR', 'thighR', 11, -7.5, 90, 7.5);
bone('armL', 'chest', -26, -45, 108, 9);
bone('handL', 'armL', ...tipOf('armL'), 100, 8);
bone('armR', 'chest', 26, -45, 72, 9);
bone('handR', 'armR', ...tipOf('armR'), 80, 8);
bone('tas1', 'chest', -15, -96, -112, 9);
bone('tas2', 'tas1', ...tipOf('tas1'), -178, 13);
bone('tas3', 'tas2', ...tipOf('tas2'), 96, 16);

/* ------------------------------------------------------------ palette */
const palette = {
  paper: '#FFF8F0',
  paperBack: '#F4E6D8',
  edge: '#E6D2BE',
  flap: '#EAD7C4',
  ink: '#3A3330',
  coral: '#EA6B58',
  coralDark: '#C44B3B',
  blush: '#F59C8E',
  mouth: '#A8443A',
  shine: '#FFFFFF',
  line: '#D9C3AE',
};
const SW = 3; // outline weight (canvas units; ~1.2px at 80px tall)
const stroke = { stroke: '$ink', 'stroke-width': SW, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };

/* ------------------------------------------------------------ art */
const CARD_SKIN = ['hip', 'chest'];

// Front card: dog-ear top right, swallowtail bottom.
const cardFront = subdiv(
  'M-19 -104 L14 -104 L28 -90 L28 -34 Q28 -24 20 -21 L13 -9 Q11 -6.5 9.5 -9.5 L4 -20 Q0 -25 -4 -20 L-9.5 -9.5 Q-11 -6.5 -13 -9 L-20 -21 Q-28 -24 -28 -34 L-28 -95 Q-28 -104 -19 -104 Z',
);
const flapFront = 'M14 -104 L14.6 -91.2 Q14.8 -90 16 -90 L28 -90 Z';
// Three-quarter (facing right): narrower, the near (left) edge shows its thickness.
const cardThree = subdiv(
  'M-16 -104 L11 -104 L24 -91 L24 -34 Q24 -24 17 -21 L11 -9 Q9.2 -6.5 7.8 -9.5 L3 -20 Q-1 -25 -5 -20 L-10 -9.5 Q-11.5 -6.5 -13.5 -9 L-19.5 -21 Q-26 -24 -26 -34 L-26 -95 Q-26 -104 -17 -104 Z',
);
const bandThree = subdiv('M-26 -95 Q-26 -104 -17 -104 L-14 -104 Q-22 -103 -22 -95 L-22 -34 Q-22 -25 -16.5 -22 L-19.5 -21 Q-26 -24 -26 -34 Z');
const flapThree = 'M11 -104 L11.6 -92.2 Q11.8 -91 13 -91 L24 -91 Z';
const cardBack = mirrorX(cardFront);
const flapBack = mirrorX(flapFront);

const shineFront = subdiv('M-23.5 -40 L-23.5 -94 Q-23.5 -99.5 -18 -99.5 L-6 -99.5');
const hole = (x) => ellipse(x, -96, 3, 3);

const legs = {
  front: (s) => capsule([[s * 11, -16], [s * 11, -7.5], [s * 11, -2.6]], 6.6, 6.2),
  three: (s) => capsule([[s * 11, -16], [s * 11, -7.5], [s * 11, -2.6]], 6.6, 6.2),
};
const footFront = (s) => `M${s * 11 - 5.4} -0.2 Q${s * 11 - 5.6} -5.4 ${s * 11} -5.4 Q${s * 11 + 5.6} -5.4 ${s * 11 + 5.4} -0.2 Q${s * 11 + 5.2} 1.4 ${s * 11 + 3.4} 1.4 L${s * 11 - 3.4} 1.4 Q${s * 11 - 5.2} 1.4 ${s * 11 - 5.4} -0.2 Z`;
const footThree = (s) => `M${s * 11 - 4.2} -0.4 Q${s * 11 - 4.6} -5.4 ${s * 11 + 0.6} -5.6 Q${s * 11 + 5.4} -5.6 ${s * 11 + 7.6} -2 Q${s * 11 + 8.6} 1.4 ${s * 11 + 5.6} 1.4 L${s * 11 - 2.4} 1.4 Q${s * 11 - 4.2} 1.4 ${s * 11 - 4.2} -0.4 Z`;

const armArt = (name) => {
  const a = W.get(name);
  const h = name === 'armL' ? 'handL' : 'handR';
  const pts = [[a.x, a.y], tipOf(name), tipOf(h)];
  return { arm: capsule(pts, 5.4, 5), hand: ellipse(...tipOf(h), 4, 4) };
};

// Tassel: cord loop through the hole, a knot, then the coral tassel head with fringe.
const tas = [[-15, -96], tipOf('tas1'), tipOf('tas2')];
const t3 = W.get('tas3');
const tHead = [t3.x, t3.y];
const tTip = tipOf('tas3');
const tDir = [Math.cos(t3.rot * RAD), Math.sin(t3.rot * RAD)];
const tN = [-tDir[1], tDir[0]];
const along = (u, v) => [tHead[0] + tDir[0] * u + tN[0] * v, tHead[1] + tDir[1] * u + tN[1] * v];
const pt = (p) => `${r2(p[0])} ${r2(p[1])}`;
const tasselHead =
  `M${pt(along(1, -2.6))} Q${pt(along(3, -5.2))} ${pt(along(6.5, -5.4))} L${pt(along(15, -5))} Q${pt(along(17.5, 0))} ${pt(along(15, 5))} L${pt(along(6.5, 5.4))} Q${pt(along(3, 5.2))} ${pt(along(1, 2.6))} Z`;
const fringe = [-2.4, 0, 2.4].map((v) => `M${pt(along(7.5, v))} L${pt(along(14.2, v * 1.05))}`).join(' ');
const knot = ellipse(...along(0.6, 0), 3.4, 3.4);
const cord = capsule(tas.concat([along(0, 0)]), 2.8, 2.8, 2);

/* faces: shapes centred on (0,0), placed per view ------------------- */
const EYE = {
  open: (s) => [
    { d: ellipse(0, 0, 4.7, 6), fill: '$ink' },
    { d: ellipse(-1.4 * s, -2.3, 1.8, 1.8), fill: '$shine' },
    { d: ellipse(1.7 * s, 2.2, 0.85, 0.85), fill: '$shine' },
  ],
  wide: (s) => [
    { d: ellipse(0, -0.3, 4.9, 6.2), fill: '$ink' },
    { d: ellipse(-1.4 * s, -2.6, 1.9, 1.9), fill: '$shine' },
    { d: ellipse(1.7 * s, 2.2, 0.9, 0.9), fill: '$shine' },
  ],
  up: (s) => [
    { d: ellipse(0, 0, 4.3, 5.5), fill: '$ink' },
    { d: ellipse(-0.6 * s, -3.1, 1.7, 1.7), fill: '$shine' },
  ],
  closed: () => [{ d: 'M-4.5 -0.6 Q0 3.6 4.5 -0.6', fill: 'none', line: 2.4 }],
  happy: () => [{ d: 'M-4.5 1.8 Q0 -3.8 4.5 1.8', fill: 'none', line: 2.4 }],
  smug: (s) => [
    { d: 'M-4.3 -0.4 Q-4.3 5.5 0 5.5 Q4.3 5.5 4.3 -0.4 Z', fill: '$ink' },
    { d: 'M-5 -0.6 L5 -0.6', fill: 'none', line: 2.2 },
    { d: ellipse(-1.2 * s, 1.6, 1.1, 1.1), fill: '$shine' },
  ],
  sad: (s) => [
    ...EYE.open(s),
    { d: s > 0 ? 'M-4.6 -8.4 L3.6 -11' : 'M4.6 -8.4 L-3.6 -11', fill: 'none', line: 2.2 },
  ],
  angry: (s) => [
    { d: 'M-4.3 -1.6 L4.3 -1.6 Q4.3 5.5 0 5.5 Q-4.3 5.5 -4.3 -1.6 Z', fill: '$ink' },
    { d: ellipse(-1.2 * s, 0.8, 1.2, 1.2), fill: '$shine' },
    { d: s > 0 ? 'M-4.8 -6 L4 -3.2' : 'M4.8 -6 L-4 -3.2', fill: 'none', line: 2.4 },
  ],
  dizzy: () => [{ d: 'M0 0 Q2 -1.4 1.4 1.4 Q0 3.2 -2.2 1.4 Q-3.8 -1.6 -0.8 -3.6 Q3.4 -5 4.4 -0.6', fill: 'none', line: 2 }],
};
const MOUTH = {
  smile: { d: 'M-3.2 -0.8 Q0 2.4 3.2 -0.8', fill: 'none', line: 2.1 },
  small: { d: 'M-1.7 -0.2 Q0 1.2 1.7 -0.2', fill: 'none', line: 2 },
  open: { d: 'M-3.7 -1.2 Q0 6 3.7 -1.2 Z', fill: '$mouth', line: 1.8 },
  o: { d: ellipse(0, 0.6, 2.2, 2.8), fill: '$mouth', line: 1.8 },
  flat: { d: 'M-2.6 0.4 L2.6 0.4', fill: 'none', line: 2.1 },
  sad: { d: 'M-3 1.6 Q0 -1.6 3 1.6', fill: 'none', line: 2.1 },
  wavy: { d: 'M-4 0.4 Q-2 -1.6 0 0.4 Q2 2.4 4 0.4', fill: 'none', line: 2 },
  cat: { d: 'M-4 -0.8 Q-2 2.4 0 -0.2 Q2 2.4 4 -0.8', fill: 'none', line: 2 },
  smug: { d: 'M-3.2 1 Q0.6 2.2 3.6 -1.6', fill: 'none', line: 2.1 },
};

// per-view placement of facial features
const VIEW_FACE = {
  front: { eyes: [[-10, -60, 1], [10, -60, 1]], mouth: [0, -51, 1], blush: [[-16.5, -52.5, 1], [16.5, -52.5, 1]] },
  three: { eyes: [[2, -60, 1], [16.5, -60, 0.8]], mouth: [10, -51, 0.85], blush: [[-6, -52.5, 1], [21.5, -52.5, 0.55]] },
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
  return { skin: ['face'], parts: VIEW_FACE[view].blush.map(([x, y, s]) => ({ attrs: { d: ellipse(x, y, 4.3 * s, 2.4), fill: '$blush' } })) };
}

const EYE_KINDS = Object.keys(EYE);
const MOUTH_KINDS = Object.keys(MOUTH);
const arms = { L: armArt('armL'), R: armArt('armR') };

const attachments = {
  legL: {
    front: { skin: ['thighL', 'shinL'], parts: [{ attrs: { d: legs.front(-1), fill: '$paper', ...stroke } }, { attrs: { d: footFront(-1), fill: '$paper', ...stroke } }] },
    three: { skin: ['thighL', 'shinL'], parts: [{ attrs: { d: legs.three(-1), fill: '$paper', ...stroke } }, { attrs: { d: footThree(-1), fill: '$paper', ...stroke } }] },
  },
  legR: {
    front: { skin: ['thighR', 'shinR'], parts: [{ attrs: { d: legs.front(1), fill: '$paper', ...stroke } }, { attrs: { d: footFront(1), fill: '$paper', ...stroke } }] },
    three: { skin: ['thighR', 'shinR'], parts: [{ attrs: { d: legs.three(1), fill: '$paper', ...stroke } }, { attrs: { d: footThree(1), fill: '$paper', ...stroke } }] },
  },
  armL: { arm: { skin: ['armL', 'handL'], parts: [{ attrs: { d: arms.L.arm, fill: '$paper', ...stroke } }, { attrs: { d: arms.L.hand, fill: '$paper', ...stroke } }] } },
  armR: { arm: { skin: ['armR', 'handR'], parts: [{ attrs: { d: arms.R.arm, fill: '$paper', ...stroke } }, { attrs: { d: arms.R.hand, fill: '$paper', ...stroke } }] } },
  body: {
    front: {
      skin: CARD_SKIN,
      parts: [
        { attrs: { d: cardFront, fill: '$paper', ...stroke } },
        { attrs: { d: shineFront, fill: 'none', stroke: '$shine', 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0.85 } },
        { attrs: { d: flapFront, fill: '$flap', ...stroke, 'stroke-width': 2.2 } },
        { attrs: { d: hole(-15), fill: '$edge', stroke: '$ink', 'stroke-width': 2 } },
      ],
    },
    three: {
      skin: CARD_SKIN,
      parts: [
        { attrs: { d: cardThree, fill: '$paper', ...stroke } },
        { attrs: { d: bandThree, fill: '$edge' } },
        { attrs: { d: subdiv('M-22 -95 L-22 -34 Q-22 -25 -16.5 -22'), fill: 'none', stroke: '$ink', 'stroke-width': 1.6, opacity: 0.55 } },
        { attrs: { d: cardThree, fill: 'none', ...stroke } },
        { attrs: { d: flapThree, fill: '$flap', ...stroke, 'stroke-width': 2.2 } },
        { attrs: { d: hole(-10), fill: '$edge', stroke: '$ink', 'stroke-width': 2 } },
      ],
    },
    back: {
      skin: CARD_SKIN,
      parts: [
        { attrs: { d: cardBack, fill: '$paperBack', ...stroke } },
        { attrs: { d: subdiv('M-15 -80 L15 -80 M-15 -73 L15 -73 M-15 -66 L8 -66'), fill: 'none', stroke: '$line', 'stroke-width': 2.4, 'stroke-linecap': 'round' } },
        { attrs: { d: flapBack, fill: '$paper', ...stroke, 'stroke-width': 2.2 } },
        { attrs: { d: hole(-15), fill: '$edge', stroke: '$ink', 'stroke-width': 2 } },
      ],
    },
  },
  blushF: { on: blushAtt('front') },
  blushT: { on: blushAtt('three') },
  eyesF: Object.fromEntries(EYE_KINDS.map((k) => [k, eyesAtt('front', k)])),
  eyesT: Object.fromEntries(EYE_KINDS.map((k) => [k, eyesAtt('three', k)])),
  mouthF: Object.fromEntries(MOUTH_KINDS.map((k) => [k, mouthAtt('front', k)])),
  mouthT: Object.fromEntries(MOUTH_KINDS.map((k) => [k, mouthAtt('three', k)])),
  tassel: {
    on: {
      skin: ['tas1', 'tas2', 'tas3'],
      parts: [
        { attrs: { d: cord, fill: '$coralDark', stroke: '$ink', 'stroke-width': 1.6, 'stroke-linejoin': 'round' } },
        { attrs: { d: tasselHead, fill: '$coral', ...stroke, 'stroke-width': 2.4 } },
        { attrs: { d: fringe, fill: 'none', stroke: '$coralDark', 'stroke-width': 1.4, 'stroke-linecap': 'round' } },
        { attrs: { d: knot, fill: '$coralDark', stroke: '$ink', 'stroke-width': 2 } },
      ],
    },
  },
};

const slots = [
  { name: 'armR', bone: 'armR', attachment: 'arm' },
  { name: 'legL', bone: 'thighL', attachment: 'front' },
  { name: 'legR', bone: 'thighR', attachment: 'front' },
  { name: 'armL', bone: 'armL', attachment: 'arm' },
  { name: 'body', bone: 'hip', attachment: 'front' },
  { name: 'blushF', bone: 'face', attachment: 'on' },
  { name: 'eyesF', bone: 'eyes', attachment: 'open' },
  { name: 'mouthF', bone: 'face', attachment: 'smile' },
  { name: 'blushT', bone: 'face', attachment: 'on' },
  { name: 'eyesT', bone: 'eyes', attachment: 'open' },
  { name: 'mouthT', bone: 'face', attachment: 'smile' },
  { name: 'tassel', bone: 'tas1', attachment: 'on' },
];
const ALL = slots.map((s) => s.name);
const orderWith = (front) => [[0, [...ALL.filter((n) => !front.includes(n) && n !== 'tassel'), 'tassel', ...front]]];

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
  bones: bonesTl,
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
const lie = { hip: { rotate: hold(-90), translate: hold2(-2, -13.5) }, chest: { rotate: osc(3, 1, 2.5, 1) }, footL: { translate: hold2(21, -2) }, footR: { translate: hold2(3, -22) }, armL: { rotate: hold(-60) }, handL: { rotate: hold(-30) }, armR: { rotate: hold(40) } };
animations.sleep = clip(3, 'front', lie, { face: ['closed', 'small'] });
animations.sleep_enter = clip(0.9, 'front', {
  hip: { rotate: [[0, 0, 'in'], [0.35, -8, 'out'], [0.9, -90]], translate: [[0, 0, 0, 'smooth'], [0.35, 0, 5, 'smooth'], [0.9, -2, -13.5]] },
  footL: { translate: [[0, 0, 0, 'smooth'], [0.9, 21, -2]] },
  footR: { translate: [[0, 0, 0, 'smooth'], [0.9, 3, -22]] },
  armL: { rotate: [[0, 0, 'smooth'], [0.9, -60]] },
  armR: { rotate: [[0, 0, 'smooth'], [0.9, 40]] },
}, { loop: false, slots: { eyesF: { attachment: [[0, 'happy'], [0.3, 'closed']] }, mouthF: { attachment: [[0, 'small']] } } });
animations.sleep_wake = clip(0.8, 'front', {
  hip: { rotate: [[0, -90, 'smooth'], [0.55, -6, 'out'], [0.8, 0]], translate: [[0, -2, -13.5, 'smooth'], [0.55, 0, 4, 'smooth'], [0.8, 0, 0]] },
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
  description: 'A bookmark come to life: dog-eared card, swallowtail feet, a coral tassel through its punched hole.',
  canvas: { width: 220, height: 200, originX: 110, originY: 172 },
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
    physics: [{ name: 'tassel', bones: ['tas1', 'tas2', 'tas3'], gravity: 500, damping: 0.9, stiffness: 16, inertia: 1, limit: 50 }],
  },
  look: [{ bone: 'eyes', x: [-2.2, 2.2], y: [-1.6, 1.4] }],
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
