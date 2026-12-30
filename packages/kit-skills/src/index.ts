/**
 * @pawge/kit-skills：模块化宠物的粘合层与技能运行时（蓝图 2.2、5.2、5.6–5.8、8.5）。
 * 宠物作者用 createModularPet 把躯体、运动、大脑、渲染管线与技能组装成标准 PetModule；
 * 材质反应表、降级阶梯、频率与静默时机由这里统一裁决，宠物不可改。
 */
export { createModularPet, ModularPet, SAFETY_POSE, PLAN_INTERVAL_SEC, PLAN_TIMEOUT_MS, SKILL_INTERRUPT_PRIORITY, THROWN_DIZZY_SPEED, THROWN_DIZZY_LINE, PRIVACY_COVER_LINE, ROAM_LEAVE_LINE, HINT_FIRST_LINE, HINT_FIRST_TOUCH_LINE, HINT_AFTER_HELLO_SEC } from './modular.js';
export { SkillRunner, USER_QUEUE_TIMEOUT_SEC, MARKER_FALLBACK_SEC, ABORT_SETTLE_LIMIT_SEC, SHRUG_SEC, AUTO_AFTER_USER_SEC, FIRST_AUTO_SEC, REACTION_SCORE, REACTION_AFTER_AUTO_SEC, AUTO_RETRY_SEC, type CastOutcome, type CastRequest, type SkillLifecycle, type SkillRunnerOptions } from './runner.js';
export { MATERIAL_RESPONSES, FALLBACK_VERBS, ANCHORED_VERBS, MEDIA_LIFT_MAX_AREA, responseFor, verbAllowed, skillCanTarget, platformBusy, type VerbContext, type VerbRejection } from './materials.js';
export { tierRank, minTier, policyCap, VERB_TIER, verbCapOn, targetCap, environmentCap, allowedTierFor, degradedTo, type TierInput } from './tier.js';
export { QUIET_AFTER_SCROLL_MS, QUIET_POINTER_PX, quietReason, minAutoIntervalSec, minReactionIntervalSec, type QuietReason } from './quiet.js';
export { DecalPool, DECAL_POOL_LIMIT } from './decals.js';
export { KIT_SKILL_LOCALES, withKitLocales } from './locales.js';
export { resolvePose, resolveExpression } from './pose.js';
export * from './effects/index.js';
export { pickTarget } from './target.js';
export { rectInside, sceneAround, standsIn } from './scene.js';
export { goToStand, paceTo, readAround, standsNear, type StandChoice } from './stand.js';
export { bubbleAnchor } from './bubble.js';
export { ReaderWatch, readingSpot, isReading, isWritten, inPlainSight, sectionEnd, READ_SECTION_MIN_MS, READ_FLING_PX_PER_SEC, READER_AWAY_GAP_MS, type ReaderState } from './reader.js';
