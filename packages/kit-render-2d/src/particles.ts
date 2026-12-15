import type { Rect2D } from '@pawge/contracts';

/** 近景粒子种类：火花、尘土、音符（社交）、爱心（摸摸）、星星、纸屑 */
export type ParticleKind = 'spark' | 'dust' | 'note' | 'heart' | 'star' | 'paper';
const KINDS: ReadonlyArray<ParticleKind> = ['spark', 'dust', 'note', 'heart', 'star', 'paper'];

export interface EmitOptions {
  readonly count?: number | undefined;
  /** 初速度大小（px/s）与扩散角（弧度，以 angle 为中心） */
  readonly speed?: number | undefined;
  readonly angle?: number | undefined;
  readonly spread?: number | undefined;
  readonly lifeSec?: number | undefined;
  readonly sizePx?: number | undefined;
  /** 重力（px/s²，负值向上飘） */
  readonly gravity?: number | undefined;
  readonly color?: readonly [number, number, number] | undefined;
}

export const PARTICLE_CAPACITY = 120;

/**
 * 120 粒子零 GC 粒子池（蓝图 8.1 第 3 条）：全部状态预分配在定长 TypedArray 里，
 * 发射、步进、绘制都不分配对象；满了就覆盖最老的粒子。
 */
export class ParticlePool {
  readonly capacity: number;
  readonly #x: Float32Array;
  readonly #y: Float32Array;
  readonly #vx: Float32Array;
  readonly #vy: Float32Array;
  readonly #age: Float32Array;
  readonly #life: Float32Array;
  readonly #size: Float32Array;
  readonly #grav: Float32Array;
  readonly #rot: Float32Array;
  readonly #kind: Uint8Array;
  /** 颜色字符串在发射时生成一次，绘制时不再拼接 */
  readonly #css: string[];
  #next = 0;
  #alive = 0;
  readonly #random: () => number;

  constructor(capacity: number = PARTICLE_CAPACITY, random: () => number = Math.random) {
    this.capacity = capacity;
    this.#x = new Float32Array(capacity);
    this.#y = new Float32Array(capacity);
    this.#vx = new Float32Array(capacity);
    this.#vy = new Float32Array(capacity);
    this.#age = new Float32Array(capacity);
    this.#life = new Float32Array(capacity);
    this.#size = new Float32Array(capacity);
    this.#grav = new Float32Array(capacity);
    this.#rot = new Float32Array(capacity);
    this.#kind = new Uint8Array(capacity);
    this.#css = new Array<string>(capacity).fill('#fff');
    this.#random = random;
  }

  get alive(): number {
    return this.#alive;
  }

  emit(kind: ParticleKind, x: number, y: number, o: EmitOptions = {}): void {
    const count = Math.min(this.capacity, Math.max(1, Math.floor(o.count ?? 6)));
    const speed = o.speed ?? 120;
    const angle = o.angle ?? -Math.PI / 2;
    const spread = o.spread ?? Math.PI / 2;
    const life = o.lifeSec ?? 0.8;
    const size = o.sizePx ?? 4;
    const g = o.gravity ?? (kind === 'note' || kind === 'heart' ? -60 : 600);
    const c = o.color ?? defaultColor(kind);
    // 同一批粒子共用一个颜色串
    const css = `rgb(${String(c[0])},${String(c[1])},${String(c[2])})`;
    for (let n = 0; n < count; n++) {
      const i = this.#next;
      this.#next = (this.#next + 1) % this.capacity;
      if (this.#life[i] === 0 || (this.#age[i] ?? 0) >= (this.#life[i] ?? 0)) this.#alive++;
      const a = angle + (this.#random() - 0.5) * spread;
      const v = speed * (0.6 + this.#random() * 0.6);
      this.#x[i] = x;
      this.#y[i] = y;
      this.#vx[i] = Math.cos(a) * v;
      this.#vy[i] = Math.sin(a) * v;
      this.#age[i] = 0;
      this.#life[i] = life * (0.8 + this.#random() * 0.4);
      this.#size[i] = size * (0.8 + this.#random() * 0.4);
      this.#grav[i] = g;
      this.#rot[i] = this.#random() * Math.PI * 2;
      this.#kind[i] = KINDS.indexOf(kind);
      this.#css[i] = css;
    }
    this.#alive = Math.min(this.capacity, this.#alive);
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    let alive = 0;
    for (let i = 0; i < this.capacity; i++) {
      const life = this.#life[i] ?? 0;
      const age = this.#age[i] ?? 0;
      if (life === 0 || age >= life) continue;
      const na = age + dt;
      this.#age[i] = na;
      if (na >= life) continue;
      alive++;
      const vy = (this.#vy[i] ?? 0) + (this.#grav[i] ?? 0) * dt;
      this.#vy[i] = vy;
      const vx = (this.#vx[i] ?? 0) * (1 - 1.2 * dt);
      this.#vx[i] = vx;
      this.#x[i] = (this.#x[i] ?? 0) + vx * dt;
      this.#y[i] = (this.#y[i] ?? 0) + vy * dt;
      this.#rot[i] = (this.#rot[i] ?? 0) + vx * 0.01 * dt;
    }
    this.#alive = alive;
  }

  clear(): void {
    this.#life.fill(0);
    this.#age.fill(0);
    this.#alive = 0;
  }

  /** 绘制全部存活粒子，返回内容包围盒（无粒子时 null） */
  render(ctx: CanvasRenderingContext2D): Rect2D | null {
    if (this.#alive === 0) return null;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < this.capacity; i++) {
      const life = this.#life[i] ?? 0;
      const age = this.#age[i] ?? 0;
      if (life === 0 || age >= life) continue;
      const x = this.#x[i] ?? 0;
      const y = this.#y[i] ?? 0;
      const s = this.#size[i] ?? 4;
      const u = age / life;
      ctx.globalAlpha = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85;
      ctx.fillStyle = this.#css[i] ?? '#fff';
      drawShape(ctx, KINDS[this.#kind[i] ?? 0] ?? 'spark', x, y, s, this.#rot[i] ?? 0);
      if (x - s < x0) x0 = x - s;
      if (y - s < y0) y0 = y - s;
      if (x + s > x1) x1 = x + s;
      if (y + s > y1) y1 = y + s;
    }
    ctx.globalAlpha = 1;
    return x1 >= x0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
  }
}

function defaultColor(kind: ParticleKind): readonly [number, number, number] {
  switch (kind) {
    case 'spark':
      return [255, 214, 102];
    case 'dust':
      return [180, 170, 160];
    case 'note':
      return [96, 140, 255];
    case 'heart':
      return [255, 105, 135];
    case 'star':
      return [255, 236, 140];
    case 'paper':
      return [245, 240, 225];
  }
}

function drawShape(ctx: CanvasRenderingContext2D, kind: ParticleKind, x: number, y: number, s: number, rot: number): void {
  ctx.beginPath();
  switch (kind) {
    case 'heart': {
      const k = s * 0.5;
      ctx.moveTo(x, y + k);
      ctx.bezierCurveTo(x - s, y - k * 0.2, x - k, y - s, x, y - k * 0.4);
      ctx.bezierCurveTo(x + k, y - s, x + s, y - k * 0.2, x, y + k);
      break;
    }
    case 'note':
      ctx.ellipse(x, y, s * 0.55, s * 0.4, -0.4, 0, Math.PI * 2);
      ctx.rect(x + s * 0.38, y - s * 1.6, s * 0.18, s * 1.6);
      break;
    case 'star':
      for (let k = 0; k < 10; k++) {
        const r = k % 2 === 0 ? s : s * 0.45;
        const a = rot + (k * Math.PI) / 5;
        if (k === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ctx.closePath();
      break;
    case 'paper': {
      const c = Math.cos(rot) * s;
      const d = Math.sin(rot) * s * 0.6;
      ctx.moveTo(x - c, y - d);
      ctx.lineTo(x + d, y - c * 0.6);
      ctx.lineTo(x + c, y + d);
      ctx.lineTo(x - d, y + c * 0.6);
      ctx.closePath();
      break;
    }
    case 'spark':
    case 'dust':
      ctx.arc(x, y, s * 0.5, 0, Math.PI * 2);
      break;
  }
  ctx.fill();
}
