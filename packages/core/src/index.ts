/**
 * @pawge/core —— 微内核（蓝图 1.4、7.1 - 7.5）。只依赖 @pawge/contracts 与 @pawge/vocab，
 * 底座实现全部经 PawgeRuntimeModules 注入。
 */
export { createPawgeKernel, PawgeKernel, PICK_TARGET_TIMEOUT_MS } from './kernel.js';
export { PawgeFailure, KERNEL_STORAGE_ID, KERNEL_ITEM_PREFIX, PET_ID_PATTERN, PET_COUNT_WARN, type KernelConfig } from './config.js';
export { SlotCircuitBreaker, FAULT, BREAKER_WINDOW_MS, BREAKER_TRIP_COUNT, type BreakerHost, type Fault } from './breaker.js';
export { computeVerdict, activeConditions, decideMode, ComplianceTracker, SAFETY_ACK_GRACE_MS, PRIVACY_VEIL_OPACITY, SENSITIVE_MARGIN_PX, INPUT_MARGIN_PX, type SafetyInputs } from './safety.js';
export { ElementRegistry } from './registry.js';
export { EventBus } from './events.js';
export { DiagnosticsRing, DIAGNOSTICS_CAPACITY } from './diagnostics.js';
export { BASE_MESSAGES, LINE_VARIANT_SEPARATOR, MISSING_TEXT_ICON, localeChain, petLine, BaseI18n, type BaseMessageKey, type Dictionaries } from './i18n.js';
export { buildMenu, type MenuContext } from './menu.js';
export { stricterPolicy, policiesWithin, type VisitorPrefs } from './prefs.js';
