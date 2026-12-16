/** 组装根注入给微内核的底座实现工厂（蓝图 1.5）。 */
import type { DiagnosticEntry } from './primitives.js';
import type { ElementRegistrar, ElementResolver, LeaseGeometryView, PerceptionController } from './perception.js';
import type { AudioBus } from './pet.js';
import type { PresenceAdapter, RoamingHandoffBundle } from './presence.js';
import type { DomSandboxController } from './sandbox.js';
import type { StageChromeProvider, StageController, StageHooks } from './stage.js';
import type { ScopedStorage, StorageBackend } from './storage.js';

/** 组装根注入给 core 的底座实现；core 只认这些接口，不 import 任何实现包 */
export interface PawgeRuntimeModules {
  createStage(opts: { readonly zIndex: number; readonly shadowMode: 'closed' | 'open'; readonly styleNonce: string | null; readonly chrome: StageChromeProvider; readonly hooks: StageHooks; readonly hotkeys: { readonly toggleVisible: string | null; readonly openMenu: string | null } | null }): StageController;
  createPerception(deps: { readonly registrar: ElementRegistrar; readonly leases: LeaseGeometryView; readonly onDiagnostic: (entry: DiagnosticEntry) => void }): PerceptionController;
  createDomSandbox(deps: { readonly resolver: ElementResolver; readonly proxyHost: HTMLElement }): DomSandboxController;
  /**
   * 按偏好创建物理存储后端（第 6.1 节）：'auto' 依次尝试 IndexedDB、localStorage、内存；namespace 为键前缀附加段。
   * 返回后端的 kind 与偏好不符（含 'auto' 落到内存）时，内核发 ERR_STORAGE_FALLBACK。扩展组装根返回扩展存储后端。
   */
  createStorageBackend(preference: 'auto' | 'indexeddb' | 'localstorage' | 'memory', namespace: string | null): StorageBackend;
  createStorage(backend: StorageBackend): {
    scoped(petId: string, schemaVersion: number, migrate: ((raw: unknown, from: number) => unknown) | null): ScopedStorage;
  };
  createPresence(mode: 'roaming' | 'independent'): PresenceAdapter | null; // independent 时返回 null
  /**
   * 同一标签页整页跳转的接力（第 6.2 节）：pagehide 时写入、挂载时读取一次（读后即删、10s 过期）。
   * 可选：缺省时宠物在新页面重新出生。扩展组装根可提供自己的实现。
   */
  readonly sessionRelay?: {
    write(bundle: RoamingHandoffBundle): boolean;
    take(): RoamingHandoffBundle | null;
  } | undefined;
  createAudio(): {
    busFor(slotId: string): AudioBus;
    setSignals(s: { readonly muted: boolean; readonly pageVisible: boolean; readonly reducedMotion: boolean; readonly mediaPlaying: boolean }): void;
    dispose(): Promise<void>;
  };
}
