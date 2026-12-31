/**
 * 技能效果的公共底座（蓝图 5.2、5.6、8.5）：一次施放共用一个效果会话，按动词与目标裁决实际等级，
 * 租约被拒或中途让位时由各组件切到下一级分支；道具层随 dispose 或中止一并收回。
 */
import type {
  CompositeLease,
  DomFxSession,
  EffectTier,
  EntityId,
  GlyphLease,
  InteractionVerb,
  MaterialResponse,
  PageSnapshot,
  PetVoice,
  Rect2D,
  RegionLease,
  SkillExecutionContext,
  SkillRenderLayer,
  SynthSoundPreset,
} from '@pawge/contracts';
import { responseFor } from '../materials.js';
import { minTier, verbCapOn } from '../tier.js';

type Platform = PageSnapshot['platforms'][number];

/** 实际采用的表现等级；pose 为纯姿态表演（降级阶梯最后一级） */
export type VerbTier = EffectTier | 'pose';

/** 组件一次表演的结果 */
export interface EffectOutcome {
  /** 最终落到的等级（中途让位时为让位后的等级） */
  readonly tier: VerbTier;
  /** 是否低于本次施放允许的最高等级（因目标能力、租约被拒或中途让位） */
  readonly degraded: boolean;
  /** 是否因中止而提前结束 */
  readonly aborted: boolean;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

/** 单帧 dt 上限，与内核一致（掉帧后不让物理跳变） */
export const MAX_EFFECT_DT_SEC: number = 1 / 15;
/** 一次组件表演的安全上限 */
export const MAX_EFFECT_SEC = 12;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export function center(r: Rect2D): Point2D {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** 二次贝塞尔：from → to，控制点在两者中点上方 lift 像素 */
export function quadBezier(from: Point2D, to: Point2D, lift: number, t: number): Point2D {
  const u = clamp01(t);
  const c = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - lift };
  const a = (1 - u) * (1 - u);
  const b = 2 * (1 - u) * u;
  const d = u * u;
  return { x: a * from.x + b * c.x + d * to.x, y: a * from.y + b * c.y + d * to.y };
}

/**
 * 阻尼弹簧的冲激响应（单位质量），归一化为峰值 1：材质表的 stiffness / damping 决定回弹手感，
 * 振幅由调用方按宠物物理缩放（5.7 规则 3）。stiffness 为 0 的材质不形变。
 */
export class Spring {
  readonly stiffness: number;
  readonly damping: number;
  /** 包络衰减到 2% 的时间 */
  readonly settleSec: number;
  /** 首个峰值时刻 */
  readonly peakSec: number;
  readonly #omega: number;
  readonly #zeta: number;
  readonly #omegaD: number;
  readonly #norm: number;

  constructor(stiffness: number, damping: number) {
    this.stiffness = Math.max(0, stiffness);
    this.damping = Math.max(0, damping);
    this.#omega = Math.sqrt(this.stiffness);
    this.#zeta = this.#omega > 0 ? this.damping / (2 * this.#omega) : 1;
    this.#omegaD = this.#zeta < 1 ? this.#omega * Math.sqrt(1 - this.#zeta * this.#zeta) : 0;
    const decay = this.#zeta * this.#omega;
    this.settleSec = this.#omega > 0 ? Math.min(2, Math.log(50) / Math.max(decay, 1e-3)) : 0;
    if (this.#omega <= 0) {
      this.peakSec = 0;
      this.#norm = 1;
    } else if (this.#zeta < 1) {
      this.peakSec = Math.atan2(this.#omegaD, decay) / this.#omegaD;
      this.#norm = Math.exp(-decay * this.peakSec) * Math.sin(this.#omegaD * this.peakSec);
    } else {
      this.peakSec = 1 / this.#omega;
      this.#norm = this.peakSec * Math.exp(-1);
    }
  }

  /** t 秒时的位移（峰值 1，正负交替回摆）；过了 settleSec 恒为 0 */
  at(t: number): number {
    if (this.#omega <= 0 || t <= 0 || t >= this.settleSec) return 0;
    const decay = this.#zeta * this.#omega;
    if (this.#zeta < 1) return (Math.exp(-decay * t) * Math.sin(this.#omegaD * t)) / this.#norm;
    return (t * Math.exp(-this.#omega * t)) / this.#norm;
  }

  /** t 秒时的包络（0..1），用于淡出覆盖层 */
  envelope(t: number): number {
    if (this.#omega <= 0) return 0;
    return t >= this.settleSec ? 0 : Math.exp(-this.#zeta * this.#omega * Math.max(0, t - this.peakSec));
  }
}

export interface SkillEffectsOptions {
  /** 体重系数 heightPx / 72（5.7 规则 3）：同一按钮被小宠物踩和被大宠物踩深浅不同 */
  readonly massFactor?: number | undefined;
  /** 宠物音色，叠加到效果音上 */
  readonly voice?: PetVoice | undefined;
}

/**
 * 一次技能施放的效果作用域：惰性打开唯一的效果会话（打扰配额在此执行），按动词裁决等级，
 * 跟踪道具层；技能在 finally 中调用 dispose()，中止时会话随 signal 自动关闭。
 */
export class SkillEffects {
  readonly ctx: SkillExecutionContext;
  readonly massFactor: number;
  #session: DomFxSession | null | undefined;
  readonly #layers = new Set<() => void>();
  #disposed = false;
  readonly #voice: PetVoice | undefined;

  constructor(ctx: SkillExecutionContext, opts: SkillEffectsOptions = {}) {
    this.ctx = ctx;
    this.massFactor = clamp(opts.massFactor ?? 1, 0.25, 3);
    this.#voice = opts.voice;
  }

  get aborted(): boolean {
    return this.ctx.signal.aborted || this.#disposed;
  }

  platform(id: EntityId | null = this.ctx.targetPlatformId): Platform | null {
    if (id === null) return null;
    return this.ctx.world.getSnapshot().platforms.find((p) => p.id === id) ?? null;
  }

  /** 平台的实时矩形（随滚动更新）；平台已不在快照中时为 null */
  rectOf(id: EntityId | null): Rect2D | null {
    return this.platform(id)?.rect ?? null;
  }

  /** 印记照哪个框记位置。上沿歪着的，rectOf 的上边是宠物脚下的高低，它一走动就变；这儿要的是不变的外框 */
  frameOf(id: EntityId | null): Rect2D | null {
    return this.ctx.world.getSnapshot().ledges?.find((q) => q.id === id && q.topLine !== undefined)?.rect ?? this.rectOf(id);
  }

  response(id: EntityId | null = this.ctx.targetPlatformId): MaterialResponse | null {
    const p = this.platform(id);
    return p ? responseFor(p) : null;
  }

  /** 该动词作用于目标时本次能用的最高等级：施放许可 × 目标能力；材质不允许该动词时为纯姿态 */
  tierFor(verb: InteractionVerb, id: EntityId | null = this.ctx.targetPlatformId): VerbTier {
    const p = this.platform(id);
    if (!p || !responseFor(p).verbs.includes(verb)) return 'pose';
    return minTier(this.ctx.allowedTier, verbCapOn(verb, p));
  }

  /** 效果会话（每次施放至多打开一次）；被拒时返回 null，组件据此降级 */
  session(): DomFxSession | null {
    if (this.#session !== undefined) return this.#session;
    if (this.aborted) return null;
    const r = this.ctx.world.domSandbox.openSession({ origin: this.ctx.origin, signal: this.ctx.signal });
    this.#session = r.ok ? r.session : null;
    return this.#session;
  }

  composite(id: EntityId, kind: 'composite' | 'clip', maxDurationMs: number): CompositeLease | null {
    const s = this.session();
    if (!s || !s.canLease(id, kind)) return null;
    return s.composite(id, { maxDurationMs });
  }

  glyph(id: EntityId, opts: Parameters<DomFxSession['liftGlyph']>[1]): GlyphLease | null {
    const s = this.session();
    if (!s || !s.canLease(id, 'glyph')) return null;
    return s.liftGlyph(id, opts);
  }

  /** keepOrigin：原物照常显示，代理只画进 clip 圆（放大镜）；这种搬不动的块也给，canLease 问的是整块搬得动搬不动，不能拿它来挡 */
  region(id: EntityId, maxDurationMs: number, keepOrigin = false): RegionLease | null {
    const s = this.session();
    if (!s || (!keepOrigin && !s.canLease(id, 'region'))) return null;
    return s.liftRegion(id, { maxDurationMs, keepOrigin });
  }

  /** 注册道具层；返回的函数可提前收回，dispose 时统一收回 */
  layer(layer: SkillRenderLayer): () => void {
    const off = this.ctx.registerRenderLayer(layer);
    const remove = (): void => {
      if (!this.#layers.delete(remove)) return;
      off();
    };
    this.#layers.add(remove);
    return remove;
  }

  sound(preset: SynthSoundPreset, volume = 0.6): void {
    if (this.aborted) return;
    try {
      this.ctx.world.audio.playPreset(preset, { volume: clamp01(volume), ...(this.#voice ?? {}) });
    } catch {
      // 音频不可用不影响表演
    }
  }

  /** 宠物躯体头顶中心（视口坐标）；躯体无包围盒时用运动状态推算 */
  head(): Point2D {
    const b = this.ctx.puppet.getBounds();
    if (b) return { x: b.x + b.width / 2, y: b.y };
    const s = this.ctx.locomotion.getState();
    return { x: s.x, y: s.y - 72 * this.massFactor };
  }

  /**
   * 逐帧推进：每次运行器步进调用一次 fn(dt, t)，fn 返回 false 结束；中止、dispose 或超过 maxSec 时结束。
   * 时间取自世界时钟（宠物被暂停时效果同步停住）。返回是否因中止而结束。
   */
  async frames(maxSec: number, fn: (dt: number, t: number) => boolean): Promise<boolean> {
    const clock = this.ctx.world.clock;
    let last = clock.now();
    let t = 0;
    const limit = Math.min(maxSec, MAX_EFFECT_SEC);
    const stopped = (): boolean => this.aborted;
    while (!stopped() && t < limit) {
      await this.ctx.waitSeconds(0);
      if (stopped()) break;
      const now = clock.now();
      const dt = clamp((now - last) / 1000, 0, MAX_EFFECT_DT_SEC);
      last = now;
      t += dt;
      if (!fn(dt, Math.min(t, limit))) break;
    }
    return this.aborted;
  }

  /** 纯姿态表演：躯体冲量 + 短暂停顿 */
  async poseOnly(intensity: number, sec = 0.35): Promise<EffectOutcome> {
    if (!this.aborted) this.ctx.puppet.triggerImpulse('poke', clamp01(intensity));
    if (!this.aborted) await this.ctx.waitSeconds(sec);
    return this.outcome('pose');
  }

  outcome(tier: VerbTier): EffectOutcome {
    const rank = (t: VerbTier): number => (t === 'pose' ? -1 : t === 'overlay' ? 0 : t === 'composite' ? 1 : 2);
    return { tier, degraded: rank(tier) < rank(this.ctx.allowedTier), aborted: this.ctx.signal.aborted };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const off of [...this.#layers]) off();
    this.#session?.close();
    this.#session = null;
  }
}

/** 视口坐标的点限定在矩形内 */
export function clampToRect(p: Point2D, r: Rect2D): Point2D {
  return { x: clamp(p.x, r.x, r.x + r.width), y: clamp(p.y, r.y, r.y + r.height) };
}

/** 覆盖层通用描边色：浅色填充 + 深色描边，任何背景上都看得见 */
export const OVERLAY_LIGHT = 'rgba(255, 255, 255, 0.92)';
export const OVERLAY_DARK = 'rgba(30, 34, 40, 0.55)';
