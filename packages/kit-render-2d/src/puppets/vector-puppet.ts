import type { ContactMarker, PhysicsChain, PuppetFrameInput } from '@pawge/contracts';
import type { ExpressionState } from '../expression.js';
import type { GazeState } from '../gaze.js';
import type { PaletteRemapper } from '../palette.js';
import { ClipClock, type ClipTiming } from './clip-clock.js';
import { PuppetBase, type ChainAnchor, type ChainSlot, type LocalBox, type PuppetBaseOptions } from './puppet-base.js';

/** 程序化矢量躯体的绘制状态：后端每帧把它交给 VectorBody */
export interface VectorDrawState {
  readonly pose: string;
  /** 片段时间（秒）与归一化进度 */
  readonly time: number;
  readonly progress: number;
  readonly poseTime: number;
  readonly input: PuppetFrameInput;
  /** 与上一姿态交叉淡化的进度 [0, 1] */
  readonly blend: number;
  readonly previousPose: string;
  readonly gaze: GazeState;
  readonly expression: ExpressionState;
  readonly palette: PaletteRemapper;
  readonly heightPx: number;
  /** 脚下离窗口（看得见的那块）的下沿还有多远（角色像素）：站在窗口下沿上是 0。垂到脚底线以下的东西（坐着的腿）比这长就画不全 */
  readonly roomBelowPx?: number | undefined;
}

/**
 * 程序化矢量躯体（蓝图 2.3：纯 TS 几何与参数化形变）。宠物包可以完整自定义；
 * 不提供时使用内置的 createSoftBody（一体式软糯小团子），它实现全部必备与动作姿态。
 */
export interface VectorBody {
  readonly poses: ReadonlyArray<string>;
  readonly expressions: ReadonlyArray<string>;
  readonly markers: ReadonlyArray<ContactMarker>;
  timing(pose: string): ClipTiming;
  box(state: VectorDrawState): LocalBox;
  paintBox?(state: VectorDrawState): LocalBox;
  head?(state: VectorDrawState): { readonly x: number; readonly y: number };
  /**
   * How high the drawing goes over the head (local y, negative is up), when something sticks out of the box there: a
   * hat, a clip, ears. Speech bubbles stay above it; the box, and with it what the pet bumps into, stays as it is.
   */
  crown?(state: VectorDrawState): number;
  /** Its feet are out of sight behind the edge it stands at, looking out over it: no shadow lies under them */
  hidesFeet?(state: VectorDrawState): boolean;
  /**
   * Once a frame, before anything is asked of this frame: move what swings after the body (springs for a loose hat, a
   * card that sways on when it stops). `scale` is world pixels per character pixel, for `state.input.vx` and `vy`.
   */
  step?(dt: number, state: VectorDrawState, scale: number): void;
  draw(ctx: CanvasRenderingContext2D, state: VectorDrawState): void;
  /** 外观签名（姿态之外影响轮廓的离散状态） */
  key?(state: VectorDrawState): string;
  readonly chains?: ReadonlyArray<ChainSlot> | undefined;
  chainAnchor?(id: string, state: VectorDrawState, out: ChainAnchor): void;
  /**
   * Where a chain is drawn, in world coordinates, when that is not simply its physics nodes (a ribbon that reaches
   * the ground runs on along it). The paint bounds follow this path, and `drawChain` is given it as `nodes`.
   */
  chainPath?(slot: ChainSlot, nodes: ReadonlyArray<{ readonly x: number; readonly y: number }>, scale: number, state: VectorDrawState): ReadonlyArray<{ readonly x: number; readonly y: number }>;
  /**
   * Draw a physics chain yourself (a tassel, a tail with a tip, a cord). `ctx` is in world coordinates;
   * `scale` converts character pixels to world pixels. Without it the chain is drawn as a tapered ribbon.
   */
  drawChain?(ctx: CanvasRenderingContext2D, slot: ChainSlot, nodes: ReadonlyArray<{ readonly x: number; readonly y: number }>, scale: number, state: VectorDrawState): void;
}

export interface ProceduralVectorPuppetOptions extends Pick<PuppetBaseOptions, 'character' | 'chainFactory' | 'random'> {
  readonly body?: VectorBody | undefined;
}

const BLEND_SEC = 0.14;

export class ProceduralVectorPuppet extends PuppetBase {
  readonly #body: VectorBody;
  readonly #clock = new ClipClock();
  readonly #emit = (m: ContactMarker): void => {
    this.emit(m);
  };
  #previous = 'idle';
  #blend = 1;
  #state: VectorDrawState | null = null;

  constructor(opts: ProceduralVectorPuppetOptions) {
    const body = opts.body ?? createSoftBody();
    super({ ...opts, poses: body.poses, expressions: body.expressions, markers: body.markers, turn: 'flip', paletteOverride: true });
    this.#body = body;
  }

  protected enterPose(pose: string, input: PuppetFrameInput): void {
    this.#previous = this.#state?.pose ?? pose;
    this.#blend = this.#state ? 0 : 1;
    this.#clock.start(this.#body.timing(pose), this.#emit, input.gaitPhase);
  }

  protected advance(dt: number, input: PuppetFrameInput): void {
    if (this.poseTime > 0) this.#clock.step(dt, input.gaitPhase, this.#emit);
    this.#blend = Math.min(1, this.#blend + dt / BLEND_SEC);
    const seen = this.viewport?.visible;
    this.#state = {
      pose: this.pose,
      time: this.#clock.time,
      progress: this.#clock.progress,
      poseTime: this.poseTime,
      input,
      blend: this.#blend,
      previousPose: this.#previous,
      gaze: this.gaze,
      expression: this.expression,
      palette: this.palette,
      heightPx: this.character.heightPx,
      roomBelowPx: seen ? Math.max(0, seen.y + seen.height - input.y) / this.scaleFactor() : undefined,
    };
    this.#body.step?.(dt, this.#state, this.scaleFactor());
  }

  #s(): VectorDrawState {
    if (!this.#state) throw new Error('ProceduralVectorPuppet：step 之前不能绘制');
    // 视线与表情在 advance 之后才更新，这里取最新值
    return { ...this.#state, gaze: this.gaze, expression: this.expression };
  }

  protected localBox(): LocalBox {
    return this.#body.box(this.#s());
  }

  protected override localPaintBox(): LocalBox {
    const s = this.#s();
    if (this.#body.paintBox) return this.#body.paintBox(s);
    const b = this.#body.box(s);
    return { left: b.left - 4, top: b.top - 4, right: b.right + 4, bottom: b.bottom + 2 };
  }

  protected override headLocal(): { readonly x: number; readonly y: number } {
    return this.#state && this.#body.head ? this.#body.head(this.#s()) : super.headLocal();
  }

  protected override crownLocal(): number {
    return this.#state && this.#body.crown ? this.#body.crown(this.#s()) : super.crownLocal();
  }

  hidesFeet(): boolean {
    return this.#state !== null && this.#body.hidesFeet?.(this.#s()) === true;
  }

  protected drawLocal(ctx: CanvasRenderingContext2D): void {
    this.#body.draw(ctx, this.#s());
  }

  protected visualKey(): string {
    const s = this.#state;
    if (!s) return '';
    return `${s.pose}|${String(Math.round(s.progress * 12))}|${String(Math.round(s.blend * 4))}|${this.#body.key?.(s) ?? ''}`;
  }

  protected override chainSlots(): ReadonlyArray<ChainSlot> {
    return this.#body.chains ?? [];
  }

  protected override chainAnchor(id: string, out: ChainAnchor): void {
    if (this.#state && this.#body.chainAnchor) this.#body.chainAnchor(id, this.#s(), out);
    else super.chainAnchor(id, out);
  }

  protected override chainPath(slot: ChainSlot, chain: PhysicsChain): ReadonlyArray<{ readonly x: number; readonly y: number }> {
    if (this.#state && this.#body.chainPath) return this.#body.chainPath(slot, this.rootedNodes(slot, chain), this.scaleFactor(), this.#s());
    return super.chainPath(slot, chain);
  }

  protected override drawChain(ctx: CanvasRenderingContext2D, slot: ChainSlot, chain: PhysicsChain): void {
    if (this.#state && this.#body.drawChain) this.#body.drawChain(ctx, slot, this.chainPath(slot, chain), this.scaleFactor(), this.#s());
    else super.drawChain(ctx, slot, chain);
  }
}

export function createProceduralVectorPuppet(opts: ProceduralVectorPuppetOptions): ProceduralVectorPuppet {
  return new ProceduralVectorPuppet(opts);
}

// ———————————————— 内置软团子躯体 ————————————————

/** 姿态参数：长度以站立高度 H 为单位，角度为弧度（手臂 0 = 自然下垂，正值向前上方抬起） */
export interface SoftPose {
  readonly height: number; // 躯干高度系数（蹲下 < 1）
  readonly width: number;
  readonly lean: number; // 前倾
  readonly armF: number; // 前臂（朝向一侧）
  readonly armB: number; // 后臂
  readonly lift: number; // 躯干离脚的抬升（H）
  readonly legs: 'stand' | 'tuck' | 'dangle' | 'sit' | 'none';
  readonly cycle: number; // 循环周期（秒）
  readonly loop: boolean;
  /** 周期内动作摆幅：手臂摆角、上下起伏（H） */
  readonly swing: number;
  readonly bob: number;
  readonly markers: ReadonlyArray<{ readonly marker: ContactMarker; readonly at: number }>;
  readonly gait?: boolean;
}

const P = (o: Partial<SoftPose>): SoftPose => ({
  height: 1,
  width: 1,
  lean: 0,
  armF: 0.25,
  armB: 0.25,
  lift: 0,
  legs: 'stand',
  cycle: 1.6,
  loop: true,
  swing: 0,
  bob: 0.01,
  markers: [],
  ...o,
});

const SOFT_POSES: Readonly<Record<string, SoftPose>> = {
  idle: P({ cycle: 2.4, bob: 0.012 }),
  walk: P({ cycle: 0.8, swing: 0.5, bob: 0.02, gait: true, markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.4 }] }),
  run: P({ cycle: 0.5, swing: 0.9, bob: 0.035, lean: 0.18, armF: 0.6, armB: 0.6, gait: true, markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.25 }] }),
  jump: P({ height: 1.05, width: 0.92, armF: 2.4, armB: 2.2, legs: 'tuck', lift: 0.08, bob: 0 }),
  fall: P({ height: 1.04, width: 0.94, armF: 2.8, armB: 2.8, legs: 'dangle', swing: 0.25, cycle: 0.4, bob: 0 }),
  land: P({ height: 0.82, width: 1.14, armF: 0.9, armB: 0.9, loop: false, cycle: 0.35, markers: [{ marker: 'landImpact', at: 0 }] }),
  climb: P({ armF: 2.7, armB: 2.1, lean: -0.1, swing: 0.5, cycle: 0.7, gait: true, markers: [{ marker: 'footDown', at: 0.35 }] }),
  hang: P({ height: 1.08, width: 0.88, armF: 3.0, armB: 3.0, legs: 'dangle', swing: 0.1, cycle: 2 }),
  sit: P({ height: 0.78, width: 1.06, legs: 'sit', armF: 0.35, armB: 0.2, cycle: 3 }),
  lie: P({ height: 0.52, width: 1.42, legs: 'none', armF: 1.3, armB: 0.2, cycle: 3.2, bob: 0.008 }),
  sleep: P({ height: 0.48, width: 1.42, legs: 'none', armF: 1.4, armB: 0.2, cycle: 3.6, bob: 0.014 }),
  dragged: P({ height: 1.1, width: 0.9, armF: 2.9, armB: 2.9, legs: 'dangle', swing: 0.35, cycle: 0.6, bob: 0 }),
  thrown: P({ height: 1.02, width: 0.95, armF: 2.2, armB: 1.6, legs: 'tuck', swing: 0.6, cycle: 0.3, bob: 0 }),
  dizzy: P({ swing: 0.4, cycle: 0.9, armF: 0.8, armB: 0.8, bob: 0.015 }),
  peek: P({ lean: 0.28, armF: 1.8, armB: 0.3, cycle: 2.2 }),
  coverEyes: P({ height: 0.94, armF: 2.5, armB: 2.5, cycle: 2 }),
  turnAway: P({ lean: -0.12, armF: 0.2, armB: 0.2, cycle: 2 }),
  interrupted: P({ height: 1.04, width: 0.96, armF: 1.4, armB: 1.2, loop: false, cycle: 0.4, bob: 0 }),
  wave: P({ armF: 2.6, swing: 0.5, cycle: 0.5 }),
  cheer: P({ height: 1.04, armF: 2.7, armB: 2.7, swing: 0.25, cycle: 0.45, bob: 0.03 }),
  stretch: P({ height: 1.08, width: 0.92, armF: 3.0, armB: 3.0, loop: false, cycle: 1.4 }),
  look: P({ lean: 0.08, armF: 1.9, cycle: 2.4 }),
  read: P({ height: 0.98, armF: 1.3, armB: 1.3, lean: 0.06, cycle: 3 }),
  shrug: P({ armF: 1.2, armB: 1.2, swing: 0.2, cycle: 1, loop: false }),
  windup: P({ height: 0.9, width: 1.06, lean: -0.22, armF: -0.6, armB: 0.9, cycle: 0.6, loop: false }),
  stomp: P({ height: 0.92, width: 1.08, armF: 0.9, armB: 0.9, cycle: 0.6, markers: [{ marker: 'footDown', at: 0.3 }] }),
  press: P({ lean: 0.2, armF: 1.1, armB: 1.0, swing: 0.4, cycle: 0.8, markers: [{ marker: 'handHit', at: 0.25 }] }),
  push: P({ lean: 0.3, armF: 1.55, armB: 1.5, swing: 0.2, cycle: 0.8, markers: [{ marker: 'handHit', at: 0.25 }] }),
  pull: P({ lean: -0.26, armF: 1.5, armB: 1.45, swing: 0.2, cycle: 0.8, markers: [{ marker: 'grabClose', at: 0.25 }] }),
  grab: P({ lean: 0.16, armF: 1.6, armB: 0.6, cycle: 1, markers: [{ marker: 'grabClose', at: 0.2 }] }),
  carry: P({ height: 0.96, armF: 2.6, armB: 2.6, cycle: 1, markers: [{ marker: 'grabClose', at: 0.2 }] }),
  toss: P({ lean: -0.1, armF: 2.8, armB: 2.2, swing: 0.6, cycle: 1, markers: [{ marker: 'release', at: 0.3 }] }),
  catch: P({ armF: 2.2, armB: 2.2, cycle: 1, markers: [{ marker: 'grabClose', at: 0.2 }] }),
  kick: P({ lean: -0.1, armF: 0.9, armB: 0.6, cycle: 0.8, markers: [{ marker: 'footDown', at: 0.25 }] }),
  lick: P({ lean: 0.14, armF: 0.4, armB: 0.3, cycle: 0.8, markers: [{ marker: 'tongueReach', at: 0.15 }, { marker: 'tongueRetract', at: 0.45 }] }),
};

const SOFT_EXPRESSIONS = ['neutral', 'happy', 'joy', 'curious', 'focused', 'surprised', 'shy', 'sleepy', 'annoyed', 'sad', 'dizzy', 'love'] as const;
const SOFT_MARKERS: ReadonlyArray<ContactMarker> = ['footDown', 'handHit', 'grabClose', 'release', 'tongueReach', 'tongueRetract', 'landImpact'];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function softPose(name: string): SoftPose {
  return SOFT_POSES[name] ?? P({});
}

/** 软团子实现的姿态（全部必备与动作姿态） */
export const SOFT_POSE_NAMES: ReadonlyArray<string> = Object.keys(SOFT_POSES);

/**
 * 软团子的姿态语法（时长、循环、驱动方式与接触标记），供宠物包自定义矢量躯体复用：
 * 换外形不必重新调一遍全部姿态的节奏与接触时机。
 */
export function softPoseTiming(pose: string): ClipTiming {
  const p = softPose(pose);
  return { duration: p.cycle, loop: p.loop, drive: p.gait ? 'gait' : 'time', markers: p.markers.map((m) => ({ marker: m.marker, at: m.at * p.cycle })) };
}

export interface SoftPoseParams {
  readonly height: number;
  readonly width: number;
  readonly lean: number;
  readonly armF: number;
  readonly armB: number;
  readonly lift: number;
  readonly bob: number;
  readonly swingPhase: number;
  readonly pose: SoftPose;
}

/** 当前帧插值后的姿态参数（与上一姿态平滑交叉淡化）；自定义矢量躯体可直接用它驱动自己的外形 */
export function softPoseParams(s: VectorDrawState): SoftPoseParams {
  return params(s);
}

/** 当前帧插值后的姿态参数 */
function params(s: VectorDrawState): { height: number; width: number; lean: number; armF: number; armB: number; lift: number; bob: number; swingPhase: number; pose: SoftPose } {
  const cur = softPose(s.pose);
  const prev = softPose(s.previousPose);
  const t = s.blend * s.blend * (3 - 2 * s.blend);
  const phase = cur.gait ? s.input.gaitPhase : cur.loop ? s.time / cur.cycle : Math.min(1, s.time / cur.cycle);
  const wave = Math.sin(phase * Math.PI * 2);
  return {
    height: lerp(prev.height, cur.height, t),
    width: lerp(prev.width, cur.width, t),
    lean: lerp(prev.lean, cur.lean, t),
    armF: lerp(prev.armF, cur.armF, t) + wave * cur.swing,
    armB: lerp(prev.armB, cur.armB, t) - wave * cur.swing,
    lift: lerp(prev.lift, cur.lift, t),
    bob: Math.abs(wave) * cur.bob,
    swingPhase: phase,
    pose: cur,
  };
}

/**
 * 内置软团子：一体式身体 + 短手短脚，五官按表情绘制，只按色板令牌取色。
 * 尺寸全部以 heightPx 推导，站立高度严格等于 heightPx。
 */
export function createSoftBody(): VectorBody {
  return {
    poses: Object.keys(SOFT_POSES),
    expressions: SOFT_EXPRESSIONS,
    markers: SOFT_MARKERS,
    timing: softPoseTiming,
    box(s) {
      const H = s.heightPx;
      const k = params(s);
      const w = H * 0.36 * k.width;
      const top = -H * (k.height + k.lift + k.bob);
      return { left: -w, top, right: w, bottom: 0 };
    },
    paintBox(s) {
      const H = s.heightPx;
      const k = params(s);
      const w = H * 0.36 * k.width;
      const arm = H * 0.3;
      const top = -H * (k.height + k.lift + k.bob);
      return { left: -w - arm, top: top - arm * 0.9, right: w + arm, bottom: 2 };
    },
    head(s) {
      const k = params(s);
      return { x: 0, y: -s.heightPx * (k.height * 0.66 + k.lift) };
    },
    key(s) {
      return s.expression.dominant;
    },
    draw(ctx, s) {
      drawSoft(ctx, s);
    },
  };
}

function drawSoft(ctx: CanvasRenderingContext2D, s: VectorDrawState): void {
  const H = s.heightPx;
  const k = params(s);
  const pal = s.palette;
  const lw = Math.max(1.5, H * 0.035);
  const bodyH = H * (k.height - 0.12); // 身体（不含脚）
  const bottom = -H * (0.12 + k.lift + k.bob);
  const cx = 0;
  const cy = bottom - bodyH / 2;
  const rx = H * 0.36 * k.width;
  const ry = bodyH / 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = lw;
  ctx.strokeStyle = pal.css('outline');

  // 脚
  const footY = -H * 0.02;
  const gait = k.pose.gait ? Math.sin(s.input.gaitPhase * Math.PI * 2) : 0;
  ctx.fillStyle = pal.css('shade');
  if (k.pose.legs !== 'none') {
    for (const side of [-1, 1] as const) {
      let fx = side * rx * 0.45 + gait * side * H * 0.08;
      let fy = footY;
      if (k.pose.legs === 'tuck') fy = bottom + H * 0.02;
      else if (k.pose.legs === 'dangle') fy = footY + Math.sin(s.poseTime * 6 + side) * H * 0.015;
      else if (k.pose.legs === 'sit') {
        fx = side * rx * 0.55 + H * 0.06;
        fy = footY;
      }
      const lift = k.pose.gait && side * gait > 0 ? H * 0.04 * side * gait : 0;
      ctx.beginPath();
      ctx.moveTo(fx, bottom + H * 0.02);
      ctx.lineTo(fx, fy - lift - H * 0.04);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(fx + H * 0.03, fy - lift - H * 0.03, H * 0.07, H * 0.04, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.save();
  ctx.translate(cx, bottom);
  ctx.rotate(k.lean + (s.pose === 'dizzy' ? Math.sin(s.poseTime * 7) * 0.12 : 0));
  ctx.translate(-cx, -bottom);

  // 后臂
  drawArm(ctx, -rx * 0.75, cy + ry * 0.05, k.armB, H, pal.css('base'), true);

  // 身体
  ctx.fillStyle = pal.css('base');
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // 肚子色块（accent）
  ctx.fillStyle = pal.css('accent');
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(cx + rx * 0.12, cy + ry * 0.35, rx * 0.42, ry * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  drawFace(ctx, s, cx + rx * 0.18, cy - ry * 0.25, H);

  // 前臂
  drawArm(ctx, rx * 0.8, cy + ry * 0.05, k.armF, H, pal.css('base'), false);
  ctx.restore();
}

function drawArm(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, H: number, fill: string, back: boolean): void {
  // angle 0 = 自然下垂，π/2 = 平举向前，π = 举过头顶
  const len = H * 0.22;
  const ex = x + Math.sin(angle) * len;
  const ey = y + Math.cos(angle) * len;
  const outline = ctx.strokeStyle;
  ctx.save();
  if (back) ctx.globalAlpha = 0.85;
  ctx.lineWidth = H * 0.075;
  ctx.strokeStyle = outline;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.lineWidth = H * 0.045;
  ctx.strokeStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.restore();
}

function drawFace(ctx: CanvasRenderingContext2D, s: VectorDrawState, x: number, y: number, H: number): void {
  const pal = s.palette;
  const ex = H * 0.095;
  const er = H * 0.042;
  const e = s.expression.dominant;
  const open = s.pose === 'sleep' || s.pose === 'coverEyes' ? 0 : s.expression.eyeOpen;
  const gx = s.gaze.eyeX * er * 0.5;
  const gy = s.gaze.eyeY * er * 0.4;
  ctx.fillStyle = pal.css('outline');
  ctx.strokeStyle = pal.css('outline');
  ctx.lineWidth = Math.max(1.2, H * 0.025);
  for (const side of [-1, 1] as const) {
    const px = x + side * ex;
    ctx.beginPath();
    if (open < 0.2 || e === 'sleepy' || s.pose === 'sleep') {
      ctx.moveTo(px - er, y);
      ctx.quadraticCurveTo(px, y + er * 0.6, px + er, y);
      ctx.stroke();
    } else if (e === 'happy' || e === 'joy') {
      ctx.moveTo(px - er, y + er * 0.3);
      ctx.quadraticCurveTo(px, y - er * 1.1, px + er, y + er * 0.3);
      ctx.stroke();
    } else if (e === 'love') {
      heart(ctx, px, y, er * 1.2);
      ctx.fillStyle = pal.css('accent');
      ctx.fill();
      ctx.fillStyle = pal.css('outline');
    } else if (e === 'dizzy') {
      ctx.arc(px, y, er, 0, Math.PI * 1.6);
      ctx.moveTo(px + er * 0.4, y);
      ctx.arc(px, y, er * 0.4, 0, Math.PI * 1.6);
      ctx.stroke();
    } else if (e === 'annoyed' || e === 'focused') {
      ctx.ellipse(px + gx, y + gy + er * 0.2, er * 0.8, er * 0.55 * open, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(px - er * 1.1, y - er * (e === 'annoyed' ? 0.3 + side * 0.3 : 0.4));
      ctx.lineTo(px + er * 1.1, y - er * (e === 'annoyed' ? 0.3 - side * 0.3 : 0.4));
      ctx.stroke();
    } else {
      const r = e === 'surprised' ? er * 1.25 : e === 'curious' && side === 1 ? er * 1.15 : er;
      ctx.ellipse(px + gx, y + gy, r * 0.85, r * open, 0, 0, Math.PI * 2);
      ctx.fill();
      if (e === 'sad') {
        ctx.beginPath();
        ctx.moveTo(px - er, y - er * (1.3 - side * 0.3));
        ctx.lineTo(px + er, y - er * (1.3 + side * 0.3));
        ctx.stroke();
      }
    }
  }
  // 嘴
  const my = y + H * 0.085;
  ctx.beginPath();
  if (e === 'joy' || e === 'surprised') {
    ctx.ellipse(x, my, H * 0.035, H * (e === 'joy' ? 0.03 : 0.04), 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (e === 'sad' || e === 'annoyed') {
    ctx.moveTo(x - H * 0.04, my + H * 0.015);
    ctx.quadraticCurveTo(x, my - H * 0.02, x + H * 0.04, my + H * 0.015);
    ctx.stroke();
  } else if (s.pose === 'lick') {
    const reach = Math.max(0, Math.sin(Math.min(1, s.progress * 2) * Math.PI));
    ctx.strokeStyle = pal.css('accent');
    ctx.lineWidth = H * 0.04;
    ctx.moveTo(x, my);
    ctx.lineTo(x + H * (0.05 + reach * 0.3), my + H * 0.02);
    ctx.stroke();
    ctx.strokeStyle = pal.css('outline');
  } else {
    ctx.moveTo(x - H * 0.035, my);
    ctx.quadraticCurveTo(x, my + (e === 'neutral' || e === 'sleepy' ? H * 0.015 : H * 0.035), x + H * 0.035, my);
    ctx.stroke();
  }
  // 腮红
  if (e === 'shy' || e === 'love' || e === 'happy') {
    ctx.fillStyle = pal.css('accent');
    ctx.globalAlpha = 0.6;
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.ellipse(x + side * ex * 1.6, y + er * 1.4, er * 0.9, er * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.moveTo(x, y + r * 0.8);
  ctx.bezierCurveTo(x - r * 1.2, y - r * 0.1, x - r * 0.6, y - r * 1.1, x, y - r * 0.4);
  ctx.bezierCurveTo(x + r * 0.6, y - r * 1.1, x + r * 1.2, y - r * 0.1, x, y + r * 0.8);
}
