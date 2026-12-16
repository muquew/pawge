import type { PawgeRuntimeModules, RoamingHandoffBundle, StorageBackend } from '@pawge/contracts';
import { MemoryStorageBackend } from './memory-storage.js';
import { FakeDomSandbox } from './fake-dom-sandbox.js';
import { FakePerception } from './fake-perception.js';
import { FakeStage } from './fake-stage.js';
import { MemoryScopedStorage } from './memory-storage.js';
import { NullPresence } from './null-presence.js';
import { createSilentAudio, type SilentAudioModule } from './silent-audio.js';

/**
 * 全替身组装：一套可被 core 直接消费的 PawgeRuntimeModules，同时暴露每个替身实例供测试检视。
 * 阶段 1 的 core 与 sdk 测试、阶段 3 之前的 createPawgeWith 都用它。
 */
export interface FakeRuntime {
  readonly modules: PawgeRuntimeModules;
  readonly stage: () => FakeStage;
  readonly perception: () => FakePerception;
  readonly sandbox: () => FakeDomSandbox;
  readonly audio: () => SilentAudioModule;
  readonly presence: () => NullPresence | null;
  readonly storages: Map<string, MemoryScopedStorage>;
  readonly backends: StorageBackend[];
  /** createStorageBackend 收到的偏好与命名空间 */
  readonly backendRequests: Array<{ readonly preference: string; readonly namespace: string | null }>;
  /** sessionRelay.write 收到的接力记录（同标签页整页跳转，第 6.2 节） */
  readonly relayWrites: RoamingHandoffBundle[];
}

export interface FakeRuntimeOptions {
  /** roaming 模式下替身漫游后端起始是否持有主权，默认 true */
  readonly primary?: boolean | undefined;
  /** 挂载时 sessionRelay.take() 交出的接力记录（只交一次）；缺省不提供 sessionRelay */
  readonly relay?: RoamingHandoffBundle | null | undefined;
}

function lazy<T>(name: string): { get(): T; set(v: T): void } {
  let value: T | undefined;
  return {
    get() {
      if (value === undefined) throw new Error(`${name} 尚未被 core 创建`);
      return value;
    },
    set(v) {
      value = v;
    },
  };
}

export function createFakeRuntime(opts: FakeRuntimeOptions = {}): FakeRuntime {
  const stage = lazy<FakeStage>('stage');
  const perception = lazy<FakePerception>('perception');
  const sandbox = lazy<FakeDomSandbox>('dom-sandbox');
  const audio = lazy<SilentAudioModule>('audio');
  let presence: NullPresence | null = null;
  const storages = new Map<string, MemoryScopedStorage>();
  const backends: StorageBackend[] = [];
  const backendRequests: FakeRuntime['backendRequests'] = [];
  const relayWrites: RoamingHandoffBundle[] = [];
  let relay = opts.relay ?? null;
  const modules: PawgeRuntimeModules = {
    createStorageBackend(preference, namespace) {
      backendRequests.push({ preference, namespace });
      return new MemoryStorageBackend();
    },
    createStage(opts) {
      const s = new FakeStage({ hooks: opts.hooks, chrome: opts.chrome, zIndex: opts.zIndex });
      stage.set(s);
      return s;
    },
    createPerception(deps) {
      const p = new FakePerception({ registrar: deps.registrar, leases: deps.leases });
      perception.set(p);
      return p;
    },
    createDomSandbox() {
      const d = new FakeDomSandbox();
      sandbox.set(d);
      return d;
    },
    createStorage(backend) {
      backends.push(backend);
      return {
        scoped(petId) {
          let s = storages.get(petId);
          if (!s) {
            s = new MemoryScopedStorage();
            storages.set(petId, s);
          }
          return s;
        },
      };
    },
    createPresence(mode) {
      presence = mode === 'roaming' ? new NullPresence(opts.primary ?? true) : null;
      return presence;
    },
    ...('relay' in opts
      ? {
          sessionRelay: {
            write(bundle: RoamingHandoffBundle): boolean {
              relayWrites.push(bundle);
              return true;
            },
            take(): RoamingHandoffBundle | null {
              const r = relay;
              relay = null;
              return r;
            },
          },
        }
      : {}),
    createAudio() {
      const a = createSilentAudio();
      audio.set(a);
      return a;
    },
  };
  return {
    modules,
    stage: () => stage.get(),
    perception: () => perception.get(),
    sandbox: () => sandbox.get(),
    audio: () => audio.get(),
    presence: () => presence,
    storages,
    backends,
    backendRequests,
    relayWrites,
  };
}
