import type { LocomotionAdapter, LocomotionSnapshot, PageSnapshot, PetPeerInfo, PetWorld } from '@pawge/contracts';
import { createSnapshot, TEST_VIEWPORT } from '@pawge/testkit';

export function viewportFor(snap: PageSnapshot, over: Partial<PetWorld['viewport']> = {}): PetWorld['viewport'] {
  return { ...TEST_VIEWPORT, width: snap.viewport.width, height: snap.viewport.height, visible: { x: 0, y: 0, width: snap.viewport.width, height: snap.viewport.height }, ...over };
}

export function peer(slotId: string, s: LocomotionSnapshot): PetPeerInfo {
  return { slotId, petId: 'p', x: s.x, y: s.y, facing: s.facing, stance: s.stance === 'dragged' ? 'dragged' : s.stance === 'climbing' ? 'climbing' : s.stance === 'airborne' ? 'airborne' : 'grounded', anchorPlatformId: s.anchorPlatformId, action: 'idle', expression: 'neutral', bounds: null, landing: s.landing };
}

/** 逐帧推进直到条件满足或超时；返回最后状态与途中出现过的 stance */
export function runUntil(
  loco: LocomotionAdapter,
  snap: PageSnapshot | ((frame: number) => PageSnapshot),
  vp: PetWorld['viewport'],
  until: (s: LocomotionSnapshot) => boolean,
  opts: { fps?: number; maxSec?: number; peers?: ReadonlyArray<PetPeerInfo> } = {},
): { state: LocomotionSnapshot; stances: Set<string>; frames: number; ok: boolean } {
  const fps = opts.fps ?? 60;
  const max = Math.round((opts.maxSec ?? 30) * fps);
  const stances = new Set<string>();
  let state = loco.getState();
  for (let i = 0; i < max; i++) {
    const sn = typeof snap === 'function' ? snap(i) : snap;
    state = loco.step(1 / fps, sn, opts.peers ?? [], vp);
    stances.add(state.stance);
    if (until(state)) return { state, stances, frames: i + 1, ok: true };
  }
  return { state, stances, frames: max, ok: false };
}

export { createSnapshot };
