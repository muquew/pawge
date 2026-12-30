/**
 * Bookmark Sprite: into a card and out of it again. Slipped into a card only its top half shows, its hands over the
 * edge (rig.ts `tuck` and `paws`). What it does with its hands on the way is here: they take hold of the edge before the
 * body is down, and let go of it when the body is up, so there are arms or paws to be seen and never both.
 */
import { onCard, solve } from './figure.js';
import { blendRig, FAR_ARM, lerp, NEAR_ARM, sm, type Rig, type RigKey } from './rig.js';
import { CARD_H } from './shapes.js';

/** Its hands are at the edge this far into the way down (0..1), and hook over it in this much of it */
const HOLD_AT = 0.46;
const HOLD_IN = 0.26;
/** On the way up they push until here, let go in this much, and are where the next pose has them by the end */
const PUSH_TILL = 0.46;
const LET_GO_IN = 0.1;

/** With its feet over the front of the edge in the other pose, the body is out of the card for this last part of the way up: that is when they swing over */
const LEGS_OVER = 0.4;
/** ... pointing at the viewer at first, drawn this much shorter */
const LEGS_SHORT = 0.42;
/** Folded up behind the card its feet are this high above its bottom edge */
const FEET_UP = 62;

/** What only matters while the hand is on a spot (rig.ts `nPut`): taken whole, so that it goes straight there */
const SPOT: ReadonlySet<string> = new Set(['Hx', 'Hy', 'On', 'El']);

/** One arm between two poses: a hand on one spot and wanted on another lets go of it first and hangs at its side in between. */
function arm(keys: ReadonlyArray<RigKey>, from: Rig, to: Rig, t: number, out: Rig): void {
  const [put] = keys.filter((k) => k.endsWith('Put')) as [RigKey];
  const both = from[put] > 0.02 && to[put] > 0.02;
  for (const k of keys) {
    if (k === put) out[k] = both ? Math.max(from[k] * (1 - sm((t - 0.1) / 0.4)), to[k] * sm((t - 0.5) / 0.5)) : lerp(from[k], to[k], t);
    // stretched to get to its spot, it is itself again before it swings down, and only stretches for the next spot as the hand gets there
    else if (both && k.endsWith('Len')) out[k] = t < 0.5 ? lerp(from[k], 1, sm(t / 0.25)) : lerp(1, to[k], sm((t - 0.7) / 0.3));
    else if (SPOT.has(k.slice(1))) out[k] = (both ? t < 0.5 : from[put] > to[put]) ? from[k] : to[k];
    else out[k] = lerp(from[k], to[k], t);
  }
}

/** Whether this pose has a hand up over its shoulders: that comes down before the body does */
export function handUp(r: Rig): boolean {
  const f = solve(r);
  const shoulder = onCard(f.card, 0, 230)[1];
  return Math.max(f.nearHand[1], f.farHand[1]) > shoulder;
}

/** `u` (0..1) of the way from one pose to another when one of them is in a card and the other is not; `wait` is the share of it before the body moves. */
export function throughEdge(from: Rig, to: Rig, u: number, wait = 0): Rig {
  if (u >= 1) return to;
  const down = to.tuck > from.tuck;
  const at = (u - wait) / (1 - wait);
  const outside = down ? from : to;
  const legs = outside.legTop > 0.5 ? LEGS_OVER : 0;
  const out = blendRig(from, to, sm(down ? (at - legs) / (1 - legs) : at / (1 - legs)));
  if (legs > 0) {
    // sitting on the edge its legs are in front of it: over it with them first, then down into the card, and the other way about
    const over = sm(((down ? 1 - at : at) - (1 - legs)) / legs);
    out.legTop = over > 0 ? 1 : 0;
    if (over > 0) out.tuck = 0;
    for (const k of ['nFx', 'fFx', 'nKnee', 'fKnee', 'nPitch', 'fPitch'] as const) out[k] = outside[k];
    out.nLeg = outside.nLeg * lerp(LEGS_SHORT, 1, over);
    out.fLeg = outside.fLeg * lerp(LEGS_SHORT, 1, over);
    out.nFy = over > 0 ? lerp(out.hip, outside.nFy, over) : out.hip + FEET_UP;
    out.fFy = over > 0 ? lerp(out.hip, outside.fFy, over) : out.hip + FEET_UP;
  }
  const t = down ? sm(u / lerp(HOLD_AT, 1, wait)) : sm((u - PUSH_TILL) / (1 - PUSH_TILL));
  arm(NEAR_ARM, from, to, t, out);
  arm(FAR_ARM, from, to, t, out);
  out.paws = down ? lerp(from.paws, to.paws, sm((u - lerp(HOLD_AT, 1, wait)) / (HOLD_IN * (1 - wait)))) : lerp(from.paws, to.paws, sm((u - PUSH_TILL) / LET_GO_IN));
  return out;
}

/**
 * Taken by the hand out of a card: at once all of it is there, in front of the card. What was inside is still folded up
 * (the lower panel tipped, the legs behind it), and its top is where it was.
 */
export function pulledOut(r: Rig): Rig {
  const top = (q: Rig): number => onCard(solve(q).card, 0, CARD_H)[1];
  const free: Rig = { ...r, tuck: 0, paws: 0, lower: lerp(r.lower, 66, r.tuck) };
  const hip = r.hip + top(r) - top(free);
  const foot = (y: number): number => lerp(y, hip + FEET_UP, r.tuck);
  return { ...free, hip, nFy: foot(r.nFy), fFy: foot(r.fFy), nPut: 0, fPut: 0, nTop: 0, fTop: 0 };
}
