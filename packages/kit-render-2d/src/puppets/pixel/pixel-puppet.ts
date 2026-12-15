import type { ContactMarker, PuppetFrameInput } from '@pawge/contracts';
import { mix, parseColor, toCss, type Rgb } from '../../palette.js';
import { ClipClock } from '../clip-clock.js';
import { compileFrameClip, frameAt, type CompiledFrameClip } from '../frame-clips.js';
import { PuppetBase, type ChainAnchor, type ChainSlot, type LocalBox, type PuppetBaseOptions } from '../puppet-base.js';
import type { PhysicsChain } from '@pawge/contracts';
import { decodePixelFrame, loadPixelPack, type PixelOverlay, type PixelPackV1 } from './pixel-pack.js';

export interface PixelPuppetOptions extends Pick<PuppetBaseOptions, 'character' | 'chainFactory' | 'random'> {
  /** PixelPackV1，或待校验的 JSON */
  readonly pack: unknown;
}

/** 一帧的绘制数据：按颜色索引分组的横向像素段 [x, y, 长度]，以及不透明像素的包围框 */
interface FrameRuns {
  readonly byColor: ReadonlyArray<Int16Array>;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * 位打包像素后端（蓝图 2.3、8.1 第 2 条）：帧切换 + 运行时调色板插值 + 整像素吸附。
 * 每帧在加载时预编成“按颜色分组的横向像素段”，绘制时每种颜色只设一次 fillStyle、逐段 fillRect，
 * 不经 ImageData、不产生任何图片 URL（CSP 最高级），逐帧零分配。
 */
export class PixelPuppet extends PuppetBase {
  readonly #pack: PixelPackV1;
  readonly #frames: FrameRuns[];
  readonly #clips = new Map<string, CompiledFrameClip>();
  readonly #clock = new ClipClock();
  readonly #emit = (m: ContactMarker): void => {
    this.emit(m);
  };
  /** 每个颜色索引的当前 CSS 色（随调色板插值更新） */
  readonly #colors: string[];
  readonly #fixed: Array<Rgb | null>;
  #clip: CompiledFrameClip | null = null;
  #frameIndex = 0;
  #facePos: readonly [number, number] = [0, 0];

  constructor(opts: PixelPuppetOptions) {
    const pack = loadPixelPack(opts.pack);
    const markers = new Set<ContactMarker>();
    for (const c of Object.values(pack.clips)) for (const m of Object.keys(c.markers ?? {})) markers.add(m as ContactMarker);
    super({
      ...opts,
      poses: Object.keys(pack.clips),
      expressions: ['neutral', ...Object.keys(pack.expressions ?? {}).filter((e) => e !== 'neutral')],
      markers: [...markers],
      turn: 'flip',
      paletteOverride: pack.palette.some((c) => 'token' in c),
      squash: false,
      tilt: false,
    });
    this.#pack = pack;
    this.#frames = pack.frames.map((f) => buildRuns(decodePixelFrame(f, pack.width, pack.height, pack.bitsPerPixel), pack.width, pack.height, pack.palette.length + 1));
    for (const [name, c] of Object.entries(pack.clips)) this.#clips.set(name, compileFrameClip(c));
    this.#fixed = [null, ...pack.palette.map((c) => ('color' in c ? parseColor(c.color) : null))];
    this.#colors = new Array<string>(pack.palette.length + 1).fill('transparent');
    this.#refreshColors();
  }

  /** 像素网格：每逻辑像素的局部单位数，保证屏幕上是整数像素 */
  #grid(): number {
    const s = this.scaleFactor();
    return Math.max(1, Math.round(this.#pack.pixelScale * s)) / s;
  }

  protected enterPose(pose: string, input: PuppetFrameInput): void {
    this.#clip = this.#clips.get(pose) ?? this.#clips.get('idle') ?? null;
    if (this.#clip) this.#clock.start(this.#clip.timing, this.#emit, input.gaitPhase);
  }

  protected advance(dt: number, input: PuppetFrameInput): void {
    const c = this.#clip;
    if (!c) return;
    if (this.poseTime > 0) this.#clock.step(dt, input.gaitPhase, this.#emit);
    const i = frameAt(c, this.#clock.time);
    this.#frameIndex = c.clip.frames[i] ?? 0;
    this.#facePos = c.clip.face?.[i] ?? [0, 0];
    this.#refreshColors();
  }

  #refreshColors(): void {
    const pal = this.#pack.palette;
    for (let i = 0; i < pal.length; i++) {
      const c = pal[i];
      if (!c) continue;
      const fixed = this.#fixed[i + 1];
      if (fixed) {
        this.#colors[i + 1] = toCss(fixed);
        continue;
      }
      if (!('token' in c)) continue;
      const base = this.palette.rgb(c.token);
      const tone = c.tone ?? 0;
      this.#colors[i + 1] = toCss(tone === 0 ? base : tone > 0 ? mix(base, [255, 255, 255], tone) : mix(base, [0, 0, 0], -tone));
    }
  }

  protected localBox(): LocalBox {
    const f = this.#frames[this.#frameIndex];
    const g = this.#grid();
    const a = this.#pack.anchor;
    // 冲量改为整像素弹跳，不做形变
    const hop = -Math.round(Math.max(0, this.squashValue) * 10) * g;
    if (!f || f.maxX < f.minX) return { left: -g, top: -g * 2, right: g, bottom: 0 };
    return { left: (f.minX - a.x) * g, top: (f.minY - a.y) * g + hop, right: (f.maxX + 1 - a.x) * g, bottom: Math.max(0, (f.maxY + 1 - a.y) * g + hop) };
  }

  protected override localPaintBox(): LocalBox {
    const b = this.localBox();
    const g = this.#grid();
    return { left: b.left - g, top: b.top - g, right: b.right + g, bottom: b.bottom + g };
  }

  protected override headLocal(): { readonly x: number; readonly y: number } {
    const p = this.#pack.pupils ?? this.#pack.blink;
    const g = this.#grid();
    return p ? { x: (p.x + this.#facePos[0] - this.#pack.anchor.x) * g, y: (p.y + this.#facePos[1] - this.#pack.anchor.y) * g } : super.headLocal();
  }

  protected visualKey(): string {
    return `${String(this.#frameIndex)}|${String(Math.round(this.gaze.eyeX * 3))}`;
  }

  protected drawLocal(ctx: CanvasRenderingContext2D): void {
    const g = this.#grid();
    const a = this.#pack.anchor;
    const hop = -Math.round(Math.max(0, this.squashValue) * 10);
    ctx.imageSmoothingEnabled = false;
    this.#drawRuns(ctx, this.#frames[this.#frameIndex], -a.x, -a.y + hop, g);
    const face = this.#facePos;
    const closed = this.expression.eyeOpen < 0.5 || this.pose === 'sleep';
    // 表情叠加：交叉淡化时只画主导表情（像素风不做半透明混合，避免糊边）
    const expr = this.#pack.expressions?.[this.expression.dominant];
    if (expr) this.#overlay(ctx, expr, face, hop, g, 0);
    if (closed && this.#pack.blink) this.#overlay(ctx, this.#pack.blink, face, hop, g, 0);
    else if (this.#pack.pupils) {
      const r = this.#pack.pupils.range;
      this.#overlay(ctx, this.#pack.pupils, face, hop, g, Math.round(this.gaze.eyeX * r), Math.round(this.gaze.eyeY * r * 0.5));
    }
  }

  #overlay(ctx: CanvasRenderingContext2D, o: PixelOverlay, face: readonly [number, number], hop: number, g: number, dx: number, dy = 0): void {
    const a = this.#pack.anchor;
    const f = this.#frames[o.frame];
    if (!f) return;
    // 叠加帧以自身 (0, 0) 对齐到五官原点 (o.x, o.y)
    this.#drawRuns(ctx, f, o.x + face[0] + dx - a.x, o.y + face[1] + dy - a.y + hop, g);
  }

  #drawRuns(ctx: CanvasRenderingContext2D, f: FrameRuns | undefined, ox: number, oy: number, g: number): void {
    if (!f) return;
    for (let c = 1; c < f.byColor.length; c++) {
      const runs = f.byColor[c];
      if (!runs || runs.length === 0) continue;
      ctx.fillStyle = this.#colors[c] ?? 'transparent';
      for (let k = 0; k < runs.length; k += 3) ctx.fillRect(((runs[k] ?? 0) + ox) * g, ((runs[k + 1] ?? 0) + oy) * g, (runs[k + 2] ?? 0) * g, g);
    }
  }

  protected override chainSlots(): ReadonlyArray<ChainSlot> {
    const g = this.#grid();
    return (this.#pack.chains ?? []).map((c) => ({
      id: c.id,
      spec: { segments: c.segments, segmentLengthPx: c.segmentLength * g, restAngleRad: c.restAngle, stiffness: c.stiffness, damping: c.damping, gravityScale: c.gravityScale, maxBendRad: c.maxBend },
      width: [c.size[0] * g, c.size[1] * g] as const,
      token: c.token,
      layer: c.layer,
    }));
  }

  protected override chainAnchor(id: string, out: ChainAnchor): void {
    const c = this.#pack.chains?.find((x) => x.id === id);
    if (!c) {
      super.chainAnchor(id, out);
      return;
    }
    const g = this.#grid();
    out.x = (c.x - this.#pack.anchor.x) * g;
    out.y = (c.y - this.#pack.anchor.y) * g;
    out.angle = c.angle;
  }

  /** 链节画成整像素方块（吸附到屏幕像素网格） */
  protected override drawChain(ctx: CanvasRenderingContext2D, slot: ChainSlot, chain: PhysicsChain): void {
    const px = Math.max(1, Math.round(this.#pack.pixelScale * this.scaleFactor()));
    ctx.fillStyle = this.palette.css(slot.token);
    const nodes = chain.nodes;
    for (let i = 1; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n) continue;
      const u = nodes.length > 2 ? (i - 1) / (nodes.length - 2) : 0;
      const size = Math.max(px, Math.round((slot.width[0] + (slot.width[1] - slot.width[0]) * u) * this.scaleFactor() / px) * px);
      ctx.fillRect(Math.round((n.x - size / 2) / px) * px, Math.round((n.y - size / 2) / px) * px, size, size);
    }
  }
}

export function createPixelPuppet(opts: PixelPuppetOptions): PixelPuppet {
  return new PixelPuppet(opts);
}

function buildRuns(idx: Uint8Array, w: number, h: number, colors: number): FrameRuns {
  const lists: number[][] = Array.from({ length: colors }, () => []);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      const c = idx[y * w + x] ?? 0;
      let len = 1;
      while (x + len < w && idx[y * w + x + len] === c) len++;
      if (c !== 0 && c < colors) {
        lists[c]?.push(x, y, len);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x + len - 1);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      x += len;
    }
  }
  return { byColor: lists.map((l) => Int16Array.from(l)), minX, minY, maxX, maxY };
}
