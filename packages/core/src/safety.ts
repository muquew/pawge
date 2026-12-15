import type { PageSnapshot, Rect2D, RollbackReason, SafetyMode, SafetyVerdict } from '@pawge/contracts';
import { SAFETY_MODE_CAPABILITIES, SAFETY_MODE_PRIORITY } from '@pawge/vocab';

/** 敏感框外扩边距（蓝图 7.2：avoidRects 含敏感框外扩边距） */
export const SENSITIVE_MARGIN_PX = 32;
/** 普通输入区外扩边距 */
export const INPUT_MARGIN_PX = 16;
/** 完全自治宠物确认安全模式的时限（蓝图 7.2 第 2 条） */
export const SAFETY_ACK_GRACE_MS = 300;
/** 隐私面纱不透明度 */
export const PRIVACY_VEIL_OPACITY = 0.15;

export interface SafetyInputs {
  readonly snapshot: PageSnapshot;
  readonly reducedMotion: boolean;
  readonly pageVisible: boolean;
  /** 该槽位正被用户拎起（裁决按槽位计算，其余条件全页共享） */
  readonly dragged: boolean;
}

function inflate(r: Rect2D, m: number): Rect2D {
  return { x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m };
}

export function intersects(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** 当前成立的全部条件（未排序） */
export function activeConditions(inp: SafetyInputs): Set<SafetyMode> {
  const s = inp.snapshot;
  const focusedId = s.signals.focusedAvoidZoneId;
  const focused = focusedId === null ? undefined : s.avoidZones.find((z) => z.id === focusedId);
  const out = new Set<SafetyMode>();
  if (focused?.reason === 'sensitiveInput') out.add('avertGaze');
  if (s.viewport.modalActive) out.add('yieldModal');
  if (inp.dragged) out.add('dragged');
  if (focused?.reason === 'input' || s.signals.isTyping) out.add('yieldInput');
  if (inp.reducedMotion || !inp.pageVisible) out.add('quiet');
  return out;
}

/** 按 avertGaze > yieldModal > dragged > yieldInput > quiet > normal 取最高者（蓝图 7.2） */
export function decideMode(conditions: ReadonlySet<SafetyMode>): SafetyMode {
  return SAFETY_MODE_PRIORITY.find((m) => conditions.has(m)) ?? 'normal';
}

function avoidRectsFor(mode: SafetyMode, s: PageSnapshot): Rect2D[] {
  if (mode === 'avertGaze') return s.avoidZones.filter((z) => z.reason === 'sensitiveInput').map((z) => inflate(z.rect, SENSITIVE_MARGIN_PX));
  if (mode === 'yieldInput') {
    const id = s.signals.focusedAvoidZoneId;
    const z = id === null ? undefined : s.avoidZones.find((x) => x.id === id);
    return z ? [inflate(z.rect, INPUT_MARGIN_PX)] : [];
  }
  return [];
}

const NORMAL: SafetyVerdict = Object.freeze({ mode: 'normal', avoidRects: Object.freeze([]), allowSkills: true, allowDomEffects: true });

function sameRects(a: ReadonlyArray<Rect2D>, b: ReadonlyArray<Rect2D>): boolean {
  if (a.length !== b.length) return false;
  return a.every((r, i) => {
    const o = b[i];
    return o !== undefined && Math.abs(r.x - o.x) < 0.5 && Math.abs(r.y - o.y) < 0.5 && Math.abs(r.width - o.width) < 0.5 && Math.abs(r.height - o.height) < 0.5;
  });
}

/**
 * 不可绕过的安全裁决（蓝图 7.2）。每帧在 pet.update() 之前算一次；内容不变时返回同一对象，宠物可以按引用比较。
 */
export function computeVerdict(inp: SafetyInputs, prev: SafetyVerdict | null): SafetyVerdict {
  const mode = decideMode(activeConditions(inp));
  if (mode === 'normal') return NORMAL;
  const avoidRects = avoidRectsFor(mode, inp.snapshot);
  if (prev?.mode === mode && sameRects(prev.avoidRects, avoidRects)) return prev;
  const caps = SAFETY_MODE_CAPABILITIES[mode];
  return Object.freeze({ mode, avoidRects: Object.freeze(avoidRects), allowSkills: caps.skills !== 'none', allowDomEffects: caps.domEffects });
}

/** 收紧槽位沙箱时使用的回滚原因 */
export const RESTRICT_REASON: Readonly<Record<SafetyMode, RollbackReason>> = Object.freeze({
  normal: 'policy-change',
  avertGaze: 'user-preempt',
  yieldModal: 'modal',
  dragged: 'user-preempt',
  yieldInput: 'user-preempt',
  quiet: 'hidden',
});

/**
 * 合规跟踪（蓝图 7.2 第 2 条）：非 normal 模式下，宠物须在 300ms 内经 emitState({ safetyAck }) 确认当前模式，
 * 且 getBounds() 不与 avoidRects 相交；否则施加隐私面纱并禁用其 DOM 租约，直到合规或裁决解除。
 */
export class ComplianceTracker {
  #mode: SafetyMode = 'normal';
  #since = 0;
  #ack: SafetyMode | null = null;

  observe(mode: SafetyMode, now: number): void {
    if (mode === this.#mode) return;
    this.#mode = mode;
    this.#since = now;
    if (this.#ack !== mode) this.#ack = null;
  }

  acknowledge(mode: SafetyMode): void {
    this.#ack = mode;
  }

  /** 返回是否需要施加面纱 */
  violates(now: number, bounds: Rect2D | null, avoidRects: ReadonlyArray<Rect2D>): boolean {
    if (this.#mode === 'normal') return false;
    if (now - this.#since < SAFETY_ACK_GRACE_MS) return false;
    if (this.#ack !== this.#mode) return true;
    return bounds !== null && avoidRects.some((r) => intersects(r, bounds));
  }
}
