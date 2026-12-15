import type { DiagnosticEntry, EntityId, LeaseGeometryView, PageSnapshot } from '@pawge/contracts';
import { DomPerception, type PerceptionTuning } from '../src/perception.js';

export interface Rig {
  readonly p: DomPerception;
  readonly ids: Map<EntityId, Element>;
  readonly diagnostics: DiagnosticEntry[];
  readonly frozen: Set<EntityId>;
  readonly offsets: Map<EntityId, { dx: number; dy: number; rotRad: number }>;
  idOf(el: Element): EntityId | undefined;
  /** 推进若干帧并等待空闲扫描，直到条件满足或超时 */
  until(cond: (s: PageSnapshot) => boolean, timeoutMs?: number): Promise<PageSnapshot>;
  settle(ms?: number): Promise<PageSnapshot>;
  platformOf(el: Element): PageSnapshot['platforms'][number] | undefined;
  dispose(): void;
}

let root: HTMLElement | null = null;

/** 在 body 里放一段夹具 HTML（测试代码，不进入产物） */
export function fixture(html: string): HTMLElement {
  root?.remove();
  root = document.createElement('div');
  root.id = 'fixture';
  root.innerHTML = html;
  document.body.append(root);
  window.scrollTo(0, 0);
  return root;
}

export function cleanup(): void {
  root?.remove();
  root = null;
  window.scrollTo(0, 0);
}

export function rig(tuning?: Partial<PerceptionTuning>): Rig {
  const ids = new Map<EntityId, Element>();
  const reverse = new WeakMap<Element, EntityId>();
  const diagnostics: DiagnosticEntry[] = [];
  const frozen = new Set<EntityId>();
  const offsets = new Map<EntityId, { dx: number; dy: number; rotRad: number }>();
  let n = 0;
  const leases: LeaseGeometryView = {
    isFrozen: (id) => frozen.has(id),
    effectOffset: (id) => offsets.get(id) ?? null,
  };
  const p = new DomPerception(
    {
      registrar: {
        register(el) {
          let id = reverse.get(el);
          if (!id) {
            id = `e${String(n++)}` as EntityId;
            reverse.set(el, id);
            ids.set(id, el);
          }
          return id;
        },
        sweepDisconnected() {
          for (const [id, el] of ids) if (!el.isConnected) ids.delete(id);
        },
      },
      leases,
      onDiagnostic: (d) => diagnostics.push(d),
    },
    { window, tuning },
  );
  const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
  const self: Rig = {
    p,
    ids,
    diagnostics,
    frozen,
    offsets,
    idOf: (el) => reverse.get(el),
    async until(cond, timeoutMs = 3000) {
      const t0 = performance.now();
      for (;;) {
        await frame();
        const s = p.beginFrame(performance.now());
        if (cond(s)) return s;
        if (performance.now() - t0 > timeoutMs) throw new Error('等待感知结果超时');
      }
    },
    async settle(ms = 300) {
      const t0 = performance.now();
      let s = p.beginFrame(t0);
      while (performance.now() - t0 < ms) {
        await frame();
        s = p.beginFrame(performance.now());
      }
      return s;
    },
    platformOf(el) {
      const id = reverse.get(el);
      return id ? p.getSnapshot().platforms.find((x) => x.id === id) : undefined;
    },
    dispose() {
      p.dispose();
    },
  };
  return self;
}

export function rectOf(el: Element): { x: number; y: number; width: number; height: number } {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

export function $(sel: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`夹具中没有 ${sel}`);
  return el;
}
