/**
 * 扩展组装根（蓝图 1.5、6.1、6.2 第 2 条、7.6）：在官方默认底座之上替换四处——
 * 存储后端换成扩展自己的 storage.local，漫游换成后台调度的跨站后端，舞台以“扩展”身份挂载（站长舞台出现时让位），
 * 访客的设置和小窗共用一份。
 * 其余（感知、DOM 沙箱、音频、默认外观）与站长 SDK 完全相同。
 */
import type { PawgeRuntimeModules, RoamingHandoffBundle, StageController } from '@pawge/contracts';
import { createDefaultModules } from '@pawge/sdk';
import { createStage } from '@pawge/stage';
import { createStorage, MemoryBackend, takeSessionRelay, writeSessionRelay } from '@pawge/storage';
import type { ExtStorageArea } from '../shared/ext-api.js';
import { ExtensionRuntimePresenceAdapter, sanitizeBundle, type PresenceLink } from './presence.js';
import { ExtensionStorageBackend } from '../shared/storage-backend.js';

export interface ExtensionModulesOptions {
  readonly storageArea: ExtStorageArea;
  readonly link: PresenceLink;
  /** 主权此刻是否在本页（后台先 grant 再加载运行时）。挂载要一会儿，用到时再问：中间可能又给了别处 */
  readonly primary: () => boolean;
  /** 随主权一起到达的交接包：经 sessionRelay.take 在宠物加载完后入场 */
  readonly enterBundle: RoamingHandoffBundle | null;
  /** 每只宠物的记忆最后是什么时候写的（没写过的不列） */
  readonly savedAt?: ReadonlyMap<string, number> | undefined;
  /** 和小窗共用的那份设置 */
  readonly visitorSettings?: PawgeRuntimeModules['visitorSettings'];
  readonly window?: Window | undefined;
}

export interface ExtensionModules extends PawgeRuntimeModules {
  /** 本次挂载创建的漫游适配器（引导脚本据此转达后台的 grant / revoke / transfer-out） */
  readonly presence: () => ExtensionRuntimePresenceAdapter | null;
  /** 本次挂载创建的舞台：站长舞台请扩展让位时同步撤下 */
  readonly stage: () => StageController | null;
}

/** 离开网页时留的小条：后来记忆又写过（到别的网页待过，或者清零、导入过），条上的内驱就过时了，只留位置 */
function freshRelay(relay: RoamingHandoffBundle | null, savedAt: ReadonlyMap<string, number> | undefined): RoamingHandoffBundle | null {
  return relay && { ...relay, slots: relay.slots.map((s) => ((savedAt?.get(s.petId) ?? 0) > relay.emittedAt ? { ...s, liveDrives: undefined } : s)) };
}

export function createExtensionModules(opts: ExtensionModulesOptions): ExtensionModules {
  const base = createDefaultModules();
  let presence: ExtensionRuntimePresenceAdapter | null = null;
  let stage: StageController | null = null;
  let enter = sanitizeBundle(opts.enterBundle);
  return {
    ...base,
    createStage(o) {
      stage = createStage(o, { window: opts.window ?? window, origin: 'extension' });
      return stage;
    },
    createStorageBackend(preference) {
      // 扩展只有一种持久后端；'memory' 偏好（一致性套件、调试）照常给内存后端
      return preference === 'memory' ? new MemoryBackend() : new ExtensionStorageBackend(opts.storageArea);
    },
    // 只有主权页写宠物状态（第 6.1 节第 3 条）
    createStorage: (backend) => createStorage(backend, { canWriteState: () => presence?.isPrimaryActive ?? true }),
    createPresence(mode) {
      if (mode === 'independent') return null;
      presence = new ExtensionRuntimePresenceAdapter(opts.link, { primary: opts.primary() });
      return presence;
    },
    sessionRelay: {
      write: (bundle) => writeSessionRelay(bundle),
      take: () => {
        const b = enter;
        enter = null;
        return b ?? freshRelay(takeSessionRelay(), opts.savedAt);
      },
    },
    visitorSettings: opts.visitorSettings,
    presence: () => presence,
    stage: () => stage,
  };
}
