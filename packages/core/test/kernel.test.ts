import type { BubbleRenderPayload, EntityId, PawgeEventMap, PetDirectorCommand, PetInspectState, PetWorld, Rect2D, StageController, VisitorSettings } from '@pawge/contracts';
import { createFakeRuntime, createSnapshot, describeRuntimeModulesConformance, entityId, platform, type NullPresence } from '@pawge/testkit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BREAKER_TRIP_COUNT, createPawgeKernel, PRIVACY_VEIL_OPACITY } from '../src/index.js';
import { config, flushMicrotasks, harness, ProbePet, setMode, traceRuntime, type Harness } from './helpers.js';

/** 上一句闲话过去够久，下一句说得出来（kernel.ts 的 CHATTER_GAP_MS） */
const QUIET_FRAMES = 26 * 60;

const hostErrors: string[] = [];
const onError = (e: ErrorEvent): void => {
  hostErrors.push(`error:${e.message}`);
};
const onRejection = (e: PromiseRejectionEvent): void => {
  hostErrors.push(`rejection:${String(e.reason)}`);
};

beforeEach(() => {
  hostErrors.length = 0;
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
});

afterEach(() => {
  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onRejection);
  // 任何用例都不允许把宠物的异常漏给宿主（蓝图 7.3、11.2）
  expect(hostErrors).toEqual([]);
});

describeRuntimeModulesConformance('testkit 全替身（core 测试所用）', { create: () => createFakeRuntime().modules, requiresDom: true });

describe('挂载幂等（蓝图 7.5）', () => {
  it('重复 mount 只有一个舞台；挂载 → 卸载 → 再挂载（StrictMode）只留一个舞台', async () => {
    const rt = createFakeRuntime();
    let stages = 0;
    const createStage = rt.modules.createStage.bind(rt.modules);
    const modules = { ...rt.modules, createStage: (o: Parameters<typeof createStage>[0]) => (stages++, createStage(o)) };
    const kernel = createPawgeKernel(modules, config());
    await Promise.all([kernel.mount(), kernel.mount()]);
    expect(stages).toBe(1);
    // StrictMode：不等 mount 完成就卸载，再挂载
    const m = kernel.unmount().then(() => kernel.mount());
    await m;
    expect(stages).toBe(2);
    expect(rt.stage().disposed).toBe(false);
    expect(kernel.getStatus().mounted).toBe(true);
    await kernel.unmount();
    await kernel.unmount();
    expect(rt.stage().disposed).toBe(true);
    expect(kernel.getStatus().mounted).toBe(false);
  });

  it('挂载中途卸载：不留第二个舞台，也不加载宠物', async () => {
    const rt = createFakeRuntime();
    const log: string[] = [];
    const kernel = createPawgeKernel(rt.modules, config({ pets: [new ProbePet(log)] }));
    const mounting = kernel.mount();
    const unmounting = kernel.unmount();
    await Promise.all([mounting, unmounting]);
    expect(rt.stage().disposed).toBe(true);
    expect(log.filter((l) => l.endsWith('.mount'))).toEqual([]);
  });

  it('舞台冲突发出可恢复的 ERR_STAGE_CONFLICT 并保持未挂载', async () => {
    const rt = createFakeRuntime();
    const modules = {
      ...rt.modules,
      createStage: () => {
        throw Object.assign(new Error('another stage'), { code: 'ERR_STAGE_CONFLICT' });
      },
    };
    const kernel = createPawgeKernel(modules, config());
    const errors: PawgeEventMap['error'][] = [];
    kernel.on('error', (e) => errors.push(e));
    await kernel.mount();
    expect(errors.map((e) => [e.code, e.recoverable])).toEqual([['ERR_STAGE_CONFLICT', true]]);
    expect(kernel.getStatus().mounted).toBe(false);
  });

  it('privacy.disabledDomains 匹配当前主机（含子域）时不挂载', async () => {
    const rt = createFakeRuntime();
    const kernel = createPawgeKernel(rt.modules, config({ hostname: 'docs.example.test', privacy: { pausePerception: false, disabledDomains: ['example.test'] } }));
    await kernel.mount();
    expect(kernel.getStatus().mounted).toBe(false);
  });

  it('子框架中默认不挂载，发 ERR_IFRAME_SKIPPED；allowIframe 时照常挂载', async () => {
    const rt = createFakeRuntime();
    const kernel = createPawgeKernel(rt.modules, config({ frame: 'child' }));
    const errors: string[] = [];
    kernel.on('error', (e) => errors.push(e.code));
    await kernel.mount();
    expect(errors).toEqual(['ERR_IFRAME_SKIPPED']);
    expect(kernel.getStatus().mounted).toBe(false);
    const allowed = createPawgeKernel(createFakeRuntime().modules, config({ frame: 'child', allowIframe: true }));
    await allowed.mount();
    expect(allowed.getStatus().mounted).toBe(true);
    await allowed.unmount();
  });

  it('存储后端按偏好创建；拿不到所选后端时发可恢复的 ERR_STORAGE_FALLBACK', async () => {
    const rt = createFakeRuntime();
    const kernel = createPawgeKernel(rt.modules, config({ storage: 'auto', storageNamespace: 'site-a' }));
    const errors: Array<[string, boolean]> = [];
    kernel.on('error', (e) => errors.push([e.code, e.recoverable]));
    await kernel.mount();
    expect(rt.backendRequests).toEqual([{ preference: 'auto', namespace: 'site-a' }]);
    expect(errors).toEqual([['ERR_STORAGE_FALLBACK', true]]);
    await kernel.unmount();
  });

  it('配置里的宠物在挂载时依次加载并发出 ready', async () => {
    const rt = createFakeRuntime();
    const log: string[] = [];
    const kernel = createPawgeKernel(rt.modules, config({ pets: [new ProbePet(log, { id: 'a' }), () => Promise.resolve(new ProbePet(log, { id: 'b' }))] }));
    const ready: string[][] = [];
    kernel.on('ready', (r) => ready.push([...r.slotIds]));
    await kernel.mount();
    expect(ready).toEqual([['slot-1', 'slot-2']]);
    expect(kernel.getStatus().slots.map((s) => s.petId)).toEqual(['a', 'b']);
    await kernel.unmount();
    expect(log.filter((l) => l.endsWith('unmount'))).toEqual(['a.unmount', 'b.unmount']);
  });

  it('ready 补发给晚到的订阅者；取消订阅或卸载后不再补发', async () => {
    const rt = createFakeRuntime();
    const kernel = createPawgeKernel(rt.modules, config({ pets: [new ProbePet([], { id: 'a' })] }));
    await kernel.mount();
    const late: string[][] = [];
    kernel.on('ready', (r) => late.push([...r.slotIds]));
    const cancelled: string[][] = [];
    kernel.on('ready', (r) => cancelled.push([...r.slotIds]))();
    await Promise.resolve();
    expect(late).toEqual([['slot-1']]);
    expect(cancelled).toEqual([]);
    await kernel.unmount();
    const afterUnmount: string[][] = [];
    kernel.on('ready', (r) => afterUnmount.push([...r.slotIds]));
    await Promise.resolve();
    expect(afterUnmount).toEqual([]);
  });
});

describe('6 步热切换事务（蓝图 7.1）', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness();
  });
  afterEach(async () => {
    await h.kernel.unmount();
  });

  it('调用顺序：预加载 -> 回滚旧租约 -> 旧宠落盘 -> 卸载旧宠 -> 复用 body 层 -> 挂载新宠', async () => {
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'old' }));
    h.frames(2);
    traceRuntime(h);
    h.log.length = 0;
    const events: string[] = [];
    h.kernel.on('petRemoved', (e) => events.push(`removed:${e.petId}`));
    h.kernel.on('petLoaded', (e) => events.push(`loaded:${e.petId}`));
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'next' }), 'slot-1');
    expect(h.log).toEqual(['next.preload', 'sandbox.rollback(slot-1,unmount)', 'old.flush', 'old.unmount', 'next.mount']);
    expect(events).toEqual(['removed:old', 'loaded:next']);
  });

  it('renderMode 不同则重建 body 层', async () => {
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'old' }));
    traceRuntime(h);
    h.log.length = 0;
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'gl', renderMode: 'webgl2' }), 'slot-1');
    expect(h.log).toEqual(['gl.preload', 'sandbox.rollback(slot-1,unmount)', 'old.flush', 'old.unmount', 'stage.release(slot-1)', 'stage.allocate(slot-1,webgl2)', 'gl.mount']);
  });

  it('mount 失败：回滚新宠，按旧 renderMode 重建 body 层并重新挂载旧宠，发 ERR_PET_LOAD_FAILED', async () => {
    const old = new ProbePet(h.log, { id: 'old' });
    await h.kernel.loadPet(old);
    traceRuntime(h);
    h.log.length = 0;
    const bad = new ProbePet(h.log, { id: 'bad', renderMode: 'webgl2' });
    bad.failMount = true;
    await expect(h.kernel.loadPet(bad, 'slot-1')).rejects.toMatchObject({ code: 'ERR_PET_LOAD_FAILED', recoverable: true });
    expect(h.log).toEqual([
      'bad.preload', 'sandbox.rollback(slot-1,unmount)', 'old.flush', 'old.unmount',
      'stage.release(slot-1)', 'stage.allocate(slot-1,webgl2)', 'bad.mount', 'bad.unmount',
      'sandbox.rollback(slot-1,unmount)', 'stage.release(slot-1)', 'stage.allocate(slot-1,canvas2d)', 'old.mount',
    ]);
    expect(h.errors.map((e) => e.code)).toEqual(['ERR_PET_LOAD_FAILED']);
    expect(h.kernel.getStatus().slots).toMatchObject([{ slotId: 'slot-1', petId: 'old', healthy: true }]);
    const before = old.updates;
    h.frames(3);
    expect(old.updates).toBe(before + 3);
  });

  it('apiVersion 不一致发 ERR_PET_INCOMPATIBLE，旧宠不受影响', async () => {
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'old' }));
    h.log.length = 0;
    await expect(h.kernel.loadPet(new ProbePet(h.log, { id: 'future', apiVersion: 99 }), 'slot-1')).rejects.toMatchObject({ code: 'ERR_PET_INCOMPATIBLE' });
    expect(h.log).toEqual([]);
    expect(h.kernel.getStatus().slots[0]?.petId).toBe('old');
  });

  it('预加载失败直接中止，旧宠照常运行', async () => {
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'old' }));
    const bad = new ProbePet(h.log, { id: 'slow' });
    bad.failPreload = true;
    await expect(h.kernel.loadPet(bad, 'slot-1')).rejects.toMatchObject({ code: 'ERR_PET_LOAD_FAILED' });
    expect(h.log).not.toContain('old.unmount');
  });

  it('非法 id 与保留 id 被拒绝', async () => {
    await expect(h.kernel.addPet(new ProbePet(h.log, { id: 'Bad_Id' }))).rejects.toMatchObject({ code: 'ERR_PET_INCOMPATIBLE' });
    await expect(h.kernel.addPet(new ProbePet(h.log, { id: 'pawge' }))).rejects.toMatchObject({ code: 'ERR_PET_INCOMPATIBLE' });
    expect(h.kernel.getStatus().slots).toEqual([]);
  });

  it('maxPets：达到上限时 addPet 以 ERR_SLOT_LIMIT 拒绝，不挤掉已有宠物', async () => {
    const h2 = await harness({ maxPets: 2 });
    await h2.kernel.addPet(new ProbePet(h2.log, { id: 'a' }));
    await h2.kernel.addPet(new ProbePet(h2.log, { id: 'b' }));
    await expect(h2.kernel.addPet(new ProbePet(h2.log, { id: 'c' }))).rejects.toMatchObject({ code: 'ERR_SLOT_LIMIT', recoverable: true });
    expect(h2.kernel.getStatus().slots.map((s) => s.petId)).toEqual(['a', 'b']);
    await h2.kernel.unmount();
  });

  it('setVariant：简化事务只换躯体，失败按旧方案重建并发可恢复错误', async () => {
    const pet = new ProbePet(h.log, { id: 'v', variants: [{ id: 'a', nameKey: 'v.a', renderMode: 'canvas2d' }, { id: 'b', nameKey: 'v.b', renderMode: 'webgl2' }] });
    await h.kernel.loadPet(pet);
    traceRuntime(h);
    h.log.length = 0;
    const changes: string[] = [];
    h.kernel.on('variantChange', (e) => changes.push(e.variant));
    await h.kernel.setVariant('slot-1', 'b');
    expect(h.log).toEqual(['sandbox.rollback(slot-1,unmount)', 'stage.release(slot-1)', 'stage.allocate(slot-1,webgl2)', 'v.setVariant:b']);
    expect(changes).toEqual(['b']);
    h.log.length = 0;
    pet.failVariant = true;
    await h.kernel.setVariant('slot-1', 'a');
    expect(h.log).toEqual(['sandbox.rollback(slot-1,unmount)', 'stage.release(slot-1)', 'stage.allocate(slot-1,canvas2d)', 'v.setVariant:a', 'stage.release(slot-1)', 'stage.allocate(slot-1,webgl2)']);
    expect(h.errors).toMatchObject([{ code: 'ERR_PET_LOAD_FAILED', recoverable: true }]);
    expect(h.log).not.toContain('v.unmount');
  });

  it('setVariant：新方案的上下文拿不到（无 WebGL2）时不调用宠物，按旧方案重建并发可恢复错误', async () => {
    const pet = new ProbePet(h.log, { id: 'v', variants: [{ id: 'a', nameKey: 'v.a', renderMode: 'canvas2d' }, { id: 'b', nameKey: 'v.b', renderMode: 'webgl2' }] });
    await h.kernel.loadPet(pet);
    const stage = h.rt.stage();
    const alloc = stage.allocateSlotSurfaces.bind(stage);
    stage.allocateSlotSurfaces = (slotId, mode) => {
      if (mode === 'webgl2') throw Object.assign(new Error('no webgl2'), { code: 'ERR_SURFACE_UNAVAILABLE' });
      return alloc(slotId, mode);
    };
    traceRuntime(h);
    h.log.length = 0;
    const changes: string[] = [];
    h.kernel.on('variantChange', (e) => changes.push(e.variant));
    await h.kernel.setVariant('slot-1', 'b');
    // 旧画布已随分配回收：宠物以原方案重新绑定躯体与管线
    expect(h.log).toEqual(['sandbox.rollback(slot-1,unmount)', 'stage.release(slot-1)', 'stage.allocate(slot-1,webgl2)', 'stage.allocate(slot-1,canvas2d)', 'v.setVariant:a']);
    expect(changes).toEqual([]);
    expect(h.errors).toMatchObject([{ code: 'ERR_SURFACE_UNAVAILABLE', recoverable: true, slotId: 'slot-1' }]);
    expect(h.kernel.getStatus().slots).toMatchObject([{ petId: 'v', healthy: true, variant: 'a' }]);
  });

  it('loadPet：新宠需要的上下文拿不到时以 ERR_SURFACE_UNAVAILABLE 失败，旧宠原样回来', async () => {
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'old' }));
    const stage = h.rt.stage();
    const alloc = stage.allocateSlotSurfaces.bind(stage);
    stage.allocateSlotSurfaces = (slotId, mode) => {
      if (mode === 'webgl2') throw new Error('no webgl2');
      return alloc(slotId, mode);
    };
    h.log.length = 0;
    await expect(h.kernel.loadPet(new ProbePet(h.log, { id: 'gl', renderMode: 'webgl2' }), 'slot-1')).rejects.toMatchObject({ code: 'ERR_SURFACE_UNAVAILABLE', recoverable: true });
    expect(h.log).not.toContain('gl.mount');
    expect(h.kernel.getStatus().slots).toMatchObject([{ slotId: 'slot-1', petId: 'old', healthy: true }]);
  });

  it('loadPet：默认 3D 的宠物在无 WebGL2 时改用它的 2D 方案上台（蓝图 11.5），并记一条诊断', async () => {
    const stage = h.rt.stage();
    const alloc = stage.allocateSlotSurfaces.bind(stage);
    stage.allocateSlotSurfaces = (slotId, mode) => {
      if (mode === 'webgl2') throw new Error('no webgl2');
      return alloc(slotId, mode);
    };
    traceRuntime(h);
    h.log.length = 0;
    const pet = new ProbePet(h.log, { id: 'toon', renderMode: 'webgl2', variants: [{ id: 'toon3d', nameKey: 'v.t', renderMode: 'webgl2' }, { id: 'flat', nameKey: 'v.f', renderMode: 'canvas2d' }] });
    await h.kernel.loadPet(pet, 'slot-1');
    expect(h.log).toEqual(['toon.preload', 'stage.allocate(slot-1,webgl2)', 'stage.allocate(slot-1,canvas2d)', 'toon.mount:flat']);
    expect(h.errors).toEqual([]);
    expect(h.kernel.getStatus().slots).toMatchObject([{ petId: 'toon', healthy: true, variant: 'flat' }]);
    expect(h.kernel.getDiagnostics().recentEvents.map((d) => d.code)).toEqual(expect.arrayContaining(['surface.unavailable', 'surface.fallback']));
    // 改选只对这一次挂载有效：同一槽位随后换上的宠物不会收到它
    h.log.length = 0;
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'next' }), 'slot-1');
    expect(h.log).toContain('next.mount');
  });

  it('loadPet：没有 2D 方案、或宠物不理会改选的方案时，仍以 ERR_SURFACE_UNAVAILABLE 失败且不留宠', async () => {
    const stage = h.rt.stage();
    const alloc = stage.allocateSlotSurfaces.bind(stage);
    stage.allocateSlotSurfaces = (slotId, mode) => {
      if (mode === 'webgl2') throw new Error('no webgl2');
      return alloc(slotId, mode);
    };
    const only3d = new ProbePet(h.log, { id: 'only3d', renderMode: 'webgl2', variants: [{ id: 'toon3d', nameKey: 'v.t', renderMode: 'webgl2' }] });
    await expect(h.kernel.loadPet(only3d, 'slot-1')).rejects.toMatchObject({ code: 'ERR_SURFACE_UNAVAILABLE', recoverable: true });
    expect(h.log).not.toContain('only3d.mount');
    const stubborn = new ProbePet(h.log, { id: 'stubborn', renderMode: 'webgl2', variants: [{ id: 'toon3d', nameKey: 'v.t', renderMode: 'webgl2' }, { id: 'flat', nameKey: 'v.f', renderMode: 'canvas2d' }] });
    stubborn.ignoreWorldVariant = true;
    await expect(h.kernel.loadPet(stubborn, 'slot-1')).rejects.toMatchObject({ code: 'ERR_SURFACE_UNAVAILABLE', recoverable: true });
    expect(h.log).toEqual(expect.arrayContaining(['stubborn.mount:flat', 'stubborn.unmount']));
    expect(h.kernel.getStatus().slots).toMatchObject([{ slotId: 'slot-1', petId: '', healthy: false }]);
  });

  it('removePet：回滚、落盘、卸载、回收画布并发出 petRemoved', async () => {
    await h.kernel.addPet(new ProbePet(h.log, { id: 'a' }));
    traceRuntime(h);
    h.log.length = 0;
    await h.kernel.removePet('slot-1');
    expect(h.log).toEqual(['sandbox.rollback(slot-1,unmount)', 'a.flush', 'a.unmount', 'stage.release(slot-1)']);
    expect(h.kernel.getStatus().slots).toEqual([]);
  });
});

describe('槽位熔断（蓝图 7.3）', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness();
  });
  afterEach(async () => {
    await h.kernel.unmount();
  });

  it('update 同步抛错：当帧以 fault-circuit 回滚该槽位，下一帧照常尝试', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    let boom = true;
    pet.failUpdate = () => {
      const b = boom;
      boom = false;
      return b;
    };
    const sandbox = h.rt.sandbox();
    h.frames(1);
    expect(sandbox.rollbacks).toContainEqual({ scope: 'slot', slotId: 'slot-1', reason: 'fault-circuit' });
    expect(h.kernel.getDiagnostics().recentEvents.some((e) => e.level === 'fault' && e.code === 'pet.update')).toBe(true);
    h.frames(2);
    expect(pet.updates).toBe(3);
    expect(h.kernel.getStatus().slots[0]?.healthy).toBe(true);
  });

  it('异步拒绝（onInteraction 返回被拒 Promise）与 onFlush 回调抛错同样被捕获计数，3s 内第 3 次跳闸', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    pet.asyncInteractionFault = true;
    const stage = h.rt.stage();
    stage.interact('slot-1', { type: 'tap', x: 110, y: 110 });
    h.frames(1);
    await flushMicrotasks();
    pet.world?.onFlush(() => {
      throw new Error('flush boom');
    });
    stage.lifecycle('hidden');
    await flushMicrotasks();
    stage.lifecycle('visible');
    expect(h.kernel.getStatus().slots[0]?.healthy).toBe(true);
    pet.failUpdate = () => true;
    h.frames(1);
    await flushMicrotasks();
    expect(h.kernel.getStatus().slots[0]).toMatchObject({ healthy: false });
    expect(h.errors.filter((e) => e.code === 'ERR_PET_RUNTIME_FAULT')).toHaveLength(1);
    expect(stage.calls).toContainEqual({ op: 'release', slotId: 'slot-1' });
    expect(stage.calls.some((c) => c.op === 'showBubble' && c.payload.slotId === 'slot-1')).toBe(true);
    expect(h.log).toContain('probe.unmount');
  });

  it('间隔超过 3s 的偶发异常不会跳闸', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    let n = 0;
    pet.failUpdate = () => ++n % 200 === 0; // 每 200 帧（约 3.3s）一次
    h.frames(200 * (BREAKER_TRIP_COUNT + 2));
    expect(h.kernel.getStatus().slots[0]?.healthy).toBe(true);
  });

  it('跳闸只影响故障槽位：同屏健康槽位帧数不受影响', async () => {
    const bad = new ProbePet(h.log, { id: 'bad' });
    const good = new ProbePet(h.log, { id: 'good' });
    await h.kernel.addPet(bad);
    await h.kernel.addPet(good);
    bad.failUpdate = () => true;
    h.frames(30);
    expect(good.updates).toBe(30);
    expect(bad.updates).toBe(BREAKER_TRIP_COUNT);
    expect(h.kernel.getStatus().slots.map((s) => [s.petId, s.healthy])).toEqual([['bad', false], ['good', true]]);
  });

  it('跳闸后菜单保留“重新召唤”；同一会话第二次跳闸后不再提供', async () => {
    const make = (): ProbePet => {
      const p = new ProbePet(h.log, { id: 'flaky' });
      p.failUpdate = () => true;
      return p;
    };
    let current = make();
    await h.kernel.addPet(() => Promise.resolve((current = make())));
    const stage = h.rt.stage();
    h.frames(5);
    stage.requestMenu(null, 10, 10);
    expect(stage.selectMenu(['resummon:slot-1'])).toBe(true);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(h.kernel.getStatus().slots[0]?.healthy).toBe(true);
    current.failUpdate = () => true;
    h.frames(5);
    expect(h.kernel.getStatus().slots[0]?.healthy).toBe(false);
    stage.requestMenu(null, 10, 10);
    expect(stage.selectMenu(['resummon:slot-1'])).toBe(false);
    expect(h.errors.filter((e) => e.code === 'ERR_PET_RUNTIME_FAULT').map((e) => e.recoverable)).toEqual([true, false]);
  });

  it('宿主事件处理函数抛错不打断内核，记入诊断', async () => {
    h.kernel.on('petLoaded', () => {
      throw new Error('host bug');
    });
    await h.kernel.addPet(new ProbePet(h.log));
    expect(h.kernel.getDiagnostics().recentEvents.some((e) => e.code === 'event.handler')).toBe(true);
  });
});

describe('帧管线（蓝图 1.4）', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness();
  });
  afterEach(async () => {
    await h.kernel.unmount();
  });

  it('dt 硬钳制 <= 1/15 s；手势在 update 之前分发', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    h.frames(1, 0.5);
    expect(pet.dts.at(-1)).toBeCloseTo(1 / 15, 6);
    h.rt.stage().interact('slot-1', { type: 'tap', x: 1, y: 2 });
    expect(pet.interactions).toEqual([]);
    h.frames(1);
    expect(pet.interactions).toEqual([{ type: 'tap', x: 1, y: 2 }]);
  });

  it('命中检测按叠放逆序，后加入者在上', async () => {
    await h.kernel.addPet(new ProbePet(h.log, { id: 'a' }));
    await h.kernel.addPet(new ProbePet(h.log, { id: 'b' }));
    expect(h.rt.stage().pointerDown(110, 110)).toEqual({ preempted: false, slotId: 'slot-2' });
    expect(h.rt.stage().pointerDown(5, 5).slotId).toBeNull();
  });

  it('模态变化只在切换时通知舞台退让', async () => {
    await h.kernel.addPet(new ProbePet(h.log));
    const p = h.rt.perception();
    p.snapshot = { ...p.snapshot, viewport: { ...p.snapshot.viewport, modalActive: true, modalMinZIndex: 900 } };
    h.frames(3);
    const yields = h.rt.stage().calls.filter((c) => c.op === 'modalYield');
    expect(yields).toEqual([{ op: 'modalYield', active: true, modalMinZIndex: 900 }]);
    p.snapshot = { ...p.snapshot, viewport: { ...p.snapshot.viewport, modalActive: false, modalMinZIndex: null } };
    h.frames(3);
    expect(h.rt.stage().calls.filter((c) => c.op === 'modalYield')).toHaveLength(2);
  });

  it('拖拽期间帧率档强制为 active，松手后回到宠物申请的档位', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    h.frames(1);
    pet.world?.requestFrameRate('sleep');
    const stage = h.rt.stage();
    expect(stage.frameRates.get('slot-1')).toBe('sleep');
    stage.interact('slot-1', { type: 'grabStart', x: 0, y: 0 });
    expect(stage.frameRates.get('slot-1')).toBe('active');
    stage.interact('slot-1', { type: 'throwRelease', x: 0, y: 0, vx: 0, vy: 0 });
    expect(stage.frameRates.get('slot-1')).toBe('sleep');
  });

  it('页面隐藏：几只一起存，前一只存得慢，后一只也不用排队等', async () => {
    const h = await harness();
    const slow = new ProbePet(h.log, { id: 'slow' });
    const next = new ProbePet(h.log, { id: 'next' });
    await h.kernel.addPet(slow);
    await h.kernel.addPet(next);
    slow.world?.onFlush(() => new Promise(() => undefined));
    h.log.length = 0;
    h.rt.stage().lifecycle('hidden');
    expect(h.log.filter((l) => l.endsWith('.flush'))).toEqual(['slow.flush', 'next.flush']);
  });

  it('摸过它：停手两秒就存，不等 15 秒；鼠标只是路过的不算', async () => {
    const h = await harness();
    const a = new ProbePet(h.log, { id: 'a' });
    await h.kernel.addPet(a);
    h.frames(2);
    h.log.length = 0;
    const saves = (): number => h.log.filter((l) => l === 'a.flush').length;
    const touch = (type: 'hoverStart' | 'tap'): void => h.rt.stage().interact('slot-1', { type, x: 110, y: 110 });
    touch('hoverStart');
    h.frames(180);
    expect(saves()).toBe(0);
    touch('tap');
    h.frames(60);
    touch('tap');
    h.frames(90);
    expect(saves()).toBe(0);
    h.frames(45);
    expect(saves()).toBe(1);
    h.frames(180);
    expect(saves()).toBe(1);
  });

  it('页面隐藏：回滚全部租约、暂停感知、落盘；恢复后感知继续', async () => {
    await h.kernel.addPet(new ProbePet(h.log));
    const stage = h.rt.stage();
    stage.lifecycle('hidden');
    await flushMicrotasks();
    expect(h.rt.sandbox().rollbacks).toContainEqual({ scope: 'all', reason: 'hidden' });
    expect(h.rt.perception().paused).toBe(true);
    expect(h.log).toContain('probe.flush');
    stage.lifecycle('visible');
    expect(h.rt.perception().paused).toBe(false);
  });

  it('旧世界在宠物卸载后失效：迟到的 emitState / onFlush 不影响新宠', async () => {
    const old = new ProbePet(h.log, { id: 'old' });
    await h.kernel.loadPet(old);
    const staleWorld = old.world;
    await h.kernel.loadPet(new ProbePet(h.log, { id: 'next' }), 'slot-1');
    staleWorld?.emitState({ action: 'ghost', expression: 'sad' });
    h.log.length = 0;
    staleWorld?.onFlush(() => {
      h.log.push('ghost.flush');
    });
    h.rt.stage().lifecycle('hidden');
    await flushMicrotasks();
    expect(h.log).toEqual(['next.flush']);
    expect(h.kernel.getStatus().slots[0]?.action).not.toBe('ghost');
  });

  it('诊断：环形缓冲上限 50 条，带帧率与感知统计', async () => {
    await h.kernel.addPet(new ProbePet(h.log));
    for (let i = 0; i < 80; i++) h.rt.stage().hooks.onDiagnostic({ level: 'info', code: `n${String(i)}`, detail: '' });
    h.frames(30);
    const d = h.kernel.getDiagnostics();
    expect(d.recentEvents).toHaveLength(50);
    expect(d.recentEvents.at(-1)?.code).toBe('n79');
    expect(d.measuredFps).toBeGreaterThan(55);
    expect(d.fpsTier).toBe('active');
  });
});

describe('安全裁决与隐私面纱（蓝图 7.2）', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness();
  });
  afterEach(async () => {
    await h.kernel.unmount();
  });

  it('合规宠物（300ms 内 safetyAck）不施加面纱；裁决期间沙箱按槽位收紧', async () => {
    const pet = new ProbePet(h.log, { bounds: { x: 10, y: 10, width: 20, height: 20 } });
    await h.kernel.addPet(pet);
    setMode(h, 'avertGaze');
    h.frames(30);
    expect(pet.world?.safety.mode).toBe('avertGaze');
    expect(h.rt.stage().veils.get('slot-1') ?? 1).toBe(1);
    expect(h.rt.sandbox().restricted.get('slot-1')).toBe('user-preempt');
    setMode(h, 'normal');
    h.frames(2);
    expect(h.rt.sandbox().restricted.has('slot-1')).toBe(false);
  });

  it('不确认模式的自治宠物：300ms 后施加 0.15 面纱，裁决解除后撤销', async () => {
    const pet = new ProbePet(h.log, { ack: false });
    await h.kernel.addPet(pet);
    setMode(h, 'yieldModal');
    h.frames(10); // ~167ms：仍在宽限期
    expect(h.rt.stage().veils.get('slot-1') ?? 1).toBe(1);
    h.frames(20);
    expect(h.rt.stage().veils.get('slot-1')).toBe(PRIVACY_VEIL_OPACITY);
    setMode(h, 'normal');
    h.frames(1);
    expect(h.rt.stage().veils.get('slot-1')).toBe(1);
  });

  it('确认了模式但躯体压在敏感框上：同样施加面纱', async () => {
    const pet = new ProbePet(h.log, { bounds: { x: 320, y: 290, width: 40, height: 40 } });
    await h.kernel.addPet(pet);
    setMode(h, 'avertGaze');
    h.frames(30);
    expect(h.rt.stage().veils.get('slot-1')).toBe(PRIVACY_VEIL_OPACITY);
    pet.bounds = { x: 10, y: 10, width: 20, height: 20 };
    h.frames(1);
    expect(h.rt.stage().veils.get('slot-1')).toBe(1);
  });

  it('拎起只影响被拎的槽位', async () => {
    const a = new ProbePet(h.log, { id: 'a' });
    const b = new ProbePet(h.log, { id: 'b' });
    await h.kernel.addPet(a);
    await h.kernel.addPet(b);
    h.rt.stage().interact('slot-1', { type: 'grabStart', x: 0, y: 0 });
    h.frames(1);
    expect(a.world?.safety.mode).toBe('dragged');
    expect(b.world?.safety.mode).toBe('normal');
  });
});

describe('菜单与技能点播（蓝图 3.2、5.8）', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness();
  });
  afterEach(async () => {
    await h.kernel.unmount();
  });

  const skills = [
    { id: 'poke', nameKey: 'skill.poke', maxTier: 'overlay' as const, trigger: 'both' as const, signature: true },
    { id: 'zap', nameKey: 'skill.zap', maxTier: 'composite' as const, trigger: 'user' as const, userTargeting: true, cooldownSec: 10 },
    { id: 'auto', nameKey: 'skill.auto', maxTier: 'overlay' as const, trigger: 'auto' as const },
  ];

  it('标准菜单一级项齐全，“隐藏”与“设置 → 静音”永远存在', async () => {
    await h.kernel.addPet(new ProbePet(h.log, { skills, variants: [{ id: 'a', nameKey: 'v.a', renderMode: 'canvas2d' }, { id: 'b', nameKey: 'v.b', renderMode: 'canvas2d' }] }));
    const stage = h.rt.stage();
    stage.requestMenu('slot-1', 110, 110);
    const menu = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
    if (menu?.op !== 'openMenu') throw new Error('menu not opened');
    expect(menu.items.map((i) => i.id)).toEqual(['pet', 'call', 'skills', 'rest', 'appearance', 'settings', 'hide', 'memory']);
    const skillItems = menu.items.find((i) => i.id === 'skills')?.children?.map((i) => [i.id, i.label]);
    expect(skillItems).toEqual([['skill:poke', 'Poke'], ['skill:zap', 'Zap']]);
    const settings = menu.items.find((i) => i.id === 'settings')?.children?.map((i) => i.id);
    expect(settings).toEqual(['frequency', 'effects', 'muted', 'skillBubble']);
    stage.requestMenu(null, 5, 5);
    const general = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
    if (general?.op !== 'openMenu') throw new Error('menu not opened');
    expect(general.items.map((i) => i.id)).toEqual(['settings', 'hide']);
  });

  it('没有技能的宠物：菜单里没有“技能”；页面上谁都不会，设置里也不列管技能的开关；来了一只会的就有了', async () => {
    await h.kernel.addPet(new ProbePet(h.log));
    const stage = h.rt.stage();
    const ids = (path: ReadonlyArray<string>): ReadonlyArray<string> | undefined => {
      stage.requestMenu('slot-1', 110, 110);
      const menu = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
      if (menu?.op !== 'openMenu') return undefined;
      return (path[0] === undefined ? menu.items : menu.items.find((i) => i.id === path[0])?.children)?.map((i) => i.id);
    };
    expect(ids([])).not.toContain('skills');
    expect(ids(['settings'])).toEqual(['muted']);
    await h.kernel.addPet(new ProbePet(h.log, { skills }));
    expect(ids([])).not.toContain('skills');
    expect(ids(['settings'])).toEqual(['frequency', 'effects', 'muted', 'skillBubble']);
  });

  it('要靠鼠标指针演的技能：触屏上菜单里不列', async () => {
    await h.kernel.addPet(new ProbePet(h.log, { skills: [...skills, { id: 'bug', nameKey: 'skill.zap', maxTier: 'overlay', trigger: 'both', needsPointer: true }] }));
    const stage = h.rt.stage();
    const listed = (): ReadonlyArray<string> | undefined => {
      stage.requestMenu('slot-1', 110, 110);
      const menu = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
      return menu?.op === 'openMenu' ? menu.items.find((i) => i.id === 'skills')?.children?.map((i) => i.id) : undefined;
    };
    expect(listed()).toEqual(['skill:poke', 'skill:zap', 'skill:bug']);
    stage.viewport = { ...stage.viewport, touch: true };
    expect(listed()).toEqual(['skill:poke', 'skill:zap']);
  });

  it('叫过来：菜单就开在宠物身边，点完指针挪到别处停下，跟到那儿；几秒后指针再动就不跟了', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    const stage = h.rt.stage();
    const perception = h.rt.perception();
    const pointerAt = (x: number, y: number, idleMs: number): void => {
      const s = perception.snapshot;
      perception.snapshot = { ...s, signals: { ...s.signals, idleMs, pointer: { x, y, speed: 0, insideViewport: true } } };
    };
    const went = (): unknown[] => pet.commands.filter((c) => c.type === 'goToPoint');
    pointerAt(120, 130, 0);
    h.frames(1);
    stage.requestMenu('slot-1', 110, 110);
    const menu = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
    if (menu?.op !== 'openMenu') throw new Error('menu not opened');
    menu.items.find((i) => i.id === 'call')?.onSelect?.();
    expect(went()).toHaveLength(1);
    // 还在挪：不跟；停住了：跟过去，只跟一次
    pointerAt(600, 400, 20);
    h.frames(5);
    expect(went()).toHaveLength(1);
    pointerAt(640, 420, 400);
    h.frames(5);
    expect(went()).toHaveLength(2);
    h.frames(300);
    pointerAt(100, 100, 400);
    h.frames(5);
    expect(went()).toHaveLength(2);
  });

  it('技能项首次显示小红点，打开过一次后不再显示（存于宠物记忆）', async () => {
    await h.kernel.addPet(new ProbePet(h.log, { skills }));
    await flushMicrotasks();
    const stage = h.rt.stage();
    const badge = (): boolean | undefined => {
      stage.requestMenu('slot-1', 0, 0);
      const m = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
      return m?.op === 'openMenu' ? m.items.find((i) => i.id === 'skills')?.badge : undefined;
    };
    expect(badge()).toBe(true);
    expect(badge()).toBe(false);
    await flushMicrotasks();
    await h.kernel.loadPet(new ProbePet(h.log, { skills }), 'slot-1');
    await flushMicrotasks();
    expect(badge()).toBe(false);
  });

  it('首次见面：宠物落地后显示一次引导气泡', async () => {
    await h.kernel.addPet(new ProbePet(h.log));
    await flushMicrotasks();
    h.frames(3);
    const hints = h.rt.stage().calls.filter((c) => c.op === 'showBubble' && c.payload.text.startsWith('Right-click me'));
    expect(hints).toHaveLength(1);
  });

  describe('会自己打招呼、自己教操作的宠物', () => {
    const locales = { en: { 'pet.name': 'Probe', 'line.hello.first': 'Hello!', 'line.hint.first': 'Try me.' } };
    const said = (): string[] => h.rt.stage().calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : []));
    const hints = (): number => said().filter((t) => t.startsWith('Right-click me')).length;

    it('不一落地就弹说明书：先让它问好，它自己教过了就不再弹', async () => {
      const pet = new ProbePet(h.log, { locales });
      await h.kernel.addPet(pet);
      await flushMicrotasks();
      h.frames(3 * 60);
      expect(said()).toEqual([]);
      pet.world?.bubble.show(400, 300, { key: 'line.hello.first', optional: true });
      h.frames(4 * 60);
      // 刚问过好，操作提示接着说，不算又一句闲话
      pet.world?.bubble.show(400, 300, { key: 'line.hint.first', optional: true });
      expect(said()).toEqual(['Hello!', 'Try me.']);
      h.frames(40 * 60);
      expect(hints()).toBe(0);
    });

    it('它一直没开口：二十秒后还是教一次；教过以后它自己那句就不说了', async () => {
      const pet = new ProbePet(h.log, { locales });
      await h.kernel.addPet(pet);
      await flushMicrotasks();
      h.frames(19 * 60);
      expect(hints()).toBe(0);
      h.frames(2 * 60);
      expect(hints()).toBe(1);
      h.frames(QUIET_FRAMES);
      pet.world?.bubble.show(400, 300, { key: 'line.hint.first', optional: true });
      expect(said()).not.toContain('Try me.');
    });
  });

  it('打开过菜单：告诉每只宠物，它们自己的“右键点我”也不用说了', async () => {
    const pets = [new ProbePet(h.log, { id: 'a' }), new ProbePet(h.log, { id: 'b' })];
    for (const p of pets) await h.kernel.addPet(p);
    await flushMicrotasks();
    expect(pets.map((p) => p.world?.menuOpened)).toEqual([false, false]);
    h.rt.stage().requestMenu('slot-1', 110, 110);
    expect(pets.map((p) => p.world?.menuOpened)).toEqual([true, true]);
  });

  it('正开着谁的菜单、正替谁挑地方，只告诉那一只；菜单关了、挑完了就不算', async () => {
    const skills = [{ id: 'zap', nameKey: 'skill.zap', maxTier: 'composite' as const, trigger: 'both' as const, cooldownSec: 0, userTargeting: true }];
    const pets = [new ProbePet(h.log, { id: 'a', skills, candidates: [{ id: entityId('card-a'), ok: true }] }), new ProbePet(h.log, { id: 'b' })];
    for (const p of pets) await h.kernel.addPet(p);
    await flushMicrotasks();
    h.frames(2);
    const stage = h.rt.stage();
    const choosing = (): Array<boolean | undefined> => pets.map((p) => p.world?.choosing);
    expect(choosing()).toEqual([false, false]);
    stage.requestMenu('slot-2', 110, 110);
    expect(choosing()).toEqual([false, true]);
    stage.closeMenu();
    expect(choosing()).toEqual([false, false]);
    // 挑地方：不管从哪儿点的把戏，挑完（取消也算）为止
    let pick = (_id: EntityId | null): void => undefined;
    vi.spyOn(stage as StageController, 'pickTarget').mockImplementation(() => new Promise((r) => (pick = r)));
    stage.requestMenu('slot-1', 110, 110);
    stage.selectMenu(['skills', 'skill:zap']);
    stage.closeMenu();
    await flushMicrotasks();
    expect(choosing()).toEqual([true, false]);
    pick(null);
    await flushMicrotasks();
    expect(choosing()).toEqual([false, false]);
  });

  it('首次见面：一来就点了个把戏，引导气泡等它演完再说', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    await flushMicrotasks();
    pet.world?.emitState({ action: 'idle', expression: 'neutral', skillEvent: { skillId: 'trick', stage: 'start' } });
    const hints = (): number => h.rt.stage().calls.filter((c) => c.op === 'showBubble' && c.payload.text.startsWith('Right-click me')).length;
    h.frames(30);
    expect(hints()).toBe(0);
    pet.world?.emitState({ action: 'idle', expression: 'neutral', skillEvent: { skillId: 'trick', stage: 'complete' } });
    h.frames(3);
    expect(hints()).toBe(1);
  });

  it('把戏演不成，刚回了一句：引导气泡、招呼、闲话都等它说完，不把那句一闪顶掉；访客又碰了它，它的反应照说', async () => {
    const pet = new ProbePet(h.log, { locales: { en: { 'pet.name': 'Probe', 'line.hello.first': 'Hello!' } } });
    await h.kernel.addPet(pet);
    await flushMicrotasks();
    pet.world?.emitState({ action: 'idle', expression: 'neutral', skillEvent: { skillId: 'trick', stage: 'start' } });
    h.frames(30);
    const said = (): string[] => h.rt.stage().calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : []));
    const show = (text: string): void => pet.world?.bubble.show(400, 300, { text, optional: true });
    h.kernel.director.castSkill('trick');
    pet.world?.bubble.show(400, 300, { text: 'Out of reach', durationMs: 1800, asked: true });
    pet.world?.emitState({ action: 'idle', expression: 'neutral', skillEvent: { skillId: 'trick', stage: 'aborted' } });
    h.frames(20);
    show('Chatter');
    pet.world?.bubble.show(400, 300, { key: 'line.hello.first', optional: true });
    h.frames(20);
    expect(said()).toEqual(['Out of reach']);
    h.rt.stage().interact('slot-1', { type: 'tap', x: 400, y: 300 });
    show('Hey!');
    expect(said()).toEqual(['Out of reach', 'Hey!']);
    // 没有别的话挂着了：该教的还是教
    h.frames(4 * 60);
    expect(said().filter((t) => t.startsWith('Right-click me'))).toHaveLength(1);
  });

  it('用手指点的平板：屏幕再宽，引导气泡也说长按、不说右键', async () => {
    const stage = h.rt.stage();
    stage.viewport = { ...stage.viewport, touch: true };
    await h.kernel.addPet(new ProbePet(h.log));
    await flushMicrotasks();
    h.frames(3);
    const said = stage.calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : []));
    expect(said.filter((t) => t.startsWith('Long-press me'))).toHaveLength(1);
    expect(said.filter((t) => t.includes('Right-click'))).toHaveLength(0);
  });

  it('首次见面：同页多只宠物只弹一个引导气泡', async () => {
    await h.kernel.addPet(new ProbePet(h.log, { id: 'a' }));
    await h.kernel.addPet(new ProbePet(h.log, { id: 'b' }));
    await flushMicrotasks();
    h.frames(3);
    const hints = h.rt.stage().calls.filter((c) => c.op === 'showBubble' && c.payload.text.startsWith('Right-click me'));
    expect(hints).toHaveLength(1);
  });

  it('闲话一页隔 25 秒才说一句，几只宠物合着算；访客碰过它、站长叫过它，它的回话照说；必说的话不受影响', async () => {
    const pets = [new ProbePet(h.log, { id: 'a' }), new ProbePet(h.log, { id: 'b' })];
    for (const p of pets) await h.kernel.addPet(p);
    await flushMicrotasks();
    const stage = h.rt.stage();
    const said = (text: string): number => stage.calls.filter((c) => c.op === 'showBubble' && c.payload.text === text).length;
    const say = (i: number, text: string, optional = true): void => pets[i]?.world?.bubble.show(400, 300, { text, optional });
    // 头一句留给操作提示
    say(0, '抢在提示前面');
    h.frames(3);
    expect(said('抢在提示前面')).toBe(0);
    // 操作提示刚说过，它自己也算一句
    say(0, '太早');
    expect(said('太早')).toBe(0);
    h.frames(QUIET_FRAMES);
    say(0, '第一句');
    say(1, '紧跟着');
    expect([said('第一句'), said('紧跟着')]).toEqual([1, 0]);
    say(1, '必说的', false);
    expect(said('必说的')).toBe(1);
    // 点它一下、从菜单或页面叫它：回话不算闲话
    h.kernel.director.emitCue('celebrate');
    say(1, '回话');
    expect(said('回话')).toBe(1);
    h.frames(QUIET_FRAMES);
    say(1, '又一句');
    expect(said('又一句')).toBe(1);
    // 访客自己打开的技能名：刚说过话也照样顶一下，也不占掉紧接着的那句
    pets[0]?.world?.bubble.show(400, 300, { text: '技能名', optional: true, asked: true });
    expect(said('技能名')).toBe(1);
    h.frames(QUIET_FRAMES);
    pets[0]?.world?.bubble.show(400, 300, { text: '技能名', optional: true, asked: true });
    say(0, '起飞！');
    expect(said('起飞！')).toBe(1);
  });

  it('两只宠物有同一句操作提示：一只说了，另一只一分钟里不跟着说；必说的话不受影响', async () => {
    const pets = [new ProbePet(h.log, { id: 'a' }), new ProbePet(h.log, { id: 'b' })];
    for (const p of pets) await h.kernel.addPet(p);
    await flushMicrotasks();
    h.frames(3);
    const said = (): number => h.rt.stage().calls.filter((c) => c.op === 'showBubble' && c.payload.text === '同一句').length;
    const say = (i: number, optional: boolean): void => pets[i]?.world?.bubble.show(400, 300, { text: '同一句', optional });
    h.frames(QUIET_FRAMES);
    say(0, true);
    expect(said()).toBe(1);
    h.frames(QUIET_FRAMES);
    say(1, true);
    expect(said()).toBe(1);
    say(0, true);
    expect(said()).toBe(2);
    say(1, false);
    expect(said()).toBe(3);
  });

  it('首次见面：用手指点的说“长按”；窗口窄、手里还是鼠标的照样说“右键”；什么把戏都不会的不说“看看我会什么”', async () => {
    for (const [touch, able, text] of [[true, true, 'Long-press me to see what I can do'], [false, true, 'Right-click me to see what I can do'], [true, false, 'Long-press me for a menu'], [false, false, 'Right-click me for a menu']] as const) {
      const h = await harness();
      const stage = h.rt.stage();
      stage.viewport = { ...stage.viewport, touch, width: 390, visible: { x: 0, y: 0, width: 390, height: 800 } };
      await h.kernel.addPet(new ProbePet(h.log, able ? { skills } : {}));
      await flushMicrotasks();
      h.frames(3);
      expect(stage.calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : []))).toEqual([text]);
      await h.kernel.unmount();
    }
  });

  it('打开过菜单，就不再说“右键点我”；正说着的收起来', async () => {
    const stage = h.rt.stage();
    await h.kernel.addPet(new ProbePet(h.log));
    await flushMicrotasks();
    h.frames(3);
    const slotId = stage.calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.slotId] : []))[0] ?? '';
    stage.hooks.onMenuRequest({ slotId, x: 0, y: 0, via: 'pointer' });
    const ops = stage.calls.map((c) => c.op);
    expect(ops.lastIndexOf('hideBubble')).toBeGreaterThan(ops.lastIndexOf('showBubble'));
    await h.kernel.addPet(new ProbePet(h.log, { id: 'b' }));
    await flushMicrotasks();
    h.frames(3);
    expect(stage.calls.filter((c) => c.op === 'showBubble')).toHaveLength(1);
  });

  it('首次见面：头顶一整排都是字（气泡挪到哪儿都压字）就先不说，空出来再说，而且是可以不说的', async () => {
    const p = h.rt.perception();
    p.snapshot = createSnapshot({ bareText: [{ x: 0, y: 40, width: 1000, height: 40 }] });
    await h.kernel.addPet(new ProbePet(h.log));
    await flushMicrotasks();
    h.frames(3);
    const hints = (): Array<{ optional?: boolean | undefined }> =>
      h.rt.stage().calls.flatMap((c) => (c.op === 'showBubble' && c.payload.text.startsWith('Right-click me') ? [c.payload] : []));
    expect(hints()).toHaveLength(0);
    p.snapshot = createSnapshot({ bareText: [{ x: 0, y: 40, width: 60, height: 40 }] });
    h.frames(2);
    expect(hints()).toHaveLength(1);
    expect(hints()[0]?.optional).toBe(true);
  });

  it('打过第一声招呼马上存下来：访客早点开了下一页，它不再从头自我介绍一遍', async () => {
    const pet = new ProbePet(h.log, { locales: { en: { 'pet.name': 'Probe', 'line.hello.first': 'Hello!' } } });
    await h.kernel.addPet(pet);
    await flushMicrotasks();
    h.frames(30);
    const flushed = (): number => h.log.filter((l) => l.endsWith('.flush')).length;
    h.log.length = 0;
    h.frames(30);
    expect(flushed()).toBe(0);
    pet.world?.bubble.show(400, 300, { key: 'line.hello.first' });
    h.frames(2);
    expect(flushed()).toBe(1);
  });

  it('首次见面：躲在卡片后面时不说，出来了再说；招呼也一样', async () => {
    const pet = new ProbePet(h.log, { skills, locales: { en: { 'pet.name': 'Probe', 'line.hello.first': 'Hello!' } } });
    await h.kernel.addPet(pet);
    await flushMicrotasks();
    // 内核在 update 之后看它这一帧报的状态
    let action: 'peek' | 'idle' = 'peek';
    const update = pet.update.bind(pet);
    pet.update = (dt, world) => {
      update(dt, world);
      world.emitState({ action, expression: 'neutral' });
    };
    const said = (): string[] => h.rt.stage().calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : []));
    h.frames(30);
    pet.world?.bubble.show(120, 100, { key: 'line.hello.first', optional: true });
    expect(said()).toEqual([]);
    action = 'idle';
    h.frames(3);
    expect(said()).toEqual(['Right-click me to see what I can do']);
  });

  it('首次见面：旁边的空处放不下一整行，就折成两行说，不一直等；窄窄的两行也放不下才先不说', async () => {
    const p = h.rt.perception();
    // 左边一个按钮，右边是窗口的边：头顶的空处宽 room
    const beside = (room: number): ReturnType<typeof createSnapshot> => createSnapshot({ bareText: [{ x: 0, y: 40, width: 1280 - 12 - room - 6, height: 40 }] });
    const stage = h.rt.stage();
    stage.viewport = { ...stage.viewport, width: 1280, visible: { x: 0, y: 0, width: 1280, height: 800 } };
    p.snapshot = beside(120);
    await h.kernel.addPet(new ProbePet(h.log, { skills, bounds: { x: 1170, y: 110, width: 40, height: 40 } }));
    await flushMicrotasks();
    h.frames(3);
    const said = (): string[] => stage.calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : []));
    expect(said()).toEqual([]);
    p.snapshot = beside(200);
    h.frames(3);
    expect(said()).toEqual(['Right-click me to\nsee what I can do']);
  });

  it('操作提示（它自己说的、内核补的都算）四周多让 6px：再挪也会挨着按钮的，这回不说，也不当教过了；别的话不多让', async () => {
    const p = h.rt.perception();
    const button = (bottom: number): ReturnType<typeof createSnapshot> => createSnapshot({ bareText: [{ x: 0, y: bottom - 52, width: 1280, height: 52 }] });
    const locales = { en: { 'pet.name': 'Probe', 'line.hello.first': 'Hello!', 'line.hint.first': 'Try me.' } };
    const pet = new ProbePet(h.log, { locales, bounds: { x: 380, y: 300, width: 40, height: 60 } });
    const payloads = (): Array<{ readonly text: string; readonly keepOff?: ReadonlyArray<Rect2D> | undefined }> => h.rt.stage().calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload] : []));
    // 气泡最高到 226：按钮下沿在 222，隔着 4px
    p.snapshot = button(222);
    await h.kernel.addPet(pet);
    await flushMicrotasks();
    h.frames(3);
    pet.world?.bubble.show(400, 300, { key: 'line.hello.first', optional: true });
    expect(payloads().at(-1)).toMatchObject({ text: 'Hello!', keepOff: [{ x: 0, y: 170, width: 1280, height: 52 }] });
    h.frames(4 * 60);
    pet.world?.bubble.show(400, 300, { key: 'line.hint.first', optional: true });
    h.frames(30 * 60);
    expect(payloads().map((c) => c.text)).toEqual(['Hello!']);
    // 隔开了：补上那一次
    p.snapshot = button(218);
    h.frames(2);
    expect(payloads()).toHaveLength(2);
    expect(payloads()[1]?.text.startsWith('Right-click me')).toBe(true);
    expect(payloads()[1]?.keepOff).toEqual([{ x: -6, y: 160, width: 1292, height: 64 }]);
    // 说起来以后只多让 3px：头抬高一点点，不至于没读完就收起
    const moved = vi.spyOn(h.rt.stage(), 'moveBubble');
    pet.bounds = { x: 380, y: 298, width: 40, height: 60 };
    h.frames(2);
    expect(moved.mock.calls.at(-1)?.[3]).toEqual([{ x: -3, y: 163, width: 1286, height: 58 }]);
  });

  it('选目标链：候选 -> 舞台 pickTarget -> castSkill（origin: user）', async () => {
    const t1 = entityId('t1');
    const t2 = entityId('t2');
    const pet = new ProbePet(h.log, { skills, candidates: [{ id: t1, ok: true }, { id: t2, ok: { reasonKey: 'reason.far' } }] });
    await h.kernel.addPet(pet);
    const p = h.rt.perception();
    p.snapshot = createSnapshot({ platforms: [platform('t1', { x: 0, y: 500, width: 200, height: 40 }), platform('t2', { x: 300, y: 500, width: 200, height: 40 })] });
    h.frames(1);
    const stage = h.rt.stage();
    stage.nextPick = t1;
    stage.requestMenu('slot-1', 0, 0);
    expect(stage.selectMenu(['skills', 'skill:zap'])).toBe(true);
    await flushMicrotasks();
    const pick = stage.calls.find((c) => c.op === 'pickTarget');
    expect(pick?.op === 'pickTarget' ? pick.candidates.map((c) => c.id) : []).toEqual([t1, t2]);
    expect(pet.commands.at(-1)).toEqual({ type: 'castSkill', skillId: 'zap', targetId: t1, origin: 'user' });
  });

  it('选目标时滚了页面：再问一遍，给的是滚过来以后画面里能选的；宠物换掉了就不再给', async () => {
    const pet = new ProbePet(h.log, { skills, candidates: [{ id: entityId('up'), ok: true }, { id: entityId('down'), ok: true }] });
    await h.kernel.addPet(pet);
    const stage = h.rt.stage();
    const vis = stage.viewport.visible;
    const at = (y: number): void => {
      h.rt.perception().snapshot = createSnapshot({ platforms: [platform('up', { x: 40, y: 300 - y, width: 200, height: 40 }), platform('down', { x: 40, y: 300 + vis.height - y, width: 200, height: 40 })] });
      h.frames(1);
    };
    at(0);
    const pick = vi.spyOn(stage as StageController, 'pickTarget').mockImplementation(() => new Promise(() => undefined));
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['skills', 'skill:zap']);
    await flushMicrotasks();
    const again = pick.mock.calls.at(-1)?.[1].again;
    at(vis.height);
    expect(again?.().map((c) => [c.id, c.rect.y])).toEqual([[entityId('up'), 300 - vis.height], [entityId('down'), 300]]);
    at(vis.height * 5);
    expect(again?.()).toEqual([]);
    at(0);
    await h.kernel.removePet('slot-1');
    expect(again?.()).toEqual([]);
  });

  it('选目标：占了大半个窗口的框不给选（把别的框都罩住，也没有空白处可点来取消）；画面里只有它时照给', async () => {
    const ids = [entityId('page'), entityId('card')];
    await h.kernel.addPet(new ProbePet(h.log, { skills, candidates: ids.map((id) => ({ id, ok: true as const })) }));
    const stage = h.rt.stage();
    const vis = stage.viewport.visible;
    const offered = async (cardY: number): Promise<unknown> => {
      h.rt.perception().snapshot = createSnapshot({ platforms: [platform('page', { x: 0, y: -200, width: vis.width, height: vis.height * 3 }), platform('card', { x: 40, y: cardY, width: 200, height: 40 })] });
      h.frames(1);
      stage.requestMenu('slot-1', 0, 0);
      stage.selectMenu(['skills', 'skill:zap']);
      await flushMicrotasks();
      const pick = stage.calls.filter((c) => c.op === 'pickTarget').at(-1);
      return pick?.op === 'pickTarget' ? pick.candidates.map((c) => c.id) : null;
    };
    expect(await offered(300)).toEqual([ids[1]]);
    expect(await offered(vis.height + 500)).toEqual(ids);
  });

  it('选目标：能选的都在窗口外面，就说“这里没有合适的目标”，不叫访客在一个框也没有的画面里点；露出来一点点也不算', async () => {
    await h.kernel.addPet(new ProbePet(h.log, { skills, candidates: [{ id: entityId('up'), ok: true }, { id: entityId('down'), ok: true }, { id: entityId('here'), ok: { reasonKey: 'reason.far' } }] }));
    const stage = h.rt.stage();
    const vis = stage.viewport.visible;
    const ask = async (upY: number, downY: number): Promise<{ readonly picks: number; readonly notice: string | undefined }> => {
      h.rt.perception().snapshot = createSnapshot({ platforms: [platform('up', { x: 40, y: upY, width: 200, height: 40 }), platform('down', { x: 40, y: downY, width: 200, height: 40 }), platform('here', { x: 40, y: 300, width: 200, height: 40 })] });
      h.frames(1);
      const before = stage.calls.length;
      stage.requestMenu('slot-1', 0, 0);
      stage.selectMenu(['skills', 'skill:zap']);
      await flushMicrotasks();
      const calls = stage.calls.slice(before);
      return { picks: calls.filter((c) => c.op === 'pickTarget').length, notice: calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : [])).at(-1) };
    };
    const no = { picks: 0, notice: 'Nothing suitable here' };
    expect(await ask(vis.y - 60, vis.y + vis.height + 20)).toEqual(no);
    expect(await ask(vis.y - 36, vis.y + vis.height - 5)).toEqual(no);
    expect(await ask(vis.y - 60, vis.y + vis.height - 30)).toEqual({ picks: 1, notice: undefined });
  });

  it('选目标的提示、手指长按出来的菜单都让开宠物（连头上别的东西）；右键的菜单不用', async () => {
    const pet = new ProbePet(h.log, { skills, candidates: [{ id: entityId('t1'), ok: true }], bounds: { x: 400, y: 300, width: 60, height: 70 } });
    Object.assign(pet, { getBubbleAnchor: () => ({ x: 430, y: 288 }) });
    await h.kernel.addPet(pet);
    h.rt.perception().snapshot = createSnapshot({ platforms: [platform('t1', { x: 0, y: 500, width: 200, height: 40 })] });
    h.frames(1);
    const stage = h.rt.stage();
    const figure = { x: 400, y: 288, width: 60, height: 82 };
    const open = vi.spyOn(stage as StageController, 'openMenu');
    stage.hooks.onMenuRequest({ slotId: 'slot-1', x: 430, y: 340, via: 'pointer', held: true });
    expect(open.mock.calls.at(-1)?.[3].keepOff).toEqual(figure);
    stage.requestMenu('slot-1', 430, 340);
    expect(open.mock.calls.at(-1)?.[3].keepOff).toBeUndefined();
    const pick = vi.spyOn(stage as StageController, 'pickTarget');
    stage.selectMenu(['skills', 'skill:zap']);
    await flushMicrotasks();
    expect(pick.mock.calls.at(-1)?.[1].avoid).toEqual([figure]);
  });

  it('不需要选目标的技能直接交给宠物；安全裁决不允许技能时不施放并给出原因', async () => {
    const pet = new ProbePet(h.log, { skills, ack: true });
    await h.kernel.addPet(pet);
    const stage = h.rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['skills', 'skill:poke']);
    expect(pet.commands.at(-1)).toEqual({ type: 'castSkill', skillId: 'poke', targetId: undefined, origin: 'user' });
    setMode(h, 'yieldModal');
    h.frames(1);
    stage.requestMenu('slot-1', 0, 0);
    const m = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
    const poke = m?.op === 'openMenu' ? m.items.find((i) => i.id === 'skills')?.children?.[0] : undefined;
    expect(poke).toMatchObject({ disabled: true, disabledReason: 'Not now' });
  });

  it('设置：访客效果深度不能超过站长上限，选择后落盘并作用于沙箱', async () => {
    const h2 = await harness({ domEffects: 'composite-only' });
    await h2.kernel.addPet(new ProbePet(h2.log, { skills }));
    const stage = h2.rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    const m = stage.calls.filter((c) => c.op === 'openMenu').at(-1);
    const effects = m?.op === 'openMenu' ? m.items.find((i) => i.id === 'settings')?.children?.find((i) => i.id === 'effects')?.children?.map((i) => i.id) : [];
    expect(effects).toEqual(['effects:composite-only', 'effects:overlay-only', 'effects:off']);
    stage.selectMenu(['settings', 'effects', 'effects:off']);
    expect(h2.rt.sandbox().policy).toBe('off');
    expect(h2.kernel.getStatus().domEffects).toBe('off');
    // 站长放宽上限，访客的选择仍然生效（取更严者）
    h2.kernel.setDomEffects('full');
    expect(h2.rt.sandbox().policy).toBe('off');
    await h2.kernel.unmount();
    // 偏好跨挂载保留
    await h2.kernel.mount();
    expect(h2.kernel.getStatus().domEffects).toBe('off');
    await h2.kernel.unmount();
  });

  it('访客偏好经 world.prefs 传给宠物（活跃度、技能名气泡）', async () => {
    const pet = new ProbePet(h.log, { skills });
    await h.kernel.addPet(pet);
    expect(pet.world?.prefs).toEqual({ skillFrequency: 'normal', skillNameBubble: false, edgeOnly: false });
    const stage = h.rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['settings', 'frequency', 'frequency:lively']);
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['settings', 'skillBubble']);
    expect(pet.world?.prefs).toEqual({ skillFrequency: 'lively', skillNameBubble: true, edgeOnly: false });
  });

  it('访客的设置由组装根管时：菜单只写出改过的那几项，别处改了当场换上，内核自己不另存一份', async () => {
    const rt = createFakeRuntime();
    const saved: VisitorSettings[] = [];
    let push: ((s: VisitorSettings) => void) | null = null;
    const visitorSettings = {
      load: () => Promise.resolve<VisitorSettings>({ muted: true, skillFrequency: 'rare', domEffects: 'full', skillNameBubble: false }),
      save: (change: VisitorSettings) => {
        saved.push(change);
        return Promise.resolve();
      },
      subscribe: (fn: (s: VisitorSettings) => void) => {
        push = fn;
        return () => {
          push = null;
        };
      },
    };
    const kernel = createPawgeKernel({ ...rt.modules, visitorSettings }, config({ domEffects: 'full', skillFrequency: 'normal', muted: false }));
    await kernel.mount();
    const pet = new ProbePet([], { skills });
    await kernel.addPet(pet);
    expect(kernel.getStatus().muted).toBe(true);
    expect(pet.world?.prefs.skillFrequency).toBe('rare');
    const stage = rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['settings', 'muted']);
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['settings', 'frequency', 'frequency:lively']);
    expect(saved).toEqual([{ muted: false }, { skillFrequency: 'lively' }]);
    expect(kernel.getStatus().muted).toBe(false);
    expect(pet.world?.prefs.skillFrequency).toBe('lively');
    // 小窗里又改了：听后改的
    const send = push as ((s: VisitorSettings) => void) | null;
    send?.({ muted: true, skillFrequency: 'off', domEffects: 'overlay-only', skillNameBubble: true });
    expect(kernel.getStatus()).toMatchObject({ muted: true, domEffects: 'overlay-only' });
    expect(rt.sandbox().policy).toBe('overlay-only');
    expect(pet.world?.prefs).toMatchObject({ skillFrequency: 'off', skillNameBubble: true });
    expect(await rt.storages.get('pawge')?.getItem('visitor-prefs')).toBeNull();
    // 收紧过以后，菜单里照样能放宽回来
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['settings', 'effects', 'effects:full']);
    expect(rt.sandbox().policy).toBe('full');
    // 站长收紧了上限：菜单里勾着的那一档点了也不算访客改的，上限放开以后还是访客原来那一档
    kernel.setDomEffects('overlay-only');
    const before = saved.length;
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['settings', 'effects', 'effects:overlay-only']);
    expect(saved).toHaveLength(before);
    kernel.setDomEffects('full');
    expect(rt.sandbox().policy).toBe('full');
    await kernel.unmount();
    expect(push).toBeNull();
  });

  it('睡觉 / 叫醒交给宠物；隐藏回滚租约并隐藏舞台', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    const stage = h.rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['rest']);
    expect(pet.commands.at(-1)).toEqual({ type: 'rest', asleep: true });
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['hide']);
    expect(stage.visible).toBe(false);
    expect(h.rt.sandbox().rollbacks).toContainEqual({ scope: 'all', reason: 'hidden' });
  });

  it('记忆：导出经舞台下载；导入无效包发 ERR_MEMORY_IMPORT_INVALID；清零需二次确认并重置宠物', async () => {
    const pet = new ProbePet(h.log);
    let resets = 0;
    pet.onResetMemory = (): void => {
      resets++;
    };
    await h.kernel.addPet(pet);
    await pet.world?.storage.writeState({ n: 1 });
    const stage = h.rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['memory', 'memory:export']);
    await flushMicrotasks();
    const saved = stage.calls.find((c) => c.op === 'saveFile');
    expect(saved?.op === 'saveFile' ? JSON.parse(saved.content) : null).toMatchObject({ state: { n: 1 } });
    stage.nextFile = '{not json';
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['memory', 'memory:import']);
    await flushMicrotasks();
    expect(h.errors.map((e) => e.code)).toContain('ERR_MEMORY_IMPORT_INVALID');
    stage.requestMenu('slot-1', 0, 0);
    expect(stage.selectMenu(['memory', 'memory:clear'])).toBe(false); // 一级“清零”只展开确认
    expect(stage.selectMenu(['memory', 'memory:clear', 'memory:clear:confirm'])).toBe(true);
    await flushMicrotasks();
    expect(resets).toBe(1);
    expect(await pet.world?.storage.readState()).toBeNull();
  });

  it('刚说过闲话就清空了记忆：重新认识的那句招呼照样说出来', async () => {
    const pet = new ProbePet(h.log, { locales: { en: { 'pet.name': 'Probe', 'line.hello.first': 'Hello!' } } });
    await h.kernel.addPet(pet);
    await flushMicrotasks();
    h.frames(QUIET_FRAMES);
    const said = (): string[] => h.rt.stage().calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload.text] : []));
    const stage = h.rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    // 在菜单里翻了一阵才点下去，中间它又说了一句
    h.frames(11 * 60);
    pet.world?.bubble.show(400, 300, { text: 'Chatter', optional: true });
    h.frames(4 * 60);
    expect(said()).toContain('Chatter');
    stage.selectMenu(['memory', 'memory:clear', 'memory:clear:confirm']);
    await flushMicrotasks();
    h.frames(3.5 * 60);
    pet.world?.bubble.show(400, 300, { key: 'line.hello.first', optional: true });
    expect(said().at(-1)).toBe('Hello!');
  });

  describe('导入记忆：宠物在场时，用的是文件里的那份，旧的不会又写回去', () => {
    /** 和真的宠物一样：来了先读记忆，落盘时写自己记得的 */
    class Remembers extends ProbePet {
      n = 7;
      override async mount(world: PetWorld): Promise<void> {
        await super.mount(world);
        this.n = (await world.storage.readState<{ n: number }>())?.n ?? this.n;
        world.onFlush(() => world.storage.writeState({ n: this.n }));
      }
    }
    let pet: Remembers;
    let file: string;
    beforeEach(async () => {
      pet = new Remembers(h.log);
      await h.kernel.addPet(pet);
      await pet.world?.storage.writeState({ n: 7 });
      file = JSON.stringify({ ...(JSON.parse(await h.kernel.exportMemory(pet.meta.id)) as object), state: { n: 90 } });
    });
    const saved = (): Promise<unknown> | undefined => pet.world?.storage.readState();
    const leaveTab = async (): Promise<void> => {
      h.rt.stage().lifecycle('hidden');
      await flushMicrotasks();
    };

    it('重新装入以后就记得文件里的，之后照常落盘', async () => {
      expect(await h.kernel.importMemory(pet.meta.id, file)).toBe(true);
      expect(pet.n).toBe(90);
      expect(await saved()).toEqual({ n: 90 });
      pet.n = 91;
      await leaveTab();
      expect(await saved()).toEqual({ n: 91 });
    });

    it('没能重新装入：旧宠还在，但不再落盘，下次来就是文件里的', async () => {
      pet.failPreload = true;
      expect(await h.kernel.importMemory(pet.meta.id, file)).toBe(true);
      expect(pet.n).toBe(7);
      await leaveTab();
      expect(await saved()).toEqual({ n: 90 });
    });

    it('文件不对：什么都没变，旧宠照常落盘', async () => {
      expect(await h.kernel.importMemory(pet.meta.id, '{')).toBe(false);
      pet.n = 8;
      await leaveTab();
      expect(await saved()).toEqual({ n: 8 });
    });
  });

  it('快捷键：toggleVisible 切换可见，openMenu 以键盘方式打开菜单', async () => {
    await h.kernel.addPet(new ProbePet(h.log));
    const stage = h.rt.stage();
    stage.hotkey('toggleVisible');
    expect(stage.visible).toBe(false);
    stage.hotkey('toggleVisible');
    expect(stage.visible).toBe(true);
    stage.hotkey('openMenu');
    expect(stage.calls.at(-1)).toMatchObject({ op: 'openMenu', via: 'keyboard' });
  });
});

describe('PawgeDirector（蓝图 7.4）', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness();
  });
  afterEach(async () => {
    await h.kernel.unmount();
  });

  it('goToElement 经感知即时登记并下发 goToPlatform', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    const el = document.createElement('section');
    el.id = 'target';
    document.body.append(el);
    expect(h.kernel.director.goToElement('#target')).toBe(true);
    expect(h.rt.perception().registered).toEqual([el]);
    expect(pet.commands.at(-1)).toMatchObject({ type: 'goToPlatform' });
    expect(h.kernel.director.goToElement('#missing')).toBe(false);
    expect(h.kernel.director.goToElement('::bad selector')).toBe(false);
    el.remove();
  });

  it('编排 API 登记的新节点在同一帧内就进入宠物看到的快照', async () => {
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    h.frames(1);
    const el = document.createElement('button');
    document.body.append(el);
    // 感知补测后快照里多了这个节点对应的平台；宠物在同一帧内按快照校验目标
    const p = h.rt.perception();
    const fresh = { ...p.snapshot, platforms: [...p.snapshot.platforms, platform('late', { x: 40, y: 300, width: 120, height: 40 }, { semantic: 'control', material: 'control' })] };
    p.snapshot = fresh;
    expect(pet.world?.getSnapshot()).not.toBe(fresh);
    expect(h.kernel.director.goToElement(el)).toBe(true);
    expect(pet.world?.getSnapshot()).toBe(fresh);
    el.remove();
  });

  it('castSkill 缺省施放招牌技能，origin 为 user；不接受 auto 技能', async () => {
    const pet = new ProbePet(h.log, { skills: [{ id: 'a', nameKey: 'x', maxTier: 'overlay', trigger: 'user' }, { id: 'sig', nameKey: 'y', maxTier: 'overlay', trigger: 'both', signature: true }, { id: 'bg', nameKey: 'z', maxTier: 'overlay', trigger: 'auto' }] });
    await h.kernel.addPet(pet);
    expect(h.kernel.director.castSkill()).toBe(true);
    expect(pet.commands.at(-1)).toEqual({ type: 'castSkill', skillId: 'sig', targetId: undefined, origin: 'user' });
    expect(h.kernel.director.castSkill('bg')).toBe(false);
  });

  it('say：宠物不处理时由内核显示气泡；announce 经舞台朗读', async () => {
    const pet = new ProbePet(h.log, { onDirector: false });
    await h.kernel.addPet(pet);
    h.kernel.director.say('pet.name', { announce: true });
    const stage = h.rt.stage();
    expect(stage.calls.some((c) => c.op === 'showBubble' && c.payload.text === 'Probe')).toBe(true);
    expect(stage.calls).toContainEqual({ op: 'announce', text: 'Probe' });
  });

  it('气泡跟着宠物走：宠物移动后锚点按原偏移平移，不动时不打扰舞台', async () => {
    const pet = new ProbePet(h.log, { onDirector: false });
    await h.kernel.addPet(pet);
    h.frames(1);
    h.kernel.director.say('pet.name');
    const stage = h.rt.stage();
    const shown = stage.calls.find((c) => c.op === 'showBubble');
    expect(shown?.op === 'showBubble' && shown.payload.anchorX).toBe(120);
    h.frames(3);
    expect(stage.calls.some((c) => c.op === 'moveBubble')).toBe(false);
    pet.bounds = { x: 300, y: 160, width: 40, height: 40 };
    h.frames(1);
    expect(stage.calls.filter((c) => c.op === 'moveBubble').at(-1)).toEqual({ op: 'moveBubble', slotId: 'slot-1', anchorX: 320, anchorY: 160 });
  });

  it('气泡对准头：已弹出的气泡横向缓动到头的上方；头往上顶时当帧让开，落回后缓回', async () => {
    const pet = new ProbePet(h.log, { onDirector: false });
    let head = { x: 120, y: 100 };
    Object.assign(pet, { getBubbleAnchor: () => head });
    await h.kernel.addPet(pet);
    h.frames(1);
    h.kernel.director.say('pet.name');
    const stage = h.rt.stage();
    h.frames(3);
    // 头没动：不打扰舞台
    expect(stage.calls.some((c) => c.op === 'moveBubble')).toBe(false);
    // 宠物站着不动，只是倾身、转身，头挪到右边 24px、也低了 6px
    head = { x: 144, y: 106 };
    h.frames(1);
    const first = stage.calls.filter((c) => c.op === 'moveBubble').at(-1);
    expect(first?.op === 'moveBubble' && first.anchorX > 120 && first.anchorX < 144).toBe(true);
    h.frames(60);
    const last = stage.calls.filter((c) => c.op === 'moveBubble').at(-1);
    expect(last?.op === 'moveBubble' && Math.abs(last.anchorX - 144) < 0.5).toBe(true);
    expect(last?.op === 'moveBubble' && last.anchorY).toBe(100);
    // 跳起欢呼：头顶到气泡上方 30px，气泡当帧让开；落回来再缓回原位
    head = { x: 144, y: 70 };
    h.frames(1);
    const up = stage.calls.filter((c) => c.op === 'moveBubble').at(-1);
    expect(up?.op === 'moveBubble' && up.anchorY).toBe(70);
    head = { x: 144, y: 100 };
    h.frames(1);
    const down = stage.calls.filter((c) => c.op === 'moveBubble').at(-1);
    expect(down?.op === 'moveBubble' && down.anchorY > 70 && down.anchorY < 100).toBe(true);
    h.frames(60);
    const back = stage.calls.filter((c) => c.op === 'moveBubble').at(-1);
    expect(back?.op === 'moveBubble' && Math.abs(back.anchorY - 100) < 0.5).toBe(true);
  });

  it('内核自己说的话也挂在头上（回形针比碰撞框高一截）：不先弹在低处、下一帧再往上跳', async () => {
    const zap = { id: 'zap', nameKey: 'pet.name', maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: true } as const;
    const pet = new ProbePet(h.log, { skills: [zap], bounds: { x: 100, y: 300, width: 40, height: 60 } });
    Object.assign(pet, { getBubbleAnchor: () => ({ x: 126, y: 289 }) });
    await h.kernel.addPet(pet);
    await flushMicrotasks();
    h.frames(3);
    // 头一回见面的操作提示，和“这里没有合适的目标”
    const stage = h.rt.stage();
    stage.requestMenu('slot-1', 0, 0);
    stage.selectMenu(['skills', 'skill:zap']);
    await flushMicrotasks();
    const said = stage.calls.flatMap((c) => (c.op === 'showBubble' ? [c.payload] : []));
    expect(said.map((p) => p.text.slice(0, 8))).toEqual(['Right-cl', 'Nothing ']);
    for (const p of said) expect([p.anchorX, p.anchorY], p.text).toEqual([126, 289]);
  });

  it('非说不可的话：把身子、和身子两边、脚下的字也告诉舞台，头顶不行好换个地方；闲话只看头顶', async () => {
    const pet = new ProbePet(h.log, { onDirector: false, bounds: { x: 400, y: 300, width: 40, height: 60 } });
    await h.kernel.addPet(pet);
    const side = { x: 460, y: 330, width: 100, height: 20 };
    h.rt.perception().snapshot = createSnapshot({ bareText: [side] });
    h.frames(QUIET_FRAMES);
    const stage = h.rt.stage();
    const shown = (text: string): BubbleRenderPayload | undefined => stage.calls.flatMap((c) => (c.op === 'showBubble' && c.payload.text === text ? [c.payload] : [])).at(-1);
    pet.world?.bubble.show(420, 300, { text: '闲话', optional: true });
    expect(shown('闲话')?.keepOff).toEqual([]);
    expect(shown('闲话')?.body).toBeUndefined();
    pet.world?.bubble.show(420, 300, { text: '回话' });
    expect(shown('回话')?.keepOff).toEqual([side]);
    expect(shown('回话')?.body).toEqual(pet.bounds);
    const move = vi.spyOn(stage as Required<StageController>, 'moveBubble');
    pet.bounds = { x: 420, y: 300, width: 40, height: 60 };
    h.frames(1);
    expect(move.mock.calls.at(-1)?.[4]).toEqual(pet.bounds);
  });

  it('气泡让开另一只宠物的身子：头顶上站着同伴时把它算进要避开的地方，离得远的不算；可以不说的话，同伴走到气泡底下也重新算', async () => {
    const a = new ProbePet(h.log, { id: 'a', onDirector: false, bounds: { x: 400, y: 300, width: 40, height: 40 } });
    const b = new ProbePet(h.log, { id: 'b', onDirector: false, bounds: { x: 390, y: 200, width: 60, height: 80 } });
    await h.kernel.addPet(a);
    await h.kernel.addPet(b);
    h.frames(3);
    const stage = h.rt.stage();
    const covers = (rects: ReadonlyArray<Rect2D> | undefined, x: number, y: number): boolean => (rects ?? []).some((r) => r.x < x && r.x + r.width > x && r.y < y && r.y + r.height > y);
    const shown = (text: string): ReadonlyArray<Rect2D> | undefined => stage.calls.flatMap((c) => (c.op === 'showBubble' && c.payload.text === text ? [c.payload.keepOff ?? []] : [])).at(-1);
    a.world?.bubble.show(420, 300, { text: '在上面' });
    expect(covers(shown('在上面'), 420, 240)).toBe(true);
    b.bounds = { x: 900, y: 200, width: 60, height: 80 };
    h.frames(QUIET_FRAMES);
    a.world?.bubble.show(420, 300, { text: '走开了', optional: true, durationMs: 4000 });
    expect(covers(shown('走开了'), 930, 240)).toBe(false);
    const before = stage.calls.filter((c) => c.op === 'moveBubble').length;
    h.frames(3);
    expect(stage.calls.filter((c) => c.op === 'moveBubble')).toHaveLength(before);
    b.bounds = { x: 390, y: 200, width: 60, height: 80 };
    h.frames(2);
    expect(stage.calls.filter((c) => c.op === 'moveBubble').length).toBeGreaterThan(before);
  });

  it('宠物没动，网页的字滚到气泡底下：可以不说的话重新看一遍要避开的字（舞台据此收起）；必说的不跟着跳', async () => {
    const a = new ProbePet(h.log, { id: 'a', onDirector: false, bounds: { x: 400, y: 300, width: 40, height: 60 } });
    await h.kernel.addPet(a);
    const p = h.rt.perception();
    p.snapshot = createSnapshot({ bareText: [] });
    h.frames(QUIET_FRAMES);
    const stage = h.rt.stage();
    const moves = (): number => stage.calls.filter((c) => c.op === 'moveBubble').length;
    a.world?.bubble.show(420, 300, { text: '闲话', optional: true, durationMs: 9000 });
    h.frames(3);
    const before = moves();
    p.snapshot = createSnapshot({ bareText: [{ x: 380, y: 250, width: 100, height: 30 }] });
    h.frames(3);
    expect(moves()).toBe(before + 1);
    a.world?.bubble.show(420, 300, { text: '必说的', durationMs: 9000 });
    const then = moves();
    p.snapshot = createSnapshot({ bareText: [{ x: 380, y: 240, width: 100, height: 30 }] });
    h.frames(3);
    expect(moves()).toBe(then);
  });

  it('身子在画外：可以不说的话不说，说着说着出了画也收起，窗口边上不冒没有主人的气泡；必说的照说', async () => {
    const a = new ProbePet(h.log, { id: 'a', onDirector: false, bounds: { x: 400, y: 300, width: 40, height: 60 } });
    await h.kernel.addPet(a);
    h.frames(QUIET_FRAMES);
    const stage = h.rt.stage();
    const bottom = stage.viewport.visible.y + stage.viewport.visible.height;
    const said = (text: string): number => stage.calls.filter((c) => c.op === 'showBubble' && c.payload.text === text).length;
    a.world?.bubble.show(420, 300, { text: '闲话', optional: true, durationMs: 9000 });
    expect(said('闲话')).toBe(1);
    const hidden = (): number => stage.calls.filter((c) => c.op === 'hideBubble').length;
    const before = hidden();
    h.frames(2);
    expect(hidden()).toBe(before);
    // 露着大半个身子还算在画里，只剩一点头顶就不算
    a.bounds = { x: 400, y: bottom - 40, width: 40, height: 60 };
    h.frames(2);
    expect(hidden()).toBe(before);
    a.bounds = { x: 400, y: bottom - 10, width: 40, height: 60 };
    h.frames(2);
    expect(hidden()).toBe(before + 1);
    a.world?.bubble.show(420, bottom, { text: '又一句闲话', optional: true });
    expect(said('又一句闲话')).toBe(0);
    a.world?.bubble.show(420, bottom, { text: '必说的' });
    expect(said('必说的')).toBe(1);
    // 给访客的回话：在画外也说得出来；在画里说的，网页滚走就跟着收起。站长让它说的说完为止
    a.world?.bubble.show(420, bottom, { text: '画外的回话', asked: true });
    expect(said('画外的回话')).toBe(1);
    const then = hidden();
    h.frames(2);
    expect(hidden()).toBe(then);
    for (const [text, asked, gone] of [['回话', true, 1], ['站长的话', undefined, 0]] as const) {
      a.bounds = { x: 400, y: 300, width: 40, height: 60 };
      h.frames(1);
      a.world?.bubble.show(420, 300, { text, asked, durationMs: 9000 });
      const was = hidden();
      a.bounds = { x: 400, y: -55, width: 40, height: 60 };
      h.frames(2);
      expect(hidden() - was, text).toBe(gone);
    }
  });

  it('emitCue 广播给全部健康槽位', async () => {
    const a = new ProbePet(h.log, { id: 'a' });
    const b = new ProbePet(h.log, { id: 'b' });
    await h.kernel.addPet(a);
    await h.kernel.addPet(b);
    h.kernel.director.emitCue('celebrate');
    expect([a.commands.at(-1), b.commands.at(-1)]).toEqual([
      { type: 'hostCue', cueId: 'celebrate', targetId: null },
      { type: 'hostCue', cueId: 'celebrate', targetId: null },
    ]);
  });
});

describe('getStatus().slots[].onScreen', () => {
  it('身子在画面里才算；走到画外、只露一点边，都不算', async () => {
    const h = await harness();
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    const { width, height } = h.rt.stage().viewport;
    // 刚装好、还没走过第一步
    expect(h.kernel.getStatus().slots[0]).toMatchObject({ healthy: true, onScreen: false });
    const seen = (x: number, y: number): boolean | undefined => {
      pet.bounds = { x, y, width: 40, height: 40 };
      h.frames(1);
      return h.kernel.getStatus().slots[0]?.onScreen;
    };
    expect(seen(100, 100)).toBe(true);
    expect(seen(100, height)).toBe(false);
    expect(seen(width - 10, 100)).toBe(false);
    expect(seen(width - 20, 100)).toBe(true);
    await h.kernel.unmount();
  });
});

describe('应用型页面（蓝图 4.4）', () => {
  it("appPages: 'hide' 在应用型页面持续 2s 后隐藏宠物并收紧沙箱，离开后恢复", async () => {
    const h = await harness({ appPages: 'hide' });
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    const p = h.rt.perception();
    p.snapshot = { ...p.snapshot, signals: { ...p.snapshot.signals, appLike: true } };
    h.frames(60);
    expect(h.rt.stage().veils.get('slot-1') ?? 1).toBe(1);
    expect(h.kernel.getStatus().appHidden).toBe(false);
    h.frames(90);
    expect(h.rt.stage().veils.get('slot-1')).toBe(0);
    expect(h.kernel.getStatus()).toMatchObject({ appHidden: true, visible: true });
    expect(h.rt.sandbox().restricted.has('slot-1')).toBe(true);
    const frozen = pet.updates;
    h.frames(10);
    expect(pet.updates).toBe(frozen);
    p.snapshot = { ...p.snapshot, signals: { ...p.snapshot.signals, appLike: false } };
    h.frames(150);
    expect(h.rt.stage().veils.get('slot-1')).toBe(1);
    expect(h.kernel.getStatus().appHidden).toBe(false);
    expect(pet.updates).toBeGreaterThan(frozen);
    await h.kernel.unmount();
  });

  it("appPages: 'edge' 经 prefs.edgeOnly 告诉宠物，并把活跃度压到偶尔", async () => {
    const h = await harness({ appPages: 'edge', skillFrequency: 'lively' });
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    const p = h.rt.perception();
    p.snapshot = { ...p.snapshot, signals: { ...p.snapshot.signals, appLike: true } };
    h.frames(150);
    expect(pet.world?.prefs).toMatchObject({ edgeOnly: true, skillFrequency: 'rare' });
    await h.kernel.unmount();
  });
});

describe('杂项', () => {
  it('pause 跳过步进并把帧率降到 sleep；resume 恢复', async () => {
    const h = await harness();
    const pet = new ProbePet(h.log);
    await h.kernel.addPet(pet);
    h.kernel.pause();
    h.frames(5);
    expect(pet.updates).toBe(0);
    expect(h.rt.stage().frameRates.get('slot-1')).toBe('sleep');
    h.kernel.resume();
    h.frames(5);
    expect(pet.updates).toBeGreaterThan(0);
    await h.kernel.unmount();
  });

  it('setScale 钳制到 [0.5, 2] 并通知宠物 onResize', async () => {
    const h = await harness();
    const pet = new ProbePet(h.log);
    const sizes: number[] = [];
    pet.onResize = (vp): void => {
      sizes.push(vp.scale);
    };
    await h.kernel.addPet(pet);
    h.kernel.setScale(5);
    h.kernel.setScale(0.1);
    expect(sizes.slice(-2)).toEqual([2, 0.5]);
    await h.kernel.unmount();
  });

  it('同伴信息不含自己', async () => {
    const h = await harness();
    const a = new ProbePet(h.log, { id: 'a' });
    await h.kernel.addPet(a);
    await h.kernel.addPet(new ProbePet(h.log, { id: 'b' }));
    h.frames(1);
    expect(a.world?.getPeers().map((x) => x.petId)).toEqual(['b']);
    await h.kernel.unmount();
  });

  it('EntityId 登记处：同一元素同一 id，断开后解析为 null 并被清扫', async () => {
    const { ElementRegistry } = await import('../src/index.js');
    const reg = new ElementRegistry();
    const el = document.createElement('div');
    document.body.append(el);
    const id: EntityId = reg.register(el);
    expect(reg.register(el)).toBe(id);
    expect(reg.resolve(id)).toBe(el);
    el.remove();
    expect(reg.resolve(id)).toBeNull();
    // 原地换上来的接着用它的 id，换下去的那个不再算
    const heir = document.createElement('div');
    document.body.append(heir);
    const own = reg.register(heir);
    reg.adopt(id, heir);
    expect(reg.resolve(id)).toBe(heir);
    expect(reg.register(heir)).toBe(id);
    expect(reg.resolve(own)).toBeNull();
    expect(reg.idOf(el)).toBeNull();
    heir.remove();
    reg.sweepDisconnected();
    expect(reg.size).toBe(0);
  });
});

describe('跨标签页漫游（蓝图 6.2）', () => {
  /** 接到 roamExit 后立刻“走出”视口，并报告实时内驱的探针宠物 */
  class RoamingProbe extends ProbePet {
    getInspectState(): PetInspectState {
      return { action: 'idle', expression: 'happy', stance: 'grounded', position: { x: 0, y: 0, facing: 1 }, drives: { energy: 40, mood: 70, affinity: 55, curiosity: 30 } };
    }
    override onDirectorCommand(cmd: PetDirectorCommand): boolean {
      if (cmd.type === 'roamExit') this.bounds = { x: cmd.edge === 'right' ? 2000 : -200, y: 100, width: 40, height: 40 };
      return super.onDirectorCommand(cmd);
    }
  }

  function presenceOf(h: Harness): NullPresence {
    const p = h.rt.presence();
    if (!p) throw new Error('presence missing');
    return p;
  }

  const roamCmds = (pet: ProbePet): PetDirectorCommand[] => pet.commands.filter((c) => c.type === 'roamExit' || c.type === 'roamEnter');

  it('移交离场：每只宠物 roamExit 走出边缘后组装交接包（对侧入场、高度比例、实时内驱、表情）；失去主权后停放', async () => {
    const h = await harness({ presenceMode: 'roaming' });
    const a = new RoamingProbe(h.log, { id: 'a' });
    const b = new RoamingProbe(h.log, { id: 'b', bounds: { x: 600, y: 400, width: 40, height: 40 } });
    await h.kernel.addPet(a);
    await h.kernel.addPet(b);
    h.frames(2);
    const presence = presenceOf(h);
    const [bundle] = await presence.simulateTransferOut('right');
    expect(roamCmds(a)).toEqual([{ type: 'roamExit', edge: 'right' }]);
    expect(roamCmds(b)).toEqual([{ type: 'roamExit', edge: 'right' }]);
    expect(bundle?.slots).toEqual([
      { petId: 'a', enterEdge: 'left', yRatio: 140 / 800, vxSign: 1, liveDrives: { energy: 40, mood: 70, affinity: 55, curiosity: 30 }, expression: 'neutral' },
      { petId: 'b', enterEdge: 'left', yRatio: 440 / 800, vxSign: 1, liveDrives: { energy: 40, mood: 70, affinity: 55, curiosity: 30 }, expression: 'neutral' },
    ]);
    const seen: boolean[] = [];
    h.kernel.on('presence', (e) => seen.push(e.primary));
    presence.setPrimary(false);
    await flushMicrotasks();
    expect(seen).toEqual([false]);
    expect([...h.rt.stage().parked]).toEqual(['slot-1', 'slot-2']);
    expect(h.rt.perception().paused).toBe(true);
    const before = a.updates;
    h.frames(10);
    expect(a.updates).toBe(before);
    expect(h.kernel.getDiagnostics().presencePrimary).toBe(false);
    await h.kernel.unmount();
    expect(presence.listenerCount).toBe(0);
  });

  it('页面不可见时没有观众：不走路，直接打包', async () => {
    const h = await harness({ presenceMode: 'roaming' });
    const a = new RoamingProbe(h.log, { id: 'a' });
    await h.kernel.addPet(a);
    h.rt.stage().lifecycle('hidden');
    const [bundle] = await presenceOf(h).simulateTransferOut('left');
    expect(roamCmds(a)).toEqual([]);
    expect(bundle?.slots.map((s) => [s.petId, s.enterEdge, s.vxSign])).toEqual([['a', 'right', -1]]);
    await h.kernel.unmount();
  });

  it('宠物没走出去也只等 2.5s 上限', async () => {
    const h = await harness({ presenceMode: 'roaming' });
    const stuck = new ProbePet(h.log, { id: 'stuck' });
    await h.kernel.addPet(stuck);
    const t0 = performance.now();
    const [bundle] = await presenceOf(h).simulateTransferOut('right');
    const waited = performance.now() - t0;
    expect(waited).toBeGreaterThanOrEqual(2400);
    expect(waited).toBeLessThan(2900);
    expect(bundle?.slots.map((s) => s.petId)).toEqual(['stuck']);
    await h.kernel.unmount();
  }, 6000);

  it('接收方：起始非主权时槽位停放、不发帧、感知暂停；拿到主权后按 petId 交给 roamEnter，没有记录的不动', async () => {
    const h = await harness({ presenceMode: 'roaming' }, { primary: false });
    const a = new ProbePet(h.log, { id: 'a' });
    const b = new ProbePet(h.log, { id: 'b' });
    await h.kernel.addPet(a);
    await h.kernel.addPet(b);
    expect([...h.rt.stage().parked]).toEqual(['slot-1', 'slot-2']);
    expect(h.rt.perception().paused).toBe(true);
    h.frames(5);
    expect(a.updates + b.updates).toBe(0);
    const presence = presenceOf(h);
    const handoff = { petId: 'b', enterEdge: 'right' as const, yRatio: 0.4, vxSign: -1 as const, expression: 'happy' };
    // 与真实后端同序：先拿到主权，同一调用里紧接着交付交接包
    presence.setPrimary(true);
    presence.simulateTransferIn({ emittedAt: 1, slots: [handoff, { petId: 'zzz', enterEdge: 'left', yRatio: 0.5, vxSign: 1 }] });
    await flushMicrotasks();
    expect(roamCmds(a)).toEqual([]);
    expect(roamCmds(b)).toEqual([{ type: 'roamEnter', handoff }]);
    expect(h.rt.stage().parked.size).toBe(0);
    expect(h.rt.perception().paused).toBe(false);
    h.frames(3);
    expect(a.updates).toBeGreaterThan(0);
    await h.kernel.unmount();
  });

  it('主权回到本页：记忆在别处变过的先重读，再上场接交接包；没变过的不打扰', async () => {
    const h = await harness({ presenceMode: 'roaming' }, { primary: false });
    const a = new ProbePet(h.log, { id: 'a' });
    const b = new ProbePet(h.log, { id: 'b' });
    let read = (): void => undefined;
    for (const p of [a, b]) {
      Object.assign(p, {
        onMemoryChanged: async () => {
          h.log.push(`${p.meta.id}.reread`);
          await new Promise<void>((r) => (read = r));
        },
      });
      await h.kernel.addPet(p);
      Object.assign(h.rt.storages.get(p.meta.id) ?? {}, { changedElsewhere: () => Promise.resolve(p === a) });
    }
    const presence = presenceOf(h);
    const handoff = { petId: 'a', enterEdge: 'right' as const, yRatio: 0.4, vxSign: -1 as const, expression: 'happy' };
    presence.setPrimary(true);
    presence.simulateTransferIn({ emittedAt: 1, slots: [handoff] });
    await flushMicrotasks();
    h.frames(2);
    // 还在读：不露面，也不先接交接包（不然刚接上的内驱会被盘上的盖掉）
    expect(h.log.filter((l) => l.endsWith('.reread'))).toEqual(['a.reread']);
    expect(roamCmds(a)).toEqual([]);
    expect([...h.rt.stage().parked]).toEqual(['slot-1', 'slot-2']);
    read();
    await flushMicrotasks();
    expect(roamCmds(a)).toEqual([{ type: 'roamEnter', handoff }]);
    expect(h.rt.stage().parked.size).toBe(0);
    await h.kernel.unmount();
  });

  it('存储一直不答：最多等一小会儿，宠物照样上场', async () => {
    const h = await harness({ presenceMode: 'roaming' }, { primary: false });
    const a = new ProbePet(h.log, { id: 'a' });
    Object.assign(a, { onMemoryChanged: () => undefined });
    await h.kernel.addPet(a);
    Object.assign(h.rt.storages.get('a') ?? {}, { changedElsewhere: () => new Promise(() => undefined) });
    presenceOf(h).setPrimary(true);
    await new Promise((r) => setTimeout(r, 600));
    expect(h.rt.stage().parked.size).toBe(0);
    await h.kernel.unmount();
  });

  it.each<readonly [string, () => unknown]>([
    ['当场抛错', () => { throw new Error('storage boom'); }],
    ['还的不是 Promise', () => true],
    ['过一会儿才失败', () => Promise.reject(new Error('storage boom'))],
  ])('站长自己写的存储%s：宠物照样上场，之后的来去也不受影响', async (_how, changedElsewhere) => {
    const h = await harness({ presenceMode: 'roaming' }, { primary: false });
    const a = new RoamingProbe(h.log, { id: 'a' });
    Object.assign(a, { onMemoryChanged: () => undefined });
    await h.kernel.addPet(a);
    Object.assign(h.rt.storages.get('a') ?? {}, { changedElsewhere });
    const presence = presenceOf(h);
    presence.setPrimary(true);
    await flushMicrotasks();
    expect(h.rt.stage().parked.size).toBe(0);
    const handoff = { petId: 'a', enterEdge: 'right' as const, yRatio: 0.4, vxSign: -1 as const, expression: 'happy' };
    presence.simulateTransferIn({ emittedAt: 1, slots: [handoff] });
    await flushMicrotasks();
    expect(roamCmds(a)).toEqual([{ type: 'roamEnter', handoff }]);
    await h.kernel.unmount();
  });

  it('交出主权以前先存一次：接手的标签页读到的是最新的', async () => {
    const h = await harness({ presenceMode: 'roaming' });
    const a = new RoamingProbe(h.log, { id: 'a' });
    await h.kernel.addPet(a);
    h.log.length = 0;
    await presenceOf(h).simulateTransferOut('right');
    expect(h.log).toContain('a.flush');
    await h.kernel.unmount();
  });

  it('走出去后主权回到本页却没有交接包（接收方关闭）：从离开的边缘原路走回', async () => {
    const h = await harness({ presenceMode: 'roaming' });
    const a = new RoamingProbe(h.log, { id: 'a' });
    await h.kernel.addPet(a);
    h.frames(2);
    const presence = presenceOf(h);
    await presence.simulateTransferOut('left');
    presence.setPrimary(false);
    await flushMicrotasks();
    presence.setPrimary(true);
    await flushMicrotasks();
    expect(roamCmds(a).at(-1)).toEqual({ type: 'roamEnter', handoff: { petId: 'a', enterEdge: 'left', yRatio: 140 / 800, vxSign: 1 } });
    expect(h.rt.stage().parked.size).toBe(0);
    await h.kernel.unmount();
  });

  it('移交没有成行、主权始终未失：下一帧把走出去的宠物叫回来', async () => {
    const h = await harness({ presenceMode: 'roaming' });
    const a = new RoamingProbe(h.log, { id: 'a' });
    await h.kernel.addPet(a);
    await presenceOf(h).simulateTransferOut('right');
    h.frames(1);
    expect(roamCmds(a).at(-1)).toMatchObject({ type: 'roamEnter', handoff: { enterEdge: 'right', vxSign: -1 } });
    h.frames(5);
    expect(roamCmds(a)).toHaveLength(2);
    await h.kernel.unmount();
  });

  it('画出来的地方都点得到：伸出碰撞盒的回形针、丝带也算，再往外不算', async () => {
    const h = await harness();
    await h.kernel.addPet(new ProbePet(h.log, { id: 'a', bounds: { x: 100, y: 100, width: 40, height: 40 }, paintBounds: { x: 90, y: 70, width: 60, height: 80 } }));
    const { hooks } = h.rt.stage();
    expect(hooks.hitTestSlots(120, 120)).not.toBeNull();
    expect(hooks.hitTestSlots(120, 80)).not.toBeNull();
    expect(hooks.hitTestSlots(120, 60)).toBeNull();
    await h.kernel.unmount();
  });

  it('走动中的宠物，刚才在这儿就算点得中；站着不动的，身边的网页不算', async () => {
    const h = await harness();
    const pet = new ProbePet(h.log, { id: 'a', bounds: { x: 100, y: 100, width: 40, height: 40 } });
    await h.kernel.addPet(pet);
    const { hooks } = h.rt.stage();
    h.frames(5);
    expect(hooks.hitTestTrail?.(120, 120)).toBeNull();
    pet.bounds = { x: 160, y: 100, width: 40, height: 40 };
    h.frames(5);
    expect(hooks.hitTestTrail?.(120, 120)).not.toBeNull();
    expect(hooks.hitTestTrail?.(80, 120)).toBeNull();
    // 从卡片后面过去的，谁也没看见它：那儿的右键还是网页的
    Object.assign(pet, { isBehindAt: (x: number) => x > 110 });
    expect(hooks.hitTestTrail?.(120, 120)).toBeNull();
    expect(hooks.hitTestTrail?.(105, 120)).not.toBeNull();
    h.frames(60);
    expect(hooks.hitTestTrail?.(120, 120)).toBeNull();
    await h.kernel.unmount();
  });

  it('非主权页菜单：只有“它在别处 / 叫它过来”与设置，点击即请求主权；画面上没有可点的宠物', async () => {
    const h = await harness({ presenceMode: 'roaming' }, { primary: false });
    await h.kernel.addPet(new ProbePet(h.log, { id: 'a' }));
    const stage = h.rt.stage();
    expect(stage.hooks.hitTestSlots(120, 120)).toBeNull();
    stage.hotkey('openMenu');
    const last = stage.calls.at(-1);
    const ids = last?.op === 'openMenu' ? last.items.map((i) => i.id) : [];
    expect(ids).toContain('elsewhere');
    expect(ids).toContain('callHere');
    expect(ids).not.toContain('skills');
    expect(stage.selectMenu(['callHere'])).toBe(true);
    expect(presenceOf(h).requests).toBe(1);
    await h.kernel.unmount();
  });

  it('接力里的宠物一加载好就从边缘进来，不等后面的宠物加载完（不先在出生点露一面）', async () => {
    const seen: string[] = [];
    const first = new ProbePet([], { id: 'a' });
    const second = async (): Promise<ProbePet> => {
      await flushMicrotasks();
      seen.push(...roamCmds(first).map((c) => c.type));
      return new ProbePet([], { id: 'b' });
    };
    const handoff = { petId: 'a', enterEdge: 'right', yRatio: 0.5, vxSign: -1 } as const;
    const h = await harness({ presenceMode: 'roaming', pets: [first, second] }, { relay: { emittedAt: 1, slots: [handoff] } });
    await flushMicrotasks();
    expect(seen).toEqual(['roamEnter']);
    expect(roamCmds(first)).toEqual([{ type: 'roamEnter', handoff }]);
    await h.kernel.unmount();
  });

  it('还在生气就翻到了下一页：气也交过去；不气了就不带这一项', async () => {
    let annoyance = 63.4;
    class Cross extends RoamingProbe {
      override getInspectState(): PetInspectState {
        return { ...super.getInspectState(), stimuli: { arousal: 0, annoyance, warmth: 0 } };
      }
    }
    const h = await harness({ presenceMode: 'roaming' }, { relay: null });
    await h.kernel.addPet(new Cross(h.log, { id: 'a', bounds: { x: 1000, y: 300, width: 40, height: 40 } }));
    h.frames(2);
    h.rt.stage().lifecycle('pagehide');
    expect(h.rt.relayWrites.at(-1)?.slots[0]?.annoyance).toBe(63);
    annoyance = 0.2;
    h.rt.stage().lifecycle('pagehide');
    expect(h.rt.relayWrites.at(-1)?.slots[0]).not.toHaveProperty('annoyance');
    await h.kernel.unmount();
  });

  it('同标签页整页跳转：主权页 pagehide 写接力（同侧边缘）；新页面挂载后交给 roamEnter', async () => {
    const h = await harness({ presenceMode: 'roaming' }, { relay: null });
    await h.kernel.addPet(new RoamingProbe(h.log, { id: 'a', bounds: { x: 1000, y: 300, width: 40, height: 40 } }));
    h.frames(2);
    h.rt.stage().lifecycle('pagehide');
    expect(h.rt.relayWrites).toHaveLength(1);
    const relay = h.rt.relayWrites[0];
    expect(relay?.slots).toEqual([{ petId: 'a', enterEdge: 'right', yRatio: 340 / 800, vxSign: -1, liveDrives: { energy: 40, mood: 70, affinity: 55, curiosity: 30 }, expression: 'neutral' }]);
    await h.kernel.unmount();

    const next = new ProbePet([], { id: 'a' });
    const h2 = await harness({ presenceMode: 'roaming', pets: [next] }, { relay: relay ?? null });
    await flushMicrotasks();
    expect(roamCmds(next)).toEqual([{ type: 'roamEnter', handoff: relay?.slots[0] }]);
    await h2.kernel.unmount();
  });

  it('非主权页 pagehide 不写接力；independent 模式不碰接力', async () => {
    const h = await harness({ presenceMode: 'roaming' }, { primary: false, relay: null });
    await h.kernel.addPet(new ProbePet(h.log, { id: 'a' }));
    h.rt.stage().lifecycle('pagehide');
    expect(h.rt.relayWrites).toEqual([]);
    await h.kernel.unmount();
    const solo = await harness({ presenceMode: 'independent' }, { relay: { emittedAt: 1, slots: [{ petId: 'a', enterEdge: 'left', yRatio: 0.5, vxSign: 1 }] } });
    const pet = new ProbePet([], { id: 'a' });
    await solo.kernel.addPet(pet);
    solo.rt.stage().lifecycle('pagehide');
    expect(roamCmds(pet)).toEqual([]);
    expect(solo.rt.relayWrites).toEqual([]);
    await solo.kernel.unmount();
  });
});
