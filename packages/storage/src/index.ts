/**
 * @pawge/storage：存储与漫游域（蓝图 6.1、6.2）。只依赖 @pawge/contracts。
 * - createStorageBackend / createStorage 实现 PawgeRuntimeModules 的存储两项；
 * - createWebPresence 实现网页 SDK 的 createPresence（WebLocksPresenceAdapter）；
 * - 会话接力记录供整页跳转续接。扩展后端（chrome.storage.local、ExtensionRuntimePresenceAdapter）由扩展组装根提供。
 */
export { createStorageBackend, withNamespace, IndexedDbBackend, LocalStorageBackend, MemoryBackend, type BackendEnvironment, type BackendPreference } from './backends.js';
export { createStorage, mergePayload, EnvelopeScopedStorage, KEY_PREFIX, BUNDLE_FORMAT, type MemoryBundleV1, type StorageDiagnostic, type StorageOptions } from './scoped.js';
export { payloadProblem, IMPORT_MAX_BYTES, MAX_DEPTH, MAX_STRING } from './sanitize.js';
export {
  WebLocksPresenceAdapter,
  createWebPresence,
  PRESENCE_LOCK,
  PRESENCE_CHANNEL,
  HIDE_RELEASE_MS,
  REQUEST_INTERVAL_MS,
  ACQUIRE_SETTLE_MS,
  type WebLocksPresenceOptions,
} from './presence/web-locks.js';
export { writeSessionRelay, takeSessionRelay, sanitizeSlot, SESSION_RELAY_KEY, SESSION_RELAY_TTL_MS } from './presence/session-relay.js';
