import type { ElementRegistrar, EntityId, LeaseGeometryView, PageSnapshot, PerceptionController, PerceptionStats } from '@pawge/contracts';
import { createSnapshot } from '../snapshot.js';

/**
 * 感知替身（实施计划 G6）：快照由测试直接设定；beginFrame 递增 frameId 并叠加租约冻结信息。
 */
export class FakePerception implements PerceptionController {
  snapshot: PageSnapshot;
  paused = false;
  disposed = false;
  frames = 0;
  readonly registered: Element[] = [];
  readonly #registrar: ElementRegistrar | null;
  readonly #leases: LeaseGeometryView | null;

  constructor(deps: { readonly registrar?: ElementRegistrar; readonly leases?: LeaseGeometryView; readonly snapshot?: PageSnapshot } = {}) {
    this.snapshot = deps.snapshot ?? createSnapshot();
    this.#registrar = deps.registrar ?? null;
    this.#leases = deps.leases ?? null;
  }

  beginFrame(nowMs: number): PageSnapshot {
    this.frames++;
    const leases = this.#leases;
    this.snapshot = {
      ...this.snapshot,
      frameId: this.snapshot.frameId + 1,
      timestamp: nowMs,
      platforms: leases ? this.snapshot.platforms.map((p) => ({ ...p, effectOffset: leases.effectOffset(p.id) })) : this.snapshot.platforms,
    };
    return this.snapshot;
  }

  getSnapshot(): PageSnapshot {
    return this.snapshot;
  }

  registerDynamicElement(el: Element): EntityId | null {
    if (!this.#registrar) return null;
    this.registered.push(el);
    return this.#registrar.register(el);
  }

  getStats(): PerceptionStats {
    return { scanMsP50: 0, scanMsP95: 0, platformCount: this.snapshot.platforms.length, degraded: false };
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  dispose(): void {
    this.disposed = true;
  }
}
