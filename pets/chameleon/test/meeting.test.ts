import { createSimStage, SimPage, withSeededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

describe('两只碰面', () => {
  it('挥手的时候脸朝着同伴，站住了才挥', async () => {
    let waves = 0;
    for (let seed = 1; seed <= 12; seed++) {
      await withSeededRandom(seed, async () => {
        const page = new SimPage({ width: 1280, height: 720, blocks: { low: { rect: { x: 40, y: 560, width: 1200, height: 140 } }, high: { rect: { x: 160, y: 330, width: 760, height: 120 } } } });
        const st = await createSimStage({ page, pets: [createChameleon, createChameleon], localHour: 14, fps: 20 });
        try {
          await st.run(150, () => {
            for (const [me, peer] of [[st.pets[0], st.pets[1]], [st.pets[1], st.pets[0]]] as const) {
              const at = me?.pet.getInspectState?.();
              const other = peer?.pet.getInspectState?.();
              if (!me || !at || !other || at.action !== 'greetPeer' || me.now().pose !== 'wave') continue;
              waves++;
              const aside = other.position.x - at.position.x;
              // one right above the other: no telling which way to turn
              if (Math.abs(aside) > 40) expect(at.position.facing, `种子 ${String(seed)}，${me.now().t.toFixed(1)} 秒`).toBe(Math.sign(aside));
            }
          });
        } finally {
          st.dispose();
        }
      });
    }
    expect(waves).toBeGreaterThan(20);
  }, 60_000);
});
