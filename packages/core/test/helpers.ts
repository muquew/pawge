import type { EntityId, PawgeError, PetDirectorCommand, PetMeta, PetModule, PetSkillMeta, PetWorld, Rect2D, SafetyMode, StageInteractionEvent } from '@pawge/contracts';
import { createFakeRuntime, NOOP_CHROME, type FakeRuntime, type FakeRuntimeOptions } from '@pawge/testkit';
import { API_VERSION } from '@pawge/vocab';
import { createPawgeKernel, type KernelConfig, type PawgeKernel } from '../src/index.js';

export const FRAME: number = 1 / 60;

export interface ProbeOptions {
  readonly id?: string;
  readonly apiVersion?: number;
  readonly renderMode?: 'canvas2d' | 'webgl2';
  readonly bounds?: Rect2D | null;
  /** 画出来的范围（缺省同 bounds）：头顶的回形针、甩开的丝带会伸出碰撞盒 */
  readonly paintBounds?: Rect2D | null;
  /** 自动在每帧以 safetyAck 确认当前模式（完全自治宠物的合规行为） */
  readonly ack?: boolean;
  readonly skills?: ReadonlyArray<PetSkillMeta>;
  readonly candidates?: ReadonlyArray<{ readonly id: EntityId; readonly ok: true | { readonly reasonKey: string } }>;
  readonly variants?: ReadonlyArray<{ readonly id: string; readonly nameKey: string; readonly renderMode: 'canvas2d' | 'webgl2' }>;
  readonly locales?: PetMeta['locales'];
  readonly onDirector?: boolean;
}

/** 记录全部入口调用、可注入故障的探针宠物 */
export class ProbePet implements PetModule {
  readonly meta: PetMeta;
  readonly log: string[];
  readonly commands: PetDirectorCommand[] = [];
  readonly interactions: StageInteractionEvent[] = [];
  readonly dts: number[] = [];
  readonly variants: ProbeOptions['variants'];
  activeVariant: string | undefined;
  world: PetWorld | null = null;
  updates = 0;
  failMount = false;
  failPreload = false;
  failVariant = false;
  /** 模拟不理会 PetWorld.variant 的宠物 */
  ignoreWorldVariant = false;
  /** 返回 true 时本次 update 抛错 */
  failUpdate: () => boolean = () => false;
  /** 返回 Promise 拒绝的 onInteraction（宠物把同步入口写成了 async） */
  asyncInteractionFault = false;
  onResetMemory?: () => void;
  onResize?: (viewport: PetWorld['viewport']) => void;
  bounds: Rect2D | null;
  ack: boolean;
  readonly #opts: ProbeOptions;

  constructor(log: string[], opts: ProbeOptions = {}) {
    this.log = log;
    this.#opts = opts;
    this.meta = {
      id: opts.id ?? 'probe',
      version: '1.0.0',
      apiVersion: opts.apiVersion ?? API_VERSION,
      schemaVersion: 1,
      renderMode: opts.renderMode ?? 'canvas2d',
      defaultLocale: 'en',
      locales: opts.locales ?? { en: { 'pet.name': 'Probe', 'skill.poke': 'Poke', 'skill.zap': 'Zap', 'v.a': 'A', 'v.b': 'B', 'reason.far': 'Too far' } },
    };
    this.bounds = opts.bounds === undefined ? { x: 100, y: 100, width: 40, height: 40 } : opts.bounds;
    this.ack = opts.ack ?? true;
    this.variants = opts.variants;
    this.activeVariant = opts.variants?.[0]?.id;
  }

  #tag(op: string): void {
    this.log.push(`${this.meta.id}.${op}`);
  }

  preload(): Promise<void> {
    this.#tag('preload');
    return this.failPreload ? Promise.reject(new Error('preload boom')) : Promise.resolve();
  }

  mount(world: PetWorld): Promise<void> {
    this.#tag(world.variant === undefined ? 'mount' : `mount:${world.variant}`);
    this.world = world;
    if (world.variant !== undefined && !this.ignoreWorldVariant) this.activeVariant = world.variant;
    world.onFlush(() => {
      this.#tag('flush');
    });
    return this.failMount ? Promise.reject(new Error('mount boom')) : Promise.resolve();
  }

  update(dt: number, world: PetWorld): void {
    this.updates++;
    this.dts.push(dt);
    if (this.failUpdate()) throw new Error('update boom');
    const b = this.bounds;
    world.emitState({
      action: 'idle',
      expression: 'neutral',
      stance: 'grounded',
      x: b ? b.x + b.width / 2 : 0,
      y: b ? b.y + b.height : 0,
      safetyAck: this.ack ? world.safety.mode : undefined,
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-misused-promises -- 故意模拟把同步入口写成 async 的宠物，验证熔断能捕获异步拒绝
  onInteraction(event: StageInteractionEvent): void | Promise<void> {
    this.interactions.push(event);
    if (this.asyncInteractionFault) return Promise.reject(new Error('async interaction boom'));
  }

  onDirectorCommand(cmd: PetDirectorCommand): boolean {
    this.commands.push(cmd);
    return this.#opts.onDirector ?? true;
  }

  getSkills(): ReadonlyArray<PetSkillMeta> {
    return this.#opts.skills ?? [];
  }

  getSkillStates(): Array<{ id: string; ready: boolean; cooldownRemainingSec: number; degradedTo: null; disabledReasonKey: null }> {
    return (this.#opts.skills ?? []).map((s) => ({ id: s.id, ready: true, cooldownRemainingSec: 0, degradedTo: null, disabledReasonKey: null }));
  }

  getTargetCandidates(): ReadonlyArray<{ readonly id: EntityId; readonly ok: true | { readonly reasonKey: string } }> {
    return this.#opts.candidates ?? [];
  }

  setVariant(variantId: string): Promise<void> {
    this.#tag(`setVariant:${variantId}`);
    if (this.failVariant) return Promise.reject(new Error('variant boom'));
    this.activeVariant = variantId;
    return Promise.resolve();
  }

  hitTest(): boolean {
    return true;
  }

  getBounds(): Rect2D | null {
    return this.bounds;
  }

  getPaintBounds(): Rect2D | null {
    return this.#opts.paintBounds ?? this.bounds;
  }

  unmount(): void {
    this.#tag('unmount');
  }
}

export function config(over: Partial<KernelConfig> = {}): KernelConfig {
  return {
    pets: [],
    maxPets: 4,
    appPages: 'normal',
    locale: 'en',
    messages: {},
    scale: 1,
    zIndex: 2147483000,
    shadowMode: 'open',
    styleNonce: null,
    domEffects: 'full',
    presenceMode: 'independent',
    skillFrequency: 'normal',
    hotkeys: null,
    muted: true,
    storage: 'memory',
    storageNamespace: null,
    chrome: NOOP_CHROME,
    privacy: { pausePerception: false, disabledDomains: [] },
    hostname: 'example.test',
    frame: 'top',
    allowIframe: false,
    debug: false,
    localHour: () => 14,
    now: () => 0,
    ...over,
  };
}

export interface Harness {
  readonly rt: FakeRuntime;
  readonly kernel: PawgeKernel;
  readonly errors: PawgeError[];
  readonly log: string[];
  /** 推进 n 帧（每帧 dt 秒） */
  frames(n: number, dt?: number): void;
}

export async function harness(over: Partial<KernelConfig> = {}, runtime: FakeRuntimeOptions = {}): Promise<Harness> {
  const rt = createFakeRuntime(runtime);
  const kernel = createPawgeKernel(rt.modules, config(over));
  const errors: PawgeError[] = [];
  kernel.on('error', (e) => errors.push(e));
  await kernel.mount();
  const log: string[] = [];
  return {
    rt,
    kernel,
    errors,
    log,
    frames(n, dt = FRAME) {
      for (let i = 0; i < n; i++) rt.stage().tick(dt);
    },
  };
}

/** 把舞台与沙箱的关键调用并入同一条日志，供热切换顺序断言 */
export function traceRuntime(h: Harness): void {
  const sandbox = h.rt.sandbox();
  const stage = h.rt.stage();
  const rollback = sandbox.rollbackSlot.bind(sandbox);
  sandbox.rollbackSlot = (slotId, reason) => {
    h.log.push(`sandbox.rollback(${slotId},${reason ?? ''})`);
    rollback(slotId, reason);
  };
  const alloc = stage.allocateSlotSurfaces.bind(stage);
  stage.allocateSlotSurfaces = (slotId, mode) => {
    h.log.push(`stage.allocate(${slotId},${mode})`);
    return alloc(slotId, mode);
  };
  const release = stage.releaseSlotSurfaces.bind(stage);
  stage.releaseSlotSurfaces = (slotId) => {
    h.log.push(`stage.release(${slotId})`);
    release(slotId);
  };
}

export function setMode(h: Harness, mode: SafetyMode | 'normal'): void {
  const p = h.rt.perception();
  const base = p.snapshot;
  const zone = { id: 'e:pw' as EntityId, rect: { x: 300, y: 300, width: 200, height: 30 }, reason: 'sensitiveInput' as const };
  p.snapshot = {
    ...base,
    viewport: { ...base.viewport, modalActive: mode === 'yieldModal' },
    avoidZones: mode === 'avertGaze' ? [zone] : [],
    signals: { ...base.signals, isTyping: mode === 'yieldInput', focusedAvoidZoneId: mode === 'avertGaze' ? zone.id : null },
  };
}

export function flushMicrotasks(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}
