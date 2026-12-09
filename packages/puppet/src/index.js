/**
 * 通用木偶运行时引擎入口（纯引擎，不绑定任何具体宠物数据）
 * 外部程序用法：PetPuppet.createPetPuppet(container, petPackJson)
 */
import { PetPuppetEngine } from './core.js';
import { SvgPuppetRenderer } from './renderer-svg.js';

export { PetPuppetEngine } from './core.js';
export { SvgPuppetRenderer } from './renderer-svg.js';
export { SpringValue, PhysicsChain } from './physics.js';

/**
 * 加载任意标准宠物包 JSON 并在容器中启动宠物
 * @param {HTMLElement} container
 * @param {object} petPack 标准宠物包对象 (.petpack.json)
 */
export function createPetPuppet(container, petPack) {
  if (!petPack || typeof petPack !== 'object') {
    throw new Error('[PetPuppet] createPetPuppet(container, petPack) 需要传入标准宠物包对象 (.petpack.json)');
  }
  const renderer = new SvgPuppetRenderer();
  const engine = new PetPuppetEngine(container, renderer, petPack);
  engine.start();
  return engine;
}
