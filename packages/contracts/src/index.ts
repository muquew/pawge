/**
 * @pawge/contracts —— Pawge 的唯一契约来源（蓝图第 2 章）。
 *
 * 本包只含类型：构建产物中的 JavaScript 为空模块。所有可选属性兼容 exactOptionalPropertyTypes。
 * 运行时需要枚举的词表常量位于 @pawge/vocab（实施计划 G7），与这里的联合类型以 satisfies 绑定。
 */
export type * from './primitives.js';
export type * from './surface.js';
export type * from './pet.js';
export type * from './modular.js';
export type * from './character.js';
export type * from './stage.js';
export type * from './perception.js';
export type * from './sandbox.js';
export type * from './skills.js';
export type * from './storage.js';
export type * from './presence.js';
export type * from './safety.js';
export type * from './sdk.js';
export type * from './runtime.js';
