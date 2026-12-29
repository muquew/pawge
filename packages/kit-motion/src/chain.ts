import type { PhysicsChain, PhysicsChainFactory, PhysicsChainRoot, PhysicsChainSpec } from '@pawge/contracts';
import { FIXED_DT } from './params.js';

const GRAVITY = 1800;
/** 根节点位移向链节传递的惯性比例按 amplitude 放大（情绪耦合：开心时摆得更欢） */
const MAX_AMPLITUDE = 1.6;
/** 根部一帧里挪得比这还快（px/s），就不是在动，是换了地方（窗口变了大小、页面重排）：整条跟着搬，不甩出去 */
const CARRIED_SPEED = 8000;
const FRAME_SEC = 1 / 60;

/**
 * 只旋转不拉伸的 Verlet 物理链（蓝图 2.3、8.3 第 3 条）。
 * 每个 120Hz 子步：Verlet 积分 → 按情绪缩放的角刚度回复静止形状 → 弯折角钳制 → 逐节“跟随上一节”恢复固定节长。
 * 节长在每个子步末都严格等于 segmentLengthPx，因此无论帧率与受力如何，链都不会被拉长。
 */
export class VerletChain implements PhysicsChain {
  readonly #spec: PhysicsChainSpec;
  readonly #n: number;
  readonly #x: Float64Array;
  readonly #y: Float64Array;
  readonly #px: Float64Array;
  readonly #py: Float64Array;
  readonly #ang: Float64Array;
  #acc = 0;
  /** 飘动相位时钟（秒，按子步推进，与帧率无关） */
  #t = 0;
  #root: PhysicsChainRoot = { x: 0, y: 0, angleRad: 0 };
  #prevRoot: PhysicsChainRoot = this.#root;
  #nodes: Array<{ x: number; y: number }>;
  #angles: number[];

  constructor(spec: PhysicsChainSpec) {
    this.#spec = spec;
    this.#n = Math.max(1, Math.floor(spec.segments));
    const m = this.#n + 1;
    this.#x = new Float64Array(m);
    this.#y = new Float64Array(m);
    this.#px = new Float64Array(m);
    this.#py = new Float64Array(m);
    this.#ang = new Float64Array(this.#n);
    this.#nodes = Array.from({ length: m }, () => ({ x: 0, y: 0 }));
    this.#angles = new Array<number>(this.#n).fill(0);
    this.reset(this.#root);
  }

  get nodes(): ReadonlyArray<{ readonly x: number; readonly y: number }> {
    return this.#nodes;
  }

  get angles(): ReadonlyArray<number> {
    return this.#angles;
  }

  reset(root: PhysicsChainRoot): void {
    this.#root = root;
    this.#prevRoot = root;
    this.#acc = 0;
    let a = root.angleRad;
    this.#x[0] = root.x;
    this.#y[0] = root.y;
    for (let i = 1; i <= this.#n; i++) {
      a += this.#spec.restAngleRad * (root.mirror ?? 1);
      this.#x[i] = (this.#x[i - 1] ?? 0) + Math.cos(a) * this.#spec.segmentLengthPx;
      this.#y[i] = (this.#y[i - 1] ?? 0) + Math.sin(a) * this.#spec.segmentLengthPx;
      this.#ang[i - 1] = a;
    }
    this.#px.set(this.#x);
    this.#py.set(this.#y);
    this.#publish();
  }

  impulse(vx: number, vy: number): void {
    for (let i = 1; i <= this.#n; i++) {
      const k = i / this.#n;
      this.#px[i] = (this.#px[i] ?? 0) - vx * FIXED_DT * k;
      this.#py[i] = (this.#py[i] ?? 0) - vy * FIXED_DT * k;
    }
  }

  step(dt: number, root: PhysicsChainRoot, mood: { readonly stiffness: number; readonly amplitude: number }): void {
    if (!(dt > 0)) return;
    const moved = Math.hypot(root.x - this.#prevRoot.x, root.y - this.#prevRoot.y);
    if (moved > CARRIED_SPEED * Math.max(dt, FRAME_SEC)) this.#carry(root.x - this.#prevRoot.x, root.y - this.#prevRoot.y);
    const from = this.#prevRoot;
    const acc0 = this.#acc;
    this.#acc += dt;
    const steps = Math.floor((this.#acc + 1e-9) / FIXED_DT);
    for (let s = 1; s <= steps; s++) {
      // 第 s 个子步发生在本帧开始后 (s·Δ − acc0) 秒：按该时刻在上一帧与本帧的根之间插值，
      // 使链看到的根运动与帧率无关
      const u = Math.min(1, Math.max(0, (s * FIXED_DT - acc0) / dt));
      this.#substep({ x: from.x + (root.x - from.x) * u, y: from.y + (root.y - from.y) * u, angleRad: lerpAngle(from.angleRad, root.angleRad, u), mirror: root.mirror }, mood);
      this.#acc -= FIXED_DT;
    }
    this.#prevRoot = root;
    this.#root = root;
    this.#publish();
  }

  #carry(dx: number, dy: number): void {
    for (let i = 0; i <= this.#n; i++) {
      this.#x[i] = (this.#x[i] ?? 0) + dx;
      this.#y[i] = (this.#y[i] ?? 0) + dy;
      this.#px[i] = (this.#px[i] ?? 0) + dx;
      this.#py[i] = (this.#py[i] ?? 0) + dy;
    }
    this.#prevRoot = { ...this.#prevRoot, x: this.#prevRoot.x + dx, y: this.#prevRoot.y + dy };
  }

  #substep(root: PhysicsChainRoot, mood: { readonly stiffness: number; readonly amplitude: number }): void {
    const spec = this.#spec;
    const len = spec.segmentLengthPx;
    const amp = Math.min(MAX_AMPLITUDE, Math.max(0, mood.amplitude));
    const dxRoot = root.x - (this.#x[0] ?? 0);
    const dyRoot = root.y - (this.#y[0] ?? 0);
    this.#x[0] = root.x;
    this.#y[0] = root.y;
    this.#px[0] = root.x;
    this.#py[0] = root.y;
    const g = GRAVITY * spec.gravityScale * FIXED_DT * FIXED_DT;
    const damp = Math.min(1, Math.max(0, spec.damping));
    for (let i = 1; i <= this.#n; i++) {
      const x = this.#x[i] ?? 0;
      const y = this.#y[i] ?? 0;
      // amplitude > 1：根节点位移额外留一部分在链节上，惯性拖拽更明显；< 1 则跟得更紧
      const lag = (amp - 1) * (i / this.#n);
      const vx = (x - (this.#px[i] ?? 0)) * damp - dxRoot * lag;
      const vy = (y - (this.#py[i] ?? 0)) * damp - dyRoot * lag;
      this.#px[i] = x;
      this.#py[i] = y;
      this.#x[i] = x + vx;
      this.#y[i] = y + vy + g;
    }
    const k = Math.min(1, Math.max(0, spec.stiffness * mood.stiffness));
    const wave = spec.wave;
    this.#t += FIXED_DT;
    const w = wave ? 2 * Math.PI * wave.freqHz * this.#t : 0;
    let parentAngle = root.angleRad;
    for (let i = 1; i <= this.#n; i++) {
      const ax = this.#x[i - 1] ?? 0;
      const ay = this.#y[i - 1] ?? 0;
      let a = Math.atan2((this.#y[i] ?? 0) - ay, (this.#x[i] ?? 0) - ax);
      const flutter = wave ? wave.ampRad * amp * Math.sin(w - i * wave.phasePerSeg) : 0;
      const rest = parentAngle + (spec.restAngleRad + flutter) * (root.mirror ?? 1);
      let rel = wrap(a - rest);
      rel -= rel * k;
      const bendLimit = spec.maxBendRad;
      const fromParent = wrap(rest + rel - parentAngle);
      const clamped = Math.max(-bendLimit, Math.min(bendLimit, fromParent));
      a = parentAngle + clamped;
      // 跟随上一节：严格恢复节长（只旋转不拉伸）
      this.#x[i] = ax + Math.cos(a) * len;
      this.#y[i] = ay + Math.sin(a) * len;
      this.#ang[i - 1] = a;
      parentAngle = a;
    }
  }

  #publish(): void {
    for (let i = 0; i <= this.#n; i++) {
      const node = this.#nodes[i];
      if (node) {
        node.x = this.#x[i] ?? 0;
        node.y = this.#y[i] ?? 0;
      }
    }
    for (let i = 0; i < this.#n; i++) this.#angles[i] = this.#ang[i] ?? 0;
  }
}

function wrap(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(a: number, b: number, u: number): number {
  return a + wrap(b - a) * u;
}

/** 物理链工厂：宠物包组装时注入躯体后端（实施计划 G14） */
export const createVerletChain: PhysicsChainFactory = (spec) => new VerletChain(spec);
