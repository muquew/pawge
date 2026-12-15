/**
 * 通用木偶运行时引擎入口（纯引擎，不绑定任何具体宠物数据、感知或大脑）
 * 外部程序用法：PetPuppet.createPetPuppet(container, petPack)
 */
import { PetPuppetEngine } from './core.js';
import { SvgPuppetRenderer } from './renderer-svg.js';
import { PixelPuppetRenderer } from './pixel-canvas.js';
import { PixelPuppetActor, createPixelPet } from './renderer-pixel.js';
import { pawgeI18n } from '../../i18n/src/index.js';

export { PetPuppetEngine } from './core.js';
export { SvgPuppetRenderer } from './renderer-svg.js';
export { PixelPuppetRenderer } from './pixel-canvas.js';
export { PixelPuppetActor, createPixelPet } from './renderer-pixel.js';
export { SpringValue, PhysicsChain } from './physics.js';

/**
 * 加载任意标准宠物包 JSON 并返回纯木偶 Actor 实例（SVG 或 Pixel 均只负责外观、姿态与表情渲染）
 * @param {HTMLElement|null} container
 * @param {object} petPack 标准宠物包对象 (.petpack.json)
 */
export function createPetPuppet(container, petPack, options = {}) {
  if (!petPack || typeof petPack !== 'object') {
    throw new Error(pawgeI18n.t('puppet', 'err.invalidPetPackArg'));
  }
  if (petPack.renderer === 'pixel') {
    return new PixelPuppetActor(petPack, options).start();
  }
  const renderer = new SvgPuppetRenderer();
  const engine = new PetPuppetEngine(container, renderer, petPack);
  engine.start();
  return engine;
}
