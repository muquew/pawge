import type { PageSnapshot } from '@pawge/contracts';
import { createFakeWorld, createSnapshot, entityId, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BoxLocomotion, DUMMY_CHARACTER } from '../src/index.js';

type Platform = PageSnapshot['platforms'][number];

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

describe('窗口底边在脚下断开', () => {
  const { viewport } = createFakeWorld({ snapshot: createSnapshot() }).world;
  const page = (platforms: PageSnapshot['platforms']): PageSnapshot => createSnapshot({ platforms });
  const floor = (from: number): Platform => platform('ground', { x: 0, y: viewport.height, width: viewport.width, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [[from, viewport.width]] });

  /** 站稳以后换成 then 这一页，走 6 秒：离地过几回、最后停在哪儿 */
  function live(then: PageSnapshot): { readonly falls: number; readonly loco: BoxLocomotion } {
    const loco = new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
    const only = page([{ ...floor(0), walkableSegments: [[60, 340]] }]);
    loco.spawn(only, [], { ...viewport, visible: { ...viewport.visible, x: 60, width: 280 } });
    for (let i = 0; i < 60; i++) loco.step(1 / 60, only, [], viewport);
    expect(loco.getState().stance).toBe('grounded');
    let [falls, was] = [0, 'grounded'];
    for (let i = 0; i < 360; i++) {
      const { stance } = loco.step(1 / 60, then, [], viewport);
      if (stance === 'airborne' && was === 'grounded') falls++;
      was = stance;
    }
    return { falls, loco };
  }

  it('滚过来一组输入框，底边从那儿断开：掉下去一回，就近站到断口旁边，不一直掉、一直弹', () => {
    const { falls, loco } = live(page([floor(444)]));
    expect(falls).toBe(1);
    expect(loco.getState()).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('ground') });
    expect(loco.getState().x).toBeGreaterThanOrEqual(444);
  });

  it('哪儿都站不了：停在窗口底边等着；有地方站了再过去', () => {
    const { falls, loco } = live(page([]));
    expect(falls).toBe(0);
    expect(loco.getState()).toMatchObject({ stance: 'grounded', y: viewport.height });
    const back = page([floor(444)]);
    for (let i = 0; i < 180; i++) loco.step(1 / 60, back, [], viewport);
    expect(loco.getState()).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('ground') });
  });
});
