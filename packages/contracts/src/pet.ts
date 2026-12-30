/** 顶层宠物模块与世界上下文契约（蓝图 2.1）。 */
import type { EffectTier } from './modular.js';
import type { PageSnapshot } from './perception.js';
import type { RoamingSlotHandoff } from './presence.js';
import type { EntityId, Rect2D } from './primitives.js';
import type { SafetyMode, SafetyVerdict } from './safety.js';
import type { SlotDomSandbox } from './sandbox.js';
import type { StageInteractionEvent } from './stage.js';
import type { ScopedStorage } from './storage.js';
import type { SkillFrequency } from './skills.js';
import type { SlotSurfaces } from './surface.js';

export interface PetSkillMeta {
  readonly id: string;
  readonly nameKey: string;
  readonly descKey?: string | undefined;
  readonly cooldownSec?: number | undefined;
  /** 该技能用到的最高效果等级（第 5.2 节）；菜单据此在 domEffects 受限时标注“简化表现” */
  readonly maxTier: EffectTier;
  /** 触发方式（第 5.8 节）：'auto' 仅自主、'user' 仅用户点选、'both' 两者皆可 */
  readonly trigger: 'auto' | 'user' | 'both';
  /** 招牌技能：双击宠物时点播它（每只宠物至多一个） */
  readonly signature?: boolean | undefined;
  /** 用户点选时是否进入选目标模式（第 5.8 节）；false 表示宠物自行挑选最合适目标 */
  readonly userTargeting?: boolean | undefined;
  /** 要有鼠标指针才演得成（如把指针当小虫抓）：触屏上菜单里不列；站点仍可带目标点播 */
  readonly needsPointer?: boolean | undefined;
  /** 用于菜单与技能盘的图标名（取自宠物 locales 之外的内置图标集或宠物自绘） */
  readonly icon?: string | undefined;
}

export interface PetMeta {
  readonly id: string; // ^[a-z0-9]+(-[a-z0-9]+)*$
  readonly version: string;
  /** 宠物所依据的契约主版本；内核只加载主版本一致的宠物，否则发 ERR_PET_INCOMPATIBLE（第 7.8 节） */
  readonly apiVersion: number;
  readonly schemaVersion: number; // 持久化记忆 Schema 版本（整数 >= 1）
  readonly renderMode: 'canvas2d' | 'webgl2'; // 默认方案的渲染载体，必须等于默认 variant 的 renderMode（第 2.4 节）
  readonly defaultLocale: string;
  readonly locales?: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined;
  readonly previewUrl?: string | undefined;
}

/**
 * 宠物名片：列出宠物的地方（扩展小窗、官网、Studio）只看它，不加载宠物本体。每个官方宠物包在 `./card` 子路径给出一份，
 * @pawge/sdk/cards 收齐全部，加一只宠物时这些地方都不用改。
 */
export interface PetCard {
  readonly id: string;
  /** 与宠物词典里的 pet.name 一致 */
  readonly name: Readonly<Record<'zh' | 'en', string>>;
  /** 一句话介绍 */
  readonly line: Readonly<Record<'zh' | 'en', string>>;
  /** 记忆版本与美术方案，与宠物本体一致：不加载宠物也能读写它的记忆、列出它的方案 */
  readonly schemaVersion: number;
  readonly variants: ReadonlyArray<{ readonly id: string; readonly name: Readonly<Record<'zh' | 'en', string>> }>;
  readonly defaultVariant: string;
}

export type PetStance = 'grounded' | 'climbing' | 'airborne' | 'dragged' | 'sleeping';

export interface PetPeerInfo {
  readonly slotId: string;
  readonly petId: string;
  readonly x: number;
  readonly y: number;
  readonly facing: -1 | 1;
  readonly stance: PetStance;
  readonly anchorPlatformId: EntityId | null;
  readonly action: string;
  readonly expression: string;
  readonly bounds: Rect2D | null;
  /** 访客点名的技能正在哪块台面上演、或正要去哪块演：那儿挤不下两只的话由同伴先让开 */
  readonly holding?: EntityId | null | undefined;
  /** 正在半空、正往上爬，要落在哪块台面的哪一点上：同伴这时候不往那儿走、不往那儿落 */
  readonly landing?: { readonly platformId: EntityId; readonly x: number } | null | undefined;
  /** 正在演一个技能（自己起意的、访客点的都算）：同伴这时候先别动 */
  readonly performing?: boolean | undefined;
}

export type PetDirectorCommand =
  | { readonly type: 'goToPlatform'; readonly targetId: EntityId }
  | { readonly type: 'goToPoint'; readonly x: number; readonly y: number }
  | { readonly type: 'castSkill'; readonly skillId?: string | undefined; readonly targetId?: EntityId | undefined; readonly origin: 'auto' | 'user' }
  | { readonly type: 'say'; readonly textOrKey: string; readonly durationMs?: number | undefined; readonly expression?: string | undefined }
  | { readonly type: 'hostCue'; readonly cueId: string; readonly targetId: EntityId | null }
  /** 菜单“睡觉 / 叫醒”（第 3.2 节）：宠物以 emitState({ stance }) 反映结果 */
  | { readonly type: 'rest'; readonly asleep: boolean }
  | { readonly type: 'roamExit'; readonly edge: 'left' | 'right'; readonly targetExitYRatio?: number | undefined }
  | { readonly type: 'roamEnter'; readonly handoff: RoamingSlotHandoff };

export interface PetInspectState {
  readonly action: string;
  readonly expression: string;
  readonly stance: PetStance;
  readonly position: { readonly x: number; readonly y: number; readonly facing: -1 | 1 };
  readonly intent?: string | undefined;
  readonly activeRoutine?: ReadonlyArray<string> | undefined;
  readonly activeSkill?: { readonly id: string; readonly stage: string } | null | undefined;
  readonly drives?: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number } | undefined;
  readonly stimuli?: { readonly arousal: number; readonly annoyance: number; readonly warmth: number } | undefined;
  readonly scheduleFactor?: number | undefined;
  readonly intentScores?: ReadonlyArray<{ readonly id: string; readonly score: number }> | undefined;
}

export type SynthSoundPreset = 'step' | 'hop' | 'land' | 'pop' | 'chirp' | 'purr' | 'rustle' | 'tongue' | 'stamp';

export interface AudioBus {
  readonly muted: boolean;
  readonly effectiveSilent: boolean; // muted || 页面隐藏 || 宿主音视频播放中 || reducedMotion
  playPreset(preset: SynthSoundPreset, opts?: { readonly volume?: number | undefined; readonly pitch?: number | undefined; readonly brightness?: number | undefined }): void; // 配方与音色见第 6.3 节
  playTone(freqHz: number, durationMs: number, opts?: { readonly type?: OscillatorType | undefined; readonly volume?: number | undefined }): void;
}

export interface PetWorld {
  readonly slotId: string;
  readonly surfaces: SlotSurfaces;
  /**
   * 内核指定的起始美术方案（第 11.5 节）：首选方案所需的绘制上下文拿不到（如无 WebGL2）时，
   * 内核改选一套 2D 方案并按它分配画布；有 `variants` 的宠物在 `mount` 时必须按它装配躯体。缺省即用宠物自己的当前方案。
   */
  readonly variant?: string | undefined;
  readonly viewport: {
    readonly width: number;
    readonly height: number;
    readonly dpr: number;
    readonly scale: number;
    /** 可见区域：visualViewport 相对布局视口的矩形与缩放倍率（未缩放时等于 {0, 0, width, height} 与 1） */
    readonly visible: Rect2D;
    readonly pinchScale: number;
    readonly reducedMotion: boolean;
    /** 主要靠手指点（手机、平板）：没有右键可讲 */
    readonly touch?: boolean | undefined;
    readonly theme: 'light' | 'dark';
    readonly modalActive: boolean;
  };
  readonly clock: {
    /** 这一页打开以后过了多久（毫秒，单调递增），每次打开网页从头算起：只用来量时长 */
    now(): number;
    localHour(): number;
    /** 现在是什么时候（Unix 毫秒）：跨页面、跨天的事（上回什么时候来过）拿它记。旧内核没有，用 Date.now() 顶上 */
    wallNow?(): number;
  };
  /** 访客偏好的生效值（站长默认值叠加访客菜单覆盖，第 5.8 节第四部分）；每帧可能变化 */
  readonly prefs: {
    readonly skillFrequency: SkillFrequency;
    /** 起手时是否在头顶显示技能名气泡（默认不显示，菜单“设置”可打开） */
    readonly skillNameBubble: boolean;
    /** 应用型页面且站长选了 appPages: 'edge'（第 4.4 节）：只在视口边缘栖息、低频活动 */
    readonly edgeOnly: boolean;
  };
  /** 访客在这一页打开过菜单：“右键点我”这类话不用再教 */
  readonly menuOpened?: boolean | undefined;
  /** 访客这会儿正开着它的菜单，或正替它挑演把戏的地方：在原地等着，自己起的念头先不动身。旧内核、说不出菜单开没开的浮层没有这一项 */
  readonly choosing?: boolean | undefined;
  /** 内核安全裁决（隐私禁区、弹窗、拖拽等不可绕过状态），每帧更新；见第 7.2 节 */
  readonly safety: SafetyVerdict;
  getSnapshot(): PageSnapshot;
  getPeers(): ReadonlyArray<PetPeerInfo>;
  readonly domSandbox: SlotDomSandbox; // 仅限操作与回滚当前槽位自身的租约
  readonly storage: ScopedStorage;
  readonly audio: AudioBus;
  readonly bubble: {
    show(anchorX: number, anchorY: number, opts: {
      readonly key?: string | undefined;
      readonly text?: string | undefined;
      readonly icon?: string | undefined;
      readonly durationMs?: number | undefined;
      /** 键文案的插值参数（如 `{verb}`） */
      readonly params?: Readonly<Record<string, string | number>> | undefined;
      /** 可有可无的闲话：挪到哪儿都会压住正文时就不显示（引导与站长让它说的话不要设） */
      readonly optional?: boolean | undefined;
      /**
       * 访客自己打开了才有的提示（技能名）、推掉访客点播时的回话：不受“一页隔一会儿才说一句”的限制，也不占那一句。
       * 不设 optional 的回话头顶不方便也照说，宠物被滚出窗口就收起
       */
      readonly asked?: boolean | undefined;
    }): void;
    hide(): void;
  };
  readonly i18n: {
    t(key: string, params?: Readonly<Record<string, string | number>>): string;
    getLocale(): string;
  };
  onFlush(handler: () => Promise<void> | void): () => void;
  requestFrameRate(mode: 'active' | 'idle' | 'sleep'): void;
  emitState(patch: {
    readonly action: string;
    readonly expression: string;
    readonly stance?: PetStance | undefined;
    readonly anchorPlatformId?: EntityId | null | undefined;
    readonly intent?: string | undefined;
    readonly x?: number | undefined;
    readonly y?: number | undefined;
    readonly facing?: -1 | 1 | undefined;
    /** 见 PetPeerInfo.holding；缺省为没有 */
    readonly holding?: EntityId | null | undefined;
    /** 见 PetPeerInfo.landing；缺省为没有 */
    readonly landing?: PetPeerInfo['landing'];
    /** 宠物确认已进入的安全模式（第 7.2 节）；完全自治宠物靠它通过合规检查 */
    readonly safetyAck?: SafetyMode | undefined;
    /** 技能生命周期（实施计划 G13）：内核据此发出 PawgeEventMap['skill'] 事件（第 7.4 节） */
    readonly skillEvent?: { readonly skillId: string; readonly stage: 'start' | 'complete' | 'aborted' } | undefined;
  }): void;
}

export interface PetModule {
  readonly meta: PetMeta;
  preload?(): Promise<void>;
  migrateMemory?(raw: unknown, fromSchemaVersion: number): unknown;
  mount(world: PetWorld): Promise<void> | void;
  update(dt: number, world: PetWorld): void; // dt 单位秒，内核硬钳制 <= 1/15 s（与最低帧率档 sleep 15fps 一致，第 8.3 节）
  onResize?(viewport: PetWorld['viewport']): void;
  onInteraction(event: StageInteractionEvent, world: PetWorld): void;
  onDirectorCommand?(cmd: PetDirectorCommand, world: PetWorld): boolean;
  getSkills?(): ReadonlyArray<PetSkillMeta>;
  /** 技能盘所需的实时状态（第 5.8 节）；createModularPet 由 SkillRunner 的就绪表生成 */
  getSkillStates?(): ReadonlyArray<{
    readonly id: string;
    readonly ready: boolean;
    readonly cooldownRemainingSec: number;
    readonly degradedTo: EffectTier | 'pose' | null; // 当前环境下会降级到的等级，null 表示完整表现
    readonly disabledReasonKey: string | null;
  }>;
  /** 选目标模式的候选表（第 5.8 节）：内核拿到后交给 StageController.pickTarget，选中后以 castSkill 指令回传 */
  getTargetCandidates?(skillId: string): ReadonlyArray<{ readonly id: EntityId; readonly ok: true | { readonly reasonKey: string } }>;
  onResetMemory?(): void;
  /**
   * 主权回到本页，而记忆在别处变过（别的标签页养过它，清零、导入过）：从 world.storage 重读，换掉手里旧的。
   * 不实现的话，本页下一次落盘会拿旧的盖掉较新的
   */
  onMemoryChanged?(world: PetWorld): void | Promise<void>;
  getInspectState?(): PetInspectState;
  /** 命中检测须同时覆盖躯体与技能前景道具（createModularPet 自动合并 SkillRenderLayer.hitTestProp） */
  hitTest(x: number, y: number): boolean;
  /** 这一点是不是在一张正挡着它的卡片上（可选；它躲在卡片后面偷看，或者正往那儿跳）：是的话，那儿的右键归网页，哪怕它刚从那儿经过 */
  isBehindAt?(x: number, y: number): boolean;
  getBounds?(): Rect2D | null;
  /**
   * 气泡尾巴该指向哪（视口坐标，通常是头顶）。可选；给了的话，内核会让已经弹出的气泡横向跟着头走
   * （宠物转身、倾身、换姿态时头会挪位置），没给就按弹出时相对脚下的偏移平移
   */
  getBubbleAnchor?(): { readonly x: number; readonly y: number } | null;
  /** 绘制包围盒（可大于碰撞盒：丝带、尾巴、施法外扩），用于 body 层画布定位与扩缩 */
  getPaintBounds(): Rect2D | null;
  /** 可选美术方案（第 2.4 节）；缺省视为只有一套方案，renderMode 取 meta.renderMode */
  readonly variants?: ReadonlyArray<{ readonly id: string; readonly nameKey: string; readonly renderMode: 'canvas2d' | 'webgl2' }> | undefined;
  readonly activeVariant?: string | undefined;
  /** 在内核已按新 renderMode 准备好 body 层之后调用（第 7.1 节）；只换躯体与渲染管线，不动大脑与记忆 */
  setVariant?(variantId: string, world: PetWorld): Promise<void> | void;
  unmount(): Promise<void> | void;
}
