/** 对外 SDK、宿主协同、事件与诊断（蓝图 7.4）。 */
import type { PetModule, PetSkillMeta } from './pet.js';
import type { DomEffectsPolicy } from './sandbox.js';
import type { SkillFrequency } from './skills.js';
import type { StageChromeProvider, StageInteractionEvent } from './stage.js';

export type PetInput = PetModule | (() => Promise<PetModule>);

export type PawgeErrorCode =
  | 'ERR_IFRAME_SKIPPED'
  | 'ERR_PET_LOAD_FAILED'
  | 'ERR_PET_INCOMPATIBLE'
  | 'ERR_STAGE_CONFLICT'
  | 'ERR_PET_RUNTIME_FAULT'
  | 'ERR_SURFACE_UNAVAILABLE'
  | 'ERR_DOM_LEASE_DENIED'
  | 'ERR_STORAGE_FALLBACK'
  | 'ERR_SLOT_LIMIT'          // 已达 maxPets：addPet 以此拒绝，不挤掉已有宠物
  | 'ERR_MEMORY_IMPORT_INVALID';

export interface PawgeError {
  readonly code: PawgeErrorCode;
  readonly recoverable: boolean;
  readonly slotId?: string | undefined;
  readonly petId?: string | undefined;
  readonly message: string;
}

export interface PawgeEventMap {
  readonly ready: { readonly slotIds: ReadonlyArray<string> };
  readonly petLoaded: { readonly slotId: string; readonly petId: string };
  readonly petRemoved: { readonly slotId: string; readonly petId: string };
  readonly interaction: { readonly slotId: string; readonly petId: string; readonly event: StageInteractionEvent };
  readonly skill: { readonly slotId: string; readonly petId: string; readonly skillId: string; readonly stage: 'start' | 'complete' | 'aborted' };
  readonly stateChange: { readonly slotId: string; readonly petId: string; readonly action: string; readonly expression: string };
  readonly variantChange: { readonly slotId: string; readonly petId: string; readonly variant: string };
  readonly presence: { readonly primary: boolean };
  readonly error: PawgeError;
}

export interface PawgeDiagnostics {
  readonly fpsTier: 'active' | 'idle' | 'sleep' | 'hidden';
  readonly measuredFps: number;
  readonly perceptionScanMsP50: number;
  readonly perceptionScanMsP95: number;
  readonly platformCount: number;
  readonly activeDomLeases: number;
  readonly presencePrimary: boolean;
  readonly recentEvents: ReadonlyArray<{ readonly ts: number; readonly level: 'info' | 'warn' | 'fault'; readonly code: string; readonly detail: string }>;
}

export interface PawgeOptions {
  readonly pet?: PetInput | undefined;
  readonly pets?: ReadonlyArray<PetInput> | undefined;
  /** 同屏宠物上限，默认 4，站长可调高；不设硬上限，超过 8 只时诊断给出性能告警；达到上限后 `addPet` 以 `ERR_SLOT_LIMIT` 拒绝，不挤掉已有宠物。页面级打扰配额与宠物数量无关，宠物再多也不会更频繁地触碰页面 */
  readonly maxPets?: number | undefined;
  /** 应用型页面（第 4.4 节）的处理方式，SDK 默认 'normal'；扩展固定按 'hide' 起步，用户可按站点放开 */
  readonly appPages?: 'normal' | 'edge' | 'hide' | undefined;
  readonly locale?: string | undefined; // 默认取 navigator.language，按 7.5 节回退链匹配
  /** 覆盖底座词典（熔断提示、菜单项、选目标提示等，第 7.5 节）：语言 -> 键 -> 文案 */
  readonly messages?: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined;
  readonly scale?: number | undefined; // 0.5 - 2.0，默认 1.0
  readonly zIndex?: number | undefined; // 默认 2147483000
  readonly shadowMode?: 'closed' | 'open' | undefined; // 默认 'closed'；'open' 仅供调试与自动化测试
  readonly styleNonce?: string | undefined; // 极端不支持 adoptedStyleSheets 环境下的 CSP nonce 回退
  readonly allowIframe?: boolean | undefined; // 默认 false，防止误注入第三方子 iframe
  readonly domEffects?: DomEffectsPolicy | undefined; // 默认 'full'
  readonly presenceMode?: 'roaming' | 'independent' | undefined; // 默认 'roaming'（第 6.2 节）
  readonly skillFrequency?: SkillFrequency | undefined; // 默认 'normal'（第 5.8 节）
  readonly hotkeys?: { readonly toggleVisible?: string | undefined; readonly openMenu?: string | undefined } | false | undefined; // 默认 false（第 3.5 节）
  readonly muted?: boolean | undefined; // 默认 true：站点默认静音，需站长显式开启或用户在菜单中开启
  readonly storage?: 'auto' | 'indexeddb' | 'localstorage' | 'memory' | undefined;
  readonly storageNamespace?: string | undefined; // 键前缀附加段，用于同源多站点隔离记忆（第 6.1 节）
  readonly chrome?: Partial<StageChromeProvider> | false | undefined;
  /** disabledDomains 只在扩展与多域共用一份 SDK 配置的站群中有意义：匹配当前 location.hostname 时不挂载 */
  readonly privacy?: { readonly pausePerception?: boolean | undefined; readonly disabledDomains?: ReadonlyArray<string> | undefined } | undefined;
  readonly debug?: boolean | undefined;
}

export interface PawgeDirector {
  /** 支持传入选择器或动态新渲染尚未入快照的 DOM 节点：内核验证非隐藏/非敏感后即时登记 EntityId 并执行单节点几何补测 */
  goToElement(selectorOrEl: string | Element, opts?: { readonly slotId?: string | undefined }): boolean;
  /** 站长编排的施放按用户点播（origin: 'user'）处理：不受频率与静默时机限制，仍受冷却、配额与安全约束 */
  castSkill(skillId?: string, opts?: { readonly slotId?: string | undefined; readonly target?: string | Element | undefined }): boolean;
  say(textOrKey: string, opts?: { readonly slotId?: string | undefined; readonly durationMs?: number | undefined; readonly expression?: string | undefined; readonly announce?: boolean | undefined }): void;
  emitCue(cueId: string, target?: string | Element): void;
}

export interface PawgeInstance {
  readonly director: PawgeDirector;
  mount(): Promise<void>;
  unmount(): Promise<void>;
  loadPet(pet: PetInput, slotId?: string): Promise<string>;
  addPet(pet: PetInput): Promise<string>;
  removePet(slotId: string): Promise<void>;
  pause(): void;
  resume(): void;
  setVisible(visible: boolean): void;
  setMuted(muted: boolean): void;
  setLocale(locale: string): Promise<void>;
  setScale(scale: number): void;
  setDomEffects(policy: DomEffectsPolicy): void;
  setSkillFrequency(freq: SkillFrequency): void;
  setVariant(slotId: string, variantId: string): Promise<void>; // 切换美术方案（第 2.4 节）
  updatePrivacy(partial: NonNullable<PawgeOptions['privacy']>): void;
  clearMemory(petId?: string): Promise<void>;
  exportMemory(petId: string): Promise<string>;
  importMemory(petId: string, bundleJson: string): Promise<boolean>;
  getDiagnostics(): PawgeDiagnostics; // 零 console 污染的生产级环形诊断快照（上限 50 条）
  getStatus(): {
    readonly mounted: boolean;
    readonly paused: boolean;
    readonly visible: boolean;
    /** 应用型页面上按 `appPages: 'hide'` 藏起来了（第 4.4 节） */
    readonly appHidden: boolean;
    readonly muted: boolean;
    readonly domEffects: DomEffectsPolicy;
    readonly presencePrimary: boolean;
    readonly slots: ReadonlyArray<{
      readonly slotId: string;
      readonly petId: string;
      readonly healthy: boolean;
      /** 身子至少有三分之一在画面里：还没加载好、走到画外、在画外等着能站的地方时为 false */
      readonly onScreen: boolean;
      readonly action: string;
      readonly expression: string;
      readonly skills: ReadonlyArray<PetSkillMeta>;
      readonly variant: string;
      readonly variants: ReadonlyArray<string>;
    }>;
  };
  on<K extends keyof PawgeEventMap>(event: K, handler: (payload: PawgeEventMap[K]) => void): () => void;
}
