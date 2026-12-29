import { createFakeWorld, createSnapshot, entityId } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BoxLocomotion, DUMMY_CHARACTER } from '../src/index.js';

/**
 * 从侧边爬上卡片：翻进来的那一下是直接挪进台面里的。报出来的位置要是还插在台面外面，
 * 这时叫它“停在这儿”（粘合层照报出来的位置停），它就走回边外、掉下去
 */
describe('爬上卡片角的那一帧', () => {
  const snapshot = createSnapshot();
  const card = snapshot.platforms.find((p) => p.id === entityId('card-a'));
  const { viewport } = createFakeWorld({ snapshot }).world;

  for (const fps of [50, 60, 75, 90, 144]) {
    it(`${String(fps)} fps：报的位置在台面里，照着它停下来不掉下去`, () => {
      if (!card) throw new Error('no card');
      const loco = new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
      loco.spawn(snapshot, [], viewport);
      loco.navigateToPlatform(card.id);
      for (let i = 0; i < fps * 30 && loco.getState().anchorPlatformId !== card.id; i++) loco.step(1 / fps, snapshot, [], viewport);
      const up = loco.getState();
      expect(up.anchorPlatformId).toBe(card.id);
      expect(card.walkableSegments.some(([a, b]) => up.x >= a && up.x <= b), `报的 x = ${String(up.x)}`).toBe(true);
      loco.moveToPoint(up.x);
      for (let i = 0; i < fps; i++) loco.step(1 / fps, snapshot, [], viewport);
      expect(loco.getState()).toMatchObject({ stance: 'grounded', anchorPlatformId: card.id });
    });
  }
});
