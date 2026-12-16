/**
 * @pawge/sdk —— 组装根（蓝图 1.5）。
 * createPawge(options) 使用官方五域实现；createPawgeWith(modules, options) 接受自定义 PawgeRuntimeModules（测试、无头环境、特殊宿主）。
 */
import type { PawgeOptions, PawgeRuntimeModules } from '@pawge/contracts';
import { createDefaultModules } from './defaults.js';
import { readHostEnv, type HostEnv } from './env.js';
import { PawgeSdkInstance, type PawgeHandle } from './handle.js';
import { resolveOptions } from './options.js';

export function createPawgeWith(modules: PawgeRuntimeModules, options: PawgeOptions = {}, env: HostEnv = readHostEnv()): PawgeSdkInstance {
  return new PawgeSdkInstance(modules, resolveOptions(options, env));
}

/** 站长入口：官方默认底座 + 选项解析（蓝图 7.4）。同一页面重复创建并挂载时，第二个以 ERR_STAGE_CONFLICT 失败（第 7.6 节） */
export function createPawge(options: PawgeOptions = {}, env: HostEnv = readHostEnv()): PawgeSdkInstance {
  return createPawgeWith(createDefaultModules({ debug: options.debug === true }), options, env);
}

export { PawgeSdkInstance, type PawgeHandle };
export { createDefaultModules, type DefaultModulesOptions } from './defaults.js';
export { resolveOptions, DEFAULTS } from './options.js';
export { composeChrome, createSilentChrome } from './chrome.js';
export { readHostEnv, type HostEnv } from './env.js';
export { PawgeFailure } from '@pawge/core';
