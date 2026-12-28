import type {
  ContextMenuAction,
  DiagnosticEntry,
  DomEffectsPolicy,
  DomSandboxController,
  EntityId,
  PageSnapshot,
  PawgeDiagnostics,
  PawgeDirector,
  PawgeError,
  PawgeEventMap,
  PawgeInstance,
  PawgeOptions,
  PawgeRuntimeModules,
  PerceptionController,
  PetDirectorCommand,
  PetInput,
  PetMeta,
  PetModule,
  PetPeerInfo,
  PetSkillMeta,
  PetWorld,
  PresenceAdapter,
  Rect2D,
  RoamingHandoffBundle,
  RoamingSlotHandoff,
  ScopedStorage,
  SkillFrequency,
  StageController,
  StageFrame,
  StageHooks,
  StageInteractionEvent,
  StageViewportInfo,
} from '@pawge/contracts';
import { API_VERSION, MAX_DT_SEC } from '@pawge/vocab';
import { FAULT, SlotCircuitBreaker } from './breaker.js';
import { KERNEL_ITEM_PREFIX, KERNEL_STORAGE_ID, PET_COUNT_WARN, PET_ID_PATTERN, PawgeFailure, type KernelConfig } from './config.js';
import { DiagnosticsRing, FpsMeter, describeError } from './diagnostics.js';
import { createDirector } from './director.js';
import { EventBus } from './events.js';
import { BaseI18n, petLine, petTranslate } from './i18n.js';
import { buildMenu, type MenuContext } from './menu.js';
import { loadPrefs, lowerFrequency, policiesWithin, savePrefs, stricterPolicy, type VisitorPrefs } from './prefs.js';
import { ElementRegistry } from './registry.js';
import { ROAM_EXIT_MAX_MS, ROAM_EXIT_POLL_MS, assignEnters, isOffscreen, oppositeEdge, yRatioOf, type Edge } from './roaming.js';
import { PRIVACY_VEIL_OPACITY, RESTRICT_REASON, computeVerdict } from './safety.js';
import { Slot, enqueue, type FrameTier } from './slot.js';
import { createWorld, type WorldHost } from './world.js';

type StorageFactory = ReturnType<PawgeRuntimeModules['createStorage']>;
type AudioModule = ReturnType<PawgeRuntimeModules['createAudio']>;
type EmitStatePatch = Parameters<PetWorld['emitState']>[0];

/** 选目标模式超时（蓝图 5.8） */
export const PICK_TARGET_TIMEOUT_MS = 8000;
/** 选目标时，露在窗口里的部分占到这么多的框不给选 */
const PICK_MAX_SHARE = 0.6;
/** 跳闸提示气泡时长 */
const FAULT_BUBBLE_MS = 6000;
/** 首次引导气泡时长 */
const HINT_BUBBLE_MS = 6000;
/** 气泡挑位置时看锚点左右、上方多远的字（手机气泡最宽 208px，左右再挪半个气泡） */
const BUBBLE_REACH_X = 220;
const BUBBLE_REACH_Y = 90;
const BUBBLE_CONTROL_MAX_PX = 80;
/** 窄于此宽度（CSS px）：引导停留更短，气泡也按窄的估 */
const HINT_NARROW_PX = 600;
/** 从瞄准到按下，手大约慢这么久；这段时间里走开的宠物，右键仍算点中 */
const AIM_LAG_MS = 350;
/** 这段时间里挪得比这少，算站着没动 */
const AIM_MOVED_PX = 10;
const HINT_BUBBLE_NARROW_MS = 4000;

/** 一只宠物说过的闲话、提示，这么久以内别的宠物不再说同一句 */
const ECHO_MS = 60_000;
/** 一页上两句闲话之间至少隔这么久（几只宠物合着算）：气泡一个接一个冒，访客没法读网页 */
const CHATTER_GAP_MS = 25_000;
/** 访客刚碰过它、点过它的菜单（或站长刚叫过它）这么久以内，它的回话不算闲话，照说 */
const ADDRESSED_MS = 12_000;
/** 约定台词键（蓝图 2.5.3）：初次见面的招呼，与招呼之后的操作提示。宠物词典里都有的，由它自己先问好、再教人怎么点它 */
const HELLO_LINE = 'line.hello.first';
const OWN_HINT_LINES: ReadonlySet<string> = new Set(['line.hint.first', 'line.hint.firstTouch']);
/** 等它自己开口最多等这么久；它一直没说（早就见过面、访客一直在打字），就由内核来提示 */
const OWN_INTRO_MS = 20_000;

/**
 * 头顶一带挤满了字：一个 w 宽的气泡（尾巴还够得着锚点、不出视口）左右怎么挪都会压到 keepOff 里的字。
 * 只用来推迟可以晚点说的话（初次见面的操作提示），等宠物走到空一点的地方再说
 */
function crowdedAbove(keepOff: ReadonlyArray<Rect2D>, x: number, y: number, w: number, vw: number): boolean {
  const top = y - 22 - 52;
  const bottom = y - 22 + 4;
  const spans = keepOff.filter((r) => r.y < bottom && r.y + r.height > top).map((r) => [r.x, r.x + r.width] as const);
  const lo = Math.max(12, x - w + 22);
  const hi = Math.min(vw - 12 - w, x - 22);
  if (hi < lo) return spans.length > 0;
  const starts = [lo, ...spans.map(([, b]) => b + 1).filter((b) => b > lo && b <= hi)];
  return !starts.some((l) => spans.every(([a, b]) => b <= l || a >= l + w));
}

/** 气泡大概多宽：汉字约一个字号宽，西文半个多，加上左右内边距（与舞台浮层的气泡样式一致），不超过最大宽度 */
function bubbleWidth(text: string, narrow: boolean): number {
  let w = narrow ? 22 : 24;
  for (const ch of text) w += (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 13.5 : 7.6;
  return Math.min(w, narrow ? 208 : 240);
}
/** 定期落盘间隔（蓝图 1.4 第 5 步“节流落盘”、6.1 第 5 条“至多每 15s 一次”） */
const FLUSH_INTERVAL_MS = 15_000;
/** 应用型页面判定的迟滞：连续保持该时长才切换，避免闪烁 */
const APP_LIKE_HYSTERESIS_MS = 2000;
/** 同一会话内允许自动提供“重新召唤”的跳闸次数（蓝图 7.3：第二次跳闸后不再提供） */
const RESUMMON_MAX_TRIPS = 1;
const INTERACTION_QUEUE_CAP = 32;
const ONBOARDING_KEY = `${KERNEL_ITEM_PREFIX}onboarding`;

interface Onboarding {
  readonly hinted: boolean;
  readonly badgeSeen: boolean;
}

interface Runtime {
  readonly stage: StageController;
  readonly sandbox: DomSandboxController;
  readonly perception: PerceptionController;
  readonly storage: StorageFactory;
  readonly presence: PresenceAdapter | null;
  readonly audio: AudioModule;
  readonly kernelStore: ScopedStorage;
}

/** 几处字各在哪儿，连成一串好比较 */
function placesKey(rects: ReadonlyArray<Rect2D>): string {
  return rects.map((r) => `${String(Math.round(r.x))},${String(Math.round(r.y))},${String(Math.round(r.width))},${String(Math.round(r.height))}`).join(' ');
}

function hostMatches(hostname: string, domains: ReadonlyArray<string>): boolean {
  const h = hostname.toLowerCase();
  return domains.some((d) => {
    const x = d.toLowerCase().replace(/^\.+/, '');
    return x !== '' && (h === x || h.endsWith(`.${x}`));
  });
}

function clampScale(s: number): number {
  return Number.isFinite(s) ? Math.min(2, Math.max(0.5, s)) : 1;
}

/** 已弹出的气泡跟着头横向挪动的缓动时间常数（秒） */
const BUBBLE_FOLLOW_TAU_S = 0.12;
/** 叫过来之后跟着指针走多久（毫秒）；指针停住这么久、挪开这么远（像素）才算在那儿等它 */
const CALL_FOLLOW_MS = 4000;
const CALL_REST_MS = 150;
const CALL_MOVED_PX = 80;

function clampDt(dt: number): number {
  return Number.isFinite(dt) && dt > 0 ? Math.min(dt, MAX_DT_SEC) : 0;
}

/**
 * 微内核（蓝图 1.4、7.1 - 7.4）：只认 PawgeRuntimeModules 注入的接口，编排五步帧管线、槽位事务、
 * 安全裁决、熔断与诊断，对外实现 PawgeInstance。
 */
export class PawgeKernel implements PawgeInstance, WorldHost {
  readonly director: PawgeDirector;
  readonly #modules: PawgeRuntimeModules;
  readonly #config: KernelConfig;
  readonly #registry = new ElementRegistry();
  readonly #events: EventBus;
  readonly #diag: DiagnosticsRing;
  readonly #fps = new FpsMeter();
  readonly #breaker: SlotCircuitBreaker;
  readonly #i18n: BaseI18n;
  readonly #slots = new Map<string, Slot>();
  readonly #stores = new Map<string, ScopedStorage>();
  readonly #metas = new Map<string, PetMeta>();
  readonly #trips = new Map<string, number>();
  #rt: Runtime | null = null;
  /** 本页是否已经弹过首次引导（跨槽位，只弹一次） */
  #hintShown = false;
  /** 访客在这一页打开过菜单 */
  #menuOpened = false;
  /** 最近一句可省的话是谁、什么时候说的 */
  #lastSaid: { readonly slotId: string; readonly text: string; readonly at: number } | null = null;
  #mounting: Promise<void> | null = null;
  #epoch = 0;
  /** Payload of the last `ready` for this mount (replayed to late subscribers); null while unmounted or mounting */
  #ready: PawgeEventMap['ready'] | null = null;
  /** 刚从菜单里叫过来的宠物，和它正去的那一点（#followCall） */
  #calling: { readonly slotId: string; readonly x: number; readonly y: number; readonly until: number } | null = null;
  #slotSeq = 0;
  #paused = false;
  #visible = true;
  #pageVisible = true;
  #scale: number;
  #siteEffects: DomEffectsPolicy;
  #siteFrequency: SkillFrequency;
  #siteMuted: boolean;
  #privacy: KernelConfig['privacy'];
  #visitor: VisitorPrefs = {};
  /** 页面上最近一句可省的话是什么时候说的 */
  #lastChatterAt: number = -Infinity;
  #frameNow: number;
  #snapshot: PageSnapshot | null = null;
  #viewport: PetWorld['viewport'] | null = null;
  #modalKey = 'false:null';
  #audioKey = '';
  #primary = true;
  #appLike = false;
  #appLikeSince = 0;
  #appLikeRaw = false;
  #lastFlush = 0;
  #pick: AbortController | null = null;
  /** 等待交给宠物的入场记录（收到的交接包或同标签页接力）；拿到主权后按 petId 分配 */
  #pendingEnter: RoamingHandoffBundle | null = null;
  #presenceOff: Array<() => void> = [];
  #visitorOff: (() => void) | null = null;
  #roamingOut = false;

  constructor(modules: PawgeRuntimeModules, config: KernelConfig) {
    this.#modules = modules;
    this.#config = config;
    this.#scale = clampScale(config.scale);
    this.#siteEffects = config.domEffects;
    this.#siteFrequency = config.skillFrequency;
    this.#siteMuted = config.muted;
    this.#privacy = config.privacy;
    this.#frameNow = this.#clock();
    this.#diag = new DiagnosticsRing(() => this.#frameNow);
    this.#events = new EventBus((event, err) => this.#record({ level: 'warn', code: 'event.handler', detail: `${event}: ${describeError(err)}` }));
    this.#i18n = new BaseI18n(config.locale, config.messages);
    this.#breaker = new SlotCircuitBreaker({
      now: () => this.#frameNow,
      onFault: (slotId, op, err, counted) => this.#onFault(slotId, op, err, counted),
      onTrip: (slotId) => this.#trip(slotId),
    });
    this.director = createDirector(this);
  }

  #clock(): number {
    return this.#config.now?.() ?? performance.now();
  }

  // ———————————————————— 生命周期 ————————————————————

  mount(): Promise<void> {
    if (this.#rt) return Promise.resolve();
    this.#mounting ??= this.#doMount().finally(() => {
      this.#mounting = null;
    });
    return this.#mounting;
  }

  async #doMount(): Promise<void> {
    const epoch = ++this.#epoch;
    if (this.#config.frame === 'child' && !this.#config.allowIframe) {
      this.#error({ code: 'ERR_IFRAME_SKIPPED', recoverable: true, message: 'not mounted inside a child frame (allowIframe: false)' });
      return;
    }
    if (hostMatches(this.#config.hostname, this.#privacy.disabledDomains)) {
      this.#record({ level: 'info', code: 'mount.disabledDomain', detail: 'privacy.disabledDomains matched' });
      return;
    }
    let stage: StageController;
    try {
      stage = this.#modules.createStage({
        zIndex: this.#config.zIndex,
        shadowMode: this.#config.shadowMode,
        styleNonce: this.#config.styleNonce,
        chrome: this.#config.chrome,
        hooks: this.#hooks(),
        hotkeys: this.#config.hotkeys,
      });
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (code === 'ERR_STAGE_CONFLICT') {
        this.#error({ code: 'ERR_STAGE_CONFLICT', recoverable: true, message: describeError(err) });
        return;
      }
      throw err;
    }
    const sandbox = this.#modules.createDomSandbox({ resolver: this.#registry, proxyHost: stage.proxyHostElement });
    const perception = this.#modules.createPerception({ registrar: this.#registry, leases: sandbox.geometry, onDiagnostic: (e) => this.#record(e) });
    const backend = this.#modules.createStorageBackend(this.#config.storage, this.#config.storageNamespace);
    const wanted = this.#config.storage;
    if (wanted === 'auto' ? backend.kind === 'memory' : backend.kind !== wanted) {
      this.#error({ code: 'ERR_STORAGE_FALLBACK', recoverable: true, message: `storage "${wanted}" unavailable, using ${backend.kind}` });
    }
    const storage = this.#modules.createStorage(backend);
    const presence = this.#modules.createPresence(this.#config.presenceMode);
    // 同标签页整页跳转的接力：尽早取出（读后即删），宠物加载完后再交给它们
    const relay = presence ? this.#takeRelay() : null;
    const audio = this.#modules.createAudio();
    const kernelStore = storage.scoped(KERNEL_STORAGE_ID, 1, null);
    const rt: Runtime = { stage, sandbox, perception, storage, presence, audio, kernelStore };
    const shared = this.#modules.visitorSettings;
    this.#visitor = shared ? await shared.load().catch(() => ({})) : await loadPrefs(kernelStore);
    if (epoch !== this.#epoch) {
      // 挂载途中被卸载（StrictMode 的“挂载 → 卸载”）：就地拆除，不留第二个舞台
      await this.#teardown(rt);
      return;
    }
    this.#rt = rt;
    this.#pageVisible = stage.viewport.pageVisible;
    this.#visible = true;
    this.#paused = false;
    this.#rebuildViewport(stage.viewport);
    sandbox.setPolicy(this.#effectivePolicy());
    this.#primary = presence?.isPrimaryActive ?? true;
    this.#syncPerception();
    if (presence) this.#subscribePresence(rt, presence);
    if (shared) this.#visitorOff = shared.subscribe((settings) => this.#applyVisitor(settings));
    this.#syncAudio(true);
    this.#lastFlush = this.#frameNow;
    let pending = relay;
    for (const input of this.#config.pets) {
      try {
        const slotId = await this.addPet(input);
        // 从上一页接过来的：一加载好就从边缘进来，不等别的宠物。等齐了再交，它会先在出生点露个面，又从屏幕边重新进来
        if (pending && this.#primary && epoch === this.#epoch) pending = this.#enterNow(slotId, pending);
      } catch {
        // 失败已作为 error 事件发出；其余宠物照常加载
      }
      if (epoch !== this.#epoch) return;
    }
    if (pending) this.#queueEnter(pending);
    this.#ready = { slotIds: [...this.#slots.keys()] };
    this.#events.emit('ready', this.#ready);
  }

  async unmount(): Promise<void> {
    this.#epoch++;
    this.#ready = null;
    if (this.#mounting) await this.#mounting.catch(() => undefined);
    const rt = this.#rt;
    if (!rt) return;
    this.#pick?.abort();
    this.#pick = null;
    for (const slot of [...this.#slots.values()]) await this.#dropSlot(slot, false);
    this.#rt = null;
    await this.#teardown(rt);
    this.#registry.clear();
    this.#snapshot = null;
    this.#viewport = null;
    this.#modalKey = 'false:null';
    this.#audioKey = '';
    this.#appLike = false;
    this.#appLikeRaw = false;
    this.#fps.reset();
  }

  async #teardown(rt: Runtime): Promise<void> {
    if (this.#rt === null || this.#rt === rt) {
      for (const off of this.#presenceOff.splice(0)) off();
      this.#visitorOff?.();
      this.#visitorOff = null;
      this.#pendingEnter = null;
    }
    rt.sandbox.rollbackAll('unmount');
    rt.sandbox.dispose();
    rt.perception.dispose();
    rt.presence?.dispose();
    try {
      await rt.audio.dispose();
    } catch (err) {
      this.#record({ level: 'warn', code: 'audio.dispose', detail: describeError(err) });
    }
    rt.stage.dispose();
  }

  pause(): void {
    if (this.#paused) return;
    this.#paused = true;
    this.#rt?.sandbox.rollbackAll('host-cancel');
    for (const s of this.#slots.values()) this.#applyTier(s);
  }

  resume(): void {
    if (!this.#paused) return;
    this.#paused = false;
    for (const s of this.#slots.values()) this.#applyTier(s);
  }

  setVisible(visible: boolean): void {
    this.#visible = visible;
    const rt = this.#rt;
    if (!rt) return;
    if (!visible) {
      rt.sandbox.rollbackAll('hidden');
      for (const s of this.#slots.values()) this.#hideBubble(s);
      void this.#flushAll();
    }
    rt.stage.setVisible(visible);
    this.#fps.reset();
  }

  setMuted(muted: boolean): void {
    this.#siteMuted = muted;
    this.#syncAudio(true);
  }

  setLocale(locale: string): Promise<void> {
    this.#i18n.locale = locale;
    return Promise.resolve();
  }

  setScale(scale: number): void {
    this.#scale = clampScale(scale);
    const rt = this.#rt;
    if (rt) this.#onViewport(rt.stage.viewport);
  }

  setDomEffects(policy: DomEffectsPolicy): void {
    this.#siteEffects = policy;
    this.#rt?.sandbox.setPolicy(this.#effectivePolicy());
  }

  setSkillFrequency(freq: SkillFrequency): void {
    this.#siteFrequency = freq;
  }

  updatePrivacy(partial: NonNullable<PawgeOptions['privacy']>): void {
    this.#privacy = {
      pausePerception: partial.pausePerception ?? this.#privacy.pausePerception,
      disabledDomains: partial.disabledDomains ?? this.#privacy.disabledDomains,
    };
    const rt = this.#rt;
    if (!rt) return;
    this.#syncPerception();
    if (hostMatches(this.#config.hostname, this.#privacy.disabledDomains)) void this.unmount();
  }

  /**
   * Subscribes to an event. `ready` is replayed (on the next microtask) to handlers that subscribe after the
   * instance became ready, so `pawge.on('ready', …)` works whenever it is called; unsubscribing before the replay
   * cancels it.
   */
  on<K extends keyof PawgeEventMap>(event: K, handler: (payload: PawgeEventMap[K]) => void): () => void {
    let live = true;
    const off = this.#events.on(event, handler);
    const ready = this.#ready;
    if (event === 'ready' && ready !== null) {
      queueMicrotask(() => {
        if (live && this.#ready === ready) (handler as (p: PawgeEventMap['ready']) => void)(ready);
      });
    }
    return () => {
      live = false;
      off();
    };
  }

  // ———————————————————— 槽位事务（蓝图 7.1） ————————————————————

  async loadPet(pet: PetInput, slotId?: string): Promise<string> {
    await this.mount();
    if (!this.#rt) throw this.#fail({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, slotId, message: 'Pawge is not mounted' }, false);
    const slot = slotId === undefined ? this.#firstSlot() ?? this.#newSlot() : this.#slots.get(slotId) ?? this.#newSlot(slotId);
    return enqueue(slot, () => this.#load(slot, pet));
  }

  async addPet(pet: PetInput): Promise<string> {
    await this.mount();
    if (!this.#rt) throw this.#fail({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, message: 'Pawge is not mounted' }, false);
    const count = [...this.#slots.values()].filter((s) => s.status !== 'tripped').length;
    if (count >= this.#config.maxPets) {
      throw this.#fail({ code: 'ERR_SLOT_LIMIT', recoverable: true, message: `maxPets (${String(this.#config.maxPets)}) reached` });
    }
    const slot = this.#newSlot();
    try {
      return await enqueue(slot, () => this.#load(slot, pet));
    } catch (err) {
      if (slot.status === 'empty') this.#slots.delete(slot.id);
      throw err;
    }
  }

  async removePet(slotId: string): Promise<void> {
    const slot = this.#slots.get(slotId);
    if (!slot) return;
    await enqueue(slot, () => this.#dropSlot(slot, true));
  }

  async setVariant(slotId: string, variantId: string): Promise<void> {
    const slot = this.#slots.get(slotId);
    if (!slot) return;
    await enqueue(slot, () => this.#swapVariant(slot, variantId));
  }

  #firstSlot(): Slot | undefined {
    return [...this.#slots.values()][0];
  }

  #newSlot(id?: string): Slot {
    const slotId = id ?? `slot-${String(++this.#slotSeq)}`;
    const slot = new Slot(slotId);
    this.#slots.set(slotId, slot);
    return slot;
  }

  async #resolve(input: PetInput, slotId: string): Promise<PetModule> {
    try {
      return typeof input === 'function' ? await input() : input;
    } catch (err) {
      throw this.#fail({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, slotId, message: `pet module failed to load: ${describeError(err)}` });
    }
  }

  #validate(pet: PetModule, slotId: string): PetMeta {
    const meta = (pet as Partial<PetModule>).meta;
    if (!meta || typeof meta.id !== 'string') throw this.#fail({ code: 'ERR_PET_INCOMPATIBLE', recoverable: true, slotId, message: 'pet module has no meta' });
    const petId = meta.id;
    if (meta.apiVersion !== API_VERSION) {
      throw this.#fail({ code: 'ERR_PET_INCOMPATIBLE', recoverable: true, slotId, petId, message: `pet apiVersion ${String(meta.apiVersion)} != ${String(API_VERSION)}` });
    }
    if (!PET_ID_PATTERN.test(petId) || petId === KERNEL_STORAGE_ID) {
      throw this.#fail({ code: 'ERR_PET_INCOMPATIBLE', recoverable: true, slotId, petId, message: `invalid pet id "${petId}"` });
    }
    if (!Number.isInteger(meta.schemaVersion) || meta.schemaVersion < 1) {
      throw this.#fail({ code: 'ERR_PET_INCOMPATIBLE', recoverable: true, slotId, petId, message: 'schemaVersion must be an integer >= 1' });
    }
    return meta;
  }

  #renderModeOf(pet: PetModule, meta: PetMeta): PetMeta['renderMode'] {
    const variants = pet.variants ?? [];
    const active = pet.activeVariant ?? variants[0]?.id;
    return variants.find((v) => v.id === active)?.renderMode ?? meta.renderMode;
  }

  #storeFor(meta: PetMeta, pet: PetModule | null, slotId: string): ScopedStorage {
    const rt = this.#requireRt();
    let store = this.#stores.get(meta.id);
    if (!store) {
      const migrate = pet?.migrateMemory
        ? (raw: unknown, from: number): unknown => {
            const r = this.#breaker.call(slotId, 'migrateMemory', () => pet.migrateMemory?.(raw, from));
            if (r === FAULT) throw new Error('migrateMemory failed');
            return r;
          }
        : null;
      store = rt.storage.scoped(meta.id, meta.schemaVersion, migrate);
      this.#stores.set(meta.id, store);
    }
    return store;
  }

  #requireRt(): Runtime {
    const rt = this.#rt;
    if (!rt) throw new PawgeFailure({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, message: 'Pawge is not mounted' });
    return rt;
  }

  /** 6 步原子热切换（蓝图 7.1） */
  async #load(slot: Slot, input: PetInput): Promise<string> {
    const rt = this.#requireRt();
    // 1. 后台加载、校验契约主版本、预加载；期间旧宠照常运行
    const pet = await this.#resolve(input, slot.id);
    const meta = this.#validate(pet, slot.id);
    if (pet.preload) {
      const r = await this.#breaker.callAsync(slot.id, 'preload', () => pet.preload?.(), false);
      if (r === FAULT) throw this.#fail({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, slotId: slot.id, petId: meta.id, message: 'preload failed' });
    }
    if (this.#rt !== rt) throw this.#fail({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, slotId: slot.id, petId: meta.id, message: 'unmounted during load' }, false);

    // 2. 回滚旧宠租约 -> 旧宠落盘 -> 卸载旧宠
    const old = slot.live ? { pet: slot.pet, meta: slot.meta, input: slot.input, renderMode: slot.renderMode } : null;
    if (old) {
      rt.sandbox.rollbackSlot(slot.id, 'unmount');
      await this.#flushSlot(slot);
      await this.#breaker.callAsync(slot.id, 'unmount', () => old.pet?.unmount(), false);
      this.#hideBubble(slot);
      slot.generation++;
      slot.pet = null;
      slot.status = 'empty';
      this.#events.emit('petRemoved', { slotId: slot.id, petId: old.meta?.id ?? '' });
    }
    this.#breaker.reset(slot.id);

    // 3. 按 renderMode 复用或重建 body 层；效果层回收待新宠按需申请（拿不到所需上下文时按挂载失败处理）
    //    首选方案的上下文拿不到（如无 WebGL2）时改用宠物的 2D 方案（蓝图 11.5），经 PetWorld.variant 交给宠物
    let renderMode = this.#renderModeOf(pet, meta);
    let fallback: string | null = null;
    let mounted = false;
    let surfaced = this.#tryPrepareSurfaces(slot, renderMode, meta.id);
    if (!surfaced) {
      const alt = this.#fallbackVariant(pet, renderMode);
      if (alt && this.#tryPrepareSurfaces(slot, alt.renderMode, meta.id)) {
        surfaced = true;
        fallback = alt.id;
        this.#record({ level: 'info', code: 'surface.fallback', detail: `${slot.id} ${meta.id} ${renderMode} -> ${alt.renderMode} (${alt.id})` });
        renderMode = alt.renderMode;
      }
    }
    if (surfaced) {
      // 4. 记忆与世界，挂载新宠
      slot.mountVariant = fallback;
      try {
        mounted = await this.#mountInto(slot, pet, meta, input);
      } finally {
        slot.mountVariant = null;
      }
      // 宠物没按内核改选的方案装配躯体：它会往不匹配的画布上画，按挂载失败处理
      if (mounted && fallback !== null && pet.activeVariant !== fallback) {
        this.#record({ level: 'warn', code: 'surface.fallback-ignored', detail: `${slot.id} ${meta.id} mounted ${String(pet.activeVariant)} instead of ${fallback}` });
        await this.#dropLive(slot, pet);
        mounted = false;
        surfaced = false;
      }
    }
    if (mounted) {
      // 6. 恢复主循环并发出 petLoaded
      this.#events.emit('petLoaded', { slotId: slot.id, petId: meta.id });
      if (this.#slots.size > PET_COUNT_WARN) this.#record({ level: 'warn', code: 'slots.many', detail: `${String(this.#slots.size)} pets on screen` });
      void this.#startOnboarding(slot, meta);
      return slot.id;
    }

    // 5. 挂载失败：回滚新宠残留，按旧 renderMode 重建 body 层并重新挂载旧宠，确保不丢宠
    rt.sandbox.rollbackSlot(slot.id, 'unmount');
    // 拿不到所需绘制上下文（如无 WebGL2）单独报 ERR_SURFACE_UNAVAILABLE（蓝图 11.5），站长能据此换用 2D 方案
    const failure = surfaced
      ? this.#fail({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, slotId: slot.id, petId: meta.id, message: 'mount failed' })
      : this.#fail({ code: 'ERR_SURFACE_UNAVAILABLE', recoverable: true, slotId: slot.id, petId: meta.id, message: `${renderMode} surface unavailable` });
    if (old?.pet && old.meta && old.renderMode) {
      this.#prepareSurfaces(slot, old.renderMode);
      const back = await this.#mountInto(slot, old.pet, old.meta, old.input);
      if (back) this.#events.emit('petLoaded', { slotId: slot.id, petId: old.meta.id });
      else this.#releaseSurfaces(slot);
    } else {
      this.#releaseSurfaces(slot);
    }
    throw failure;
  }

  /** 首选方案拿不到绘制上下文时可改用的方案：宠物声明的第一套与之 renderMode 不同的方案（实际只会是 webgl2 -> canvas2d） */
  #fallbackVariant(pet: PetModule, failed: PetMeta['renderMode']): { readonly id: string; readonly renderMode: PetMeta['renderMode'] } | null {
    if (!pet.setVariant) return null;
    return (pet.variants ?? []).find((v) => v.renderMode !== failed) ?? null;
  }

  /** 撤下刚挂上、却不能留下的宠物（不发 petRemoved：它从未对外宣告上台） */
  async #dropLive(slot: Slot, pet: PetModule): Promise<void> {
    this.#rt?.sandbox.rollbackSlot(slot.id, 'unmount');
    await this.#breaker.callAsync(slot.id, 'unmount', () => pet.unmount(), false);
    slot.generation++;
    slot.pet = null;
    slot.meta = null;
    slot.world = null;
    slot.status = 'empty';
  }

  #prepareSurfaces(slot: Slot, renderMode: PetMeta['renderMode']): void {
    const rt = this.#requireRt();
    if (slot.surfaces && slot.renderMode === renderMode) {
      slot.surfaces.releaseIdle();
      return;
    }
    if (slot.surfaces) rt.stage.releaseSlotSurfaces(slot.id);
    slot.surfaces = rt.stage.allocateSlotSurfaces(slot.id, renderMode);
    slot.renderMode = renderMode;
    slot.appliedTier = 'active';
    slot.appliedVeil = 1;
  }

  /** 分配画布失败（如浏览器拿不到 WebGL2）时记一条诊断并返回 false，槽位不留半成品画布 */
  #tryPrepareSurfaces(slot: Slot, renderMode: PetMeta['renderMode'], petId: string): boolean {
    try {
      this.#prepareSurfaces(slot, renderMode);
      return true;
    } catch (err) {
      slot.surfaces = null;
      slot.renderMode = null;
      this.#record({ level: 'warn', code: 'surface.unavailable', detail: `${slot.id} ${petId} ${renderMode}: ${describeError(err)}` });
      return false;
    }
  }

  #releaseSurfaces(slot: Slot): void {
    if (slot.surfaces) this.#rt?.stage.releaseSlotSurfaces(slot.id);
    slot.surfaces = null;
    slot.renderMode = null;
    slot.appliedTier = null;
  }

  async #mountInto(slot: Slot, pet: PetModule, meta: PetMeta, input: PetInput | null): Promise<boolean> {
    const rt = this.#requireRt();
    slot.generation++;
    slot.resetForPet();
    slot.pet = pet;
    slot.meta = meta;
    slot.input = input;
    slot.storage = this.#storeFor(meta, pet, slot.id);
    slot.sandbox ??= rt.sandbox.createSlotView(slot.id);
    slot.audio ??= rt.audio.busFor(slot.id);
    this.#metas.set(meta.id, meta);
    const world = createWorld(this, slot, meta);
    slot.world = world;
    const r = await this.#breaker.callAsync(slot.id, 'mount', () => pet.mount(world), false);
    if (r === FAULT || this.#rt !== rt) {
      await this.#breaker.callAsync(slot.id, 'unmount', () => pet.unmount(), false);
      slot.generation++;
      slot.pet = null;
      slot.meta = null;
      slot.world = null;
      slot.status = 'empty';
      return false;
    }
    slot.status = 'live';
    this.#applyPark(slot);
    this.#applyTier(slot);
    if (this.#viewport) this.#breaker.call(slot.id, 'onResize', () => pet.onResize?.(this.viewport()));
    return true;
  }

  async #swapVariant(slot: Slot, variantId: string): Promise<void> {
    const rt = this.#rt;
    const pet = slot.pet;
    const meta = slot.meta;
    if (!rt || !slot.live || !pet || !meta || !pet.setVariant) return;
    const variant = (pet.variants ?? []).find((v) => v.id === variantId);
    if (!variant || variant.id === pet.activeVariant) return;
    const oldMode = slot.renderMode ?? meta.renderMode;
    rt.sandbox.rollbackSlot(slot.id, 'unmount');
    if (!this.#tryPrepareSurfaces(slot, variant.renderMode, meta.id)) {
      // 新方案的上下文拿不到（如无 WebGL2）：按旧方案重建 body 层，并让宠物以原方案重新绑定躯体与管线
      // （旧画布已随分配回收，不重绑就会画到已销毁的画布上），宠物原地继续生活
      this.#prepareSurfaces(slot, oldMode);
      const current = pet.activeVariant;
      const w = slot.world;
      if (current !== undefined && w) await this.#breaker.callAsync(slot.id, 'setVariant', () => pet.setVariant?.(current, w), false);
      this.#error({ code: 'ERR_SURFACE_UNAVAILABLE', recoverable: true, slotId: slot.id, petId: meta.id, message: `variant ${variantId} needs ${variant.renderMode}, which is unavailable` });
      return;
    }
    const world = slot.world;
    if (!world) return;
    const r = await this.#breaker.callAsync(slot.id, 'setVariant', () => pet.setVariant?.(variantId, world), false);
    if (r === FAULT) {
      this.#prepareSurfaces(slot, oldMode);
      this.#error({ code: 'ERR_PET_LOAD_FAILED', recoverable: true, slotId: slot.id, petId: meta.id, message: `variant ${variantId} failed` });
      return;
    }
    this.#events.emit('variantChange', { slotId: slot.id, petId: meta.id, variant: variantId });
  }

  async #dropSlot(slot: Slot, emit: boolean): Promise<void> {
    const rt = this.#rt;
    const pet = slot.pet;
    const petId = slot.meta?.id ?? '';
    if (rt) rt.sandbox.rollbackSlot(slot.id, 'unmount');
    if (pet && slot.status === 'live') {
      await this.#flushSlot(slot);
      await this.#breaker.callAsync(slot.id, 'unmount', () => pet.unmount(), false);
    }
    this.#hideBubble(slot);
    slot.generation++;
    slot.pet = null;
    slot.world = null;
    slot.status = 'empty';
    this.#releaseSurfaces(slot);
    this.#slots.delete(slot.id);
    if (emit && pet) this.#events.emit('petRemoved', { slotId: slot.id, petId });
  }

  // ———————————————————— 熔断（蓝图 7.3） ————————————————————

  #onFault(slotId: string, op: string, err: unknown, counted: boolean): void {
    this.#record({ level: 'fault', code: `pet.${op}`, detail: `${slotId}: ${describeError(err)}` });
    // 当帧回滚该槽位租约，保护宿主 DOM
    if (counted) this.#rt?.sandbox.rollbackSlot(slotId, 'fault-circuit');
  }

  #trip(slotId: string): void {
    const slot = this.#slots.get(slotId);
    const rt = this.#rt;
    if (!slot || !rt) return;
    const pet = slot.pet;
    const meta = slot.meta;
    const anchor = { x: slot.state.x, y: slot.state.y };
    slot.generation++;
    slot.status = 'tripped';
    slot.pet = null;
    slot.world = null;
    rt.sandbox.rollbackSlot(slotId, 'fault-circuit');
    this.#releaseSurfaces(slot);
    if (pet) {
      // 卸载失败不再计数（已跳闸）；异步拒绝同样吞掉
      void this.#breaker.callAsync(slotId, 'unmount', () => pet.unmount(), false);
    }
    const petId = meta?.id ?? '';
    this.#trips.set(petId, (this.#trips.get(petId) ?? 0) + 1);
    this.#error({ code: 'ERR_PET_RUNTIME_FAULT', recoverable: (this.#trips.get(petId) ?? 0) <= RESUMMON_MAX_TRIPS, slotId, petId, message: `${petId} tripped the circuit breaker` });
    rt.stage.showBubble(
      { slotId, anchorX: anchor.x, anchorY: anchor.y, text: this.#i18n.t('fault.resting'), theme: this.#theme(), durationMs: FAULT_BUBBLE_MS },
      this.#peerAnchors(slot),
    );
  }

  #resummonable(): Slot[] {
    return [...this.#slots.values()].filter((s) => s.status === 'tripped' && s.input !== null && (this.#trips.get(s.meta?.id ?? '') ?? 0) <= RESUMMON_MAX_TRIPS);
  }

  #resummon(slot: Slot): void {
    const input = slot.input;
    if (!input || slot.status !== 'tripped') return;
    this.#rt?.stage.hideBubble(slot.id);
    void enqueue(slot, () => this.#load(slot, input)).catch(() => undefined);
  }

  // ———————————————————— 舞台回调与帧管线（蓝图 1.4） ————————————————————

  #hooks(): StageHooks {
    return {
      preemptAtPoint: (x, y) => this.#rt?.sandbox.preemptAtPoint(x, y) ?? false,
      hitTestSlots: (x, y) => this.#hitTest(x, y),
      hitTestTrail: (x, y) => this.#hitTrail(x, y),
      onInteraction: (slotId, event) => this.#onInteraction(slotId, event),
      onMenuRequest: (req) => this.#openMenu(req.slotId, req.x, req.y, req.via),
      onFrame: (frame) => this.#onFrame(frame),
      onViewportChange: (vp) => this.#onViewport(vp),
      onLifecycle: (ev) => this.#onLifecycle(ev),
      onDiagnostic: (entry) => this.#record(entry),
      onHotkey: (action) => this.#onHotkey(action),
    };
  }

  #steppable(slot: Slot): boolean {
    return slot.live && this.#visible && !this.#paused && this.#primary && !this.#appHidden();
  }

  /**
   * 按槽位叠放逆序（后加入者在上）做绘制包围盒 + hitTest，O(槽位数)。用绘制包围盒而不是碰撞盒粗筛：
   * 高出头顶的回形针、甩开的丝带也看得见，点上去就该有反应；hitTest 自己按轮廓逐像素判
   */
  #hitTest(x: number, y: number): string | null {
    if (!this.#visible || !this.#primary || this.#appHidden()) return null;
    const slots = [...this.#slots.values()].reverse();
    for (const slot of slots) {
      const pet = slot.pet;
      if (!slot.live || !pet) continue;
      const b = this.#breaker.call(slot.id, 'getPaintBounds', () => pet.getPaintBounds());
      if (b === FAULT || b === null) continue;
      if (x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) continue;
      const hit = this.#breaker.call(slot.id, 'hitTest', () => pet.hitTest(x, y));
      if (hit === true) return slot.id;
    }
    return null;
  }

  /** 走动中的宠物，AIM_LAG_MS 内到过这一点的。站着不动的不算：它身边的网页，右键该出浏览器自己的菜单 */
  #hitTrail(x: number, y: number): string | null {
    if (!this.#visible || !this.#primary || this.#appHidden()) return null;
    for (const slot of [...this.#slots.values()].reverse()) {
      const now = slot.bounds;
      if (!slot.live || !now) continue;
      const recent = slot.trail.filter((p) => this.#frameNow - p.t <= AIM_LAG_MS);
      if (!recent.some(({ b }) => Math.hypot(b.x + b.width / 2 - now.x - now.width / 2, b.y + b.height - now.y - now.height) > AIM_MOVED_PX)) continue;
      if (!recent.some(({ b }) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height)) continue;
      // 躲到卡片后面去了：经过的是卡片后面，谁也没看见它，那儿的右键还是网页的
      if (this.#breaker.call(slot.id, 'isBehindAt', () => slot.pet?.isBehindAt?.(x, y) ?? false) === false) return slot.id;
    }
    return null;
  }

  #onInteraction(slotId: string, event: StageInteractionEvent): void {
    const slot = this.#slots.get(slotId);
    if (!slot?.live) return;
    if (event.type === 'grabStart') slot.dragged = true;
    if (event.type === 'throwRelease') slot.dragged = false;
    if (slot.interactions.length >= INTERACTION_QUEUE_CAP) slot.interactions.shift();
    slot.interactions.push(event);
    slot.addressedAt = this.#frameNow;
    this.#applyTier(slot);
    const pet = slot.pet;
    const meta = slot.meta;
    if (pet && meta) this.#events.emit('interaction', { slotId, petId: meta.id, event });
  }

  /**
   * “叫过来”是在宠物旁边的菜单里点的，点的那一下指针就在它身边：接下来几秒里指针挪到别处停下，就是在那儿等它，跟过去
   */
  #followCall(snap: PageSnapshot, now: number): void {
    const call = this.#calling;
    if (!call) return;
    const slot = this.#slots.get(call.slotId);
    if (!slot?.live || slot.dragged || now > call.until) {
      this.#calling = null;
      return;
    }
    const { pointer, idleMs } = snap.signals;
    if (!pointer.insideViewport || idleMs < CALL_REST_MS || Math.hypot(pointer.x - call.x, pointer.y - call.y) < CALL_MOVED_PX) return;
    this.#calling = { ...call, x: pointer.x, y: pointer.y };
    this.command(slot, { type: 'goToPoint', x: pointer.x, y: pointer.y });
  }

  #onFrame(frame: StageFrame): void {
    const rt = this.#rt;
    if (!rt) return;
    this.#frameNow = frame.nowMs;
    this.#fps.tick(frame.nowMs);
    // 第 2 步：滚动树增量同步，取与本帧对齐的快照
    const snap = rt.perception.beginFrame(frame.nowMs);
    this.#snapshot = snap;
    // 第 3 步：模态与可见区同步
    const modalKey = `${String(snap.viewport.modalActive)}:${String(snap.viewport.modalMinZIndex)}`;
    if (modalKey !== this.#modalKey) {
      this.#modalKey = modalKey;
      rt.stage.setModalYield(snap.viewport.modalActive, snap.viewport.modalMinZIndex);
      // 蓝图 3.4：模态出现时收起气泡（租约由各槽位的 yieldModal 裁决收紧释放）
      if (snap.viewport.modalActive) for (const s of this.#slots.values()) this.#hideBubble(s);
    }
    this.#refreshViewportFromSnapshot(snap);
    this.#syncAudio(false);
    this.#syncPresence(rt);
    this.#syncAppLike(snap, frame.nowMs);
    this.#followCall(snap, frame.nowMs);
    // 第 4 步：到期槽位隔离步进
    for (const due of frame.dueSlots) {
      const slot = this.#slots.get(due.slotId);
      if (slot) this.#stepSlot(slot, due.dt, snap);
    }
    // 第 5 步：浮层与节流落盘
    this.#expireBubbles(frame.nowMs);
    this.#followBubbles(rt);
    if (frame.nowMs - this.#lastFlush >= FLUSH_INTERVAL_MS) {
      this.#lastFlush = frame.nowMs;
      void this.#flushAll();
    }
  }

  #stepSlot(slot: Slot, rawDt: number, snap: PageSnapshot): void {
    const rt = this.#rt;
    const pet = slot.pet;
    const world = slot.world;
    if (!rt || !pet || !world || !this.#steppable(slot)) return;
    const vp = rt.stage.viewport;
    // 先算本帧安全裁决（蓝图 7.2）
    const verdict = computeVerdict({ snapshot: snap, reducedMotion: vp.reducedMotion, pageVisible: vp.pageVisible, dragged: slot.dragged }, slot.verdict);
    slot.verdict = verdict;
    slot.compliance.observe(verdict.mode, this.#frameNow);
    this.#applyRestriction(slot);
    // 分发手势
    while (slot.interactions.length > 0) {
      const ev = slot.interactions.shift();
      if (!ev) break;
      if (this.#breaker.call(slot.id, 'onInteraction', () => pet.onInteraction(ev, world)) === FAULT) return;
      if (!slot.live) return;
    }
    // 步进
    if (this.#breaker.call(slot.id, 'update', () => pet.update(clampDt(rawDt), world)) === FAULT) return;
    if (!slot.live) return;
    // 合规检查与隐私面纱
    const b = this.#breaker.call(slot.id, 'getBounds', () => pet.getBounds?.() ?? null);
    if (b === FAULT) return;
    slot.bounds = b;
    if (b) slot.trail.push({ t: this.#frameNow, b });
    while (slot.trail[0] && this.#frameNow - slot.trail[0].t > AIM_LAG_MS) slot.trail.shift();
    // 气泡尾巴对准头：宠物报得出头在哪，就让已弹出的气泡横向跟着头挪（转身、倾身时头会换位置），
    // 按时间常数缓动，走路时头的起伏不会把气泡晃来晃去。纵向平时按弹出时相对脚下的偏移；
    // 头往上顶（跳起欢呼）时气泡当帧让开，免得头钻进气泡，落回来再缓缓回到原位
    if (slot.bubbleAnchor !== null && pet.getBubbleAnchor) {
      const head = this.#breaker.call(slot.id, 'getBubbleAnchor', () => pet.getBubbleAnchor?.() ?? null);
      if (head === FAULT) return;
      if (head) {
        const k = 1 - Math.exp(-clampDt(rawDt) / BUBBLE_FOLLOW_TAU_S);
        slot.bubbleOffset = { x: slot.bubbleOffset.x + (head.x - slot.state.x - slot.bubbleOffset.x) * k, y: slot.bubbleOffset.y };
        const lift = Math.min(0, head.y - (slot.state.y + slot.bubbleOffset.y));
        slot.bubbleLift = lift < slot.bubbleLift ? lift : slot.bubbleLift + (lift - slot.bubbleLift) * k;
      }
    }
    const violating = slot.compliance.violates(this.#frameNow, b, verdict.avoidRects);
    if (violating !== slot.violating) {
      slot.violating = violating;
      this.#record({ level: violating ? 'warn' : 'info', code: violating ? 'safety.veil.on' : 'safety.veil.off', detail: `${slot.id}: ${verdict.mode}` });
      this.#applyRestriction(slot);
    }
    this.#applyVeil(slot);
    this.#maybeShowHint(slot);
  }

  #applyRestriction(slot: Slot): void {
    const rt = this.#rt;
    if (!rt) return;
    const verdict = slot.verdict;
    const restricted = (verdict !== null && !verdict.allowDomEffects) || slot.violating || this.#appHidden();
    if (restricted === slot.restricted) return;
    slot.restricted = restricted;
    rt.sandbox.restrictSlot(slot.id, restricted, RESTRICT_REASON[verdict?.mode ?? 'normal']);
  }

  #applyVeil(slot: Slot): void {
    const rt = this.#rt;
    if (!rt || !slot.surfaces) return;
    const veil = this.#appHidden() ? 0 : slot.violating ? PRIVACY_VEIL_OPACITY : 1;
    if (veil === slot.appliedVeil) return;
    slot.appliedVeil = veil;
    rt.stage.setSlotVeil(slot.id, veil);
  }

  #applyTier(slot: Slot): void {
    const rt = this.#rt;
    if (!rt || !slot.surfaces) return;
    const tier: FrameTier = slot.dragged ? 'active' : this.#paused || this.#appHidden() || !this.#primary ? 'sleep' : slot.requestedTier;
    if (tier === slot.appliedTier) return;
    slot.appliedTier = tier;
    rt.stage.setSlotFrameRate(slot.id, tier);
  }

  #onViewport(vp: StageViewportInfo): void {
    const prevVisible = this.#pageVisible;
    this.#pageVisible = vp.pageVisible;
    this.#rebuildViewport(vp);
    if (prevVisible !== vp.pageVisible) this.#syncAudio(true);
    for (const slot of this.#slots.values()) {
      const pet = slot.pet;
      if (slot.live && pet?.onResize) this.#breaker.call(slot.id, 'onResize', () => pet.onResize?.(this.viewport()));
    }
  }

  #onLifecycle(ev: Parameters<StageHooks['onLifecycle']>[0]): void {
    const rt = this.#rt;
    if (!rt) return;
    switch (ev) {
      case 'hidden':
      case 'pagehide':
        if (ev === 'pagehide') this.#writeRelay(rt);
        this.#pageVisible = false;
        rt.sandbox.rollbackAll('hidden');
        this.#syncPerception();
        this.#fps.reset();
        void this.#flushAll();
        break;
      case 'visible':
      case 'pageshow':
        this.#pageVisible = true;
        this.#syncPerception();
        this.#fps.reset();
        break;
      case 'beforeprint':
        rt.sandbox.rollbackAll('hidden');
        break;
      case 'afterprint':
        break;
    }
    this.#syncAudio(true);
  }

  #onHotkey(action: 'toggleVisible' | 'openMenu'): void {
    if (action === 'toggleVisible') {
      this.setVisible(!this.#visible);
      return;
    }
    const slot = [...this.#slots.values()].find((s) => s.live) ?? null;
    const vp = this.#rt?.stage.viewport;
    const x = slot ? slot.state.x : (vp?.width ?? 0) / 2;
    const y = slot ? slot.state.y : (vp?.height ?? 0) / 2;
    this.#openMenu(slot?.id ?? null, x, y, 'keyboard');
  }

  #syncAudio(force: boolean): void {
    const rt = this.#rt;
    if (!rt) return;
    const signals = {
      muted: this.#effectiveMuted(),
      pageVisible: this.#pageVisible,
      reducedMotion: rt.stage.viewport.reducedMotion,
      mediaPlaying: this.#snapshot?.signals.activeMediaPlaying ?? false,
    };
    const key = `${String(signals.muted)}${String(signals.pageVisible)}${String(signals.reducedMotion)}${String(signals.mediaPlaying)}`;
    if (!force && key === this.#audioKey) return;
    this.#audioKey = key;
    rt.audio.setSignals(signals);
  }

  #syncPresence(rt: Runtime): void {
    if (this.#rt !== rt) return;
    const primary = rt.presence?.isPrimaryActive ?? true;
    if (primary === this.#primary) {
      // 移交没有成行（接收方中途关闭等）而主权又回到本页：走出去的宠物原路走回
      if (primary && !this.#roamingOut && this.#pendingEnter === null && [...this.#slots.values()].some((s) => s.roamedOut)) this.#applyEnters();
      return;
    }
    this.#primary = primary;
    this.#record({ level: 'info', code: 'presence', detail: primary ? 'primary' : 'elsewhere' });
    this.#events.emit('presence', { primary });
    if (!primary) {
      rt.sandbox.rollbackAll('hidden');
      this.#pick?.abort();
      this.#pick = null;
      for (const s of this.#slots.values()) this.#hideBubble(s);
    }
    this.#syncPerception();
    for (const s of this.#slots.values()) {
      this.#applyPark(s);
      this.#applyTier(s);
    }
    if (primary) this.#applyEnters();
  }

  /** 感知只在“页面可见、主权在本页、访客未暂停感知”时运行 */
  #syncPerception(): void {
    const rt = this.#rt;
    if (!rt) return;
    if (this.#pageVisible && this.#primary && !this.#privacy.pausePerception) rt.perception.resume();
    else rt.perception.pause();
  }

  // ———————————————————— 跨标签页漫游（蓝图 6.2） ————————————————————

  #subscribePresence(rt: Runtime, presence: PresenceAdapter): void {
    this.#presenceOff.push(
      // 推迟一个微任务：后端在拿到主权的同一调用里紧接着交付交接包，先收下再决定怎么入场
      presence.onPrimaryChange(() => {
        queueMicrotask(() => {
          this.#syncPresence(rt);
        });
      }),
      presence.onTransferOut((edge) => this.#roamOut(rt, edge)),
      presence.onTransferIn((bundle) => {
        if (this.#rt !== rt) return;
        this.#queueEnter(bundle);
      }),
    );
  }

  #takeRelay(): RoamingHandoffBundle | null {
    try {
      return this.#modules.sessionRelay?.take() ?? null;
    } catch (err) {
      this.#record({ level: 'warn', code: 'presence.relay', detail: describeError(err) });
      return null;
    }
  }

  #queueEnter(bundle: RoamingHandoffBundle): void {
    this.#pendingEnter = bundle;
    if (this.#primary) {
      queueMicrotask(() => {
        if (this.#primary) this.#applyEnters();
      });
    }
  }

  /** 接力里有这只宠物的一条就立刻交给它，返回剩下的（交完了是 null） */
  #enterNow(slotId: string, bundle: RoamingHandoffBundle): RoamingHandoffBundle | null {
    const slot = this.#slots.get(slotId);
    if (!slot?.live || !slot.meta) return bundle;
    const h = assignEnters(bundle, [{ slotId, petId: slot.meta.id, roamedOut: null }]).get(slotId);
    if (!h) return bundle;
    this.#enter(slot, h);
    const slots = bundle.slots.filter((x) => x !== h);
    return slots.length > 0 ? { ...bundle, slots } : null;
  }

  #enter(slot: Slot, h: RoamingSlotHandoff): void {
    const ok = this.command(slot, { type: 'roamEnter', handoff: h });
    this.#record({ level: 'info', code: 'presence.enter', detail: `${slot.id}: ${h.enterEdge}${ok ? '' : ' (respawn)'}` });
  }

  /** 拿到主权后：交接包按 petId 交给各槽位；自己走出过边缘却没收到记录的槽位原路走回 */
  #applyEnters(): void {
    const bundle = this.#pendingEnter;
    this.#pendingEnter = null;
    const live = [...this.#slots.values()].filter((s) => s.live && s.meta);
    const plan = assignEnters(
      bundle,
      live.map((s) => ({ slotId: s.id, petId: s.meta?.id ?? '', roamedOut: s.roamedOut })),
    );
    for (const slot of live) {
      slot.roamedOut = null;
      const h = plan.get(slot.id);
      if (h) this.#enter(slot, h);
    }
  }

  #boundsOf(slot: Slot): Rect2D | null {
    const pet = slot.pet;
    if (!slot.live || !pet) return null;
    const b = this.#breaker.call(slot.id, 'getBounds', () => pet.getBounds?.() ?? pet.getPaintBounds());
    return b === FAULT ? null : b;
  }

  #handoffOf(slot: Slot, enterEdge: Edge, yRatio: number): RoamingSlotHandoff | null {
    const pet = slot.pet;
    const meta = slot.meta;
    if (!slot.live || !pet || !meta) return null;
    const inspect = pet.getInspectState ? this.#breaker.call(slot.id, 'getInspectState', () => pet.getInspectState?.() ?? null) : null;
    const drives = inspect === FAULT ? undefined : inspect?.drives;
    return {
      petId: meta.id,
      enterEdge,
      yRatio,
      vxSign: enterEdge === 'left' ? 1 : -1,
      ...(drives ? { liveDrives: drives } : {}),
      expression: slot.state.expression,
    };
  }

  /**
   * 移交离场：每只宠物经 roamExit 走出 edge 一侧；全部离开或等满 2.5s 后组装交接包。
   * 页面不可见、已隐藏或暂停时没有观众，跳过走路直接打包。
   */
  async #roamOut(rt: Runtime, edge: Edge): Promise<RoamingHandoffBundle | null> {
    if (this.#rt !== rt) return null;
    const slots = [...this.#slots.values()].filter((s) => s.live && s.meta);
    if (slots.length === 0) return null;
    const vp = rt.stage.viewport;
    const watched = this.#pageVisible && this.#visible && !this.#paused && this.#primary && !this.#appHidden();
    this.#pick?.abort();
    this.#pick = null;
    rt.stage.closeMenu();
    const walking: Slot[] = [];
    for (const slot of slots) {
      this.#hideBubble(slot);
      slot.roamedOut = { edge, yRatio: yRatioOf(slot.state.y, vp.height) };
      if (watched && this.command(slot, { type: 'roamExit', edge })) walking.push(slot);
    }
    this.#record({ level: 'info', code: 'presence.exit', detail: `${String(slots.length)} → ${edge}` });
    this.#roamingOut = true;
    try {
      for (let i = 0; i < ROAM_EXIT_MAX_MS / ROAM_EXIT_POLL_MS; i++) {
        if (this.#rt !== rt || walking.every((s) => isOffscreen(this.#boundsOf(s), rt.stage.viewport.width))) break;
        await new Promise((r) => setTimeout(r, ROAM_EXIT_POLL_MS));
      }
    } finally {
      this.#roamingOut = false;
    }
    if (this.#rt !== rt) return null;
    const left = walking.filter((s) => isOffscreen(this.#boundsOf(s), rt.stage.viewport.width)).length;
    this.#record({ level: 'info', code: 'presence.left', detail: `${String(left)}/${String(slots.length)}` });
    const enterEdge = oppositeEdge(edge);
    const out = slots.flatMap((s) => this.#handoffOf(s, enterEdge, s.roamedOut?.yRatio ?? 0.5) ?? []);
    return out.length > 0 ? { emittedAt: Date.now(), slots: out } : null;
  }

  /** 同标签页整页跳转：主权页在 pagehide 时把各宠物的位置写成接力记录，从同侧边缘续接 */
  #writeRelay(rt: Runtime): void {
    const relay = this.#modules.sessionRelay;
    if (!relay || !rt.presence || !this.#primary) return;
    const vp = rt.stage.viewport;
    const out = [...this.#slots.values()].flatMap((s) => this.#handoffOf(s, s.state.x < vp.width / 2 ? 'left' : 'right', yRatioOf(s.state.y, vp.height)) ?? []);
    if (out.length === 0) return;
    try {
      relay.write({ emittedAt: Date.now(), slots: out });
    } catch (err) {
      this.#record({ level: 'warn', code: 'presence.relay', detail: describeError(err) });
    }
  }

  #applyPark(slot: Slot): void {
    const rt = this.#rt;
    if (!rt || !slot.surfaces) return;
    const parked = !this.#primary;
    if (parked === slot.parked) return;
    slot.parked = parked;
    rt.stage.setSlotParked(slot.id, parked);
  }

  #syncAppLike(snap: PageSnapshot, now: number): void {
    if (this.#config.appPages === 'normal') return;
    const raw = snap.signals.appLike;
    if (raw !== this.#appLikeRaw) {
      this.#appLikeRaw = raw;
      this.#appLikeSince = now;
    }
    if (raw === this.#appLike || now - this.#appLikeSince < APP_LIKE_HYSTERESIS_MS) return;
    this.#appLike = raw;
    this.#record({ level: 'info', code: 'page.appLike', detail: `${String(raw)} (${this.#config.appPages})` });
    for (const s of this.#slots.values()) {
      this.#applyRestriction(s);
      this.#applyVeil(s);
      this.#applyTier(s);
    }
  }

  #appHidden(): boolean {
    return this.#config.appPages === 'hide' && this.#appLike;
  }

  // ———————————————————— WorldHost ————————————————————

  #rebuildViewport(vp: StageViewportInfo): void {
    this.#viewport = {
      width: vp.width,
      height: vp.height,
      dpr: vp.dpr,
      scale: this.#scale,
      visible: vp.visible,
      pinchScale: vp.pinchScale,
      reducedMotion: vp.reducedMotion,
      touch: vp.touch,
      theme: this.#snapshot?.viewport.theme ?? 'light',
      modalActive: this.#snapshot?.viewport.modalActive ?? false,
    };
  }

  #refreshViewportFromSnapshot(snap: PageSnapshot): void {
    const v = this.#viewport;
    if (v && (v.theme !== snap.viewport.theme || v.modalActive !== snap.viewport.modalActive)) {
      this.#viewport = { ...v, theme: snap.viewport.theme, modalActive: snap.viewport.modalActive };
    }
  }

  viewport(): PetWorld['viewport'] {
    if (!this.#viewport) this.#rebuildViewport(this.#requireRt().stage.viewport);
    return this.#viewport as PetWorld['viewport'];
  }

  menuOpened(): boolean {
    return this.#menuOpened;
  }

  prefs(): PetWorld['prefs'] {
    const edgeOnly = this.#config.appPages === 'edge' && this.#appLike;
    const freq = this.#effectiveFrequency();
    return { skillFrequency: edgeOnly ? lowerFrequency(freq, 'rare') : freq, skillNameBubble: this.#visitor.skillNameBubble ?? false, edgeOnly };
  }

  now(): number {
    return this.#frameNow;
  }

  wallNow(): number {
    return Date.now();
  }

  localHour(): number {
    if (this.#config.localHour) return this.#config.localHour();
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }

  snapshot(): PageSnapshot {
    return this.#snapshot ?? this.#requireRt().perception.getSnapshot();
  }

  peersOf(slot: Slot): ReadonlyArray<PetPeerInfo> {
    const out: PetPeerInfo[] = [];
    for (const s of this.#slots.values()) {
      if (s === slot || !s.live || !s.meta) continue;
      const st = s.state;
      out.push({ slotId: s.id, petId: s.meta.id, x: st.x, y: st.y, facing: st.facing, stance: st.stance, anchorPlatformId: st.anchorPlatformId, action: st.action, expression: st.expression, bounds: s.bounds, holding: st.holding, performing: st.performing });
    }
    return out;
  }

  locale(): string {
    return this.#i18n.locale;
  }

  showBubble(slot: Slot, x: number, y: number, text: string, icon: string | undefined, durationMs: number, optional = false, prompted = false, counts = true, key?: string): void {
    const rt = this.#rt;
    if (!rt || !this.#visible) return;
    // 身子在画外：可省的不说，不然窗口边上冒出半截没有主人的气泡。访客正挑地方，也先不插嘴
    if (optional && (this.#outOfSight(slot) || this.#pick !== null)) return;
    // 宠物自己说的操作提示：就是这一页的那一次，接着招呼说，不用再隔一会儿；已经教过（或菜单都打开过了）就不说
    const ownHint = optional && key !== undefined && OWN_HINT_LINES.has(key);
    if (ownHint && this.#hintShown) return;
    if (optional && !prompted && !ownHint && this.#frameNow - slot.addressedAt > ADDRESSED_MS) {
      if (this.#frameNow - this.#lastChatterAt < CHATTER_GAP_MS) return;
      // 头一句留给招呼和操作提示：它马上要说了，别先冒一句闲话又被提示顶掉
      if (slot.hintPending && !this.#hintShown && key !== HELLO_LINE) return;
    }
    if (optional && text !== '') {
      // 两只宠物的词典里有同一句（操作提示）：一只刚说过，另一只不跟着再说一遍
      if (this.#lastSaid !== null && this.#lastSaid.slotId !== slot.id && this.#lastSaid.text === text && this.#frameNow - this.#lastSaid.at < ECHO_MS) return;
      this.#lastSaid = { slotId: slot.id, text, at: this.#frameNow };
    }
    if (optional && counts) this.#lastChatterAt = this.#frameNow;
    if (ownHint) {
      this.#hintShown = true;
      if (slot.hintPending) {
        slot.hintPending = false;
        this.#saveOnboarding(slot);
      }
    }
    slot.bubbleAnchor = { x, y };
    slot.bubbleOffset = { x: x - slot.state.x, y: y - slot.state.y };
    slot.bubbleLift = 0;
    slot.bubbleOptional = optional;
    const words = this.#bubbleKeepOff(x, y);
    slot.bubbleWords = placesKey(words);
    slot.bubbleUntil = this.#frameNow + durationMs;
    rt.stage.showBubble({ slotId: slot.id, anchorX: x, anchorY: y, text, icon, theme: this.#theme(), durationMs, keepOff: [...words, ...this.#peerBodies(slot, x, y)], optional }, this.#peerAnchors(slot));
  }

  /** 身子（头到脚）露在可见区里的不到三分之一 */
  #outOfSight(slot: Slot): boolean {
    const b = slot.bounds;
    const vis = this.#rt?.stage.viewport.visible;
    if (!b || !vis || b.width <= 0 || b.height <= 0) return false;
    const w = Math.min(b.x + b.width, vis.x + vis.width) - Math.max(b.x, vis.x);
    const h = Math.min(b.y + b.height, vis.y + vis.height) - Math.max(b.y, vis.y);
    return w < b.width / 3 || h < b.height / 3;
  }

  /**
   * 锚点上方一带的同伴身子：气泡不盖在另一只脸上。左右和头顶各让进去一点（丝带、尾巴、回形针晃来晃去，
   * 擦着边不算盖住）
   */
  #peerBodies(slot: Slot, x: number, y: number): Rect2D[] {
    const out: Rect2D[] = [];
    for (const s of this.#slots.values()) {
      const b = s === slot || !s.live ? null : s.bounds;
      if (!b) continue;
      const r = { x: b.x + b.width * 0.12, y: b.y + b.height * 0.08, width: b.width * 0.76, height: b.height * 0.92 };
      if (r.x < x + BUBBLE_REACH_X && r.x + r.width > x - BUBBLE_REACH_X && r.y < y && r.y + r.height > y - BUBBLE_REACH_Y) out.push(r);
    }
    return out;
  }

  /** 锚点上方一带的字、标题、按钮和留白区：气泡挑位置时尽量别压住它们（有外框的卡片本身不算，气泡本来就浮在卡片上） */
  #bubbleKeepOff(x: number, y: number): Rect2D[] {
    const snap = this.#snapshot;
    if (!snap) return [];
    // 整块画布的单屏应用里它就站在画布前面，气泡没有别处可去：身后那张画面不算
    const behind = (r: Rect2D): boolean => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height && snap.backdrops?.some((b) => b.x === r.x && b.y === r.y && b.width === r.width && b.height === r.height) === true;
    const near = (r: Rect2D): boolean => r.x < x + BUBBLE_REACH_X && r.x + r.width > x - BUBBLE_REACH_X && r.y < y && r.y + r.height > y - BUBBLE_REACH_Y && !behind(r);
    const out: Rect2D[] = [];
    for (const p of snap.platforms) {
      // 按钮、链接算；整张卡片做成的大链接不算（气泡浮在卡片上和浮在别的卡片上一样）
      const control = p.semantic === 'control' && p.rect.height <= BUBBLE_CONTROL_MAX_PX;
      const words = control || p.semantic === 'heading' || p.semantic === 'code' || (p.semantic === 'text' && !(p.framed ?? (p.climbLeft || p.climbRight)));
      // 透明底插图（perch=never）不是台面，但画出来的东西也不能压
      if (words || p.perch === 'never') out.push(...(p.lines ?? [p.rect]).filter(near));
    }
    for (const r of snap.bareText ?? []) if (near(r)) out.push(r);
    // 吸顶的页头盖在宠物前面，气泡却画在最上层：不让开就压住导航
    for (const o of snap.occluders) if (o.alwaysFront && near(o.rect)) out.push(o.rect);
    for (const z of snap.avoidZones) if (z.reason !== 'video' && near(z.rect)) out.push(z.rect);
    return out.slice(0, 48);
  }

  hideBubble(slot: Slot): void {
    this.#hideBubble(slot);
  }

  #hideBubble(slot: Slot): void {
    if (slot.bubbleAnchor === null) return;
    slot.bubbleAnchor = null;
    this.#rt?.stage.hideBubble(slot.id);
  }

  /** 气泡跟着宠物走：锚点按显示时的偏移挂在宠物脚下位置上（加上让头的那段），移动超过半个像素才通知舞台 */
  #followBubbles(rt: Runtime): void {
    if (!rt.stage.moveBubble) return;
    for (const s of this.#slots.values()) {
      const a = s.bubbleAnchor;
      if (a === null || !s.live) continue;
      // 说着说着走出画、被滚走：可省的跟着收起
      if (s.bubbleOptional && this.#outOfSight(s)) {
        this.#hideBubble(s);
        continue;
      }
      const x = s.state.x + s.bubbleOffset.x;
      const y = s.state.y + s.bubbleOffset.y + s.bubbleLift;
      // 可省的话：同伴走到气泡底下、网页的字滚到气泡底下也收起。必说的不管，免得跟着左右跳
      const bodies = s.bubbleOptional ? this.#peerBodies(s, x, y) : [];
      const still = Math.abs(x - a.x) + Math.abs(y - a.y) < 0.5 && bodies.length === 0;
      if (still && !s.bubbleOptional) continue;
      const words = this.#bubbleKeepOff(x, y);
      const key = placesKey(words);
      if (still && key === s.bubbleWords) continue;
      s.bubbleWords = key;
      s.bubbleAnchor = { x, y };
      rt.stage.moveBubble(s.id, x, y, [...words, ...bodies]);
    }
  }

  #expireBubbles(now: number): void {
    for (const s of this.#slots.values()) if (s.bubbleAnchor !== null && now >= s.bubbleUntil) s.bubbleAnchor = null;
  }

  #peerAnchors(slot: Slot): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    for (const s of this.#slots.values()) if (s !== slot && s.bubbleAnchor) out.push(s.bubbleAnchor);
    return out;
  }

  requestFrameRate(slot: Slot, tier: FrameTier): void {
    slot.requestedTier = tier;
    this.#applyTier(slot);
  }

  emitState(slot: Slot, patch: EmitStatePatch): void {
    const st = slot.state;
    const changed = patch.action !== st.action || patch.expression !== st.expression;
    st.action = patch.action;
    st.expression = patch.expression;
    if (patch.stance !== undefined) st.stance = patch.stance;
    if (patch.anchorPlatformId !== undefined) st.anchorPlatformId = patch.anchorPlatformId;
    if (patch.intent !== undefined) st.intent = patch.intent;
    if (patch.x !== undefined && Number.isFinite(patch.x)) st.x = patch.x;
    if (patch.y !== undefined && Number.isFinite(patch.y)) st.y = patch.y;
    if (patch.facing !== undefined) st.facing = patch.facing;
    st.holding = patch.holding ?? null;
    if (patch.safetyAck !== undefined) slot.compliance.acknowledge(patch.safetyAck);
    if (patch.skillEvent !== undefined) st.performing = patch.skillEvent.stage === 'start';
    if (patch.skillEvent !== undefined && slot.meta) this.#events.emit('skill', { slotId: slot.id, petId: slot.meta.id, skillId: patch.skillEvent.skillId, stage: patch.skillEvent.stage });
    if (changed && slot.meta) this.#events.emit('stateChange', { slotId: slot.id, petId: slot.meta.id, action: st.action, expression: st.expression });
  }

  #theme(): 'light' | 'dark' {
    return this.#snapshot?.viewport.theme ?? 'light';
  }

  // ———————————————————— 首次引导（蓝图 5.8 第三部分） ————————————————————

  async #startOnboarding(slot: Slot, meta: PetMeta): Promise<void> {
    const store = slot.storage;
    const gen = slot.generation;
    if (!store) return;
    let state: Onboarding = { hinted: false, badgeSeen: false };
    try {
      const raw = await store.getItem<Partial<Onboarding>>(ONBOARDING_KEY);
      if (raw) state = { hinted: raw.hinted === true, badgeSeen: raw.badgeSeen === true };
    } catch {
      // 读失败按首次处理：多提示一次好过永远不提示
    }
    if (slot.generation !== gen || slot.meta?.id !== meta.id) return;
    slot.hintPending = !state.hinted;
    slot.badge = !state.badgeSeen;
  }

  #saveOnboarding(slot: Slot): void {
    const store = slot.storage;
    if (!store) return;
    void store.setItem<Onboarding>(ONBOARDING_KEY, { hinted: !slot.hintPending, badgeSeen: !slot.badge }).catch(() => undefined);
  }

  #maybeShowHint(slot: Slot): void {
    // 正演着把戏（访客一来就点了一个）：看完再说
    if (!slot.hintPending || slot.state.stance !== 'grounded' || slot.state.performing || this.#outOfSight(slot)) return;
    // 一页只提示一次：多只宠物同时登场时，后来的不再各弹一个气泡把正文盖住
    if (this.#hintShown) {
      slot.hintPending = false;
      this.#saveOnboarding(slot);
      return;
    }
    // 会自己打招呼的：先让它问好、它自己接着教，不一落地就弹一条说明书
    if (this.#introducesItself(slot)) {
      slot.introSince ??= this.#frameNow;
      if (this.#frameNow - slot.introSince < OWN_INTRO_MS) return;
    }
    const b = slot.bounds;
    const x = b ? b.x + b.width / 2 : slot.state.x;
    const y = b ? b.y : slot.state.y;
    // 用手指点的没有右键可讲；窗口窄不等于用手指（半边屏幕、放大了的网页，手里还是鼠标）
    const vp = this.#rt?.stage.viewport;
    const vw = vp?.visible.width ?? Infinity;
    const narrow = vw < HINT_NARROW_PX;
    const text = this.#i18n.t(vp?.touch === true ? 'onboarding.hintTouch' : 'onboarding.hint');
    // 头顶挤满字（气泡挪到哪儿都压字）：先不说，等它站到空一点的地方
    if (crowdedAbove([...this.#bubbleKeepOff(x, y), ...this.#peerBodies(slot, x, y)], x, y, bubbleWidth(text, narrow), vw)) return;
    slot.hintPending = false;
    this.#saveOnboarding(slot);
    this.#hintShown = true;
    // 说的时候不压字；之后跟着宠物走到字上就收起（不再挪来挪去地压着正文）
    this.showBubble(slot, x, y, text, undefined, narrow ? HINT_BUBBLE_NARROW_MS : HINT_BUBBLE_MS, true, true);
  }

  #introducesItself(slot: Slot): boolean {
    const meta = slot.meta;
    const has = (key: string): boolean => Object.hasOwn(meta?.locales?.[meta.defaultLocale] ?? {}, key);
    return has(HELLO_LINE) && [...OWN_HINT_LINES].some(has);
  }

  // ———————————————————— 菜单与技能盘（蓝图 3.2、5.8） ————————————————————

  #openMenu(slotId: string | null, x: number, y: number, via: 'pointer' | 'keyboard'): void {
    const rt = this.#rt;
    if (!rt) return;
    // 主权在别的标签页时宠物不在这里：菜单只给“它在别处 / 叫它过来”与设置
    const slot = slotId === null || !this.#primary ? null : this.#slots.get(slotId) ?? null;
    // 菜单都打开了，“右键点我”就不用再说；正说着的收起来，不挡着菜单
    this.#hintShown = true;
    this.#menuOpened = true;
    for (const s of this.#slots.values()) {
      if (s.hintPending) {
        s.hintPending = false;
        this.#saveOnboarding(s);
      }
      if (s.bubbleOptional) this.#hideBubble(s);
    }
    const items: ContextMenuAction[] = buildMenu(this.#menuContext(), slot);
    rt.stage.openMenu(x, y, items, { theme: this.#theme(), via });
  }

  #menuContext(): MenuContext {
    return {
      t: (key, params) => this.#i18n.t(key, params),
      petText: (slot, key) => (slot.meta ? petTranslate(slot.meta.locales, this.#i18n.locale, slot.meta.defaultLocale, key) : null),
      petName: (slot) => this.#petName(slot),
      // 要靠鼠标指针演的，手指点的屏幕上不列：没有指针可看，点了只会对着空处演
      skills: (slot) => this.#skillsOf(slot).filter((s) => s.needsPointer !== true || this.#rt?.stage.viewport.touch !== true),
      skillStates: (slot) => {
        const pet = slot.pet;
        if (!pet?.getSkillStates) return [];
        const r = this.#breaker.call(slot.id, 'getSkillStates', () => pet.getSkillStates?.() ?? []);
        return r === FAULT ? [] : r;
      },
      allowSkills: (slot) => slot.verdict?.allowSkills ?? true,
      frequency: this.#effectiveFrequency(),
      effects: this.#effectivePolicy(),
      effectOptions: policiesWithin(this.#siteEffects),
      muted: this.#effectiveMuted(),
      skillBubble: this.#visitor.skillNameBubble ?? false,
      resummonable: this.#resummonable(),
      visible: this.#visible,
      elsewhere: !this.#primary,
      act: {
        pet: (slot) => {
          const b = slot.bounds;
          this.#onInteraction(slot.id, { type: 'pet', intensity: 1, x: b ? b.x + b.width / 2 : slot.state.x, y: b ? b.y + b.height / 2 : slot.state.y });
        },
        call: (slot) => {
          const vp = this.#rt?.stage.viewport;
          const pointer = this.#snapshot?.signals.pointer;
          const x = pointer?.insideViewport === true ? pointer.x : (vp?.width ?? 0) / 2;
          const y = pointer?.insideViewport === true ? pointer.y : (vp?.height ?? 0) / 2;
          this.command(slot, { type: 'goToPoint', x, y });
          this.#calling = { slotId: slot.id, x, y, until: this.#frameNow + CALL_FOLLOW_MS };
        },
        castSkill: (slot, skillId) => {
          void this.castUserSkill(slot, skillId, null);
        },
        rest: (slot, asleep) => {
          this.command(slot, { type: 'rest', asleep });
        },
        setVariant: (slot, id) => {
          void this.setVariant(slot.id, id);
        },
        setFrequency: (f) => this.#setVisitor({ skillFrequency: f }),
        // 点的就是现在这一档：什么都没改。不能记下来，站长给的上限会混进访客自己的设置里
        setEffects: (p) => {
          if (p !== this.#effectivePolicy()) this.#setVisitor({ domEffects: p });
        },
        setMuted: (m) => this.#setVisitor({ muted: m }),
        setSkillBubble: (on) => this.#setVisitor({ skillNameBubble: on }),
        hide: () => this.setVisible(false),
        callHere: () => {
          const ok = this.#rt?.presence?.requestPrimary() ?? false;
          this.#record({ level: 'info', code: 'presence.request', detail: ok ? 'sent' : 'refused' });
        },
        show: () => this.setVisible(true),
        exportMemory: (slot) => {
          const petId = slot.meta?.id;
          if (!petId) return;
          void this.exportMemory(petId).then((json) => this.#rt?.stage.saveFile(`pawge-${petId}-memory.json`, 'application/json', json));
        },
        importMemory: (slot) => {
          const petId = slot.meta?.id;
          const rt = this.#rt;
          if (!petId || !rt) return;
          // 必须在菜单项点击回调内同步发起文件选择（用户手势）
          void rt.stage.openFile('application/json,.json').then(async (json) => {
            if (json === null) return;
            const ok = await this.importMemory(petId, json);
            this.#notice(slot, ok ? 'memory.import.done' : 'memory.import.invalid');
          });
        },
        clearMemory: (slot) => {
          const petId = slot.meta?.id;
          if (!petId) return;
          void this.clearMemory(petId).then(() => this.#notice(slot, 'memory.cleared'));
        },
        resummon: (slot) => this.#resummon(slot),
        skillsMenuSeen: (slot) => {
          slot.badge = false;
          this.#saveOnboarding(slot);
        },
      },
    };
  }

  #notice(slot: Slot, key: 'memory.import.done' | 'memory.import.invalid' | 'memory.cleared' | 'skill.wait' | 'menu.skill.noTarget' | 'menu.skill.blocked'): void {
    const target = this.#slots.get(slot.id);
    if (!target) return;
    const b = target.bounds;
    this.showBubble(target, b ? b.x + b.width / 2 : target.state.x, b ? b.y : target.state.y, this.#i18n.t(key), undefined, 2500);
  }

  #petName(slot: Slot): string {
    const meta = slot.meta;
    if (!meta) return '';
    return petTranslate(meta.locales, this.#i18n.locale, meta.defaultLocale, 'pet.name') ?? meta.id;
  }

  #skillsOf(slot: Slot): ReadonlyArray<PetSkillMeta> {
    const pet = slot.pet;
    if (!pet?.getSkills || !slot.live) return [];
    const r = this.#breaker.call(slot.id, 'getSkills', () => pet.getSkills?.() ?? []);
    return r === FAULT ? [] : r;
  }

  /** 访客在菜单里改了一项：当场生效，再存起来 */
  #setVisitor(patch: VisitorPrefs): void {
    this.#applyVisitor({ ...this.#visitor, ...patch });
    const rt = this.#rt;
    if (!rt) return;
    const shared = this.#modules.visitorSettings;
    if (shared) void shared.save(patch).catch((err: unknown) => this.#record({ level: 'warn', code: 'visitor.save', detail: describeError(err) }));
    else void savePrefs(rt.kernelStore, this.#visitor);
  }

  #applyVisitor(settings: VisitorPrefs): void {
    this.#visitor = settings;
    this.#rt?.sandbox.setPolicy(this.#effectivePolicy());
    this.#syncAudio(true);
  }

  #effectivePolicy(): DomEffectsPolicy {
    return this.#visitor.domEffects ? stricterPolicy(this.#siteEffects, this.#visitor.domEffects) : this.#siteEffects;
  }

  #effectiveFrequency(): SkillFrequency {
    return this.#visitor.skillFrequency ?? this.#siteFrequency;
  }

  #effectiveMuted(): boolean {
    return this.#visitor.muted ?? this.#siteMuted;
  }

  // ———————————————————— 指令通道（供菜单与 PawgeDirector 使用） ————————————————————

  /** 交给宠物一条指令；返回宠物是否接受（未实现 onDirectorCommand 或出错视为不接受） */
  command(slot: Slot, cmd: PetDirectorCommand): boolean {
    if (cmd.type !== 'goToPoint' && this.#calling?.slotId === slot.id) this.#calling = null;
    const pet = slot.pet;
    const world = slot.world;
    if (!slot.live || !pet?.onDirectorCommand || !world) return false;
    slot.addressedAt = this.#frameNow;
    const r = this.#breaker.call(slot.id, 'onDirectorCommand', () => pet.onDirectorCommand?.(cmd, world) ?? false);
    return r === true;
  }

  /** 技能点播调用链（蓝图 5.8 第二部分第 3 条）：候选 -> 舞台选目标 -> castSkill 指令 */
  async castUserSkill(slot: Slot, skillId: string, target: EntityId | null): Promise<boolean> {
    const rt = this.#rt;
    const pet = slot.pet;
    if (!rt || !slot.live || !pet) return false;
    if (slot.verdict?.allowSkills === false) {
      this.#notice(slot, 'menu.skill.blocked');
      return false;
    }
    const meta = this.#skillsOf(slot).find((s) => s.id === skillId);
    if (!meta || meta.trigger === 'auto') return false;
    if (target !== null || meta.userTargeting !== true) {
      return this.command(slot, { type: 'castSkill', skillId, targetId: target ?? undefined, origin: 'user' });
    }
    const cands = this.#breaker.call(slot.id, 'getTargetCandidates', () => pet.getTargetCandidates?.(skillId) ?? []);
    if (cands === FAULT) return false;
    const snap = this.snapshot();
    const withRects = cands.flatMap((c) => {
      const p = snap.platforms.find((x) => x.id === c.id);
      if (!p) return [];
      const ok: true | { readonly reason: string } = c.ok === true ? true : { reason: (slot.meta && petTranslate(slot.meta.locales, this.#i18n.locale, slot.meta.defaultLocale, c.ok.reasonKey)) ?? this.#i18n.t('menu.skill.blocked') };
      return [{ id: c.id, rect: p.rect, ok, isFixed: p.isFixed }];
    });
    // 占了大半个窗口的框（整页外壳、一整段大版块）不给选：它把别的框都罩在里面，访客也没有空白处可点来取消。只剩它们时照给
    const vis = rt.stage.viewport.visible;
    const share = (r: Rect2D): number => {
      const w = Math.min(r.x + r.width, vis.x + vis.width) - Math.max(r.x, vis.x);
      const h = Math.min(r.y + r.height, vis.y + vis.height) - Math.max(r.y, vis.y);
      return (Math.max(0, w) * Math.max(0, h)) / Math.max(1, vis.width * vis.height);
    };
    const handy = withRects.filter((c) => share(c.rect) <= PICK_MAX_SHARE);
    const offered = handy.some((c) => c.ok === true && share(c.rect) > 0) ? handy : withRects;
    if (!withRects.some((c) => c.ok === true)) {
      this.#notice(slot, 'menu.skill.noTarget');
      return false;
    }
    this.#pick?.abort();
    const ac = new AbortController();
    this.#pick = ac;
    const gen = slot.generation;
    let picked: EntityId | null;
    try {
      picked = await rt.stage.pickTarget(offered, { timeoutMs: PICK_TARGET_TIMEOUT_MS, signal: ac.signal, hint: this.#i18n.t('menu.skill.pick'), theme: snap.viewport.theme });
    } catch (err) {
      this.#record({ level: 'warn', code: 'stage.pickTarget', detail: describeError(err) });
      picked = null;
    }
    if (this.#pick === ac) this.#pick = null;
    if (picked === null || slot.generation !== gen) return false;
    return this.command(slot, { type: 'castSkill', skillId, targetId: picked, origin: 'user' });
  }

  /** 供 PawgeDirector：按 slotId 取槽位，缺省为第一个健康槽位 */
  slotFor(slotId: string | undefined): Slot | null {
    if (slotId !== undefined) {
      const s = this.#slots.get(slotId);
      return s?.live === true ? s : null;
    }
    return [...this.#slots.values()].find((s) => s.live) ?? null;
  }

  liveSlots(): Slot[] {
    return [...this.#slots.values()].filter((s) => s.live);
  }

  skillsOf(slot: Slot): ReadonlyArray<PetSkillMeta> {
    return this.#skillsOf(slot);
  }

  /** 由选择器或元素即时登记 EntityId（PawgeDirector.goToElement / castSkill target / emitCue） */
  registerTarget(target: string | Element): EntityId | null {
    const rt = this.#rt;
    if (!rt) return null;
    let el: Element | null;
    if (typeof target === 'string') {
      try {
        el = rt.stage.proxyHostElement.ownerDocument.querySelector(target);
      } catch {
        el = null;
      }
    } else {
      el = target;
    }
    if (!el) return null;
    const id = rt.perception.registerDynamicElement(el);
    // 本帧快照里还没有这个新登记的节点：换成感知补测后的快照，宠物随后校验目标时才认得它（蓝图 7.4 goToElement）
    if (id !== null) this.#snapshot = rt.perception.getSnapshot();
    return id;
  }

  translateForSlot(slot: Slot, textOrKey: string): string {
    const meta = slot.meta;
    return (meta && petLine(meta.locales, this.#i18n.locale, meta.defaultLocale, textOrKey)) ?? textOrKey;
  }

  announce(text: string): void {
    this.#rt?.stage.announce(text);
  }

  // ———————————————————— 记忆 ————————————————————

  #storeById(petId: string): ScopedStorage | null {
    const known = this.#stores.get(petId);
    if (known) return known;
    const rt = this.#rt;
    if (!rt || !PET_ID_PATTERN.test(petId) || petId === KERNEL_STORAGE_ID) return null;
    const meta = this.#metas.get(petId);
    const store = rt.storage.scoped(petId, meta?.schemaVersion ?? 1, null);
    this.#stores.set(petId, store);
    return store;
  }

  async clearMemory(petId?: string): Promise<void> {
    const ids = petId === undefined ? [...new Set([...this.#stores.keys()])] : [petId];
    for (const id of ids) {
      const store = this.#storeById(id);
      if (!store) continue;
      await store.clear();
      for (const slot of this.#slots.values()) {
        const pet = slot.pet;
        if (slot.live && pet && slot.meta?.id === id) {
          this.#breaker.call(slot.id, 'onResetMemory', () => pet.onResetMemory?.());
          slot.hintPending = false;
          slot.badge = false;
        }
      }
    }
  }

  async exportMemory(petId: string): Promise<string> {
    const store = this.#storeById(petId);
    if (!store) throw this.#fail({ code: 'ERR_MEMORY_IMPORT_INVALID', recoverable: true, petId, message: 'unknown pet or not mounted' }, false);
    return store.exportBundle();
  }

  async importMemory(petId: string, bundleJson: string): Promise<boolean> {
    const store = this.#storeById(petId);
    // 从这里起，在场的那只不再落盘：它记得的是旧的，会把刚导入的盖掉。重新装入后恢复
    const present = [...this.#slots.values()].filter((s) => s.live && s.meta?.id === petId);
    for (const slot of present) slot.holdFlush = true;
    let ok: boolean;
    try {
      ok = store !== null && (await store.importBundle(bundleJson));
    } catch {
      ok = false;
    }
    if (!ok) {
      for (const slot of present) slot.holdFlush = false;
      this.#error({ code: 'ERR_MEMORY_IMPORT_INVALID', recoverable: true, petId, message: 'memory bundle rejected' });
      return false;
    }
    // 已在场的该宠物按 7.1 事务重新装入，读入新记忆
    for (const slot of [...this.#slots.values()]) {
      const input = slot.input;
      if (slot.live && slot.meta?.id === petId && input) await enqueue(slot, () => this.#load(slot, input)).catch(() => undefined);
    }
    return true;
  }

  async #flushSlot(slot: Slot): Promise<void> {
    if (slot.holdFlush) return;
    for (const h of [...slot.flushHandlers]) await this.#breaker.callAsync(slot.id, 'onFlush', () => h());
  }

  async #flushAll(): Promise<void> {
    for (const slot of [...this.#slots.values()]) if (slot.live) await this.#flushSlot(slot);
  }

  // ———————————————————— 诊断与状态 ————————————————————

  #record(entry: DiagnosticEntry): void {
    this.#diag.push(entry);
  }

  #error(e: PawgeError): void {
    this.#record({ level: e.code === 'ERR_PET_RUNTIME_FAULT' ? 'fault' : 'warn', code: e.code, detail: e.message });
    this.#events.emit('error', e);
  }

  /** 构造失败对象；emit 为 true 时同时发 error 事件 */
  #fail(e: PawgeError, emit = true): PawgeFailure {
    const f = new PawgeFailure(e);
    if (emit) this.#error(f.toJSON());
    return f;
  }

  getDiagnostics(): PawgeDiagnostics {
    const rt = this.#rt;
    const stats = rt?.perception.getStats();
    let tier: PawgeDiagnostics['fpsTier'] = 'sleep';
    if (!rt || !this.#pageVisible || !this.#visible) tier = 'hidden';
    else {
      for (const s of this.#slots.values()) {
        if (s.appliedTier === 'active') tier = 'active';
        else if (s.appliedTier === 'idle' && tier !== 'active') tier = 'idle';
      }
    }
    return {
      fpsTier: tier,
      measuredFps: this.#fps.fps,
      perceptionScanMsP50: stats?.scanMsP50 ?? 0,
      perceptionScanMsP95: stats?.scanMsP95 ?? 0,
      platformCount: stats?.platformCount ?? 0,
      activeDomLeases: rt?.sandbox.activeLeaseCount ?? 0,
      presencePrimary: this.#primary,
      recentEvents: this.#diag.snapshot(),
    };
  }

  getStatus(): ReturnType<PawgeInstance['getStatus']> {
    return {
      mounted: this.#rt !== null,
      paused: this.#paused,
      visible: this.#visible,
      appHidden: this.#appHidden(),
      muted: this.#effectiveMuted(),
      domEffects: this.#effectivePolicy(),
      presencePrimary: this.#primary,
      slots: [...this.#slots.values()].map((s) => {
        const variants = s.pet?.variants ?? [];
        return {
          slotId: s.id,
          petId: s.meta?.id ?? '',
          healthy: s.live,
          // 还没走过第一步，不知道在哪儿：不算在画面里。从不报位置的宠物没法判断，当作在
          onScreen: s.live && (s.bounds !== null || !s.pet?.getBounds) && !this.#outOfSight(s),
          action: s.state.action,
          expression: s.state.expression,
          skills: this.#skillsOf(s),
          variant: s.pet?.activeVariant ?? variants[0]?.id ?? 'default',
          variants: variants.map((v) => v.id),
        };
      }),
    };
  }
}

/** 组装根入口：以注入的底座实现与已解析配置创建内核实例（尚未挂载） */
export function createPawgeKernel(modules: PawgeRuntimeModules, config: KernelConfig): PawgeKernel {
  return new PawgeKernel(modules, config);
}
