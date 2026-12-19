/**
 * 长舌头道具（蓝图 3 / 5.2：“长舌头”是 T0 覆盖层道具，画在 fxOver 层、不碰宿主）。
 * 舌根跟着嘴，舌尖按弹性曲线射出、粘住、收回；舌身画成整像素的粗线与深色描边，舌尖是一颗黏球，
 * 和像素躯体同一套固定色（不参与拟态）。
 */
import type { Rect2D, SkillExecutionContext, SkillRenderLayer } from '@pawge/contracts';
import { ANCHOR, headPoints, IDLE_POSE, MOUTH, type BodyPose } from './art/draw.js';
import { TONGUE_COLOR, TONGUE_DARK } from './art/pixel.js';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Mouth tip in asset pixels, relative to the foot anchor */
const MOUTH_LOCAL = { x: MOUTH[0] - ANCHOR.x, y: MOUTH[1] + 1 - ANCHOR.y } as const;
/** 资产每逻辑像素的屏幕像素数（与 PixelPack.pixelScale 一致） */
const PIXEL_SCALE = 2;

/** 某一帧躯体姿态的嘴尖（资产像素，相对脚底锚点）；不给帧时是站立姿态。设定图画舌头时用 */
export function mouthLocal(frame: Partial<BodyPose> = {}): Point {
  const h = headPoints({ ...IDLE_POSE, ...frame });
  return { x: h.mx + 0.5 - ANCHOR.x, y: h.my + 1.5 - ANCHOR.y };
}

/** 嘴的视口坐标：脚底锚点 + 朝向 × 嘴的局部偏移 */
export function mouthOf(ctx: SkillExecutionContext): Point {
  const s = ctx.locomotion.getState();
  const k = PIXEL_SCALE * ctx.world.viewport.scale;
  return { x: s.x + s.facing * MOUTH_LOCAL.x * k, y: s.y + MOUTH_LOCAL.y * k };
}

/** 舌头最远能射多远（视口像素，scale = 1 时） */
export const TONGUE_RANGE_PX = 260;

export class TongueProp implements SkillRenderLayer {
  /** 0 = 收在嘴里，1 = 舌尖到达目标 */
  extension = 0;
  #from: () => Point;
  #to: () => Point;
  readonly #scale: () => number;

  constructor(from: () => Point, to: () => Point, scale: () => number) {
    this.#from = from;
    this.#to = to;
    this.#scale = scale;
  }

  retarget(to: () => Point): void {
    this.#to = to;
  }

  reroot(from: () => Point): void {
    this.#from = from;
  }

  tip(): Point {
    const a = this.#from();
    const b = this.#to();
    const e = this.extension;
    return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
  }

  renderForegroundProps(ctx: CanvasRenderingContext2D): Rect2D | null {
    if (this.extension <= 0.01) return null;
    const a = this.#from();
    const t = this.tip();
    const px = Math.max(1, Math.round(PIXEL_SCALE * this.#scale()));
    const len = Math.hypot(t.x - a.x, t.y - a.y);
    const n = Math.max(2, Math.ceil(len / px));
    const snap = (v: number): number => Math.round(v / px) * px;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    // 描边一遍、舌身一遍：整像素方块排成的粗线，略带下垂
    for (const [color, w] of [[TONGUE_DARK, 3], [TONGUE_COLOR, 2]] as const) {
      ctx.fillStyle = color;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const sag = Math.sin(u * Math.PI) * Math.min(10, len * 0.05) * (1 - this.extension * 0.6);
        const x = a.x + (t.x - a.x) * u;
        const y = a.y + (t.y - a.y) * u + sag;
        ctx.fillRect(snap(x - (w * px) / 2), snap(y - (w * px) / 2), w * px, w * px);
      }
    }
    // 黏球舌尖
    ctx.fillStyle = TONGUE_DARK;
    ctx.fillRect(snap(t.x - 3 * px), snap(t.y - 3 * px), 6 * px, 6 * px);
    ctx.fillStyle = TONGUE_COLOR;
    ctx.fillRect(snap(t.x - 2 * px), snap(t.y - 2 * px), 4 * px, 4 * px);
    ctx.fillStyle = '#f4a093';
    ctx.fillRect(snap(t.x - 2 * px), snap(t.y - 2 * px), px, px);
    ctx.restore();
    const x0 = Math.min(a.x, t.x) - 4 * px;
    const y0 = Math.min(a.y, t.y) - 4 * px;
    return { x: x0, y: y0, width: Math.abs(t.x - a.x) + 8 * px, height: Math.abs(t.y - a.y) + 8 * px + 12 };
  }

  hitTestProp(x: number, y: number): boolean {
    if (this.extension <= 0.05) return false;
    const t = this.tip();
    return Math.hypot(x - t.x, y - t.y) < 10;
  }
}

/** 射出：弹性缓动（带一点过冲），duration 秒；中止时立刻停 */
export async function shoot(ctx: SkillExecutionContext, tongue: TongueProp, durationSec = 0.16): Promise<void> {
  await animate(ctx, durationSec, (u) => {
    tongue.extension = elasticOut(u);
  });
  tongue.extension = 1;
}

/** 收回：先快后慢 */
export async function retract(ctx: SkillExecutionContext, tongue: TongueProp, durationSec = 0.22): Promise<void> {
  const from = tongue.extension;
  await animate(ctx, durationSec, (u) => {
    tongue.extension = from * (1 - u) * (1 - u);
  });
  tongue.extension = 0;
}

/** 0 → 1，中段略过冲再回弹（舌头像弹弓一样射出去） */
export function elasticOut(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return 1 - Math.pow(2, -10 * u) * Math.cos(u * Math.PI * 2.5);
}

async function animate(ctx: SkillExecutionContext, sec: number, fn: (u: number) => void): Promise<void> {
  const clock = ctx.world.clock;
  const start = clock.now();
  for (;;) {
    if (ctx.signal.aborted) return;
    const u = Math.min(1, (clock.now() - start) / 1000 / sec);
    fn(u);
    if (u >= 1) return;
    await ctx.waitSeconds(0);
  }
}
