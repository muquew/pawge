import type { PawgeInstance, PawgeOptions } from '@pawge/contracts';
import { createPawge } from './create.js';
import { withPetNames } from './declarative.js';
import { acquirePawge } from './shared.js';

/**
 * Svelte 封装（蓝图 7.5）：一个 action，Svelte 4 / 5 通用，不依赖 svelte 包本身。
 *
 *   <div use:pawge={{ pets: 'bookmark,chameleon', onReady: (p) => ... }} />
 *
 * 挂在哪个元素上都行（元素本身不受影响）；元素卸载时归还引用。服务端渲染时 action 不执行。
 */
export interface PawgeActionParams {
  readonly options?: PawgeOptions | undefined;
  readonly pets?: ReadonlyArray<string> | string | undefined;
  readonly onReady?: ((pawge: PawgeInstance) => void) | undefined;
}

export interface PawgeActionReturn {
  destroy(): void;
}

export function pawge(_node: Element, params: PawgeActionParams = {}): PawgeActionReturn {
  const lease = acquirePawge(withPetNames(params.options, params.pets), createPawge);
  params.onReady?.(lease.instance);
  return { destroy: () => lease.release() };
}
