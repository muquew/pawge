import type { PetModule } from '@pawge/contracts';
import { describePetModuleConformance } from '../../src/index.js';

/** 违规：契约主版本错误、从不上报状态、卸载时不移除监听 */
const create = (): PetModule => ({
  meta: { id: 'bad-pet', version: '0.0.0', apiVersion: 99, schemaVersion: 1, renderMode: 'canvas2d', defaultLocale: 'en' },
  mount() {
    window.addEventListener('resize', () => undefined);
  },
  update: () => undefined,
  onInteraction: () => undefined,
  hitTest: () => false,
  getPaintBounds: () => null,
  unmount: () => undefined,
});
describePetModuleConformance('bad', { create });
