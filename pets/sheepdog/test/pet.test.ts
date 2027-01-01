import { createToonGltfPuppet } from '@pawge/kit-render-3d';
import { describePetModuleConformance, frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createSheepdog, createSheepdogStyle, loadSheepdogModel, SHEEPDOG_CHARACTER, SHEEPDOG_LOCALES, SHEEPDOG_META, SHEEPDOG_POSE_SEC, SHEEPDOG_RISE_SEC } from '../src/index.js';
import { SHEEPDOG_CARD } from '../src/card.js';

/** Where a jump would show: body, head, paws, tail, ears */
const WATCHED = ['hips', 'chest', 'head', 'snout', 'fore_toes-L', 'fore_toes-R', 'hind_toes-L', 'hind_toes-R', 'tail-3', 'ear-2-L', 'ear-2-R'];
/** The most a paw may travel in a frame (the dog is 60 px tall): a quick step; and the leap round itself when it is overjoyed */
const MOST_PX = 6;
const SPIN_PX = 10;
/** Pose, face, seconds: a day of a sheepdog, with some things broken off halfway */
const DAY: ReadonlyArray<readonly [string, string, number]> = [
  ['idle', 'neutral', 2],
  ['walk', 'neutral', 2],
  ['idle', 'curious', 1],
  ['sit', 'neutral', 3],
  ['sit', 'happy', 1],
  ['walk', 'neutral', 1.5],
  ['x-rest', 'neutral', 3],
  ['x-rest', 'surprised', 1],
  ['idle', 'neutral', 0.3],
  ['sit', 'sad', 0.3],
  ['walk', 'neutral', 1],
  ['sleep', 'sleepy', 0.4],
  ['idle', 'neutral', 1],
  ['sleep', 'sleepy', 1.2],
  ['walk', 'neutral', 1],
  ['sleep', 'sleepy', 4],
  ['x-wake', 'neutral', 5.8],
  ['idle', 'neutral', 0.5],
  ['x-snuggle', 'love', 2.8],
  ['wave', 'joy', 2],
  ['cheer', 'joy', 2.2],
  ['idle', 'angry', 1],
  ['stretch', 'neutral', 3.4],
  ['dizzy', 'dizzy', 1.5],
  ['idle', 'shy', 1],
];

describePetModuleConformance('sheepdog', { create: createSheepdog, character: SHEEPDOG_CHARACTER });

describe('sheepdog', () => {
  it('has no tricks', async () => {
    const pet = await createSheepdog();
    expect(pet.getSkills()).toEqual([]);
  });

  it('every pose and expression it is asked for is drawn by a clip of its own, or falls back to one', async () => {
    const { clips, expressions } = (await loadSheepdogModel()).extras;
    for (const pose of SHEEPDOG_CHARACTER.poses) {
      const seen = new Set<string>();
      let p: string | undefined = pose;
      while (p !== undefined && !Object.hasOwn(clips, p) && !seen.has(p)) {
        seen.add(p);
        p = SHEEPDOG_CHARACTER.fallback[p];
      }
      expect(p !== undefined && Object.hasOwn(clips, p), pose).toBe(true);
    }
    for (const face of SHEEPDOG_CHARACTER.expressions) if (face !== 'neutral') expect(expressions, face).toHaveProperty(face);
  });

  it('the times in mind.ts fit the clips they are about', async () => {
    const { animations, extras } = await loadSheepdogModel();
    const sec = (name: string | undefined): number => animations.get(name ?? '')?.duration ?? 0;
    for (const [pose, want] of Object.entries(SHEEPDOG_POSE_SEC)) expect(Math.abs(sec(extras.clips[pose]?.animation) - want), pose).toBeLessThan(0.2);
    for (const [pose, want] of Object.entries(SHEEPDOG_RISE_SEC)) expect(Math.abs(sec(extras.clips[pose]?.leave?.animation) - want), pose).toBeLessThan(0.2);
  });

  it('moves without a jump: through every change of pose and face, no part of it is somewhere else from one frame to the next', async () => {
    const model = await loadSheepdogModel();
    const puppet = createToonGltfPuppet({ character: SHEEPDOG_CHARACTER, model, random: () => 0.5 });
    puppet.mount(TEST_VIEWPORT);
    const parts = WATCHED.filter((n) => model.nodeByName.has(n));
    expect(parts.length).toBe(WATCHED.length);
    let gait = 0;
    let before: Array<{ x: number; y: number }> | null = null;
    const worst = { over: 0, what: '' };
    // what it does in a day, each for as long as it takes to get there and a little longer
    for (const [pose, expression, sec] of DAY) {
      for (let i = 0; i < sec * 60; i++) {
        if (pose === 'walk') gait = (gait + 58 / 60 / (0.66 * SHEEPDOG_CHARACTER.heightPx)) % 1;
        puppet.step(1 / 60, frameInput(pose, { x: 400, y: 600, turnTarget: 1, expression, gaitPhase: gait }));
        const now = parts.map((n) => puppet.nodeScreenPosition(n) ?? { x: Number.NaN, y: Number.NaN });
        now.forEach((p, k) => {
          const px = before ? Math.hypot(p.x - (before[k]?.x ?? 0), p.y - (before[k]?.y ?? 0)) : 0;
          const over = px / (pose === 'cheer' ? SPIN_PX : MOST_PX);
          if (!(over <= worst.over)) Object.assign(worst, { over, what: `${String(parts[k])} goes ${px.toFixed(1)} px, ${String(i)} frames into ${pose}` });
        });
        before = now;
      }
    }
    puppet.dispose();
    expect(worst.over, worst.what).toBeLessThan(1);
  });

  it('wakes with a long stretch, and stays down when it is already lying', () => {
    const style = createSheepdogStyle(() => 0);
    const ask = (pose: string, x = 100): string => style(pose, { loco: { x, anchorPlatformId: null } } as never) ?? pose;
    expect(ask('stretch')).toBe('stretch');
    expect(ask('sit')).toBe('x-rest');
    expect(ask('sit')).toBe('x-rest');
    ask('sleep');
    expect(ask('stretch')).toBe('x-wake');
    // it lay down there, but has walked here since: it is on its feet
    expect(ask('sit')).toBe('x-rest');
    expect(ask('stretch', 200)).toBe('stretch');
  });

  it('says the same things in both languages, each in at least two ways; the card matches the pet', () => {
    const zh = SHEEPDOG_LOCALES['zh'] ?? {};
    const en = SHEEPDOG_LOCALES['en'] ?? {};
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(zh)) if (k.startsWith('line.') && !k.includes('#')) expect(zh, k).toHaveProperty([`${k}#2`]);
    expect(SHEEPDOG_CARD.id).toBe(SHEEPDOG_META.id);
    expect(SHEEPDOG_CARD.name).toEqual({ zh: zh['pet.name'], en: en['pet.name'] });
  });
});
