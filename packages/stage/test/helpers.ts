import type { Rect2D, StageHooks, StageInteractionEvent } from '@pawge/contracts';
import { createRecordingContext2D, NOOP_CHROME } from '@pawge/testkit';
import { DomStage, type StageOptions } from '../src/stage.js';
import type { FrameClock } from '../src/scheduler.js';

export interface HookLog {
  readonly interactions: Array<{ slotId: string; event: StageInteractionEvent }>;
  readonly menus: Array<Parameters<StageHooks['onMenuRequest']>[0]>;
  readonly lifecycle: string[];
  readonly hotkeys: string[];
  readonly preempts: Array<{ x: number; y: number }>;
  readonly frames: number[];
  readonly diagnostics: string[];
}

export interface StageRig {
  readonly stage: DomStage;
  readonly log: HookLog;
  advance(ms: number): void;
  frame(ms?: number): void;
  readonly rafPending: boolean;
  root(): ShadowRoot;
}

/** 可控的舞台：手动时钟、手动 rAF、命中区域由测试指定 */
export function makeStage(over: Partial<StageOptions> = {}, hit: (x: number, y: number) => string | null = () => null, origin: 'site' | 'extension' = 'site', trail: (x: number, y: number) => string | null = () => null, body: (slotId: string) => Rect2D | null = () => null): StageRig {
  let now = 0;
  let pending: ((t: number) => void) | null = null;
  const clock: FrameClock = {
    requestFrame: (cb) => {
      pending = cb;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  };
  const log: HookLog = { interactions: [], menus: [], lifecycle: [], hotkeys: [], preempts: [], frames: [], diagnostics: [] };
  const hooks: StageHooks = {
    preemptAtPoint: (x, y) => {
      log.preempts.push({ x, y });
      return false;
    },
    hitTestSlots: (x, y) => hit(x, y),
    hitTestTrail: (x, y) => trail(x, y),
    drawnBoxOf: (slotId) => body(slotId),
    onInteraction: (slotId, event) => log.interactions.push({ slotId, event }),
    onMenuRequest: (r) => log.menus.push(r),
    onFrame: (f) => log.frames.push(f.dueSlots.length),
    onViewportChange: () => undefined,
    onLifecycle: (e) => log.lifecycle.push(e),
    onDiagnostic: (d) => log.diagnostics.push(d.code),
    onHotkey: (a) => log.hotkeys.push(a),
  };
  const stage = new DomStage({ zIndex: 2147483000, shadowMode: 'open', styleNonce: null, chrome: NOOP_CHROME, hooks, hotkeys: null, ...over }, { window, clock, now: () => now, origin });
  return {
    stage,
    log,
    advance(ms: number) {
      now += ms;
    },
    frame(ms = 1000 / 60) {
      now += ms;
      const cb = pending;
      pending = null;
      cb?.(now);
    },
    get rafPending(): boolean {
      return pending !== null;
    },
    root(): ShadowRoot {
      const r = stage.hostElement.shadowRoot;
      if (!r) throw new Error('需要 open Shadow');
      return r;
    },
  };
}

export function pointer(type: string, init: PointerEventInit & { target?: EventTarget }): PointerEvent {
  const e = new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: 'mouse', button: 0, ...init });
  ;(init.target ?? document.body).dispatchEvent(e);
  return e;
}

/** 让 happy-dom 的 canvas 返回记录式 2D 上下文 */
export function stubCanvas(): () => void {
  const proto = HTMLCanvasElement.prototype;
  const orig = Object.getOwnPropertyDescriptor(proto, 'getContext');
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  Object.defineProperty(proto, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, kind: string) {
      if (kind !== '2d') return null;
      let c = contexts.get(this);
      if (!c) {
        c = createRecordingContext2D(this).ctx;
        contexts.set(this, c);
      }
      return c;
    },
  });
  return () => {
    if (orig) Object.defineProperty(proto, 'getContext', orig);
  };
}

/** 在 stubCanvas 之上让 getContext('webgl2') 返回最小替身，统计创建与交还（WEBGL_lose_context）的次数 */
export function stubWebGL2(): { created(): number; lost(): number; restore(): void } {
  const proto = HTMLCanvasElement.prototype;
  const prev = Object.getOwnPropertyDescriptor(proto, 'getContext');
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  let created = 0;
  let lost = 0;
  Object.defineProperty(proto, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (kind !== 'webgl2') return (prev?.value as ((this: HTMLCanvasElement, k: string, ...r: unknown[]) => unknown) | undefined)?.call(this, kind, ...rest) ?? null;
      let c = contexts.get(this);
      if (!c) {
        created++;
        let isLost = false;
        c = {
          viewport: () => undefined,
          clearColor: () => undefined,
          clear: () => undefined,
          isContextLost: () => isLost,
          getExtension: (name: string) =>
            name === 'WEBGL_lose_context'
              ? {
                  loseContext: () => {
                    isLost = true;
                    lost++;
                  },
                }
              : null,
        };
        contexts.set(this, c);
      }
      return c;
    },
  });
  return {
    created: () => created,
    lost: () => lost,
    restore: () => {
      if (prev) Object.defineProperty(proto, 'getContext', prev);
    },
  };
}
