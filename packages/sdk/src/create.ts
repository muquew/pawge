/** 两个工厂单独成模块：框架封装与声明式入口从这里取，避免与 index 互相引用 */
import type { PawgeOptions, PawgeRuntimeModules } from '@pawge/contracts';
import { createDefaultModules } from './defaults.js';
import { readHostEnv, type HostEnv } from './env.js';
import { PawgeSdkInstance } from './handle.js';
import { resolveOptions } from './options.js';

export function createPawgeWith(modules: PawgeRuntimeModules, options: PawgeOptions = {}, env: HostEnv = readHostEnv()): PawgeSdkInstance {
  return new PawgeSdkInstance(modules, resolveOptions(options, env));
}

/** 站长入口：官方默认底座 + 选项解析（蓝图 7.4）。同一页面重复创建并挂载时，第二个以 ERR_STAGE_CONFLICT 失败（第 7.6 节） */
export function createPawge(options: PawgeOptions = {}, env: HostEnv = readHostEnv()): PawgeSdkInstance {
  return createPawgeWith(createDefaultModules({ debug: options.debug === true }), options, env);
}
