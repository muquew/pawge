import { validateFrameClips, type FrameClip } from '../frame-clips.js';

/**
 * AtlasPack v1：打包图集序列帧资产（蓝图 2.3、8.1 第 2 条）。
 * 图集以二进制内联在构建产物里（base64 字符串或 ArrayBuffer），运行时经 createImageBitmap(Blob) 直接解码，
 * 不经任何 URL 加载，因此不受 img-src 约束（CSP 二进制内联级）。
 */
export interface AtlasPackV1 {
  readonly format: 'pawge-atlas';
  readonly version: 1;
  readonly image: {
    readonly type: 'image/png' | 'image/webp';
    /** base64 字符串、ArrayBuffer 或字节数组 */
    readonly data: string | ArrayBuffer | Uint8Array;
    readonly width: number;
    readonly height: number;
  };
  /** 图集像素 → 角色像素（scale = 1）的倍率 */
  readonly scale: number;
  /** ax / ay：脚底中心在该帧矩形中的位置（图集像素） */
  readonly frames: ReadonlyArray<AtlasFrame>;
  readonly clips: Readonly<Record<string, FrameClip>>;
  /** 表情叠加帧，(x, y) 为叠加帧锚点相对躯体帧锚点的偏移（图集像素），再加片段 face 偏移 */
  readonly expressions?: Readonly<Record<string, AtlasOverlay>> | undefined;
  readonly blink?: AtlasOverlay | undefined;
  /** 允许运行时调色板覆盖（以 source-atop 着色实现），默认 false：手绘图集通常不宜整体染色 */
  readonly tintable?: boolean | undefined;
}

export interface AtlasFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly ax: number;
  readonly ay: number;
}

export interface AtlasOverlay {
  readonly frame: number;
  readonly x: number;
  readonly y: number;
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateAtlasPack(raw: unknown): string[] {
  const p: string[] = [];
  if (typeof raw !== 'object' || raw === null) return ['AtlasPack 必须是对象'];
  const r = raw as Record<string, unknown>;
  if (r['format'] !== 'pawge-atlas') p.push('format 必须是 "pawge-atlas"');
  if (r['version'] !== 1) p.push('version 必须是 1');
  const img = r['image'] as Record<string, unknown> | undefined;
  let iw = 0;
  let ih = 0;
  if (!img || typeof img !== 'object') p.push('image 必须是对象');
  else {
    if (img['type'] !== 'image/png' && img['type'] !== 'image/webp') p.push('image.type 必须是 image/png 或 image/webp');
    const d = img['data'];
    if (typeof d === 'string') {
      if (d.startsWith('data:') || d.includes('://')) p.push('image.data 必须是内联的 base64 字节，不能是 URL');
      else if (!/^[A-Za-z0-9+/]*={0,2}$/.test(d) || d.length === 0) p.push('image.data 必须是 base64 字符串');
    } else if (!(d instanceof ArrayBuffer) && !(d instanceof Uint8Array)) p.push('image.data 必须是 base64、ArrayBuffer 或 Uint8Array');
    if (!Number.isInteger(img['width']) || (img['width'] as number) <= 0 || !Number.isInteger(img['height']) || (img['height'] as number) <= 0) p.push('image.width / height 必须是正整数');
    else {
      iw = img['width'] as number;
      ih = img['height'] as number;
    }
  }
  if (!finite(r['scale']) || r['scale'] <= 0) p.push('scale 必须是正数');
  const frames = Array.isArray(r['frames']) ? (r['frames'] as unknown[]) : (p.push('frames 必须是数组'), []);
  frames.forEach((f, i) => {
    const o = (f ?? {}) as Record<string, unknown>;
    for (const k of ['x', 'y', 'w', 'h', 'ax', 'ay'] as const) if (!finite(o[k])) p.push(`frames[${String(i)}] 的 ${k} 必须是有限数`);
    if (finite(o['w']) && finite(o['h']) && (o['w'] <= 0 || o['h'] <= 0)) p.push(`frames[${String(i)}] 尺寸必须为正`);
    if (iw > 0 && finite(o['x']) && finite(o['y']) && finite(o['w']) && finite(o['h']) && (o['x'] < 0 || o['y'] < 0 || o['x'] + o['w'] > iw || o['y'] + o['h'] > ih)) p.push(`frames[${String(i)}] 超出图集范围`);
  });
  p.push(...validateFrameClips(r['clips'], frames.length, 'AtlasPack'));
  const overlay = (where: string, o: unknown): void => {
    const v = (o ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(v['frame']) || (v['frame'] as number) < 0 || (v['frame'] as number) >= frames.length) p.push(`${where} 引用了不存在的帧`);
    if (!finite(v['x']) || !finite(v['y'])) p.push(`${where} 必须包含 x / y`);
  };
  if (r['expressions'] !== undefined) {
    if (typeof r['expressions'] !== 'object' || r['expressions'] === null) p.push('expressions 必须是对象');
    else for (const [e, o] of Object.entries(r['expressions'])) overlay(`表情 ${e}`, o);
  }
  if (r['blink'] !== undefined) overlay('blink', r['blink']);
  return p;
}

export function loadAtlasPack(raw: unknown): AtlasPackV1 {
  const problems = validateAtlasPack(raw);
  if (problems.length > 0) throw new Error(`AtlasPack 不合格：\n- ${problems.join('\n- ')}`);
  return raw as AtlasPackV1;
}

/** 图集字节（不复制 ArrayBuffer） */
export function atlasBytes(pack: AtlasPackV1): Uint8Array<ArrayBuffer> {
  const d = pack.image.data;
  if (typeof d === 'string') {
    const bin = atob(d);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  return new Uint8Array(d);
}
