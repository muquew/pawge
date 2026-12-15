import type { LocomotionAdapter, LocomotionSnapshot } from '@pawge/contracts';
import { describeLocomotionConformance } from '../../src/index.js';

/** 违规：可变步长显式欧拉积分，弹道随帧率漂移 */
function create(): LocomotionAdapter {
  let s: LocomotionSnapshot = { x: 300, y: 0, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'airborne', groundDistancePx: 0, anchorPlatformId: null, scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 } };
  return {
    spawn: () => undefined,
    getState: () => s,
    moveToPoint: () => true,
    navigateToPlatform: () => false,
    enterPeek: () => false,
    exitPeek: () => undefined,
    hop: () => {
      s = { ...s, vy: -600 };
    },
    beginDrag: () => undefined,
    moveDrag: () => undefined,
    releaseDrag: () => undefined,
    abortTransit: () => undefined,
    step(dt, snap) {
      const vy = s.vy + 1800 * dt;
      let y = s.y + vy * dt;
      if (y > snap.viewport.height) y = snap.viewport.height;
      s = { ...s, vy: y >= snap.viewport.height ? 0 : vy, y };
      return s;
    },
  };
}
describeLocomotionConformance('bad', { create });
