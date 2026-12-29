/**
 * How the Bookmark Sprite lives on a page: when it's tired it yawns behind its hand, walks to the nearest card and
 * slips into it like a bookmark to sleep (with no card nearby: down behind the window's bottom edge, or sitting on a
 * bare line where there is room); it wakes by popping out again. It reacts to the reader at once (skills.ts) and folds
 * itself into a paper plane to cross the page.
 */
import type { LocomotionSnapshot, MindAdapter, PageSnapshot, Rect2D } from '@pawge/contracts';
import { BUILTIN_ROUTINES, createLifeMind, poseBeat, skillHabitIntent, triggeredSkillIntent, type IntentContext, type RoutineChain } from '@pawge/kit-brain';
import { BOOKMARK_CHARACTER, BOOKMARK_INTERESTS, BOOKMARK_PAINT_BOX, BOOKMARK_PERSONALITY } from './character.js';
import { BOOKMARK_REACTIONS } from './skills.js';

type Platform = PageSnapshot['platforms'][number];

/** A card it can sleep in: a real block on the page, wide enough to hold it. */
function sleepsIn(p: Platform | undefined, x?: number): boolean {
  // a card is a box you can see: its sides are drawn (perception only lets those be climbed). Slipped into a bare line of
  // text, or a section that only has a rule along its top, the lower half would just vanish into the page
  if (!p || p.semantic === 'edge' || p.semantic === 'control' || p.rect.width < 56 || !(p.climbLeft || p.climbRight)) return false;
  return x === undefined || (x >= p.rect.x + 8 && x <= p.rect.x + p.rect.width - 8);
}

/** Asleep on the ground it takes this much to either side of its feet, sunk to one side, and this high (px at scale 1) */
const ASLEEP_HALF_PX = 42;
const ASLEEP_TALL_PX = 68;

/** Asleep it is wider than standing, and stays for a long time: no words or buttons behind it there */
function roomToDoze(snapshot: PageSnapshot, loco: LocomotionSnapshot): boolean {
  const under = (r: Rect2D): boolean => r.x < loco.x + ASLEEP_HALF_PX && r.x + r.width > loco.x - ASLEEP_HALF_PX && r.y < loco.y - 2 && r.y + r.height > loco.y - ASLEEP_TALL_PX;
  const words = snapshot.platforms.filter((p) => p.id !== loco.anchorPlatformId && (p.semantic === 'control' || p.framed === false || p.perch === 'never'));
  return ![...words.flatMap((p) => p.lines ?? [p.rect]), ...(snapshot.bareText ?? [])].some(under);
}

/** How far (sideways plus up or down, px) it will walk to a card for the night: about one screen. */
const BED_REACH_PX = 1200;

/** The nearest card to sleep in, within reach (null: stay put and nod off sitting down). */
function bedFor(ctx: IntentContext): Platform | null {
  const here = ctx.anchor();
  if (sleepsIn(here ?? undefined, ctx.loco.x)) return null;
  const vh = ctx.snapshot.viewport.bottom ?? ctx.snapshot.viewport.height;
  const vw = ctx.snapshot.viewport.width;
  let best: Platform | null = null;
  let bestD = BED_REACH_PX;
  for (const p of ctx.snapshot.platforms) {
    if (!sleepsIn(p) || p.isFixed || p.rect.y < BOOKMARK_CHARACTER.heightPx || p.rect.y > vh - 8 || p.rect.x > vw || p.rect.x + p.rect.width < 0) continue;
    const cx = Math.min(Math.max(ctx.loco.x, p.rect.x + 20), p.rect.x + p.rect.width - 20);
    const d = Math.abs(cx - ctx.loco.x) + Math.abs(p.rect.y - ctx.loco.y);
    if (d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** How long these are drawn (art/poses.ts): cut short, a yawn never gets to its yawn */
const YAWN_SEC = 3.2;
const TIDY_SEC = 2.4;
const WAKE_SEC = 3;
/** Its own moves that are drawn once through, and how long that takes (ModularPetConfig.poseSec) */
export const BOOKMARK_POSE_SEC: Readonly<Record<string, number>> = { 'x-wake': WAKE_SEC, 'x-yawn': YAWN_SEC, 'x-adjustClip': TIDY_SEC };

/** Bedtime: yawn → walk to the nearest card → slip in and sleep. Scored like the built-in sleep intent. */
const BEDTIME: RoutineChain = {
  id: 'bedtime',
  committed: true,
  kind: 'rest',
  score: (ctx) => {
    if (ctx.wakeProtected) return 0;
    const night = Math.max(0, (1.0 - ctx.schedule) / 0.62);
    const tired = Math.max(0, (40 - ctx.drives.energy) / 40);
    return Math.min(1.1, night * 0.75 + tired * 0.8) * (ctx.typing ? 0.5 : 1);
  },
  beats: [
    { id: 'yawn', decide: () => ({ type: 'pose', pose: 'x-yawn', expression: 'sleepy', gaze: null, durationSec: YAWN_SEC + 0.4 }), holdSec: () => YAWN_SEC },
    {
      id: 'findCard',
      decide: (ctx) => {
        const bed = bedFor(ctx);
        return bed ? { type: 'navigate', targetPlatformId: bed.id, speed: 'walk', expression: 'sleepy' } : null;
      },
      holdSec: () => 20,
    },
    { id: 'sleep', decide: () => ({ type: 'sleep' }), holdSec: () => 60 },
  ],
};

/** Reading session: go and read something for a while, then tidy its clip (no stamping its own reading). */
const READING: RoutineChain = {
  id: 'readingSession',
  kind: 'move',
  cooldownSec: 60,
  score: (ctx) => (ctx.drives.energy > 30 ? 0.05 + ctx.personality.studious * 0.4 : 0) * Math.min(1, ctx.schedule),
  beats: [
    {
      id: 'visit',
      decide: (ctx) => {
        const target = ctx.pickInterestingPlatform();
        return target ? { type: 'navigate', targetPlatformId: target.id, speed: 'walk', expression: 'curious' } : null;
      },
      holdSec: () => 25,
    },
    poseBeat('read', 'read', 'focused', 10, 16),
    { id: 'tidy', decide: () => ({ type: 'pose', pose: 'x-adjustClip', expression: 'focused', gaze: null, durationSec: TIDY_SEC + 0.3 }), holdSec: () => TIDY_SEC },
  ],
};

export function createBookmarkMind(): MindAdapter {
  return createLifeMind({
    personality: BOOKMARK_PERSONALITY,
    schedule: 'day',
    heightPx: BOOKMARK_CHARACTER.heightPx,
    paintBox: BOOKMARK_PAINT_BOX,
    interests: BOOKMARK_INTERESTS,
    gestures: { poked: { pose: 'x-poked', sec: 1.5 }, tidy: { pose: 'x-adjustClip', sec: TIDY_SEC }, wakeSec: WAKE_SEC },
    // sleeping goes through the bedtime routine (find a card first); skills are reactions, not random acts
    disableIntents: ['performSignatureSkill', 'sleep'],
    builtinRoutines: false,
    routines: [READING, ...BUILTIN_ROUTINES.filter((r) => r.id === 'stretchBreak'), BEDTIME],
    intents: [
      triggeredSkillIntent({ id: 'answerReader', skills: BOOKMARK_REACTIONS }),
      skillHabitIntent({ id: 'flyAcross', skills: ['paper-plane'], threshold: 0.4, weight: 0.65 }),
    ],
  });
}

/**
 * Which pose it really strikes (ModularPetConfig.stylePose). One per pet: it remembers how it fell asleep, so it
 * wakes the matching way.
 */
export function createBookmarkStyle(): (pose: string, ctx: { readonly snapshot: PageSnapshot; readonly loco: LocomotionSnapshot }) => string | null {
  let last = '';
  const pick = (pose: string, ctx: { readonly snapshot: PageSnapshot; readonly loco: LocomotionSnapshot }): string | null => {
    const here = ctx.loco.anchorPlatformId === null ? undefined : ctx.snapshot.platforms.find((p) => p.id === ctx.loco.anchorPlatformId);
    const onCard = sleepsIn(here, ctx.loco.x);
    switch (pose) {
      case 'sleep':
        // in a card like a bookmark, or down behind the window's bottom edge; on a bare line sitting down, sunk
        // over its lap, where that leaves the words beside it in sight
        return onCard || here?.semantic === 'edge' || !roomToDoze(ctx.snapshot, ctx.loco) ? 'x-sleepInCard' : 'x-curlSleep';
      case 'stretch':
        // popping back out of the place it slept in
        return last === 'x-sleepInCard' && here !== undefined ? 'x-wake' : null;
      case 'lie':
        // it doesn't lie about like a person: resting is standing in the card's edge, or sitting
        return onCard ? 'x-standInCard' : 'sit';
      case 'sit':
        return onCard ? null : 'sit';
      default:
        return null;
    }
  };
  return (pose, ctx) => {
    const picked = pick(pose, ctx);
    last = picked ?? pose;
    return picked;
  };
}
