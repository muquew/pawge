import type { PawgeEventMap } from '@pawge/contracts';

type Handler<K extends keyof PawgeEventMap> = (payload: PawgeEventMap[K]) => void;

/**
 * 事件总线（蓝图 7.4）。宿主处理函数抛错不能打断内核：错误交给 onHandlerError 记入诊断，
 * 不再抛出到 window.onerror（宿主的错误由宿主自己的代码负责，内核只保证自身不被拖垮）。
 */
export class EventBus {
  readonly #handlers = new Map<keyof PawgeEventMap, Set<(payload: never) => void>>();
  readonly #onHandlerError: (event: keyof PawgeEventMap, err: unknown) => void;

  constructor(onHandlerError: (event: keyof PawgeEventMap, err: unknown) => void) {
    this.#onHandlerError = onHandlerError;
  }

  on<K extends keyof PawgeEventMap>(event: K, handler: Handler<K>): () => void {
    let set = this.#handlers.get(event);
    if (!set) {
      set = new Set();
      this.#handlers.set(event, set);
    }
    const h = handler as (payload: never) => void;
    set.add(h);
    return () => {
      set.delete(h);
    };
  }

  emit<K extends keyof PawgeEventMap>(event: K, payload: PawgeEventMap[K]): void {
    const set = this.#handlers.get(event);
    if (!set) return;
    for (const h of [...set]) {
      try {
        (h as Handler<K>)(payload);
      } catch (err) {
        this.#onHandlerError(event, err);
      }
    }
  }

  clear(): void {
    this.#handlers.clear();
  }
}
