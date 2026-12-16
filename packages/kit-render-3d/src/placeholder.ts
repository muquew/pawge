import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { GlbWriter } from './glb-writer.js';

/** 占位模型的节点下标 */
export const PLACEHOLDER_NODES: { readonly root: 0; readonly hips: 1; readonly chest: 2; readonly head: 3; readonly body: 4; readonly tail0: 5; readonly tail1: 6; readonly tail2: 7; readonly eyes: 8; readonly eyesHappy: 9 } = {
  root: 0,
  hips: 1,
  chest: 2,
  head: 3,
  body: 4,
  tail0: 5,
  tail1: 6,
  tail2: 7,
  eyes: 8,
  eyesHappy: 9,
};

/** 姿态 → [动画, 是否循环]；未列出的姿态（含 x- 私有姿态）用 idle */
const POSE_ANIMATION: Readonly<Record<string, readonly [string, boolean]>> = {
  idle: ['idle', true],
  walk: ['walk', true],
  run: ['run', true],
  climb: ['walk', true],
  jump: ['jump', false],
  fall: ['pose', true],
  land: ['jump', false],
  hang: ['pose', true],
  sit: ['pose', true],
  lie: ['sleep', true],
  sleep: ['sleep', true],
  dragged: ['wave', true],
  thrown: ['pose', true],
  dizzy: ['dizzy', true],
  peek: ['idle', true],
  coverEyes: ['pose', true],
  turnAway: ['idle', true],
  interrupted: ['pose', false],
  wave: ['wave', true],
  cheer: ['wave', true],
  stretch: ['sleep', true],
  shrug: ['wave', true],
  windup: ['pose', true],
  stomp: ['jump', true],
  kick: ['jump', true],
};

/** 姿态 → 接触标记与片段内相对时间（0-1） */
const POSE_MARKERS: Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>> = {
  walk: [['footDown', 0], ['footDown', 0.5]],
  run: [['footDown', 0], ['footDown', 0.5]],
  climb: [['footDown', 0.5]],
  land: [['landImpact', 0]],
  stomp: [['footDown', 0.5]],
  kick: [['footDown', 0.5]],
  press: [['handHit', 0.25]],
  push: [['handHit', 0.25]],
  grab: [['grabClose', 0.25]],
  pull: [['grabClose', 0.25]],
  catch: [['grabClose', 0.25]],
  toss: [['release', 0.5]],
  lick: [['tongueReach', 0.25], ['tongueRetract', 0.5]],
};

/** 表情外观：显隐换眼、形态键鼓起、材质替换 */
const EXPRESSION_FACES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  neutral: {},
  happy: { show: ['eyesHappy'], hide: ['eyes'] },
  joy: { show: ['eyesHappy'], hide: ['eyes'] },
  love: { show: ['eyesHappy'], hide: ['eyes'], morphs: { puff: 0.3 } },
  surprised: { morphs: { puff: 1 } },
  curious: { morphs: { puff: 0.4 } },
  sleepy: { materials: { eye: 'eyeSleepy' } },
  sad: { materials: { eye: 'eyeSleepy' } },
};

const GLOBAL: Readonly<Record<'hips' | 'chest' | 'head' | 'tail0' | 'tail1' | 'tail2', readonly [number, number, number]>> = {
  hips: [0, 0.35, 0],
  chest: [0, 0.6, 0],
  head: [0, 0.75, 0],
  tail0: [0, 0.25, -0.25],
  tail1: [0, 0.25, -0.37],
  tail2: [0, 0.25, -0.49],
};

function quatZ(a: number): [number, number, number, number] {
  return [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
}
function quatY(a: number): [number, number, number, number] {
  return [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
}

export interface PlaceholderOptions {
  /** 给眼睛材质加一张内联 PNG 贴图（测试 createImageBitmap 路径） */
  readonly texture?: Uint8Array | undefined;
  /** 改写 extras.pawge（用于结构校验测试） */
  readonly extras?: ((extras: Record<string, unknown>) => Record<string, unknown>) | undefined;
  /** 把 POSITION 改成稀疏访问器（测试 sparse 读取） */
  readonly sparseMorph?: boolean | undefined;
  /** 把这些材质标成配饰（extras.pawgeAccessory，测试碰撞框剔除） */
  readonly accessoryMaterials?: ReadonlyArray<string> | undefined;
}

/**
 * 程序生成的占位角色（.glb）：“胶囊 + 尾巴 + 眼睛”的蒙皮模型，按角色规格为每个姿态生成片段、为每个接触标记安排时间点。
 * 用于还没有 3D 资产时的 Studio 后端对比台与脚手架，也覆盖了蒙皮、形态键、三种插值、显隐与材质替换、物理链与视线。
 */
export function buildPlaceholderGlb(character: CharacterSpec, opts: PlaceholderOptions = {}): Uint8Array {
  const w = new GlbWriter();

  // —— 躯体：12 段圆柱环 + 顶 / 底中心 ——
  const SEG = 12;
  const rings: ReadonlyArray<readonly [number, number]> = [
    [0, 0.16],
    [0.08, 0.26],
    [0.2, 0.3],
    [0.35, 0.3],
    [0.5, 0.29],
    [0.6, 0.27],
    [0.7, 0.27],
    [0.8, 0.26],
    [0.9, 0.2],
    [0.97, 0.1],
  ];
  const pos: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const puff: number[] = [];
  const weightFor = (y: number): [number, number, number, number, number, number, number, number] => {
    // [j0, j1, j2, j3, w0, w1, w2, w3]；关节下标：0 hips 1 chest 2 head
    if (y < 0.42) return [0, 0, 0, 0, 1, 0, 0, 0];
    if (y < 0.52) {
      const u = (y - 0.42) / 0.1;
      return [0, 1, 0, 0, 1 - u, u, 0, 0];
    }
    if (y < 0.66) return [1, 0, 0, 0, 1, 0, 0, 0];
    if (y < 0.76) {
      const u = (y - 0.66) / 0.1;
      return [1, 2, 0, 0, 1 - u, u, 0, 0];
    }
    return [2, 0, 0, 0, 1, 0, 0, 0];
  };
  const pushVertex = (x: number, y: number, z: number): void => {
    pos.push(x, y, z);
    const wv = weightFor(y);
    joints.push(wv[0], wv[1], wv[2], wv[3]);
    weights.push(wv[4], wv[5], wv[6], wv[7]);
    const chest = y > 0.3 && y < 0.72 ? 0.35 : 0;
    puff.push(x * chest, 0, z * chest);
  };
  for (const [y, r] of rings) for (let s = 0; s < SEG; s++) pushVertex(Math.sin((s / SEG) * Math.PI * 2) * r, y, Math.cos((s / SEG) * Math.PI * 2) * r);
  const bottom = pos.length / 3;
  pushVertex(0, 0, 0);
  const top = pos.length / 3;
  pushVertex(0, 1, 0);
  const idx: number[] = [];
  for (let ri = 0; ri + 1 < rings.length; ri++) {
    for (let s = 0; s < SEG; s++) {
      const a = ri * SEG + s;
      const b = ri * SEG + ((s + 1) % SEG);
      const c = (ri + 1) * SEG + s;
      const d = (ri + 1) * SEG + ((s + 1) % SEG);
      // 外法线朝外、从外面看逆时针
      idx.push(a, b, c, b, d, c);
    }
  }
  for (let s = 0; s < SEG; s++) {
    idx.push(bottom, (s + 1) % SEG, s);
    const last = (rings.length - 1) * SEG;
    idx.push(top, last + s, last + ((s + 1) % SEG));
  }

  // —— 尾巴：沿 -Z 的细长盒子，三节骨骼 ——
  const tailPos: number[] = [];
  const tailJ: number[] = [];
  const tailW: number[] = [];
  const tailIdx: number[] = [];
  const zs = [-0.2, -0.31, -0.43, -0.55];
  const h = 0.035;
  zs.forEach((z, i) => {
    for (const [dx, dy] of [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ] as const) {
      tailPos.push(dx, 0.25 + dy, z);
      const j = Math.min(2, Math.max(0, i - 1));
      tailJ.push(3 + j, 0, 0, 0);
      tailW.push(1, 0, 0, 0);
    }
  });
  for (let i = 0; i + 1 < zs.length; i++) {
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      const c = (i + 1) * 4 + k;
      const d = (i + 1) * 4 + ((k + 1) % 4);
      tailIdx.push(a, c, b, b, c, d);
    }
  }

  // —— 眼睛：两个朝 +Z 的小方片 ——
  const quadPos = (cx: number): number[] => [cx - 0.03, -0.03, 0, cx + 0.03, -0.03, 0, cx + 0.03, 0.03, 0, cx - 0.03, 0.03, 0];
  const eyePos = [...quadPos(-0.09), ...quadPos(0.09)];
  const eyeUv = [0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0];
  const eyeIdx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];

  const A = (data: number[], type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR', ctor: 'f' | 'u16' | 'u32' = 'f', minMax = false): number => {
    const arr = ctor === 'f' ? Float32Array.from(data) : ctor === 'u16' ? Uint16Array.from(data) : Uint32Array.from(data);
    return w.addAccessor(arr, { type, minMax, target: type === 'SCALAR' && ctor !== 'f' ? 34963 : undefined });
  };
  const bodyPrim = {
    attributes: { POSITION: A(pos, 'VEC3', 'f', true), JOINTS_0: A(joints, 'VEC4', 'u16'), WEIGHTS_0: A(weights, 'VEC4') },
    indices: A(idx, 'SCALAR', 'u16'),
    material: 0,
    targets: [{ POSITION: A(puff, 'VEC3', 'f', true) }],
  };
  const tailPrim = {
    attributes: { POSITION: A(tailPos, 'VEC3', 'f', true), JOINTS_0: A(tailJ, 'VEC4', 'u16'), WEIGHTS_0: A(tailW, 'VEC4') },
    indices: A(tailIdx, 'SCALAR', 'u32'),
    material: 1,
    targets: [{ POSITION: A(new Array<number>(tailPos.length).fill(0), 'VEC3', 'f', true) }],
  };
  const eyePrim = (material: number): Record<string, unknown> => ({
    attributes: { POSITION: A(eyePos, 'VEC3', 'f', true), TEXCOORD_0: A(eyeUv, 'VEC2') },
    indices: A(eyeIdx, 'SCALAR', 'u16'),
    material,
  });

  // 逆绑定矩阵：纯平移的逆
  const ibm: number[] = [];
  for (const j of ['hips', 'chest', 'head', 'tail0', 'tail1', 'tail2'] as const) {
    const g = GLOBAL[j];
    ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -g[0], -g[1], -g[2], 1);
  }
  const ibmAcc = w.addAccessor(Float32Array.from(ibm), { type: 'MAT4' });

  // —— 动画 ——
  const animations: Array<Record<string, unknown>> = [];
  const channel = (node: number, path: string, times: number[], values: number[], type: 'VEC3' | 'VEC4' | 'SCALAR', interpolation = 'LINEAR'): { sampler: Record<string, unknown>; target: Record<string, unknown> } => ({
    sampler: { input: A(times, 'SCALAR', 'f', true), output: A(values, type), interpolation },
    target: { node, path },
  });
  const anim = (name: string, chans: ReadonlyArray<ReturnType<typeof channel>>): void => {
    animations.push({ name, samplers: chans.map((c) => c.sampler), channels: chans.map((c, i) => ({ sampler: i, target: c.target })) });
  };
  anim('idle', [channel(PLACEHOLDER_NODES.chest, 'translation', [0, 1, 2], [0, 0.25, 0, 0, 0.27, 0, 0, 0.25, 0], 'VEC3')]);
  anim('walk', [channel(PLACEHOLDER_NODES.hips, 'rotation', [0, 0.25, 0.5, 0.75, 1], [...quatZ(0), ...quatZ(0.12), ...quatZ(0), ...quatZ(-0.12), ...quatZ(0)], 'VEC4')]);
  anim('run', [channel(PLACEHOLDER_NODES.hips, 'rotation', [0, 0.15, 0.3, 0.45, 0.6], [...quatZ(0), ...quatZ(0.2), ...quatZ(0), ...quatZ(-0.2), ...quatZ(0)], 'VEC4')]);
  anim('jump', [channel(PLACEHOLDER_NODES.hips, 'translation', [0, 0.2, 0.4], [0, 0.35, 0, 0, 0.42, 0, 0, 0.35, 0], 'VEC3')]);
  anim('sleep', [channel(PLACEHOLDER_NODES.chest, 'scale', [0, 1.5, 3], [1, 1, 1, 1.06, 1.04, 1.06, 1, 1, 1], 'VEC3'), channel(PLACEHOLDER_NODES.body, 'weights', [0, 1.5, 3], [0, 0.4, 0], 'SCALAR')]);
  // 三次样条：每个关键帧 [入切线, 值, 出切线]
  anim('wave', [
    channel(
      PLACEHOLDER_NODES.head,
      'rotation',
      [0, 0.5, 1],
      [0, 0, 0, 0, ...quatY(0), 0, 0, 0, 0, 0, 0, 0, 0, ...quatY(0.5), 0, 0, 0, 0, 0, 0, 0, 0, ...quatY(0), 0, 0, 0, 0],
      'VEC4',
      'CUBICSPLINE',
    ),
  ]);
  anim('dizzy', [channel(PLACEHOLDER_NODES.head, 'rotation', [0, 0.3, 0.6], [...quatZ(0.2), ...quatZ(-0.2), ...quatZ(0.2)], 'VEC4', 'STEP')]);
  anim('pose', [channel(PLACEHOLDER_NODES.hips, 'translation', [0], [0, 0.35, 0], 'VEC3')]);

  const durations: Readonly<Record<string, number>> = { idle: 2, walk: 1, run: 0.6, jump: 0.4, sleep: 3, wave: 1, dizzy: 0.6, pose: 0 };
  const markersOk = new Set<string>(character.markers);
  const clips: Record<string, Record<string, unknown>> = {};
  for (const pose of character.poses) {
    const [animation, loop] = POSE_ANIMATION[pose] ?? ['idle', true];
    const d = durations[animation] ?? 1;
    const marks = (POSE_MARKERS[pose] ?? []).filter(([mk]) => markersOk.has(mk)).map(([marker, u]) => ({ marker, at: u * d }));
    clips[pose] = { animation, ...(loop ? {} : { loop: false }), ...(marks.length > 0 ? { markers: marks } : {}) };
  }
  const expressions: Record<string, unknown> = {};
  for (const e of character.expressions) {
    const face = EXPRESSION_FACES[e];
    if (face) expressions[e] = face;
  }

  let extras: Record<string, unknown> = {
    version: 1,
    heightUnits: 1,
    clips,
    expressions,
    blink: { hide: ['eyes'] },
    gaze: { node: 'head' },
    chains: [{ id: 'tail', bones: ['tail0', 'tail1', 'tail2'] }],
  };
  if (opts.extras) extras = opts.extras(extras);

  const images: Array<Record<string, unknown>> = [];
  const textures: Array<Record<string, unknown>> = [];
  const eyeMaterial: Record<string, unknown> = { name: 'eye', pbrMetallicRoughness: { baseColorFactor: [0.08, 0.08, 0.1, 1] } };
  if (opts.texture) {
    images.push({ bufferView: w.addBytes(opts.texture), mimeType: 'image/png' });
    textures.push({ source: 0 });
    eyeMaterial['pbrMetallicRoughness'] = { baseColorFactor: [1, 1, 1, 1], baseColorTexture: { index: 0 } };
  }

  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'pawge-test' },
    scene: 0,
    scenes: [{ nodes: [PLACEHOLDER_NODES.root, PLACEHOLDER_NODES.body], extras: { pawge: extras } }],
    nodes: [
      { name: 'Armature', children: [PLACEHOLDER_NODES.hips] },
      { name: 'hips', translation: [...GLOBAL.hips], children: [PLACEHOLDER_NODES.chest, PLACEHOLDER_NODES.tail0] },
      { name: 'chest', translation: [0, 0.25, 0], children: [PLACEHOLDER_NODES.head] },
      { name: 'head', translation: [0, 0.15, 0], children: [PLACEHOLDER_NODES.eyes, PLACEHOLDER_NODES.eyesHappy] },
      { name: 'body', mesh: 0, skin: 0 },
      { name: 'tail0', translation: [0, -0.1, -0.25], children: [PLACEHOLDER_NODES.tail1] },
      { name: 'tail1', translation: [0, 0, -0.12], children: [PLACEHOLDER_NODES.tail2] },
      { name: 'tail2', translation: [0, 0, -0.12] },
      { name: 'eyes', mesh: 1, translation: [0, 0.07, 0.27] },
      { name: 'eyesHappy', mesh: 2, translation: [0, 0.07, 0.27] },
    ],
    meshes: [
      { name: 'body', primitives: [bodyPrim, tailPrim], weights: [0], extras: { targetNames: ['puff'] } },
      { name: 'eyes', primitives: [eyePrim(2)] },
      { name: 'eyesHappy', primitives: [eyePrim(3)] },
    ],
    skins: [{ joints: [PLACEHOLDER_NODES.hips, PLACEHOLDER_NODES.chest, PLACEHOLDER_NODES.head, PLACEHOLDER_NODES.tail0, PLACEHOLDER_NODES.tail1, PLACEHOLDER_NODES.tail2], inverseBindMatrices: ibmAcc }],
    materials: [
      { name: 'body', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] }, extras: { pawgeToken: 'base' } },
      { name: 'tail', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] }, extras: { pawgeToken: 'accent' } },
      eyeMaterial,
      { name: 'eyeHappy', pbrMetallicRoughness: { baseColorFactor: [0.5, 0.1, 0.15, 1] } },
      { name: 'eyeSleepy', pbrMetallicRoughness: { baseColorFactor: [0.45, 0.45, 0.5, 1] } },
    ],
    animations,
  };
  const accessory = new Set(opts.accessoryMaterials ?? []);
  if (accessory.size > 0)
    json['materials'] = (json['materials'] as Array<Record<string, unknown>>).map((m) => (accessory.has(String(m['name'])) ? { ...m, extras: { ...(m['extras'] as object | undefined), pawgeAccessory: true } } : m));
  if (images.length > 0) {
    json['images'] = images;
    json['textures'] = textures;
  }
  return w.build(json);
}
