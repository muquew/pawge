/**
 * 多宠与刷新率模拟台（蓝图 9.2 第 2 条）的运行时模拟件：只在 Studio 中使用。
 * - SimFrameClock：把舞台的 rAF 限到 15 / 30 / 60fps，模拟低刷新率显示器（高于真实刷新率的档位由离线对比覆盖）。
 * - SimVisualViewport：替换 window.visualViewport，模拟双指缩放（scale 与偏移），未启用时透传真实值与事件。
 * - SimHour：24 小时时间滑块，交给内核的 localHour。
 */
import type { FrameClock } from '@pawge/stage';

export class SimFrameClock implements FrameClock {
  /** null 表示不限（跟随显示器刷新） */
  capFps: number | null = null;
  #last = -Infinity;
  #seq = 0;
  readonly #pending = new Map<number, { id: number }>();
  readonly #raf: (cb: FrameRequestCallback) => number;
  readonly #caf: (id: number) => void;

  constructor(win: Window = window) {
    this.#raf = win.requestAnimationFrame.bind(win);
    this.#caf = win.cancelAnimationFrame.bind(win);
  }

  /** 原生 rAF 间隔的滑动均值（ms），用作放行容差：慢机器上原生帧本身就稀疏，不能再按固定 1ms 容差错过整帧 */
  #native = 1000 / 60;
  #lastNative = -1;

  requestFrame(cb: (nowMs: number) => void): number {
    const tick = (now: number): void => {
      if (this.#lastNative >= 0) {
        const d = now - this.#lastNative;
        if (d > 0 && d < 250) this.#native = this.#native * 0.8 + d * 0.2;
      }
      this.#lastNative = now;
      const cap = this.capFps;
      if (cap !== null) {
        const interval = 1000 / cap;
        const elapsed = now - this.#last;
        // 半个原生帧的容差：60Hz 上限 30fps 时恰好每两帧放行一帧；原生帧比上限还慢时每帧都放行
        if (elapsed < interval - this.#native / 2) {
          handle.id = this.#raf(tick);
          return;
        }
        // 相位锁定：按应到时刻推进，抖动不会累积成整帧的丢失
        this.#last = elapsed < interval * 2 ? Math.max(this.#last + interval, now - this.#native / 2) : now;
      } else {
        this.#last = now;
      }
      this.#pending.delete(key);
      cb(now);
    };
    const handle = { id: this.#raf(tick) };
    // 返回一个稳定句柄：重排的 rAF 编号放在闭包里，取消时取最新的
    const key = ++this.#seq;
    this.#pending.set(key, handle);
    return key;
  }

  cancelFrame(handle: number): void {
    const h = this.#pending.get(handle);
    this.#pending.delete(handle);
    if (h) this.#caf(h.id);
  }
}

/** 模拟双指缩放的 visualViewport：未启用时所有读数与事件透传真实对象 */
export class SimVisualViewport extends EventTarget {
  readonly #win: Window;
  readonly #real: VisualViewport | null;
  #sim: { scale: number; offsetLeft: number; offsetTop: number } | null = null;
  onresize: ((this: VisualViewport, ev: Event) => unknown) | null = null;
  onscroll: ((this: VisualViewport, ev: Event) => unknown) | null = null;
  onscrollend: ((this: VisualViewport, ev: Event) => unknown) | null = null;

  constructor(win: Window, real: VisualViewport | null) {
    super();
    this.#win = win;
    this.#real = real;
    for (const type of ['resize', 'scroll']) {
      real?.addEventListener(type, () => {
        if (!this.#sim) this.dispatchEvent(new Event(type));
      });
    }
  }

  /** 安装到 window 上（舞台与感知创建之前调用） */
  static install(win: Window = window): SimVisualViewport {
    const sim = new SimVisualViewport(win, win.visualViewport);
    Object.defineProperty(win, 'visualViewport', { configurable: true, get: () => sim });
    return sim;
  }

  get simulated(): boolean {
    return this.#sim !== null;
  }

  /** 设置模拟缩放；scale ≤ 1 视为关闭模拟。偏移按可见区钳制在布局视口内 */
  simulate(scale: number, focusX = 0.5, focusY = 0.5): void {
    if (!(scale > 1)) {
      if (this.#sim === null) return;
      this.#sim = null;
    } else {
      const w = this.#layoutWidth();
      const h = this.#layoutHeight();
      const vw = w / scale;
      const vh = h / scale;
      this.#sim = { scale, offsetLeft: Math.max(0, Math.min(w - vw, focusX * w - vw / 2)), offsetTop: Math.max(0, Math.min(h - vh, focusY * h - vh / 2)) };
    }
    this.dispatchEvent(new Event('resize'));
    this.dispatchEvent(new Event('scroll'));
  }

  #layoutWidth(): number {
    return this.#win.document.documentElement.clientWidth || this.#win.innerWidth;
  }

  #layoutHeight(): number {
    return this.#win.document.documentElement.clientHeight || this.#win.innerHeight;
  }

  get scale(): number {
    return this.#sim?.scale ?? this.#real?.scale ?? 1;
  }

  get width(): number {
    return this.#sim ? this.#layoutWidth() / this.#sim.scale : this.#real?.width ?? this.#layoutWidth();
  }

  get height(): number {
    return this.#sim ? this.#layoutHeight() / this.#sim.scale : this.#real?.height ?? this.#layoutHeight();
  }

  get offsetLeft(): number {
    return this.#sim?.offsetLeft ?? this.#real?.offsetLeft ?? 0;
  }

  get offsetTop(): number {
    return this.#sim?.offsetTop ?? this.#real?.offsetTop ?? 0;
  }

  get pageLeft(): number {
    return this.#win.scrollX + this.offsetLeft;
  }

  get pageTop(): number {
    return this.#win.scrollY + this.offsetTop;
  }
}

/** 24 小时时间滑块：null 表示跟随真实时钟 */
export class SimHour {
  hour: number | null = null;

  read(): number {
    if (this.hour !== null) return this.hour;
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }
}
