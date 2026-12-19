import type { ContactMarker } from '@pawge/contracts';
import type { PaletteToken } from '../../palette.js';
import { flattenPoints, parsePath } from '../path.js';
import { isChainRibbonStyle, type ChainRibbonStyle } from '../ribbon.js';

/**
 * RigPack v1：2D 骨骼绑定资产（蓝图 2.3、8.1 第 2 条）。纯 JSON，可由 Studio 从 SVG 部件绑骨导出。
 * 坐标系：脚底中心为原点，y 向下；长度单位为资产单位，渲染时按 heightUnits → CharacterSpec.heightPx 等比缩放。
 * 角度一律为弧度。角色默认朝右绘制，朝左由后端镜像。
 */
export interface RigPackV1 {
  readonly format: 'pawge-rig';
  readonly version: 1;
  /** 站立高度（资产单位） */
  readonly heightUnits: number;
  /** 父骨骼必须排在子骨骼之前 */
  readonly bones: ReadonlyArray<RigBone>;
  /** 数组顺序即绘制顺序（先画的在下） */
  readonly slots: ReadonlyArray<RigSlot>;
  readonly attachments: Readonly<Record<string, RigAttachment>>;
  /** 键为姿态名 */
  readonly clips: Readonly<Record<string, RigClip>>;
  /** 表情：表情名 → { 插槽 → 附件（null 表示隐藏） } */
  readonly expressions?: Readonly<Record<string, Readonly<Record<string, string | null>>>> | undefined;
  /** 闭眼时替换的插槽附件 */
  readonly blink?: Readonly<Record<string, string | null>> | undefined;
  /** 视线：在角色空间平移这根骨骼（眼珠组），rangeX 为水平、rangeY 为竖直的最大偏移（资产单位） */
  readonly gaze?: { readonly bone: string; readonly rangeX: number; readonly rangeY: number } | undefined;
  readonly chains?: ReadonlyArray<RigChain> | undefined;
  /** 片段交叉淡化时长（秒），默认 0.12 */
  readonly mixSec?: number | undefined;
  /** 是否允许运行时调色板覆盖，默认 true */
  readonly paletteOverride?: boolean | undefined;
}

export interface RigBone {
  readonly id: string;
  readonly parent: string | null;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly length: number;
  readonly scaleX?: number | undefined;
  readonly scaleY?: number | undefined;
}

/** 根空间水平变形：x' = x * sx + dx；clipLeft 存在时裁掉 x' < clipLeft 的部分；hidden 为 true 时整槽不画 */
export interface RigViewTransform {
  readonly sx?: number | undefined;
  readonly dx?: number | undefined;
  readonly clipLeft?: number | undefined;
  readonly hidden?: boolean | undefined;
}

/** 视角档位：front 正面、threeQuarter 四分之三侧、side 正侧（第 2.3 节“多视角手绘切换”） */
export type RigView = 'front' | 'threeQuarter' | 'side';

export interface RigSlot {
  readonly id: string;
  readonly bone: string;
  readonly attachment: string | null;
  /** 多视角附件：转身时按视角档位替换 */
  readonly views?: Readonly<Partial<Record<RigView, string | null>>> | undefined;
  /**
   * 视角变形：转身时在角色根空间对整个插槽做水平压缩与平移（纸片、五官等不必为每个视角重绘附件），
   * 可选按 clipLeft 裁掉远侧（如正侧面只留近侧一只眼）。与 views 可叠加；表情照常生效。
   */
  readonly viewTransform?: Readonly<Partial<Record<RigView, RigViewTransform>>> | undefined;
  /**
   * 配饰槽位（回形针、天线、帽饰等细长外挂）：只计入绘制包围盒，不计入碰撞框，
   * 让碰撞框与站立高度 heightPx 对应躯体本身（蓝图 2.4 第 1 条）。默认 false。
   */
  readonly accessory?: boolean | undefined;
}

/**
 * 附件颜色：色板令牌，或 `#rrggbb` 字面固定色。
 * 字面色只用于不属于角色本色的部件（眼白、金属夹、腮红、口腔等），不参与调色板映射与拟态（蓝图 2.4 第 5 条）。
 */
export type RigColor = PaletteToken | `#${string}`;

interface RigStyle {
  readonly fill?: RigColor | null | undefined;
  readonly stroke?: RigColor | null | undefined;
  /** 描边宽度（资产单位），默认 2 */
  readonly lineWidth?: number | undefined;
  readonly opacity?: number | undefined;
}

/** 刚性矢量附件：路径坐标在所属骨骼的局部空间 */
export interface RigPathAttachment extends RigStyle {
  readonly type: 'path';
  readonly d: string;
}

/** 椭圆简写（骨骼局部空间） */
export interface RigEllipseAttachment extends RigStyle {
  readonly type: 'ellipse';
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
}

/**
 * 蒙皮路径附件：路径坐标在静止姿态的角色空间；weights 与路径控制点一一对应，
 * 每个控制点按若干 [骨骼, 权重] 线性混合蒙皮（平滑弯曲、零接缝）。
 */
export interface RigSkinnedPathAttachment extends RigStyle {
  readonly type: 'skinnedPath';
  readonly d: string;
  readonly weights: ReadonlyArray<ReadonlyArray<readonly [string, number]>>;
}

export type RigAttachment = RigPathAttachment | RigEllipseAttachment | RigSkinnedPathAttachment;

export type RigEase = 'linear' | 'step' | 'smooth';
/** [时间, 值, 缓动?] */
export type RigKey1 = readonly [number, number, RigEase?];
/** [时间, x, y, 缓动?] */
export type RigKey2 = readonly [number, number, number, RigEase?];

export interface RigBoneTrack {
  /** 叠加到静止旋转上 */
  readonly rotate?: ReadonlyArray<RigKey1> | undefined;
  /** 叠加到静止位置上 */
  readonly translate?: ReadonlyArray<RigKey2> | undefined;
  /** 乘到静止缩放上 */
  readonly scale?: ReadonlyArray<RigKey2> | undefined;
}

export interface RigIk {
  /** [上臂, 下臂]：下臂的父骨骼必须是上臂 */
  readonly bones: readonly [string, string];
  /** 末端目标在角色空间的位置轨道 */
  readonly target: ReadonlyArray<RigKey2>;
  /** 弯向：1 顺时针、-1 逆时针（可按片段切换） */
  readonly bend: 1 | -1;
  /** 混合权重 [0, 1]，默认 1 */
  readonly mix?: number | undefined;
}

export interface RigClip {
  readonly duration: number;
  readonly loop: boolean;
  /** 'gait' 时片段时间跟随运动层步相 */
  readonly drive?: 'time' | 'gait' | undefined;
  readonly markers?: Readonly<Partial<Record<ContactMarker, number | ReadonlyArray<number>>>> | undefined;
  readonly bones?: Readonly<Record<string, RigBoneTrack>> | undefined;
  /** 插槽附件切换（阶跃）：[时间, 附件或 null] */
  readonly slots?: Readonly<Record<string, ReadonlyArray<readonly [number, string | null]>>> | undefined;
  readonly ik?: ReadonlyArray<RigIk> | undefined;
}

export interface RigChain {
  readonly id: string;
  readonly bone: string;
  /** 链根在骨骼局部空间的位置与朝向 */
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly segments: number;
  readonly segmentLength: number;
  readonly restAngle: number;
  readonly stiffness: number;
  readonly damping: number;
  readonly gravityScale: number;
  readonly maxBend: number;
  readonly width: readonly [number, number];
  readonly token: PaletteToken;
  readonly layer: 'back' | 'front';
  /** 布料飘动（见 PhysicsChainSpec.wave） */
  readonly wave?: { readonly ampRad: number; readonly freqHz: number; readonly phasePerSeg: number } | undefined;
  /** 非正面视角下链根朝向（骨骼局部弧度）：转身后结到了纸背，丝带改向身后飘 */
  readonly viewAngle?: Readonly<Partial<Record<RigView, number>>> | undefined;
  /** 布带风格（第 2.4 节美术底座：描边、翻面背色、燕尾）；缺省为渐细线条 */
  readonly ribbon?: ChainRibbonStyle | undefined;
  /** 视角变形：转身时链根在根空间的水平压缩与平移（只用 sx / dx），与插槽的 viewTransform 同义 */
  readonly viewTransform?: Readonly<Partial<Record<RigView, RigViewTransform>>> | undefined;
}

const TOKENS = new Set(['base', 'accent', 'outline', 'shade']);
const LITERAL = /^#[0-9a-f]{6}$/i;

/** 是否为合法附件颜色（令牌或 #rrggbb） */
export function isRigColor(v: unknown): v is RigColor {
  return typeof v === 'string' && (TOKENS.has(v) || LITERAL.test(v));
}
const MARKERS = new Set(['footDown', 'handHit', 'grabClose', 'release', 'tongueReach', 'tongueRetract', 'landImpact']);
const EASES = new Set(['linear', 'step', 'smooth', undefined]);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * 逐项校验 RigPack；返回全部问题（空数组表示合格）。Studio 导入与运行时加载共用。
 * 只校验结构与引用完整性，不校验美术质量（美术底座检查在 Studio 对比台做）。
 */
export function validateRigPack(raw: unknown): string[] {
  const p: string[] = [];
  if (!isObj(raw)) return ['RigPack 必须是对象'];
  if (raw['format'] !== 'pawge-rig') p.push('format 必须是 "pawge-rig"');
  if (raw['version'] !== 1) p.push('version 必须是 1');
  if (!finite(raw['heightUnits']) || raw['heightUnits'] <= 0) p.push('heightUnits 必须是正数');
  const bones = Array.isArray(raw['bones']) ? (raw['bones'] as unknown[]) : (p.push('bones 必须是数组'), []);
  const boneIds = new Map<string, string | null>();
  bones.forEach((b, i) => {
    if (!isObj(b) || typeof b['id'] !== 'string') return void p.push(`bones[${String(i)}] 缺少 id`);
    const id = b['id'];
    if (boneIds.has(id)) p.push(`骨骼 id 重复：${id}`);
    const parent = b['parent'];
    if (parent !== null && typeof parent !== 'string') p.push(`骨骼 ${id} 的 parent 必须是字符串或 null`);
    else if (typeof parent === 'string' && !boneIds.has(parent)) p.push(`骨骼 ${id} 的父骨骼 ${parent} 不存在或排在其后`);
    for (const k of ['x', 'y', 'rotation', 'length'] as const) if (!finite(b[k])) p.push(`骨骼 ${id} 的 ${k} 必须是有限数`);
    for (const k of ['scaleX', 'scaleY'] as const) if (b[k] !== undefined && !finite(b[k])) p.push(`骨骼 ${id} 的 ${k} 必须是有限数`);
    boneIds.set(id, typeof parent === 'string' ? parent : null);
  });
  if (bones.length > 0 && ![...boneIds.values()].includes(null)) p.push('至少需要一根根骨骼（parent 为 null）');

  const attachments = isObj(raw['attachments']) ? raw['attachments'] : (p.push('attachments 必须是对象'), {});
  for (const [id, a] of Object.entries(attachments)) {
    if (!isObj(a)) {
      p.push(`附件 ${id} 必须是对象`);
      continue;
    }
    for (const k of ['fill', 'stroke'] as const) if (a[k] !== undefined && a[k] !== null && !isRigColor(a[k])) p.push(`附件 ${id} 的 ${k} 必须是色板令牌（base / accent / outline / shade）或 #rrggbb 固定色`);
    if (a['lineWidth'] !== undefined && (!finite(a['lineWidth']) || a['lineWidth'] < 0)) p.push(`附件 ${id} 的 lineWidth 必须是非负数`);
    if (a['opacity'] !== undefined && (!finite(a['opacity']) || a['opacity'] < 0 || a['opacity'] > 1)) p.push(`附件 ${id} 的 opacity 必须在 [0, 1]`);
    if (a['type'] === 'ellipse') {
      for (const k of ['cx', 'cy', 'rx', 'ry'] as const) if (!finite(a[k])) p.push(`附件 ${id} 的 ${k} 必须是有限数`);
    } else if (a['type'] === 'path' || a['type'] === 'skinnedPath') {
      if (typeof a['d'] !== 'string') {
        p.push(`附件 ${id} 缺少路径 d`);
        continue;
      }
      let count: number;
      try {
        count = flattenPoints(parsePath(a['d'])).xs.length;
      } catch (e) {
        p.push(`附件 ${id} 的路径无法解析：${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      if (a['type'] === 'skinnedPath') {
        const w = a['weights'];
        if (!Array.isArray(w) || w.length !== count) {
          p.push(`蒙皮附件 ${id} 的 weights 数量必须等于路径控制点数（${String(count)}）`);
          continue;
        }
        w.forEach((list: unknown, j) => {
          if (!Array.isArray(list) || list.length === 0) return void p.push(`蒙皮附件 ${id} 第 ${String(j)} 个控制点没有权重`);
          let sum = 0;
          for (const pair of list as unknown[]) {
            if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !finite(pair[1])) {
              p.push(`蒙皮附件 ${id} 第 ${String(j)} 个控制点的权重格式应为 [骨骼, 权重]`);
              continue;
            }
            if (!boneIds.has(pair[0])) p.push(`蒙皮附件 ${id} 引用了不存在的骨骼 ${pair[0]}`);
            sum += pair[1];
          }
          if (Math.abs(sum - 1) > 0.01) p.push(`蒙皮附件 ${id} 第 ${String(j)} 个控制点的权重和应为 1（实为 ${sum.toFixed(3)}）`);
        });
      }
    } else p.push(`附件 ${id} 的 type 必须是 path / ellipse / skinnedPath`);
  }
  const attachmentRef = (where: string, v: unknown): void => {
    if (v !== null && (typeof v !== 'string' || !(v in attachments))) p.push(`${where} 引用了不存在的附件 ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  };

  const slots = Array.isArray(raw['slots']) ? (raw['slots'] as unknown[]) : (p.push('slots 必须是数组'), []);
  const slotIds = new Set<string>();
  slots.forEach((s, i) => {
    if (!isObj(s) || typeof s['id'] !== 'string') return void p.push(`slots[${String(i)}] 缺少 id`);
    const id = s['id'];
    if (slotIds.has(id)) p.push(`插槽 id 重复：${id}`);
    slotIds.add(id);
    if (typeof s['bone'] !== 'string' || !boneIds.has(s['bone'])) p.push(`插槽 ${id} 的骨骼 ${String(s['bone'])} 不存在`);
    attachmentRef(`插槽 ${id}`, s['attachment']);
    if (s['accessory'] !== undefined && typeof s['accessory'] !== 'boolean') p.push(`插槽 ${id} 的 accessory 必须是布尔值`);
    if (s['views'] !== undefined) {
      if (!isObj(s['views'])) p.push(`插槽 ${id} 的 views 必须是对象`);
      else
        for (const [v, a] of Object.entries(s['views'])) {
          if (!['front', 'threeQuarter', 'side'].includes(v)) p.push(`插槽 ${id} 的视角 ${v} 无效`);
          attachmentRef(`插槽 ${id} 视角 ${v}`, a);
        }
    }
    checkViewTransform(`插槽 ${id}`, s['viewTransform']);
  });

  function checkViewTransform(w: string, vt: unknown): void {
    if (vt === undefined) return;
    if (!isObj(vt)) return void p.push(`${w} 的 viewTransform 必须是对象`);
    for (const [v, t] of Object.entries(vt)) {
      if (!['front', 'threeQuarter', 'side'].includes(v)) p.push(`${w} 的视角 ${v} 无效`);
      if (!isObj(t)) {
        p.push(`${w} 视角 ${v} 的变形必须是对象`);
        continue;
      }
      if (t['sx'] !== undefined && (!finite(t['sx']) || t['sx'] <= 0)) p.push(`${w} 视角 ${v} 的 sx 必须是正数`);
      for (const k of ['dx', 'clipLeft'] as const) if (t[k] !== undefined && !finite(t[k])) p.push(`${w} 视角 ${v} 的 ${k} 必须是有限数`);
      if (t['hidden'] !== undefined && typeof t['hidden'] !== 'boolean') p.push(`${w} 视角 ${v} 的 hidden 必须是布尔值`);
    }
  }

  const checkKeys = (where: string, keys: unknown, arity: 1 | 2, duration: number): void => {
    if (!Array.isArray(keys) || keys.length === 0) return void p.push(`${where} 必须是非空关键帧数组`);
    let last = -Infinity;
    for (const k of keys as unknown[]) {
      if (!Array.isArray(k) || !finite(k[0]) || !finite(k[1]) || (arity === 2 && !finite(k[2]))) {
        p.push(`${where} 关键帧格式错误`);
        return;
      }
      if (!EASES.has(k[arity + 1] as string | undefined)) p.push(`${where} 缓动 ${String(k[arity + 1])} 无效`);
      if (k[0] < last) p.push(`${where} 关键帧时间必须递增`);
      if (k[0] < 0 || k[0] > duration + 1e-6) p.push(`${where} 关键帧时间超出片段时长`);
      last = k[0];
    }
  };

  const clips = isObj(raw['clips']) ? raw['clips'] : (p.push('clips 必须是对象'), {});
  if (!('idle' in clips)) p.push('clips 必须包含 idle');
  for (const [name, c] of Object.entries(clips)) {
    const w = `片段 ${name}`;
    if (!isObj(c)) {
      p.push(`${w} 必须是对象`);
      continue;
    }
    const dur = c['duration'];
    if (!finite(dur) || dur <= 0) {
      p.push(`${w} 的 duration 必须是正数`);
      continue;
    }
    if (typeof c['loop'] !== 'boolean') p.push(`${w} 的 loop 必须是布尔值`);
    if (c['drive'] !== undefined && c['drive'] !== 'time' && c['drive'] !== 'gait') p.push(`${w} 的 drive 必须是 time 或 gait`);
    if (c['markers'] !== undefined) {
      if (!isObj(c['markers'])) p.push(`${w} 的 markers 必须是对象`);
      else
        for (const [m, at] of Object.entries(c['markers'])) {
          if (!MARKERS.has(m)) p.push(`${w} 的接触标记 ${m} 不在标准词表中`);
          for (const t of Array.isArray(at) ? (at as unknown[]) : [at]) if (!finite(t) || t < 0 || t > dur) p.push(`${w} 的标记 ${m} 时间必须在 [0, duration]`);
        }
    }
    if (c['bones'] !== undefined) {
      if (!isObj(c['bones'])) p.push(`${w} 的 bones 必须是对象`);
      else
        for (const [b, tr] of Object.entries(c['bones'])) {
          if (!boneIds.has(b)) p.push(`${w} 引用了不存在的骨骼 ${b}`);
          if (!isObj(tr)) continue;
          if (tr['rotate'] !== undefined) checkKeys(`${w} 骨骼 ${b} rotate`, tr['rotate'], 1, dur);
          if (tr['translate'] !== undefined) checkKeys(`${w} 骨骼 ${b} translate`, tr['translate'], 2, dur);
          if (tr['scale'] !== undefined) checkKeys(`${w} 骨骼 ${b} scale`, tr['scale'], 2, dur);
        }
    }
    if (c['slots'] !== undefined) {
      if (!isObj(c['slots'])) p.push(`${w} 的 slots 必须是对象`);
      else
        for (const [s, keys] of Object.entries(c['slots'])) {
          if (!slotIds.has(s)) p.push(`${w} 引用了不存在的插槽 ${s}`);
          if (!Array.isArray(keys)) continue;
          for (const k of keys as unknown[]) if (Array.isArray(k)) attachmentRef(`${w} 插槽 ${s}`, k[1]);
        }
    }
    if (c['ik'] !== undefined) {
      if (!Array.isArray(c['ik'])) p.push(`${w} 的 ik 必须是数组`);
      else
        for (const ik of c['ik'] as unknown[]) {
          if (!isObj(ik) || !Array.isArray(ik['bones']) || ik['bones'].length !== 2) {
            p.push(`${w} 的 IK 必须声明 [上臂, 下臂]`);
            continue;
          }
          const [up, low] = ik['bones'] as [unknown, unknown];
          if (typeof up !== 'string' || !boneIds.has(up) || typeof low !== 'string' || !boneIds.has(low)) p.push(`${w} 的 IK 骨骼不存在`);
          else if (boneIds.get(low) !== up) p.push(`${w} 的 IK 下臂 ${low} 的父骨骼必须是 ${up}`);
          if (ik['bend'] !== 1 && ik['bend'] !== -1) p.push(`${w} 的 IK bend 必须是 1 或 -1`);
          checkKeys(`${w} IK target`, ik['target'], 2, dur);
        }
    }
  }

  for (const [field, label] of [['expressions', '表情'], ['blink', '眨眼']] as const) {
    const v = raw[field];
    if (v === undefined) continue;
    if (!isObj(v)) {
      p.push(`${field} 必须是对象`);
      continue;
    }
    const maps = field === 'blink' ? [['blink', v] as const] : Object.entries(v);
    for (const [name, map] of maps) {
      if (!isObj(map)) {
        p.push(`${label} ${name} 必须是对象`);
        continue;
      }
      for (const [s, a] of Object.entries(map)) {
        if (!slotIds.has(s)) p.push(`${label} ${name} 引用了不存在的插槽 ${s}`);
        attachmentRef(`${label} ${name} 插槽 ${s}`, a);
      }
    }
  }
  const gaze = raw['gaze'];
  if (gaze !== undefined && (!isObj(gaze) || typeof gaze['bone'] !== 'string' || !boneIds.has(gaze['bone']) || !finite(gaze['rangeX']) || !finite(gaze['rangeY']))) p.push('gaze 必须声明存在的骨骼与 rangeX / rangeY');
  const chains = raw['chains'];
  if (chains !== undefined) {
    if (!Array.isArray(chains)) p.push('chains 必须是数组');
    else
      for (const c of chains as unknown[]) {
        if (!isObj(c) || typeof c['id'] !== 'string') {
          p.push('物理链缺少 id');
          continue;
        }
        const w = `物理链 ${c['id']}`;
        if (typeof c['bone'] !== 'string' || !boneIds.has(c['bone'])) p.push(`${w} 的骨骼不存在`);
        for (const k of ['x', 'y', 'angle', 'segmentLength', 'restAngle', 'stiffness', 'damping', 'gravityScale', 'maxBend'] as const) if (!finite(c[k])) p.push(`${w} 的 ${k} 必须是有限数`);
        if (!finite(c['segments']) || c['segments'] < 1 || !Number.isInteger(c['segments'])) p.push(`${w} 的 segments 必须是正整数`);
        if (!Array.isArray(c['width']) || c['width'].length !== 2) p.push(`${w} 的 width 必须是 [根宽, 尖宽]`);
        if (!TOKENS.has(String(c['token']))) p.push(`${w} 的 token 必须是色板令牌`);
        if (c['layer'] !== 'back' && c['layer'] !== 'front') p.push(`${w} 的 layer 必须是 back 或 front`);
        const wv = c['wave'];
        if (wv !== undefined && (!isObj(wv) || !finite(wv['ampRad']) || !finite(wv['freqHz']) || wv['freqHz'] < 0 || !finite(wv['phasePerSeg']))) p.push(`${w} 的 wave 必须含有限数 ampRad / freqHz / phasePerSeg`);
        const va = c['viewAngle'];
        if (va !== undefined && (!isObj(va) || Object.entries(va).some(([k, v]) => !['front', 'threeQuarter', 'side'].includes(k) || !finite(v)))) p.push(`${w} 的 viewAngle 必须是 视角 → 有限弧度`);
        if (c['ribbon'] !== undefined && !isChainRibbonStyle(c['ribbon'])) p.push(`${w} 的 ribbon 风格参数越界或缺项`);
        checkViewTransform(w, c['viewTransform']);
      }
  }
  if (raw['mixSec'] !== undefined && (!finite(raw['mixSec']) || raw['mixSec'] < 0)) p.push('mixSec 必须是非负数');
  return p;
}

/** 校验并返回类型化的 RigPack；不合格时抛出列出全部问题的错误 */
export function loadRigPack(raw: unknown): RigPackV1 {
  const problems = validateRigPack(raw);
  if (problems.length > 0) throw new Error(`RigPack 不合格：\n- ${problems.join('\n- ')}`);
  return raw as RigPackV1;
}
