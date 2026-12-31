/**
 * @pawge/vocab —— 与 @pawge/contracts 联合类型一一对应的运行时常量（蓝图 1.3 禁令 5，实施计划 G7）。
 * 只含数据，不含行为；任何包都可以依赖它。
 */
import type {
  ActionPose,
  ContactMarker,
  CoreExpression,
  CorePose,
  DomEffectsPolicy,
  EffectTier,
  FxSessionDenial,
  InteractionVerb,
  PawgeErrorCode,
  PetStance,
  PlatformMaterial,
  PlatformSemantic,
  RollbackReason,
  SafetyMode,
  SkillFrequency,
  StageInteractionEvent,
  SurfaceLayer,
  SynthSoundPreset,
} from '@pawge/contracts';
import { allOf } from './complete.js';

/** 契约主版本（蓝图 7.8 第 3 条）：内核只加载 meta.apiVersion 与之相同的宠物 */
export const API_VERSION = 1 as const;

/** 舞台宿主元素标签名（蓝图 3.1），感知层据此跳过自身 */
export const STAGE_HOST_TAG = 'pawge-stage-host' as const;
/** 文字租约共享高亮名（蓝图 5.3） */
export const HIDDEN_HIGHLIGHT_NAME = 'pawge-hidden' as const;
/** 宠物借网页元素做动作时播的动画，id 都以它开头：感知层据此分得出哪些是网页自己播的 */
export const EFFECT_ANIMATION_PREFIX = 'pawge:' as const;
/** 舞台默认层级（蓝图 7.4） */
export const DEFAULT_STAGE_Z_INDEX = 2147483000 as const;

// —— 角色词表（蓝图 2.4）——
export const CORE_POSES: readonly CorePose[] = allOf<CorePose>()([
  'idle', 'walk', 'run', 'jump', 'fall', 'land', 'climb', 'hang',
  'sit', 'lie', 'sleep', 'dragged', 'thrown', 'dizzy',
  'peek', 'coverEyes', 'turnAway', 'interrupted',
]);
export const ACTION_POSES: readonly ActionPose[] = allOf<ActionPose>()([
  'wave', 'cheer', 'stretch', 'look', 'read', 'shrug',
  'windup', 'stomp', 'press', 'push', 'pull', 'grab', 'carry', 'toss', 'catch', 'kick', 'lick',
]);
/** 站稳了、坐着、躺着才摆得出来的姿态：身子正走着、爬着、在半空时不能用（两只脚不动，身子却在平移） */
export const STILL_POSES: ReadonlySet<string> = new Set<CorePose | ActionPose>([
  'idle', 'sit', 'lie', 'sleep', 'dizzy', 'coverEyes', 'turnAway', 'interrupted',
  'wave', 'cheer', 'stretch', 'look', 'read', 'shrug',
]);
export const CORE_EXPRESSIONS: readonly CoreExpression[] = allOf<CoreExpression>()([
  'neutral', 'happy', 'joy', 'curious', 'focused', 'surprised',
  'shy', 'sleepy', 'annoyed', 'sad', 'dizzy', 'love',
]);
export const CONTACT_MARKERS: readonly ContactMarker[] = allOf<ContactMarker>()([
  'footDown', 'handHit', 'grabClose', 'release', 'tongueReach', 'tongueRetract', 'landImpact',
]);
/** 宠物私有姿态与表情的前缀（蓝图 2.4） */
export const PRIVATE_VOCAB_PREFIX = 'x-' as const;
export const PET_STANCES: readonly PetStance[] = allOf<PetStance>()(['grounded', 'climbing', 'airborne', 'dragged', 'sleeping']);

// —— 页面与互动（蓝图 4.3、5.2、5.7）——
export const PLATFORM_SEMANTICS: readonly PlatformSemantic[] = allOf<PlatformSemantic>()(['text', 'heading', 'code', 'media', 'control', 'edge']);
export const PLATFORM_MATERIALS: readonly PlatformMaterial[] = allOf<PlatformMaterial>()(['paper', 'code', 'glass', 'media', 'control', 'ground']);
export const INTERACTION_VERBS: readonly InteractionVerb[] = allOf<InteractionVerb>()(['press', 'tilt', 'bump', 'fold', 'pluck', 'lift', 'lens', 'mark']);
/** 效果等级由低到高（蓝图 5.2）；降级沿此序列反向进行 */
export const EFFECT_TIERS: readonly EffectTier[] = allOf<EffectTier>()(['overlay', 'composite', 'proxy']);
/** 效果深度策略由宽到严（蓝图 5.8 第四节：访客只能在站长允许的范围内再调低） */
export const DOM_EFFECTS_POLICIES: readonly DomEffectsPolicy[] = allOf<DomEffectsPolicy>()(['full', 'composite-only', 'overlay-only', 'off']);
export const ROLLBACK_REASONS: readonly RollbackReason[] = allOf<RollbackReason>()([
  'completed', 'ttl-expired', 'user-preempt', 'host-mutation', 'host-cancel', 'host-override',
  'modal', 'hidden', 'skill-aborted', 'policy-change', 'fault-circuit', 'unmount',
]);
export const FX_SESSION_DENIALS: readonly FxSessionDenial[] = allOf<FxSessionDenial>()(['quota', 'busy', 'policy', 'safety']);

// —— 技能频率（蓝图 5.8）——
export const SKILL_FREQUENCIES: readonly SkillFrequency[] = allOf<SkillFrequency>()(['off', 'rare', 'normal', 'lively']);
/** 单宠两次自主技能的最短间隔（秒）；off 为从不 */
export const SKILL_FREQUENCY_MIN_INTERVAL_SEC: Readonly<Record<SkillFrequency, number>> = Object.freeze({
  off: Number.POSITIVE_INFINITY,
  rare: 420,
  normal: 150,
  lively: 45,
});
/**
 * 回应访客的技能（指针停在旁边、读完一节、离开又回来）另算：同一只两次回应至少隔这么久（秒）。
 * 它自己耍的把戏不占这个间隔，不然刚自己玩过一出，访客来逗它就两分半钟不理人
 */
export const REACTION_MIN_INTERVAL_SEC: Readonly<Record<SkillFrequency, number>> = Object.freeze({
  off: Number.POSITIVE_INFINITY,
  rare: 180,
  normal: 60,
  lively: 20,
});

// —— 安全裁决（蓝图 7.2）——
/** 由高到低的优先级：多种条件同时成立时取最靠前者 */
export const SAFETY_MODE_PRIORITY: readonly SafetyMode[] = allOf<SafetyMode>()(['avertGaze', 'yieldModal', 'dragged', 'yieldInput', 'quiet', 'normal']);
/** 各模式的能力开关；skills 为 'overlay-only' 表示只允许 T0 覆盖层技能 */
export const SAFETY_MODE_CAPABILITIES: Readonly<Record<SafetyMode, { readonly skills: 'all' | 'overlay-only' | 'none'; readonly domEffects: boolean }>> = Object.freeze({
  normal: { skills: 'all', domEffects: true },
  avertGaze: { skills: 'none', domEffects: false },
  yieldModal: { skills: 'none', domEffects: false },
  dragged: { skills: 'none', domEffects: false },
  yieldInput: { skills: 'overlay-only', domEffects: false },
  quiet: { skills: 'overlay-only', domEffects: false },
});

// —— 舞台（蓝图 2.1、3.3、3.4）——
export const SURFACE_LAYERS: readonly SurfaceLayer[] = allOf<SurfaceLayer>()(['fxUnder', 'body', 'fxOver']);
export const STAGE_INTERACTION_TYPES: readonly StageInteractionEvent['type'][] = allOf<StageInteractionEvent['type']>()([
  'hoverStart', 'hoverEnd', 'tap', 'doubleTap', 'pet', 'grabStart', 'dragMove', 'throwRelease',
]);
/** 四级帧率（蓝图 3.4）：宠物只能申请前三档 */
export const FRAME_RATE_TIERS: Readonly<Record<'active' | 'idle' | 'sleep' | 'hidden', number>> = Object.freeze({ active: 60, idle: 30, sleep: 15, hidden: 0 });
/** 内核对 dt 的硬钳制（秒，蓝图 2.1）：与最低帧率档 sleep 15fps 一致 */
export const MAX_DT_SEC: number = 1 / 15;

// —— 音频（蓝图 6.3）——
export const SYNTH_SOUND_PRESETS: readonly SynthSoundPreset[] = allOf<SynthSoundPreset>()(['step', 'hop', 'land', 'pop', 'chirp', 'purr', 'rustle', 'tongue', 'stamp']);

// —— 错误码（蓝图 7.4）——
export const ERROR_CODES: readonly PawgeErrorCode[] = allOf<PawgeErrorCode>()([
  'ERR_IFRAME_SKIPPED', 'ERR_PET_LOAD_FAILED', 'ERR_PET_INCOMPATIBLE', 'ERR_STAGE_CONFLICT',
  'ERR_PET_RUNTIME_FAULT', 'ERR_SURFACE_UNAVAILABLE', 'ERR_DOM_LEASE_DENIED', 'ERR_STORAGE_FALLBACK',
  'ERR_SLOT_LIMIT', 'ERR_MEMORY_IMPORT_INVALID',
]);
