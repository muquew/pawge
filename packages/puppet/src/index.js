/**
 * 通用木偶运行时引擎入口（纯引擎，不绑定任何具体宠物数据）
 * 外部程序用法：PetPuppet.createPetPuppet(container, petPackJson)
 */
import { PetPuppetEngine } from './core.js';
import { SvgPuppetRenderer } from './renderer-svg.js';
import { createPixelPet } from './renderer-pixel.js';
import { pawgeI18n } from '../../i18n/src/index.js';

export { PetPuppetEngine } from './core.js';
export { SvgPuppetRenderer } from './renderer-svg.js';
export { createPixelPet } from './renderer-pixel.js';
export { SpringValue, PhysicsChain } from './physics.js';

/**
 * 加载任意标准宠物包 JSON 并在容器中启动宠物
 * @param {HTMLElement} container
 * @param {object} petPack 标准宠物包对象 (.petpack.json)
 */
export function createPetPuppet(container, petPack, options = {}) {
  if (!petPack || typeof petPack !== 'object') {
    throw new Error(pawgeI18n.t('puppet', 'err.invalidPetPackArg'));
  }
  // Pixel packs (renderer: 'pixel') are drawn procedurally and carry
  // their own perception/brain; the container is unused for them.
  if (petPack.renderer === 'pixel') return createPixelPet(petPack, options);
  const renderer = new SvgPuppetRenderer();
  const engine = new PetPuppetEngine(container, renderer, petPack);
  engine.start();
  return engine;
}
