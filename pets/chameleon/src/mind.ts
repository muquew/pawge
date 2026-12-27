/**
 * How the Pixel Chameleon lives on a page: shy and nosy. It hides behind cards to peek (its favourite thing), goes
 * still and takes the colour of what it stands on when it's been poked or flung about, reacts at once to a fright,
 * a pointer resting near it or a pause after a long scroll (skills.ts), and does its tongue tricks now and then.
 */
import type { LocomotionSnapshot, MindAdapter, PageSnapshot } from '@pawge/contracts';
import { LifeMind, skillHabitIntent, triggeredSkillIntent, type IntentDefinition } from '@pawge/kit-brain';
import { CHAMELEON_CHARACTER, CHAMELEON_INTERESTS, CHAMELEON_PAINT_BOX, CHAMELEON_PERSONALITY } from './character.js';
import { CHAMELEON_HABITS, CHAMELEON_REACTIONS } from './skills.js';

/** Annoyance above this makes it want to hide */
export const SHY_ANNOYANCE = 25;

/** Hide and peek: hiding behind a card to watch is its most frequent pastime (replaces the built-in peekOccluder). */
export const HIDE_AND_PEEK: IntentDefinition = {
  id: 'hideAndPeek',
  score: (ctx) => {
    if (ctx.reducedMotion || !ctx.snapshot.occluders.some((o) => !o.alwaysFront)) return 0;
    return (0.35 + ctx.personality.shy * 0.35 + ctx.personality.curious * 0.12 + (ctx.stimuli.annoyance / 100) * 0.3) * Math.min(1, ctx.schedule + 0.2);
  },
  decide: (ctx) => {
    const options = ctx.snapshot.occluders.filter((o) => !o.alwaysFront);
    const occ = options[Math.floor(ctx.random() * options.length)];
    return occ ? { type: 'peek', occluderId: occ.id, durationSec: 10 + ctx.random() * 10 } : null;
  },
  holdSec: () => 16,
  // watching from behind a card is resting, but getting there is a walk, and a surprise only if it is not over and over
  kind: 'move',
  cooldownSec: 100,
};

/** Shy camouflage: poked a lot or flung about, it blends into the background (or just freezes). */
export const SHY_CAMOUFLAGE: IntentDefinition = {
  id: 'shyCamouflage',
  score: (ctx) => {
    const a = ctx.stimuli.annoyance;
    return a > SHY_ANNOYANCE ? 0.5 + (a / 100) * 0.9 * ctx.personality.shy * 1.4 : 0;
  },
  decide: (ctx) => {
    const camo = ctx.availableSkills.find((s) => s.meta.id === 'camouflage');
    if (camo?.ready === true && camo.bestTargetId !== null) return { type: 'castSkill', skillId: 'camouflage', targetPlatformId: camo.bestTargetId };
    return { type: 'pose', pose: 'x-camoFreeze', expression: 'shy', gaze: null, durationSec: 3.5 + ctx.random() * 2.5 };
  },
  holdSec: () => 6,
};

export const CHAMELEON_INTENTS: ReadonlyArray<IntentDefinition> = [
  HIDE_AND_PEEK,
  SHY_CAMOUFLAGE,
  triggeredSkillIntent({ id: 'startled', skills: CHAMELEON_REACTIONS }),
  // blending into a bright card it has been sitting on (camouflage scores up to 0.7 there)
  skillHabitIntent({ id: 'blendIn', skills: ['camouflage'], threshold: 0.45, weight: 0.65 }),
  skillHabitIntent({ id: 'tongueTricks', skills: CHAMELEON_HABITS, threshold: 0.05, weight: 0.65 }),
];

/** A chameleon only runs when it's frightened (running off to hide, looking shy); otherwise it ambles. */
class ChameleonMind extends LifeMind {
  override step(dt: number, input: Parameters<MindAdapter['step']>[1]): ReturnType<MindAdapter['step']> {
    const out = super.step(dt, input);
    const d = out.decision;
    if (!d || (d.type !== 'navigate' && d.type !== 'wanderPlatform') || d.speed !== 'run') return out;
    if (d.type === 'navigate' && (d.expression === 'shy' || d.expression === 'surprised')) return out;
    return { ...out, decision: { ...d, speed: 'walk' } };
  }
}

export function createChameleonMind(): MindAdapter {
  return new ChameleonMind({
    personality: CHAMELEON_PERSONALITY,
    schedule: 'balanced',
    heightPx: CHAMELEON_CHARACTER.heightPx,
    paintBox: CHAMELEON_PAINT_BOX,
    interests: CHAMELEON_INTERESTS,
    intents: CHAMELEON_INTENTS,
    disableIntents: ['peekOccluder', 'performSignatureSkill'],
  });
}

/** Which pose it really strikes (ModularPetConfig.stylePose): waking up, it looks left and right to check nobody saw. */
export function createChameleonStyle(): (pose: string, ctx: { readonly snapshot: PageSnapshot; readonly loco: LocomotionSnapshot }) => string | null {
  let last = '';
  return (pose) => {
    const picked = pose === 'stretch' && last === 'sleep' ? 'x-eyeSwivel' : null;
    last = picked ?? pose;
    return picked;
  };
}
