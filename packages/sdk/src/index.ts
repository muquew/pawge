/**
 * @pawge/sdk —— 组装根（蓝图 1.5）。
 * createPawgeWith(modules, options) 接受自定义 PawgeRuntimeModules（测试、无头环境、特殊宿主）；
 * 使用官方默认模块的 createPawge 在阶段 3 五域齐备后提供（实施计划 P3.8）。
 */
import type { PawgeOptions, PawgeRuntimeModules } from '@pawge/contracts';
import { readHostEnv, type HostEnv } from './env.js';
import { PawgeSdkInstance, type PawgeHandle } from './handle.js';
import { resolveOptions } from './options.js';

export function createPawgeWith(modules: PawgeRuntimeModules, options: PawgeOptions = {}, env: HostEnv = readHostEnv()): PawgeSdkInstance {
  return new PawgeSdkInstance(modules, resolveOptions(options, env));
}

export { PawgeSdkInstance, type PawgeHandle };
export { resolveOptions, DEFAULTS } from './options.js';
export { composeChrome, createSilentChrome } from './chrome.js';
export { readHostEnv, type HostEnv } from './env.js';
export { PawgeFailure } from '@pawge/core';
