/**
 * Pawge Core 入口模块（页面感知 + 平台物理行走 + 自主行为大脑 + 可视化开关）
 */
import { PagePerception, scanPage } from './perception.js';
import { PageWalker } from './walker.js';
import { BehaviourBrain } from './brain.js';
import { PerceptionOverlay } from './overlay.js';

export { PagePerception, scanPage } from './perception.js';
export { PageWalker } from './walker.js';
export { BehaviourBrain } from './brain.js';
export { PerceptionOverlay } from './overlay.js';

/**
 * 一站式在宿主页面挂载「页面感知 + 平台行走 + 自主行为大脑 + 感知可视化」完整运行时
 */
export function createPageWorld({
  slotEl,
  pet,
  petPack,
  root = document.body,
  overlayHost = document.body,
  autonomous = true,
  onStateChange = null,
}) {
  const perception = new PagePerception({ root });
  let walker = null;
  let brain = null;

  const notifyMerged = () => {
    if (typeof onStateChange === 'function' && walker) {
      onStateChange({
        ...walker.getSnapshot(),
        brainState: brain ? brain.state : null,
        brainDetail: brain ? brain.stateDetail : null,
      });
    }
  };

  const overlay = new PerceptionOverlay({
    perception,
    hostEl: overlayHost,
    onPlatformClick(plat) {
      if (brain) brain.notifyManualCommand(`站上${plat.kindLabel}`);
      if (walker) walker.goToPlatform(plat);
    },
  });

  walker = new PageWalker({
    slotEl,
    pet,
    petPack,
    perception,
    autoPatrol: !autonomous,
    onUserInteract(evt) {
      if (brain) brain.notifyUserInteract(evt.phase, evt.type);
    },
    onStateChange(snap) {
      overlay.setActivePlatformId(snap.platformId);
      notifyMerged();
    },
  });

  perception.observe();
  walker.start();

  if (autonomous) {
    brain = new BehaviourBrain({
      perception,
      walker,
      pet,
      onStateChange() {
        notifyMerged();
      },
    });
    brain.start();
  }

  return {
    perception,
    walker,
    brain,
    overlay,
    destroy() {
      if (brain) brain.destroy();
      walker.destroy();
      overlay.destroy();
      perception.destroy();
    },
  };
}
