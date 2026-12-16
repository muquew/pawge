import type { PawgeRuntimeModules, PresenceAdapter } from '@pawge/contracts';
import { createSynthAudio } from '@pawge/audio';
import { createDomSandbox } from '@pawge/dom-sandbox';
import { createPerception } from '@pawge/perception';
import { createStage } from '@pawge/stage';
import { createStorage, createStorageBackend, createWebPresence, takeSessionRelay, writeSessionRelay } from '@pawge/storage';

export interface DefaultModulesOptions {
  /** 调试模式：DOM 沙箱每次释放后自检零残留，问题记入诊断（蓝图 5.5 第 8 条） */
  readonly debug?: boolean | undefined;
}

/**
 * 官方默认底座（蓝图 1.5）：舞台、感知、DOM 沙箱、存储与漫游、合成音频五域的正式实现。
 * 每次挂载由内核按顺序调用各工厂；存储与漫游共享同一命名空间，roaming 模式下只有主权页写宠物状态（第 6.1 第 3 条）。
 * 函数体内才触碰浏览器全局，模块顶层 SSR 安全。
 */
export function createDefaultModules(opts: DefaultModulesOptions = {}): PawgeRuntimeModules {
  let namespace: string | null = null;
  let presence: PresenceAdapter | null = null;
  return {
    createStage: (o) => createStage(o),
    createPerception: (deps) => createPerception(deps),
    createDomSandbox: (deps) => createDomSandbox({ resolver: deps.resolver, proxyHost: deps.proxyHost, selfCheck: opts.debug === true }),
    createStorageBackend(preference, ns) {
      namespace = ns;
      return createStorageBackend(preference, ns);
    },
    // 内核先建存储、后建漫游：闭包在写入时再读主权状态
    createStorage: (backend) => createStorage(backend, { canWriteState: () => presence?.isPrimaryActive ?? true }),
    createPresence(mode) {
      presence = createWebPresence(mode, { namespace });
      return presence;
    },
    sessionRelay: {
      write: (bundle) => writeSessionRelay(bundle),
      take: () => takeSessionRelay(),
    },
    createAudio: () => createSynthAudio(),
  };
}
