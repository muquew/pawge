import type { LocomotionSnapshot, PageSnapshot, SkillDefinition } from '@pawge/contracts';
import { createFakeSkillContext, createFakeWorld, createSnapshot, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleonSkills } from '../src/index.js';

const WORDS = { framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } as const;
const card = platform('card', { x: 300, y: 500, width: 700, height: 160 }, { framed: true });
const heading = (x: number, y: number, width: number) => platform('heading', { x, y, width, height: 32 }, { ...WORDS, semantic: 'heading' });
const button = platform('button', { x: 860, y: 380, width: 100, height: 32 }, { semantic: 'control', perch: 'never', walkableSegments: [] });

const page = (...platforms: PageSnapshot['platforms']): PageSnapshot => createSnapshot({ width: 1280, height: 800, platforms: [...platforms] });

/** The chameleon's skills, and where it is standing: on the card, at x */
function on(snapshot: PageSnapshot, x: number): { readonly loco: LocomotionSnapshot; readonly skill: (id: string) => SkillDefinition } {
  const fw = createFakeWorld({ snapshot });
  const loco = { ...createFakeSkillContext(fw, { targetPlatformId: null }).ctx.locomotion.getState(), x, y: card.rect.y, anchorPlatformId: card.id };
  const skills = createChameleonSkills();
  return {
    loco,
    skill: (id) => {
      const s = skills.find((q) => q.meta.id === id);
      if (!s) throw new Error(id);
      return s;
    },
  };
}

/** Lets it do this one on its own, from start to finish */
async function perform(s: SkillDefinition, snapshot: PageSnapshot, targetId: PageSnapshot['platforms'][number]['id']): Promise<ReadonlyArray<string>> {
  const fw = createFakeWorld({ snapshot });
  const fc = createFakeSkillContext(fw, { targetPlatformId: targetId, origin: 'auto' });
  fc.ctx.locomotion.navigateToPlatform(card.id);
  await fc.pump(1);
  const st = { done: false };
  const p = s.execute(fc.ctx).finally(() => {
    st.done = true;
  });
  for (let t = 0; t < 40 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
  await p;
  return fc.stages;
}

describe('what the chameleon thinks of doing by itself', () => {
  it('a letter it can get at from farther along the stand is a good idea, wherever on it it is standing now', () => {
    const snapshot = page(card, heading(420, 370, 160));
    for (const x of [340, 640, 960]) {
      const { loco, skill } = on(snapshot, x);
      const r = skill('tongue-glyph').scoreSuitability(snapshot, loco);
      expect(r.targetId, String(x)).toBe(heading(0, 0, 0).id);
      expect(r.score, String(x)).toBeGreaterThan(0.1);
    }
  });

  it('it thinks again when the page changes: the stand is gone, and so is the idea; back it comes, and the idea with it', () => {
    const line = heading(420, 370, 160);
    const [there, gone] = [page(card, line), page(line, platform('far', { x: 300, y: 760, width: 700, height: 40 }, { framed: true }))];
    const { loco, skill } = on(there, 640);
    const glyph = skill('tongue-glyph');
    for (const [snapshot, good] of [[there, true], [there, true], [gone, false], [page(card, line), true]] as const) expect(glyph.scoreSuitability(snapshot, loco).score > 0.1).toBe(good);
  });

  it('a letter it could only take standing in front of the words is not: it does not set out for it and give up on the way. Asked, it does it', () => {
    // the line lies right above the card, all along it: wherever its tongue would do, its body covers some of the words
    const snapshot = page(card, heading(300, 440, 690));
    const { loco, skill } = on(snapshot, 960);
    expect(skill('tongue-glyph').scoreSuitability(snapshot, loco).score).toBeLessThanOrEqual(0.01);
    expect(skill('tongue-glyph').canTarget?.(heading(0, 0, 0).id, snapshot)).toBe(true);
  });

  it('with a heading and a button side by side it takes turns: after the button the letter, after the letter the button', async () => {
    const line = heading(420, 370, 160);
    const snapshot = page(card, line, button);
    const { loco, skill } = on(snapshot, 690);
    const likes = (id: string): number => skill(id).scoreSuitability(snapshot, loco).score;
    expect(await perform(skill('tongue-pull'), snapshot, button.id)).toContain('resolve');
    expect(likes('tongue-glyph')).toBeGreaterThan(likes('tongue-pull'));
    expect(await perform(skill('tongue-glyph'), snapshot, line.id)).toContain('resolve');
    expect(likes('tongue-pull')).toBeGreaterThan(likes('tongue-glyph'));
    // neither goes away: the one it did last it would still do where there is nothing else
    expect(likes('tongue-glyph')).toBeGreaterThan(0.1);
  });
});
