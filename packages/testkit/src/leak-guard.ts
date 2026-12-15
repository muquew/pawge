/**
 * 资源泄漏守卫（实施计划 0.5，蓝图 11.1）：在一段代码前后统计尚未释放的
 * 事件监听、观察器、定时器、动画帧、空闲回调、广播通道与 Web Locks 请求。
 *
 *   const guard = installLeakGuard();
 *   await pawge.mount(); await pawge.unmount();
 *   expect(guard.outstanding()).toEqual({});
 *   guard.restore();
 */
export type LeakKind = 'listener' | 'mutationObserver' | 'resizeObserver' | 'intersectionObserver' | 'timeout' | 'interval' | 'animationFrame' | 'idleCallback' | 'broadcastChannel' | 'lock';

export interface LeakGuard {
  /** 仍未释放的资源数，只列出非零项 */
  outstanding(): Partial<Record<LeakKind, number>>;
  /** 仍未移除的事件监听明细（目标构造名 + 事件名） */
  listeners(): string[];
  restore(): void;
}

interface Patch {
  restore(): void;
}

function patchMethod<T extends object, K extends keyof T>(obj: T, key: K, wrap: (orig: T[K]) => T[K]): Patch {
  const orig = obj[key];
  obj[key] = wrap(orig);
  return {
    restore() {
      obj[key] = orig;
    },
  };
}

export function installLeakGuard(): LeakGuard {
  const g = globalThis as unknown as Record<string, unknown>;
  const counts = new Map<LeakKind, number>();
  const bump = (k: LeakKind, d: number): void => {
    counts.set(k, (counts.get(k) ?? 0) + d);
  };
  const patches: Patch[] = [];
  const listenerKeys = new Map<string, number>();
  const listenerWeak = new WeakMap<object, Map<string, Set<unknown>>>();

  // 某些环境（如 happy-dom）里 window、document 的监听方法不在全局 EventTarget.prototype 上，逐一找到真正的拥有者
  const owners = new Set<EventTarget>();
  const findOwner = (obj: unknown): void => {
    for (let p = obj as object | null; p; p = Object.getPrototypeOf(p) as object | null) {
      if (Object.prototype.hasOwnProperty.call(p, 'addEventListener')) {
        owners.add(p as EventTarget);
        return;
      }
    }
  };
  findOwner((g['EventTarget'] as { prototype: EventTarget } | undefined)?.prototype);
  findOwner(g['window']);
  findOwner(g['document']);
  const docEl = (g['document'] as Document | undefined)?.documentElement;
  findOwner(docEl);
  for (const ET of owners) {
    const keyOf = (target: object, type: string, capture: boolean): string => `${target.constructor.name}:${type}${capture ? ':capture' : ''}`;
    const captureOf = (o: unknown): boolean => (typeof o === 'boolean' ? o : typeof o === 'object' && o !== null && (o as { capture?: boolean }).capture === true);
    patches.push(
      patchMethod(ET, 'addEventListener', (orig) =>
        function (this: EventTarget, type: string, cb: unknown, o?: unknown) {
          // AbortSignal 上的监听随信号对象一同回收，不属于全局资源泄漏
          const isSignal = typeof AbortSignal !== 'undefined' && this instanceof AbortSignal;
          if (cb != null && !isSignal) {
            const k = keyOf(this, type, captureOf(o));
            let per = listenerWeak.get(this);
            if (!per) listenerWeak.set(this, (per = new Map<string, Set<unknown>>()));
            let set = per.get(k);
            if (!set) per.set(k, (set = new Set()));
            if (!set.has(cb)) {
              set.add(cb);
              bump('listener', 1);
              listenerKeys.set(k, (listenerKeys.get(k) ?? 0) + 1);
              const signal = typeof o === 'object' && o !== null ? (o as { signal?: AbortSignal }).signal : undefined;
              const once = typeof o === 'object' && o !== null && (o as { once?: boolean }).once === true;
              const drop = (): void => {
                if (set.delete(cb)) {
                  bump('listener', -1);
                  listenerKeys.set(k, (listenerKeys.get(k) ?? 1) - 1);
                }
              };
              signal?.addEventListener('abort', drop, { once: true });
              if (once) {
                const wrapped = (...a: unknown[]): unknown => {
                  drop();
                  return typeof cb === 'function' ? (cb as (...x: unknown[]) => unknown).apply(this, a) : (cb as { handleEvent(...x: unknown[]): unknown }).handleEvent(...a);
                };
                ;(orig as (...a: unknown[]) => void).call(this, type, wrapped, o); return;
              }
            }
          }
          ;(orig as (...a: unknown[]) => void).call(this, type, cb, o);
        },
      ),
      patchMethod(ET, 'removeEventListener', (orig) =>
        function (this: EventTarget, type: string, cb: unknown, o?: unknown) {
          const k = keyOf(this, type, captureOf(o));
          if (listenerWeak.get(this)?.get(k)?.delete(cb) === true) {
            bump('listener', -1);
            listenerKeys.set(k, (listenerKeys.get(k) ?? 1) - 1);
          }
          ;(orig as (...a: unknown[]) => void).call(this, type, cb, o);
        },
      ),
    );
  }

  const observerKinds: Array<[string, LeakKind]> = [
    ['MutationObserver', 'mutationObserver'],
    ['ResizeObserver', 'resizeObserver'],
    ['IntersectionObserver', 'intersectionObserver'],
  ];
  for (const [name, kind] of observerKinds) {
    const Ctor = g[name] as { prototype: { observe(...a: unknown[]): void; disconnect(): void } } | undefined;
    if (!Ctor) continue;
    const active = new WeakSet<object>();
    patches.push(
      patchMethod(Ctor.prototype, 'observe', (orig) =>
        function (this: object, ...a: unknown[]) {
          if (!active.has(this)) {
            active.add(this);
            bump(kind, 1);
          }
          orig.apply(this, a);
        },
      ),
      patchMethod(Ctor.prototype, 'disconnect', (orig) =>
        function (this: object) {
          if (active.delete(this)) bump(kind, -1);
          orig.apply(this);
        },
      ),
    );
  }

  const pairs: Array<[string, string, LeakKind, boolean]> = [
    ['setTimeout', 'clearTimeout', 'timeout', true],
    ['setInterval', 'clearInterval', 'interval', false],
    ['requestAnimationFrame', 'cancelAnimationFrame', 'animationFrame', true],
    ['requestIdleCallback', 'cancelIdleCallback', 'idleCallback', true],
  ];
  for (const [set, clear, kind, selfClearing] of pairs) {
    if (typeof g[set] !== 'function') continue;
    const live = new Set<unknown>();
    const origSet = g[set] as (...a: unknown[]) => unknown;
    const origClear = g[clear] as (id: unknown) => void;
    g[set] = (cb: unknown, ...rest: unknown[]) => {
      // eslint-disable-next-line prefer-const -- id 在回调闭包中被引用
      let id: unknown;
      const wrapped = selfClearing
        ? (...a: unknown[]) => {
            if (live.delete(id)) bump(kind, -1);
            return (cb as (...x: unknown[]) => unknown)(...a);
          }
        : cb;
      id = origSet(wrapped, ...rest);
      live.add(id);
      bump(kind, 1);
      return id;
    };
    g[clear] = (id: unknown) => {
      if (live.delete(id)) bump(kind, -1);
      origClear(id);
    };
    patches.push({
      restore() {
        g[set] = origSet;
        g[clear] = origClear;
      },
    });
  }

  const BC = g['BroadcastChannel'] as { prototype: { close(): void } } | undefined;
  if (BC) {
    const OrigBC = g['BroadcastChannel'] as new (name: string) => { close(): void };
    const closed = new WeakSet<object>();
    class GuardedBC extends OrigBC {
      constructor(name: string) {
        super(name);
        bump('broadcastChannel', 1);
      }
      override close(): void {
        if (!closed.has(this)) {
          closed.add(this);
          bump('broadcastChannel', -1);
        }
        super.close();
      }
    }
    g['BroadcastChannel'] = GuardedBC;
    patches.push({
      restore() {
        g['BroadcastChannel'] = OrigBC;
      },
    });
  }

  const nav = g['navigator'] as { locks?: { request(...a: unknown[]): Promise<unknown> } } | undefined;
  const locks = nav?.locks;
  if (locks) {
    patches.push(
      patchMethod(locks, 'request', (orig) =>
        function (this: unknown, ...a: unknown[]) {
          bump('lock', 1);
          const p = orig.apply(this, a);
          void p.finally(() => {
            bump('lock', -1);
          }).catch(() => undefined);
          return p;
        },
      ),
    );
  }

  return {
    outstanding() {
      const out: Partial<Record<LeakKind, number>> = {};
      for (const [k, v] of counts) if (v !== 0) out[k] = v;
      return out;
    },
    listeners() {
      return [...listenerKeys].filter(([, v]) => v > 0).map(([k, v]) => (v > 1 ? `${k} ×${String(v)}` : k));
    },
    restore() {
      for (const p of patches.reverse()) p.restore();
    },
  };
}
