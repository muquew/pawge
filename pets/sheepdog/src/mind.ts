/**
 * How the sheepdog lives on a page: quietly. It has no tricks. Most of the time it sits or lies near you, now and then it
 * walks over to another spot, stretches, or falls asleep; petted, it cuddles down under your hand.
 */
import type { LocomotionSnapshot, MindAdapter, PageSnapshot } from '@pawge/contracts';
import { LifeMind } from '@pawge/kit-brain';
import { SHEEPDOG_CHARACTER, SHEEPDOG_INTERESTS, SHEEPDOG_PAINT_BOX, SHEEPDOG_PERSONALITY } from './character.js';

/** How long the clips that are played once through take (seconds) */
const WAKE_SEC = 5.7;
const SNUGGLE_SEC = 2.6;
export const SHEEPDOG_POSE_SEC: Readonly<Record<string, number>> = { 'x-wake': WAKE_SEC, 'x-snuggle': SNUGGLE_SEC, stretch: 3.3, wave: 2, cheer: 2.1 };

/** Getting up again before it sets off (ModularPetConfig.riseSec): from sitting, and from lying down */
const GET_UP_SEC = 1.25;
export const SHEEPDOG_RISE_SEC: Readonly<Record<string, number>> = { sit: 0.8, 'x-rest': GET_UP_SEC, lie: GET_UP_SEC, sleep: GET_UP_SEC, coverEyes: GET_UP_SEC, turnAway: GET_UP_SEC };

/** Petted while it stands, it cuddles down instead of standing there with a happy face. It walks everywhere; only a fright makes it run */
class SheepdogMind extends LifeMind {
  override step(dt: number, input: Parameters<MindAdapter['step']>[1]): ReturnType<MindAdapter['step']> {
    const out = super.step(dt, input);
    const d = out.decision;
    if (d?.type === 'pose' && d.pose === 'idle' && d.expression === 'love') return { ...out, decision: { ...d, pose: 'x-snuggle', durationSec: Math.max(d.durationSec, SNUGGLE_SEC) } };
    if ((d?.type === 'navigate' || d?.type === 'wanderPlatform') && d.speed === 'run' && !(d.type === 'navigate' && d.expression === 'surprised')) return { ...out, decision: { ...d, speed: 'walk' } };
    return out;
  }
}

export function createSheepdogMind(): MindAdapter {
  return new SheepdogMind({
    personality: SHEEPDOG_PERSONALITY,
    schedule: 'balanced',
    heightPx: SHEEPDOG_CHARACTER.heightPx,
    paintBox: SHEEPDOG_PAINT_BOX,
    interests: SHEEPDOG_INTERESTS,
    // no tricks, a dog this size doesn't fit behind a card, and it doesn't trot after the mouse
    disableIntents: ['performSignatureSkill', 'peekOccluder', 'followPointer'],
    balance: { rest: 0.93, move: 0.05, skill: 0, social: 0.02 },
    pauseSec: [40, 90],
    gestures: { wakeSec: WAKE_SEC },
  });
}

/** How often it lies down with its head up where another pet would sit */
const LIES_DOWN = 0.5;

/** Walked this far (px) from where it lay or sat, it is on its feet, whatever it was doing there */
const ELSEWHERE_PX = 4;

/** Which pose it really strikes (ModularPetConfig.stylePose). One per pet: it remembers what it was doing */
export function createSheepdogStyle(random: () => number = Math.random): (pose: string, ctx: { readonly snapshot: PageSnapshot; readonly loco: LocomotionSnapshot }) => string | null {
  let last = '';
  let at: { readonly x: number; readonly on: string | null } | null = null;
  return (pose, { loco }) => {
    const moved = at !== null && (at.on !== loco.anchorPlatformId || Math.abs(at.x - loco.x) > ELSEWHERE_PX);
    at = { x: loco.x, on: loco.anchorPlatformId };
    const was = moved ? '' : last;
    let picked: string | null = null;
    // up from lying down: one long stretch, all the way to its feet
    if (pose === 'stretch' && (was === 'sleep' || was === 'lie' || was === 'x-rest')) picked = 'x-wake';
    // sitting on, it stays the way it is
    else if (pose === 'sit' && (was === 'x-rest' || (was !== 'sit' && random() < LIES_DOWN))) picked = 'x-rest';
    last = picked ?? pose;
    return picked;
  };
}
