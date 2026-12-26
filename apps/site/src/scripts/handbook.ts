/**
 * “怎么养”那张图解（components/Handbook.astro）：访客刚在这一页的宠物身上做到哪样，那一格就亮起来、盖上章。
 * 什么都不记：下回来又是一张新的。
 */
import type { PawgeEventMap } from '@pawge/contracts';
import { whenSitePawge } from './site-pawge';

/** 六样能试的，按这个顺序排 */
export const TRIES = ['tap', 'pet', 'poke', 'grab', 'throw', 'double'] as const;
export type Try = (typeof TRIES)[number];

/** 两下隔得比这久，就不算连着戳；戳够这么多下它才烦（和 kit-brain 自己的算法一致） */
const POKE_GAP_MS = 1500;
const POKES = 4;
/** 松手时比这慢，是放下，不是甩（CSS 像素每秒） */
const FLING = 500;

export function startHandbook(): void {
  const did = (what: Try): void => {
    document.querySelector(`[data-try="${what}"]`)?.setAttribute('data-done', '');
  };
  let pokes = 0;
  let last = 0;
  const watch = ({ event }: PawgeEventMap['interaction']): void => {
    if (event.type === 'tap') {
      const now = performance.now();
      pokes = now - last < POKE_GAP_MS ? pokes + 1 : 1;
      last = now;
      did('tap');
      if (pokes >= POKES) did('poke');
    } else if (event.type === 'throwRelease') {
      if (Math.hypot(event.vx, event.vy) > FLING) did('throw');
    } else if (event.type === 'pet') did('pet');
    else if (event.type === 'doubleTap') did('double');
    else if (event.type === 'grabStart') did('grab');
  };
  void whenSitePawge().then((inst) => inst.on('interaction', watch));
}
