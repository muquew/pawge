/**
 * 长舌头道具（蓝图 3 / 5.2：“长舌头”是 T0 覆盖层道具，画在 fxOver 层、不碰宿主）。
 * 舌根跟着嘴，舌尖按弹性曲线射出、粘住、收回；舌身画成整像素的粗线与深色描边，舌尖是一颗黏球，
 * 和像素躯体同一套固定色（不参与拟态）。
 */
import type { Rect2D, SkillExecutionContext, SkillRenderLayer } from '@pawge/contracts';
import { ANCHOR, headPoints, IDLE_POSE, MOUTH, type BodyPose } from './art/draw.js';
import { CHAMELEON_CLIPS, TONGUE_COLOR, TONGUE_DARK, TONGUE_LIGHT } from './art/pixel.js';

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

/**
 * 嘴的视口坐标：脚底锚点 + 朝向 × 嘴的局部偏移。木偶报得出正在播哪一帧时按那一帧的头算
 * （弹射吐舌时头先后缩再前冲，舌根要一直接在嘴上），否则按站立姿态
 */
export function mouthOf(ctx: SkillExecutionContext): Point {
  const s = ctx.locomotion.getState();
  const k = PIXEL_SCALE * ctx.world.viewport.scale;
  const pf = ctx.puppet.getPoseFrame?.() ?? null;
  const frame = pf ? CHAMELEON_CLIPS[pf.pose]?.frames[pf.frame] : undefined;
  const m = frame ? mouthLocal(frame) : MOUTH_LOCAL;
  return { x: s.x + s.facing * m.x * k, y: s.y + m.y * k };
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
    // 按身体的像素格画：舌身是一条整格的阶梯线（布雷森汉姆画线，台阶长短只差一格，斜率是 1:2、1:1 时完全规整），
    // 全程两格粗，末端一颗圆黏球；只在下沿压一道暗色，不整圈描边（整圈描边在斜线上会变成粗锯齿）。
    // 飞出途中按整格往下垂一点，伸到头时拉成直线
    const body = new Map<string, readonly [number, number]>();
    const add = (m: Map<string, readonly [number, number]>, gx: number, gy: number): void => {
      m.set(`${String(gx)},${String(gy)}`, [gx, gy]);
    };
    // 格子以嘴为原点：舌根那一格正好接在嘴上，和身体的像素格对齐
    const ox = Math.round(a.x);
    const oy = Math.round(a.y);
    const ax = 0;
    const ay = 0;
    const tx = Math.round((t.x - ox) / px);
    const ty = Math.round((t.y - oy) / px);
    const dxc = Math.abs(tx - ax);
    const dyc = Math.abs(ty - ay);
    const sx = tx >= ax ? 1 : -1;
    const sy = ty >= ay ? 1 : -1;
    // 加粗的那一格要横在舌头走向的侧面：平着射就往下加一格，竖着射就往旁边加一格
    const flat = dxc >= dyc;
    const n = Math.max(dxc, dyc);
    const sagCells = Math.min(10, len * 0.05) * Math.max(0, 1 - this.extension) / px;
    let gx = ax;
    let gy = ay;
    let err = dxc - dyc;
    for (let i = 0; i <= n; i++) {
      const sag = Math.round(Math.sin((i / Math.max(1, n)) * Math.PI) * sagCells);
      add(body, gx, gy + sag);
      if (flat) add(body, gx, gy + sag + 1);
      else add(body, gx + 1, gy + sag);
      const e2 = 2 * err;
      if (e2 > -dyc) {
        err -= dyc;
        gx += sx;
      }
      if (e2 < dxc) {
        err += dxc;
        gy += sy;
      }
    }
    const ring = new Map<string, readonly [number, number]>();
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const d = dx * dx + dy * dy;
        if (d <= 5) add(body, tx + dx, ty + dy);
        else if (d <= 9 && dy >= -1) add(ring, tx + dx, ty + dy);
      }
    }
    const shade = new Map(ring);
    for (const [cx, cy] of body.values()) if (!body.has(`${String(cx)},${String(cy + 1)}`)) add(shade, cx, cy + 1);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const paint = (cells: Iterable<readonly [number, number]>, color: string): void => {
      ctx.fillStyle = color;
      for (const [cx, cy] of cells) if (color !== TONGUE_DARK || !body.has(`${String(cx)},${String(cy)}`)) ctx.fillRect(ox + cx * px, oy + cy * px, px, px);
    };
    paint(shade.values(), TONGUE_DARK);
    paint(body.values(), TONGUE_COLOR);
    paint([[tx - 1, ty - 1]], TONGUE_LIGHT);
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
  // 舌头一出去嘴就占着了：起手那句话收起来，气泡也不会挡在舌头的路上
  ctx.world.bubble.hide();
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
