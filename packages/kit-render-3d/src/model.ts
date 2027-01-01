/**
 * ToonModel：从 .glb 构建的不可变运行时模型（蓝图 8.2）。
 * 同一只宠物的多个实例共享一个 ToonModel，每个 ToonGltfPuppet 只持有自己的姿态缓冲与 GPU 资源。
 *
 * Pawge 约定（写在 glTF 场景或根对象的 extras.pawge 里，Blender 的“自定义属性”可直接导出）：
 * - 模型单位任意；脚底中心在原点，+Y 朝上，正面朝 +Z（glTF 约定）。
 * - clips 把标准姿态映射到动画名；标记时间为片段内秒数。
 * - 材质 extras.pawgeToken ∈ base / accent / outline / shade：按色板令牌取色，参与拟态变色；无令牌的材质是固定色（眼睛、嘴）。
 * - 材质 extras.pawgeAccessory = true：配饰（回形针、天线等细长外挂），只计入绘制包围盒，碰撞框与站立高度只算躯体。
 */
import type { ContactMarker } from '@pawge/contracts';
import { GlbError, imageBytes, parseGlb, readAccessor, readIndices, type Glb, type GltfJson } from './glb.js';
import { fromTRS, mat4, mul, transformDir, transformPoint, type Mat4 } from './math.js';

export type PaletteTokenName = 'base' | 'accent' | 'outline' | 'shade';
const TOKENS = new Set<string>(['base', 'accent', 'outline', 'shade']);

/** 表情（或眨眼）的外观改动：形态键权重、显隐节点、材质替换 */
export interface ToonFaceSpec {
  /** 形态键名（mesh.extras.targetNames）→ 权重；所有含该形态键的网格同时生效 */
  readonly morphs?: Readonly<Record<string, number>>;
  /** 激活时显示的节点名（这些节点默认隐藏，用于贴图 / 部件切换式表情） */
  readonly show?: ReadonlyArray<string>;
  /** 激活时隐藏的节点名 */
  readonly hide?: ReadonlyArray<string>;
  /** 材质名 → 替换材质名（贴图切换式表情） */
  readonly materials?: Readonly<Record<string, string>>;
  /** 节点名 → 叠加在动画上的转动：[点头, 转头, 歪头]，角度，绕节点自己的位置、按模型的轴（+X / +Y / +Z）转。耳朵、下巴、舌头和头用它做表情 */
  readonly bones?: Readonly<Record<string, readonly [number, number, number]>>;
  /** 来回摆（摇尾巴）：每秒 hz 下，各节点摆到 [点头, 转头, 歪头] 这么多度，后一个比前一个慢一点 */
  readonly sway?: { readonly hz: number; readonly bones: Readonly<Record<string, readonly [number, number, number]>> };
  /** 激活时循环播放的动画名：只盖住它自己驱动的节点（张着嘴喘气、摇尾巴），其余照旧跟着姿态走 */
  readonly animation?: string;
}

export interface ToonClipSpec {
  readonly animation: string;
  /** 默认 true */
  readonly loop?: boolean;
  /** time：按时间推进；gait：片段时间 = 步态相位 × 时长（walk / run 默认 gait） */
  readonly drive?: 'time' | 'gait';
  readonly speed?: number;
  /** 换到这个姿态时交叉淡化多久（秒），默认 POSE_MIX_SEC */
  readonly mixSec?: number;
  /** 这个姿态里头跟着视线转多少，0 – 1，默认 1（睡着、舔、刨土时给 0） */
  readonly look?: number;
  /** 进入这个姿态前先演一遍的过场（坐下、躺下）；after 列出从哪些姿态过来才演，不给就是从别的任何姿态 */
  readonly enter?: { readonly animation: string; readonly after?: ReadonlyArray<string> };
  /** 离开这个姿态时先演一遍的过场（站起来）；before 列出换到哪些姿态才演，别的（被拎起来、跳）直接换 */
  readonly leave?: { readonly animation: string; readonly before: ReadonlyArray<string> };
  readonly markers?: ReadonlyArray<{ readonly at: number; readonly marker: ContactMarker }>;
}

export interface ToonChainSpec {
  readonly id: string;
  /** 从根到尖端的骨骼节点名，至少 2 个：第 i 节是 bones[i] → bones[i + 1] */
  readonly bones: ReadonlyArray<string>;
  readonly stiffness?: number;
  readonly damping?: number;
  readonly gravityScale?: number;
  readonly maxBendRad?: number;
  readonly restAngleRad?: number;
}

/** extras.pawge 第 1 版 */
export interface PawgeGltfExtrasV1 {
  readonly version: 1;
  /** 站立高度（模型单位）：映射到 CharacterSpec.heightPx × viewport.scale */
  readonly heightUnits: number;
  /** 正面朝向修正（弧度，绕 +Y），默认 0 */
  readonly forwardYaw?: number;
  /**
   * 侧转幅度（0, 1]：完全侧转（turn = ±1）时的偏航为 ±π/2 × turnYawScale，默认 1。
   * 扁平角色（纸片、卡牌）侧面几乎看不见，取 0.3 左右保持 3/4 视角；翻面等动作照常用动画转到任意角度。
   */
  readonly turnYawScale?: number;
  readonly clips: Readonly<Record<string, ToonClipSpec>>;
  readonly expressions?: Readonly<Record<string, ToonFaceSpec>>;
  /** 闭眼时叠加的外观（眨眼节奏由大脑的 blinkMode 决定） */
  readonly blink?: ToonFaceSpec;
  /**
   * 视线：node 按注视方向偏航 / 俯仰，跟得快（眼睛或头）。
   * head：另有一个节点慢慢跟上，只跟真的注视目标，不跟随机扫视；眼珠先到、头后到，不会整个头忽然一扭
   */
  readonly gaze?: { readonly node: string; readonly maxYawRad?: number; readonly maxPitchRad?: number; readonly head?: { readonly node: string; readonly maxYawRad: number; readonly maxPitchRad: number } };
  /** 转身的起步也柔和（临界阻尼，Hz）；默认不用，按固定时间常数趋近 */
  readonly turnSoftHz?: number;
  /**
   * 镜头：默认视线与地面齐平。四条腿的长身子会被自己的胸口挡住脸，给 above 就像从略高处看：前面的部位画低一点，
   * 贴地的部位（脚）仍在地面线上。distance 是默认镜头距离的倍数，越大透视越弱
   */
  readonly view?: { readonly distance: number; readonly above: number };
  /** 描边的做法：'hull'（默认）背面外扩；'silhouette' 沿整个剪影描一圈，双面与镂空材质也有边 */
  readonly outlineStyle?: 'hull' | 'silhouette';
  /** 描边用的颜色（#rrggbb），默认是角色色板里的 outline。深色的身子站在深色网页上时，给一圈浅边才看得见 */
  readonly outlineColor?: string;
  readonly chains?: ReadonlyArray<ToonChainSpec>;
  /** scale = 1 时的描边宽度（CSS px），默认 1.5 */
  readonly outlineWidthPx?: number;
  /** Toon 色阶数，默认 3；'soft' 不分阶，明暗平滑过渡（贴图里已经画好明暗的模型用） */
  readonly bands?: 2 | 3 | 'soft';
}

export type Interp = 'LINEAR' | 'STEP' | 'CUBICSPLINE';

export interface ModelChannel {
  readonly node: number;
  readonly path: 'translation' | 'rotation' | 'scale' | 'weights';
  readonly times: Float32Array;
  readonly values: Float32Array;
  readonly interp: Interp;
  /** 每个关键帧的分量数（weights 为形态键个数） */
  readonly width: number;
}

export interface ModelAnimation {
  readonly name: string;
  readonly duration: number;
  readonly channels: ReadonlyArray<ModelChannel>;
}

export interface ModelMaterial {
  readonly name: string;
  readonly color: readonly [number, number, number, number];
  readonly token: PaletteTokenName | null;
  readonly texture: number | null; // images 下标
  readonly unlit: boolean;
  readonly doubleSided: boolean;
  readonly blend: boolean;
  /** 镂空（alphaMode: MASK）：不透明度低于它的像素不画；0 为不镂空 */
  readonly cutoff: number;
  /** 配饰材质（extras.pawgeAccessory = true，如回形针、天线）：只计入绘制包围盒，不计入碰撞框 */
  readonly accessory: boolean;
}

export interface ModelPrimitive {
  /** 承载网格的节点 */
  readonly node: number;
  readonly mesh: number;
  readonly skin: number | null;
  readonly vertexCount: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** 同位置顶点平均后的平滑法线：背面外扩描边用，硬边不开裂 */
  readonly smoothNormals: Float32Array;
  readonly uvs: Float32Array | null;
  readonly joints: Uint16Array | null;
  readonly weights: Float32Array | null;
  readonly indices: Uint32Array;
  readonly targets: ReadonlyArray<{ readonly position: Float32Array | null; readonly normal: Float32Array | null }>;
  readonly targetNames: ReadonlyArray<string>;
  readonly material: number;
  /** 顶点是否主要由物理链骨骼驱动（不计入碰撞盒） */
  readonly chainVertex: Uint8Array;
}

export interface ModelSkin {
  readonly joints: ReadonlyArray<number>;
  readonly inverseBind: ReadonlyArray<Mat4>;
}

export interface ToonModel {
  readonly extras: PawgeGltfExtrasV1;
  readonly nodeCount: number;
  readonly names: ReadonlyArray<string>;
  readonly nodeByName: ReadonlyMap<string, number>;
  readonly parent: Int32Array;
  /** 拓扑序（父节点先于子节点） */
  readonly order: Int32Array;
  readonly restT: ReadonlyArray<Float32Array>;
  readonly restR: ReadonlyArray<Float32Array>;
  readonly restS: ReadonlyArray<Float32Array>;
  /** 节点的子树（含自身，按拓扑序） */
  readonly subtree: ReadonlyArray<Int32Array>;
  readonly meshDefaultWeights: ReadonlyArray<Float32Array>;
  readonly primitives: ReadonlyArray<ModelPrimitive>;
  readonly skins: ReadonlyArray<ModelSkin>;
  readonly animations: ReadonlyMap<string, ModelAnimation>;
  readonly materials: ReadonlyArray<ModelMaterial>;
  readonly materialByName: ReadonlyMap<string, number>;
  readonly images: ReadonlyArray<{ readonly bytes: Uint8Array; readonly mimeType: string }>;
  /** 物理链骨骼（节点下标） */
  readonly chainNodes: ReadonlySet<number>;
  /** 默认隐藏的节点（被某个表情的 show 引用） */
  readonly defaultHidden: ReadonlySet<number>;
  /** 静止姿态的半径（模型单位，围绕身高中点），用于深度范围 */
  readonly radius: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function findExtras(json: GltfJson): unknown {
  const scene = json.scenes?.[json.scene ?? 0];
  return scene?.extras?.['pawge'] ?? json.extras?.['pawge'];
}

function toFace(raw: unknown, where: string, problems: string[]): void {
  if (!isRecord(raw)) {
    problems.push(`${where} 必须是对象`);
    return;
  }
  for (const key of ['show', 'hide'] as const) {
    const v = raw[key];
    if (v !== undefined && (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))) problems.push(`${where}.${key} 必须是节点名数组`);
  }
  if (raw['animation'] !== undefined && typeof raw['animation'] !== 'string') problems.push(`${where}.animation 必须是动画名`);
  const turns = (bones: unknown, at: string): void => {
    if (!isRecord(bones)) problems.push(`${at} 必须是对象`);
    else for (const [b, v] of Object.entries(bones)) if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) problems.push(`${at}.${b} 必须是 [点头, 转头, 歪头] 三个角度`);
  };
  if (raw['bones'] !== undefined) turns(raw['bones'], `${where}.bones`);
  const sway = raw['sway'];
  if (sway !== undefined) {
    if (!isRecord(sway) || typeof sway['hz'] !== 'number' || !(sway['hz'] > 0)) problems.push(`${where}.sway 需要 { hz, bones }`);
    else turns(sway['bones'], `${where}.sway.bones`);
  }
  for (const key of ['morphs', 'materials'] as const) {
    const v = raw[key];
    if (v !== undefined && !isRecord(v)) problems.push(`${where}.${key} 必须是对象`);
  }
}

/** 校验 extras.pawge 的结构（与模型交叉校验见 buildModel） */
export function validatePawgeExtras(raw: unknown): { readonly extras: PawgeGltfExtrasV1 | null; readonly problems: ReadonlyArray<string> } {
  const problems: string[] = [];
  if (!isRecord(raw)) return { extras: null, problems: ['缺少 extras.pawge（写在场景或根对象的 extras 上）'] };
  if (raw['version'] !== 1) problems.push(`extras.pawge.version 必须是 1，实际 ${JSON.stringify(raw['version'])}`);
  const h = raw['heightUnits'];
  if (typeof h !== 'number' || !(h > 0) || !Number.isFinite(h)) problems.push('extras.pawge.heightUnits 必须是正数');
  const clips = raw['clips'];
  if (!isRecord(clips) || Object.keys(clips).length === 0) problems.push('extras.pawge.clips 必须是非空对象（姿态 → 动画）');
  else {
    for (const [pose, c] of Object.entries(clips)) {
      if (!isRecord(c) || typeof c['animation'] !== 'string') {
        problems.push(`clips.${pose}.animation 必须是动画名`);
        continue;
      }
      if (c['drive'] !== undefined && c['drive'] !== 'time' && c['drive'] !== 'gait') problems.push(`clips.${pose}.drive 只能是 time / gait`);
      const mix = c['mixSec'];
      if (mix !== undefined && (typeof mix !== 'number' || !(mix > 0))) problems.push(`clips.${pose}.mixSec 必须是正数`);
      const look = c['look'];
      if (look !== undefined && (typeof look !== 'number' || !(look >= 0) || look > 1)) problems.push(`clips.${pose}.look 必须在 [0, 1] 之间`);
      const list = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');
      const enter = c['enter'];
      if (enter !== undefined && (!isRecord(enter) || typeof enter['animation'] !== 'string' || (enter['after'] !== undefined && !list(enter['after'])))) problems.push(`clips.${pose}.enter 需要 { animation, after? }`);
      const leave = c['leave'];
      if (leave !== undefined && (!isRecord(leave) || typeof leave['animation'] !== 'string' || !list(leave['before']))) problems.push(`clips.${pose}.leave 需要 { animation, before }`);
      const markers = c['markers'];
      if (markers !== undefined) {
        if (!Array.isArray(markers)) problems.push(`clips.${pose}.markers 必须是数组`);
        else
          markers.forEach((m: unknown, i) => {
            if (!isRecord(m) || typeof m['at'] !== 'number' || typeof m['marker'] !== 'string') problems.push(`clips.${pose}.markers[${String(i)}] 需要 { at, marker }`);
          });
      }
    }
  }
  const expressions = raw['expressions'];
  if (expressions !== undefined) {
    if (!isRecord(expressions)) problems.push('extras.pawge.expressions 必须是对象');
    else for (const [k, v] of Object.entries(expressions)) toFace(v, `expressions.${k}`, problems);
  }
  if (raw['blink'] !== undefined) toFace(raw['blink'], 'blink', problems);
  const gaze = raw['gaze'];
  if (gaze !== undefined && (!isRecord(gaze) || typeof gaze['node'] !== 'string')) problems.push('extras.pawge.gaze.node 必须是节点名');
  const head = isRecord(gaze) ? gaze['head'] : undefined;
  if (head !== undefined && (!isRecord(head) || typeof head['node'] !== 'string' || typeof head['maxYawRad'] !== 'number' || typeof head['maxPitchRad'] !== 'number')) problems.push('extras.pawge.gaze.head 需要 { node, maxYawRad, maxPitchRad }');
  const view = raw['view'];
  if (view !== undefined && (!isRecord(view) || typeof view['distance'] !== 'number' || !(view['distance'] >= 1) || typeof view['above'] !== 'number')) problems.push('extras.pawge.view 需要 { distance ≥ 1, above }');
  const soft = raw['turnSoftHz'];
  if (soft !== undefined && (typeof soft !== 'number' || !(soft > 0))) problems.push('extras.pawge.turnSoftHz 必须是正数');
  const edge = raw['outlineColor'];
  if (edge !== undefined && (typeof edge !== 'string' || !/^#[0-9a-f]{6}$/i.test(edge))) problems.push('extras.pawge.outlineColor 必须是 #rrggbb');
  const style = raw['outlineStyle'];
  if (style !== undefined && style !== 'hull' && style !== 'silhouette') problems.push("extras.pawge.outlineStyle 只能是 'hull' / 'silhouette'");
  const chains = raw['chains'];
  if (chains !== undefined) {
    if (!Array.isArray(chains)) problems.push('extras.pawge.chains 必须是数组');
    else
      chains.forEach((c: unknown, i) => {
        if (!isRecord(c) || typeof c['id'] !== 'string' || !Array.isArray(c['bones']) || c['bones'].length < 2) problems.push(`chains[${String(i)}] 需要 id 与至少 2 个 bones`);
      });
  }
  const tys = raw['turnYawScale'];
  if (tys !== undefined && (typeof tys !== 'number' || !(tys > 0) || tys > 1)) problems.push('extras.pawge.turnYawScale 必须在 (0, 1] 之间');
  const bands = raw['bands'];
  if (bands !== undefined && bands !== 2 && bands !== 3 && bands !== 'soft') problems.push("extras.pawge.bands 只能是 2、3 或 'soft'");
  return { extras: problems.length === 0 ? (raw as unknown as PawgeGltfExtrasV1) : null, problems };
}

export class ToonModelError extends Error {
  override readonly name = 'ToonModelError';
  readonly problems: ReadonlyArray<string>;
  constructor(problems: ReadonlyArray<string>) {
    super(`ToonModel 无效：\n- ${problems.join('\n- ')}`);
    this.problems = problems;
  }
}

/** 从 .glb 字节构建运行时模型；结构问题汇总后一次性抛出 ToonModelError */
export function loadToonModel(data: ArrayBuffer | Uint8Array): ToonModel {
  let glb: Glb;
  try {
    glb = parseGlb(data);
  } catch (e) {
    if (e instanceof GlbError) throw new ToonModelError([e.message]);
    throw e;
  }
  return buildModel(glb);
}

const PATHS = new Set<string>(['translation', 'rotation', 'scale', 'weights']);

function buildModel(glb: Glb): ToonModel {
  const json = glb.json;
  const checked = validatePawgeExtras(findExtras(json));
  const extras = checked.extras;
  if (!extras) throw new ToonModelError(checked.problems);
  const problems: string[] = [];

  const nodes = json.nodes ?? [];
  const n = nodes.length;
  const names = nodes.map((nd, i) => nd.name ?? `node${String(i)}`);
  const nodeByName = new Map<string, number>();
  names.forEach((nm, i) => {
    if (!nodeByName.has(nm)) nodeByName.set(nm, i);
  });
  const parent = new Int32Array(n).fill(-1);
  nodes.forEach((nd, i) => {
    for (const c of nd.children ?? []) {
      if (c < 0 || c >= n || (parent[c] ?? -1) !== -1) problems.push(`nodes[${String(i)}].children 非法或节点有多个父节点`);
      else parent[c] = i;
    }
  });
  // 拓扑序
  const order: number[] = [];
  const visit = (i: number, depth: number): void => {
    if (depth > n) {
      problems.push('节点层级存在环');
      return;
    }
    order.push(i);
    for (const c of nodes[i]?.children ?? []) visit(c, depth + 1);
  };
  for (let i = 0; i < n; i++) if (parent[i] === -1) visit(i, 0);

  const restT: Float32Array[] = [];
  const restR: Float32Array[] = [];
  const restS: Float32Array[] = [];
  for (const nd of nodes) {
    if (nd.matrix) {
      const { t, r, s } = decompose(nd.matrix);
      restT.push(t);
      restR.push(r);
      restS.push(s);
    } else {
      restT.push(Float32Array.from(nd.translation ?? [0, 0, 0]));
      restR.push(Float32Array.from(nd.rotation ?? [0, 0, 0, 1]));
      restS.push(Float32Array.from(nd.scale ?? [1, 1, 1]));
    }
  }

  const subtree: Int32Array[] = [];
  for (let i = 0; i < n; i++) {
    const list: number[] = [];
    const walk = (k: number): void => {
      list.push(k);
      for (const c of nodes[k]?.children ?? []) walk(c);
    };
    if (order.length === n) walk(i);
    subtree.push(Int32Array.from(list));
  }

  // 材质
  const materials: ModelMaterial[] = (json.materials ?? []).map((m, i) => {
    const tokenRaw = m.extras?.['pawgeToken'];
    const token = typeof tokenRaw === 'string' && TOKENS.has(tokenRaw) ? (tokenRaw as PaletteTokenName) : null;
    if (tokenRaw !== undefined && token === null) problems.push(`materials[${String(i)}].extras.pawgeToken 只能是 base / accent / outline / shade`);
    const f = m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
    const texIndex = m.pbrMetallicRoughness?.baseColorTexture?.index;
    const texture = texIndex === undefined ? null : (json.textures?.[texIndex]?.source ?? null);
    return {
      name: m.name ?? `material${String(i)}`,
      color: [f[0] ?? 1, f[1] ?? 1, f[2] ?? 1, f[3] ?? 1],
      token,
      texture,
      unlit: (m as { readonly extensions?: Readonly<Record<string, unknown>> }).extensions?.['KHR_materials_unlit'] !== undefined,
      doubleSided: m.doubleSided === true,
      blend: m.alphaMode === 'BLEND',
      cutoff: m.alphaMode === 'MASK' ? (m.alphaCutoff ?? 0.5) : 0,
      accessory: m.extras?.['pawgeAccessory'] === true,
    };
  });
  const defaultMaterial = materials.length;
  materials.push({ name: '(default)', color: [0.8, 0.8, 0.8, 1], token: 'base', texture: null, unlit: false, doubleSided: false, blend: false, cutoff: 0, accessory: false });
  const materialByName = new Map<string, number>();
  materials.forEach((m, i) => {
    if (!materialByName.has(m.name)) materialByName.set(m.name, i);
  });

  const images = (json.images ?? []).map((_, i) => imageBytes(glb, i));

  // 蒙皮
  const skins: ModelSkin[] = (json.skins ?? []).map((s, i) => {
    const ibm: Mat4[] = [];
    if (s.inverseBindMatrices !== undefined) {
      const a = readAccessor(glb, s.inverseBindMatrices);
      if (a.components !== 16 || a.count !== s.joints.length) problems.push(`skins[${String(i)}].inverseBindMatrices 数量与 joints 不符`);
      for (let j = 0; j < s.joints.length; j++) ibm.push(Float32Array.from(a.data.subarray(j * 16, j * 16 + 16)));
    } else for (let j = 0; j < s.joints.length; j++) ibm.push(mat4());
    for (const j of s.joints) if (j < 0 || j >= n) problems.push(`skins[${String(i)}] 关节越界`);
    return { joints: s.joints, inverseBind: ibm };
  });

  // 物理链骨骼
  const chainNodes = new Set<number>();
  for (const c of extras.chains ?? []) {
    c.bones.forEach((b, i) => {
      const idx = nodeByName.get(b);
      if (idx === undefined) problems.push(`chains.${c.id} 的骨骼 "${b}" 不存在`);
      else if (i < c.bones.length - 1) chainNodes.add(idx);
    });
    for (let i = 1; i < c.bones.length; i++) {
      const a = nodeByName.get(c.bones[i - 1] ?? '');
      const b = nodeByName.get(c.bones[i] ?? '');
      if (a !== undefined && b !== undefined && parent[b] !== a) problems.push(`chains.${c.id}：${c.bones[i] ?? ''} 必须是 ${c.bones[i - 1] ?? ''} 的子节点`);
    }
  }
  // 链节下游（尖端子树）也算链
  const chainSet = new Set<number>();
  for (const c of chainNodes) for (const k of subtree[c] ?? []) chainSet.add(k);

  // 网格图元
  const meshDefaultWeights: Float32Array[] = (json.meshes ?? []).map((m) => Float32Array.from(m.weights ?? []));
  const primitives: ModelPrimitive[] = [];
  nodes.forEach((nd, nodeIndex) => {
    if (nd.mesh === undefined) return;
    const mesh = json.meshes?.[nd.mesh];
    if (!mesh) {
      problems.push(`nodes[${String(nodeIndex)}].mesh 越界`);
      return;
    }
    const skinIndex = nd.skin ?? null;
    if (skinIndex !== null && !skins[skinIndex]) {
      problems.push(`nodes[${String(nodeIndex)}].skin 越界`);
      return;
    }
    mesh.primitives.forEach((p, pi) => {
      const where = `meshes[${String(nd.mesh)}].primitives[${String(pi)}]`;
      if ((p.mode ?? 4) !== 4) {
        problems.push(`${where} 只支持三角形（mode 4）`);
        return;
      }
      const posAcc = p.attributes['POSITION'];
      if (posAcc === undefined) {
        problems.push(`${where} 缺少 POSITION`);
        return;
      }
      const pos = readAccessor(glb, posAcc);
      const count = pos.count;
      const normals = p.attributes['NORMAL'] !== undefined ? readAccessor(glb, p.attributes['NORMAL']).data : null;
      const uvAcc = p.attributes['TEXCOORD_0'];
      const uvs = uvAcc !== undefined ? readAccessor(glb, uvAcc).data : null;
      let joints: Uint16Array | null = null;
      let weights: Float32Array | null = null;
      if (skinIndex !== null) {
        const ja = p.attributes['JOINTS_0'];
        const wa = p.attributes['WEIGHTS_0'];
        if (ja === undefined || wa === undefined) problems.push(`${where} 在蒙皮节点上但缺少 JOINTS_0 / WEIGHTS_0`);
        else {
          joints = Uint16Array.from(readAccessor(glb, ja).data);
          weights = readAccessor(glb, wa).data;
          for (let v = 0; v < count; v++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) sum += weights[v * 4 + k] ?? 0;
            if (sum > 0) for (let k = 0; k < 4; k++) weights[v * 4 + k] = (weights[v * 4 + k] ?? 0) / sum;
          }
        }
      }
      const indices = p.indices !== undefined ? readIndices(glb, p.indices) : Uint32Array.from({ length: count }, (_, i) => i);
      for (const ix of indices) {
        if (ix >= count) {
          problems.push(`${where} 索引越界`);
          return;
        }
      }
      const nrm = normals ?? computeNormals(pos.data, indices);
      const targets = (p.targets ?? []).map((t) => ({
        position: t['POSITION'] !== undefined ? readAccessor(glb, t['POSITION']).data : null,
        normal: t['NORMAL'] !== undefined ? readAccessor(glb, t['NORMAL']).data : null,
      }));
      const chainVertex = new Uint8Array(count);
      const skin = skinIndex === null ? null : skins[skinIndex];
      if (skin && joints && weights) {
        for (let v = 0; v < count; v++) {
          let w = 0;
          for (let k = 0; k < 4; k++) if (chainSet.has(skin.joints[joints[v * 4 + k] ?? 0] ?? -1)) w += weights[v * 4 + k] ?? 0;
          chainVertex[v] = w > 0.5 ? 1 : 0;
        }
      } else if (chainSet.has(nodeIndex)) chainVertex.fill(1);
      primitives.push({
        node: nodeIndex,
        mesh: nd.mesh ?? 0,
        skin: skinIndex,
        vertexCount: count,
        positions: pos.data,
        normals: nrm,
        smoothNormals: smoothNormals(pos.data, nrm),
        uvs,
        joints,
        weights,
        indices,
        targets,
        targetNames: mesh.extras?.targetNames ?? [],
        material: p.material ?? defaultMaterial,
        chainVertex,
      });
    });
  });
  if (primitives.length === 0) problems.push('模型没有任何三角网格');

  // 动画
  const animations = new Map<string, ModelAnimation>();
  (json.animations ?? []).forEach((a, ai) => {
    const name = a.name ?? `animation${String(ai)}`;
    let duration = 0;
    const channels: ModelChannel[] = [];
    for (const ch of a.channels) {
      const sampler = a.samplers[ch.sampler];
      if (!sampler || ch.target.node === undefined || !PATHS.has(ch.target.path)) continue;
      const times = readAccessor(glb, sampler.input).data;
      const out = readAccessor(glb, sampler.output);
      const rawInterp = sampler.interpolation ?? 'LINEAR';
      if (rawInterp !== 'LINEAR' && rawInterp !== 'STEP' && rawInterp !== 'CUBICSPLINE') {
        problems.push(`animations.${name} 未知插值 ${rawInterp}`);
        continue;
      }
      const interp: Interp = rawInterp;
      const keys = times.length;
      const perKey = interp === 'CUBICSPLINE' ? 3 : 1;
      const width = keys > 0 ? out.data.length / (keys * perKey) : 0;
      if (!Number.isInteger(width) || width <= 0) {
        problems.push(`animations.${name} 的输出数量与关键帧不符`);
        continue;
      }
      duration = Math.max(duration, times[keys - 1] ?? 0);
      channels.push({ node: ch.target.node, path: ch.target.path as ModelChannel['path'], times, values: out.data, interp, width });
    }
    animations.set(name, { name, duration, channels });
  });

  for (const [pose, c] of Object.entries(extras.clips)) for (const name of [c.animation, c.enter?.animation, c.leave?.animation]) if (name !== undefined && !animations.has(name)) problems.push(`clips.${pose} 引用的动画 "${name}" 不存在`);
  const faceNodes = (face: ToonFaceSpec | undefined, where: string): void => {
    if (face?.animation !== undefined && !animations.has(face.animation)) problems.push(`${where} 引用的动画 "${face.animation}" 不存在`);
    for (const nm of [...(face?.show ?? []), ...(face?.hide ?? []), ...Object.keys(face?.bones ?? {}), ...Object.keys(face?.sway?.bones ?? {})]) if (!nodeByName.has(nm)) problems.push(`${where} 引用的节点 "${nm}" 不存在`);
    for (const [a, b] of Object.entries(face?.materials ?? {})) if (!materialByName.has(a) || !materialByName.has(b)) problems.push(`${where}.materials 引用的材质 "${a}" / "${b}" 不存在`);
  };
  for (const [k, f] of Object.entries(extras.expressions ?? {})) faceNodes(f, `expressions.${k}`);
  faceNodes(extras.blink, 'blink');
  if (extras.gaze && !nodeByName.has(extras.gaze.node)) problems.push(`gaze.node "${extras.gaze.node}" 不存在`);
  if (extras.gaze?.head && !nodeByName.has(extras.gaze.head.node)) problems.push(`gaze.head.node "${extras.gaze.head.node}" 不存在`);
  const defaultHidden = new Set<number>();
  for (const f of [...Object.values(extras.expressions ?? {}), ...(extras.blink ? [extras.blink] : [])]) for (const nm of f.show ?? []) {
    const idx = nodeByName.get(nm);
    if (idx !== undefined) defaultHidden.add(idx);
  }

  if (problems.length > 0) throw new ToonModelError(problems);

  const model: Omit<ToonModel, 'radius'> = {
    extras,
    nodeCount: n,
    names,
    nodeByName,
    parent,
    order: Int32Array.from(order),
    restT,
    restR,
    restS,
    subtree,
    meshDefaultWeights,
    primitives,
    skins,
    animations,
    materials,
    materialByName,
    images,
    chainNodes,
    defaultHidden,
  };
  return { ...model, radius: restRadius(model) };
}

function decompose(m: ReadonlyArray<number>): { t: Float32Array; r: Float32Array; s: Float32Array } {
  const g = (i: number): number => m[i] ?? 0;
  const sx = Math.hypot(g(0), g(1), g(2)) || 1;
  const sy = Math.hypot(g(4), g(5), g(6)) || 1;
  const sz = Math.hypot(g(8), g(9), g(10)) || 1;
  const r00 = g(0) / sx;
  const r10 = g(1) / sx;
  const r20 = g(2) / sx;
  const r01 = g(4) / sy;
  const r11 = g(5) / sy;
  const r21 = g(6) / sy;
  const r02 = g(8) / sz;
  const r12 = g(9) / sz;
  const r22 = g(10) / sz;
  const tr = r00 + r11 + r22;
  let x: number;
  let y: number;
  let z: number;
  let w: number;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = s / 4;
    x = (r21 - r12) / s;
    y = (r02 - r20) / s;
    z = (r10 - r01) / s;
  } else if (r00 > r11 && r00 > r22) {
    const s = Math.sqrt(1 + r00 - r11 - r22) * 2;
    w = (r21 - r12) / s;
    x = s / 4;
    y = (r01 + r10) / s;
    z = (r02 + r20) / s;
  } else if (r11 > r22) {
    const s = Math.sqrt(1 + r11 - r00 - r22) * 2;
    w = (r02 - r20) / s;
    x = (r01 + r10) / s;
    y = s / 4;
    z = (r12 + r21) / s;
  } else {
    const s = Math.sqrt(1 + r22 - r00 - r11) * 2;
    w = (r10 - r01) / s;
    x = (r02 + r20) / s;
    y = (r12 + r21) / s;
    z = s / 4;
  }
  return { t: Float32Array.of(g(12), g(13), g(14)), r: Float32Array.of(x, y, z, w), s: Float32Array.of(sx, sy, sz) };
}

function computeNormals(pos: Float32Array, idx: Uint32Array): Float32Array {
  const out = new Float32Array(pos.length);
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const a = (idx[i] ?? 0) * 3;
    const b = (idx[i + 1] ?? 0) * 3;
    const c = (idx[i + 2] ?? 0) * 3;
    const ux = (pos[b] ?? 0) - (pos[a] ?? 0);
    const uy = (pos[b + 1] ?? 0) - (pos[a + 1] ?? 0);
    const uz = (pos[b + 2] ?? 0) - (pos[a + 2] ?? 0);
    const vx = (pos[c] ?? 0) - (pos[a] ?? 0);
    const vy = (pos[c + 1] ?? 0) - (pos[a + 1] ?? 0);
    const vz = (pos[c + 2] ?? 0) - (pos[a + 2] ?? 0);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      out[k] = (out[k] ?? 0) + nx;
      out[k + 1] = (out[k + 1] ?? 0) + ny;
      out[k + 2] = (out[k + 2] ?? 0) + nz;
    }
  }
  normalize3(out);
  return out;
}

function normalize3(a: Float32Array): void {
  for (let i = 0; i + 2 < a.length; i += 3) {
    const l = Math.hypot(a[i] ?? 0, a[i + 1] ?? 0, a[i + 2] ?? 0) || 1;
    a[i] = (a[i] ?? 0) / l;
    a[i + 1] = (a[i + 1] ?? 0) / l;
    a[i + 2] = (a[i + 2] ?? 0) / l;
  }
}

/** 同一位置（量化到 1e-4）的顶点共享平均法线 */
function smoothNormals(pos: Float32Array, nrm: Float32Array): Float32Array {
  const key = (i: number): string => `${String(Math.round((pos[i] ?? 0) * 1e4))},${String(Math.round((pos[i + 1] ?? 0) * 1e4))},${String(Math.round((pos[i + 2] ?? 0) * 1e4))}`;
  const acc = new Map<string, [number, number, number]>();
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const k = key(i);
    const a = acc.get(k) ?? [0, 0, 0];
    a[0] += nrm[i] ?? 0;
    a[1] += nrm[i + 1] ?? 0;
    a[2] += nrm[i + 2] ?? 0;
    acc.set(k, a);
  }
  const out = new Float32Array(pos.length);
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const a = acc.get(key(i)) ?? [0, 0, 1];
    out[i] = a[0];
    out[i + 1] = a[1];
    out[i + 2] = a[2];
  }
  normalize3(out);
  return out;
}

/** 静止姿态下所有顶点到身高中点的最大距离 */
function restRadius(model: Omit<ToonModel, 'radius'>): number {
  const globals = model.restT.map(() => mat4());
  const local = mat4();
  for (const i of model.order) {
    fromTRS(local, model.restT[i] ?? [0, 0, 0], model.restR[i] ?? [0, 0, 0, 1], model.restS[i] ?? [1, 1, 1]);
    const p = model.parent[i] ?? -1;
    const g = globals[i];
    if (!g) continue;
    if (p >= 0) mul(g, globals[p] ?? mat4(), local);
    else g.set(local);
  }
  const cy = model.extras.heightUnits / 2;
  let r = model.extras.heightUnits / 2;
  const tmp = new Float32Array(3);
  const m = mat4();
  for (const prim of model.primitives) {
    const g = globals[prim.node] ?? mat4();
    for (let v = 0; v < prim.vertexCount; v++) {
      if (prim.skin !== null && prim.joints && prim.weights) {
        // 静止姿态：蒙皮矩阵 = 关节全局 · 逆绑定，权重和为 1 时等价于绑定姿态
        const skin = model.skins[prim.skin];
        const j = prim.joints[v * 4] ?? 0;
        mul(m, globals[skin?.joints[j] ?? 0] ?? mat4(), skin?.inverseBind[j] ?? mat4());
        transformPoint(m, prim.positions[v * 3] ?? 0, prim.positions[v * 3 + 1] ?? 0, prim.positions[v * 3 + 2] ?? 0, tmp);
      } else transformPoint(g, prim.positions[v * 3] ?? 0, prim.positions[v * 3 + 1] ?? 0, prim.positions[v * 3 + 2] ?? 0, tmp);
      r = Math.max(r, Math.hypot(tmp[0] ?? 0, (tmp[1] ?? 0) - cy, tmp[2] ?? 0));
    }
  }
  return r;
}

/** 供测试与 Studio 使用：把方向向量按矩阵变换（不含平移），再归一化 */
export function transformNormal(m: Mat4, x: number, y: number, z: number, out: Float32Array, o: number): void {
  transformDir(m, x, y, z, out, o);
  const l = Math.hypot(out[o] ?? 0, out[o + 1] ?? 0, out[o + 2] ?? 0) || 1;
  out[o] = (out[o] ?? 0) / l;
  out[o + 1] = (out[o + 1] ?? 0) / l;
  out[o + 2] = (out[o + 2] ?? 0) / l;
}

/** 列出模型的结构问题（供 Studio 导入时展示）；合法时返回空数组 */
export function inspectGlb(data: ArrayBuffer | Uint8Array): ReadonlyArray<string> {
  try {
    loadToonModel(data);
    return [];
  } catch (e) {
    if (e instanceof ToonModelError) return e.problems;
    throw e;
  }
}

