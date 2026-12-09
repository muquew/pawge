/**
 * Pawge Core 入口模块（页面感知 + 平台物理行走 + 可视化开关）
 */
import { PagePerception, scanPage } from './perception.js';
import { PageWalker } from './walker.js';
import { PerceptionOverlay } from './overlay.js';

export { PagePerception, scanPage } from './perception.js';
export { PageWalker } from './walker.js';
export { PerceptionOverlay } from './overlay.js';

/**
 * 一站式在宿主页面挂载「页面感知 + 平台行走 + 感知可视化」控制器
 */
export function createPageWorld({
  slotEl,
  pet,
  petPack,
  root = document.body,
  overlayHost = document.body,
  onStateChange = null,
}) {
  const perception = new PagePerception({ root });
  let walker = null;

  const overlay = new PerceptionOverlay({
    perception,
    hostEl: overlayHost,
    onPlatformClick(plat) {
      if (walker) walker.goToPlatform(plat);
    },
  });

  walker = new PageWalker({
    slotEl,
    pet,
    petPack,
    perception,
    onStateChange(snap) {
      overlay.setActivePlatformId(snap.platformId);
      if (typeof onStateChange === 'function') onStateChange(snap);
    },
  });

  perception.observe();
  walker.start();

  return {
    perception,
    walker,
    overlay,
    destroy() {
      walker.destroy();
      overlay.destroy();
      perception.destroy();
    },
  };
}
