import type { PetPeerInfo } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createModularPet } from '@pawge/kit-skills';
import { createFakeWorld, createSnapshot, entityId, platform, seededRandom, type FakeWorld } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { DUMMY_CONFIG } from '../src/index.js';

const H = 64;
const LOW = entityId('low');
const HIGH = entityId('high');
const flat = { climbLeft: false, climbRight: false } as const;

/** 一张宽卡片，上沿正上方压着几段标题：站得下的地方被切成几截。真的运动层、真的大脑，看它最后站在哪儿 */
function stage(words: ReadonlyArray<readonly [number, number]>, mind: Partial<Parameters<typeof createLifeMind>[0]> = {}) {
  const snapshot = {
    ...createSnapshot({
      width: 1280,
      height: 720,
      platforms: [platform('ground', { x: 0, y: 720, width: 1280, height: 0 }, { semantic: 'edge', ...flat }), platform('low', { x: 40, y: 560, width: 1200, height: 140 }, flat), platform('high', { x: 400, y: 330, width: 480, height: 40 }, flat)],
    }),
    bareText: words.map(([x, width]) => ({ x, y: 490, width, height: 50 })),
  };
  const loco = createMotionLocomotion({ heightPx: H, random: seededRandom(1), params: { climbViewportWalls: false } });
  const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createLocomotion: () => loco, createMind: () => createLifeMind({ heightPx: H, random: seededRandom(1), builtinRoutines: false, ...mind }) });
  const fw: FakeWorld = createFakeWorld({ snapshot, localHour: 14 });
  fw.setViewport({ width: 1280, height: 720, visible: { x: 0, y: 0, width: 1280, height: 720 } });
  const run = async (sec: number, until: () => boolean = () => false): Promise<void> => {
    for (let i = 0; i < sec * 30 && !until(); i++) {
      fw.advance(1 / 30);
      pet.update(1 / 30, fw.world);
      await Promise.resolve();
    }
  };
  return { pet, fw, loco, run };
}

describe('台面上方压着标题：站得下的地方断成几截', () => {
  it.each([
    ['没有标题', [], 200, 200],
    ['没有标题', [], 1150, 1150],
    ['标题在中间偏左', [[420, 200]], 200, 200],
    ['标题在中间偏左', [[420, 200]], 1150, 1150],
    ['标题在中间偏右', [[660, 200]], 200, 200],
    ['标题在中间偏右', [[660, 200]], 1150, 1150],
    // 指的那儿正在标题底下，站不下：到最近的空处
    ['两段标题', [[40, 300], [640, 260]], 200, 380],
  ] as const)('叫它过来，就停在指的那一点（%s：%s 指着 %i）', async (_, words, x, want) => {
    // 从别的卡片上来；已经在这张卡片上、却隔着标题
    for (const from of [null, x < 640 ? 1150 : 200]) {
      const { pet, fw, loco, run } = stage(words);
      await pet.mount(fw.world);
      if (from === null) pet.onDirectorCommand({ type: 'goToPlatform', targetId: HIGH }, fw.world);
      else pet.onDirectorCommand({ type: 'goToPoint', x: from, y: 540 }, fw.world);
      await run(12);
      expect(loco.getState().anchorPlatformId, `从 ${String(from)}`).toBe(from === null ? HIGH : LOW);
      if (from !== null) expect(Math.abs(loco.getState().x - from)).toBeLessThan(5);
      pet.onDirectorCommand({ type: 'goToPoint', x, y: 540 }, fw.world);
      await run(6);
      expect(loco.getState().anchorPlatformId, `从 ${String(from)}`).toBe(LOW);
      expect(Math.abs(loco.getState().x - want), `从 ${String(from)}`).toBeLessThan(16);
      pet.unmount();
    }
  });

  it.each([['没有标题', []], ['中间隔着标题', [[700, 140]]], ['同伴那一截还短一些', [[640, 160]]]] as const)('专程去找同伴：走到它跟前挥手，不停在标题那一头（%s）', async (_, words) => {
    const { pet, fw, loco, run } = stage(words, { personality: { social: 1 }, disableIntents: ['evadeAvoidZone', 'sleep', 'restSit', 'patrolPlatform', 'visitInterestingElement', 'peekOccluder', 'performSignatureSkill', 'followPointer'] });
    await pet.mount(fw.world);
    pet.onDirectorCommand({ type: 'goToPlatform', targetId: HIGH }, fw.world);
    await run(12);
    // 挪到靠近同伴的一头：离得还远、挥手够不着，正好值得走过去
    pet.onDirectorCommand({ type: 'goToPoint', x: 860, y: 330 }, fw.world);
    await run(10);
    const x = 1130;
    fw.peers = [{ slotId: 'b', petId: 'x', x, y: 560, facing: -1, stance: 'grounded', anchorPlatformId: LOW, action: 'idle', expression: 'neutral', bounds: { x: x - 24, y: 500, width: 48, height: 60 } } satisfies PetPeerInfo];
    await run(60, () => loco.getState().anchorPlatformId === LOW && !loco.getState().inTransit && loco.getState().stance === 'grounded');
    expect(loco.getState().anchorPlatformId).toBe(LOW);
    expect(Math.abs(loco.getState().x - x)).toBeLessThan(160);
    await run(3, () => fw.lastState().action === 'wave');
    expect(fw.lastState().action).toBe('wave');
    pet.unmount();
  });
});
