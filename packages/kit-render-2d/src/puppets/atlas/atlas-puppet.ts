import type { ContactMarker, PuppetFrameInput } from '@pawge/contracts';
import { toCss } from '../../palette.js';
import { ClipClock } from '../clip-clock.js';
import { compileFrameClip, frameAt, type CompiledFrameClip } from '../frame-clips.js';
import { PuppetBase, type LocalBox, type PuppetBaseOptions } from '../puppet-base.js';
import { atlasBytes, loadAtlasPack, type AtlasFrame, type AtlasOverlay, type AtlasPackV1 } from './atlas-pack.js';

export interface AtlasPuppetOptions extends Pick<PuppetBaseOptions, 'character' | 'random'> {
  /** AtlasPackV1，或待校验的 JSON */
  readonly pack: unknown;
}

type Bitmap = ImageBitmap;
type Scratch = { readonly canvas: OffscreenCanvas | HTMLCanvasElement; readonly ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D };

/**
 * 图集序列帧后端（蓝图 2.3、8.1 第 2 条）：逐帧手绘。图集在 mount 时经 createImageBitmap(Blob) 异步解码，
 * 解码完成前以色板令牌绘制该帧的剪影占位（绝不出现空帧）；dispose 时 close 位图。
 */
export class AtlasPuppet extends PuppetBase {
  readonly #pack: AtlasPackV1;
  readonly #clips = new Map<string, CompiledFrameClip>();
  readonly #clock = new ClipClock();
  readonly #emit = (m: ContactMarker): void => {
    this.emit(m);
  };
  #bitmap: Bitmap | null = null;
  #ready: Promise<void> | null = null;
  #scratch: Scratch | null = null;
  #clip: CompiledFrameClip | null = null;
  #frame: AtlasFrame | undefined;
  #face: readonly [number, number] = [0, 0];
  #tint = 0;
  #tintColor: readonly [number, number, number] = [0, 0, 0];
  #alive = true;

  constructor(opts: AtlasPuppetOptions) {
    const pack = loadAtlasPack(opts.pack);
    const markers = new Set<ContactMarker>();
    for (const c of Object.values(pack.clips)) for (const m of Object.keys(c.markers ?? {})) markers.add(m as ContactMarker);
    super({
      ...opts,
      poses: Object.keys(pack.clips),
      expressions: ['neutral', ...Object.keys(pack.expressions ?? {}).filter((e) => e !== 'neutral')],
      markers: [...markers],
      turn: 'flip',
      paletteOverride: pack.tintable ?? false,
    });
    this.#pack = pack;
    for (const [name, c] of Object.entries(pack.clips)) this.#clips.set(name, compileFrameClip(c));
    this.#frame = pack.frames[this.#clips.get('idle')?.clip.frames[0] ?? 0];
  }

  /** 图集解码完成（或失败后保持占位绘制）时 resolve */
  get ready(): Promise<void> {
    return this.#ready ?? Promise.resolve();
  }

  get decoded(): boolean {
    return this.#bitmap !== null;
  }

  override mount(viewport: Parameters<PuppetBase['mount']>[0]): void {
    super.mount(viewport);
    this.#alive = true;
    if (!this.#bitmap && !this.#ready) this.#ready = this.#decode();
  }

  async #decode(): Promise<void> {
    if (typeof createImageBitmap !== 'function' || typeof Blob === 'undefined') return;
    try {
      const bmp = await createImageBitmap(new Blob([atlasBytes(this.#pack)], { type: this.#pack.image.type }));
      if (this.#alive) this.#bitmap = bmp;
      else bmp.close();
    } catch {
      // 解码失败：继续以剪影占位绘制，不抛进宿主
    }
  }

  override dispose(): void {
    this.#alive = false;
    this.#bitmap?.close();
    this.#bitmap = null;
    this.#ready = null;
    this.#scratch = null;
    super.dispose();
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
    this.#frame = this.#pack.frames[c.clip.frames[i] ?? 0];
    this.#face = c.clip.face?.[i] ?? [0, 0];
    const target = this.capabilities.paletteOverride ? input.paletteOverride : null;
    if (target) this.#tintColor = target;
    this.#tint = Math.max(0, Math.min(1, this.#tint + (target ? dt : -dt) / 0.4));
  }

  protected localBox(): LocalBox {
    const f = this.#frame;
    const k = this.#pack.scale;
    if (!f) return { left: -1, top: -2, right: 1, bottom: 0 };
    return { left: -f.ax * k, top: -f.ay * k, right: (f.w - f.ax) * k, bottom: Math.max(0, (f.h - f.ay) * k) };
  }

  protected visualKey(): string {
    return `${String(this.#frame ? this.#pack.frames.indexOf(this.#frame) : -1)}|${String(this.#bitmap !== null)}|${String(Math.round(this.#tint * 4))}`;
  }

  protected drawLocal(ctx: CanvasRenderingContext2D): void {
    const f = this.#frame;
    if (!f) return;
    const k = this.#pack.scale;
    const bmp = this.#bitmap;
    if (!bmp) {
      // 解码前的剪影占位：按帧矩形画圆角色块
      const b = this.localBox();
      ctx.fillStyle = this.palette.css('base');
      ctx.strokeStyle = this.palette.css('outline');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(b.left + 2, b.top + 2, b.right - b.left - 4, b.bottom - b.top - 2, Math.min(12, (b.right - b.left) / 4));
      ctx.fill();
      ctx.stroke();
      return;
    }
    if (this.#tint > 0.001) this.#drawTinted(ctx, bmp, f, k);
    else ctx.drawImage(bmp, f.x, f.y, f.w, f.h, -f.ax * k, -f.ay * k, f.w * k, f.h * k);
    const expr = this.#pack.expressions?.[this.expression.dominant];
    if (expr) this.#overlay(ctx, bmp, expr, k);
    if ((this.expression.eyeOpen < 0.5 || this.pose === 'sleep') && this.#pack.blink) this.#overlay(ctx, bmp, this.#pack.blink, k);
  }

  #overlay(ctx: CanvasRenderingContext2D, bmp: Bitmap, o: AtlasOverlay, k: number): void {
    const f = this.#pack.frames[o.frame];
    if (!f) return;
    const x = (o.x + this.#face[0] - f.ax) * k;
    const y = (o.y + this.#face[1] - f.ay) * k;
    ctx.drawImage(bmp, f.x, f.y, f.w, f.h, x, y, f.w * k, f.h * k);
  }

  /** 着色：帧画进小画布，以 source-atop 叠加目标色，再画回躯体层 */
  #drawTinted(ctx: CanvasRenderingContext2D, bmp: Bitmap, f: AtlasFrame, k: number): void {
    const s = this.#scratchFor(f.w, f.h);
    if (!s) {
      ctx.drawImage(bmp, f.x, f.y, f.w, f.h, -f.ax * k, -f.ay * k, f.w * k, f.h * k);
      return;
    }
    s.ctx.globalCompositeOperation = 'source-over';
    s.ctx.clearRect(0, 0, f.w, f.h);
    s.ctx.drawImage(bmp, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    s.ctx.globalCompositeOperation = 'source-atop';
    s.ctx.fillStyle = toCss(this.#tintColor, 0.65 * this.#tint);
    s.ctx.fillRect(0, 0, f.w, f.h);
    s.ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(s.canvas, 0, 0, f.w, f.h, -f.ax * k, -f.ay * k, f.w * k, f.h * k);
  }

  #scratchFor(w: number, h: number): Scratch | null {
    let s = this.#scratch;
    if (!s) {
      if (typeof OffscreenCanvas !== 'undefined') {
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d');
        if (ctx) s = { canvas, ctx };
      } else if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (ctx) s = { canvas, ctx };
      }
      this.#scratch = s;
    }
    if (s && (s.canvas.width < w || s.canvas.height < h)) {
      s.canvas.width = Math.max(s.canvas.width, w);
      s.canvas.height = Math.max(s.canvas.height, h);
    }
    return s;
  }
}

export function createAtlasPuppet(opts: AtlasPuppetOptions): AtlasPuppet {
  return new AtlasPuppet(opts);
}
