/**
 * 书签精灵 · 3D 平面化方案（P4.1 候选）：程序生成的 .glb——一张有厚度的纸签（右上折角、三行小字），
 * 回形针夹在顶边，左侧垂一条三节丝带（Verlet 物理链），双脚固定在地面。Toon 着色 + 描边呈现 2D 观感，
 * 转身、翻面是真 3D。所有材质都按色板令牌取色（pawgeToken），拟态与主题调整只改令牌映射。
 * 正式美术会在 Blender 中制作并替换这份程序模型；片段与 extras.pawge 结构保持一致。
 */
import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { GlbWriter } from '@pawge/kit-render-3d';

type V3 = readonly [number, number, number];

/** 关节下标（skin.joints 的顺序） */
const J = { hips: 0, chest: 1, head: 2, tassel0: 3, tassel1: 4, tassel2: 5, root: 6 } as const;

/** 节点下标 */
const N = { root: 0, hips: 1, chest: 2, head: 3, body: 4, tassel0: 5, tassel1: 6, tassel2: 7, eyes: 8, eyesHappy: 9, eyesClosed: 10 } as const;

const GLOBAL: Readonly<Record<'hips' | 'chest' | 'head' | 'tassel0' | 'tassel1' | 'tassel2', V3>> = {
  hips: [0, 0.3, 0],
  chest: [0, 0.55, 0],
  head: [0, 0.75, 0],
  tassel0: [-0.24, 0.96, 0],
  tassel1: [-0.24, 0.86, 0],
  tassel2: [-0.24, 0.76, 0],
};

/** 纸签：宽 0.42、底 0.17、顶 1.0、厚 0.04；折角 0.1 */
const HALF_W = 0.21;
const BOTTOM = 0.17;
const TOP = 1;
const HALF_D = 0.02;
const FOLD = 0.1;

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
  cheer: ['jump', true],
  stretch: ['stretch', true],
  look: ['lean', true],
  read: ['sit', true],
  shrug: ['wave', true],
  windup: ['windup', true],
  stomp: ['stomp', true],
  press: ['bow', true],
  push: ['bow', true],
  pull: ['windup', true],
  grab: ['bow', true],
  carry: ['walk', true],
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
  stretch: 1.2,
  windup: 0.6,
  stomp: 0.6,
  bow: 0.8,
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
  toss: [['release', 0.5]],
};

function quatAxis(axis: V3, a: number): [number, number, number, number] {
  const s = Math.sin(a / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)];
}
const qz = (a: number): [number, number, number, number] => quatAxis([0, 0, 1], a);
const qy = (a: number): [number, number, number, number] => quatAxis([0, 1, 0], a);
const qx = (a: number): [number, number, number, number] => quatAxis([1, 0, 0], a);

/** 网格构建：顶点带关节与权重 */
class MeshBuilder {
  readonly pos: number[] = [];
  readonly joints: number[] = [];
  readonly weights: number[] = [];
  readonly idx: number[] = [];

  vertex(p: V3, j: readonly [number, number], w: number): number {
    this.pos.push(p[0], p[1], p[2]);
    this.joints.push(j[0], j[1], 0, 0);
    this.weights.push(w, 1 - w, 0, 0);
    return this.pos.length / 3 - 1;
  }

  /** 凸多边形挤出成厚片（outline 正面朝 +Z），按 skin(y) 决定每个顶点的关节权重 */
  slab(outline: ReadonlyArray<readonly [number, number]>, z0: number, z1: number, skin: (x: number, y: number) => readonly [number, number, number]): void {
    const n = outline.length;
    const front: number[] = [];
    const back: number[] = [];
    for (const [x, y] of outline) {
      const [a, b, w] = skin(x, y);
      front.push(this.vertex([x, y, z1], [a, b], w));
      back.push(this.vertex([x, y, z0], [a, b], w));
    }
    for (let i = 1; i + 1 < n; i++) {
      this.idx.push(front[0] ?? 0, front[i] ?? 0, front[i + 1] ?? 0);
      this.idx.push(back[0] ?? 0, back[i + 1] ?? 0, back[i] ?? 0);
    }
    // 侧面用独立顶点：法线不与正反面平均，Toon 色阶在正面保持平整
    for (let i = 0; i < n; i++) {
      const p0 = outline[i];
      const p1 = outline[(i + 1) % n];
      if (!p0 || !p1 || (p0[0] === p1[0] && p0[1] === p1[1])) continue;
      const s0 = skin(p0[0], p0[1]);
      const s1 = skin(p1[0], p1[1]);
      const a = this.vertex([p0[0], p0[1], z1], [s0[0], s0[1]], s0[2]);
      const b = this.vertex([p1[0], p1[1], z1], [s1[0], s1[1]], s1[2]);
      const c = this.vertex([p0[0], p0[1], z0], [s0[0], s0[1]], s0[2]);
      const d = this.vertex([p1[0], p1[1], z0], [s1[0], s1[1]], s1[2]);
      this.idx.push(a, c, b, b, c, d);
    }
  }

  /** 只有正面的平片（贴在纸面上的印刷与折角背面） */
  plate(outline: ReadonlyArray<readonly [number, number]>, z: number, skin: (x: number, y: number) => readonly [number, number, number]): void {
    const ids = outline.map(([x, y]) => {
      const [a, b, w] = skin(x, y);
      return this.vertex([x, y, z], [a, b], w);
    });
    for (let i = 1; i + 1 < ids.length; i++) this.idx.push(ids[0] ?? 0, ids[i] ?? 0, ids[i + 1] ?? 0);
  }

  box(min: V3, max: V3, skin: (x: number, y: number) => readonly [number, number, number]): void {
    this.slab(
      [
        [min[0], min[1]],
        [max[0], min[1]],
        [max[0], max[1]],
        [min[0], max[1]],
      ],
      min[2],
      max[2],
      skin,
    );
  }
}

/** 躯干蒙皮：髋 → 胸 → 头 按高度平滑过渡 */
function paperSkin(_x: number, y: number): readonly [number, number, number] {
  if (y < 0.42) return [J.hips, J.chest, 1];
  if (y < 0.52) return [J.hips, J.chest, 1 - (y - 0.42) / 0.1];
  if (y < 0.66) return [J.chest, J.head, 1];
  if (y < 0.76) return [J.chest, J.head, 1 - (y - 0.66) / 0.1];
  return [J.head, J.chest, 1];
}

const headSkin = (): readonly [number, number, number] => [J.head, J.chest, 1];
const rootSkin = (): readonly [number, number, number] => [J.root, J.hips, 1];
const hipSkin = (): readonly [number, number, number] => [J.hips, J.chest, 1];

function tasselSkin(_x: number, y: number): readonly [number, number, number] {
  if (y > 0.9) return [J.tassel0, J.tassel1, 1];
  if (y > 0.8) return [J.tassel1, J.tassel2, 1];
  return [J.tassel2, J.tassel1, 1];
}

export function buildBookmarkGlb(character: CharacterSpec): Uint8Array {
  const w = new GlbWriter();

  // —— 纸签（base）：一整块挤出的厚片，左右边沿竖向细分，让蒙皮能平滑弯折（分块拼接会在接缝处出描边） ——
  const paper = new MeshBuilder();
  const ys = [BOTTOM, 0.3, 0.42, 0.47, 0.52, 0.6, 0.66, 0.71, 0.76, 0.84, TOP - FOLD];
  paper.slab(
    [
      ...ys.map((y) => [HALF_W, y] as const),
      [HALF_W - FOLD, TOP],
      [-HALF_W, TOP],
      ...[...ys].reverse().map((y) => [-HALF_W, y] as const),
    ],
    -HALF_D,
    HALF_D,
    paperSkin,
  );

  // —— 折角与小字（shade）：贴在正面的薄片 ——
  const shade = new MeshBuilder();
  shade.plate(
    [
      [HALF_W - FOLD, TOP - FOLD],
      [HALF_W, TOP - FOLD],
      [HALF_W - FOLD, TOP],
    ],
    HALF_D + 0.003,
    headSkin,
  );
  for (const [y, right] of [
    [0.4, 0.12],
    [0.34, 0.12],
    [0.28, 0.02],
  ] as const) {
    shade.plate(
      [
        [-0.13, y - 0.012],
        [right, y - 0.012],
        [right, y + 0.012],
        [-0.13, y + 0.012],
      ],
      HALF_D + 0.003,
      paperSkin,
    );
  }

  // —— 墨线件（outline）：回形针、双腿与脚 ——
  const ink = new MeshBuilder();
  const t = 0.012;
  // 回形针：前片、后片与顶部弯折
  ink.box([-0.13, 0.86, HALF_D + 0.002], [-0.13 + t, 1.05, HALF_D + 0.002 + t], headSkin);
  ink.box([-0.075, 0.9, HALF_D + 0.002], [-0.075 + t, 1.05, HALF_D + 0.002 + t], headSkin);
  ink.box([-0.13, 1.05 - t, -HALF_D - t], [-0.075 + t, 1.05, HALF_D + 0.002 + t], headSkin);
  ink.box([-0.11, 0.9, -HALF_D - t - 0.002], [-0.11 + t, 1.05, -HALF_D - 0.002], headSkin);
  // 嘴：一道小弧（贴在纸面上，随头）
  ink.plate(
    [
      [0.0, 0.725],
      [0.025, 0.718],
      [0.05, 0.725],
      [0.05, 0.733],
      [0.025, 0.726],
      [0.0, 0.733],
    ],
    HALF_D + 0.004,
    headSkin,
  );
  // 腿：随髋（坐下时会压进纸签里，不会穿地）
  for (const side of [-1, 1] as const) {
    ink.box([side * 0.09 - 0.012, 0.05, -0.012], [side * 0.09 + 0.012, BOTTOM + 0.02, 0.012], hipSkin);
    ink.box([side * 0.09 - 0.035, 0, -0.03], [side * 0.09 + 0.045, 0.05, 0.05], rootSkin);
  }

  // —— 丝带流苏（accent）：三节骨骼 ——
  const ribbon = new MeshBuilder();
  ribbon.slab(
    [
      [-0.26, 0.66],
      [-0.22, 0.66],
      [-0.222, 0.97],
      [-0.258, 0.97],
    ],
    -0.008,
    0.008,
    tasselSkin,
  );
  ribbon.slab(
    [
      [-0.24, 0.6],
      [-0.215, 0.66],
      [-0.265, 0.66],
    ],
    -0.008,
    0.008,
    tasselSkin,
  );

  // —— 眼睛：朝 +Z 的小片；睁眼、笑眼（扁宽）、闭眼（细线）三套，按表情显隐 ——
  // 椭圆眼：十边形扇面
  const SIDES = 10;
  const disc = (cx: number, hw: number, hh: number): number[] => Array.from({ length: SIDES }, (_, i) => [cx + Math.cos((i / SIDES) * Math.PI * 2) * hw, Math.sin((i / SIDES) * Math.PI * 2) * hh, 0]).flat();
  const fan = (base: number): number[] => Array.from({ length: SIDES - 2 }, (_, i) => [base, base + i + 1, base + i + 2]).flat();
  const eyeMesh = (hw: number, hh: number): { pos: number[]; idx: number[] } => ({ pos: [...disc(-0.07, hw, hh), ...disc(0.07, hw, hh)], idx: [...fan(0), ...fan(SIDES)] });

  const A = (data: number[], type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR', ctor: 'f' | 'u16' = 'f', minMax = false): number => {
    const arr = ctor === 'f' ? Float32Array.from(data) : Uint16Array.from(data);
    return w.addAccessor(arr, { type, minMax, target: type === 'SCALAR' && ctor !== 'f' ? 34963 : undefined });
  };
  const prim = (m: MeshBuilder, material: number): Record<string, unknown> => ({
    attributes: { POSITION: A(m.pos, 'VEC3', 'f', true), JOINTS_0: A(m.joints, 'VEC4', 'u16'), WEIGHTS_0: A(m.weights, 'VEC4') },
    indices: A(m.idx, 'SCALAR', 'u16'),
    material,
  });
  const eyePrim = (hw: number, hh: number): Record<string, unknown> => {
    const e = eyeMesh(hw, hh);
    return { attributes: { POSITION: A(e.pos, 'VEC3', 'f', true) }, indices: A(e.idx, 'SCALAR', 'u16'), material: 2 };
  };

  // 逆绑定矩阵：纯平移的逆；root 关节为单位矩阵
  const ibm: number[] = [];
  for (const j of ['hips', 'chest', 'head', 'tassel0', 'tassel1', 'tassel2'] as const) {
    const g = GLOBAL[j];
    ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -g[0], -g[1], -g[2], 1);
  }
  ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  const ibmAcc = w.addAccessor(Float32Array.from(ibm), { type: 'MAT4' });

  // —— 动画 ——
  const animations: Array<Record<string, unknown>> = [];
  const ch = (node: number, path: string, times: number[], values: number[], type: 'VEC3' | 'VEC4'): { sampler: Record<string, unknown>; target: Record<string, unknown> } => ({
    sampler: { input: A(times, 'SCALAR', 'f', true), output: A(values, type), interpolation: 'LINEAR' },
    target: { node, path },
  });
  const anim = (name: string, chans: ReadonlyArray<ReturnType<typeof ch>>): void => {
    animations.push({ name, samplers: chans.map((c) => c.sampler), channels: chans.map((c, i) => ({ sampler: i, target: c.target })) });
  };
  const hipsAt = (y: number): number[] => [0, y, 0];
  const wave = (d: number, n = 4): number[] => Array.from({ length: n + 1 }, (_, i) => (i / n) * d);
  const H0 = GLOBAL.hips[1];
  const C0 = GLOBAL.chest[1] - H0;
  const rot = (f: (u: number) => [number, number, number, number], d: number, n = 4): [number[], number[]] => [wave(d, n), wave(1, n).flatMap((u) => f(u))];
  const sin = (u: number, k = 1): number => Math.sin(u * Math.PI * 2 * k);

  anim('idle', [ch(N.chest, 'translation', [0, 1.2, 2.4], [0, C0, 0, 0, C0 + 0.012, 0, 0, C0, 0], 'VEC3')]);
  {
    const d = DURATION['walk'] ?? 0.8;
    const [tt, rv] = rot((u) => qz(sin(u) * 0.1), d);
    anim('walk', [ch(N.hips, 'rotation', tt, rv, 'VEC4'), ch(N.hips, 'translation', wave(d), wave(1).flatMap((u) => hipsAt(H0 + Math.abs(sin(u)) * 0.02)), 'VEC3')]);
  }
  {
    const d = DURATION['run'] ?? 0.5;
    const [tt, rv] = rot((u) => qz(-0.15 + sin(u) * 0.15), d);
    anim('run', [ch(N.hips, 'rotation', tt, rv, 'VEC4'), ch(N.hips, 'translation', wave(d), wave(1).flatMap((u) => hipsAt(H0 + Math.abs(sin(u)) * 0.035)), 'VEC3')]);
  }
  anim('jump', [ch(N.hips, 'translation', [0, 0.2, 0.4], [...hipsAt(H0), ...hipsAt(H0 + 0.06), ...hipsAt(H0 + 0.03)], 'VEC3'), ch(N.chest, 'scale', [0, 0.2, 0.4], [1, 1, 1, 0.94, 1.08, 1, 1, 1.03, 1], 'VEC3')]);
  anim('fall', [ch(N.head, 'rotation', [0, 0.2, 0.4], [...qz(0.08), ...qz(-0.08), ...qz(0.08)], 'VEC4')]);
  anim('land', [ch(N.chest, 'scale', [0, 0.12, 0.35], [1.1, 0.82, 1, 0.96, 1.05, 1, 1, 1, 1], 'VEC3')]);
  anim('sit', [ch(N.hips, 'translation', [0], hipsAt(H0 - 0.12), 'VEC3'), ch(N.chest, 'rotation', [0, 1.5, 3], [...qx(0.05), ...qx(0.08), ...qx(0.05)], 'VEC4')]);
  anim('sleep', [ch(N.hips, 'translation', [0], [0.3, 0.22, 0], 'VEC3'), ch(N.hips, 'rotation', [0], qz(Math.PI / 2), 'VEC4'), ch(N.chest, 'scale', [0, 1.8, 3.6], [1, 1, 1, 1.03, 1, 1.03, 1, 1, 1], 'VEC3')]);
  {
    const d = DURATION['spin'] ?? 0.5;
    const [tt, rv] = rot((u) => qz(u * Math.PI * 2), d, 4);
    anim('spin', [ch(N.hips, 'rotation', tt, rv, 'VEC4')]);
  }
  anim('dizzy', [ch(N.head, 'rotation', [0, 0.45, 0.9], [...qz(0.15), ...qz(-0.15), ...qz(0.15)], 'VEC4')]);
  anim('lean', [ch(N.chest, 'rotation', [0, 1.1, 2.2], [...qz(-0.2), ...qz(-0.24), ...qz(-0.2)], 'VEC4')]);
  anim('shy', [ch(N.chest, 'rotation', [0], qx(0.3), 'VEC4'), ch(N.head, 'rotation', [0, 1, 2], [...qy(0.25), ...qy(0.35), ...qy(0.25)], 'VEC4')]);
  // 转身：整张纸签绕竖轴翻过去（真 3D 的翻面）
  anim('turn', [ch(N.hips, 'rotation', [0, 0.6, 2], [...qy(0), ...qy(Math.PI * 0.85), ...qy(Math.PI * 0.85)], 'VEC4')]);
  {
    const d = DURATION['wave'] ?? 0.6;
    const [tt, rv] = rot((u) => qz(sin(u) * 0.18), d);
    anim('wave', [ch(N.head, 'rotation', tt, rv, 'VEC4')]);
  }
  anim('stretch', [ch(N.chest, 'scale', [0, 0.6, 1.2], [1, 1, 1, 0.94, 1.12, 1, 1, 1, 1], 'VEC3')]);
  anim('windup', [ch(N.chest, 'rotation', [0, 0.3, 0.6], [...qz(0.15), ...qz(0.3), ...qz(0.15)], 'VEC4')]);
  anim('stomp', [ch(N.hips, 'translation', [0, 0.15, 0.3, 0.6], [...hipsAt(H0), ...hipsAt(H0 + 0.05), ...hipsAt(H0 - 0.02), ...hipsAt(H0)], 'VEC3')]);
  anim('bow', [ch(N.chest, 'rotation', [0, 0.24, 0.8], [...qz(0), ...qz(-0.45), ...qz(0)], 'VEC4')]);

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
  const happy = { show: ['eyesHappy'], hide: ['eyes', 'eyesClosed'] };
  const closed = { show: ['eyesClosed'], hide: ['eyes', 'eyesHappy'] };
  const expressions: Record<string, unknown> = {
    neutral: {},
    happy,
    joy: happy,
    love: happy,
    'x-proud': happy,
    shy: closed,
    sleepy: closed,
  };

  const extras: Record<string, unknown> = {
    version: 1,
    heightUnits: 1,
    clips,
    expressions: Object.fromEntries(Object.entries(expressions).filter(([e]) => (character.expressions as ReadonlyArray<string>).includes(e))),
    blink: { show: ['eyesClosed'], hide: ['eyes'] },
    // 纸签的“头”就是纸面上半：视线只让它轻微扭转，否则整张纸会拧过去
    gaze: { node: 'head', maxYawRad: 0.12, maxPitchRad: 0.08 },
    // 纸片侧面几乎看不见：完全侧转时只转到约 27°，保持 3/4 视角
    turnYawScale: 0.3,
    chains: [{ id: 'tassel', bones: ['tassel0', 'tassel1', 'tassel2'] }],
  };

  const g = (k: keyof typeof GLOBAL, parent: V3): number[] => {
    const v = GLOBAL[k];
    return [v[0] - parent[0], v[1] - parent[1], v[2] - parent[2]];
  };
  const eyeAt = [0.02, 0.03, HALF_D + 0.008];

  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'pawge-bookmark' },
    scene: 0,
    scenes: [{ nodes: [N.root, N.body], extras: { pawge: extras } }],
    nodes: [
      { name: 'Armature', children: [N.hips] },
      { name: 'hips', translation: g('hips', [0, 0, 0]), children: [N.chest] },
      { name: 'chest', translation: g('chest', GLOBAL.hips), children: [N.head] },
      { name: 'head', translation: g('head', GLOBAL.chest), children: [N.eyes, N.eyesHappy, N.eyesClosed, N.tassel0] },
      { name: 'body', mesh: 0, skin: 0 },
      { name: 'tassel0', translation: g('tassel0', GLOBAL.head), children: [N.tassel1] },
      { name: 'tassel1', translation: g('tassel1', GLOBAL.tassel0), children: [N.tassel2] },
      { name: 'tassel2', translation: g('tassel2', GLOBAL.tassel1) },
      { name: 'eyes', mesh: 1, translation: eyeAt },
      { name: 'eyesHappy', mesh: 2, translation: eyeAt },
      { name: 'eyesClosed', mesh: 3, translation: eyeAt },
    ],
    meshes: [
      { name: 'body', primitives: [prim(paper, 0), prim(shade, 1), prim(ink, 2), prim(ribbon, 3)] },
      { name: 'eyes', primitives: [eyePrim(0.02, 0.032)] },
      { name: 'eyesHappy', primitives: [eyePrim(0.03, 0.01)] },
      { name: 'eyesClosed', primitives: [eyePrim(0.026, 0.006)] },
    ],
    skins: [{ joints: [N.hips, N.chest, N.head, N.tassel0, N.tassel1, N.tassel2, N.root], inverseBindMatrices: ibmAcc }],
    materials: [
      { name: 'paper', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] }, extras: { pawgeToken: 'base' } },
      { name: 'shade', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] }, extras: { pawgeToken: 'shade' } },
      { name: 'ink', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] }, extras: { pawgeToken: 'outline' } },
      { name: 'ribbon', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] }, extras: { pawgeToken: 'accent' } },
    ],
    animations,
  };
  return w.build(json);
}
