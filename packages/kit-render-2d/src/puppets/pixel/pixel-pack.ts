import type { PaletteToken } from '../../palette.js';
import { validateFrameClips, type FrameClip } from '../frame-clips.js';

/**
 * PixelPack v1：位打包索引色像素资产（蓝图 2.3、8.1 第 2 条）。Studio 从 Aseprite JSON 导入或像素编辑导出。
 * 帧数据是 base64 编码的位流：行优先、每像素 bitsPerPixel 位、高位在前、整帧连续（不按行补齐）。
 * 索引 0 永远透明；其余索引在 palette 中映射到色板令牌（可带明暗偏移）或固定色，
 * 因此运行时调色板插值（变色龙拟态、主题微调）只改令牌颜色，不碰资产（蓝图 2.4 第 5 条）。
 */
export interface PixelPackV1 {
  readonly format: 'pawge-pixel';
  readonly version: 1;
  /** 帧画布尺寸（逻辑像素） */
  readonly width: number;
  readonly height: number;
  /** 每逻辑像素的屏幕像素数（scale = 1 时）；管线据此做原点吸附（蓝图 8.1 Pass 1） */
  readonly pixelScale: number;
  /** 脚底中心在帧画布中的位置（逻辑像素） */
  readonly anchor: { readonly x: number; readonly y: number };
  readonly bitsPerPixel: 1 | 2 | 4 | 8;
  /** 下标 = 索引 - 1（索引 0 为透明，不在表中） */
  readonly palette: ReadonlyArray<PixelColor>;
  readonly frames: ReadonlyArray<string>;
  readonly clips: Readonly<Record<string, FrameClip>>;
  /** 表情叠加层：帧号 + 相对五官原点的偏移；叠在躯体帧之上 */
  readonly expressions?: Readonly<Record<string, PixelExpression>> | undefined;
  readonly blink?: PixelOverlay | undefined;
  /** 眼珠叠加层：按视线整像素平移，最大 range 像素 */
  readonly pupils?: (PixelOverlay & { readonly range: number }) | undefined;
  /**
   * 多只独立眼（炮塔眼，蓝图 2.5 变色龙）：给出时取代 pupils / blink。
   * 第一只眼跟随视线；其余眼按 independence 混入自己的游移，两只眼可以各看一边。
   */
  readonly eyes?: ReadonlyArray<PixelEye> | undefined;
  /** 拟态换色时新颜色从头到尾扫过全身的时长（秒）；缺省或 0 为整体渐变 */
  readonly paletteSweepSec?: number | undefined;
  /**
   * 心情写在颜色上（变色龙）：某个表情下全身带上一层颜色，strength 是向它变过去的程度（0 – 1）。
   * 换表情时新颜色同样从头到尾扫过去；技能或睡眠给出的整体拟态优先。
   */
  readonly moodTints?: Readonly<Record<string, PixelMoodTint>> | undefined;
  readonly chains?: ReadonlyArray<PixelChain> | undefined;
}

export interface PixelMoodTint {
  /** #rrggbb */
  readonly color: string;
  readonly strength: number;
  /**
   * 熟睡时（片段的 eyes 是 baked）这份心情叠上去的程度（0 – 1）：身子已经随了床的颜色，也照样淡淡地泛上来一层，
   * 睡着被摸才看得出它知道。缺省时睡着不显
   */
  readonly asleep?: number | undefined;
}

/**
 * 表情叠加：over 为真时画在眼睛之上（眉线、腮红）；pupils 按眼替换眼珠帧（眯眼、瞪大、眼睑下垂随眼珠移动）；
 * mouth 单独成层，片段声明 mouth: 'baked'（张嘴吐舌等嘴型已画在躯体帧里）时不画。
 */
export interface PixelExpression extends PixelOverlay {
  readonly over?: boolean | undefined;
  readonly pupils?: ReadonlyArray<number> | undefined;
  readonly mouth?: PixelOverlay | undefined;
}

/** 一只眼：眼珠帧与闭眼帧都是整帧叠加层（内容画在眼睛的待机位置），随五官偏移与视线整像素平移 */
export interface PixelEye {
  /** 眼心在帧画布中的位置（逻辑像素），用于视线起点 */
  readonly x: number;
  readonly y: number;
  /** 睁眼的眼珠帧 */
  readonly frame: number;
  /** 闭眼帧（眨眼与睡觉） */
  readonly closed: number;
  /** 眼珠最大平移（逻辑像素） */
  readonly range: number;
  /** 0 = 完全跟随视线，1 = 完全自顾自地游移 */
  readonly independence: number;
}

/**
 * 令牌色（tone ∈ [-1, 1]：负值向黑、正值向白混合）或固定色。
 * 固定色标 camo 时平常照原样画（照搬原作配色，不经令牌近似），拟态时按自身明度映射到目标色的明暗变体，
 * 和令牌色一起变色；不标的固定色（舌头）拟态时也不变。标 apart 的（眼白）也不变，只在目标色和它几乎一样时压暗一点，免得融进身子里。
 * mood 为 false 的颜色不带心情色（moodTints），只在真正拟态时变：例如头冠和描边，心情只写在身体上。
 */
export type PixelColor =
  | { readonly token: PaletteToken; readonly tone?: number | undefined; readonly mood?: boolean | undefined }
  | { readonly color: string; readonly camo?: boolean | undefined; readonly apart?: boolean | undefined; readonly mood?: boolean | undefined };

export interface PixelOverlay {
  readonly frame: number;
  readonly x: number;
  readonly y: number;
}

/** 像素物理链：链节按整像素方块绘制 */
export interface PixelChain {
  readonly id: string;
  /** 链根在帧画布中的位置（逻辑像素） */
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
  /** 方块边长（逻辑像素）：根部与尖端 */
  readonly size: readonly [number, number];
  readonly token: PaletteToken;
  readonly layer: 'back' | 'front';
}

const TOKENS = new Set(['base', 'accent', 'outline', 'shade']);

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function base64Length(s: string): number {
  const clean = s.replace(/=+$/, '');
  return Math.floor((clean.length * 3) / 4);
}

export function validatePixelPack(raw: unknown): string[] {
  const p: string[] = [];
  if (typeof raw !== 'object' || raw === null) return ['PixelPack 必须是对象'];
  const r = raw as Record<string, unknown>;
  if (r['format'] !== 'pawge-pixel') p.push('format 必须是 "pawge-pixel"');
  if (r['version'] !== 1) p.push('version 必须是 1');
  for (const k of ['width', 'height'] as const) if (!Number.isInteger(r[k]) || (r[k] as number) <= 0 || (r[k] as number) > 256) p.push(`${k} 必须是 1 - 256 的整数`);
  if (!finite(r['pixelScale']) || r['pixelScale'] <= 0) p.push('pixelScale 必须是正数');
  const anchor = r['anchor'] as Record<string, unknown> | undefined;
  if (!anchor || !finite(anchor['x']) || !finite(anchor['y'])) p.push('anchor 必须包含 x / y');
  const bpp = r['bitsPerPixel'];
  if (bpp !== 1 && bpp !== 2 && bpp !== 4 && bpp !== 8) p.push('bitsPerPixel 必须是 1 / 2 / 4 / 8');
  const palette = Array.isArray(r['palette']) ? (r['palette'] as unknown[]) : (p.push('palette 必须是数组'), []);
  if (typeof bpp === 'number' && palette.length > (1 << bpp) - 1) p.push(`palette 最多 ${String((1 << bpp) - 1)} 色（索引 0 为透明）`);
  palette.forEach((c, i) => {
    if (typeof c !== 'object' || c === null) return void p.push(`palette[${String(i)}] 必须是对象`);
    const o = c as Record<string, unknown>;
    if ('token' in o) {
      if (!TOKENS.has(String(o['token']))) p.push(`palette[${String(i)}] 的 token 必须是色板令牌`);
      if (o['tone'] !== undefined && (!finite(o['tone']) || o['tone'] < -1 || o['tone'] > 1)) p.push(`palette[${String(i)}] 的 tone 必须在 [-1, 1]`);
    } else if (typeof o['color'] !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(o['color'])) p.push(`palette[${String(i)}] 必须声明 token 或 #rgb / #rrggbb 固定色`);
    else if (o['camo'] !== undefined && typeof o['camo'] !== 'boolean') p.push(`palette[${String(i)}] 的 camo 必须是布尔值`);
    else if (o['apart'] !== undefined && typeof o['apart'] !== 'boolean') p.push(`palette[${String(i)}] 的 apart 必须是布尔值`);
    if (o['mood'] !== undefined && typeof o['mood'] !== 'boolean') p.push(`palette[${String(i)}] 的 mood 必须是布尔值`);
  });
  const frames = Array.isArray(r['frames']) ? (r['frames'] as unknown[]) : (p.push('frames 必须是数组'), []);
  const need = typeof bpp === 'number' && Number.isInteger(r['width']) && Number.isInteger(r['height']) ? Math.ceil(((r['width'] as number) * (r['height'] as number) * bpp) / 8) : 0;
  frames.forEach((f, i) => {
    if (typeof f !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(f)) p.push(`frames[${String(i)}] 必须是 base64 字符串`);
    else if (need > 0 && base64Length(f) < need) p.push(`frames[${String(i)}] 数据不足：需要 ${String(need)} 字节`);
  });
  p.push(...validateFrameClips(r['clips'], frames.length, 'PixelPack'));
  const overlay = (where: string, o: unknown, extra = false): void => {
    if (typeof o !== 'object' || o === null) return void p.push(`${where} 必须是对象`);
    const v = o as Record<string, unknown>;
    if (!Number.isInteger(v['frame']) || (v['frame'] as number) < 0 || (v['frame'] as number) >= frames.length) p.push(`${where} 引用了不存在的帧`);
    if (!finite(v['x']) || !finite(v['y'])) p.push(`${where} 必须包含 x / y`);
    if (extra && (!finite(v['range']) || v['range'] < 0)) p.push(`${where} 的 range 必须是非负数`);
  };
  const frameRef = (where: string, f: unknown): void => {
    if (!Number.isInteger(f) || (f as number) < 0 || (f as number) >= frames.length) p.push(`${where} 引用了不存在的帧`);
  };
  const eyeCount = Array.isArray(r['eyes']) ? (r['eyes'] as unknown[]).length : 0;
  if (r['expressions'] !== undefined) {
    if (typeof r['expressions'] !== 'object' || r['expressions'] === null) p.push('expressions 必须是对象');
    else
      for (const [e, o] of Object.entries(r['expressions'])) {
        overlay(`表情 ${e}`, o);
        const x = (o ?? {}) as Record<string, unknown>;
        if (x['over'] !== undefined && typeof x['over'] !== 'boolean') p.push(`表情 ${e} 的 over 必须是布尔值`);
        if (x['mouth'] !== undefined) overlay(`表情 ${e} 的 mouth`, x['mouth']);
        if (x['pupils'] !== undefined) {
          if (!Array.isArray(x['pupils']) || x['pupils'].length !== eyeCount) p.push(`表情 ${e} 的 pupils 长度必须等于 eyes 数量`);
          else (x['pupils'] as unknown[]).forEach((f, i) => frameRef(`表情 ${e} 的 pupils[${String(i)}]`, f));
        }
      }
  }
  if (r['eyes'] !== undefined) {
    if (!Array.isArray(r['eyes']) || r['eyes'].length === 0) p.push('eyes 必须是非空数组');
    else
      (r['eyes'] as unknown[]).forEach((raw, i) => {
        const o = (raw ?? {}) as Record<string, unknown>;
        const w = `eyes[${String(i)}]`;
        if (!finite(o['x']) || !finite(o['y'])) p.push(`${w} 必须包含 x / y`);
        frameRef(`${w} 的 frame`, o['frame']);
        frameRef(`${w} 的 closed`, o['closed']);
        if (!finite(o['range']) || o['range'] < 0) p.push(`${w} 的 range 必须是非负数`);
        if (!finite(o['independence']) || o['independence'] < 0 || o['independence'] > 1) p.push(`${w} 的 independence 必须在 [0, 1]`);
      });
  }
  if (r['paletteSweepSec'] !== undefined && (!finite(r['paletteSweepSec']) || r['paletteSweepSec'] < 0)) p.push('paletteSweepSec 必须是非负数');
  if (r['moodTints'] !== undefined) {
    if (typeof r['moodTints'] !== 'object' || r['moodTints'] === null) p.push('moodTints 必须是对象');
    else
      for (const [e, raw] of Object.entries(r['moodTints'] as Record<string, unknown>)) {
        const o = (raw ?? {}) as Record<string, unknown>;
        if (typeof o['color'] !== 'string' || !/^#[0-9a-f]{6}$/i.test(o['color'])) p.push(`moodTints.${e} 的 color 必须是 #rrggbb`);
        if (!finite(o['strength']) || o['strength'] < 0 || o['strength'] > 1) p.push(`moodTints.${e} 的 strength 必须在 [0, 1]`);
        if (o['asleep'] !== undefined && (!finite(o['asleep']) || o['asleep'] < 0 || o['asleep'] > 1)) p.push(`moodTints.${e} 的 asleep 必须在 [0, 1]`);
      }
  }
  if (r['clips'] && typeof r['clips'] === 'object')
    for (const [name, c] of Object.entries(r['clips'] as Record<string, unknown>)) {
      const look = (c as Record<string, unknown> | null)?.['look'];
      if (look === undefined || !Array.isArray(look)) continue;
      for (const row of look as unknown[]) if (!Array.isArray(row) || row.length !== eyeCount) p.push(`PixelPack 片段 ${name} 的 look 每帧必须给出 ${String(eyeCount)} 只眼的视线`);
    }
  if (r['blink'] !== undefined) overlay('blink', r['blink']);
  if (r['pupils'] !== undefined) overlay('pupils', r['pupils'], true);
  if (r['chains'] !== undefined) {
    if (!Array.isArray(r['chains'])) p.push('chains 必须是数组');
    else
      for (const c of r['chains'] as unknown[]) {
        const o = (c ?? {}) as Record<string, unknown>;
        const w = `物理链 ${String(o['id'])}`;
        if (typeof o['id'] !== 'string') p.push('物理链缺少 id');
        for (const k of ['x', 'y', 'angle', 'segmentLength', 'restAngle', 'stiffness', 'damping', 'gravityScale', 'maxBend'] as const) if (!finite(o[k])) p.push(`${w} 的 ${k} 必须是有限数`);
        if (!Number.isInteger(o['segments']) || (o['segments'] as number) < 1) p.push(`${w} 的 segments 必须是正整数`);
        if (!Array.isArray(o['size']) || o['size'].length !== 2) p.push(`${w} 的 size 必须是 [根, 尖]`);
        if (!TOKENS.has(String(o['token']))) p.push(`${w} 的 token 必须是色板令牌`);
        if (o['layer'] !== 'back' && o['layer'] !== 'front') p.push(`${w} 的 layer 必须是 back 或 front`);
      }
  }
  return p;
}

export function loadPixelPack(raw: unknown): PixelPackV1 {
  const problems = validatePixelPack(raw);
  if (problems.length > 0) throw new Error(`PixelPack 不合格：\n- ${problems.join('\n- ')}`);
  return raw as PixelPackV1;
}

function decodeBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** 解包一帧为索引数组（长度 width × height） */
export function decodePixelFrame(data: string, width: number, height: number, bpp: 1 | 2 | 4 | 8): Uint8Array {
  const bytes = decodeBase64(data);
  const out = new Uint8Array(width * height);
  const mask = (1 << bpp) - 1;
  for (let i = 0; i < out.length; i++) {
    const bit = i * bpp;
    const byte = bytes[bit >> 3] ?? 0;
    const shift = 8 - bpp - (bit & 7);
    out[i] = (byte >> shift) & mask;
  }
  return out;
}

/** 把索引数组位打包为 base64（Studio 导出与测试夹具用） */
export function encodePixelFrame(indices: ArrayLike<number>, bpp: 1 | 2 | 4 | 8): string {
  const bytes = new Uint8Array(Math.ceil((indices.length * bpp) / 8));
  const mask = (1 << bpp) - 1;
  for (let i = 0; i < indices.length; i++) {
    const bit = i * bpp;
    const shift = 8 - bpp - (bit & 7);
    bytes[bit >> 3] = (bytes[bit >> 3] ?? 0) | (((indices[i] ?? 0) & mask) << shift);
  }
  return encodeBase64(bytes);
}
