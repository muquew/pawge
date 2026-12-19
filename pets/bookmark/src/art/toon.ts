/**
 * 书签精灵 · 3D 平面化方案：程序生成的 .glb，外形逐件取自设定（design.ts）——
 * 带燕尾缺口的纸签厚片（折痕、纸厚阴影、书角、朱红小印贴在正面）、前后两片的黄铜回形针、丝带结、
 * 自结处垂下的朱红丝带（五节骨骼的 Verlet 物理链）、一笔墨线的四肢与纸色小手、墨色小鞋、豆豆眼与嘴型贴片。
 * Toon 着色 + 倒置外壳描边呈现 2D 观感，转身、翻面是真 3D。角色本色按色板令牌取色（pawgeToken），
 * 眼珠、回形针、腮红、口腔是固定色。片段与 extras.pawge 结构与另两套方案一致。
 */
import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { parsePath } from '@pawge/kit-render-2d';
import { GlbWriter } from '@pawge/kit-render-3d';
import { BOOKMARK_DESIGN, type DesignPart } from './design.js';

type V2 = readonly [number, number];
type V3 = readonly [number, number, number];

const D = BOOKMARK_DESIGN;
const A = D.anchors;
/** 角色空间（脚底原点、y 向下、站立高 72）→ 模型空间（y 向上、站立高 1） */
const U = 1 / 72;
const to3 = (x: number, y: number): V2 => [x * U, -y * U];

const HALF_D = 0.012;
const HIP_Y = -A.legL[1] * U;
const FOLD_Y = -A.foldY * U;
const PAPER_BOTTOM = -A.paperBottomY * U;

/** 关节（skin.joints 的顺序）与全局静止位置 */
const JOINTS = ['hips', 'chest', 'head', 'armR', 'armL', 'legL', 'legR', 'rib0', 'rib1', 'rib2', 'rib3', 'rib4', 'root'] as const;
type Joint = (typeof JOINTS)[number];
const J = Object.fromEntries(JOINTS.map((j, i) => [j, i])) as Record<Joint, number>;

const PARENT: Readonly<Record<Exclude<Joint, 'root'>, Joint | null>> = {
  hips: 'root',
  chest: 'hips',
  head: 'chest',
  armR: 'chest',
  armL: 'chest',
  legL: 'root',
  legR: 'root',
  rib0: 'head',
  rib1: 'rib0',
  rib2: 'rib1',
  rib3: 'rib2',
  rib4: 'rib3',
};

/** 丝带静止形状（相对丝带结） */
const RIBBON_REST: ReadonlyArray<V2> = A.ribbon.rest.map(([dx, dy]) => to3(A.ribbon.anchor[0] + dx, A.ribbon.anchor[1] + dy));

const GLOBAL: Readonly<Record<Joint, V3>> = {
  root: [0, 0, 0],
  hips: [0, HIP_Y, 0],
  chest: [0, PAPER_BOTTOM + 0.03, 0],
  head: [0, FOLD_Y, 0],
  armR: [to3(...A.armR)[0], to3(...A.armR)[1], 0],
  armL: [to3(...A.armL)[0], to3(...A.armL)[1], 0],
  legL: [to3(...A.legL)[0], HIP_Y, 0],
  legR: [to3(...A.legR)[0], HIP_Y, 0],
  rib0: [...(RIBBON_REST[0] ?? [0, 0]), -HALF_D - 0.004],
  rib1: [...(RIBBON_REST[1] ?? [0, 0]), -HALF_D - 0.004],
  rib2: [...(RIBBON_REST[2] ?? [0, 0]), -HALF_D - 0.004],
  rib3: [...(RIBBON_REST[3] ?? [0, 0]), -HALF_D - 0.004],
  rib4: [...(RIBBON_REST[4] ?? [0, 0]), -HALF_D - 0.004],
};

/** 姿态 → [动画, 是否循环]；未列出的姿态用 idle（私有姿态在补齐前沿 fallback 回退，不生成片段） */
const POSE_ANIMATION: Readonly<Record<string, readonly [string, boolean]>> = {
  idle: ['idle', true],
  walk: ['walk', true],
  run: ['run', true],
  climb: ['walk', true],
  jump: ['jump', false],
  fall: ['fall', true],
  land: ['land', false],
  hang: ['fall', true],
  sit: ['sit', true],
  lie: ['sleep', true],
  sleep: ['sleep', true],
  dragged: ['fall', true],
  thrown: ['spin', true],
  dizzy: ['dizzy', true],
  peek: ['lean', true],
  coverEyes: ['shy', true],
  turnAway: ['turn', true],
  interrupted: ['land', false],
  wave: ['wave', true],
  cheer: ['cheer', true],
  stretch: ['stretch', true],
  look: ['lean', true],
  read: ['sit', true],
  shrug: ['shrug', true],
  windup: ['windup', true],
  stomp: ['stomp', true],
  press: ['bow', true],
  push: ['bow', true],
  pull: ['windup', true],
  grab: ['bow', true],
  carry: ['carry', true],
  toss: ['stretch', true],
  catch: ['stretch', true],
  kick: ['stomp', true],
};

const DURATION: Readonly<Record<string, number>> = {
  idle: 2.4,
  walk: 0.8,
  run: 0.5,
  jump: 0.4,
  fall: 0.4,
  land: 0.35,
  sit: 3,
  sleep: 3.6,
  spin: 0.5,
  dizzy: 0.9,
  lean: 2.2,
  shy: 2,
  turn: 2,
  wave: 0.6,
  cheer: 0.45,
  stretch: 1.2,
  shrug: 1,
  windup: 0.6,
  stomp: 0.6,
  bow: 0.8,
  carry: 0.8,
};

const GAIT: ReadonlySet<string> = new Set(['walk', 'run', 'climb']);

const POSE_MARKERS: Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>> = {
  walk: [['footDown', 0], ['footDown', 0.5]],
  run: [['footDown', 0], ['footDown', 0.5]],
  climb: [['footDown', 0.5]],
  land: [['landImpact', 0]],
  stomp: [['footDown', 0.5]],
  kick: [['footDown', 0.5]],
  press: [['handHit', 0.3]],
  push: [['handHit', 0.3]],
  grab: [['grabClose', 0.3]],
  pull: [['grabClose', 0.3]],
  catch: [['grabClose', 0.5]],
  carry: [['grabClose', 0.2]],
  toss: [['release', 0.5]],
};

function quatAxis(axis: V3, a: number): [number, number, number, number] {
  const s = Math.sin(a / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)];
}
const qz = (a: number): [number, number, number, number] => quatAxis([0, 0, 1], a);
const qy = (a: number): [number, number, number, number] => quatAxis([0, 1, 0], a);
const qx = (a: number): [number, number, number, number] => quatAxis([1, 0, 0], a);

type Skin = (x: number, y: number) => readonly [number, number, number];

/** 路径 → 折线（每个子路径一条，曲线按 10 段采样）；坐标已换到模型空间 */
function flatten(d: string, steps = 10): V2[][] {
  const out: V2[][] = [];
  let cur: V2[] = [];
  let px = 0;
  let py = 0;
  for (const c of parsePath(d)) {
    const p = c.pts;
    if (c.op === 'M') {
      if (cur.length > 1) out.push(cur);
      px = p[0] ?? 0;
      py = p[1] ?? 0;
      cur = [to3(px, py)];
    } else if (c.op === 'L') {
      px = p[0] ?? 0;
      py = p[1] ?? 0;
      cur.push(to3(px, py));
    } else if (c.op === 'Q' || c.op === 'C') {
      const pts = [px, py, ...p];
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const [x, y] = c.op === 'Q' ? quad(pts, t) : cubic(pts, t);
        cur.push(to3(x, y));
      }
      px = p[p.length - 2] ?? 0;
      py = p[p.length - 1] ?? 0;
    }
  }
  if (cur.length > 1) out.push(cur);
  return out.map(dedupe);
}

function quad(p: readonly number[], t: number): V2 {
  const u = 1 - t;
  const g = (i: number): number => p[i] ?? 0;
  return [u * u * g(0) + 2 * u * t * g(2) + t * t * g(4), u * u * g(1) + 2 * u * t * g(3) + t * t * g(5)];
}
function cubic(p: readonly number[], t: number): V2 {
  const u = 1 - t;
  const g = (i: number): number => p[i] ?? 0;
  return [u * u * u * g(0) + 3 * u * u * t * g(2) + 3 * u * t * t * g(4) + t * t * t * g(6), u * u * u * g(1) + 3 * u * u * t * g(3) + 3 * u * t * t * g(5) + t * t * t * g(7)];
}
function dedupe(pts: V2[]): V2[] {
  const out: V2[] = [];
  for (const q of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-5) out.push(q);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (first && last && out.length > 2 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-5) out.pop();
  return out;
}

/** 把长直边细分，蒙皮弯折时轮廓仍然平滑 */
function subdivide(pts: ReadonlyArray<V2>, max: number): V2[] {
  const out: V2[] = [];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] ?? p;
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / max));
    for (let k = 0; k < n; k++) out.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
  });
  return out;
}

/** 折线描成等宽多边形（两侧偏移，端点不加帽） */
function strokeOutline(line: ReadonlyArray<V2>, halfWidth: number): V2[] {
  const left: V2[] = [];
  const right: V2[] = [];
  const n = line.length;
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)] ?? p;
    const b = line[Math.min(n - 1, i + 1)] ?? p;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    left.push([p[0] - (dy / len) * halfWidth, p[1] + (dx / len) * halfWidth]);
    right.push([p[0] + (dy / len) * halfWidth, p[1] - (dx / len) * halfWidth]);
  });
  return [...left, ...right.reverse()];
}

function area(pts: ReadonlyArray<V2>): number {
  let s = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] ?? p;
    s += p[0] * q[1] - q[0] * p[1];
  });
  return s / 2;
}

/** 简单多边形的耳切三角化（输入任意绕向，输出三角形逆时针） */
function triangulate(input: ReadonlyArray<V2>): number[] {
  const ccw = area(input) > 0;
  const idx = input.map((_p, i) => (ccw ? i : input.length - 1 - i));
  const P = (i: number): V2 => input[i] ?? [0, 0];
  const out: number[] = [];
  const cross = (a: V2, b: V2, c: V2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p: V2, a: V2, b: V2, c: V2): boolean => cross(a, b, p) > 1e-12 && cross(b, c, p) > 1e-12 && cross(c, a, p) > 1e-12;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length] ?? 0;
      const ib = idx[i] ?? 0;
      const ic = idx[(i + 1) % idx.length] ?? 0;
      const a = P(ia);
      const b = P(ib);
      const c = P(ic);
      if (cross(a, b, c) <= 1e-12) continue;
      if (idx.some((j) => j !== ia && j !== ib && j !== ic && inside(P(j), a, b, c))) continue;
      out.push(ia, ib, ic);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    // 退化（共线）时去掉一个顶点继续
    if (!cut) idx.splice(0, 1);
  }
  if (idx.length === 3) out.push(idx[0] ?? 0, idx[1] ?? 0, idx[2] ?? 0);
  return out;
}

/**
 * 简单多边形的水平梯形分解：所有顶点的 y 与额外切线把平面分成带，每条带里成对取交点得到梯形
 *（退化成三角形时去掉重复点）。输出逆时针（模型空间 y 向上）。
 */
/** 把所有顶点高度与切线高度都插进每条边，之后每条水平带的边界都落在轮廓顶点上 */
function refine(poly: ReadonlyArray<V2>, cuts: readonly number[]): V2[] {
  const levels = [...new Set([...poly.map((p) => p[1]), ...cuts])];
  const out: V2[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length] ?? p;
    out.push(p);
    const lo = Math.min(p[1], q[1]);
    const hi = Math.max(p[1], q[1]);
    const mid = levels.filter((y) => y > lo + 1e-7 && y < hi - 1e-7).sort((a, b) => (q[1] > p[1] ? a - b : b - a));
    for (const y of mid) out.push([p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]), y]);
  });
  return out;
}

function bands(poly: ReadonlyArray<V2>, cuts: readonly number[]): V2[][] {
  const lo = Math.min(...poly.map((p) => p[1]));
  const hi = Math.max(...poly.map((p) => p[1]));
  const ys = [...new Set([...poly.map((p) => p[1]), ...cuts.filter((y) => y > lo && y < hi)].map((y) => Math.round(y * 1e7) / 1e7))].sort((a, b) => a - b);
  const out: V2[][] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const ya = ys[i] ?? 0;
    const yb = ys[i + 1] ?? 0;
    if (yb - ya < 1e-7) continue;
    const ym = (ya + yb) / 2;
    const xs: Array<{ m: number; a: number; b: number }> = [];
    poly.forEach((p, k) => {
      const q = poly[(k + 1) % poly.length] ?? p;
      if ((p[1] < ym) === (q[1] < ym)) return;
      const at = (y: number): number => p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]);
      xs.push({ m: at(ym), a: at(ya), b: at(yb) });
    });
    xs.sort((u, v) => u.m - v.m);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const l = xs[k];
      const r = xs[k + 1];
      if (!l || !r) continue;
      const quad: V2[] = [[l.a, ya], [r.a, ya], [r.b, yb], [l.b, yb]];
      out.push(quad.filter((v, j) => j === 0 || Math.hypot(v[0] - (quad[j - 1]?.[0] ?? 0), v[1] - (quad[j - 1]?.[1] ?? 0)) > 1e-9));
    }
  }
  return out.filter((q) => q.length >= 3);
}

/** 网格构建：顶点带关节与权重 */
class MeshBuilder {
  readonly pos: number[] = [];
  readonly joints: number[] = [];
  readonly weights: number[] = [];
  readonly idx: number[] = [];

  vertex(p: V3, s: readonly [number, number, number]): number {
    this.pos.push(p[0], p[1], p[2]);
    this.joints.push(s[0], s[1], 0, 0);
    this.weights.push(s[2], 1 - s[2], 0, 0);
    return this.pos.length / 3 - 1;
  }

  /**
   * 多边形挤出成厚片（正面朝 +Z）。cuts 给出时，正反面按水平带切成梯形：蒙皮权重只随 y 变，
   * 每条带内顶点逐个蒙皮，弯折处的面与贴花同步弯，贴花不会沉进纸里。
   */
  slab(shape: ReadonlyArray<V2>, z0: number, z1: number, skin: Skin, cuts?: readonly number[]): void {
    // 切线与对边的交点也补进轮廓：侧面与正反面共用同一组边点，平滑法线（描边外壳）不会在新点处收窄
    const outline = cuts ? refine(shape, cuts) : shape;
    if (cuts) {
      const shared = new Map<string, [number, number]>();
      const at = ([x, y]: V2): [number, number] => {
        const k = `${String(Math.round(x * 1e6))},${String(Math.round(y * 1e6))}`;
        let v = shared.get(k);
        if (!v) {
          v = [this.vertex([x, y, z1], skin(x, y)), this.vertex([x, y, z0], skin(x, y))];
          shared.set(k, v);
        }
        return v;
      };
      for (const quad of bands(outline, [])) {
        const ids = quad.map(at);
        for (let k = 1; k + 1 < ids.length; k++) {
          const a = ids[0] ?? [0, 0];
          const b = ids[k] ?? [0, 0];
          const c = ids[k + 1] ?? [0, 0];
          this.idx.push(a[0], b[0], c[0], a[1], c[1], b[1]);
        }
      }
    } else {
      const tris = triangulate(outline);
      const front = outline.map(([x, y]) => this.vertex([x, y, z1], skin(x, y)));
      const back = outline.map(([x, y]) => this.vertex([x, y, z0], skin(x, y)));
      for (let i = 0; i < tris.length; i += 3) {
        const a = tris[i] ?? 0;
        const b = tris[i + 1] ?? 0;
        const c = tris[i + 2] ?? 0;
        this.idx.push(front[a] ?? 0, front[b] ?? 0, front[c] ?? 0, back[a] ?? 0, back[c] ?? 0, back[b] ?? 0);
      }
    }
    // 侧面用独立顶点：法线不与正反面平均，Toon 色阶在正面保持平整
    const ccw = area(outline) > 0;
    outline.forEach((p0, i) => {
      const p1 = outline[(i + 1) % outline.length] ?? p0;
      const [q0, q1] = ccw ? [p0, p1] : [p1, p0];
      const a = this.vertex([q0[0], q0[1], z1], skin(q0[0], q0[1]));
      const b = this.vertex([q1[0], q1[1], z1], skin(q1[0], q1[1]));
      const c = this.vertex([q0[0], q0[1], z0], skin(q0[0], q0[1]));
      const d = this.vertex([q1[0], q1[1], z0], skin(q1[0], q1[1]));
      this.idx.push(a, c, b, b, c, d);
    });
  }

  /** 只有正面的平片（贴花：不产生描边） */
  plate(outline: ReadonlyArray<V2>, z: number, skin: Skin): void {
    const tris = triangulate(outline);
    const ids = outline.map(([x, y]) => this.vertex([x, y, z], skin(x, y)));
    for (const t of tris) this.idx.push(ids[t] ?? 0);
  }

  /** 折线描成等宽条带（贴花） */
  strip(line: ReadonlyArray<V2>, halfWidth: number, z: number, skin: Skin): void {
    const n = line.length;
    const left: number[] = [];
    const right: number[] = [];
    line.forEach((p, i) => {
      const a = line[Math.max(0, i - 1)] ?? p;
      const b = line[Math.min(n - 1, i + 1)] ?? p;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * halfWidth;
      const ny = (dx / len) * halfWidth;
      left.push(this.vertex([p[0] + nx, p[1] + ny, z], skin(p[0], p[1])));
      right.push(this.vertex([p[0] - nx, p[1] - ny, z], skin(p[0], p[1])));
    });
    for (let i = 0; i + 1 < n; i++) {
      const l0 = left[i] ?? 0;
      const l1 = left[i + 1] ?? 0;
      const r0 = right[i] ?? 0;
      const r1 = right[i + 1] ?? 0;
      // 左侧点 = 前进方向左转 90°，(l0, r0, l1) 与 (l1, r0, r1) 在 y 向上的模型空间里恒为逆时针、朝 +Z。
      // 只放一种绕向：双向绕会让顶点法线互相抵消成零，受光材质（墨线）着色会坏
      this.idx.push(l0, r0, l1, l1, r0, r1);
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, z: number, skin: Skin, sides = 20): void {
    this.plate(
      Array.from({ length: sides }, (_, i): V2 => [cx + Math.cos((i / sides) * Math.PI * 2) * rx, cy + Math.sin((i / sides) * Math.PI * 2) * ry]),
      z,
      skin,
    );
  }
}

const fixed = (j: Joint): Skin => () => [J[j], J[j], 1];

/** 纸签：髋 → 躯干 → 头，在折痕处窄带过渡 */
const paperSkin: Skin = (_x, y) => {
  if (y < HIP_Y + 0.01) return [J.hips, J.chest, 1];
  if (y < HIP_Y + 0.04) return [J.hips, J.chest, 1 - (y - HIP_Y - 0.01) / 0.03];
  if (y < FOLD_Y - 0.012) return [J.chest, J.head, 1];
  if (y < FOLD_Y + 0.012) return [J.chest, J.head, 1 - (y - FOLD_Y + 0.012) / 0.024];
  return [J.head, J.chest, 1];
};

/** 丝带：按到各关节的距离在相邻两节之间插值 */
const ribbonSkin: Skin = (x, y) => {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < RIBBON_REST.length - 1; i++) {
    const a = RIBBON_REST[i] ?? [0, 0];
    const b = RIBBON_REST[i + 1] ?? [0, 0];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)));
    const d = Math.hypot(x - (a[0] + (b[0] - a[0]) * t), y - (a[1] + (b[1] - a[1]) * t));
    if (d < bestD) {
      bestD = d;
      best = i + t;
    }
  }
  const i = Math.min(RIBBON_REST.length - 2, Math.floor(best));
  const t = best - i;
  return [J[`rib${String(i)}` as Joint], J[`rib${String(i + 1)}` as Joint], 1 - t];
};

/** 设定颜色 → 材质下标 */
const MAT = { paper: 0, shade: 1, ink: 2, ribbon: 3, fold: 4, white: 5, iris: 6, metal: 7, blush: 8, mouth: 9, tongue: 10, highlight: 11, clipInk: 12, clipShine: 13 } as const;

function hex(c: string, alpha = 1): [number, number, number, number] {
  return [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255, alpha];
}

/** 纸面上的一个贴花图元：闭合填充 → 平片；描线 → 条带 */
function decal(m: MeshBuilder, p: DesignPart, z: number, skin: Skin, asStroke: boolean): void {
  for (const line of flatten(p.d)) {
    if (asStroke) m.strip(line, ((p.lineWidth ?? 1) * U) / 2, z, skin);
    else if (line.length >= 3) m.plate(line, z, skin);
  }
}

export function buildBookmarkGlb(character: CharacterSpec): Uint8Array {
  const w = new GlbWriter();
  const zf = HALF_D;

  // —— 纸签厚片（base）——
  const role = (r: NonNullable<DesignPart['role']>): DesignPart[] => D.body.filter((p) => p.role === r);
  const bodyFill = role('fill')[0];
  if (!bodyFill) throw new Error('design.body');
  const paper = new MeshBuilder();
  const outline = flatten(bodyFill.d)[0] ?? [];
  const blend = (y0: number, y1: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => y0 + ((y1 - y0) * i) / n);
  paper.slab(subdivide(outline, 0.04), -HALF_D, HALF_D, paperSkin, [...blend(HIP_Y + 0.01, HIP_Y + 0.04, 4), ...blend(FOLD_Y - 0.012, FOLD_Y + 0.012, 4)]);

  // —— 纸面贴花：纸厚阴影与书角（shade）、朱红小印（accent）与印文（base）、折痕与书角描线（ink）——
  const fold = new MeshBuilder();
  const shade = new MeshBuilder();
  const ink = new MeshBuilder();
  const highlight = new MeshBuilder();
  const seal = new MeshBuilder();
  const sealMark = new MeshBuilder();
  for (const p of role('edge')) decal(shade, p, zf + 0.001, paperSkin, false);
  for (const p of role('seal')) decal(seal, p, zf + 0.0012, paperSkin, false);
  for (const p of role('sealMark')) decal(sealMark, p, zf + 0.0014, paperSkin, true);
  for (const p of role('crease')) decal(fold, p, zf + 0.002, paperSkin, true);
  for (const p of role('dogEar')) {
    if (p.fill === 'shade') decal(shade, p, zf + 0.0016, paperSkin, false);
    if (p.stroke) decal(ink, p, zf + 0.0022, paperSkin, true);
  }

  // —— 回形针：与 2D 同一组描线（深色外描 + 金属芯 + 高光），做成双面贴片；后片在纸背、前片在纸前 ——
  const metal = new MeshBuilder();
  const clipInk = new MeshBuilder();
  const clipShine = new MeshBuilder();
  const clipStrips = (parts: readonly DesignPart[], z: number): void => {
    const [edge, core, shine] = parts;
    if (edge) decal(clipInk, edge, z, fixed('head'), true);
    // 金属芯与高光夹在外描两侧各一层，正看、转到背面看都压在外描上面
    for (const side of [1, -1]) {
      if (core) decal(metal, core, z + side * 0.001, fixed('head'), true);
      if (shine) decal(clipShine, shine, z + side * 0.002, fixed('head'), true);
    }
  };
  clipStrips(D.clipBack, -HALF_D - 0.004);
  clipStrips(D.clipFront, HALF_D + 0.006);

  // —— 丝带结（accent 厚片）与丝带（accent 薄片，五节骨骼）——
  const ribbon = new MeshBuilder();
  const knot = D.knot[0];
  if (knot) ribbon.slab(flatten(knot.d)[0] ?? [], -HALF_D - 0.006, HALF_D + 0.006, fixed('head'));
  {
    const widths = A.ribbon.widths.map((x) => x * U);
    const left: V2[] = [];
    const right: V2[] = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * (RIBBON_REST.length - 1);
      const k = Math.min(RIBBON_REST.length - 2, Math.floor(s));
      const t = s - k;
      const a = RIBBON_REST[k] ?? [0, 0];
      const b = RIBBON_REST[k + 1] ?? [0, 0];
      // 中心线用 Catmull-Rom 平滑，宽度按设定逐节插值
      const p0 = RIBBON_REST[Math.max(0, k - 1)] ?? a;
      const p3 = RIBBON_REST[Math.min(RIBBON_REST.length - 1, k + 2)] ?? b;
      const cr = (q0: number, q1: number, q2: number, q3: number): number => 0.5 * (2 * q1 + (-q0 + q2) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t * t + (-q0 + 3 * q1 - 3 * q2 + q3) * t * t * t);
      const x = cr(p0[0], a[0], b[0], p3[0]);
      const y = cr(p0[1], a[1], b[1], p3[1]);
      const wv = ((widths[k] ?? 0.1) * (1 - t) + (widths[k + 1] ?? 0.1) * t) / 2;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      left.push([x - (dy / len) * wv, y + (dx / len) * wv]);
      right.push([x + (dy / len) * wv, y - (dx / len) * wv]);
    }
    // 尾端燕尾剪口
    const tipL = left[left.length - 1] ?? [0, 0];
    const tipR = right[right.length - 1] ?? [0, 0];
    const notch: V2 = [(tipL[0] + tipR[0]) / 2, (tipL[1] + tipR[1]) / 2 + 0.05];
    ribbon.slab([...left, notch, ...right.reverse()], -HALF_D - 0.012, -HALF_D - 0.006, ribbonSkin);
  }

  // —— 四肢：墨线做成细厚片，小手是纸色圆片，小鞋是墨色厚片 ——
  const limbs = new MeshBuilder();
  const limbShade = new MeshBuilder();
  const limbInk = new MeshBuilder();
  for (const [side, parts] of [
    ['armR', D.armR],
    ['armL', D.armL],
    ['legL', D.legL],
    ['legR', D.legR],
  ] as const) {
    for (const p of parts) {
      if (p.fill) {
        const target = p.fill === 'base' ? limbs : limbInk;
        target.slab(flatten(p.d)[0] ?? [], -0.008, 0.008, fixed(side));
      } else if (p.stroke) {
        // 倒置外壳描边会再给厚片加一圈墨边，墨线本体收窄到约一半，成品粗细与 2D 一致
        for (const line of flatten(p.d)) limbInk.slab(strokeOutline(line, ((p.lineWidth ?? 1) * U) / 2 * 0.45), -0.004, 0.004, fixed(side));
      }
    }
  }

  // —— 五官贴片（挂在 head 关节下的独立节点上，便于按表情显隐）——
  const faceSkin = fixed('head');
  // 豆豆眼：墨色眼珠 + 一点高光
  const eyes = { ring: new MeshBuilder(), white: new MeshBuilder(), iris: new MeshBuilder(), light: new MeshBuilder() };
  const bead = D.face['bead'];
  const glint = D.face['glint'];
  if (bead) decal(eyes.iris, bead, zf + 0.004, faceSkin, false);
  if (glint) decal(eyes.light, glint, zf + 0.005, faceSkin, false);
  const fromFace = (id: string | null | undefined): DesignPart | undefined => (id ? D.face[id] : undefined);
  const exprSlot = (expr: string, slot: string): DesignPart | undefined => fromFace(D.expressions[expr]?.[slot as keyof (typeof D.expressions)[string]]);
  const lineMesh = (p: DesignPart | undefined, z = zf + 0.004): MeshBuilder => {
    const m = new MeshBuilder();
    if (p) decal(m, p, z, faceSkin, true);
    return m;
  };
  const eyesHappy = lineMesh(exprSlot('joy', 'eyesClosed'));
  const eyesShy = lineMesh(exprSlot('shy', 'eyesClosed'));
  const eyesClosed = lineMesh(D.blink['eyesClosed'] ? D.face[D.blink['eyesClosed']] : undefined);
  const mouth = lineMesh(exprSlot('neutral', 'mouth'));
  const mouthSad = lineMesh(exprSlot('sad', 'mouth'));
  const happyMouth = exprSlot('happy', 'mouth');
  const mouthOpen = { fill: new MeshBuilder(), line: new MeshBuilder(), tongue: new MeshBuilder() };
  if (happyMouth) {
    decal(mouthOpen.fill, happyMouth, zf + 0.003, faceSkin, false);
    decal(mouthOpen.line, happyMouth, zf + 0.005, faceSkin, true);
  }
  const tongue = exprSlot('happy', 'mouthInner');
  if (tongue) decal(mouthOpen.tongue, tongue, zf + 0.004, faceSkin, false);
  const surprisedMouth = exprSlot('surprised', 'mouth');
  const mouthO = { fill: new MeshBuilder(), line: new MeshBuilder() };
  if (surprisedMouth) {
    decal(mouthO.fill, surprisedMouth, zf + 0.003, faceSkin, false);
    decal(mouthO.line, surprisedMouth, zf + 0.005, faceSkin, true);
  }
  const blush = new MeshBuilder();
  const blushPart = exprSlot('happy', 'blush');
  if (blushPart) decal(blush, blushPart, zf + 0.0025, faceSkin, false);

  // —— 访问器 ——
  const acc = (data: number[], type: 'VEC3' | 'VEC4' | 'SCALAR' | 'MAT4', ctor: 'f' | 'u16' = 'f', minMax = false): number => {
    const arr = ctor === 'f' ? Float32Array.from(data) : Uint16Array.from(data);
    return w.addAccessor(arr, { type, minMax, target: type === 'SCALAR' && ctor !== 'f' ? 34963 : undefined });
  };
  const prim = (m: MeshBuilder, material: number): Record<string, unknown> => ({
    attributes: { POSITION: acc(m.pos, 'VEC3', 'f', true), JOINTS_0: acc(m.joints, 'VEC4', 'u16'), WEIGHTS_0: acc(m.weights, 'VEC4') },
    indices: acc(m.idx, 'SCALAR', 'u16'),
    material,
  });
  // 五官网格不蒙皮：节点直接挂在 head 关节下
  const facePrim = (m: MeshBuilder, material: number): Record<string, unknown> => ({
    attributes: { POSITION: acc(m.pos, 'VEC3', 'f', true) },
    indices: acc(m.idx, 'SCALAR', 'u16'),
    material,
  });
  const meshes: Array<Record<string, unknown>> = [];
  const mesh = (name: string, parts: ReadonlyArray<readonly [MeshBuilder, number]>, skinned = false): number => {
    meshes.push({ name, primitives: parts.filter(([m]) => m.idx.length > 0).map(([m, mat]) => (skinned ? prim(m, mat) : facePrim(m, mat))) });
    return meshes.length - 1;
  };

  const bodyMesh = mesh('body', [
    [ribbon, MAT.ribbon],
    [paper, MAT.paper],
    [fold, MAT.fold],
    [shade, MAT.shade],
    [highlight, MAT.highlight],
    [ink, MAT.ink],
    [clipInk, MAT.clipInk],
    [metal, MAT.metal],
    [clipShine, MAT.clipShine],
    [seal, MAT.ribbon],
    [sealMark, MAT.paper],
    [limbInk, MAT.ink],
    [limbs, MAT.paper],
    [limbShade, MAT.shade],
  ], true);
  const eyesMesh = mesh('eyes', [
    [eyes.ring, MAT.ink],
    [eyes.white, MAT.white],
    [eyes.iris, MAT.iris],
    [eyes.light, MAT.white],
  ]);
  const face = {
    eyesHappy: mesh('eyesHappy', [[eyesHappy, MAT.ink]]),
    eyesShy: mesh('eyesShy', [[eyesShy, MAT.ink]]),
    eyesClosed: mesh('eyesClosed', [[eyesClosed, MAT.ink]]),
    mouth: mesh('mouth', [[mouth, MAT.ink]]),
    mouthSad: mesh('mouthSad', [[mouthSad, MAT.ink]]),
    mouthOpen: mesh('mouthOpen', [
      [mouthOpen.fill, MAT.mouth],
      [mouthOpen.tongue, MAT.tongue],
      [mouthOpen.line, MAT.ink],
    ]),
    mouthO: mesh('mouthO', [
      [mouthO.fill, MAT.mouth],
      [mouthO.line, MAT.ink],
    ]),
    blush: mesh('blush', [[blush, MAT.blush]]),
  };

  // —— 节点：关节在前（下标 = JOINTS 顺序），随后是蒙皮网格与五官 ——
  const nodes: Array<Record<string, unknown>> = JOINTS.map((j) => {
    if (j === 'root') return { name: 'Armature', children: [J.hips, J.legL, J.legR] };
    const parent = PARENT[j];
    const g = GLOBAL[j];
    const pg = parent ? GLOBAL[parent] : ([0, 0, 0] as const);
    const children = JOINTS.filter((c) => c !== 'root' && PARENT[c] === j).map((c) => J[c]);
    return { name: j, translation: [g[0] - pg[0], g[1] - pg[1], g[2] - pg[2]], ...(children.length > 0 ? { children } : {}) };
  });
  const bodyNode = nodes.push({ name: 'body', mesh: bodyMesh, skin: 0 }) - 1;
  // 五官节点挂在 head 关节下：网格顶点是模型空间坐标，节点平移抵消 head 的全局位置
  const headG = GLOBAL.head;
  const faceNodes: number[] = [];
  const faceNode = (name: string, m: number): void => {
    faceNodes.push(nodes.push({ name, mesh: m, translation: [-headG[0], -headG[1], -headG[2]] }) - 1);
  };
  faceNode('eyes', eyesMesh);
  for (const [name, m] of Object.entries(face)) faceNode(name, m);
  const headNode = nodes[J.head];
  if (headNode) headNode['children'] = [...((headNode['children'] as number[] | undefined) ?? []), ...faceNodes];

  // 逆绑定矩阵：纯平移的逆
  const ibm: number[] = [];
  for (const j of JOINTS) {
    const g = GLOBAL[j];
    ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -g[0], -g[1], -g[2], 1);
  }
  const ibmAcc = acc(ibm, 'MAT4');

  // —— 动画 ——
  const animations: Array<Record<string, unknown>> = [];
  const ch = (joint: Joint, path: string, times: number[], values: number[], type: 'VEC3' | 'VEC4'): { sampler: Record<string, unknown>; target: Record<string, unknown> } => ({
    sampler: { input: acc(times, 'SCALAR', 'f', true), output: acc(values, type), interpolation: 'LINEAR' },
    target: { node: J[joint], path },
  });
  const anim = (name: string, chans: ReadonlyArray<ReturnType<typeof ch>>): void => {
    animations.push({ name, samplers: chans.map((c) => c.sampler), channels: chans.map((c, i) => ({ sampler: i, target: c.target })) });
  };
  const local = (j: Joint): V3 => {
    const g = GLOBAL[j];
    const p = PARENT[j as Exclude<Joint, 'root'>];
    const pg = p ? GLOBAL[p] : ([0, 0, 0] as const);
    return [g[0] - pg[0], g[1] - pg[1], g[2] - pg[2]];
  };
  const at = (j: Joint, dx = 0, dy = 0, dz = 0): number[] => {
    const l = local(j);
    return [l[0] + dx, l[1] + dy, l[2] + dz];
  };
  const steps = (d: number, n = 4): number[] => Array.from({ length: n + 1 }, (_, i) => (i / n) * d);
  const sin = (u: number, k = 1): number => Math.sin(u * Math.PI * 2 * k);
  const rotAnim = (j: Joint, d: number, f: (u: number) => [number, number, number, number], n = 4): ReturnType<typeof ch> => ch(j, 'rotation', steps(d, n), steps(1, n).flatMap(f), 'VEC4');
  const hold = (j: Joint, q: [number, number, number, number]): ReturnType<typeof ch> => ch(j, 'rotation', [0], q, 'VEC4');
  /** 手臂上举角（0 下垂，正值向外上举）：右臂绕 +Z 逆时针、左臂镜像 */
  const armUp = (side: 'armR' | 'armL', a: number): [number, number, number, number] => qz(side === 'armR' ? a : -a);

  anim('idle', [ch('chest', 'translation', [0, 1.2, 2.4], [...at('chest'), ...at('chest', 0, 0.01), ...at('chest')], 'VEC3')]);
  for (const [name, amp, bob, lean] of [
    ['walk', 0.45, 0.02, 0],
    ['run', 0.7, 0.035, -0.15],
  ] as const) {
    const d = DURATION[name] ?? 0.8;
    anim(name, [
      rotAnim('hips', d, (u) => qz(lean + sin(u) * 0.06)),
      ch('hips', 'translation', steps(d), steps(1).flatMap((u) => at('hips', 0, Math.abs(sin(u)) * bob)), 'VEC3'),
      rotAnim('legL', d, (u) => qx(sin(u) * amp)),
      rotAnim('legR', d, (u) => qx(-sin(u) * amp)),
      rotAnim('armR', d, (u) => qx(sin(u) * amp * 0.8)),
      rotAnim('armL', d, (u) => qx(-sin(u) * amp * 0.8)),
    ]);
  }
  anim('jump', [
    ch('hips', 'translation', [0, 0.2, 0.4], [...at('hips'), ...at('hips', 0, 0.06), ...at('hips', 0, 0.03)], 'VEC3'),
    ch('chest', 'scale', [0, 0.2, 0.4], [1, 1, 1, 0.95, 1.06, 1, 1, 1.03, 1], 'VEC3'),
    hold('armR', armUp('armR', 1.9)),
    hold('armL', armUp('armL', 1.9)),
    hold('legL', qz(-0.5)),
    hold('legR', qz(0.5)),
  ]);
  anim('fall', [rotAnim('head', 0.4, (u) => qz(sin(u) * 0.08)), hold('armR', armUp('armR', 2.1)), hold('armL', armUp('armL', 2.1))]);
  anim('land', [ch('chest', 'scale', [0, 0.12, 0.35], [1.08, 0.86, 1, 0.97, 1.04, 1, 1, 1, 1], 'VEC3'), hold('armR', armUp('armR', 0.8)), hold('armL', armUp('armL', 0.8))]);
  {
    const sink = PAPER_BOTTOM - 0.03;
    anim('sit', [
      ch('hips', 'translation', [0], at('hips', 0, -sink), 'VEC3'),
      ch('legL', 'translation', [0], at('legL', 0, -sink * 0.85), 'VEC3'),
      ch('legR', 'translation', [0], at('legR', 0, -sink * 0.85), 'VEC3'),
      hold('legL', qz(-0.95)),
      hold('legR', qz(0.95)),
      rotAnim('chest', 3, (u) => qx(0.04 + sin(u) * 0.02)),
    ]);
  }
  {
    // 平躺：纸签绕髋顺时针倒下（头朝右），双腿从纸底向左伸出
    const lieX = -24 * U;
    const lieY = A.halfWidth * U + 0.012;
    const bottomX = lieX - (HIP_Y - PAPER_BOTTOM);
    const legAt = (j: 'legL' | 'legR', dy: number, dz: number): number[] => {
      const g = GLOBAL[j];
      return [bottomX - g[0], lieY + dy - g[1], dz];
    };
    anim('sleep', [
      ch('hips', 'translation', [0], [lieX, lieY, 0], 'VEC3'),
      hold('hips', qz(-Math.PI / 2)),
      ch('chest', 'scale', [0, 1.8, 3.6], [1, 1, 1, 1, 1.03, 1, 1, 1, 1], 'VEC3'),
      ch('legL', 'translation', [0], legAt('legL', -A.legR[0] * U * 0.6, 0.01), 'VEC3'),
      ch('legR', 'translation', [0], legAt('legR', A.legR[0] * U * 0.6, -0.01), 'VEC3'),
      hold('legL', qz(-Math.PI / 2 - 0.15)),
      hold('legR', qz(-Math.PI / 2 + 0.1)),
      hold('armR', armUp('armR', -0.35)),
      hold('armL', armUp('armL', -0.55)),
    ]);
  }
  anim('spin', [rotAnim('hips', DURATION['spin'] ?? 0.5, (u) => qz(-u * Math.PI * 2))]);
  anim('dizzy', [rotAnim('head', DURATION['dizzy'] ?? 0.9, (u) => qz(sin(u) * 0.15)), hold('armR', armUp('armR', 0.6)), hold('armL', armUp('armL', 0.6))]);
  anim('lean', [rotAnim('chest', 2.2, (u) => qz(-0.2 - Math.abs(sin(u)) * 0.04)), hold('armR', armUp('armR', 1.2))]);
  anim('shy', [hold('chest', qx(0.25)), hold('armR', armUp('armR', 2.5)), hold('armL', armUp('armL', 2.5)), rotAnim('head', 2, (u) => qy(0.25 + sin(u) * 0.05))]);
  // 转身：整张纸签绕竖轴翻过去（真 3D 的翻面）
  anim('turn', [ch('hips', 'rotation', [0, 0.6, 2], [...qy(0), ...qy(Math.PI * 0.85), ...qy(Math.PI * 0.85)], 'VEC4')]);
  anim('wave', [rotAnim('armR', DURATION['wave'] ?? 0.6, (u) => armUp('armR', 2.0 + sin(u) * 0.3)), rotAnim('head', DURATION['wave'] ?? 0.6, (u) => qz(sin(u) * 0.05))]);
  anim('cheer', [
    rotAnim('armR', DURATION['cheer'] ?? 0.45, (u) => armUp('armR', 1.95 + sin(u) * 0.2)),
    rotAnim('armL', DURATION['cheer'] ?? 0.45, (u) => armUp('armL', 1.95 + sin(u) * 0.2)),
    ch('hips', 'translation', steps(DURATION['cheer'] ?? 0.45), steps(1).flatMap((u) => at('hips', 0, Math.abs(sin(u)) * 0.03)), 'VEC3'),
  ]);
  anim('stretch', [ch('chest', 'scale', [0, 0.6, 1.2], [1, 1, 1, 0.95, 1.1, 1, 1, 1, 1], 'VEC3'), ch('armR', 'rotation', [0, 0.6, 1.2], [...armUp('armR', 0.4), ...armUp('armR', 2.9), ...armUp('armR', 0.4)], 'VEC4'), ch('armL', 'rotation', [0, 0.6, 1.2], [...armUp('armL', 0.4), ...armUp('armL', 2.9), ...armUp('armL', 0.4)], 'VEC4')]);
  anim('shrug', [rotAnim('armR', 1, (u) => armUp('armR', 1.1 + sin(u) * 0.2)), rotAnim('armL', 1, (u) => armUp('armL', 1.1 + sin(u) * 0.2))]);
  anim('windup', [ch('chest', 'rotation', [0, 0.3, 0.6], [...qz(0.15), ...qz(0.3), ...qz(0.15)], 'VEC4'), hold('armR', armUp('armR', -0.5)), hold('armL', armUp('armL', 0.9))]);
  anim('stomp', [ch('hips', 'translation', [0, 0.15, 0.3, 0.6], [...at('hips'), ...at('hips', 0, 0.05), ...at('hips', 0, -0.02), ...at('hips')], 'VEC3'), ch('legR', 'rotation', [0, 0.15, 0.3, 0.6], [...qx(0), ...qx(-0.5), ...qx(0), ...qx(0)], 'VEC4')]);
  anim('bow', [ch('chest', 'rotation', [0, 0.24, 0.8], [...qx(0), ...qx(0.45), ...qx(0)], 'VEC4'), ch('armR', 'rotation', [0, 0.24, 0.8], [...armUp('armR', 0.5), ...armUp('armR', 1.3), ...armUp('armR', 0.5)], 'VEC4')]);
  anim('carry', [hold('armR', armUp('armR', 2.6)), hold('armL', armUp('armL', 2.6)), rotAnim('legL', 0.8, (u) => qx(sin(u) * 0.3)), rotAnim('legR', 0.8, (u) => qx(-sin(u) * 0.3))]);

  const markersOk = new Set<string>(character.markers);
  const clips: Record<string, Record<string, unknown>> = {};
  for (const pose of character.poses) {
    const entry = POSE_ANIMATION[pose];
    if (!entry) continue; // 私有姿态在 P4.2 补齐前沿 fallback 回退
    const [animation, loop] = entry;
    const d = DURATION[animation] ?? 1;
    const marks = (POSE_MARKERS[pose] ?? []).filter(([mk]) => markersOk.has(mk)).map(([marker, u]) => ({ marker, at: u * d }));
    clips[pose] = { animation, ...(GAIT.has(pose) ? { drive: 'gait' } : {}), ...(loop ? {} : { loop: false }), ...(marks.length > 0 ? { markers: marks } : {}) };
  }
  // 表情：眼型 / 嘴型 / 腮红切换（贴片显隐）
  const expressions: Record<string, { show?: string[]; hide?: string[] }> = {
    neutral: {},
    happy: { show: ['blush', 'mouthOpen'], hide: ['mouth'] },
    joy: { show: ['eyesHappy', 'blush', 'mouthOpen'], hide: ['eyes', 'mouth'] },
    love: { show: ['blush', 'mouthOpen'], hide: ['mouth'] },
    'x-proud': { show: ['eyesShy', 'blush'], hide: ['eyes'] },
    shy: { show: ['eyesShy', 'blush'], hide: ['eyes'] },
    sleepy: { show: ['eyesClosed'], hide: ['eyes'] },
    surprised: { show: ['mouthO'], hide: ['mouth'] },
    curious: { show: ['mouthO'], hide: ['mouth'] },
    sad: { show: ['mouthSad'], hide: ['mouth'] },
    annoyed: { show: ['mouthSad'], hide: ['mouth'] },
  };

  const extras: Record<string, unknown> = {
    version: 1,
    heightUnits: 1,
    clips,
    expressions: Object.fromEntries(Object.entries(expressions).filter(([e]) => (character.expressions as ReadonlyArray<string>).includes(e))),
    blink: { show: ['eyesClosed'], hide: ['eyes', 'eyesHappy', 'eyesShy'] },
    // 纸签的“头”就是纸面上半：视线只让它轻微扭转，否则整张纸会拧过去
    gaze: { node: 'head', maxYawRad: 0.12, maxPitchRad: 0.08 },
    // 纸片侧面几乎看不见：完全侧转时只转到约 27°，保持 3/4 视角
    turnYawScale: 0.3,
    chains: [{ id: 'ribbon', bones: ['rib0', 'rib1', 'rib2', 'rib3', 'rib4'], stiffness: 0.09, damping: 0.89, gravityScale: 0.9, maxBendRad: 0.7 }],
  };

  const material = (name: string, token: string | null, color: [number, number, number, number] = [1, 1, 1, 1], opts: Record<string, unknown> = {}): Record<string, unknown> => ({
    name,
    pbrMetallicRoughness: { baseColorFactor: color },
    ...(token ? { extras: { pawgeToken: token } } : {}),
    ...opts,
  });
  const unlit = { extensions: { KHR_materials_unlit: {} } };
  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'pawge-bookmark' },
    extensionsUsed: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: [J.root, bodyNode], extras: { pawge: extras } }],
    nodes,
    meshes,
    skins: [{ joints: JOINTS.map((j) => J[j]), inverseBindMatrices: ibmAcc }],
    materials: [
      material('paper', 'base'),
      material('shade', 'shade'),
      material('ink', 'outline'),
      material('ribbon', 'accent'),
      material('fold', null, hex(D.palette.shade), unlit),
      material('white', null, hex('#FFFFFF'), unlit),
      material('iris', null, hex(D.palette.outline), unlit),
      // 回形针是配饰：只计入绘制包围盒，碰撞框与站立高度只算纸签与四肢
      material('metal', null, hex(D.palette.brass), { ...unlit, doubleSided: true, extras: { pawgeAccessory: true } }),
      material('blush', null, hex(D.palette.blush, 0.55), { ...unlit, alphaMode: 'BLEND' }),
      material('mouth', null, hex(D.palette.mouth), unlit),
      material('tongue', null, hex(D.palette.tongue), unlit),
      material('highlight', null, hex('#FFFDF8'), unlit),
      material('clipInk', 'outline', [1, 1, 1, 1], { doubleSided: true, extras: { pawgeToken: 'outline', pawgeAccessory: true } }),
      material('clipShine', null, hex(D.palette.brassLight), { ...unlit, doubleSided: true, extras: { pawgeAccessory: true } }),
    ],
    animations,
  };
  return w.build(json);
}
