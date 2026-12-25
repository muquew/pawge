/** 事务化 DOM 沙箱：效果会话、租约族与槽位门面（蓝图 5.4；restrictSlot 为实施计划 G3 补全）。 */
import type { LeaseGeometryView } from './perception.js';
import type { EntityId, Rect2D } from './primitives.js';

export type DomEffectsPolicy = 'full' | 'composite-only' | 'overlay-only' | 'off';
export type RollbackReason =
  | 'completed' | 'ttl-expired' | 'user-preempt' | 'host-mutation' | 'host-cancel' | 'host-override'
  | 'modal' | 'hidden' | 'skill-aborted' | 'policy-change' | 'fault-circuit' | 'unmount';

/** 合成层白名单属性（均不影响布局） */
export interface CompositeStyle {
  readonly transform?: string | undefined;
  readonly translate?: string | undefined;
  readonly rotate?: string | undefined;
  readonly scale?: string | undefined;
  readonly opacity?: number | undefined;
  readonly filter?: string | undefined;
  readonly clipPath?: string | undefined;
  readonly transformOrigin?: string | undefined;
}

export interface EffectLease {
  readonly id: string;
  readonly targetId: EntityId;
  readonly tier: 'composite' | 'proxy';
  readonly active: boolean;
  release(): void;
  onRevoked(cb: (reason: RollbackReason) => void): () => void;
}

export interface CompositeLease extends EffectLease {
  /** 保持型实时效果：每帧可调用，内部 effect.setKeyframes() */
  set(style: CompositeStyle): void;
  /** 一次性关键帧动画（WAAPI 原生插值），结束后回到保持值 */
  play(keyframes: ReadonlyArray<CompositeStyle & { readonly offset?: number | undefined; readonly easing?: string | undefined }>, opts: { readonly durationMs: number; readonly easing?: string | undefined }): Promise<void>;
}

export interface GlyphLease extends EffectLease {
  readonly char: string;
  readonly typography: {
    readonly font: string;
    readonly color: string;
    readonly fontSizePx: number;
    readonly letterSpacing: string;
  };
  getCurrentOriginRect(): Rect2D | null; // 随滚动 / 尺寸变化实时更新
  /** 在 fxOver 层按原字体绘制代理字块 */
  drawProxy(ctx: CanvasRenderingContext2D, cx: number, cy: number, rotationRad: number, scale: number): void;
}

/** 视口坐标的一个圆：整块代理只露出圆里的那一部分（放大镜的镜片） */
export interface RegionClip {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface RegionLease extends EffectLease {
  readonly strategy: 'paint' | 'clone';
  getCurrentOriginRect(): Rect2D | null;
  /**
   * paint：在 fxOver 层复绘；clone：更新 Shadow 克隆体的变换。两者统一以视口坐标中心、旋转与缩放驱动。
   * 给了 clip 只露出圆里的那一部分
   */
  moveProxy(cx: number, cy: number, rotationRad: number, scale: number, ctx?: CanvasRenderingContext2D, clip?: RegionClip): void;
}

export type FxSessionDenial = 'quota' | 'busy' | 'policy' | 'safety';

export interface DomFxSession {
  readonly origin: 'auto' | 'user';
  canLease(targetId: EntityId, kind: 'composite' | 'clip' | 'glyph' | 'region'): boolean;
  composite(targetId: EntityId, opts: { readonly maxDurationMs: number }): CompositeLease | null;
  liftGlyph(targetId: EntityId, opts?: { readonly prefer?: 'start' | 'end' | 'nearPoint' | undefined; readonly x?: number | undefined; readonly y?: number | undefined; readonly maxDurationMs?: number | undefined }): GlyphLease | null;
  /**
   * 整块代理。keepOrigin：原物照常显示（不隐形），代理只画在 clip 圆里（放大镜里那一块放大的像）；
   * 没给 clip 之前克隆体什么都不露
   */
  liftRegion(targetId: EntityId, opts: { readonly maxDurationMs: number; readonly keepOrigin?: boolean | undefined }): RegionLease | null;
  /** 释放会话内全部租约并归还配额；signal 中止时自动调用 */
  close(): void;
}

export interface SlotDomSandbox {
  readonly policy: DomEffectsPolicy;
  /** 打开效果会话；被拒时给出原因与建议重试时间（用户点播据此排队并提示“稍等”） */
  openSession(opts: { readonly origin: 'auto' | 'user'; readonly signal: AbortSignal }):
    | { readonly ok: true; readonly session: DomFxSession }
    | { readonly ok: false; readonly reason: FxSessionDenial; readonly retryAfterMs: number | null };
  /** 不打开会话的只读预检：当前是否有可能打开（供技能就绪表与菜单置灰使用） */
  sessionAvailable(origin: 'auto' | 'user'): boolean;
  rollbackMine(reason?: RollbackReason): void;
  /**
   * 目标里文字的逐行外框（视口坐标，从上到下）：荧光笔这类只该盖住字的印记用它贴合文字，而不是整个元素框。
   * 只给几何，从不给文字本身；输入控件、敏感区与忽略区返回空数组。可选：没实现时技能按元素框画。
   */
  textLines?(targetId: EntityId): ReadonlyArray<Rect2D>;
}

export interface DomSandboxController {
  readonly activeLeaseCount: number;
  /** 供 core 转接给感知层的 LeaseGeometryView 数据源（第 4.3 - 4.4 节） */
  readonly geometry: LeaseGeometryView;
  createSlotView(slotId: string): SlotDomSandbox;
  setPolicy(policy: DomEffectsPolicy): void;
  preemptAtPoint(x: number, y: number): boolean;
  rollbackSlot(slotId: string, reason?: RollbackReason): void;
  /** 按槽位收紧（第 7.2 节）：restricted 为 true 时立即以 reason 释放该槽位全部租约，并以 'safety' 拒绝其新会话，直到解除 */
  restrictSlot(slotId: string, restricted: boolean, reason: RollbackReason): void;
  rollbackAll(reason?: RollbackReason): void;
  dispose(): void;
}
