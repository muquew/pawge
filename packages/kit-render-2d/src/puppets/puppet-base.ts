import type {
  CharacterSpec,
  ContactMarker,
  PetWorld,
  PhysicsChain,
  PhysicsChainFactory,
  PhysicsChainSpec,
  PuppetAdapter,
  PuppetCapabilities,
  PuppetFrameInput,
  Rect2D,
} from '@pawge/contracts';
import { ExpressionBlender, type ExpressionState } from '../expression.js';
import { GazeAndTurnSolver, type GazeState } from '../gaze.js';
import { union } from '../geometry.js';
import { HIT_SLOP_PX, HitTestHelper } from '../hit-test.js';
import { PaletteRemapper, type PaletteToken } from '../palette.js';
import { affine, applyX, applyY, multiply, rotationOf, setTRS, type Affine } from './affine.js';
import { createRestChain } from './chains.js';
import { drawRibbon, type ChainRibbonStyle } from './ribbon.js';

/** 局部包围框：以脚底中心为原点、scale = 1 的角色像素，y 向下为正（顶部为负数） */
/**
 * 是否为睡眠类姿态：`sleep` 本身，或沿 CharacterSpec.fallback 回退到 `sleep` 的私有姿态（如坐在地上歪着睡）。
 * 睡眠类姿态下各后端都闭眼。
 */
export function isSleepPose(character: CharacterSpec, pose: string): boolean {
  let p: string | undefined = pose;
  for (let i = 0; i < 4 && p !== undefined; i++) {
    if (p === 'sleep') return true;
    p = character.fallback[p];
  }
  return false;
}

export interface LocalBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 躯体后端声明的一条物理链（丝带、尾巴、耳朵）；长度单位为 scale = 1 的角色像素 */
export interface ChainSlot {
  readonly id: string;
  readonly spec: PhysicsChainSpec;
  /** 链根部宽度与尖端宽度（角色像素） */
  readonly width: readonly [number, number];
  readonly token: PaletteToken;
  /** 画在躯体之后还是之前 */
  readonly layer: 'back' | 'front';
  /** 布带风格（描边、翻面、燕尾）；缺省画成渐细圆头线条 */
  readonly ribbon?: ChainRibbonStyle | undefined;
}

export interface ChainAnchor {
  x: number;
  y: number;
  /** 局部坐标系中的根部朝向（弧度，未镜像） */
  angle: number;
  /** 静止弯曲方向：-1 时反卷（如转身后丝带改向身后飘）；缺省 1 */
  curl?: -1 | 1;
}

export interface PuppetBaseOptions {
  readonly character: CharacterSpec;
  /** 后端实际实现的姿态、表情、标记（会与角色规格取交集） */
  readonly poses: ReadonlyArray<string>;
  readonly expressions: ReadonlyArray<string>;
  readonly markers: ReadonlyArray<ContactMarker>;
  readonly turn: PuppetCapabilities['turn'];
  readonly paletteOverride: boolean;
  /** 物理链工厂（宠物包注入 kit-motion 的 createVerletChain）；缺省为静止链 */
  readonly chainFactory?: PhysicsChainFactory | undefined;
  /** 受冲量时是否做挤压拉伸形变（像素风关闭，改为整像素弹跳） */
  readonly squash?: boolean | undefined;
  /** 是否随 squashStretch.tiltRad 旋转（像素风关闭以保持栅格） */
  readonly tilt?: boolean | undefined;
  readonly random?: (() => number) | undefined;
}

interface LiveChain {
  readonly slot: ChainSlot;
  readonly chain: PhysicsChain;
  readonly anchor: ChainAnchor;
  /** 这一帧挂点在世界里的位置 */
  root?: { readonly x: number; readonly y: number };
  started: boolean;
}

/** 冲量弹簧：poke / land 压扁，startle 拉长，pet 轻微 */
const IMPULSE: Readonly<Record<'poke' | 'pet' | 'land' | 'startle', number>> = { poke: 2.2, pet: 0.9, land: 3, startle: -2.6 };
const SPRING_K = 220;
const SPRING_C = 14;
const SQUASH_MAX = 0.22;
const NO_SHIFT = { x: 0, y: 0 } as const;

/**
 * 四种 2D 躯体后端的公共骨架（蓝图 8.1 第 2 条）：
 * 姿态回退、片段切换、接触标记分发、冲量弹簧、视线 / 表情 / 调色板三助手、世界变换、包围盒、
 * 物理链与像素级拾取都在这里，后端只负责“在局部坐标里怎么画”。
 * 局部坐标：脚底中心为原点，scale = 1 的角色像素，角色默认朝右。
 */
export abstract class PuppetBase implements PuppetAdapter {
  readonly capabilities: PuppetCapabilities;
  protected readonly character: CharacterSpec;
  protected readonly palette: PaletteRemapper;
  protected viewport: PetWorld['viewport'] | null = null;
  protected input: PuppetFrameInput | null = null;
  /** 当前实际播放的姿态（已沿 fallback 解析为本后端支持的姿态） */
  protected pose = '';
  /** 进入当前姿态以来的秒数 */
  protected poseTime = 0;
  /** 视线状态；eyeX 已换算到角色局部空间（正值 = 角色前方） */
  protected gaze: GazeState = { eyeX: 0, eyeY: 0, turn: 0, flip: 1, view: 0 };
  protected expression: ExpressionState = { weights: new Map([['neutral', 1]]), dominant: 'neutral', eyeOpen: 1 };
  /** 冲量弹簧当前值：正为压扁，负为拉长 */
  protected squashValue = 0;
  /** 世界镜像：1 朝右，-1 朝左 */
  protected mirror: -1 | 1 = 1;

  readonly #opts: PuppetBaseOptions;
  readonly #supported: ReadonlySet<string>;
  readonly #gazeSolver: GazeAndTurnSolver;
  readonly #blender: ExpressionBlender;
  readonly #listeners = new Set<(m: ContactMarker) => void>();
  readonly #hit = new HitTestHelper();
  /** 世界矩阵（含倾斜）与碰撞矩阵（不含倾斜） */
  readonly #world: Affine = affine();
  readonly #upright: Affine = affine();
  readonly #tmp: Affine = affine();
  #squashVel = 0;
  #chains: LiveChain[] = [];
  #visualKey = '';
  #version = 0;
  #disposed = false;

  constructor(opts: PuppetBaseOptions) {
    this.#opts = opts;
    this.character = opts.character;
    const specPoses = new Set<string>(opts.character.poses);
    const specExpr = new Set<string>(opts.character.expressions);
    const specMarkers = new Set<string>(opts.character.markers);
    const poses = opts.poses.filter((p) => specPoses.has(p));
    this.#supported = new Set(poses);
    this.capabilities = {
      poses,
      expressions: opts.expressions.filter((e) => specExpr.has(e)),
      markers: opts.markers.filter((m) => specMarkers.has(m)),
      turn: opts.turn,
      paletteOverride: opts.paletteOverride,
    };
    this.palette = new PaletteRemapper(opts.character.palette);
    this.#gazeSolver = new GazeAndTurnSolver({ random: opts.random });
    this.#blender = new ExpressionBlender({ random: opts.random });
  }

  // —— 后端实现 ——

  /** 进入新姿态（已解析） */
  protected abstract enterPose(pose: string, input: PuppetFrameInput): void;
  /** 推进本姿态的动画；跨过接触标记时调用 this.emit */
  protected abstract advance(dt: number, input: PuppetFrameInput): void;
  /** 当前帧的局部碰撞框 */
  protected abstract localBox(): LocalBox;
  /**
   * 在局部坐标中绘制躯体（ctx 已变换到脚底原点、已镜像与缩放）。picking 为真时画的是拾取用的小图，不是给人看的：
   * 画出来的轮廓要和屏幕上那一只一样大，不能照小图自己的像素格去凑整
   */
  protected abstract drawLocal(ctx: CanvasRenderingContext2D, picking: boolean): void;
  /** 外观签名：变化时像素级拾取缓存失效 */
  protected abstract visualKey(): string;

  /** 局部绘制框（描边、手臂摆幅等超出碰撞框的部分）；默认外扩 4px */
  protected localPaintBox(): LocalBox {
    const b = this.localBox();
    return { left: b.left - 4, top: b.top - 4, right: b.right + 4, bottom: b.bottom + 2 };
  }

  /** 上屏时整只相对锚点挪了多少（CSS 像素）；像素风由管线吸到整格上，拾取得按画在哪儿算 */
  protected drawnShift(): { readonly x: number; readonly y: number } {
    return NO_SHIFT;
  }

  /** 头部中心（局部坐标），供视线俯仰 */
  protected headLocal(): { readonly x: number; readonly y: number } {
    return { x: 0, y: -this.character.heightPx * 0.72 };
  }

  /** 头顶画到多高（局部坐标，向上为负）：帽子、回形针这类伸出碰撞框的东西，气泡要让开。默认就是碰撞框上沿 */
  protected crownLocal(): number {
    return this.localBox().top;
  }

  /** 后端声明的物理链 */
  protected chainSlots(): ReadonlyArray<ChainSlot> {
    return [];
  }

  /** 物理链根部在局部坐标中的位置与朝向（写入 out） */
  protected chainAnchor(_id: string, out: ChainAnchor): void {
    out.x = 0;
    out.y = -this.character.heightPx * 0.5;
    out.angle = Math.PI;
  }

  /** 链画在哪里（世界坐标）：默认就是物理节点；后端可以改走样（例如垂到地面的丝带顺着地面铺开），绘制盒跟着算 */
  protected chainPath(slot: ChainSlot, chain: PhysicsChain): ReadonlyArray<{ readonly x: number; readonly y: number }> {
    return this.rootedNodes(slot, chain);
  }

  /**
   * 物理按固定步长走，根部最多落后这一帧不到一个步长；起跳这样快的动作里，这点差距会让链和身子之间露出一道缝。
   * 画的时候整条挪过去，根部正好落在挂点上。
   */
  protected rootedNodes(slot: ChainSlot, chain: PhysicsChain): ReadonlyArray<{ readonly x: number; readonly y: number }> {
    const root = this.#chains.find((c) => c.slot === slot)?.root;
    const first = chain.nodes[0];
    if (!root || !first) return chain.nodes;
    const dx = root.x - first.x;
    const dy = root.y - first.y;
    return dx === 0 && dy === 0 ? chain.nodes : chain.nodes.map((n) => ({ x: n.x + dx, y: n.y + dy }));
  }

  /** 画一条链；默认是按宽度渐细的圆头丝带。ctx 为世界坐标 */
  protected drawChain(ctx: CanvasRenderingContext2D, slot: ChainSlot, chain: PhysicsChain): void {
    const nodes = this.chainPath(slot, chain);
    const s = this.#scale();
    if (slot.ribbon) {
      drawRibbon(ctx, nodes, [slot.width[0] * s, slot.width[1] * s], slot.ribbon, { front: this.palette.rgb(slot.token), outline: this.palette.rgb('outline') }, s);
      return;
    }
    ctx.strokeStyle = this.palette.css(slot.token);
    ctx.lineCap = 'round';
    for (let i = 0; i + 1 < nodes.length; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      if (!a || !b) continue;
      const u = nodes.length > 2 ? i / (nodes.length - 2) : 0;
      ctx.lineWidth = Math.max(0.5, (slot.width[0] + (slot.width[1] - slot.width[0]) * u) * s);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  /** 姿态是否被本后端直接支持 */
  protected supports(pose: string): boolean {
    return this.#supported.has(pose);
  }

  protected emit(marker: ContactMarker): void {
    if (!this.capabilities.markers.includes(marker)) return;
    for (const l of this.#listeners) l(marker);
  }

  // —— PuppetAdapter ——

  mount(viewport: PetWorld['viewport']): void {
    this.viewport = viewport;
    this.#disposed = false;
    this.#buildChains();
  }

  resize(viewport: PetWorld['viewport']): void {
    const rebuild = this.viewport?.scale !== viewport.scale || this.viewport.dpr !== viewport.dpr;
    this.viewport = viewport;
    if (rebuild) this.#buildChains();
  }

  triggerImpulse(kind: 'poke' | 'pet' | 'land' | 'startle', intensity = 1): void {
    const v = IMPULSE[kind] * Math.max(0, Math.min(2, intensity));
    this.#squashVel += v;
    const s = this.#scale();
    for (const c of this.#chains) c.chain.impulse((kind === 'startle' ? 0 : -this.mirror) * 120 * s * intensity, (kind === 'land' ? 160 : -140) * s * intensity);
  }

  step(dt: number, input: PuppetFrameInput): void {
    if (this.#disposed) return;
    const pose = this.#resolve(input.pose);
    this.input = input;
    if (pose !== this.pose) {
      this.pose = pose;
      this.poseTime = 0;
      this.enterPose(pose, input);
    } else this.poseTime += dt;
    this.advance(dt, input);

    // 冲量弹簧（半隐式欧拉，dt 上限防爆）
    const h = Math.min(dt, 1 / 30);
    this.#squashVel += (-SPRING_K * this.squashValue - SPRING_C * this.#squashVel) * h;
    this.squashValue = Math.max(-SQUASH_MAX, Math.min(SQUASH_MAX, this.squashValue + this.#squashVel * h));

    const head = this.headLocal();
    const s = this.#scale();
    const g = this.#gazeSolver.step(dt, input, input.y + head.y * s, this.character.heightPx * 2.5 * s, this.capabilities.turn);
    this.mirror = this.capabilities.turn === 'views' ? (g.view < 0 ? -1 : g.view > 0 ? 1 : input.facing) : g.flip;
    // 眼珠偏移换算到角色局部空间（局部坐标默认朝右，镜像时水平方向取反）
    this.gaze = { ...g, eyeX: g.eyeX * this.mirror };
    this.expression = this.#blender.step(dt, this.#expr(input.expression), input.blinkMode);
    const tint = this.paletteTarget(input);
    this.palette.step(dt, tint.rgb, this.viewport?.theme ?? 'light', tint.strength);

    this.#updateMatrices(input);
    this.#stepChains(dt, input);

    const key = `${this.visualKey()}|${String(this.mirror)}|${this.expression.dominant}|${String(this.expression.eyeOpen > 0.5)}|${String(Math.round(this.squashValue * 25))}`;
    if (key !== this.#visualKey) {
      this.#visualKey = key;
      this.#version++;
    }
  }

  /** 这一帧要变过去的颜色与程度：缺省就是输入里的整体拟态；像素后端在没有拟态时换成表情的心情色 */
  protected paletteTarget(input: PuppetFrameInput): { readonly rgb: readonly [number, number, number] | null; readonly strength: number } {
    const rgb = this.capabilities.paletteOverride ? (input.paletteOverride ?? null) : null;
    return { rgb, strength: rgb ? Math.min(1, Math.max(0, input.paletteStrength ?? 1)) : 1 };
  }

  render2D(ctx: CanvasRenderingContext2D, _viewport?: PetWorld['viewport']): void {
    if (!this.input || this.#disposed) return;
    this.#draw(ctx, false);
  }

  hitTest(x: number, y: number): boolean {
    const paint = this.getPaintBounds();
    if (!paint) return false;
    if (x < paint.x || y < paint.y || x > paint.x + paint.width || y > paint.y + paint.height) return false;
    this.#hit.update(paint, this.#version, (ctx) => {
      this.#draw(ctx, true);
    });
    if (this.#hit.ready) {
      const d = this.drawnShift();
      return this.#hit.hitTest(x - d.x, y - d.y);
    }
    // 无离屏画布的环境（例如 DOM 模拟）退回碰撞框
    const b = this.getBounds();
    return b !== null && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
  }

  getBounds(): Rect2D | null {
    if (!this.input) return null;
    return aabb(this.#upright, this.localBox());
  }

  getHeadAnchor(): { readonly x: number; readonly y: number } | null {
    const b = this.getBounds();
    if (!b) return null;
    const h = this.headLocal();
    return { x: applyX(this.#upright, h.x, h.y), y: Math.min(b.y, applyY(this.#upright, h.x, this.crownLocal())) };
  }

  getPaintBounds(): Rect2D | null {
    if (!this.input) return null;
    let r: Rect2D | null = aabb(this.#world, this.localPaintBox());
    r = union(r, this.getBounds());
    const s = this.#scale();
    for (const c of this.#chains) {
      const pad = Math.max(c.slot.width[0], c.slot.width[1]) * s * 0.5 + 1;
      for (const n of this.chainPath(c.slot, c.chain)) r = union(r, { x: n.x - pad, y: n.y - pad, width: pad * 2, height: pad * 2 });
    }
    // 内核先拿这个框粗筛一遍再问 hitTest：留的边要比拾取放宽的那一圈大，不然最外面那点放宽永远用不上
    const pad = HIT_SLOP_PX + 1;
    return r ? { x: r.x - pad, y: r.y - pad, width: r.width + pad * 2, height: r.height + pad * 2 } : null;
  }

  onMarker(cb: (marker: ContactMarker) => void): () => void {
    this.#listeners.add(cb);
    return () => this.#listeners.delete(cb);
  }

  dispose(): void {
    this.#disposed = true;
    this.#listeners.clear();
    this.#hit.dispose();
    this.#chains = [];
    this.input = null;
    this.pose = '';
  }

  // —— 内部 ——

  /** 角色像素到屏幕像素的倍率 */
  protected scaleFactor(): number {
    return this.#scale();
  }

  #scale(): number {
    return this.viewport?.scale ?? 1;
  }

  #resolve(requested: string): string {
    if (this.#supported.has(requested)) return requested;
    const seen = new Set<string>();
    let p = requested;
    while (!seen.has(p)) {
      seen.add(p);
      const next = this.character.fallback[p];
      if (next === undefined) break;
      if (this.#supported.has(next)) return next;
      p = next;
    }
    return 'idle';
  }

  #expr(requested: string): string {
    if (this.capabilities.expressions.includes(requested)) return requested;
    const next = this.character.fallback[requested];
    return next !== undefined && this.capabilities.expressions.includes(next) ? next : 'neutral';
  }

  #updateMatrices(input: PuppetFrameInput): void {
    const s = this.#scale();
    const q = this.#opts.squash === false ? 0 : this.squashValue;
    const ss = input.squashStretch;
    const sx = this.mirror * s * ss.sx * (1 + q);
    const sy = s * ss.sy * (1 - q);
    const tilt = this.#opts.tilt === false ? 0 : ss.tiltRad;
    setTRS(this.#world, input.x, input.y, tilt, sx, sy);
    setTRS(this.#upright, input.x, input.y, 0, sx, sy);
  }

  #buildChains(): void {
    const s = this.#scale();
    const factory = this.#opts.chainFactory ?? createRestChain;
    this.#chains = this.chainSlots().map((slot) => ({
      slot,
      chain: factory({ ...slot.spec, segmentLengthPx: slot.spec.segmentLengthPx * s }),
      anchor: { x: 0, y: 0, angle: 0 },
      started: false,
    }));
  }

  #stepChains(dt: number, input: PuppetFrameInput): void {
    const m = this.#world;
    for (const c of this.#chains) {
      this.chainAnchor(c.slot.id, c.anchor);
      const wx = applyX(m, c.anchor.x, c.anchor.y);
      const wy = applyY(m, c.anchor.x, c.anchor.y);
      // 局部朝向经镜像与倾斜变换到世界
      const dx = applyX(m, c.anchor.x + Math.cos(c.anchor.angle), c.anchor.y + Math.sin(c.anchor.angle)) - wx;
      const dy = applyY(m, c.anchor.x + Math.cos(c.anchor.angle), c.anchor.y + Math.sin(c.anchor.angle)) - wy;
      // 静止弯曲角在镜像时反向
      const det = (m[0] ?? 1) * (m[3] ?? 1) - (m[1] ?? 0) * (m[2] ?? 0);
      const flip = (det < 0 ? -1 : 1) * (c.anchor.curl ?? 1);
      const root = { x: wx, y: wy, angleRad: Math.atan2(dy, dx), mirror: flip < 0 ? (-1 as const) : (1 as const) };
      c.root = { x: wx, y: wy };
      if (!c.started) {
        c.chain.reset(root);
        c.started = true;
      } else c.chain.step(dt, root, input.chainMoodScale);
    }
  }

  #draw(ctx: CanvasRenderingContext2D, picking: boolean): void {
    for (const c of this.#chains) if (c.slot.layer === 'back') this.drawChain(ctx, c.slot, c.chain);
    ctx.save();
    const m = this.#world;
    ctx.transform(m[0] ?? 1, m[1] ?? 0, m[2] ?? 0, m[3] ?? 1, m[4] ?? 0, m[5] ?? 0);
    this.drawLocal(ctx, picking);
    ctx.restore();
    for (const c of this.#chains) if (c.slot.layer === 'front') this.drawChain(ctx, c.slot, c.chain);
  }

  /** 世界矩阵（供后端做局部 → 世界换算，例如像素吸附） */
  protected worldMatrix(): Affine {
    return this.#world;
  }

  /** 世界朝向角（含倾斜） */
  protected worldRotation(): number {
    return rotationOf(this.#world);
  }

  /** 复合一个局部矩阵到世界矩阵（结果写入共享临时矩阵） */
  protected toWorld(local: Affine): Affine {
    return multiply(this.#tmp, this.#world, local);
  }
}

function aabb(m: Affine, b: LocalBox): Rect2D {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of [
    [b.left, b.top],
    [b.right, b.top],
    [b.left, b.bottom],
    [b.right, b.bottom],
  ] as const) {
    const wx = applyX(m, x, y);
    const wy = applyY(m, x, y);
    x0 = Math.min(x0, wx);
    y0 = Math.min(y0, wy);
    x1 = Math.max(x1, wx);
    y1 = Math.max(y1, wy);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
