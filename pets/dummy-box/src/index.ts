/**
 * @pawge/pet-dummy-box —— 四维正交灰盒验证宠物（蓝图 2.3 第 3 条、2.5.1、10 阶段 0）。
 * 四个插拔件只依赖契约，经 kit-skills 的 createModularPet 组装；插拔件也单独导出，供各插拔点的一致性测试与示例复用。
 */
export { DUMMY_CHARACTER, DUMMY_META, DUMMY_PERSONALITY } from './character.js';
export { LOCALES as DUMMY_LOCALES } from './locales.js';
export { BoxPuppet, type BoxPuppetOptions } from './puppet.js';
export { BoxLocomotion, type BoxLocomotionOptions } from './locomotion.js';
export { BoxMind } from './mind.js';
export { BoxPipeline } from './pipeline.js';
export { DUMMY_CONFIG, createDummyBox } from './pet.js';
export { createDummySkills } from './skills.js';
