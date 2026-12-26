/**
 * “怎么养”那张图解（components/Handbook.astro）：访客刚在这一页的宠物身上做到哪样，那一格就亮起来、盖上章。
 * 什么都不记：下回来又是一张新的。
 */
import type { PawgeEventMap } from '@pawge/contracts';
import { whenSitePawge } from './site-pawge';

/** 六样能试的，按这个顺序排 */
export const TRIES = ['tap', 'pet', 'poke', 'grab', 'throw', 'double'] as const;
export type Try = (typeof TRIES)[number];

/** 这么短的工夫里戳它这么多下，它就烦了；烦过一次重新数起（packages/kit-brain/src/mind.ts 的 'tap'，改了要一起改） */
const POKES_WITHIN_MS = 3000;
const POKES = 4;
/** 松手时比这慢，是放下，不是甩（CSS 像素每秒） */
const FLING = 500;

export function startHandbook(): void {
  const did = (what: Try): void => {
    document.querySelector(`[data-try="${what}"]`)?.setAttribute('data-done', '');
  };
  /** 每只各数各的 */
  const pokes = new Map<string, number[]>();
  const watch = ({ slotId, event }: PawgeEventMap['interaction']): void => {
    if (event.type === 'tap') {
      const now = performance.now();
      const taps = [...(pokes.get(slotId) ?? []).filter((t) => now - t < POKES_WITHIN_MS), now];
      const annoyed = taps.length >= POKES;
      pokes.set(slotId, annoyed ? [] : taps);
      did('tap');
      if (annoyed) did('poke');
    } else if (event.type === 'throwRelease') {
      if (Math.hypot(event.vx, event.vy) > FLING) did('throw');
    } else if (event.type === 'pet') did('pet');
    else if (event.type === 'doubleTap') did('double');
    else if (event.type === 'grabStart') did('grab');
  };
  void whenSitePawge().then((inst) => inst.on('interaction', watch));
}
