import type {
  DomEffectsPolicy,
  DomSandboxController,
  ElementRegistrar,
  ElementResolver,
  EntityId,
  PageSnapshot,
  PawgeRuntimeModules,
  PerceptionController,
  PetModule,
  PetWorld,
  Rect2D,
  RollbackReason,
  SlotSurface,
  SlotSurfaces,
  StageController,
} from '@pawge/contracts';
import { createDomSandbox } from '@pawge/dom-sandbox';
import { createPerception } from '@pawge/perception';
import { createDefaultModules, PawgeSdkInstance, readHostEnv, resolveOptions } from '@pawge/sdk';
import { createStage } from '@pawge/stage';
import { diffDomSnapshots, takeDomSnapshot, type DomSnapshot } from '@pawge/testkit';
import { runChaos, type ChaosOptions, type ChaosStats } from './chaos.js';
import { COMPARE_SCENARIOS, compareFrameRates, type CompareResult, type CompareScenario } from './fps-compare.js';
import { SimFrameClock, SimHour, SimVisualViewport } from './sim.js';
import { createStudioPet, type StudioPetKind } from './studio-pet.js';

/** 可注入帧异常、可模拟拎起打断的宠物外壳（混沌注入器与熔断准出用） */
export interface FaultablePet extends PetModule {
  injectFaults(count: number): void;
  readonly pendingFaults: number;
  /** 模拟用户拎起再松手（打断进行中的技能），不经指针事件 */
  grabInterrupt(): void;
  /** 模拟把宠物拎到 (x, y)（脚底位置）后松手，让它落到下方的平台上 */
  dropAt(x: number, y: number): void;
}

export function faultable(inner: PetModule): FaultablePet {
  let pending = 0;
  let lastWorld: PetWorld | null = null;
  /** dropAt 把它拎到新地方以后，身子动了几帧 */
  let moved = 0;
  const pet: FaultablePet = {
    meta: inner.meta,
    get variants() {
      return inner.variants;
    },
    get activeVariant() {
      return inner.activeVariant;
    },
    get pendingFaults() {
      return pending;
    },
    injectFaults(count) {
      pending += count;
    },
    grabInterrupt() {
      const world = lastWorld;
      const b = inner.getBounds?.() ?? null;
      if (!world || !b) return;
      const x = b.x + b.width / 2;
      const y = b.y + b.height / 2;
      inner.onInteraction({ type: 'grabStart', x, y }, world);
      window.setTimeout(() => {
        if (lastWorld) inner.onInteraction({ type: 'throwRelease', x, y, vx: 0, vy: 0 }, lastWorld);
      }, 120);
    },
    dropAt(x, y) {
      const world = lastWorld;
      const b = inner.getBounds?.() ?? null;
      if (!world || !b) return;
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      inner.onInteraction({ type: 'grabStart', x: cx, y: cy }, world);
      inner.onInteraction({ type: 'dragMove', x, y: y - b.height / 2, dx: x - cx, dy: y - b.height / 2 - cy }, world);
      moved = 0;
      // 身子要动过才到手里：机器慢、一帧比 80ms 还长时，不等它动就松手，它还在原地
      const release = (): void => {
        if (!lastWorld) return;
        if (moved < 2) window.setTimeout(release, 16);
        else inner.onInteraction({ type: 'throwRelease', x, y: y - b.height / 2, vx: 0, vy: 0 }, lastWorld);
      };
      window.setTimeout(release, 80);
    },
    mount: (world: PetWorld) => {
      lastWorld = world;
      return inner.mount(world);
    },
    update(dt, world) {
      lastWorld = world;
      if (pending > 0) {
        pending--;
        throw new Error('studio injected fault');
      }
      inner.update(dt, world);
      moved++;
    },
    onInteraction: (event, world) => inner.onInteraction(event, world),
    hitTest: (x, y) => inner.hitTest(x, y),
    getPaintBounds: () => inner.getPaintBounds(),
    unmount: () => {
      lastWorld = null;
      return inner.unmount();
    },
  };
  if (inner.preload) pet.preload = inner.preload.bind(inner);
  if (inner.migrateMemory) pet.migrateMemory = inner.migrateMemory.bind(inner);
  if (inner.onResize) pet.onResize = inner.onResize.bind(inner);
  if (inner.onDirectorCommand) pet.onDirectorCommand = inner.onDirectorCommand.bind(inner);
  if (inner.getSkills) pet.getSkills = inner.getSkills.bind(inner);
  if (inner.getSkillStates) pet.getSkillStates = inner.getSkillStates.bind(inner);
  if (inner.getTargetCandidates) pet.getTargetCandidates = inner.getTargetCandidates.bind(inner);
  if (inner.onResetMemory) pet.onResetMemory = inner.onResetMemory.bind(inner);
  if (inner.getInspectState) pet.getInspectState = inner.getInspectState.bind(inner);
  if (inner.getBounds) pet.getBounds = inner.getBounds.bind(inner);
  if (inner.getBubbleAnchor) pet.getBubbleAnchor = inner.getBubbleAnchor.bind(inner);
  if (inner.setVariant) pet.setVariant = inner.setVariant.bind(inner);
  return pet;
}

export interface SurfaceInfo {
  readonly slotId: string;
  readonly layer: SlotSurface['layer'];
  readonly rect: Rect2D;
}

/** 真实沙箱外面的记录层：收紧、回滚与自检问题都记下来，供检视台与端到端用例断言（不改变沙箱行为） */
export interface SandboxProbe extends DomSandboxController {
  readonly restricted: Map<string, RollbackReason>;
  readonly rollbacks: Array<{ readonly scope: 'slot' | 'all'; readonly slotId?: string | undefined; readonly reason: RollbackReason }>;
  readonly issues: string[];
  readonly policy: DomEffectsPolicy;
}

function probeSandbox(real: DomSandboxController, issues: string[]): SandboxProbe {
  const restricted = new Map<string, RollbackReason>();
  const rollbacks: SandboxProbe['rollbacks'] = [];
  let policy: DomEffectsPolicy = 'full';
  return {
    restricted,
    rollbacks,
    issues,
    get policy() {
      return policy;
    },
    get activeLeaseCount() {
      return real.activeLeaseCount;
    },
    get geometry() {
      return real.geometry;
    },
    createSlotView: (slotId) => real.createSlotView(slotId),
    setPolicy(p) {
      policy = p;
      real.setPolicy(p);
    },
    preemptAtPoint: (x, y) => real.preemptAtPoint(x, y),
    rollbackSlot(slotId, reason = 'skill-aborted') {
      rollbacks.push({ scope: 'slot', slotId, reason });
      real.rollbackSlot(slotId, reason);
    },
    restrictSlot(slotId, on, reason) {
      if (on) restricted.set(slotId, reason);
      else restricted.delete(slotId);
      real.restrictSlot(slotId, on, reason);
    },
    rollbackAll(reason = 'unmount') {
      rollbacks.push({ scope: 'all', reason });
      real.rollbackAll(reason);
    },
    dispose: () => real.dispose(),
  };
}

export interface SkillLogEntry {
  readonly ts: number;
  readonly slotId: string;
  readonly skillId: string;
  readonly stage: 'start' | 'complete' | 'aborted';
}

/** 多宠与刷新率模拟台的模拟件（蓝图 9.2 第 2 条） */
export interface StudioSim {
  readonly clock: SimFrameClock;
  readonly viewport: SimVisualViewport;
  readonly hour: SimHour;
}

/**
 * 试验场运行时：官方五域（舞台、感知、DOM 沙箱外套记录层；存储用内存、漫游为独立模式、音频为正式合成音频且默认静音），
 * 舞台时钟、visualViewport 与本地时刻经模拟件注入。
 */
export interface StudioRuntime {
  readonly pawge: PawgeSdkInstance;
  readonly pets: Map<string, FaultablePet>;
  readonly sim: StudioSim;
  /** 灰盒（四个纯代码插拔件）；kind 为 'kit' 时换上 kit-motion 与 kit-brain 正式实现，为官方宠物的名字时加那一只 */
  addDummy(kind?: StudioPetKind): Promise<string | null>;
  /** 刷新率步长一致性对比（离线计算 15 / 30 / 60 / 144fps） */
  fpsCompare(scenario: CompareScenario['id']): CompareResult;
  removeLast(): Promise<void>;
  /** 6 步热切换事务（蓝图 7.1）：在原槽位换上另一只宠物；失败时旧宠原样回来，返回 false */
  swapPet(slotId: string, kind: StudioPetKind): Promise<boolean>;
  /** 同一宠物切换美术方案（蓝图 2.4、7.1 简化事务）；失败返回 false */
  setVariant(slotId: string, variantId: string): Promise<boolean>;
  injectFaults(count: number, slotId?: string): void;
  snapshot(): PageSnapshot | null;
  idOf(el: Element): EntityId | null;
  surfaces(): SurfaceInfo[];
  /** 槽位 body 层画布上 alpha > 16 的像素数（纯内存绘制自检）；WebGL 上下文或槽位不存在时为 null */
  bodyInk(slotId: string): number | null;
  sandbox(): SandboxProbe | null;
  stage(): StageController | null;
  /** 由实体句柄取回元素（只读） */
  resolve(id: EntityId): Element | null;
  /** 以站长编排（用户点播）施放：target 为 null 时由宠物自选最合适目标 */
  castSkill(slotId: string, skillId: string, target: EntityId | Element | null): boolean;
  /** 选目标模式走查：用舞台的选目标层（含键盘）挑一个候选，再施放 */
  walkTarget(slotId: string, skillId: string): Promise<EntityId | null>;
  setPolicy(policy: DomEffectsPolicy): void;
  readonly skillLog: SkillLogEntry[];
  /**
   * 等某个槽位的下一次技能结束（complete 或 aborted）；超时返回 null。
   * 给出 skillId 时只认该技能：点播会让出槽位上正在进行的自主技能，那次让位的 aborted 不算本次施放的结局。
   */
  nextSkillEnd(slotId: string, timeoutMs: number, skillId?: string): Promise<SkillLogEntry | null>;
  grabInterrupt(slotId?: string): void;
  domSnapshot(): DomSnapshot;
  /** 与给定快照逐项比较，返回人能读懂的差异（空数组表示恒等） */
  domDiff(before: DomSnapshot): string[];
  /** 混沌注入器（蓝图 9.2 第 5 条） */
  chaos(opts: ChaosOptions): Promise<ChaosStats>;
}

/** 舞台宿主与 Studio 自身的高频区域不属于“宿主页面”，零残留比较时跳过 */
function skipVolatile(el: Element): boolean {
  return el.tagName.toLowerCase() === 'pawge-stage-host' || el.hasAttribute('data-studio-volatile');
}

export function createStudioRuntime(): StudioRuntime {
  const base = createDefaultModules({ debug: true });
  // visualViewport 模拟须在舞台与感知创建之前装好：两者都在构造时订阅它的事件
  const sim: StudioSim = { clock: new SimFrameClock(), viewport: SimVisualViewport.install(), hour: new SimHour() };
  let perception: PerceptionController | null = null;
  let registrar: ElementRegistrar | null = null;
  let stage: StageController | null = null;
  let resolver: ElementResolver | null = null;
  let sandbox: SandboxProbe | null = null;
  const sandboxIssues: string[] = [];
  const slotSurfaces = new Map<string, { surfaces: SlotSurfaces; acquired: Set<SlotSurface> }>();

  const modules: PawgeRuntimeModules = {
    ...base,
    createStage(opts) {
      const s = createStage(opts, { window, clock: sim.clock });
      const allocate = s.allocateSlotSurfaces.bind(s);
      const release = s.releaseSlotSurfaces.bind(s);
      // 只为调试叠加层记录包围盒，不改变舞台行为
      s.allocateSlotSurfaces = (slotId, mode) => {
        const surfaces = allocate(slotId, mode);
        const acquired = new Set<SlotSurface>();
        const acquire = surfaces.acquire.bind(surfaces);
        const wrapped: SlotSurfaces = {
          get body() {
            return surfaces.body;
          },
          acquire(layer) {
            const surface = acquire(layer);
            acquired.add(surface);
            return surface;
          },
          releaseIdle: () => surfaces.releaseIdle(),
        };
        slotSurfaces.set(slotId, { surfaces: wrapped, acquired });
        return wrapped;
      };
      s.releaseSlotSurfaces = (slotId) => {
        slotSurfaces.delete(slotId);
        release(slotId);
      };
      stage = s;
      return s;
    },
    createDomSandbox(deps) {
      resolver = deps.resolver;
      const real = createDomSandbox({
        resolver: deps.resolver,
        proxyHost: deps.proxyHost,
        selfCheck: true,
        onDiagnostic: (e) => {
          sandboxIssues.push(`${e.level} ${e.code} ${e.detail}`);
        },
      });
      sandbox = probeSandbox(real, sandboxIssues);
      return sandbox;
    },
    createPerception(deps) {
      registrar = deps.registrar;
      perception = createPerception(deps);
      return perception;
    },
  };

  const config = resolveOptions({ shadowMode: 'open', presenceMode: 'independent', storage: 'memory', muted: true, maxPets: 8 }, readHostEnv());
  const pawge = new PawgeSdkInstance(modules, { ...config, localHour: () => sim.hour.read() });
  const pets = new Map<string, FaultablePet>();
  const skillLog: SkillLogEntry[] = [];
  const waiters = new Set<(e: SkillLogEntry) => void>();
  pawge.on('skill', (e) => {
    const entry: SkillLogEntry = { ts: performance.now(), slotId: e.slotId, skillId: e.skillId, stage: e.stage };
    skillLog.push(entry);
    if (skillLog.length > 500) skillLog.splice(0, skillLog.length - 500);
    for (const w of [...waiters]) w(entry);
  });
  const resolveEl = (id: EntityId): Element | null => resolver?.resolve(id) ?? null;

  return {
    pawge,
    pets,
    sim,
    async addDummy(kind = 'gray') {
      const pet = faultable(await createStudioPet(kind));
      try {
        const slotId = await pawge.addPet(pet);
        pets.set(slotId, pet);
        return slotId;
      } catch {
        return null;
      }
    },
    async removeLast() {
      const last = [...pets.keys()].at(-1);
      if (last === undefined) return;
      pets.delete(last);
      await pawge.removePet(last);
    },
    async swapPet(slotId, kind) {
      const pet = faultable(await createStudioPet(kind));
      try {
        await pawge.loadPet(pet, slotId);
        pets.set(slotId, pet);
        return true;
      } catch {
        return false;
      }
    },
    async setVariant(slotId, variantId) {
      try {
        await pawge.setVariant(slotId, variantId);
      } catch {
        return false;
      }
      // 内核不抛错：上下文拿不到或宠物换装失败时发可恢复错误并留在原方案
      return pets.get(slotId)?.activeVariant === variantId;
    },
    injectFaults(count, slotId) {
      const id = slotId ?? [...pets.keys()][0];
      if (id !== undefined) pets.get(id)?.injectFaults(count);
    },
    snapshot: () => perception?.getSnapshot() ?? null,
    idOf: (el) => registrar?.register(el) ?? null,
    surfaces() {
      const out: SurfaceInfo[] = [];
      for (const [slotId, { surfaces, acquired }] of slotSurfaces) {
        out.push({ slotId, layer: 'body', rect: surfaces.body.rect });
        for (const s of acquired) {
          if (s.canvas.isConnected) out.push({ slotId, layer: s.layer, rect: s.rect });
          else acquired.delete(s);
        }
      }
      return out;
    },
    bodyInk(slotId) {
      const canvas = slotSurfaces.get(slotId)?.surfaces.body.canvas;
      if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
      // 不能对 WebGL 槽位的画布要 2d 上下文（还没建上下文时会抢先占成 2d）：按宠物当前方案的 renderMode 判断
      const pet = pets.get(slotId);
      const mode = pet?.variants?.find((v) => v.id === pet.activeVariant)?.renderMode ?? pet?.meta.renderMode;
      if (mode !== 'canvas2d') return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 16) n++;
      return n;
    },
    sandbox: () => sandbox,
    stage: () => stage,
    fpsCompare(id) {
      const scenario = COMPARE_SCENARIOS.find((x) => x.id === id) ?? COMPARE_SCENARIOS[0];
      if (!scenario) throw new Error('no scenario');
      return compareFrameRates(scenario);
    },
    resolve: resolveEl,
    castSkill(slotId, skillId, target) {
      const el = target === null ? undefined : typeof target === 'string' ? resolveEl(target) : target;
      if (target !== null && !el) return false;
      return pawge.director.castSkill(skillId, el ? { slotId, target: el } : { slotId });
    },
    async walkTarget(slotId, skillId) {
      const pet = pets.get(slotId);
      const st = stage;
      const snap = perception?.getSnapshot();
      if (!pet?.getTargetCandidates || !st || !snap) return null;
      const cands = pet.getTargetCandidates(skillId).flatMap((c) => {
        const p = snap.platforms.find((x) => x.id === c.id);
        return p ? [{ id: c.id, rect: p.rect, ok: c.ok === true ? (true as const) : { reason: c.ok.reasonKey } }] : [];
      });
      const picked = await st.pickTarget(cands, { timeoutMs: 30_000, signal: new AbortController().signal });
      if (picked !== null) this.castSkill(slotId, skillId, picked);
      return picked;
    },
    setPolicy: (p) => pawge.setDomEffects(p),
    skillLog,
    nextSkillEnd(slotId, timeoutMs, skillId) {
      return new Promise((resolve) => {
        const done = (e: SkillLogEntry | null): void => {
          waiters.delete(onEntry);
          window.clearTimeout(timer);
          resolve(e);
        };
        // 给出 skillId 时只认这次调用之后开始的那一次：点播会让出正在进行的同名自主技能（招牌技能冷却清零后很常见），
        // 那次让位的 aborted 发生在新一次 start 之前，不算本次施放的结局
        let started = skillId === undefined;
        const onEntry = (e: SkillLogEntry): void => {
          if (e.slotId !== slotId || (skillId !== undefined && e.skillId !== skillId)) return;
          if (e.stage === 'start') {
            started = true;
            return;
          }
          if (started) done(e);
        };
        const timer = window.setTimeout(() => done(null), timeoutMs);
        waiters.add(onEntry);
      });
    },
    grabInterrupt(slotId) {
      const id = slotId ?? [...pets.keys()][0];
      if (id !== undefined) pets.get(id)?.grabInterrupt();
    },
    // 工作台自身（控制面板、调试叠加）与高频变化的计数不属于宿主页的“恒等”范围
    chaos(opts) {
      return runChaos(this, opts);
    },
    domSnapshot: () => takeDomSnapshot(document, skipVolatile),
    domDiff: (before) => diffDomSnapshots(before, takeDomSnapshot(document, skipVolatile)),
  };
}
