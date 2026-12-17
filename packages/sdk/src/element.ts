import type { PawgeInstance } from '@pawge/contracts';
import { declarativeOptions } from './declarative.js';
import { createPawge } from './create.js';
import { acquirePawge, type PawgeFactory, type PawgeLease } from './shared.js';

/** `<pawge-companion>` 的公开形状（蓝图 7.5） */
export interface PawgeCompanionElement extends HTMLElement {
  /** 当前取用的页面级实例；未连接到文档时为 null */
  readonly pawge: PawgeInstance | null;
}

/**
 * 注册 `<pawge-companion pets="bookmark,chameleon" locale="zh">`（蓝图 7.5 Web Component 薄封装）。
 * 元素本身不渲染任何内容（`display: none` 由 hidden 属性给出），连接到文档时取用页面级实例，断开时归还引用。
 * 类定义放在函数里，模块顶层不碰浏览器全局（服务端渲染安全）。重复注册同一标签名无副作用。
 */
export function definePawgeCompanion(tag = 'pawge-companion', factory: PawgeFactory = createPawge): void {
  if (typeof customElements === 'undefined' || customElements.get(tag)) return;
  class Companion extends HTMLElement implements PawgeCompanionElement {
    #lease: PawgeLease | null = null;

    get pawge(): PawgeInstance | null {
      return this.#lease?.instance ?? null;
    }

    connectedCallback(): void {
      this.hidden = true;
      if (this.#lease) return;
      const { options, unknownPets } = declarativeOptions((n) => this.getAttribute(n));
      this.#lease = acquirePawge(options, factory);
      if (unknownPets.length > 0) this.dispatchEvent(new CustomEvent('pawge-unknown-pets', { detail: unknownPets }));
      const instance = this.#lease.instance;
      void instance.settled().then(() => this.dispatchEvent(new CustomEvent('pawge-ready', { detail: instance })));
    }

    disconnectedCallback(): void {
      this.#lease?.release();
      this.#lease = null;
    }
  }
  customElements.define(tag, Companion);
}
