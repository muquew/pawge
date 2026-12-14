/**
 * Skinned vector paths: an authored SVG path (absolute M/L/C/Q/Z only, drawn in
 * character space at the setup pose) whose points follow several bones with
 * blended weights. A ribbon, tail or limb drawn this way bends as one smooth
 * shape — no segment seams — while its outline stays exactly as authored.
 *
 * Weights: either explicit per point (`weights`: [[bone, w, bone, w, ...], ...]
 * in point order) or automatic from distance to each listed bone's segment.
 */
import { matApply, matInvert } from './math.js';

const ARITY = { M: 1, L: 1, Q: 2, C: 3, Z: 0 };

export function parseSkinPath(d) {
  const tok = String(d).match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const cmds = [];
  let i = 0;
  let cmd = null;
  while (i < tok.length) {
    if (/^[A-Za-z]$/.test(tok[i])) {
      cmd = tok[i++];
      if (!(cmd in ARITY)) throw new Error(`skinned path supports absolute M/L/Q/C/Z only, got "${cmd}"`);
      if (cmd === 'Z') {
        cmds.push({ c: 'Z', p: [] });
        continue;
      }
    }
    if (cmd == null) throw new Error('skinned path must start with a command');
    const p = [];
    for (let k = 0; k < ARITY[cmd]; k++) {
      p.push([+tok[i], +tok[i + 1]]);
      i += 2;
    }
    cmds.push({ c: cmd, p });
    if (cmd === 'M') cmd = 'L';
  }
  return cmds;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/**
 * @param d path string
 * @param boneNames bones this path may follow
 * @param sk skeleton (uses setupWorld)
 * @param weights optional explicit weights
 */
export function bindSkinPath(d, boneNames, sk, weights = null) {
  const cmds = parseSkinPath(d);
  const idx = boneNames.map((n) => sk.boneIndex.get(n)).filter((i) => i != null);
  const inv = new Map(idx.map((i) => [i, matInvert(sk.setupWorld[i])]));
  const segs = idx.map((i) => {
    const m = sk.setupWorld[i];
    const len = sk.bones[i].length;
    return { i, a: [m[4], m[5]], b: matApply(m, len, 0) };
  });
  let n = 0;
  const bound = cmds.map(({ c, p }) => ({
    c,
    p: p.map(([x, y]) => {
      let infl;
      const w = weights && weights[n++];
      if (w) {
        infl = [];
        for (let k = 0; k < w.length; k += 2) {
          const bi = sk.boneIndex.get(w[k]);
          if (bi != null) infl.push([bi, w[k + 1]]);
        }
      } else {
        // two nearest bones, sharp falloff: rigid along a bone, blended at joints
        const ranked = segs
          .map((s) => ({ i: s.i, d: segDist(x, y, s.a[0], s.a[1], s.b[0], s.b[1]) }))
          .sort((u, v) => u.d - v.d)
          .slice(0, 2);
        const raw = ranked.map((r) => [r.i, 1 / Math.pow(r.d + 1.5, 4)]);
        infl = raw;
      }
      const sum = infl.reduce((s, v) => s + v[1], 0) || 1;
      return infl.map(([bi, wt]) => {
        const local = matApply(inv.get(bi) || matInvert(sk.setupWorld[bi]), x, y);
        return [bi, wt / sum, local[0], local[1]];
      });
    }),
  }));
  return bound;
}

const f = (v) => (Math.round(v * 100) / 100).toString();

export function deformSkinPath(bound, sk) {
  let s = '';
  for (const { c, p } of bound) {
    s += c;
    for (const infl of p) {
      let x = 0;
      let y = 0;
      for (const [bi, w, lx, ly] of infl) {
        const q = matApply(sk.bones[bi].world, lx, ly);
        x += q[0] * w;
        y += q[1] * w;
      }
      s += f(x) + ' ' + f(y) + ' ';
    }
  }
  return s.trim();
}
