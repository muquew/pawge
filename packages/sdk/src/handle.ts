import type { PawgeInstance } from '@pawge/contracts';
import { PawgeKernel } from '@pawge/core';

/** 框架封装（React / Vue / Svelte / Web Component）共用的引用计数句柄（蓝图 7.5） */
export interface PawgeHandle extends PawgeInstance {
  /** 增加一次引用并确保已挂载；返回的函数减少一次引用，最后一个引用离开时才真正卸载。重复调用返回的函数无副作用 */
  retain(): () => void;
  readonly refCount: number;
}

export class PawgeSdkInstance extends PawgeKernel implements PawgeHandle {
  #refs = 0;
  #pending: Promise<void> = Promise.resolve();

  get refCount(): number {
    return this.#refs;
  }

  retain(): () => void {
    this.#refs++;
    if (this.#refs === 1) this.#pending = this.#pending.then(() => this.mount()).catch(() => undefined);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#refs--;
      if (this.#refs === 0) {
        this.#pending = this.#pending.then(() => (this.#refs === 0 ? this.unmount() : undefined)).catch(() => undefined);
      }
    };
  }

  /** 等待引用计数触发的挂载 / 卸载全部完成（测试与框架封装的卸载钩子使用） */
  settled(): Promise<void> {
    return this.#pending;
  }
}
