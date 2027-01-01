// @vitest-environment node
import { createBookmark } from '@pawge/pet-bookmark';
import { createChameleon } from '@pawge/pet-chameleon';
import { createSimStage, SimPage, withSeededRandom, type SimFrame } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';

/** 官网首页那样的一页：一扇窗口标了 data-pawge-cue="peek"，两只宠物打开网页时都落在它的上沿 */
async function arrive(seed: number, hostCue: string | null, seconds: number): Promise<{ readonly bookmark: SimFrame[]; readonly chameleon: SimFrame[] }> {
  return withSeededRandom(seed, async () => {
    const page = new SimPage({ width: 1366, height: 860, header: 64, blocks: { window: { rect: { x: 36, y: 450, width: 1294, height: 900 }, over: { perch: 'preferred', hostCue } } } });
    const st = await createSimStage({ page, pets: [() => createBookmark(), () => createChameleon()], fps: 60 });
    await st.run(seconds);
    const [bookmark = [], chameleon = []] = st.pets.map((p) => [...p.frames]);
    st.dispose();
    return { bookmark, chameleon };
  });
}

describe('打开网页时从窗口边探头（data-pawge-cue="peek"）', () => {
  it('书签精灵头一帧就在窗口后面，探完头原地站起来，再打招呼；变色龙等它亮完相', async () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { bookmark, chameleon } = await arrive(seed, 'peek', 8);
      const first = bookmark[0];
      if (!first) throw new Error('一帧都没有');
      expect(first.pose, `种子 ${String(seed)}`).toBe('x-peekUp');
      const up = bookmark.findIndex((f) => f.pose !== 'x-peekUp');
      const at = bookmark[up]?.t ?? 0;
      expect(at).toBeGreaterThan(2.5);
      expect(at).toBeLessThan(4);
      expect(bookmark.slice(0, up).every((f) => f.x === first.x && f.y === first.y)).toBe(true);
      expect(bookmark.slice(up).every((f) => f.pose !== 'x-peekUp')).toBe(true);
      const spoke = [...bookmark, ...chameleon].filter((f) => f.said !== null).map((f) => f.t);
      expect(Math.min(...spoke)).toBeGreaterThanOrEqual(at - 0.02);
      expect(chameleon.filter((f) => f.t < at).every((f) => f.pose !== 'wave' && f.pose !== 'walk')).toBe(true);
    }
  });

  it('没标的网页上，谁也不探头', async () => {
    const { bookmark, chameleon } = await arrive(1, null, 6);
    expect([...bookmark, ...chameleon].some((f) => f.pose === 'x-peekUp')).toBe(false);
  });
});
