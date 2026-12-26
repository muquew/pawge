import type { DiagnosticEntry, EntityId, LeaseGeometryView, PageSnapshot } from '@pawge/contracts';
import { DomPerception, type PerceptionTuning } from '../src/perception.js';

export interface Rig {
  readonly p: DomPerception;
  readonly ids: Map<EntityId, Element>;
  readonly diagnostics: DiagnosticEntry[];
  readonly frozen: Set<EntityId>;
  readonly offsets: Map<EntityId, { dx: number; dy: number; rotRad: number }>;
  idOf(el: Element): EntityId | undefined;
  /** 推进若干帧并等待空闲扫描，直到条件满足、边也核对完，或超时 */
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

/** speed：感知眼里的时间快几倍（慢机器：同样一片时间做得完的事少几倍） */
export function rig(tuning?: Partial<PerceptionTuning>, speed = 1): Rig {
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
        adopt(id, el) {
          const own = reverse.get(el);
          if (own !== undefined) ids.delete(own);
          reverse.set(el, id);
          ids.set(id, el);
        },
        sweepDisconnected() {
          for (const [id, el] of ids) if (!el.isConnected) ids.delete(id);
        },
      },
      leases,
      onDiagnostic: (d) => diagnostics.push(d),
    },
    speed === 1 ? { window, tuning } : { window, tuning, now: () => performance.now() * speed },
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
      // 边的核对分到好几片空闲时间里做：条件满足后再等到站得住的地方几帧没变（一直在动的页面最多多等 500 ms）
      let since = 0;
      let last = '';
      let still = 0;
      for (;;) {
        await frame();
        const now = performance.now();
        const s = p.beginFrame(now);
        const ok = cond(s);
        if (!ok && now - t0 > timeoutMs) throw new Error('等待感知结果超时');
        const key = ok ? JSON.stringify(s.platforms.map((x) => [x.id, x.walkableSegments, x.climbLeft, x.climbRight])) : '';
        still = ok && key === last ? still + 1 : 0;
        last = key;
        since = ok ? since || now : 0;
        if (ok && (still >= 6 || now - since > 500)) return s;
      }
    },
    async settle(ms = 300) {
      const t0 = performance.now();
      let s = p.beginFrame(t0);
      // 光看钟不够：忙的机器上一帧能卡住大半秒，时间到了，扫描却一片都没轮上。所以帧数也要够（按每帧 25 ms 算）
      for (let frames = 0; frames < ms / 25 || performance.now() - t0 < ms; frames++) {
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
