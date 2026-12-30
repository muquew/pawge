import { createSimStage, SimPage, withSeededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

/** The kernel hands the pets over to another tab once none of their bounds is left in the window, or after this many seconds */
const KERNEL_WAITS_SEC = 2.5;

describe('leaving for another tab', () => {
  it.each([['left', 0.75], ['right', 0.75], ['left', 1], ['right', 1], ['left', 1.4], ['right', 1.4]] as const)('off the %s edge at size %f: all of it is out, tail and all, before the kernel stops waiting', async (edge, scale) => {
    await withSeededRandom(4, async () => {
      const page = new SimPage({ width: 1280, height: 800, blocks: { card: { rect: { x: 60, y: 400, width: 1160, height: 120 } } } });
      const st = await createSimStage({ page, pets: [createChameleon], scale });
      try {
        await st.run(3);
        const pet = st.pets[0];
        pet?.command({ type: 'goToPoint', x: 640, y: 400 });
        await st.run(5);
        pet?.command({ type: 'roamExit', edge });
        const out = (): boolean => {
          const b = pet?.pet.getBounds?.();
          return b != null && (b.x + b.width <= 0 || b.x >= page.width);
        };
        let sec = 0;
        while (!out() && sec < 6) {
          await st.run(0.1);
          sec += 0.1;
        }
        expect(sec).toBeLessThan(KERNEL_WAITS_SEC);
      } finally {
        st.dispose();
      }
    });
  });
});
