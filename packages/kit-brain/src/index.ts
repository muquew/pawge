/**
 * @pawge/kit-brain —— 灵动大脑与生命包（蓝图 8.4）。只依赖契约；
 * 宠物包把 createLifeMind 填进 ModularPetConfig.createMind。
 */
export { LifeMind, createLifeMind, type LifeMindConfig, type LifeGesture, DEFAULT_BALANCE, BALANCE_WINDOW_SEC, DEFAULT_PAUSE_SEC, PEER_HUSH_SEC, GREET_COOLDOWN_SEC, TICK_MIN_SEC, TICK_MAX_SEC, HYSTERESIS, SOFTMAX_T, MAX_STREAK_SEC, TOLD_SLEEP_SEC, OWN_SLEEP_SEC, OWN_AWAKE_SEC, FOLLOW_AFTER_SEC, FOLLOW_NEW_PAGE_SEC, FOLLOW_SPREAD_SEC, GREET_RANGE_PX, DIZZY_SEC, WAKE_PROTECT_SEC, HELLO_AFTER_LANDING_SEC, HELLO_APART_SEC, HELLO_ROOM_SEC, WELCOME_WITHIN_SEC, LEAVE_ALONE_SEC, AFTER_REACTION_SEC, PET_LINGER_SEC, SULK_WITHIN_SEC, HARD_THROW_SPEED, HELLO_AFTER_CLEAR_SEC, PEEK_UP_POSE } from './mind.js';
export { BUILTIN_INTENTS, drowsiness, greetReach, HABIT_SCORE, triggeredSkillIntent, skillHabitIntent, type ActivityKind, type BuiltinIntentId, type IntentContext, type IntentDefinition, type SkillIntentOptions } from './intents.js';
export { BUILTIN_ROUTINES, poseBeat, type RoutineBeat, type RoutineChain, type RoutineRun } from './routines.js';
export { INITIAL_DRIVES, physicsCoupling, evolveDrives, catchUpOffline, settleAffinity, addAffinity, type Drives, type Activity, type AffinityLedger } from './drives.js';
export { STIMULI_HALF_LIFE, decayStimuli, type Stimuli } from './stimuli.js';
export { scheduleCurve, SCHEDULE_MIN, SCHEDULE_MAX, type ScheduleCurve, type ScheduleTemplate } from './schedule.js';
export { ExploreMemory, scorePlatforms, semanticAffinity } from './explore.js';
export { parseMemory, type MindMemoryV1 } from './memory.js';
export { NEUTRAL_PERSONALITY, normalizePersonality, type Personality } from './personality.js';
