import type { PawgeInstance, PawgeOptions } from '@pawge/contracts';
import { createPawge } from './create.js';
import { withPetNames } from './declarative.js';
import { acquirePawge, applyLiveOptions, liveOptionsKey } from './shared.js';

/**
 * Svelte 封装（蓝图 7.5）：一个 action，Svelte 4 / 5 通用，不依赖 svelte 包本身。
 *
 *   <div use:pawge={{ pets: 'bookmark', onReady: (p) => ... }} />
 *
 * 挂在哪个元素上都行（元素本身不受影响）；元素卸载时归还引用。服务端渲染时 action 不执行。
 * Live options (muted, domEffects, scale, skillFrequency, locale) follow parameter updates.
 */
export interface PawgeActionParams {
  readonly options?: PawgeOptions | undefined;
  /** 官方宠物名（`bookmark`、`chameleon`、`sheepdog`）；options.pets 非空时忽略 */
  readonly pets?: ReadonlyArray<string> | string | undefined;
  readonly onReady?: ((pawge: PawgeInstance) => void) | undefined;
}

export interface PawgeActionReturn {
  update(params: PawgeActionParams): void;
  destroy(): void;
}

export function pawge(_node: Element, params: PawgeActionParams = {}): PawgeActionReturn {
  const lease = acquirePawge(withPetNames(params.options, params.pets), createPawge);
  params.onReady?.(lease.instance);
  let key = liveOptionsKey(params.options);
  return {
    update(next) {
      const k = liveOptionsKey(next.options);
      if (k === key) return;
      key = k;
      applyLiveOptions(lease.instance, next.options);
    },
    destroy: () => {
      lease.release();
    },
  };
}
