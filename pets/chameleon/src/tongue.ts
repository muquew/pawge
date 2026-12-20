/**
 * 长舌头道具（蓝图 3 / 5.2：“长舌头”是 T0 覆盖层道具，画在 fxOver 层、不碰宿主）。
 * 舌根跟着嘴，舌尖按弹性曲线射出、粘住、收回。画法照原作那条舌头的配色：按身体的像素格画，外包一圈和身体同一种
 * 墨线；粘住时舌身两格粗（上沿亮粉）、舌尖一颗圆黏球带高光，飞出途中拉细、黏球甩长（原作的固定色，不参与拟态）。
 */
import type { Rect2D, SkillExecutionContext, SkillRenderLayer } from '@pawge/contracts';
import { darkThemeOutline, parseColor, toCss } from '@pawge/kit-render-2d';
import { chameleonMouth, TONGUE_COLOR, TONGUE_LIGHT, TONGUE_OUTLINE, TONGUE_SHINE } from './art/sprite.js';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** 资产每逻辑像素的屏幕像素数（与 PixelPack.pixelScale 一致） */
const PIXEL_SCALE = 2;

/** 屏幕上一个美术像素有多大：和像素管线同一种取整（round(pixelScale × scale)） */
export function pixelCell(scale: number): number {
  return Math.max(1, Math.round(PIXEL_SCALE * scale));
}

/**
 * 嘴（舌根那一格的中心）的视口坐标。(x, y) 是脚底锚点；舞台上的像素管线会把锚点吸到像素格上（snap = true），
 * 直接画木偶的场合（设定图、门面图）锚点就是给定的那一点（snap = false）。pose / frame 是木偶正在播的那一帧：
 * 弹射吐舌时头先后缩再前冲，舌根要一直接在嘴上
 */
export function mouthAt(x: number, y: number, facing: 1 | -1, scale: number, pose?: string, frame = 0, snap = true): Point {
  const g = pixelCell(scale);
  const ax = snap ? Math.round(x / g) * g : x;
  const ay = snap ? Math.round(y / g) * g : y;
  const [mx, my] = chameleonMouth(pose, frame);
  return { x: ax + facing * (mx + 0.5) * g, y: ay + (my + 0.5) * g };
}

/** 技能里的嘴：按木偶报出的当前帧找，报不出时按站立姿态 */
export function mouthOf(ctx: SkillExecutionContext): Point {
  const s = ctx.locomotion.getState();
  const pf = ctx.puppet.getPoseFrame?.() ?? null;
  return mouthAt(s.x, s.y, s.facing, ctx.world.viewport.scale, pf?.pose, pf?.frame ?? 0);
}

/** 舌头最远能射多远（视口像素，scale = 1 时） */
export const TONGUE_RANGE_PX = 260;

type Cell = readonly [number, number];

/** 舌头的四种像素：墨线、舌芯、舌芯上沿的亮面、黏球上的高光（格坐标，以舌根那一格为原点） */
export interface TongueCells {
  readonly outline: ReadonlyArray<Cell>;
  readonly core: ReadonlyArray<Cell>;
  readonly light: ReadonlyArray<Cell>;
  readonly shine: ReadonlyArray<Cell>;
}

/** 舌根这几格保持一格粗，接上精灵里原作那截一格粗的舌管，再往外才是两格粗 */
const ROOT_THIN = 3;

/**
 * 从舌根 (0, 0) 伸到 (tx, ty) 的舌头，按格算好。中心线是一条四连通的台阶线（布雷森汉姆画线，每走一步斜格补一格，
 * 墨线才包得严），sag 是中段往下垂几格（飞出途中有，伸直后为 0）。
 * 粘住时（flying = false）：舌身两格粗（平射时上一行亮粉、下一行舌粉，竖射时左亮右粉），舌尖一颗 5×5 去掉四角的
 * 圆黏球，球心就在目标点上，左上两格高光。
 * 飞出途中（flying = true）：舌身拉细成一格，黏球被甩成沿飞行方向 7 格长、3 格宽的长圆。
 * 外面一圈四邻墨线，舌根身后那一侧不画（那里接着精灵里原作的舌管）。
 */
export function tongueCells(tx: number, ty: number, sag = 0, flying = false): TongueCells {
  const key = (x: number, y: number): string => `${String(x)},${String(y)}`;
  const line = new Map<string, Cell>();
  const add = (m: Map<string, Cell>, x: number, y: number): void => {
    m.set(key(x, y), [x, y]);
  };
  const flat = Math.abs(tx) >= Math.abs(ty);
  const n = Math.max(Math.abs(tx), Math.abs(ty));
  const sx = tx >= 0 ? 1 : -1;
  const sy = ty >= 0 ? 1 : -1;
  const dx = Math.abs(tx);
  const dy = Math.abs(ty);
  let gx = 0;
  let gy = 0;
  let err = dx - dy;
  let prev: Cell | null = null;
  for (let i = 0; i <= n; i++) {
    const cy = gy + Math.round(Math.sin((i / Math.max(1, n)) * Math.PI) * sag);
    if (prev) {
      // 四连通：先横后竖（平射）或先竖后横（竖射）补上拐角那一格
      let px: number = prev[0];
      let py: number = prev[1];
      while (px !== gx || py !== cy) {
        if (flat ? px !== gx : py === cy) px += Math.sign(gx - px);
        else py += Math.sign(cy - py);
        add(line, px, py);
      }
    } else add(line, gx, cy);
    prev = [gx, cy];
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      gx += sx;
    }
    if (e2 < dx) {
      err += dx;
      gy += sy;
    }
  }
  // 两格粗：中心线是亮面，平射时往下、竖射时往右再铺一格舌粉（舌根那几格除外）
  const second = new Map<string, Cell>();
  if (!flying)
    for (const [x, y] of line.values()) {
      if (Math.abs(x) + Math.abs(y) < ROOT_THIN) continue;
      const ox = flat ? x : x + 1;
      const oy = flat ? y + 1 : y;
      if (!line.has(key(ox, oy))) add(second, ox, oy);
    }
  // 黏球：静止时是圆的，飞出时沿方向拉长（along 沿飞行方向，across 横过去）
  const ball = new Map<string, Cell>();
  const shine = new Map<string, Cell>();
  const half = flying ? 3 : 2;
  const wide = flying ? 1 : 2;
  for (let a = -half; a <= half; a++)
    for (let b = -wide; b <= wide; b++) {
      if (Math.abs(a) === half && Math.abs(b) === wide) continue;
      const x = flat ? tx + a : tx + b;
      const y = flat ? ty + b : ty + a;
      add(ball, x, y);
    }
  for (const [x, y] of [
    [tx - 1, ty - 1],
    [tx, ty - 1],
  ] as const)
    if (ball.has(key(x, y))) add(shine, x, y);
  const body = new Map([...line, ...second, ...ball]);
  const outline = new Map<string, Cell>();
  for (const [x, y] of body.values())
    for (const [ox, oy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const cx = x + ox;
      const cy = y + oy;
      if (body.has(key(cx, cy))) continue;
      // 舌根身后：精灵里原作的舌管从那里接过来
      if (cx * tx + cy * ty < 0 && Math.abs(cx) + Math.abs(cy) <= 1) continue;
      add(outline, cx, cy);
    }
  const lit = (c: Cell): boolean => line.has(key(c[0], c[1])) && !ball.has(key(c[0], c[1])) && !flying && Math.abs(c[0]) + Math.abs(c[1]) >= ROOT_THIN;
  const all = [...body.values()].filter(([x, y]) => !shine.has(key(x, y)));
  return { outline: [...outline.values()], core: all.filter((c) => !lit(c)), light: all.filter(lit), shine: [...shine.values()] };
}

/** 深色页面上身体的墨线会被提亮（PaletteRemapper），舌头的墨线跟着同一条规则走 */
const DARK_OUTLINE = toCss(darkThemeOutline(parseColor(TONGUE_OUTLINE)));

export class TongueProp implements SkillRenderLayer {
  /** 0 = 收在嘴里，1 = 舌尖到达目标 */
  extension = 0;
  #from: () => Point;
  #to: () => Point;
  readonly #scale: () => number;
  readonly #theme: () => 'light' | 'dark';

  constructor(from: () => Point, to: () => Point, scale: () => number, theme: () => 'light' | 'dark' = () => 'light') {
    this.#from = from;
    this.#to = to;
    this.#scale = scale;
    this.#theme = theme;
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
    const px = pixelCell(this.#scale());
    // 嘴给的是舌根那一格的中心：格子的左上角正好落在身体的像素格上
    const ox = a.x - px / 2;
    const oy = a.y - px / 2;
    const tx = Math.round((t.x - a.x) / px);
    const ty = Math.round((t.y - a.y) / px);
    if (tx === 0 && ty === 0) return null;
    const len = Math.hypot(t.x - a.x, t.y - a.y);
    // 飞出途中按整格往下垂一点，伸到头时拉成直线
    const sag = Math.round((Math.min(10, len * 0.05) * Math.max(0, 1 - this.extension)) / px);
    // 还在飞（没到头或正弹回来）时舌头拉细、黏球甩长；粘住后才是两格粗、圆黏球
    const flying = this.extension < 0.97 || this.extension > 1.03;
    const cells = tongueCells(tx, ty, sag, flying);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    let x0 = 0;
    let y0 = 0;
    let x1 = 0;
    let y1 = 0;
    const paint = (list: ReadonlyArray<Cell>, color: string): void => {
      ctx.fillStyle = color;
      for (const [cx, cy] of list) {
        ctx.fillRect(ox + cx * px, oy + cy * px, px, px);
        x0 = Math.min(x0, cx);
        y0 = Math.min(y0, cy);
        x1 = Math.max(x1, cx);
        y1 = Math.max(y1, cy);
      }
    };
    paint(cells.outline, this.#theme() === 'dark' ? DARK_OUTLINE : TONGUE_OUTLINE);
    paint(cells.core, TONGUE_COLOR);
    paint(cells.light, TONGUE_LIGHT);
    paint(cells.shine, TONGUE_SHINE);
    ctx.restore();
    return { x: ox + x0 * px, y: oy + y0 * px, width: (x1 - x0 + 1) * px, height: (y1 - y0 + 1) * px };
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
