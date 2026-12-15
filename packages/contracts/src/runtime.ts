/** 组装根注入给微内核的底座实现工厂（蓝图 1.5）。 */
import type { DiagnosticEntry } from './primitives.js';
import type { ElementRegistrar, ElementResolver, LeaseGeometryView, PerceptionController } from './perception.js';
import type { AudioBus } from './pet.js';
import type { PresenceAdapter } from './presence.js';
import type { DomSandboxController } from './sandbox.js';
import type { StageChromeProvider, StageController, StageHooks } from './stage.js';
import type { ScopedStorage, StorageBackend } from './storage.js';

/** 组装根注入给 core 的底座实现；core 只认这些接口，不 import 任何实现包 */
export interface PawgeRuntimeModules {
  createStage(opts: { readonly zIndex: number; readonly shadowMode: 'closed' | 'open'; readonly styleNonce: string | null; readonly chrome: StageChromeProvider; readonly hooks: StageHooks; readonly hotkeys: { readonly toggleVisible: string | null; readonly openMenu: string | null } | null }): StageController;
  createPerception(deps: { readonly registrar: ElementRegistrar; readonly leases: LeaseGeometryView; readonly onDiagnostic: (entry: DiagnosticEntry) => void }): PerceptionController;
  createDomSandbox(deps: { readonly resolver: ElementResolver; readonly proxyHost: HTMLElement }): DomSandboxController;
  createStorage(backend: StorageBackend): {
    scoped(petId: string, schemaVersion: number, migrate: ((raw: unknown, from: number) => unknown) | null): ScopedStorage;
  };
  createPresence(mode: 'roaming' | 'independent'): PresenceAdapter | null; // independent 时返回 null
  createAudio(): {
    busFor(slotId: string): AudioBus;
    setSignals(s: { readonly muted: boolean; readonly pageVisible: boolean; readonly reducedMotion: boolean; readonly mediaPlaying: boolean }): void;
    dispose(): Promise<void>;
  };
}
