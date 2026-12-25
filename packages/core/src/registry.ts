import type { ElementRegistrar, ElementResolver, EntityId } from '@pawge/contracts';

/**
 * 元素句柄登记处（蓝图 4.3）：EntityId 与元素一一对应，只持弱引用；
 * 感知层经 ElementRegistrar 登记，沙箱经 ElementResolver 取回，二者都看不到对方。
 */
export class ElementRegistry implements ElementRegistrar, ElementResolver {
  readonly #byElement = new WeakMap<Element, EntityId>();
  readonly #byId = new Map<EntityId, WeakRef<Element>>();
  #seq = 0;

  register(el: Element): EntityId {
    const known = this.#byElement.get(el);
    if (known !== undefined) return known;
    const id = `e${(++this.#seq).toString(36)}` as EntityId;
    this.#byElement.set(el, id);
    this.#byId.set(id, new WeakRef(el));
    return id;
  }

  adopt(id: EntityId, el: Element): void {
    const before = this.#byId.get(id)?.deref();
    if (before) this.#byElement.delete(before);
    const own = this.#byElement.get(el);
    if (own !== undefined) this.#byId.delete(own);
    this.#byElement.set(el, id);
    this.#byId.set(id, new WeakRef(el));
  }

  /** 已登记则返回其 id，不登记新元素 */
  idOf(el: Element): EntityId | null {
    return this.#byElement.get(el) ?? null;
  }

  resolve(id: EntityId): Element | null {
    const el = this.#byId.get(id)?.deref();
    if (!el) {
      this.#byId.delete(id);
      return null;
    }
    return el.isConnected ? el : null;
  }

  sweepDisconnected(): void {
    for (const [id, ref] of this.#byId) {
      const el = ref.deref();
      if (!el?.isConnected) this.#byId.delete(id);
      if (el && !el.isConnected) this.#byElement.delete(el);
    }
  }

  get size(): number {
    return this.#byId.size;
  }

  clear(): void {
    this.#byId.clear();
  }
}
