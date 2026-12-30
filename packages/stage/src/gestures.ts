import type { StageInteractionEvent } from '@pawge/contracts';
import { DEFAULT_GESTURE_THRESHOLDS, type GestureThresholds } from './constants.js';

export type PointerKind = 'mouse' | 'touch' | 'pen';

export interface PointerSample {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  /** 毫秒，单调时钟 */
  readonly t: number;
}

export interface GestureSink {
  interaction(slotId: string, event: StageInteractionEvent): void;
  /** held：手指（手写笔）按在它身上长按出来的，手指和菜单挤在同一处 */
  menu(slotId: string, x: number, y: number, held: boolean): void;
  /** 进入拖拽：输入层据此开启瞬态指针捕获（蓝图 3.3） */
  dragBegan(pointerId: number): void;
  /** 本次按下序列结束（松手、取消或呼出菜单之后松手）：输入层据此复位捕获 */
  sequenceEnded(pointerId: number): void;
}

interface Press {
  readonly pointerId: number;
  readonly slotId: string;
  readonly kind: PointerKind;
  readonly startX: number;
  readonly startY: number;
  readonly startT: number;
  x: number;
  y: number;
  grabbed: boolean;
  menuOpened: boolean;
  readonly samples: PointerSample[];
}

/**
 * 按下序列的手势识别（蓝图 3.3）：纯状态机，不碰 DOM，时间由调用方给出，便于逐毫秒测试。
 * 鼠标：位移 >= 8px 或按住 >= 200ms 进入拖拽，右键（手写笔是侧键）直接呼出菜单；
 * 触屏/笔：位移 >= 8px 立即拖拽，原地静按 >= 480ms 呼出菜单；
 * 未拖拽即松手为 tap；抬起后 260ms 内又按下、相距 < 16px（手指 < 40px）的第二次为 doubleTap。
 */
export class GestureRecognizer {
  readonly #sink: GestureSink;
  readonly #th: GestureThresholds;
  #press: Press | null = null;
  #lastTap: { readonly slotId: string; readonly x: number; readonly y: number; readonly t: number } | null = null;

  constructor(sink: GestureSink, thresholds: GestureThresholds = DEFAULT_GESTURE_THRESHOLDS) {
    this.#sink = sink;
    this.#th = thresholds;
  }

  get activePointerId(): number | null {
    return this.#press?.pointerId ?? null;
  }

  get dragging(): boolean {
    return this.#press?.grabbed === true;
  }

  down(p: PointerSample & { readonly kind: PointerKind; readonly button: number }, slotId: string): void {
    if (this.#press) this.cancel(this.#press.pointerId, p.t);
    if (p.button === 2) {
      this.#sink.menu(slotId, p.x, p.y, false);
      return;
    }
    if (p.button !== 0) return;
    this.#press = { pointerId: p.pointerId, slotId, kind: p.kind, startX: p.x, startY: p.y, startT: p.t, x: p.x, y: p.y, grabbed: false, menuOpened: false, samples: [p] };
  }

  move(p: PointerSample): void {
    const s = this.#press;
    if (s?.pointerId !== p.pointerId || s.menuOpened) return;
    this.#record(s, p);
    if (s.grabbed) {
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      s.x = p.x;
      s.y = p.y;
      if (dx !== 0 || dy !== 0) this.#sink.interaction(s.slotId, { type: 'dragMove', x: p.x, y: p.y, dx, dy });
      return;
    }
    s.x = p.x;
    s.y = p.y;
    if (Math.hypot(p.x - s.startX, p.y - s.startY) >= this.#th.dragStartPx) this.#grab(s);
  }

  /** 每帧调用一次，处理按住计时（鼠标按住拖拽、触屏静按菜单） */
  tick(t: number): void {
    const s = this.#press;
    if (!s || s.grabbed || s.menuOpened) return;
    const held = t - s.startT;
    if (s.kind === 'mouse') {
      if (held >= this.#th.mouseHoldMs) this.#grab(s);
    } else if (held >= this.#th.touchMenuHoldMs && Math.hypot(s.x - s.startX, s.y - s.startY) < this.#th.dragStartPx) {
      s.menuOpened = true;
      this.#sink.menu(s.slotId, s.x, s.y, true);
    }
  }

  /** 系统要为这一下打开右键菜单了（macOS 上按着 Control 点、有的触屏长按）：那就是要菜单，不等计时，也不当成点一下或拎起来 */
  menuNow(): void {
    const s = this.#press;
    if (!s || s.grabbed || s.menuOpened) return;
    s.menuOpened = true;
    this.#sink.menu(s.slotId, s.x, s.y, s.kind !== 'mouse');
  }

  up(p: PointerSample): void {
    const s = this.#press;
    if (s?.pointerId !== p.pointerId) return;
    this.#press = null;
    if (s.grabbed) {
      this.#record(s, p);
      const { vx, vy } = this.#velocity(s, p.t);
      this.#sink.interaction(s.slotId, { type: 'throwRelease', x: p.x, y: p.y, vx, vy });
    } else if (!s.menuOpened) {
      const last = this.#lastTap;
      const near = s.kind === 'touch' ? this.#th.doubleTapTouchMaxPx : this.#th.doubleTapMaxPx;
      if (last?.slotId === s.slotId && s.startT - last.t <= this.#th.doubleTapWindowMs && Math.hypot(p.x - last.x, p.y - last.y) < near) {
        this.#lastTap = null;
        this.#sink.interaction(s.slotId, { type: 'doubleTap', x: p.x, y: p.y });
      } else {
        this.#lastTap = { slotId: s.slotId, x: p.x, y: p.y, t: p.t };
        this.#sink.interaction(s.slotId, { type: 'tap', x: p.x, y: p.y });
      }
    }
    this.#sink.sequenceEnded(s.pointerId);
  }

  /** 指针取消、失去捕获、窗口失焦或页面隐藏：正在拖拽时原地放下（速度 0），否则静默结束 */
  cancel(pointerId: number | null, _t: number): void {
    const s = this.#press;
    if (!s || (pointerId !== null && s.pointerId !== pointerId)) return;
    this.#press = null;
    if (s.grabbed) this.#sink.interaction(s.slotId, { type: 'throwRelease', x: s.x, y: s.y, vx: 0, vy: 0 });
    this.#sink.sequenceEnded(s.pointerId);
  }

  #grab(s: Press): void {
    s.grabbed = true;
    this.#lastTap = null;
    this.#sink.dragBegan(s.pointerId);
    this.#sink.interaction(s.slotId, { type: 'grabStart', x: s.startX, y: s.startY });
    if (s.x !== s.startX || s.y !== s.startY) this.#sink.interaction(s.slotId, { type: 'dragMove', x: s.x, y: s.y, dx: s.x - s.startX, dy: s.y - s.startY });
  }

  #record(s: Press, p: PointerSample): void {
    s.samples.push(p);
    const cutoff = p.t - this.#th.throwSampleMs * 2;
    while (s.samples.length > 2 && (s.samples[0]?.t ?? 0) < cutoff) s.samples.shift();
  }

  #velocity(s: Press, t: number): { vx: number; vy: number } {
    const recent = s.samples.filter((q) => q.t >= t - this.#th.throwSampleMs);
    const first = recent[0];
    const last = recent.at(-1);
    if (!first || !last || last.t - first.t < 8) return { vx: 0, vy: 0 };
    const dt = (last.t - first.t) / 1000;
    return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt };
  }
}

/**
 * 桌面悬停与往复抚摸检测（蓝图 3.3）：输入是每帧至多一次的指针采样与命中结果。
 * 在同一只宠物上，速度 >= 60px/s 的水平往复 900ms 内达到 2 次即产出一次 pet。
 */
export class HoverTracker {
  readonly #emit: (slotId: string, event: StageInteractionEvent) => void;
  readonly #th: GestureThresholds;
  #slot: string | null = null;
  #last: { x: number; y: number; t: number } | null = null;
  #dir: -1 | 0 | 1 = 0;
  #flips: number[] = [];
  #speeds: number[] = [];
  #lastPetT = -Infinity;

  constructor(emit: (slotId: string, event: StageInteractionEvent) => void, thresholds: GestureThresholds = DEFAULT_GESTURE_THRESHOLDS) {
    this.#emit = emit;
    this.#th = thresholds;
  }

  get hoveredSlot(): string | null {
    return this.#slot;
  }

  sample(x: number, y: number, t: number, slotId: string | null): void {
    if (slotId !== this.#slot) {
      if (this.#slot !== null) this.#emit(this.#slot, { type: 'hoverEnd', x, y });
      this.#slot = slotId;
      this.#reset();
      if (slotId !== null) this.#emit(slotId, { type: 'hoverStart', x, y });
      this.#last = { x, y, t };
      return;
    }
    if (slotId === null) return;
    const last = this.#last;
    this.#last = { x, y, t };
    if (!last || t <= last.t) return;
    const vx = ((x - last.x) / (t - last.t)) * 1000;
    if (Math.abs(vx) < this.#th.petSpeedMinPxPerSec) return;
    const dir = vx > 0 ? 1 : -1;
    this.#speeds.push(Math.abs(vx));
    if (this.#speeds.length > 8) this.#speeds.shift();
    if (this.#dir !== 0 && dir !== this.#dir) this.#flips.push(t);
    this.#dir = dir;
    this.#flips = this.#flips.filter((ft) => t - ft <= this.#th.petWindowMs);
    if (this.#flips.length >= this.#th.petFlips && t - this.#lastPetT >= 300) {
      const avg = this.#speeds.reduce((a, b) => a + b, 0) / this.#speeds.length;
      this.#lastPetT = t;
      this.#flips = [];
      this.#emit(slotId, { type: 'pet', intensity: Math.min(1, Math.max(0.15, avg / 800)), x, y });
    }
  }

  /** 指针离开窗口或按下序列开始时调用 */
  leave(x: number, y: number): void {
    if (this.#slot !== null) this.#emit(this.#slot, { type: 'hoverEnd', x, y });
    this.#slot = null;
    this.#reset();
  }

  #reset(): void {
    this.#last = null;
    this.#dir = 0;
    this.#flips = [];
    this.#speeds = [];
  }
}
