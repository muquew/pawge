import type { DomEffectsPolicy, PawgeError, PawgeErrorCode, PetInput, SkillFrequency, StageChromeProvider } from '@pawge/contracts';
import type { Dictionaries } from './i18n.js';

/**
 * 组装根（sdk / 扩展）交给内核的已解析配置：PawgeOptions 的默认值、存储后端选择与浮层合成都由组装根完成，
 * 内核只消费确定值（蓝图 1.5、7.4；实施计划 P1.3 / P1.4 的分工）。
 */
export interface KernelConfig {
  readonly pets: ReadonlyArray<PetInput>;
  readonly maxPets: number;
  readonly appPages: 'normal' | 'edge' | 'hide';
  readonly locale: string;
  readonly messages: Dictionaries;
  readonly scale: number;
  readonly zIndex: number;
  readonly shadowMode: 'closed' | 'open';
  readonly styleNonce: string | null;
  /** 站长允许的效果深度上限；访客只能在此之内调低 */
  readonly domEffects: DomEffectsPolicy;
  readonly presenceMode: 'roaming' | 'independent';
  readonly skillFrequency: SkillFrequency;
  readonly hotkeys: { readonly toggleVisible: string | null; readonly openMenu: string | null } | null;
  readonly muted: boolean;
  readonly storage: 'auto' | 'indexeddb' | 'localstorage' | 'memory';
  readonly storageNamespace: string | null;
  readonly chrome: StageChromeProvider;
  readonly privacy: { readonly pausePerception: boolean; readonly disabledDomains: ReadonlyArray<string> };
  /** 当前页面主机名（disabledDomains 匹配用）；组装根读取，内核不碰 location */
  readonly hostname: string;
  /** 当前文档是否为顶层窗口；子框架中且未开启 allowIframe 时不挂载，发 ERR_IFRAME_SKIPPED（蓝图 7.4、7.6 第 3 条） */
  readonly frame: 'top' | 'child';
  readonly allowIframe: boolean;
  readonly debug: boolean;
  /** 可注入的时钟（测试与无头环境）；默认 performance.now / 本地时间 */
  readonly now?: (() => number) | undefined;
  readonly localHour?: (() => number) | undefined;
}

/** 内核对外抛出的失败：同时作为 error 事件的载荷 */
export class PawgeFailure extends Error implements PawgeError {
  readonly code: PawgeErrorCode;
  readonly recoverable: boolean;
  readonly slotId: string | undefined;
  readonly petId: string | undefined;

  constructor(e: PawgeError) {
    super(e.message);
    this.name = 'PawgeFailure';
    this.code = e.code;
    this.recoverable = e.recoverable;
    this.slotId = e.slotId;
    this.petId = e.petId;
  }

  toJSON(): PawgeError {
    return { code: this.code, recoverable: this.recoverable, slotId: this.slotId, petId: this.petId, message: this.message };
  }
}

/** 组装根保留的存储作用域：内核把访客偏好存在这里，宠物 id 不得与之相同 */
export const KERNEL_STORAGE_ID = 'pawge';
/** 内核在宠物作用域内保留的键前缀（首次引导状态等） */
export const KERNEL_ITEM_PREFIX = 'pawge:';
/** 宠物 id 规则（蓝图 2.1） */
export const PET_ID_PATTERN: RegExp = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 超过该数量时诊断给出性能告警（蓝图 7.4 maxPets） */
export const PET_COUNT_WARN = 8;
