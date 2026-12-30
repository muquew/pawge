import type { ContactMarker } from '@pawge/contracts';
import type { ClipTiming } from './clip-clock.js';

/**
 * 逐帧片段（PixelPack 与 AtlasPack 共用）：帧号序列 + 每帧时长；接触标记以片段内帧位置声明
 * （蓝图 2.4 第 4 条：像素与图集后端以帧号声明标记时间点）。
 */
export type EyeMode = 'open' | 'closed' | 'baked' | 'hidden';

/** A clip's eye state on one of its frames. */
export function eyeModeAt(clip: FrameClip, frame: number): EyeMode {
  const e = clip.eyes;
  if (e === undefined) return 'open';
  return typeof e === 'string' ? e : (e[frame] ?? 'open');
}

export interface FrameClip {
  /** 引用资产 frames 的下标 */
  readonly frames: ReadonlyArray<number>;
  /** 每帧时长（毫秒）：单个数表示统一时长，数组与 frames 一一对应 */
  readonly durationMs: number | ReadonlyArray<number>;
  readonly loop: boolean;
  readonly drive?: 'time' | 'gait' | undefined;
  /** 标记 → 片段内第几帧（从 0 起） */
  readonly markers?: Readonly<Partial<Record<ContactMarker, number | ReadonlyArray<number>>>> | undefined;
  /** 每帧的五官偏移（资产像素），表情与眨眼叠加层随之移动；缺省为 0 */
  readonly face?: ReadonlyArray<readonly [number, number]> | undefined;
  /** 每帧每只眼的视线覆盖（[-1, 1]），用于“两只眼各看一边”这类编排好的眼神；缺省时眼睛跟随视线 */
  readonly look?: ReadonlyArray<ReadonlyArray<readonly [number, number]>> | undefined;
  /**
   * 眼睛的状态：open 正常（默认）、closed 闭眼（如背身、捂眼）、hidden 不画（被手或身体挡住）；
   * baked 眼睛画在躯体帧里、一直是那个样子（熟睡），但脸露着：不叠眼珠和嘴，腮红照样画在 face 给的地方。
   * 也可以逐帧给出（与 frames 一一对应），例如待机里穿插一段眼睛画在躯体帧里的小动作
   */
  readonly eyes?: EyeMode | ReadonlyArray<EyeMode> | undefined;
  /** baked：嘴型已画在躯体帧里（张嘴、吐舌），不再叠表情的嘴 */
  readonly mouth?: 'expression' | 'baked' | undefined;
}

const MARKERS = new Set(['footDown', 'handHit', 'grabClose', 'release', 'tongueReach', 'tongueRetract', 'landImpact']);

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validateFrameClips(raw: unknown, frameCount: number, kind: string): string[] {
  const p: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [`${kind} clips 必须是对象`];
  const clips = raw as Record<string, unknown>;
  if (!('idle' in clips)) p.push(`${kind} clips 必须包含 idle`);
  for (const [name, c] of Object.entries(clips)) {
    const w = `${kind} 片段 ${name}`;
    if (typeof c !== 'object' || c === null) {
      p.push(`${w} 必须是对象`);
      continue;
    }
    const clip = c as Record<string, unknown>;
    const frames = clip['frames'];
    if (!Array.isArray(frames) || frames.length === 0) {
      p.push(`${w} 的 frames 必须是非空数组`);
      continue;
    }
    for (const f of frames as unknown[]) if (!Number.isInteger(f) || (f as number) < 0 || (f as number) >= frameCount) p.push(`${w} 引用了不存在的帧 ${String(f)}`);
    const d = clip['durationMs'];
    if (Array.isArray(d)) {
      if (d.length !== frames.length) p.push(`${w} 的 durationMs 数组长度必须等于帧数`);
      for (const x of d as unknown[]) if (!finite(x) || x <= 0) p.push(`${w} 的帧时长必须是正数`);
    } else if (!finite(d) || d <= 0) p.push(`${w} 的 durationMs 必须是正数或正数数组`);
    if (typeof clip['loop'] !== 'boolean') p.push(`${w} 的 loop 必须是布尔值`);
    if (clip['drive'] !== undefined && clip['drive'] !== 'time' && clip['drive'] !== 'gait') p.push(`${w} 的 drive 必须是 time 或 gait`);
    const markers = clip['markers'];
    if (markers !== undefined) {
      if (typeof markers !== 'object' || markers === null) p.push(`${w} 的 markers 必须是对象`);
      else
        for (const [m, at] of Object.entries(markers)) {
          if (!MARKERS.has(m)) p.push(`${w} 的接触标记 ${m} 不在标准词表中`);
          for (const i of Array.isArray(at) ? (at as unknown[]) : [at]) if (!Number.isInteger(i) || (i as number) < 0 || (i as number) >= frames.length) p.push(`${w} 的标记 ${m} 帧位置越界`);
        }
    }
    const face = clip['face'];
    if (face !== undefined && (!Array.isArray(face) || face.length !== frames.length)) p.push(`${w} 的 face 长度必须等于帧数`);
    const look = clip['look'];
    if (look !== undefined) {
      if (!Array.isArray(look) || look.length !== frames.length) p.push(`${w} 的 look 长度必须等于帧数`);
      else for (const row of look as unknown[]) if (!Array.isArray(row) || !(row as unknown[]).every((v) => Array.isArray(v) && v.length === 2 && finite(v[0]) && finite(v[1]))) p.push(`${w} 的 look 每帧必须是 [x, y] 数组`);
    }
    const mode = (v: unknown): boolean => v === 'open' || v === 'closed' || v === 'baked' || v === 'hidden';
    const eyes = clip['eyes'];
    if (eyes !== undefined && !mode(eyes) && !(Array.isArray(eyes) && eyes.length === frames.length && (eyes as unknown[]).every(mode))) p.push(`${w} 的 eyes 必须是 open / closed / hidden，或与 frames 等长的逐帧数组`);
    if (clip['mouth'] !== undefined && clip['mouth'] !== 'expression' && clip['mouth'] !== 'baked') p.push(`${w} 的 mouth 必须是 expression 或 baked`);
  }
  return p;
}

/** 编译后的逐帧片段：帧起始时间（秒）用于由片段时间查帧 */
export interface CompiledFrameClip {
  readonly clip: FrameClip;
  readonly starts: Float64Array;
  readonly timing: ClipTiming;
}

export function compileFrameClip(clip: FrameClip): CompiledFrameClip {
  const n = clip.frames.length;
  const starts = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const d = typeof clip.durationMs === 'number' ? clip.durationMs : (clip.durationMs[i] ?? 100);
    starts[i + 1] = (starts[i] ?? 0) + d / 1000;
  }
  const markers: Array<{ marker: ContactMarker; at: number }> = [];
  for (const [m, at] of Object.entries(clip.markers ?? {}) as Array<[ContactMarker, number | ReadonlyArray<number>]>) {
    for (const i of typeof at === 'number' ? [at] : at) markers.push({ marker: m, at: starts[i] ?? 0 });
  }
  return { clip, starts, timing: { duration: starts[n] ?? 0.1, loop: clip.loop, drive: clip.drive ?? 'time', markers } };
}

/** 片段时间 → 片段内帧位置 */
export function frameAt(c: CompiledFrameClip, t: number): number {
  const n = c.clip.frames.length;
  for (let i = n - 1; i > 0; i--) if (t >= (c.starts[i] ?? 0) - 1e-9) return i;
  return 0;
}
