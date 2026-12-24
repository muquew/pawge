import type { PawgeRuntimeModules, StageChromeProvider, StageHooks } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';

export interface RuntimeModulesConformanceOptions {
  readonly create: () => PawgeRuntimeModules;
  /** 需要真实 DOM 的模块（舞台、感知、沙箱）在无 DOM 环境中跳过 */
  readonly requiresDom?: boolean | undefined;
}

export const NOOP_HOOKS: StageHooks = {
  preemptAtPoint: () => false,
  hitTestSlots: () => null,
  onInteraction: () => undefined,
  onMenuRequest: () => undefined,
  onFrame: () => undefined,
  onViewportChange: () => undefined,
  onLifecycle: () => undefined,
  onDiagnostic: () => undefined,
  onHotkey: () => undefined,
};

export const NOOP_CHROME: StageChromeProvider = {
  mount: () => undefined,
  showBubble: () => undefined,
  hideBubble: () => undefined,
  openContextMenu: () => undefined,
  closeContextMenu: () => undefined,
  dispose: () => undefined,
};

/** PawgeRuntimeModules 一致性套件（蓝图 1.5）：五个工厂产出的实现都能被 core 按契约使用并干净释放 */
export function describeRuntimeModulesConformance(name: string, opts: RuntimeModulesConformanceOptions): void {
  const skipDom = opts.requiresDom === true && typeof document === 'undefined';
  describe(`PawgeRuntimeModules 一致性：${name}`, () => {
    it.skipIf(skipDom)('舞台、感知、沙箱可创建并按依赖顺序释放', () => {
      const m = opts.create();
      const stage = m.createStage({ zIndex: 2147483000, shadowMode: 'open', styleNonce: null, chrome: NOOP_CHROME, hooks: NOOP_HOOKS, hotkeys: null });
      const ids = new Map<string, Element>();
      const sandbox = m.createDomSandbox({ resolver: { resolve: (id) => ids.get(id) ?? null }, proxyHost: stage.proxyHostElement });
      const perception = m.createPerception({
        registrar: { register: (el) => {
          const id = `e:${String(ids.size)}` as Parameters<typeof sandbox.geometry.isFrozen>[0];
          ids.set(id, el);
          return id;
        }, adopt: (id, el) => void ids.set(id, el), sweepDisconnected: () => undefined },
        leases: sandbox.geometry,
        onDiagnostic: () => undefined,
      });
      const surfaces = stage.allocateSlotSurfaces('slot-0', 'canvas2d');
      expect(surfaces.body.layer).toBe('body');
      const snap = perception.beginFrame(0);
      expect(snap.viewport.width).toBeGreaterThan(0);
      const slot = sandbox.createSlotView('slot-0');
      expect(['full', 'composite-only', 'overlay-only', 'off']).toContain(slot.policy);
      expect(sandbox.activeLeaseCount).toBe(0);
      stage.releaseSlotSurfaces('slot-0');
      perception.dispose();
      sandbox.dispose();
      stage.dispose();
    });

    it('存储后端工厂：memory 偏好返回 memory 后端；auto 总能返回一个可用后端', async () => {
      const m = opts.create();
      const mem = m.createStorageBackend('memory', null);
      expect(mem.kind).toBe('memory');
      expect(await mem.put('k', { petId: 'p', schemaVersion: 1, updatedAt: 0, revision: 1, payload: 1 }, null)).toBe(true);
      expect(await mem.get('k')).toMatchObject({ revision: 1 });
      const auto = m.createStorageBackend('auto', 'ns');
      expect(['indexeddb', 'localstorage', 'memory', 'extension']).toContain(auto.kind);
    });

    it('存储工厂返回按宠隔离的作用域存储', async () => {
      const m = opts.create();
      const storage = m.createStorage(m.createStorageBackend('memory', null));
      const a = storage.scoped('pet-a', 1, null);
      const b = storage.scoped('pet-b', 1, null);
      await a.writeState({ n: 1 });
      expect(await b.readState()).toBeNull();
      expect(await a.readState()).toEqual({ n: 1 });
    });

    it('漫游工厂：independent 返回 null；roaming 返回可释放的后端', () => {
      const m = opts.create();
      expect(m.createPresence('independent')).toBeNull();
      const p = m.createPresence('roaming');
      if (p) p.dispose();
    });

    it('音频工厂：每槽位一个总线，信号可更新，可释放', async () => {
      const m = opts.create();
      const audio = m.createAudio();
      const bus = audio.busFor('slot-0');
      expect(typeof bus.effectiveSilent).toBe('boolean');
      audio.setSignals({ muted: true, pageVisible: true, reducedMotion: false, mediaPlaying: false });
      expect(audio.busFor('slot-0').effectiveSilent).toBe(true);
      bus.playPreset('pop');
      await audio.dispose();
    });
  });
}
