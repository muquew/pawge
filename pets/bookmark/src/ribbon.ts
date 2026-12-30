/**
 * Where its ribbon goes when it stretches it to something on the page, and what it lies on along the way. What it does of
 * its own accord must not run across words somebody may be reading: it looks for a place to stand from where the ribbon
 * gets to all the spots its work takes it to over blank page, and does without the trick if there is none.
 */
import type { EntityId, LocomotionSnapshot, PageSnapshot, Rect2D } from '@pawge/contracts';
import { wordRects } from '@pawge/kit-motion';
import { inPlainSight } from '@pawge/kit-skills';
import { RAISED_HAND } from './art/body.js';

type Platform = PageSnapshot['platforms'][number];

export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** Whoever holds the ribbon: where its feet are, which way it faces and how tall it stands */
export interface Holder extends Spot {
  readonly facing: 1 | -1;
  readonly h: number;
}

/**
 * 'over': out at the height of its own hand first and only then to the spot. A number: up (or down) along its own side
 * first, across at one of the heights the spot can be come in at (`End.dips`), and only at the end to the spot itself,
 * which is how it gets to the end of a line from the margin.
 */
export type RibbonWay = 'over' | number;

/** How far its ribbon stretches from its hand to what it works on (body heights) */
export const RIBBON_REACH = 4.5;
/** ... and of its own accord, sideways at most this much of the window: on a phone it would span the whole line */
const REACH_OF_WINDOW = 0.6;

/** The hand its ribbon is in when it leads it somewhere (the 'x-lead' pose) */
export function handOf(who: Holder): Spot {
  return { x: who.x + who.facing * who.h * RAISED_HAND.x, y: who.y - who.h * RAISED_HAND.y };
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smooth = (u: number): number => {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Something down there, not level with it */
export const under = (who: Holder, y: number): boolean => y > who.y + who.h * 0.1;

/** Points along the ribbon: it has corners to it when it runs along the margin */
const POINTS = 24;
const POINTS_BESIDE = 40;
/** How round the corners are (px at the size of a 72 px body) */
const CORNER_PX = 22;

/** A spot its ribbon goes to; `dips`: coming in from beside it, it runs this much lower (px), the first of them that is clear, and only rises to it at the end */
export interface End extends Spot {
  readonly dips?: readonly number[] | undefined;
}

/** `n` points along these straight pieces with their corners rounded off, as far as `k` of the way */
function rounded(corners: readonly Spot[], radius: number, n: number, k: number): Spot[] {
  const dense: Spot[] = [];
  corners.forEach((c, i) => {
    const [a, b] = [corners[i - 1], corners[i + 1]];
    if (!a || !b) return void dense.push(c);
    const [la, lb] = [Math.hypot(a.x - c.x, a.y - c.y), Math.hypot(b.x - c.x, b.y - c.y)];
    const r = Math.min(radius, la / 2, lb / 2);
    if (r < 0.5) return void dense.push(c);
    const [p, q] = [{ x: mix(c.x, a.x, r / la), y: mix(c.y, a.y, r / la) }, { x: mix(c.x, b.x, r / lb), y: mix(c.y, b.y, r / lb) }];
    for (let t = 0; t <= 1; t += 0.125) dense.push({ x: mix(mix(p.x, c.x, t), mix(c.x, q.x, t), t), y: mix(mix(p.y, c.y, t), mix(c.y, q.y, t), t) });
  });
  const at = [0];
  for (let i = 1; i < dense.length; i++) at.push((at[i - 1] ?? 0) + Math.hypot((dense[i]?.x ?? 0) - (dense[i - 1]?.x ?? 0), (dense[i]?.y ?? 0) - (dense[i - 1]?.y ?? 0)));
  const all = (at.at(-1) ?? 0) * clamp(k, 0, 1);
  let i = 1;
  return Array.from({ length: n }, (_, m) => {
    const want = (all * m) / (n - 1);
    while (i < dense.length - 1 && (at[i] ?? 0) < want) i++;
    const [a, b] = [dense[i - 1] ?? corners[0], dense[i] ?? corners[0]] as [Spot, Spot];
    const [d0, d1] = [at[i - 1] ?? 0, at[i] ?? 0];
    const t = d1 > d0 ? clamp((want - d0) / (d1 - d0), 0, 1) : 1;
    return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
  });
}

/** The ribbon from its hand to `k` of the way to the spot */
export function ribbonPath(way: RibbonWay, who: Holder, spot: End, k = 1): Spot[] {
  const hand = handOf(who);
  if (way !== 'over') {
    // the same way there however far out it is: it runs along the margin, not straight across to the spot
    const dip = spot.dips?.[way] ?? 0;
    const r = (CORNER_PX * who.h) / 72;
    const side = Math.sign(spot.x - hand.x);
    const run = Math.min(Math.abs(spot.x - hand.x), Math.max(4, Math.min(r, Math.abs(dip))));
    const corners = [hand, { x: hand.x, y: spot.y + dip }, ...(Math.abs(dip) < 2 ? [] : [{ x: spot.x - side * run * 0.5, y: spot.y + dip }]), { x: spot.x, y: spot.y }];
    return rounded(corners, r, POINTS_BESIDE, k);
  }
  const tip = { x: mix(hand.x, spot.x, k), y: mix(hand.y, spot.y, k) };
  const ahead = (tip.x - who.x) * who.facing;
  // to words under its feet, or on its other side but down there: straight down past its side and round under its
  // feet, or the ribbon would come out from between its legs
  const round = under(who, tip.y) ? 1 - smooth((ahead / who.h - 0.05) / 0.45) : 0;
  const mid = {
    x: mix(mix(hand.x, tip.x, 0.85), hand.x + who.facing * who.h * 0.12, round),
    y: mix(mix(hand.y, tip.y, 0.12), Math.max(tip.y, who.y + who.h * 0.4), round),
  };
  return Array.from({ length: POINTS }, (_, i) => {
    const t = i / (POINTS - 1);
    const u = 1 - t;
    return { x: u * u * hand.x + 2 * u * t * mid.x + t * t * tip.x, y: u * u * hand.y + 2 * u * t * mid.y + t * t * tip.y };
  });
}

/** What it is about to do with its ribbon: the spots its end goes to one after the other */
export interface Job {
  readonly spots: readonly End[];
  /** The line it works on, which it may lie on */
  readonly on?: Rect2D | undefined;
  /** So much of its end (px) is under the tool it holds */
  readonly tool: number;
}

/** Half the ribbon's width, pulled that thin (px at the size of a 72 px body) */
const HALF_WIDTH = 4;
/** A line box is taller than its letters: so much of it, top and bottom, is blank */
const LINE_BLANK = 0.18;
/** Words it may lie on along the way, all in all (px): a corner of a letter, not a word */
const SLIVER = 10;

/** The words and buttons on the page, but for the line it works on */
export function wordsBut(snap: PageSnapshot, own: Platform, rows: readonly Rect2D[], on: Rect2D | undefined): Rect2D[] {
  const mine = own.lines ?? [own.rect];
  const others = [...wordRects(snap).filter((w) => !mine.includes(w)), ...snap.avoidZones.map((z) => z.rect)];
  const mid = on ? on.y + on.height / 2 : NaN;
  return [...others.filter((w) => !on || w !== own.rect), ...rows.filter((r) => !(r.y < mid && r.y + r.height > mid))];
}

/** How much of the way to this spot lies on words (px) */
function crossed(way: RibbonWay, who: Holder, spot: End, tool: number, words: readonly Rect2D[]): number {
  const path = ribbonPath(way, who, spot);
  const pad = (HALF_WIDTH * who.h) / 72;
  let on = 0;
  let left = path.reduce((m, p, i) => m + (i === 0 ? 0 : Math.hypot(p.x - (path[i - 1]?.x ?? 0), p.y - (path[i - 1]?.y ?? 0))), 0) - tool;
  for (let i = 1; i < path.length && left > 0; i++) {
    const [a, b] = [path[i - 1] ?? spot, path[i] ?? spot];
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    // a piece at a time: a long straight run has its points far apart
    const n = Math.max(1, Math.ceil(far / 6));
    for (let j = 0; j < n && left > 0; j++) {
      const at = { x: mix(a.x, b.x, (j + 0.5) / n), y: mix(a.y, b.y, (j + 0.5) / n) };
      if (words.some((w) => at.x > w.x - pad && at.x < w.x + w.width + pad && at.y > w.y - pad + w.height * LINE_BLANK && at.y < w.y + w.height * (1 - LINE_BLANK) + pad)) on += far / n;
      left -= far / n;
    }
  }
  return on;
}

const waysTo = (spots: readonly End[]): RibbonWay[] => ['over', ...Array.from({ length: Math.max(1, ...spots.map((s) => s.dips?.length ?? 1)) }, (_, i) => i)];

/** The way there that lies on the least of the words, for what it was asked to do: it goes there whatever is in the way */
export function leastWay(who: Holder, spot: End, words: readonly Rect2D[]): RibbonWay {
  const all = waysTo([spot]).map((way) => ({ way, on: crossed(way, who, spot, 0, words) }));
  return all.reduce((m, w) => (w.on < m.on - SLIVER ? w : m)).way;
}

/** The way its ribbon gets there without crossing anything (null: there is none) */
function wayTo(who: Holder, job: Job, words: readonly Rect2D[]): RibbonWay | null {
  return waysTo(job.spots).find((way) => job.spots.every((s) => crossed(way, who, s, job.tool, words) <= SLIVER)) ?? null;
}

/** All of it within its ribbon's reach from there */
function withinReach(who: Holder, job: Job, windowWidth: number, slack = 1): boolean {
  return job.spots.every((s) => Math.abs(s.x - who.x) <= windowWidth * REACH_OF_WINDOW * slack && Math.hypot(s.x - who.x, s.y - who.y + who.h) <= who.h * RIBBON_REACH * slack);
}

/** How far to either side of its feet it reaches at the height of `y`, of its own accord (px; 0: not at all) */
export function sideways(who: Holder, y: number, windowWidth: number): number {
  const up = y - who.y + who.h;
  return Math.min(windowWidth * REACH_OF_WINDOW, Math.sqrt(Math.max(0, (who.h * RIBBON_REACH) ** 2 - up * up)));
}

/** Of a spot at least this much (px, either side) has to show */
const SPOT_SHOWS_PX = 8;

/** Something it could do from one place; `far`: how far off that is. `words`: what its ribbon must not cross on the way */
export interface Offer {
  readonly job: Job;
  readonly far: number;
  readonly words: () => readonly Rect2D[];
}

/** What there is to do standing there, best first */
export type JobAt = (who: Holder) => readonly Offer[];

/** A piece of work from one place, the way its ribbon goes and which way it faces for it */
export interface Plan extends Offer {
  readonly way: RibbonWay;
  readonly facing: 1 | -1;
}

const inSight = (snap: PageSnapshot, job: Job): boolean => job.spots.every((s) => inPlainSight(snap, { x: s.x - SPOT_SHOWS_PX, y: s.y - SPOT_SHOWS_PX, width: SPOT_SHOWS_PX * 2, height: SPOT_SHOWS_PX * 2 }));

/** What it can do from this very place: within reach, in plain sight, and nothing in the way */
export function planAt(snap: PageSnapshot, who: Holder, jobAt: JobAt): Plan | null {
  for (const offer of jobAt(who)) {
    if (!withinReach(who, offer.job, snap.viewport.width) || !inSight(snap, offer.job)) continue;
    const way = wayTo(who, offer.job, offer.words());
    if (way !== null) return { ...offer, way, facing: who.facing };
  }
  return null;
}

/** In the middle of it, with the page moving: it lets go when what it works on has moved out of reach or sight, or other words under its ribbon */
export function stillGoes(snap: PageSnapshot, who: Holder, plan: Offer & { readonly way: RibbonWay }): boolean {
  return withinReach(who, plan.job, snap.viewport.width, 1.1) && inSight(snap, plan.job) && plan.job.spots.every((s) => crossed(plan.way, who, s, plan.job.tool, plan.words()) <= SLIVER * 2);
}

/** Standing this near what it is to work on (share of the ribbon's reach) it needs no closer: it would only shuffle about */
const NEAR_ENOUGH = 0.6;
/** Of its own accord it walks at most this far for a seal (body heights): by the time it got there, the reader would have scrolled on */
const WALK_MAX = 6;
/** ... and this far to somebody who has stopped to read closely */
const WALK_FAR = 9;
/** Places it tries along a stretch, this far apart (body heights) */
const STEP = 0.7;
const STEPS = 3;

interface WorkPlace {
  /** What to stand on (null: nothing the page knows of, but it is there already) */
  readonly id: EntityId | null;
  readonly x: number;
  readonly here: boolean;
}

/**
 * Where it goes, of its own accord, to do this: the place nearest to it, along what it stands on or on another stand,
 * where its body covers no words, it is within its ribbon's reach and the ribbon crosses nothing. `clear` is the page
 * with only such places left to stand on. `stay`: it does not walk at all if it can do it from where it stands, however
 * far off that is. Null: nowhere, and then it does not set out at all.
 */
export function workPlace(snap: PageSnapshot, clear: PageSnapshot, loco: LocomotionSnapshot, h: number, spotAt: (x: number) => number, jobAt: JobAt, stay = false): WorkPlace | null {
  if (loco.stance !== 'grounded' || loco.offscreenDurationSec > 0) return null;
  const { top = 0, bottom = clear.viewport.height } = clear.viewport;
  const planned = (x: number, y: number): Plan | null => {
    // facing the way it came; to turn round it takes a step that way
    const came = Math.abs(x - loco.x) < 1 ? loco.facing : x < loco.x ? -1 : 1;
    for (const facing of facingsTo(x, spotAt(x), h, came)) {
      const at = planAt(snap, { x: facing === came ? x : x + (facing * TURN_STEP_PX * h) / 72, y, h, facing }, jobAt);
      if (at) return at;
    }
    return null;
  };
  const now = planned(loco.x, loco.y);
  if (now && (stay || now.far <= h * RIBBON_REACH * NEAR_ENOUGH)) return { id: loco.anchorPlatformId, x: loco.x, here: true };
  const most = h * (stay ? WALK_FAR : WALK_MAX);
  let best: (WorkPlace & { readonly d: number }) | null = null;
  for (const p of clear.platforms) {
    const here = p.id === loco.anchorPlatformId;
    const y = p.rect.y;
    if (p.perch === 'never' || y - h < top || y > bottom + 1 || (p.semantic === 'edge' && !here)) continue;
    for (const [a, b] of p.walkableSegments) {
      // along the window's bottom edge only as far as the words let it: not past a paragraph to its other side
      if (here && p.semantic === 'edge' && (loco.x < a - 1 || loco.x > b + 1)) continue;
      const near = clamp(spotAt(clamp(loco.x, a, b)), a, b);
      for (let k = 0; k <= STEPS * 2; k++) {
        const x = near + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * h * STEP;
        if (x < a || x > b || Math.hypot(x - loco.x, y - loco.y) > most) continue;
        const at = planned(x, y);
        // where it stands already beats a place a little nearer
        const d = at === null ? Infinity : at.far - (here ? h : 0);
        if (d < (best?.d ?? Infinity)) best = { id: p.id, x, here, d };
      }
    }
  }
  return best;
}

/** Standing this near above or below it (body heights), it stays the way it faces */
export const UNDER_FOOT = 0.35;

/** Which way it can face to work on something at `x`: towards it; with that right above or below it, either way, the way it faces already first */
export function facingsTo(from: number, x: number, h: number, now: 1 | -1): ReadonlyArray<1 | -1> {
  if (Math.abs(x - from) <= UNDER_FOOT * h) return now > 0 ? [1, -1] : [-1, 1];
  return x < from ? [-1] : [1];
}

/** A step this long (px at the size of a 72 px body) turns it round on the spot: any shorter and it counts as there already */
export const TURN_STEP_PX = 14;

/** Line height to go by when a block's own is not known (px) */
const LINE_PX = 24;

/** The lines of a block, as near as the snapshot knows them: it only tells the last one apart from the rest */
export function rowsOf(p: Platform): Rect2D[] {
  const rects = p.lines ?? [p.rect];
  const tall = rects.length > 1 ? Math.min(...rects.map((r) => r.height)) : LINE_PX;
  return rects.flatMap((r) => {
    const n = Math.max(1, Math.round(r.height / Math.max(8, tall)));
    return Array.from({ length: n }, (_, i) => ({ x: r.x, y: r.y + (r.height * i) / n, width: r.width, height: r.height / n }));
  });
}
