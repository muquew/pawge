/**
 * @pawge/sdk —— 组装根（蓝图 1.5）。
 * createPawge(options) 使用官方五域实现；createPawgeWith(modules, options) 接受自定义 PawgeRuntimeModules（测试、无头环境、特殊宿主）。
 */
export { createPawge, createPawgeWith } from './create.js';
export { PawgeSdkInstance, type PawgeHandle } from './handle.js';
export { createDefaultModules, type DefaultModulesOptions } from './defaults.js';
export { resolveOptions, DEFAULTS } from './options.js';
export { composeChrome, createSilentChrome } from './chrome.js';
export { readHostEnv, type HostEnv } from './env.js';
export { PawgeFailure } from '@pawge/core';
export { acquirePawge, applyLiveOptions, currentPawge, type LiveOptions, type PawgeFactory, type PawgeLease } from './shared.js';
export { parsePetNames, readDeclarativeConfig, type AttributeReader, type DeclarativeConfig } from './attributes.js';
