import type { ContactMarker, PetWorld, PuppetFrameInput } from '@pawge/contracts';
import { canvasDensity, screenCell, snapShift } from '../../geometry.js';
import { mix, PaletteRemapper, parseColor, toCss, type Rgb } from '../../palette.js';
import { ClipClock } from '../clip-clock.js';
import { compileFrameClip, eyeModeAt, frameAt, type CompiledFrameClip, type EyeMode } from '../frame-clips.js';
import { isSleepPose, PuppetBase, type ChainAnchor, type ChainSlot, type LocalBox, type PuppetBaseOptions } from '../puppet-base.js';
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

/** 一只眼的运行时状态：当前视线与自己的游移目标 */
interface EyeState {
  x: number;
  y: number;
  wx: number;
  wy: number;
  wait: number;
}

/** Width of the camouflage sweep's soft front, in art pixels. */
const SWEEP_BAND = 5;
/** 4 × 4 ordered-dither thresholds (Bayer), the way a pixel artist feathers one colour into another. */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Where the sweep starts, as a fraction of the frame (drawn facing right): the head, front and upper part. */
const SWEEP_ORIGIN = { x: 0.75, y: 0.4 } as const;
/** How far the front bulges and dips around its circle (art pixels) and how many lobes it has. */
const SWEEP_WOBBLE = 0.8;
const SWEEP_LOBES = 3;
/** 起了一道扫色，至少隔这么久（秒）才起下一道：当中一闪而过的表情不算，颜色不跟着忽明忽暗 */
const SWEEP_GAP_SEC = 0.4;

/** 叠在睡着的身上那层心情色多快跟上（秒，时间常数）：和整体换色一样 */
const GLOW_SEC = 0.13;

/** 一道正从头漫到尾的新颜色：漫到哪儿了（0 - 1）、漫过的地方是什么颜色 */
interface Sweep {
  at: number;
  readonly colors: string[];
}

/**
 * Distance of art pixel (x, y) from the sweep's origin (ox, oy), with the front's slight wobble: the new colour spreads
 * out from the head in rings that follow the round body, not in a straight wipe.
 */
function sweepDistance(x: number, y: number, ox: number, oy: number): number {
  const dx = x + 0.5 - ox;
  const dy = y + 0.5 - oy;
  return Math.hypot(dx, dy) - SWEEP_WOBBLE * Math.sin(SWEEP_LOBES * Math.atan2(dy, dx) + 1.3);
}

function copyColors(from: ReadonlyArray<string>, to: string[]): void {
  for (let i = 0; i < from.length; i++) to[i] = from[i] ?? 'transparent';
}

/**
 * 位打包像素后端（蓝图 2.3、8.1 第 2 条）：帧切换 + 运行时调色板插值 + 整像素吸附。
 * 每帧在加载时预编成“按颜色分组的横向像素段”，绘制时每种颜色只设一次 fillStyle、逐段 fillRect，
 * 不经 ImageData、不产生任何图片 URL（CSP 最高级），逐帧零分配。
 * 多只独立眼（eyes）各自取视线：第一只跟随视线，其余按 independence 混入自己的游移，片段可逐帧编排眼神；
 * 拟态换色时（paletteSweepSec > 0）新颜色从头到尾扫过全身，而不是整体淡入。
 */
export class PixelPuppet extends PuppetBase {
  readonly #pack: PixelPackV1;
  readonly #frames: FrameRuns[];
  /** Per frame: how far its farthest opaque pixel lies from the sweep origin (the sweep is timed to just cover it) */
  readonly #reach: number[];
  readonly #clips = new Map<string, CompiledFrameClip>();
  readonly #clock = new ClipClock();
  readonly #emit = (m: ContactMarker): void => {
    this.emit(m);
  };
  /** 每个颜色索引的当前 CSS 色（随调色板插值更新） */
  readonly #colors: string[];
  /** 各颜色的本色，不带任何整体换色 */
  readonly #plain: ReadonlyArray<string>;
  readonly #fixed: Array<Rgb | null>;
  #clip: CompiledFrameClip | null = null;
  #frameIndex = 0;
  #poseName = 'idle';
  #clipFrame = 0;
  #facePos: readonly [number, number] = [0, 0];
  #look: ReadonlyArray<readonly [number, number]> | null = null;
  readonly #eyes: EyeState[];
  readonly #random: () => number;
  /** 这会儿在往哪个颜色变，它是什么时候定下的（秒前） */
  #tint: { readonly rgb: Rgb | null; readonly strength: number } = { rgb: null, strength: 1 };
  #tintKey = '|';
  #tintAge = Number.POSITIVE_INFINITY;
  /** 扫色：正漫着的几道，先起的在前；最早那道还没漫到的地方是 #under */
  readonly #sweeps: Sweep[] = [];
  readonly #under: string[];
  readonly #spare: Sweep[] = [];
  /** 表情 → 心情色（PixelPackV1.moodTints，预先解析） */
  readonly #moods = new Map<string, { readonly rgb: Rgb; readonly strength: number; readonly asleep: number | undefined }>();
  /** 熟睡时叠在身上的那层心情色：颜色、要叠到多少、这会儿叠了多少 */
  #glow: { readonly rgb: Rgb; readonly to: number } | null = null;
  #glowNow = 0;
  /** 照这层心情色把身上各处换成深浅不同的一套，叠上去明暗层次还在 */
  readonly #glowTones: PaletteRemapper;
  /** 身上的整体换色（正在褪的也算）只是心情色，不是拟态：标了 mood: false 的颜色保持原色 */
  #moodOnly = false;
  /** 一个 CSS 像素合几个画布像素（屏幕倍率）：先照视口算，上过屏以后以画布为准 */
  #density = 1;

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
    const decoded = pack.frames.map((f) => decodePixelFrame(f, pack.width, pack.height, pack.bitsPerPixel));
    this.#frames = decoded.map((idx) => buildRuns(idx, pack.width, pack.height, pack.palette.length + 1));
    const ox = pack.width * SWEEP_ORIGIN.x;
    const oy = pack.height * SWEEP_ORIGIN.y;
    this.#reach = decoded.map((idx) => {
      let far = 0;
      for (let i = 0; i < idx.length; i++) if (idx[i] !== 0) far = Math.max(far, sweepDistance(i % pack.width, Math.floor(i / pack.width), ox, oy));
      return far;
    });
    for (const [name, c] of Object.entries(pack.clips)) this.#clips.set(name, compileFrameClip(c));
    this.#fixed = [null, ...pack.palette.map((c) => ('color' in c ? parseColor(c.color) : null))];
    this.#plain = this.#fixed.map((c, i) => {
      const p = pack.palette[i - 1];
      return c ? toCss(c) : p && 'token' in p ? toCss(this.palette.base(p.token)) : 'transparent';
    });
    this.#colors = new Array<string>(pack.palette.length + 1).fill('transparent');
    this.#under = this.#colors.slice();
    this.#glowTones = new PaletteRemapper(opts.character.palette);
    this.#random = opts.random ?? Math.random;
    this.#eyes = (pack.eyes ?? []).map(() => ({ x: 0, y: 0, wx: 0, wy: 0, wait: 0 }));
    for (const [e, m] of Object.entries(pack.moodTints ?? {})) this.#moods.set(e, { rgb: parseColor(m.color), strength: m.strength, asleep: m.asleep });
    this.#refreshColors();
  }

  override mount(viewport: PetWorld['viewport']): void {
    this.#density = canvasDensity(viewport.dpr);
    super.mount(viewport);
  }

  override resize(viewport: PetWorld['viewport']): void {
    this.#density = canvasDensity(viewport.dpr);
    super.resize(viewport);
  }

  /** 屏幕上一个美术像素实际多大（CSS 像素）：画、碰撞框、头、物理链、拾取都照它 */
  #cell(): number {
    return screenCell(this.#pack.pixelScale, this.scaleFactor(), this.#density);
  }

  /** 像素网格：每逻辑像素的局部单位数，保证屏幕上是整数像素 */
  #grid(): number {
    return this.#cell() / this.scaleFactor();
  }

  protected override drawnShift(): { readonly x: number; readonly y: number } {
    const cell = this.#cell();
    return this.input ? { x: snapShift(this.input.x, cell), y: snapShift(this.input.y, cell) } : super.drawnShift();
  }

  protected enterPose(pose: string, input: PuppetFrameInput): void {
    this.#poseName = this.#clips.has(pose) ? pose : 'idle';
    this.#clip = this.#clips.get(this.#poseName) ?? null;
    if (this.#clip) this.#clock.start(this.#clip.timing, this.#emit, input.gaitPhase);
  }

  protected advance(dt: number, input: PuppetFrameInput): void {
    const c = this.#clip;
    if (!c) return;
    if (this.poseTime > 0) this.#clock.step(dt, input.gaitPhase, this.#emit);
    const i = frameAt(c, this.#clock.time);
    this.#clipFrame = i;
    this.#frameIndex = c.clip.frames[i] ?? 0;
    this.#facePos = c.clip.face?.[i] ?? [0, 0];
    this.#look = c.clip.look?.[i] ?? null;
    this.#stepEyes(dt);
    this.#stepTint(dt, input);
    this.#refreshColors();
  }

  /** 视线：第一只眼跟随 gaze；其余眼混入自己的游移（每 0.8 - 2.4 秒换一个方向）；片段的 look 覆盖时快速转过去 */
  #stepEyes(dt: number): void {
    const eyes = this.#pack.eyes;
    if (!eyes) return;
    const k = 1 - Math.exp(-dt / 0.09);
    for (let n = 0; n < this.#eyes.length; n++) {
      const e = this.#eyes[n];
      const spec = eyes[n];
      if (!e || !spec) continue;
      e.wait -= dt;
      if (e.wait <= 0) {
        e.wx = (this.#random() * 2 - 1) * 0.9;
        e.wy = (this.#random() * 2 - 1) * 0.6;
        e.wait = 0.8 + this.#random() * 1.6;
      }
      const o = this.#look?.[n];
      const ind = n === 0 ? 0 : spec.independence;
      const tx = o ? o[0] : this.gaze.eyeX * (1 - ind) + e.wx * ind;
      const ty = o ? o[1] : this.gaze.eyeY * (1 - ind) + e.wy * ind;
      e.x += (tx - e.x) * k;
      e.y += (ty - e.y) * k;
    }
  }

  protected override paletteTarget(): { readonly rgb: Rgb | null; readonly strength: number } {
    return this.#tint;
  }

  /**
   * 换色：新颜色从头到尾漫过全身。上一道还没漫完又变了，就在它后头再起一道，各漫各的：没漫到的地方还是屏幕上原来的颜色，
   * 哪一块都不会一下子跳到别的颜色
   */
  #stepTint(dt: number, input: PuppetFrameInput): void {
    const sec = this.#pack.paletteSweepSec ?? 0;
    this.#tintAge += dt;
    this.#glowNow += ((this.#glow?.to ?? 0) - this.#glowNow) * (1 - Math.exp(-dt / GLOW_SEC));
    for (const w of this.#sweeps) w.at += dt / Math.max(0.05, sec);
    for (let w = this.#sweeps[0]; w && w.at >= 1; w = this.#sweeps[0]) {
      copyColors(w.colors, this.#under);
      this.#spare.push(w);
      this.#sweeps.shift();
    }
    const camo = super.paletteTarget(input);
    const felt = this.capabilities.paletteOverride ? this.#moods.get(input.expression) : undefined;
    // 熟睡时心情叠在随了床的颜色上面；醒着时要么是拟态、要么是心情色。身子还是本色的那几成要多叠一点：粉叠在绿上，少了只是一片灰
    const own = camo.rgb ? 1 - camo.strength : 1;
    const glow = felt?.asleep !== undefined && this.#eyeMode() === 'baked' ? { rgb: felt.rgb, to: Math.min(1, felt.asleep * (1 + own / 2)) } : null;
    const mood = glow || camo.rgb ? undefined : felt;
    const want = mood ?? camo;
    const key = `${want.rgb?.join() ?? ''}|${glow?.rgb.join() ?? ''}`;
    if (key !== this.#tintKey) {
      if (sec > 0 && this.#tintAge < SWEEP_GAP_SEC) return;
      this.#tintKey = key;
      this.#tintAge = 0;
      if (sec > 0) {
        if (this.#sweeps.length === 0) copyColors(this.#colors, this.#under);
        const w = this.#spare.pop() ?? { at: 0, colors: this.#colors.slice() };
        w.at = 0;
        this.#sweeps.push(w);
      }
    }
    this.#tint = want;
    if (glow) {
      this.#glow = glow;
      this.#glowTones.step(0, glow.rgb, 'light');
    } else if (this.#glow) this.#glow = { rgb: this.#glow.rgb, to: 0 };
    // 褪回原色的那一阵，身上剩的还是原来那层：是心情色还是拟态，照旧
    if (want.rgb) this.#moodOnly = mood !== undefined;
    const last = this.#sweeps[this.#sweeps.length - 1];
    if (last) this.#fill(last.colors, true);
  }

  #eyeMode(): EyeMode {
    return this.#clip ? eyeModeAt(this.#clip.clip, this.#clipFrame) : 'open';
  }

  #refreshColors(): void {
    this.#fill(this.#colors, false);
  }

  /** goal 为假时填当前颜色，为真时填拟态正在过渡去的终点颜色 */
  #fill(out: string[], goal: boolean): void {
    const pal = this.#pack.palette;
    const glow = this.#glow;
    const felt = glow ? (goal ? glow.to : this.#glowNow) : 0;
    for (let i = 0; i < pal.length; i++) {
      const c = pal[i];
      if (!c) continue;
      const keep = this.#moodOnly && c.mood === false;
      const warm = (shown: Rgb, own: Rgb): Rgb => (felt > 0.005 && c.mood !== false ? mix(shown, this.#glowTones.camo(own, true), felt) : shown);
      const fixed = this.#fixed[i + 1];
      if (fixed) {
        const camo = 'camo' in c && c.camo === true;
        out[i + 1] = toCss(camo ? warm(keep ? fixed : this.palette.camo(fixed, goal), fixed) : 'apart' in c && c.apart === true && !keep ? this.palette.apart(fixed, goal) : fixed);
        continue;
      }
      if (!('token' in c)) continue;
      const shown = keep ? this.palette.base(c.token) : goal ? this.palette.goal(c.token) : this.palette.rgb(c.token);
      const base = warm(shown, this.palette.base(c.token));
      const tone = c.tone ?? 0;
      out[i + 1] = toCss(tone === 0 ? base : tone > 0 ? mix(base, [255, 255, 255], tone) : mix(base, [0, 0, 0], -tone));
    }
  }

  protected localBox(): LocalBox {
    const g = this.#grid();
    return this.#frameBox(g, g);
  }

  protected override localPaintBox(): LocalBox {
    const m = this.worldMatrix();
    const cell = this.#cell();
    const gx = cell / Math.abs(m[0] ?? 1);
    const gy = cell / Math.abs(m[3] ?? 1);
    const b = this.#frameBox(gx, gy);
    return { left: b.left - gx, top: b.top - gy, right: b.right + gx, bottom: b.bottom + gy };
  }

  /** 当前帧不透明像素的包围框；一个美术像素宽 gx、高 gy（局部单位） */
  #frameBox(gx: number, gy: number): LocalBox {
    const f = this.#frames[this.#frameIndex];
    const a = this.#pack.anchor;
    // 冲量改为整像素弹跳，不做形变
    const hop = -Math.round(Math.max(0, this.squashValue) * 10);
    if (!f || f.maxX < f.minX) return { left: -gx, top: -gy * 2, right: gx, bottom: 0 };
    return { left: (f.minX - a.x) * gx, top: (f.minY - a.y + hop) * gy, right: (f.maxX + 1 - a.x) * gx, bottom: Math.max(0, (f.maxY + 1 - a.y + hop) * gy) };
  }

  getPoseFrame(): { readonly pose: string; readonly frame: number; readonly mirror: 1 | -1 } | null {
    return this.#clip ? { pose: this.#poseName, frame: this.#clipFrame, mirror: this.mirror < 0 ? -1 : 1 } : null;
  }

  protected override headLocal(): { readonly x: number; readonly y: number } {
    const p = this.#pack.eyes?.[0] ?? this.#pack.pupils ?? this.#pack.blink;
    const g = this.#grid();
    return p ? { x: (p.x + this.#facePos[0] - this.#pack.anchor.x) * g, y: (p.y + this.#facePos[1] - this.#pack.anchor.y) * g } : super.headLocal();
  }

  protected visualKey(): string {
    let eyes = '';
    const spec = this.#pack.eyes;
    if (spec) for (let n = 0; n < this.#eyes.length; n++) eyes += `${String(Math.round((this.#eyes[n]?.x ?? 0) * (spec[n]?.range ?? 0)))},${String(Math.round((this.#eyes[n]?.y ?? 0) * (spec[n]?.range ?? 0)))};`;
    else eyes = String(Math.round(this.gaze.eyeX * 3));
    return `${String(this.#frameIndex)}|${eyes}|${this.#sweeps.map((w) => Math.round(w.at * 40)).join()}`;
  }

  protected drawLocal(ctx: CanvasRenderingContext2D, picking: boolean): void {
    ctx.imageSmoothingEnabled = false;
    // Snap to device pixels: when the transform is axis-aligned (only a facing flip), draw in device space so
    // every asset pixel covers a whole number of device pixels. Fractional DPR or zoom would otherwise leave
    // hairline seams between rows. Rotated transforms (wall climbing) keep the local grid.
    const m = ctx.getTransform();
    const aligned = Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6 && m.a !== 0 && m.d !== 0;
    let g = this.#grid();
    ctx.save();
    if (aligned) {
      const density = Math.abs(m.a / (this.worldMatrix()[0] ?? 1));
      if (picking) {
        // 拾取用的小图有自己的像素格，照那个格凑整，画出来会比屏幕上那只小一成多：按屏幕上的大小画，边缘糊一点不要紧
        ctx.setTransform(Math.sign(m.a), 0, 0, Math.sign(m.d), m.e, m.f);
        g = this.#cell() * density;
      } else {
        this.#density = density;
        ctx.setTransform(Math.sign(m.a), 0, 0, Math.sign(m.d), Math.round(m.e), Math.round(m.f));
        g = Math.round(this.#cell() * density);
      }
    }
    if (this.#sweeps.length === 0) this.#drawAll(ctx, this.#colors, g);
    else {
      this.#drawAll(ctx, this.#under, g);
      for (const w of this.#sweeps) this.#drawSweep(ctx, w, g);
    }
    ctx.restore();
  }

  /**
   * Camouflage sweep: the new colours spread from the head (frame right, drawn facing right) to the tail in rings
   * that follow the round body, with a slight wobble. The front is a soft band of ordered dither on the art-pixel
   * grid, the way a pixel artist feathers one colour into another, so it never reads as a straight cut.
   */
  #drawSweep(ctx: CanvasRenderingContext2D, w: Sweep, g: number): void {
    const pk = this.#pack;
    const a = pk.anchor;
    const ox = pk.width * SWEEP_ORIGIN.x;
    const oy = pk.height * SWEEP_ORIGIN.y;
    const r = w.at * ((this.#reach[this.#frameIndex] ?? pk.width) + SWEEP_BAND);
    ctx.save();
    ctx.beginPath();
    // Overlays (eyes, the tongue's root) and the hop can reach a little past the frame
    for (let y = -12; y < pk.height + 12; y++) {
      let run = -1;
      for (let x = -4; x <= pk.width + 4; x++) {
        const t = (r - sweepDistance(x, y, ox, oy)) / SWEEP_BAND;
        const on = x < pk.width + 4 && (t >= 1 || (t > 0 && ((BAYER4[(y & 3) * 4 + (x & 3)] ?? 0) + 0.5) / 16 < t));
        if (on && run < 0) run = x;
        else if (!on && run >= 0) {
          ctx.rect((run - a.x) * g, (y - a.y) * g, (x - run) * g, g);
          run = -1;
        }
      }
    }
    ctx.clip();
    this.#drawAll(ctx, w.colors, g);
    ctx.restore();
  }

  #drawAll(ctx: CanvasRenderingContext2D, colors: ReadonlyArray<string>, g: number): void {
    const a = this.#pack.anchor;
    const hop = -Math.round(Math.max(0, this.squashValue) * 10);
    this.#drawRuns(ctx, this.#frames[this.#frameIndex], -a.x, -a.y + hop, g, colors);
    const face = this.#facePos;
    const clip = this.#clip?.clip;
    const eyeMode = this.#eyeMode();
    // 眼睛不用另画：看不见，或者就画在这一帧里
    const drawn = eyeMode === 'hidden' || eyeMode === 'baked';
    const closed = this.expression.eyeOpen < 0.5 || isSleepPose(this.character, this.pose) || eyeMode === 'closed';
    // 表情叠加：交叉淡化时只画主导表情（像素风不做半透明混合，避免糊边）。眼睛按帧里画好的样子（hidden）时，
    // 表情层（腮红、眯眼）是照着叠加眼的位置画的，对不上这一帧的脸，所以不画
    const expr = eyeMode === 'hidden' ? undefined : this.#pack.expressions?.[this.expression.dominant];
    if (expr && expr.over !== true) this.#overlay(ctx, expr, face, hop, g, colors, 0);
    const eyes = this.#pack.eyes;
    if (eyes) {
      if (!drawn)
        for (let n = 0; n < eyes.length; n++) {
          const e = eyes[n];
          const st = this.#eyes[n];
          if (!e || !st) continue;
          if (closed) this.#overlay(ctx, { frame: e.closed, x: 0, y: 0 }, face, hop, g, colors, 0);
          else this.#overlay(ctx, { frame: expr?.pupils?.[n] ?? e.frame, x: 0, y: 0 }, face, hop, g, colors, Math.round(st.x * e.range), Math.round(st.y * e.range * 0.6));
        }
    } else if (eyeMode === 'baked') {
      // 眼睛已经在这一帧里了
    } else if (closed && this.#pack.blink) this.#overlay(ctx, this.#pack.blink, face, hop, g, colors, 0);
    else if (this.#pack.pupils) {
      const r = this.#pack.pupils.range;
      this.#overlay(ctx, this.#pack.pupils, face, hop, g, colors, Math.round(this.gaze.eyeX * r), Math.round(this.gaze.eyeY * r * 0.5));
    }
    // 熟睡时的腮红用本色：身子随了床的颜色，腮红跟着褪就看不见了
    if (expr && expr.over === true) this.#overlay(ctx, expr, face, hop, g, eyeMode === 'baked' ? this.#plain : colors, 0);
    if (expr?.mouth && !drawn && clip?.mouth !== 'baked') this.#overlay(ctx, expr.mouth, face, hop, g, colors, 0);
  }

  #overlay(ctx: CanvasRenderingContext2D, o: PixelOverlay, face: readonly [number, number], hop: number, g: number, colors: ReadonlyArray<string>, dx: number, dy = 0): void {
    const a = this.#pack.anchor;
    const f = this.#frames[o.frame];
    if (!f) return;
    // 叠加帧以自身 (0, 0) 对齐到五官原点 (o.x, o.y)
    this.#drawRuns(ctx, f, o.x + face[0] + dx - a.x, o.y + face[1] + dy - a.y + hop, g, colors);
  }

  #drawRuns(ctx: CanvasRenderingContext2D, f: FrameRuns | undefined, ox: number, oy: number, g: number, colors: ReadonlyArray<string>): void {
    if (!f) return;
    for (let c = 1; c < f.byColor.length; c++) {
      const runs = f.byColor[c];
      if (!runs || runs.length === 0) continue;
      ctx.fillStyle = colors[c] ?? 'transparent';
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
    const px = this.#cell();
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
