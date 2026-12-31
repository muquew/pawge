/**
 * The Bookmark Sprite's six skills. Most of them answer something the reader just did, as far as the page shows it
 * (kit-skills ReaderWatch: geometry and signals only, no page text): finishing a section gets a stamp, stopping to
 * read closely gets a highlight or the magnifier, coming back to the tab gets the dog-ear it kept for you, and a new
 * page gets a page-turning somersault. The paper plane is how it travels when where it wants to go is far away.
 *
 * Each skill reports a low score when nothing has happened (so the menu and the target picker still work) and a
 * score of at least TRIGGERED when its moment has come; the mind casts it then (pet.ts, triggeredSkillIntent).
 * Effects go through the kit's verb effectors, which fall back to the overlay tier or pose-only on their own.
 */
import type { EntityId, InteractionVerb, LocomotionSnapshot, PageSnapshot, PlatformSemantic, Rect2D, SkillDefinition, SkillExecutionContext } from '@pawge/contracts';
import { withHeadroom, wordRects } from '@pawge/kit-motion';
import { bubbleAnchor, createSkillEffects, FOLD_MAX_PX, FOLD_MAX_RATIO, goToStand, inPlainSight, isReading, isWritten, LABEL_SEAL_LANDING, labelSealWidth, lensRadius, paceTo, pickTarget, readAround, ReaderWatch, readingSpot, rectInside, sceneAround, sectionEnd, standsIn, standsNear, strokeAt, type StandChoice, type VerbEffects } from '@pawge/kit-skills';
import { FOLD_SEC, LEADING_CARD, UNFOLD_SEC, watch } from './art/body.js';
import { drawRibbon } from './art/ribbon.js';
import { BOOKMARK_CHARACTER, BOOKMARK_PAINT_BOX, BOOKMARK_VOICE } from './character.js';
import { facingsTo, handOf, leastWay, planAt, RIBBON_REACH, ribbonPath, rowsOf, sideways, smooth, stillGoes, TURN_STEP_PX, under, UNDER_FOOT, wordsBut, workPlace, type End, type Holder, type JobAt, type Offer, type Plan, type RibbonWay, type Spot } from './ribbon.js';

type Platform = PageSnapshot['platforms'][number];

/** Vermilion seal ink and the brand's highlighter yellow */
export const STAMP_INK = 'rgba(212, 65, 43, 0.88)';
export const HIGHLIGHT_INK = 'rgba(255, 225, 74, 0.46)';

/** A skill whose moment has come scores at least this (the mind's trigger threshold is 0.8). */
export const TRIGGERED = 0.95;
/** Coming back to the tab comes round once in a while, the end of a section every minute or two: it goes first. */
const TRIGGERED_FIRST = 1;
/** Scores when nothing happened are scaled down to stay well under the trigger threshold. */
const RESTING = 0.15;
/** ... and to under what it does on a whim (the mind's habit threshold is 0.05) where that would come to nothing. */
const IDLE = 0.01;
/** How long each kind of moment stays fresh. */
const RETURN_FRESH_MS = 12_000;
const ROUTE_FRESH_MS = 6_000;
/** What it leaves on the page (a seal, a highlighted line) stays this long (seconds) */
const MARK_STAYS_SEC = 16;
/** Scrolling has to have settled this long before the sprite moves in to stamp. */
const STAMP_SETTLE_MS = 1_200;
/** A pause this long on body text is close reading (highlight); on code, a shorter one is enough (magnifier). */
const CLOSE_READ_MS = 6_000;
const CODE_READ_MS = 3_500;
/** After this long without scrolling the reader has probably stepped away; no more reactions to that pause. */
const PAUSE_STALE_MS = 40_000;
/** The paper plane is for trips at least this far, sideways. */
const PLANE_MIN_PX = 320;

const MASS = BOOKMARK_CHARACTER.heightPx / 72;

/** Read afresh after every await (a plain `ctx.signal.aborted` stays narrowed to false across awaits) */
const aborted = (ctx: SkillExecutionContext): boolean => ctx.signal.aborted;

function platformOf(ctx: SkillExecutionContext, id: EntityId | null = ctx.targetPlatformId): Platform | undefined {
  return id === null ? undefined : ctx.world.getSnapshot().platforms.find((p) => p.id === id);
}

/** On its feet the top of its head is about this far up (body heights) */
const HEAD_UP = 1.07;

/**
 * Call out a line (bubble over the head). Just landed or still sitting it is about to straighten up: the line goes where
 * its head will be then. High up in the window there may be room for it only until then, and it would be gone in a flash.
 */
function call(ctx: SkillExecutionContext, key: string): void {
  const a = bubbleAnchor(ctx.puppet);
  const s = ctx.locomotion.getState();
  if (a) ctx.world.bubble.show(a.x, Math.min(a.y, s.y - HEAD_UP * tallIn(s)), { key, durationMs: 1600, optional: true });
}

/**
 * The line of a skill that answers someone reading: only when you asked for it. Of its own accord it works in silence. It
 * gets to most of what it sets out for, a line over every one is chatter, and what it leaves on the words speaks for itself.
 */
function callIfAsked(ctx: SkillExecutionContext, key: string): void {
  if (ctx.origin === 'user') call(ctx, key);
}

/** How far along the page (x) it is to stand, up on this */
type Along = (stand: Platform) => number;

/** Walk to a point under the target (ratio across its width, or wherever that is for the stand it ends up on) */
async function approach(ctx: SkillExecutionContext, to: number | Along, nearX?: number): Promise<void> {
  const p = platformOf(ctx);
  if (p) await approachBelow(ctx, p, typeof to === 'number' ? () => p.rect.x + p.rect.width * to : to, nearX);
}

/** Up on a sheet its hands reach down to the corner from this far along it (body heights), clear of the part that folds */
const ARM = 0.55;
/** This near that spot (px) and facing the corner, it is there already */
const BY_CORNER_PX = 8;

/** How far along the page (x) it takes hold of the top right corner of this */
const cornerX = (r: Rect2D, h: number): number => r.x + r.width * Math.min(0.96, Math.max(0.5, 1 - (h * ARM) / Math.max(1, r.width)));

/** Where to stand for that corner: up on it, or, with no room at that end of it, on whatever there is within its arms' reach of the corner, nearest first */
function cornerStands(snap: PageSnapshot, p: Platform, h: number): StandChoice[] {
  const { x, y, width } = p.rect;
  const up = { id: p.id, x: cornerX(p.rect, h) };
  if (p.walkableSegments.some(([, b]) => x + width - b <= h * REACH_SIDE)) return [up];
  const beside = snap.platforms.flatMap((q) => {
    if (q.id === p.id || q.semantic === 'edge' || q.perch === 'never') return [];
    return q.walkableSegments.map(([a, b]) => ({ id: q.id, x: clamp(x + width, a, b), y: q.rect.y }));
  });
  const far = (c: { readonly x: number; readonly y: number }): number => Math.hypot(x + width - c.x, y - c.y);
  return [...beside.filter((c) => far(c) <= h * REACH_SIDE).sort((a, b) => far(a) - far(b)), up];
}

/** Standing at (x, y), up on the sheet or beside it, its hands reach the corner */
const atCorner = (r: Rect2D, x: number, y: number, h: number): boolean => Math.hypot(r.x + r.width - x, r.y - y) <= Math.max(h * REACH_SIDE, r.x + r.width - cornerX(r, h) + 2);

/** To the corner of a sheet, and round to face it: straight there, in as few steps as it takes. `leap`: see goToStand */
async function approachCorner(ctx: SkillExecutionContext, p: Platform, leap: boolean): Promise<void> {
  const loco = ctx.locomotion;
  const sc = ctx.world.viewport.scale;
  const h = BOOKMARK_CHARACTER.heightPx * sc;
  const step = TURN_STEP_PX * sc;
  const s = loco.getState();
  const on = s.anchorPlatformId === p.id && s.stance === 'grounded';
  const from = s.x - cornerX(p.rect, h);
  if (on && Math.abs(from) <= BY_CORNER_PX * sc && s.facing > 0) {
    // caught just as it was strolling by: stop here
    if (s.inTransit) loco.moveToPoint(s.x);
    return;
  }
  // coming back along the top from the end of it, it goes a step past the spot, to turn round there
  const past = on && from > 0 ? step : 0;
  // on its own it covers no words and does not crowd a companion: a stand is no good if that keeps it out of reach of the
  // corner. Better to know before it sets out. And it goes to the spot found clear, not on to the corner over the words
  const auto = ctx.origin === 'auto';
  const clear = auto ? (loco.clearGround?.() ?? null) : null;
  const free = (id: EntityId | null, x: number): boolean => !auto || !ctx.world.getPeers().some((o) => o.anchorPlatformId === id && Math.abs(o.x - x) < h);
  const stands = cornerStands(ctx.world.getSnapshot(), p, h).flatMap(({ id, x: want = 0 }) => {
    const q = clear?.platforms.find((o) => o.id === id);
    const spots = clear === null ? [want] : (q?.walkableSegments ?? []).map(([a, b]) => clamp(want, a, b)).filter((x) => q !== undefined && atCorner(p.rect, x, q.rect.y, h));
    const [x] = spots.filter((x) => free(id, x)).sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
    return x === undefined ? [] : [{ id, x }];
  });
  const up = (stands.find((c) => c.id === p.id)?.x ?? cornerX(p.rect, h)) - p.rect.x;
  // along the card it is on, it runs past whatever words there are on the way: where it ends up is clear of them
  const passing = on && leap && auto;
  const there = await goToStand(ctx, stands.map((c) => ({ id: c.id, x: c.x - past })), 10, passing ? 'only' : ctx.origin === 'user', leap);
  if (aborted(ctx)) return;
  const { rect } = platformOf(ctx) ?? p;
  const spot = Math.min(cornerX(rect, h), rect.x + up);
  if (!there) {
    // on its own it covers no words, and there may be no way up without: along to the corner on what it stands on, if that
    // brings it near enough. A few steps to the end of some other card, to stand there and do nothing, are worse than none
    const { x, y, anchorPlatformId } = loco.getState();
    const ground = (loco.clearGround?.() ?? ctx.world.getSnapshot()).platforms.find((q) => q.id === anchorPlatformId);
    const ends = (ground?.walkableSegments ?? []).filter(([a, b]) => x >= a - 1 && x <= b + 1).map(([a, b]) => clamp(spot, a, b));
    if (auto && ends.some((at) => atCorner(rect, at, y, h) && free(anchorPlatformId, at)) && loco.moveToPoint(spot)) await ctx.waitUntilArrived(6);
    return;
  }
  // some words over the top edge stopped it far short of the corner: asked for, it goes on past them, not folding it from there
  if (ctx.origin === 'user' && loco.getState().anchorPlatformId === p.id && rect.x + rect.width - loco.getState().x > h * REACH_SIDE) {
    if (!(await goToStand(ctx, [{ id: p.id, x: spot }], 10, 'only')) || aborted(ctx)) return;
  }
  const at = loco.getState();
  if (at.anchorPlatformId !== p.id || (at.facing > 0 && past === 0)) return;
  if (at.x > spot - step / 2 && loco.moveToPoint(spot - step)) await ctx.waitUntilArrived(2);
  if (!aborted(ctx) && loco.moveToPoint(spot)) await ctx.waitUntilArrived(2);
}

/** How far below the words it can stand and still work on them (in body heights, from the bottom of the words) */
const REACH_BELOW = 2.2;
/** Under the words and this close (in body heights) beats standing on top of their box */
const CLOSE_BELOW = 1;
/** How far past either end of the words (in body heights): just beside the end of a paragraph is close enough */
const REACH_SIDE = 1.2;
/** This close (in body heights) to the spot it was walking to counts as there */
const NEAR_ENOUGH = 0.3;
/** Work on one spot of the words (the seal after the last word): within this many body heights of it, either side */
const REACH_SPOT = 1.4;

/**
 * With nowhere clear to stand under the words yet (their card has only just scrolled in or opened), look again: this
 * many looks in all, and only the last one settles for a spot where it covers some of them. With the page all read there
 * is nothing more to turn up: one look, and it gets on with it
 */
const LOOKS = 3;
const LOOK_AGAIN_SEC = 0.3;

/** What there is to stand on just below the words, in no particular order */
function groundBelow(ctx: SkillExecutionContext, p: Platform): Platform[] {
  const r = p.rect;
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const vis = ctx.world.viewport.visible;
  return ctx.world.getSnapshot().platforms.filter((q) => q.id !== p.id && q.semantic !== 'edge' && q.perch !== 'never' && q.rect.y <= vis.y + vis.height && q.rect.y >= r.y + r.height - 2 && q.rect.y <= r.y + r.height + REACH_BELOW * h && q.rect.x < r.x + r.width && q.rect.x + q.rect.width > r.x);
}

/**
 * Up on the box the words are in already, only not within reach of the spot it works on (`nearX`): where to along the top
 * of that. A few steps rather than all the way round to come up from underneath. Null: not up there, or it would stand in
 * front of other words.
 */
function alongTop(ctx: SkillExecutionContext, p: Platform, along: Along, nearX: number | undefined): number | null {
  const s = ctx.locomotion.getState();
  const on = platformOf(ctx, s.anchorPlatformId);
  if (nearX === undefined || !on || s.y > p.rect.y + 2 || !inReach(ctx, p)) return null;
  const want = along(on);
  const most = (REACH_SPOT - 0.1) * tallIn(s);
  return clearSpot(ctx, on, [[want, want]]) ?? clearSpot(ctx, on, [[nearX - most, nearX + most]]);
}

/**
 * To the words from underneath: onto whatever it can stand on just below them (the line under a paragraph, the card a
 * code block sits in), or onto the words themselves; nearest first. Then along to its spot there (`along`).
 */
async function approachBelow(ctx: SkillExecutionContext, target: Platform, along: Along, nearX?: number): Promise<void> {
  const now = (): Platform => platformOf(ctx, target.id) ?? target;
  // the page has just jumped here: what there is to stand on turns up in a moment
  await readAround(ctx, () => inReach(ctx, now(), nearX) || alongTop(ctx, now(), along, nearX) !== null || groundBelow(ctx, now()).some((q) => q.walkableSegments.length > 0), () => nearX ?? along(now()));
  if (aborted(ctx)) return;
  const p = now();
  for (let look = 1, last = false; !last && !aborted(ctx); look++) {
    if (look > 1) await ctx.waitSeconds(LOOK_AGAIN_SEC);
    last = look === LOOKS || ctx.world.getSnapshot().signals.stillReading === false;
    if (aborted(ctx) || (await standBelow(ctx, p, along, nearX, last))) break;
  }
  if (aborted(ctx) || inReach(ctx, p, nearX) || ctx.locomotion.getState().anchorPlatformId === p.id) return;
  // nothing underneath to stand on: onto the words themselves
  if (ctx.locomotion.navigateToPlatform(p.id, { x: along(p), anchorRatio: clamp((along(p) - p.rect.x) / Math.max(1, p.rect.width), 0, 1) })) await ctx.waitUntilArrived(10);
}

/** One go at it; false when it found nowhere to stand there (worth another look), whether or not it is in reach */
async function standBelow(ctx: SkillExecutionContext, p: Platform, along: Along, nearX: number | undefined, last: boolean): Promise<boolean> {
  const r = p.rect;
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  let there = true;
  const steps = inReach(ctx, p, nearX) ? null : alongTop(ctx, p, along, nearX);
  if (steps !== null && ctx.locomotion.moveToPoint(steps, { speed: 'run' })) {
    await ctx.waitUntilArrived(6);
    if (aborted(ctx) || inReach(ctx, p, nearX)) return true;
  }
  // already on the box the words are in: it works from up there, clear of them, rather than climb down in front of the
  // very line it reads, or go for a stroll underneath first
  if (!inReach(ctx, p, nearX)) {
    const snap = ctx.world.getSnapshot();
    // inside the card (demo scene) the words are in: never from the card next door
    const scene = sceneAround(snap, r);
    const all = groundBelow(ctx, p);
    const mine = all.filter((q) => scene === null || (q.id !== scene.id && rectInside(scene.rect, q.rect)));
    // nearest to the spot it works on: of two buttons side by side under a headline, the one under the end of it
    const far = (q: Platform): number => q.rect.y + Math.max(0, q.rect.x - along(q), along(q) - (q.rect.x + q.rect.width));
    const below = (mine.length > 0 ? mine : all).sort((a, b) => far(a) - far(b));
    const at = (q: Platform): number => Math.min(0.95, Math.max(0.05, (along(q) - q.rect.x) / Math.max(1, q.rect.width)));
    // a line far down the page comes after the box itself: from up there it has the words right at its feet, instead of
    // hopping over the box, down to that line and back
    const close = (q: Platform): boolean => q.rect.y <= r.y + r.height + CLOSE_BELOW * h;
    const stands = [...below.filter(close), p, ...below.filter((q) => !close(q))];
    const went = await goToStand(ctx, stands.map((q) => ({ id: q.id, x: q.rect.x + q.rect.width * at(q), anchorRatio: at(q) })), 10, last && ctx.origin === 'user');
    const on = ctx.locomotion.getState().anchorPlatformId;
    there = went && stands.some((q) => q.id === on);
  }
  if (aborted(ctx) || !there) return there;
  // along to the spot; where that is right under the words (it can't stand there), just past either end of them
  const hw = h * 0.6;
  // a step or two short of it will do: shuffling a few pixels one way and back reads as a twitch
  const here = ctx.locomotion.getState();
  const wantX = along(platformOf(ctx, here.anchorPlatformId) ?? p);
  if (Math.abs(here.x - wantX) < h * NEAR_ENOUGH) {
    // caught just as it was strolling by: stop here
    if (here.inTransit) ctx.locomotion.moveToPoint(here.x);
    return true;
  }
  for (const x of [wantX, r.x + r.width + hw, r.x - hw]) {
    if (!ctx.locomotion.moveToPoint(x, { speed: paceTo(ctx, x) })) continue;
    await ctx.waitUntilArrived(6);
    break;
  }
  return true;
}

/**
 * Close enough to work on the target, and in sight: standing (not hidden behind the sticky header or off screen) with
 * its feet across the target's width and within about a body height of its box. A highlight or a lens drawn while
 * the pet stands somewhere else reads as the page doing it by itself.
 */
function inReach(ctx: SkillExecutionContext, p: Platform, nearX?: number): boolean {
  const s = ctx.locomotion.getState();
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const r = p.rect;
  if (s.stance !== 'grounded' || s.offscreenDurationSec > 0) return false;
  const snap = ctx.world.getSnapshot();
  if (s.anchorPlatformId !== p.id) {
    if (!standsIn(snap, sceneAround(snap, r), s.anchorPlatformId)) return false;
    // on something under (or over) the words, not in the column next to them: a card beside a paragraph is
    // inside the same hero block, but a highlight drawn from there reads as the page doing it by itself
    const a = snap.platforms.find((q) => q.id === s.anchorPlatformId);
    if (!a || a.rect.x >= r.x + r.width || a.rect.x + a.rect.width <= r.x) return false;
  }
  if (nearX !== undefined && Math.abs(s.x - nearX) > h * REACH_SPOT) return false;
  return s.x > r.x - h * REACH_SIDE && s.x < r.x + r.width + h * REACH_SIDE && s.y > r.y - h * 0.8 && s.y < r.y + r.height + h * REACH_BELOW + 2;
}

/** After the approach: close enough to work on the target (on `nearX` of it, if given)? If not, nothing is drawn: it couldn't get there. */
function reach(ctx: SkillExecutionContext, nearX?: number): boolean {
  const p = platformOf(ctx);
  return !ctx.signal.aborted && p !== undefined && inReach(ctx, p, nearX);
}

/** How far up from its feet its hand is, held out (body heights) */
const HAND_UP = 1.08;

/** How tall it stands on this page (a site can show it larger or smaller) */
const tallIn = (loco: LocomotionSnapshot): number => BOOKMARK_CHARACTER.heightPx * (loco.scale ?? 1);

/** The page with only those places left to stand on where its body covers no words (cached per frame) */
function clearOf(snap: PageSnapshot, h: number): PageSnapshot {
  return withHeadroom(snap, h * BOOKMARK_PAINT_BOX.above, h * BOOKMARK_PAINT_BOX.halfWidth);
}

/** An answer worked out once for as long as nothing on the page moves and it stands where it did: it is asked every frame while the reader is still */
function sameAsLast<T>(work: (snap: PageSnapshot, loco: LocomotionSnapshot, p: Platform) => T): (snap: PageSnapshot, loco: LocomotionSnapshot, p: Platform) => T {
  let asked: { readonly on: PageSnapshot['platforms']; readonly from: string; readonly got: Map<EntityId, T> } | null = null;
  return (snap, loco, p) => {
    const from = [Math.round(loco.x / 4), Math.round(loco.y / 4), loco.facing, loco.stance, loco.anchorPlatformId, loco.offscreenDurationSec > 0].join();
    if (asked?.on !== snap.platforms || asked.from !== from) asked = { on: snap.platforms, from, got: new Map() };
    const known = asked.got.get(p.id);
    if (known !== undefined) return known;
    const now = work(snap, loco, p);
    asked.got.set(p.id, now);
    return now;
  };
}

/**
 * Whether it could work on these words of its own accord: they are within its ribbon's reach from here, or there is
 * somewhere clear to stand on them, right under them or just past either end. A lead beside a headline that pets keep clear of is neither: it
 * would set out for it and give up, the reader would get nothing, and the next answer would be a minute away.
 */
function comesTo(snap: PageSnapshot, loco: LocomotionSnapshot, p: Platform): boolean {
  const h = tallIn(loco);
  const r = p.rect;
  const { top = 0, bottom: floor = snap.viewport.height } = snap.viewport;
  // to the words themselves, not the box they are in: a short last line ends a long way before it does (see ribbonReach)
  const hand = loco.y - h * HAND_UP;
  const near = (w: Rect2D): boolean => {
    const [y0, y1] = [Math.max(w.y, top), Math.min(w.y + w.height, floor)];
    return y1 > y0 && Math.hypot(Math.max(0, w.x - loco.x, loco.x - w.x - w.width), Math.max(0, y0 - hand, hand - y1)) <= h * RIBBON_REACH;
  };
  if (loco.stance === 'grounded' && loco.offscreenDurationSec === 0 && (p.lines ?? [r]).some(near)) return true;
  const bottom = r.y + r.height;
  const side = h * REACH_SIDE;
  return clearOf(snap, h).platforms.some((q) => {
    if (q.semantic === 'edge' || q.perch === 'never' || q.rect.y <= top || q.rect.y > floor) return false;
    if (q.id === p.id) return q.walkableSegments.length > 0;
    // under the words, not in the column next to them (see inReach)
    if (q.rect.x >= r.x + r.width || q.rect.x + q.rect.width <= r.x) return false;
    return q.walkableSegments.some(([a, b]) => a < r.x + r.width + side && b > r.x - side) && q.rect.y >= bottom - 2 && q.rect.y <= bottom + REACH_BELOW * h;
  });
}

/** On its feet, where the visitor can see it */
function inSight(ctx: SkillExecutionContext): boolean {
  const s = ctx.locomotion.getState();
  const vis = ctx.world.viewport.visible;
  return s.stance === 'grounded' && s.offscreenDurationSec === 0 && s.y > vis.y && s.y <= vis.y + vis.height;
}

/**
 * The visitor picked this very spot and there is nothing to stand on beside it (a paragraph in the middle of a page):
 * it does it from a distance, with its ribbon, rather than not at all. Further away than the ribbon looks right, it
 * goes to the nearest place first where its body covers no words. False if it is out of sight, or acts on its own.
 */
async function fromAfar(ctx: SkillExecutionContext, at: { readonly x: number; readonly y: number }): Promise<boolean> {
  if (ctx.origin !== 'user' || aborted(ctx)) return false;
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const s = ctx.locomotion.getState();
  if (!inSight(ctx) || Math.hypot(s.x - at.x, s.y - h - at.y) > h * RIBBON_REACH) {
    const vis = ctx.world.viewport.visible;
    await readAround(ctx, () => standsNear(ctx.world.getSnapshot(), vis, at).length > 0);
    if (aborted(ctx)) return false;
    const snap = ctx.world.getSnapshot();
    const clear = standsNear(ctx.locomotion.clearGround?.() ?? snap, vis, at);
    // none at all (a phone packed with words, only a tab bar to stand on): in front of a few words then, it was asked to come
    await goToStand(ctx, (clear.length > 0 ? clear : standsNear(snap, vis, at)).slice(0, 8), 10);
  }
  return !aborted(ctx) && inSight(ctx) && targetShows(ctx);
}

/** The target is still in the window: the visitor picked it, then may have scrolled on while the pet was on its way */
function targetShows(ctx: SkillExecutionContext): boolean {
  const p = platformOf(ctx);
  const vis = ctx.world.viewport.visible;
  return p !== undefined && Math.min(p.rect.y + p.rect.height, vis.y + vis.height) - Math.max(p.rect.y, vis.y) > SEAL_SHOWS_PX;
}

/** Of a seal at least this much (px, either side of its middle) has to show */
const SEAL_SHOWS_PX = 8;

/** Itself, holding its ribbon out */
function holding(ctx: SkillExecutionContext): Holder {
  const s = ctx.locomotion.getState();
  return { x: s.x, y: s.y, facing: s.facing, h: BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale };
}

/** What it can do from where it stands now, for a trick of its own */
function planHere(ctx: SkillExecutionContext, spotAt: (x: number) => number, jobAt: JobAt): Plan | null {
  if (!inSight(ctx)) return null;
  const who = holding(ctx);
  for (const facing of facingsTo(who.x, spotAt(who.x), who.h, who.facing)) {
    const plan = planAt(ctx.world.getSnapshot(), { ...who, facing, x: facing === who.facing ? who.x : who.x + facing * TURN_STEP_PX * ctx.world.viewport.scale }, jobAt);
    if (plan) return plan;
  }
  return null;
}

/** The words have moved on by the time it gets there: it goes after them this far (body heights), and leaves them be if they are further */
const STEP_AFTER = 2.5;

/**
 * Of its own accord: walks up to where it can do its trick without its ribbon crossing anything (`spotAt`: how far along
 * the thing it works on is, for someone standing at x). If the reader has scrolled on by the time it gets there, it goes
 * after it once more. Null: no such place, or no way there.
 */
async function walkUpToWork(ctx: SkillExecutionContext, spotAt: (x: number) => number, jobAt: JobAt, stay = false): Promise<Plan | null> {
  const loco = ctx.locomotion;
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  for (let go = 0; go < 2; go++) {
    const snap = ctx.world.getSnapshot();
    const at = workPlace(snap, loco.clearGround?.() ?? snap, loco.getState(), h, spotAt, jobAt, stay);
    if (!at) return null;
    // the page moved while it was on its way: a step or two further it goes, not all the way back across the page again
    if (go > 0 && (!at.here || Math.abs(at.x - loco.getState().x) > h * STEP_AFTER)) return null;
    if (!at.here) {
      const r = platformOf(ctx, at.id)?.rect;
      if (!r || at.id === null || !(await goToStand(ctx, [{ id: at.id, x: at.x, anchorRatio: (at.x - r.x) / Math.max(1, r.width) }], 10))) return null;
      // a step or two short of it will do: shuffling a few pixels one way and back reads as a twitch
    } else if (Math.abs(at.x - loco.getState().x) >= h * NEAR_ENOUGH && loco.moveToPoint(at.x)) await ctx.waitUntilArrived(8);
    if (aborted(ctx)) return null;
    const plan = planHere(ctx, spotAt, jobAt);
    if (plan) return plan;
  }
  return null;
}

/** Of its own accord it looks the words over this long before it does anything to them (s): the reader is about to read on */
const LOOK_OVER_SEC = 0.9;

/** Of its own accord it doesn't begin on a page that is moving, or was a moment ago (ms) */
const PAGE_STILL_MS = 250;
const moving = (ctx: SkillExecutionContext): boolean => ctx.world.getSnapshot().signals.msSinceScroll < PAGE_STILL_MS;

/** Lets a trick of its own be before anything has shown: that was no answer to the reader, and the next time they stop is as good */
async function letBe(ctx: SkillExecutionContext): Promise<void> {
  ctx.setStage('approach');
  ctx.setPoseAndExpr('idle', 'curious');
  await ctx.waitSeconds(0.4);
}

/** Ready to begin a trick of its own: the way from where it stands. Null, and it lets it be, if the reader has read on in the meantime */
async function readyFrom(ctx: SkillExecutionContext, spotAt: (x: number) => number, jobAt: JobAt): Promise<Plan | null> {
  const plan = moving(ctx) ? null : planHere(ctx, spotAt, jobAt);
  if (!plan) await letBe(ctx);
  return plan;
}

/** Turns round first if it has its back to that side: what it is about to do, it does in front of it */
async function faceTo(ctx: SkillExecutionContext, side: number): Promise<void> {
  const s = ctx.locomotion.getState();
  const dir = side < 0 ? -1 : 1;
  if (s.facing !== dir && s.stance === 'grounded' && ctx.locomotion.moveToPoint(s.x + dir * TURN_STEP_PX * ctx.world.viewport.scale)) await ctx.waitUntilArrived(1);
}

/** Whether a place is above its middle: it looks up at that with its head back, and bends over to see one below */
function overhead(ctx: SkillExecutionContext, y: number): boolean {
  return y < ctx.locomotion.getState().y - BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale * 0.5;
}

/** The middle of the part of the target on screen */
function middleOf(ctx: SkillExecutionContext, p: Platform): { x: number; y: number } {
  const vis = ctx.world.viewport.visible;
  const mid = (a: number, b: number, lo: number, hi: number): number => (Math.max(a, lo) + Math.min(b, hi)) / 2;
  return { x: mid(p.rect.x, p.rect.x + p.rect.width, vis.x, vis.x + vis.width), y: mid(p.rect.y, p.rect.y + p.rect.height, vis.y, vis.y + vis.height) };
}

/** Common frame: make the effectors, check for abort between stages, release in finally. */
function stage(ctx: SkillExecutionContext): { readonly fx: VerbEffects; readonly stopped: () => boolean } {
  return { fx: createSkillEffects(ctx, { massFactor: MASS, voice: BOOKMARK_VOICE }), stopped: () => ctx.signal.aborted };
}

function semanticIs(...allowed: PlatformSemantic[]): (p: Platform) => boolean {
  return (p) => allowed.includes(p.semantic);
}

function only(filter: (p: Platform, snap: PageSnapshot) => boolean, reasonKey: string): NonNullable<SkillDefinition['canTarget']> {
  return (id, snapshot) => {
    const p = snapshot.platforms.find((q) => q.id === id);
    return p && filter(p, snapshot) ? true : { reasonKey };
  };
}

/** `id` as a target for these verbs, if the material table and the anchoring rule allow it. */
function asTarget(verbs: ReadonlyArray<InteractionVerb>, snap: PageSnapshot, loco: LocomotionSnapshot, id: EntityId | undefined, allowAnchored: boolean): EntityId | null {
  if (id === undefined) return null;
  return pickTarget(verbs, snap, loco, { allowAnchored, filter: (p) => p.id === id }).targetId;
}

interface ReactiveOptions {
  readonly score?: number;
  readonly rest?: (snap: PageSnapshot, loco: LocomotionSnapshot, nearest: EntityId | null) => EntityId | null | undefined;
  readonly gets?: (snap: PageSnapshot, loco: LocomotionSnapshot, p: Platform) => boolean;
}

/**
 * Scoring for a skill that answers the reader: `moment` says whether its moment has come and where to do it
 * (`can`: whether a platform would do, so it can settle for the next one along instead of the one it stands on);
 * otherwise, at a resting score, where someone who asks for it without saying where would want it (`rest`), or the
 * nearest fitting target. Where it could not do it of its own accord (`gets`) the score is next to nothing: whoever asks
 * for it still gets it, but it does not set out on a whim only to give up.
 */
function reactive(
  reader: ReaderWatch,
  verbs: ReadonlyArray<InteractionVerb>,
  filter: (p: Platform) => boolean,
  allowAnchored: boolean,
  moment: (snap: PageSnapshot, can: (p: Platform) => boolean, loco: LocomotionSnapshot) => Platform | null,
  { score = TRIGGERED, rest, gets }: ReactiveOptions = {},
): SkillDefinition['scoreSuitability'] {
  return (snap, loco) => {
    reader.observe(snap);
    const at = moment(snap, (p) => asTarget(verbs, snap, loco, p.id, allowAnchored) !== null, loco);
    const target = at && filter(at) ? asTarget(verbs, snap, loco, at.id, allowAnchored) : null;
    if (target !== null) return { targetId: target, score };
    const r = pickTarget(verbs, snap, loco, { allowAnchored, filter });
    const targetId = asTarget(verbs, snap, loco, rest?.(snap, loco, r.targetId) ?? undefined, allowAnchored) ?? r.targetId;
    const p = gets && snap.platforms.find((q) => q.id === targetId);
    return { targetId, score: r.score * (p && !gets(snap, loco, p) ? IDLE : RESTING) };
  };
}

/** Pauses in scrolling, one reaction per pause per skill. */
class PauseGate {
  #run = 0;
  constructor(private readonly reader: ReaderWatch) {}
  open(snap: PageSnapshot, minMs: number): boolean {
    const since = snap.signals.msSinceScroll;
    return this.reader.scrollRuns > this.#run && since >= minMs && since < PAUSE_STALE_MS;
  }
  use(): void {
    this.#run = this.reader.scrollRuns;
  }
}

/** The round seal lands 1.3 times its size before settling. */
const SEAL_LANDING = 1.3;

/** The read seal is this many times as tall as the line it closes, within these bounds (px). */
const LABEL_SEAL_LINE = 1.1;
const LABEL_SEAL_MIN_PX = 16;
const LABEL_SEAL_MAX_PX = 30;
/** Gap between the last word and the seal (px). */
const LABEL_SEAL_GAP = 7;

export interface SealSpot {
  readonly at: { x: number; y: number };
  /** Round seal: its radius; text seal: half its height. */
  readonly radius: number;
  /** Set when the seal is a text seal (the "read" chop, as in the still picture). */
  readonly label?: string;
  /** No blank after the last word at all: even the smallest seal lands on its letters. */
  readonly onWords?: boolean;
}

/** Letters end above the bottom of their line box: a seal may come this far (share of the box) into the line above. */
const LINE_FOOT = 0.15;
/** With less blank than this after the last word (px), a round seal lands on the letters. */
const SEAL_ROOM_PX = 12;

/**
 * Where the read seal goes: in the blank after the end of the last line, like the chop after the last word of a
 * letter, never on the words. Given a label it is a text seal one line tall (the size the still picture draws), or as
 * much smaller as it takes, centred on that line; it has to fit there at its landing size and tilt, as whatever sticks
 * out of the box is clipped, and to keep off the line above, which usually runs on over that blank.
 * When the last line runs too close to the edge for that, or without a label, it is the round seal as before: only
 * as big as that blank allows (8–46 px across). Without line boxes it goes in the box's bottom-right corner at 0.3
 * of the shorter side. Given `nearX` (where the pet stands), the seal slides along that blank towards it, as
 * far as the end of the box: a long blank after a short last line can be wider than the pet's reach, and the seal
 * turning up at the far end of it from the pet reads as the page stamping itself.
 */
export function sealSpot(box: Rect2D, lines: ReadonlyArray<Rect2D>, label?: string, nearX?: number): SealSpot {
  const right = box.x + box.width - 2;
  const bottom = box.y + box.height - 1;
  let last: Rect2D | null = null;
  const inside = lines.filter((l) => l.y < box.y + box.height && l.y + l.height > box.y);
  for (const l of inside) if (!last || l.y + l.height > last.y + last.height) last = l;
  if (last) {
    // more words further along the same line (a version on the left, its date on the right): after those
    const { x, y, width, height } = last;
    const end = Math.max(x + width, ...inside.filter((l) => l.y + l.height / 2 > y && l.y + l.height / 2 < y + height).map((l) => l.x + l.width));
    last = { x, y, width: end - x, height };
  }
  if (last && label) {
    const mid = last.y + last.height / 2;
    const after = last.x + last.width + LABEL_SEAL_GAP;
    for (let h = Math.min(LABEL_SEAL_MAX_PX, Math.max(LABEL_SEAL_MIN_PX, last.height * LABEL_SEAL_LINE)); h >= LABEL_SEAL_MIN_PX; h--) {
      const w = labelSealWidth(label, h);
      // tilted about 9°: the box it sweeps grows by about a sixth of the other side
      const halfW = (w + h * 0.16) / 2;
      const halfH = (h + w * 0.16) / 2;
      const x0 = after + halfW * LABEL_SEAL_LANDING;
      if (x0 + halfW * LABEL_SEAL_LANDING > right + 2) continue;
      const x = nearX === undefined ? x0 : Math.min(Math.max(x0, right + 2 - halfW * LABEL_SEAL_LANDING), Math.max(x0, nearX));
      let above = box.y - 1 + halfH * (LABEL_SEAL_LANDING - 1);
      for (const l of lines) if (l.y + l.height / 2 < last.y && l.x < x + halfW && l.x + l.width > x - halfW) above = Math.max(above, l.y + l.height * (1 - LINE_FOOT));
      const top = above + halfH;
      const low = bottom - halfH * LABEL_SEAL_LANDING;
      if (top <= low) return { at: { x, y: Math.min(low, Math.max(top, mid)) }, radius: h / 2, label };
    }
  }
  if (last) {
    const x0 = last.x + last.width + 4;
    const y0 = last.y;
    const radius = Math.max(8, Math.min(46, (right - x0) / 2, (bottom - y0) / 2) / SEAL_LANDING);
    const [lo, hi] = [x0 + radius * SEAL_LANDING, right - radius * SEAL_LANDING];
    return { at: { x: Math.min(hi, Math.max(lo, nearX ?? lo)), y: Math.max(y0 + radius * SEAL_LANDING, bottom - radius * SEAL_LANDING) }, radius, ...(right - x0 < SEAL_ROOM_PX ? { onWords: true } : {}) };
  }
  const radius = Math.min(46, Math.max(16, Math.min(box.width, box.height) * 0.3));
  const r = radius * SEAL_LANDING;
  return { at: { x: box.x + Math.max(box.width / 2, box.width - r - 2), y: box.y + Math.max(box.height / 2, box.height - r - 2) }, radius };
}

/**
 * The box a seal goes in. A card put down askew does not reach the corners of its frame: up to its own lower right
 * corner only, or the seal would land on the bare page beside it.
 */
export function sheetOf(snap: PageSnapshot, p: Platform): Rect2D {
  const lean = snap.ledges?.find((q) => q.id === p.id && q.topLine !== undefined);
  if (!lean?.topLine) return p.rect;
  const { x0, y0, x1, y1 } = lean.topLine;
  const drop = y1 - y0;
  return drop > 0 ? { ...p.rect, width: p.rect.width - ((lean.rect.height - drop) * drop) / (x1 - x0) } : { ...p.rect, height: p.rect.height + drop };
}

/** A block, or as much of it as shows, and the lines of words in that */
interface Words {
  readonly box: Rect2D;
  readonly lines: ReadonlyArray<Rect2D>;
}

/** With no words of it on screen, a seal needs this much of a block to go in (px) */
const SEAL_BOX_PX = 44;

/**
 * As much of a block as can be seen: running on below the window, or under a bar at the foot of it, it ends, for the
 * stamp, at the last line to be seen there, or, with its words all further down, at the blank over them. Stamped after
 * the last word of all, the seal would land where nobody sees it. Null: too little of it shows.
 */
function partShown(snap: PageSnapshot, box: Rect2D, lines: ReadonlyArray<Rect2D>): Words | null {
  const { top = 0, bottom: end = snap.viewport.height } = snap.viewport;
  const to = (foot: number, seen = lines): Words => ({ box: { ...box, height: Math.min(box.y + box.height, foot) - box.y }, lines: seen });
  const shown = lines.filter((l) => inPlainSight(snap, l));
  if (shown.length > 0) return shown.some((l) => l.y + l.height >= footOf(lines) - 1) ? to(end) : to(footOf(shown) + 2, shown);
  if (lines.length === 0 && box.y + box.height <= end) return { box, lines };
  const foot = Math.min(end, box.y + box.height, ...lines.flatMap((l) => (l.y + l.height > top ? [l.y] : [])));
  return foot - Math.max(box.y, top) < SEAL_BOX_PX ? null : to(foot, []);
}

/** The words of the target: asked for, those the visitor can see (null: none, nor a blank beside them) */
function wordsShown(ctx: SkillExecutionContext, p: Platform): Words | null {
  const lines = ctx.world.domSandbox.textLines?.(p.id) ?? [];
  const snap = ctx.world.getSnapshot();
  const box = sheetOf(snap, p);
  return ctx.origin === 'user' ? partShown(snap, box, lines) : { box, lines };
}

/** A seal there is on screen, with nothing in front of it */
const sealShows = (snap: PageSnapshot, { at }: SealSpot): boolean => at.x > 0 && at.x < snap.viewport.width && inPlainSight(snap, { x: at.x - SEAL_SHOWS_PX, y: at.y - SEAL_SHOWS_PX, width: SEAL_SHOWS_PX * 2, height: SEAL_SHOWS_PX * 2 });

/** All the words on a page, worked out once for as long as nothing on it moves */
const written = new WeakMap<PageSnapshot['platforms'], { readonly bare: PageSnapshot['bareText']; readonly rects: ReadonlyArray<Rect2D> }>();
function wordsOn(snap: PageSnapshot): ReadonlyArray<Rect2D> {
  const had = written.get(snap.platforms);
  if (had && had.bare === snap.bareText) return had.rects;
  const rects = wordRects(snap);
  written.set(snap.platforms, { bare: snap.bareText, rects });
  return rects;
}

/** Something else is written where the seal would land (another cell of the same row, a small label beside the words) */
function overOthers(snap: PageSnapshot, own: Platform, seal: SealSpot): boolean {
  const halfW = seal.label === undefined ? seal.radius : labelSealWidth(seal.label, seal.radius * 2) / 2;
  const now = snap.platforms.find((q) => q.id === own.id);
  const mine = now ? (now.lines ?? [now.rect]) : [];
  return wordsOn(snap).some((w) => !mine.includes(w) && w.x < seal.at.x + halfW && w.x + w.width > seal.at.x - halfW && w.y + 2 < seal.at.y + seal.radius && w.y + w.height - 2 > seal.at.y - seal.radius);
}

/** Seal to measure the blank with before the skill runs: the wider of its two languages */
const MEASURE_LABEL = 'READ';

/** Where the ribbon has hold of the seal block, for a seal there: above its base, and not all the way down on the page */
const knobOf = (seal: SealSpot, sc: number): Spot => ({ x: seal.at.x, y: seal.at.y + seal.radius * 0.4 - SEAL_TALL * sc });
/**
 * From the margin it comes in along the blank the seal goes in, not along the foot of the line above; or, from the side
 * the words start on, through the blank under them (`foot`: the bottom of the last line).
 */
const knobEnd = (seal: SealSpot, sc: number, foot: number): End => {
  const at = knobOf(seal, sc);
  return { ...at, dips: [Math.max(0, seal.at.y + seal.radius * 0.6 - at.y), ...UNDER_LINE_PX.map((d) => foot + d * sc - at.y)] };
};
const UNDER_LINE_PX = [5, 9, 14];

/** Stamping this seal, for someone standing there: with its foot, right under it, or out at the end of its ribbon */
function sealJob(seal: SealSpot, foot: number, words: () => readonly Rect2D[], who: Holder): Offer[] {
  const far = Math.hypot(who.x - seal.at.x, who.y - who.h - seal.at.y);
  const underFoot = Math.max(Math.abs(seal.at.x - who.x), Math.abs(seal.at.y - who.y)) <= UNDER_FOOT * who.h;
  return [{ job: { spots: underFoot ? [] : [knobEnd(seal, who.h / BOOKMARK_CHARACTER.heightPx, foot)], tool: SEAL_TALL * (who.h / BOOKMARK_CHARACTER.heightPx) }, far, words }];
}

/** Where the last of these lines ends, down the page */
const footOf = (lines: readonly Rect2D[]): number => Math.max(...lines.map((l) => l.y + l.height));

/** The words its ribbon must keep off, worked out when first asked for */
function keepOff(snap: PageSnapshot, p: Platform, rows: () => readonly Rect2D[], on?: Rect2D): () => readonly Rect2D[] {
  let known: readonly Rect2D[] | null = null;
  return () => (known ??= wordsBut(snap, p, rows(), on));
}

/** Read stamp (signature): when the reader gets to the end of a section at reading pace, walks up to it and stamps it. */
function stamp(reader: ReaderWatch): SkillDefinition {
  const ok = semanticIs('heading', 'text');
  // one seal to a section
  const stamped = new Set<EntityId>();
  const blank = (snap: PageSnapshot, p: Platform): boolean => {
    const spot = sealSpot(sheetOf(snap, p), p.lines ?? [p.rect], MEASURE_LABEL);
    return spot.onWords !== true && !overOthers(snap, p, spot);
  };
  const reachable = (snap: PageSnapshot, loco: LocomotionSnapshot, p: Platform): boolean => {
    const h = tallIn(loco);
    const box = sheetOf(snap, p);
    const sealAt = (x: number): SealSpot => sealSpot(box, p.lines ?? [p.rect], MEASURE_LABEL, x);
    const words = keepOff(snap, p, () => rowsOf(p));
    return workPlace(snap, clearOf(snap, h), loco, h, (x) => sealAt(x).at.x, (who) => sealJob(sealAt(who.x), footOf(p.lines ?? [p.rect]), words, who)) !== null;
  };
  // where a double click or the site's own call puts it, for as long as nothing on the page moves
  let resting: { readonly on: PageSnapshot['platforms']; readonly at: Platform | null; seen?: ReadonlyArray<ReadonlySet<EntityId>> } | null = null;
  const rest = (snap: PageSnapshot, loco: LocomotionSnapshot, nearest: EntityId | null): EntityId | null => {
    if (resting?.on !== snap.platforms) resting = { on: snap.platforms, at: sectionEnd(snap, (p) => blank(snap, p)) };
    if (resting.at || nearest === null) return resting.at?.id ?? null;
    // no section ends there: the nearest words, if a seal on them can be seen (all there is of a card may be its top edge)
    const seen = (resting.seen ??= sealsSeen(snap));
    if (seen.some((ids) => ids.has(nearest))) return nearest;
    const best = seen.find((ids) => ids.size > 0);
    return best ? pickTarget(['mark'], snap, loco, { allowAnchored: true, filter: (p) => best.has(p.id) }).targetId : null;
  };
  /** What a seal can be seen on, just now: words with a blank after them; a box with a blank corner; and words without */
  const sealsSeen = (snap: PageSnapshot): ReadonlyArray<ReadonlySet<EntityId>> => {
    const [words, boxes, full] = [new Set<EntityId>(), new Set<EntityId>(), new Set<EntityId>()];
    for (const p of snap.platforms) {
      if (!ok(p)) continue;
      const bare = p.framed === true && p.lines === undefined;
      const part = partShown(snap, sheetOf(snap, p), bare ? [] : rowsOf(p));
      const spot = part && sealSpot(part.box, part.lines, MEASURE_LABEL);
      if (spot && sealShows(snap, spot) && !overOthers(snap, p, spot)) (spot.onWords === true ? full : bare ? boxes : words).add(p.id);
    }
    return [words, boxes, full];
  };
  const worthIt = sameAsLast((snap, loco, p) => blank(snap, p) && reachable(snap, loco, p));
  return {
    // it answers once a minute at the most, and the end of a section is on screen at nearly every stop: every other time it
    // leaves the answer to the highlighter and the lens
    meta: { id: 'stamp', nameKey: 'skill.stamp.name', cooldownSec: 100, maxTier: 'overlay', trigger: 'both', signature: true, userTargeting: true },
    verbs: ['mark'],
    // only a seal it can get to: one it sets out for and gives up on is no seal at all
    scoreSuitability: reactive(reader, ['mark'], ok, true, (snap, can, loco) => {
      if (snap.signals.msSinceScroll < STAMP_SETTLE_MS || snap.signals.msSinceScroll > PAUSE_STALE_MS) return null;
      return reader.sectionsRead(snap).find((p) => !stamped.has(p.id) && can(p) && worthIt(snap, loco, p)) ?? null;
    }, { rest, gets: worthIt }),
    canTarget: only(ok, 'reason.stamp.target'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        // to where the seal will go (after the last word), not just anywhere along the paragraph: a seal turning up
        // a column away from the stomp reads as the page doing it by itself
        const label = ctx.world.i18n.t('skill.stamp.seal');
        const p0 = platformOf(ctx);
        const words = p0 ? wordsShown(ctx, p0) : null;
        const spot = words ? sealSpot(words.box, words.lines, label) : null;
        // by itself it only stamps where there is a blank to stamp in, never the last letters of a name
        if (ctx.origin === 'auto' && p0 && spot && (spot.onWords === true || overOthers(ctx.world.getSnapshot(), p0, spot))) return;
        const sealX = spot?.at.x;
        // by itself, to where its ribbon gets there without lying across what the visitor is reading
        const sealAt = (x: number): SealSpot | null => {
          const p = platformOf(ctx);
          const w = p ? wordsShown(ctx, p) : null;
          return w ? sealSpot(w.box, w.lines, label, x) : null;
        };
        const jobAt: JobAt = (who) => {
          const p = platformOf(ctx);
          const seal = sealAt(who.x);
          return p && seal ? sealJob(seal, footOf(linesOf(ctx, p)), keepOff(ctx.world.getSnapshot(), p, () => linesOf(ctx, p)), who) : [];
        };
        const spotAt = (x: number): number => sealAt(x)?.at.x ?? x;
        if (ctx.origin === 'auto') {
          if (!p0 || !(await walkUpToWork(ctx, spotAt, jobAt))) return;
        } else {
          // the big round one in the corner of a box without words: it stands beside that, not right in front of it
          const aside = spot && words?.lines.length === 0 ? spot.radius + tallIn(ctx.locomotion.getState()) * BOOKMARK_PAINT_BOX.halfWidth : 0;
          await approach(ctx, p0 && spot ? clamp((spot.at.x - aside - p0.rect.x) / Math.max(1, p0.rect.width), 0.05, 0.95) : 0.9, sealX);
        }
        if (stopped()) return;
        // where it got to: the seal slides along the blank after the last word towards it (the floor under the words
        // can be cut where its body would cover them, so it may stand past the end of the paragraph)
        let stood = ctx.locomotion.getState().x;
        // but not onto something else written in that blank
        const sealOn = (q: Platform): SealSpot | null => {
          const words = wordsShown(ctx, q);
          if (!words) return null;
          const { box, lines } = words;
          const slid = sealSpot(box, lines, label, stood);
          return overOthers(ctx.world.getSnapshot(), q, slid) ? sealSpot(box, lines, label) : slid;
        };
        const there = platformOf(ctx);
        const near = there ? sealOn(there) : null;
        // asked for: nowhere on it a seal could be seen, so it says it can't (the runner, for a skill that never got going)
        const seen = (spot: SealSpot | null): boolean => spot !== null && sealShows(ctx.world.getSnapshot(), spot);
        if (ctx.origin === 'user' && !seen(near)) return;
        if (ctx.origin === 'user' && !reach(ctx, near?.at.x ?? sealX)) {
          if (!near || !(await fromAfar(ctx, near.at))) return;
          stood = ctx.locomotion.getState().x;
        }
        const from = ctx.origin === 'auto' ? planHere(ctx, spotAt, jobAt) : null;
        if (from) await faceTo(ctx, from.facing);
        else if (near && Math.abs(near.at.x - stood) > UNDER_FOOT * tallIn(ctx.locomotion.getState())) await faceTo(ctx, near.at.x - stood);
        if (stopped()) return;
        ctx.setStage('windup');
        // reads it over first: the seal says it has been read
        ctx.setPoseAndExpr(near && overhead(ctx, near.at.y) ? 'x-scan' : 'read', 'focused');
        await ctx.waitSeconds(ctx.origin === 'auto' ? LOOK_OVER_SEC : 1.5);
        if (stopped()) return;
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.45);
        if (stopped()) return;
        const p = platformOf(ctx);
        const seal = p ? sealOn(p) : null;
        // the reader has read on meanwhile: not after them across the window or over the next lines, nor where nobody sees it
        const snap = ctx.world.getSnapshot();
        const plan = ctx.origin === 'auto' && p && seal && inSight(ctx) ? planAt(snap, holding(ctx), (who) => sealJob(seal, footOf(linesOf(ctx, p)), keepOff(snap, p, () => linesOf(ctx, p)), who)) : null;
        if (ctx.origin === 'auto' ? !plan || moving(ctx) : !seen(seal)) {
          await letBe(ctx);
          return;
        }
        ctx.setStage('sustain');
        const feet = ctx.locomotion.getState();
        const underFoot = !seal || Math.max(Math.abs(seal.at.x - feet.x), Math.abs(seal.at.y - feet.y)) <= UNDER_FOOT * tallIn(feet);
        let errand: Errand | null = null;
        if (p && seal && !underFoot) {
          // a proper seal in the end of its ribbon: over to the spot, a moment's aim, and down
          ctx.setPoseAndExpr('x-lead', 'focused');
          await ctx.waitSeconds(TAKE_UP_SEC);
          if (stopped()) return;
          ctx.world.bubble.hide();
          const sc = ctx.world.viewport.scale;
          const knob = plan?.job.spots[0] ?? knobOf(seal, sc);
          const rel = { ...knob, x: knob.x - p.rect.x, y: knob.y - p.rect.y };
          errand = sendRibbon(ctx, fx, p, () => rel, drawSealBlock, plan);
          fx.sound('rustle', 0.2);
          await errand.go(1, SEAL_LIFT_PX, FLING_SEC);
          if (stopped()) return;
          await errand.waitSeconds(0.15);
          if (stopped()) return;
          await errand.go(1, 0, 0.08, (u) => u * u);
          // the page has moved on under it: no seal, then
          if (errand.lostAt() !== null) return;
        } else {
          ctx.setPoseAndExpr('stomp', 'focused');
          await ctx.waitForMarker('footDown', 1);
        }
        if (stopped()) return;
        // where it was aimed at on the words, wherever they have been scrolled to since
        const now = platformOf(ctx);
        const at = seal && p && now ? { x: seal.at.x + now.rect.x - p.rect.x, y: seal.at.y + now.rect.y - p.rect.y } : seal?.at;
        if (ctx.origin === 'auto' && ctx.targetPlatformId !== null) stamped.add(ctx.targetPlatformId);
        await fx.mark({ kind: 'stamp', drawSec: 0.3, ttlSec: MARK_STAYS_SEC, color: STAMP_INK, ...(seal && at ? { at, radiusPx: seal.radius, label: seal.label } : {}) });
        if (stopped()) return;
        if (errand) {
          // lifted off, and there it is
          ctx.setPoseAndExpr('x-lead', 'joy');
          await errand.go(1, SEAL_LIFT_PX, 0.15);
          if (stopped()) return;
          await errand.go(0, 0, FLING_SEC, (u) => u * u);
          errand.done();
        } else await ctx.waitSeconds(0.2);
        if (stopped()) return;
        ctx.setStage('resolve');
        // Said once the stamp is down. Said before the stomp, the line went up with the jump, into the words just above, and
        // was gone before anyone could read it
        callIfAsked(ctx, 'skill.stamp.call');
        ctx.setPoseAndExpr(at && overhead(ctx, at.y) ? 'x-scan' : 'x-peer', 'happy');
        await ctx.waitSeconds(0.8);
        if (stopped()) return;
        // hands on hips, chest out
        ctx.setPoseAndExpr('idle', 'x-proud');
        await ctx.waitSeconds(1.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/**
 * From the moment it has the corner in its hands (seconds): over and pressed flat, a look at it close to, hands on hips,
 * then down again to smooth it out. Its hands push the corner back up this long after they took hold, and it is flat this long after that
 */
const TUG_SEC = 1.2;
const LOOK_SEC = 0.6;
const ADMIRE_SEC = 1.4;
const SMOOTH_SEC = 1.35;
const FOLD_OVER_SEC = 0.44;
const UNFOLD_AT_SEC = TUG_SEC + LOOK_SEC + ADMIRE_SEC + 0.3;
const FOLD_BACK_SEC = 0.38;
/** It presses the crease this long after taking hold */
const CREASE_SEC = 0.52;

/** The corner it folds over (body heights): what it can take in both hands, and no further along than its feet */
const CORNER = 0.38;

/** How hard to pull for a corner that size on this card (0..1) */
function cornerPull(ctx: SkillExecutionContext, p: Platform): number {
  const most = Math.min(FOLD_MAX_PX, Math.min(p.rect.width, p.rect.height) * FOLD_MAX_RATIO);
  return clamp((CORNER * BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale) / Math.max(1, most), 0.3, 1);
}

/**
 * The top right corner of a sheet shows, and so does its head when it stands up there: not out of the window, nor under a
 * sticky header. In a bar that always stays in front (a header, a cookie notice), or behind one, the fold wouldn't show
 */
function cornerShows(snap: PageSnapshot, { rect: r }: Platform, h: number): boolean {
  const right = r.x + r.width;
  const mid = (CORNER * h) / 2;
  if (right <= 0 || right > snap.viewport.width + CORNER * h) return false;
  return inPlainSight(snap, { x: right - mid, y: r.y + mid, width: 1, height: 1 }) && inPlainSight(snap, { x: cornerX(r, h), y: r.y - h * BOOKMARK_PAINT_BOX.above + HEAD_CUT_PX, width: 1, height: HEAD_CUT_PX });
}
/** The tip of its paper clip out of sight shows no more than that (px; as motion has it) */
const HEAD_CUT_PX = 3;

/** On the card, or within arm's length of its corner */
function byCorner(ctx: SkillExecutionContext): boolean {
  const s = ctx.locomotion.getState();
  // asked for, it does it from wherever on the card it could get to
  if (ctx.origin === 'user' && s.anchorPlatformId === ctx.targetPlatformId) return true;
  const r = platformOf(ctx)?.rect;
  return r !== undefined && inSight(ctx) && atCorner(r, s.x, s.y, tallIn(s));
}

/** No way up to the card it kept the place on: it turns to it and says so from where it is, rather than walk off and stand about */
async function pointOut(ctx: SkillExecutionContext): Promise<void> {
  const r = platformOf(ctx)?.rect;
  const { visible: vis } = ctx.world.viewport;
  if (!r || !inSight(ctx) || r.y + r.height <= vis.y || r.y >= vis.y + vis.height) return;
  ctx.setStage('windup');
  await faceTo(ctx, r.x + r.width / 2 - ctx.locomotion.getState().x);
  if (aborted(ctx)) return;
  call(ctx, 'skill.fold-corner.return');
  ctx.setPoseAndExpr('look', 'happy');
  await ctx.waitSeconds(1.8);
}

/** Dog-ear: folds down the corner of the card you were reading; when you come back, smooths it out for you. */
function foldCorner(reader: ReaderWatch): SkillDefinition {
  // (a sheet one can see the edge of: words without a box have no corner, nor a top edge to stand on beside it)
  const isPaper = (p: Platform): boolean => p.material === 'paper' && p.semantic !== 'heading' && p.semantic !== 'edge' && p.framed !== false;
  // to pick from: sheets with a corner on screen and room for it up there, not a header, a band under it, a sidebar or a
  // card half scrolled away. One out of the window altogether may yet be scrolled to
  const canReach = (p: Platform, snap: PageSnapshot, h: number): boolean => {
    const { rect: r } = p;
    const { width, height, top = 0, bottom = height } = snap.viewport;
    if (r.y >= bottom || r.y + r.height <= top || r.x >= width || r.x + r.width <= 0) return true;
    // (a box that has only just come on screen: whether there is room on it turns out in a moment)
    return cornerShows(snap, p, h) && (snap.signals.stillReading !== false || (p.perch !== 'never' && p.walkableSegments.length > 0) || cornerStands(snap, p, h).length > 1);
  };
  // whoever has just come back finds it on the card they were reading as often as not: that one before any other
  const back = (): boolean => reader.returnedAt !== null && reader.now - reader.returnedAt <= RETURN_FRESH_MS;
  const elsewhere = reactive(reader, ['fold'], isPaper, false, (snap, can) => (back() ? readingSpot(snap, (p) => isPaper(p) && can(p)) : null), { score: TRIGGERED_FIRST });
  return {
    meta: { id: 'fold-corner', nameKey: 'skill.fold-corner.name', cooldownSec: 45, maxTier: 'composite', trigger: 'both', signature: false, userTargeting: true },
    answersEvent: true,
    verbs: ['fold', 'mark'],
    scoreSuitability: (snap, loco) => {
      const r = elsewhere(snap, loco);
      if (!back()) return r;
      const under = snap.platforms.find((p) => p.id === loco.anchorPlatformId && isPaper(p));
      const own = asTarget(['fold', 'mark'], snap, loco, under?.id, true);
      if (under === undefined || own === null) return r;
      // it is on the one being read, or there is no other that will do
      const read = readingSpot({ ...snap, platforms: [under, ...snap.platforms] }, (p) => isPaper(p) && asTarget(['fold', 'mark'], snap, loco, p.id, true) !== null);
      return read === under || (r.score < TRIGGERED && readingSpot(snap, (p) => p === under) !== null) ? { targetId: own, score: TRIGGERED_FIRST } : r;
    },
    canTarget: (id, snap, picking) => only((p) => isPaper(p) && (picking === undefined || canReach(p, snap, tallIn(picking))), 'kit.target.material')(id, snap),
    async execute(ctx) {
      // Coming back to the tab: the corner it kept for you
      const welcomeBack = ctx.origin === 'auto' && reader.returnedAt !== null;
      if (welcomeBack) reader.consume('return');
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        const sheet = platformOf(ctx);
        if (sheet) await approachCorner(ctx, sheet, welcomeBack || ctx.origin === 'user');
        if (stopped()) return;
        // it never got there (scrolled away while it was on its way): no folding thin air from another card
        if (!byCorner(ctx)) {
          if (welcomeBack) await pointOut(ctx);
          return;
        }
        ctx.setStage('windup');
        call(ctx, welcomeBack ? 'skill.fold-corner.return' : 'skill.fold-corner.call');
        ctx.setPoseAndExpr('x-adjustClip', welcomeBack ? 'happy' : 'focused');
        await ctx.waitSeconds(1);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('x-tug', 'focused');
        await ctx.waitForMarker('grabClose', 0.8);
        if (stopped()) return;
        const q = platformOf(ctx);
        const pull = q ? cornerPull(ctx, q) : 0.8;
        // the corner goes where its hands take it: over, and later back
        const folded = fx.fold({ corner: 'top-right', holdSec: UNFOLD_AT_SEC + FOLD_BACK_SEC, pull: (t) => pull * smooth(t / FOLD_OVER_SEC) * (1 - smooth((t - UNFOLD_AT_SEC) / FOLD_BACK_SEC)) });
        await ctx.waitSeconds(CREASE_SEC);
        fx.sound('rustle', 0.2);
        await ctx.waitSeconds(TUG_SEC - CREASE_SEC);
        // it stays down by itself: a look at it close to, then hands on hips
        if (!stopped()) ctx.setPoseAndExpr('x-peer', 'happy');
        await ctx.waitSeconds(LOOK_SEC);
        if (!stopped()) ctx.setPoseAndExpr('idle', 'x-proud');
        await ctx.waitSeconds(ADMIRE_SEC);
        // and smooths it out again, the way it found it
        if (!stopped()) ctx.setPoseAndExpr('x-smooth', 'happy');
        await Promise.all([folded, ctx.waitSeconds(SMOOTH_SEC)]);
        if (stopped()) return;
        const p = platformOf(ctx);
        if (p) {
          // a glint on the smoothed corner only: any longer and it runs white through the end of the title
          await fx.mark({ kind: 'shine', at: { x: p.rect.x + p.rect.width - 14, y: p.rect.y + 14 }, radiusPx: 10, drawSec: 0.3, ttlSec: 6 });
        }
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('x-standInCard', 'happy');
        await ctx.waitSeconds(1.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const easeOut = (u: number): number => 1 - Math.pow(1 - u, 3);

/** How fast the highlight runs along a line (px/s at scale 1): with care, slower than it runs */
const HIGHLIGHT_PX_PER_SEC = 165;
/** It stands this far along a line it can reach the end of from there (a longer one: as far along as it takes), and draws away from itself */
const LINE_START_PX = 10;
/** Asked to, it draws a whole line; its ribbon then goes this far to either side of it (px), further only for a line so long that it has to stand in the middle */
const LINE_REACH_PX = 400;
/** Of its own accord, of a line it can't get to all of, it marks this much, and no less than that (px at scale 1): a few words, not a speck */
const STROKE_PX = 220;
const STROKE_MIN_PX = 120;
/** How far down the line the pen goes (share of the line) */
const PEN_DOWN = 0.75;
/** Standing this near that spot, it draws from where it is */
const SPOT_ENOUGH_PX = 40;
/** The little highlighter in the end of its ribbon: ink outline, barrel, and the yellow of its tip */
const PEN_INK = BOOKMARK_CHARACTER.palette.outline;
const PEN_BARREL = '#FFFFFF';
const PEN_TIP = '#FFD640';
/** ... and the seal it stamps with: a coral knob, a base with ink on it, this tall under the middle of the knob (px at scale 1) */
const SEAL_KNOB = '#F26B61';
const STAMP_BASE = 'rgb(212, 65, 43)';
const SEAL_TALL = 16;
/** It holds the seal this high over the spot first, and lifts it this high off it (px at scale 1) */
const SEAL_LIFT_PX = 14;
const SQUEAK_SEC = 0.6;
/** It takes its ribbon up in its hand before that goes anywhere (seconds) */
const TAKE_UP_SEC = 0.26;

/** Its lens shows this larger: a copy of all of it, or of the words in it, can be had */
function enlarges(p: Platform): boolean {
  return p.domCapabilities.liftRegion !== null || p.domCapabilities.magnify === true;
}

/** On its feet and in sight, with a line of the target within its ribbon's reach (or no line boxes: then as reach()). */
function ribbonReach(ctx: SkillExecutionContext): boolean {
  const p = platformOf(ctx);
  if (!p) return false;
  const s = ctx.locomotion.getState();
  if (s.stance !== 'grounded' || s.offscreenDurationSec > 0) return false;
  if (!ctx.world.domSandbox.textLines) return reach(ctx);
  const line = lineNear(ctx, p);
  if (!line) return false;
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const hand = { x: s.x, y: s.y - h * HAND_UP };
  const dx = Math.max(0, line.x - hand.x, hand.x - (line.x + line.width));
  const dy = Math.max(0, line.y - hand.y, hand.y - (line.y + line.height));
  return Math.hypot(dx, dy) <= h * RIBBON_REACH;
}

/** With its feet at this height, from where along the page (x, from and to) its ribbon gets to a line and along all of it */
function drawnFrom(line: Rect2D, y: number, sc: number): readonly [number, number] {
  const h = BOOKMARK_CHARACTER.heightPx * sc;
  const reach = Math.max(line.width / 2, LINE_REACH_PX * sc);
  const hand = y - h * HAND_UP;
  const dy = Math.max(0, line.y - hand, hand - line.y - line.height);
  const past = Math.max(0, Math.sqrt(Math.max(0, (h * RIBBON_REACH) ** 2 - dy * dy)) - LINE_START_PX * sc);
  return [Math.max(line.x + line.width - reach, line.x - past), Math.min(line.x + reach, line.x + line.width + past)];
}

/** Standing where it does, near enough */
function drawsFrom(ctx: SkillExecutionContext, line: Rect2D | null): boolean {
  if (!line) return false;
  const { x, y } = ctx.locomotion.getState();
  const [lo, hi] = drawnFrom(line, y, ctx.world.viewport.scale);
  const spare = SPOT_ENOUGH_PX * ctx.world.viewport.scale;
  return x >= lo - spare && x <= hi + spare;
}

/** Up on this, the nearest place to draw a line of the target from: where its body covers no words, if there is one, or else no further off than the end of the line */
function drawingSpot(ctx: SkillExecutionContext, p: Platform, on: Platform): number {
  const sc = ctx.world.viewport.scale;
  const { x } = ctx.locomotion.getState();
  const line = lineNear(ctx, p, 0, { x: clamp(x, p.rect.x, p.rect.x + p.rect.width), y: on.rect.y });
  if (!line) return p.rect.x + p.rect.width * 0.1;
  const [lo, hi] = drawnFrom(line, on.rect.y, sc);
  return clearSpot(ctx, on, [[lo, hi]]) ?? clamp(x, Math.max(lo, line.x + LINE_START_PX * sc), Math.min(hi, line.x + line.width - LINE_START_PX * sc));
}

/** Up on this, the nearest place within these stretches (x, from and to) where its body covers no words; null: there is none */
function clearSpot(ctx: SkillExecutionContext, on: Platform, within: ReadonlyArray<readonly [number, number]>): number | null {
  const { x } = ctx.locomotion.getState();
  const free = ctx.locomotion.clearGround?.()?.platforms.find((q) => q.id === on.id)?.walkableSegments ?? [];
  const spots = free.flatMap(([a, b]) => within.filter(([lo, hi]) => a <= hi && b >= lo).map(([lo, hi]) => clamp(x, Math.max(a, lo), Math.min(b, hi))));
  return spots.reduce<number | null>((m, q) => (m === null || Math.abs(q - x) < Math.abs(m - x) ? q : m), null);
}

/** The lines of the target as they are on the page now, or as near as the snapshot knows them */
function linesOf(ctx: SkillExecutionContext, p: Platform): readonly Rect2D[] {
  const lines = ctx.world.domSandbox.textLines?.(p.id) ?? [];
  return lines.length > 0 ? lines : rowsOf(p);
}

/** Those of a block's lines that are on screen to be read */
function linesShown(snap: PageSnapshot, p: Platform, lines: readonly Rect2D[], top: number, bottom: number): Rect2D[] {
  // a button's label inside the block is not a line to read: yellow across it looks like a stain on the button
  const buttons = [...snap.platforms.filter((q) => q.id !== p.id && q.semantic === 'control').map((q) => q.rect), ...snap.avoidZones.map((z) => z.rect)];
  const onButton = (l: Rect2D): boolean => buttons.some((r) => l.x + l.width / 2 > r.x && l.x + l.width / 2 < r.x + r.width && l.y + l.height / 2 > r.y && l.y + l.height / 2 < r.y + r.height);
  // running on past the edge of its box: neither the ink nor the lens goes out there
  const [left, right] = [p.rect.x, p.rect.x + p.rect.width];
  const cut = (l: Rect2D): Rect2D => (l.x >= left && l.x + l.width <= right ? l : { ...l, x: Math.max(l.x, left), width: Math.min(l.x + l.width, right) - Math.max(l.x, left) });
  // scrolled out of the box the block shows them in: there, but not to be seen
  return lines.map(cut).filter((l) => l.width >= 8 && l.height >= 4 && l.y >= top && l.y + l.height <= bottom && !onButton(l) && l.y >= p.rect.y - 2 && l.y + l.height <= p.rect.y + p.rect.height + 2);
}

/** Nearest its head first */
function byHead(lines: readonly Rect2D[], head: Spot): Rect2D[] {
  const off = (l: Rect2D): number => Math.hypot(Math.max(0, l.x - head.x, head.x - (l.x + l.width)), Math.abs(l.y + l.height / 2 - head.y) * 2);
  return [...lines].sort((a, b) => off(a) - off(b));
}

/** The paragraph's line nearest its head, or where its head would be with its feet there, on screen (null: no line boxes to be had). */
function lineNear(ctx: SkillExecutionContext, p: Platform, wide = 0, feet: Spot = ctx.locomotion.getState()): Rect2D | null {
  const vis = ctx.world.viewport.visible;
  const lines = byHead(linesShown(ctx.world.getSnapshot(), p, ctx.world.domSandbox.textLines?.(p.id) ?? [], vis.y, vis.y + vis.height), { x: feet.x, y: feet.y - BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale });
  // none as long as that: the longest there is
  return lines.find((l) => l.width >= wide) ?? lines.reduce<Rect2D | null>((m, l) => (m === null || l.width > m.width ? l : m), null);
}

/** The hand its ribbon is in when it leads it somewhere (the 'x-lead' pose, which keeps that hand still), where a stretched ribbon starts. */
function raisedHand(ctx: SkillExecutionContext): { x: number; y: number } {
  return handOf(holding(ctx));
}

/** How far its end goes on along the handle of the lens it holds (px at scale 1) */
const HANDLE_WRAP = 9;
/** How wide its ribbon is, pulled that thin */
const STRETCH_WIDTH = 0.68;

/** What it has in the end of its ribbon, drawn at the end of it (`side`: which way the ribbon goes) */
type Tool = (c: CanvasRenderingContext2D, at: { readonly x: number; readonly y: number }, sc: number, side: number) => void;

/** Where its ribbon stretches to just now: `k` (all) of the way there, and which way it goes if not the same all along */
type Stretch = End & { readonly k?: number | undefined; readonly way?: RibbonWay | undefined };

/** Its ribbon stretched from its raised hand to `k` (all) of the way to `tipOf()` (null: not drawn), with a tool in its end. */
function stretchRibbon(ctx: SkillExecutionContext, fx: VerbEffects, tipOf: () => Stretch | null, tool?: Tool, way: RibbonWay = 'over'): () => void {
  return fx.layer({
    renderForegroundProps: (c) => {
      const to = tipOf();
      if (!to) return null;
      const sc = ctx.world.viewport.scale;
      const who = holding(ctx);
      const hand = handOf(who);
      const goes = to.way ?? way;
      const line = ribbonPath(goes, who, to, to.k);
      const tip = line.at(-1) ?? to;
      // its eyes go with what is in the end of it
      if (tool) watch(ctx.puppet, tip);
      const far = Math.hypot(tip.x - hand.x, tip.y - hand.y);
      if (far < 6 * sc) return null;
      // and the ripple of ribbon in the air (down a blank between the words there is less room for it)
      const ripple = Math.min((goes === 'over' ? 5 : 2) * sc, far * 0.05);
      const path = line.map((q, i) => {
        const t = i / (line.length - 1);
        return { x: q.x, y: q.y + Math.sin(t * Math.PI * 3) * Math.sin(t * Math.PI) * ripple };
      });
      c.save();
      // with what it leads it to on its other side, level with it, the ribbon goes behind it, not across its face
      if ((tip.x - who.x) * who.facing < 0 && !under(who, tip.y)) {
        c.beginPath();
        c.rect(-1e5, -1e5, 2e5, 2e5);
        LEADING_CARD.forEach((q, i) => (i === 0 ? c.moveTo(who.x + who.facing * who.h * q.x, who.y - who.h * q.y) : c.lineTo(who.x + who.facing * who.h * q.x, who.y - who.h * q.y)));
        c.closePath();
        c.clip('evenodd');
      }
      drawRibbon(c, path, sc * STRETCH_WIDTH, tip.x < hand.x ? -1 : 1, { ink: 1.1 * sc, rim: null });
      tool?.(c, tip, sc, tip.x < hand.x ? -1 : 1);
      c.restore();
      const pad = 20 * sc;
      const [x0, y0] = [Math.min(...path.map((q) => q.x)) - pad, Math.min(...path.map((q) => q.y)) - pad];
      return { x: x0, y: y0, width: Math.max(...path.map((q) => q.x)) + pad - x0, height: Math.max(...path.map((q) => q.y)) + pad - y0 };
    },
  });
}

/** One piece of a tool: filled, with an ink outline */
function toolPart(c: CanvasRenderingContext2D, fill: string, pts: ReadonlyArray<readonly [number, number]>): void {
  c.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  c.stroke();
}

/** A seal block, upright: the ribbon has it by the knob, and it stands `SEAL_TALL` below that on its inked base. */
function drawSealBlock(c: CanvasRenderingContext2D, at: { readonly x: number; readonly y: number }, sc: number): void {
  c.save();
  c.translate(at.x, at.y);
  c.scale(sc, sc);
  c.lineJoin = 'round';
  c.lineWidth = 1.5;
  c.strokeStyle = PEN_INK;
  toolPart(c, PEN_BARREL, [[-3.5, 3], [3.5, 3], [5, 11], [-5, 11]]);
  toolPart(c, STAMP_BASE, [[-10, 11], [10, 11], [10, SEAL_TALL], [-10, SEAL_TALL]]);
  c.beginPath();
  c.arc(0, 0, 5, 0, Math.PI * 2);
  c.fillStyle = SEAL_KNOB;
  c.fill();
  c.stroke();
  c.restore();
}

/** A highlighter standing on its slanted tip at `at`, leaning the way the ribbon comes from. */
function drawPen(c: CanvasRenderingContext2D, at: { readonly x: number; readonly y: number }, sc: number, side: number): void {
  c.save();
  c.translate(at.x, at.y);
  c.scale(sc * side, sc);
  c.rotate(-0.5);
  c.lineJoin = 'round';
  c.lineWidth = 1.5;
  c.strokeStyle = PEN_INK;
  const part = (fill: string, pts: ReadonlyArray<readonly [number, number]>): void => toolPart(c, fill, pts);
  part(PEN_TIP, [[-2.4, 2.6], [2.4, 0], [2.4, -4.4], [-2.4, -4.4]]);
  part(PEN_BARREL, [[-4, -4.4], [4, -4.4], [4, -17], [-4, -17]]);
  part(PEN_TIP, [[-4, -13], [4, -13], [4, -17], [-4, -17]]);
  c.restore();
}

/** Its ribbon shoots out to a spot, and back again (seconds each way) */
const FLING_SEC = 0.28;

/** With the page moving on under it, it has its ribbon back this soon (seconds) */
const LET_GO_SEC = 0.2;

/** Its ribbon sent out from its raised hand to work on a spot, with a tool in its end */
interface Errand {
  /** On to `k` of the way there (0: its hand, 1: the spot) and this far above it (px at scale 1), in `sec` seconds */
  go(k: number, lift: number, sec: number, ease?: (u: number) => number): Promise<void>;
  /** Stays there for this long (seconds) */
  waitSeconds(sec: number): Promise<void>;
  /** Of its own accord: since when (ms) it has let go, because the page has moved on under it; null: it hasn't */
  lostAt(): number | null;
  /** The ribbon is its own again */
  done(): void;
}

/** Whether the way there is still clear, the way the target has moved on the page since `p` (asked every frame; worked out again when it has) */
function stillClear(ctx: SkillExecutionContext, p: Platform, plan: Plan): () => boolean {
  let looked = { x: p.rect.x, y: p.rect.y };
  let fine = true;
  return () => {
    const now = platformOf(ctx, p.id);
    if (!now || Math.abs(now.rect.x - looked.x) + Math.abs(now.rect.y - looked.y) < 2) return fine;
    looked = { x: now.rect.x, y: now.rect.y };
    const [dx, dy] = [now.rect.x - p.rect.x, now.rect.y - p.rect.y];
    const { on, spots, tool } = plan.job;
    const line = on && { ...on, x: on.x + dx, y: on.y + dy };
    const snap = ctx.world.getSnapshot();
    fine = stillGoes(snap, holding(ctx), { way: plan.way, far: plan.far, words: keepOff(snap, now, () => linesOf(ctx, now), line), job: { on: line, tool, spots: spots.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy })) } });
    return fine;
  };
}

/**
 * `spot`: where on the target it goes, from the target's top left corner, so that it keeps its place as the page scrolls.
 * `plan`: for a trick of its own, the way there it has made sure is clear; it lets go once that is no longer so.
 */
function sendRibbon(ctx: SkillExecutionContext, fx: VerbEffects, p: Platform, spot: () => Stretch, tool: Tool, plan: Plan | null = null): Errand {
  const clock = ctx.world.clock;
  let from = { k: 0, lift: 0 };
  let to = { k: 0, lift: 0 };
  let ease = easeOut;
  let t0 = clock.now();
  let took = 1;
  let gone: number | null = null;
  const goes = plan ? stillClear(ctx, p, plan) : (): boolean => true;
  const at = (): { k: number; lift: number } => {
    const e = ease(clamp((clock.now() - t0) / 1000 / took, 0, 1));
    return { k: from.k + (to.k - from.k) * e, lift: from.lift + (to.lift - from.lift) * e };
  };
  const send = (k: number, lift: number, sec: number, how: (u: number) => number): void => {
    from = at();
    to = { k, lift };
    ease = how;
    took = Math.max(0.01, sec);
    t0 = clock.now();
  };
  const done = stretchRibbon(ctx, fx, () => {
    const r = fx.rectOf(p.id);
    if (!r) return null;
    if (gone === null && !goes()) {
      gone = clock.now();
      send(0, 0, LET_GO_SEC, (u) => u);
    }
    const { k, lift } = at();
    const there = spot();
    const up = lift * ctx.world.viewport.scale;
    // held up over the spot it still runs there along the same blank, not that much higher, through the line above
    return { x: r.x + there.x, y: r.y + there.y - up, k, dips: there.dips?.map((d) => d + up), way: there.way };
  }, tool, plan?.way);
  const waitSeconds = async (sec: number): Promise<void> => {
    if (!plan) return ctx.waitSeconds(sec);
    for (let left = sec; left > 0.001 && gone === null && !aborted(ctx); left -= 0.1) await ctx.waitSeconds(Math.min(0.1, left));
    if (gone !== null) await ctx.waitSeconds(LET_GO_SEC);
  };
  return {
    async go(k, lift, sec, how = easeOut) {
      if (gone !== null) return;
      send(k, lift, sec, how);
      await waitSeconds(sec);
    },
    waitSeconds,
    lostAt: () => gone,
    done,
  };
}

/**
 * As much of this line as it can mark of its own accord from there: all of it, or, a long one, from by its hand on, ahead
 * of it, as people do with a few words that matter. Null: too little of it.
 */
function strokeOn(who: Holder, line: Rect2D, windowWidth: number): Rect2D | null {
  const sc = who.h / BOOKMARK_CHARACTER.heightPx;
  const reach = sideways(who, line.y + line.height * PEN_DOWN, windowWidth) - PEN_PAST_PX;
  const [x0, x1] = [line.x, line.x + line.width];
  if (x0 >= who.x - reach && x1 <= who.x + reach) return line;
  const hand = handOf(who).x - who.facing * LINE_START_PX * sc;
  const [lo, hi] = who.facing > 0 ? [Math.max(x0, hand), Math.min(x1, who.x + reach, Math.max(x0, hand) + STROKE_PX * sc)] : [Math.max(x0, who.x - reach, Math.min(x1, hand) - STROKE_PX * sc), Math.min(x1, hand)];
  return hi - lo < Math.min(line.width, STROKE_MIN_PX * sc) ? null : { ...line, x: lo, width: hi - lo };
}

/** The blank between two lines, on the way from the top of the upper one (share of the line) */
const UNDER_ROW = 1.08;
/** ... and the one over a line: clear of its letters where there is that much of it, or else between the two lines */
const OVER_ROWS = [-0.3, 1 - UNDER_ROW];
/** The pen goes this far past either end of the stroke (px) */
const PEN_PAST_PX = 3;
/** With the pen up this far along the stroke (share of it), the line is marked all the same */
const STROKE_ENOUGH = 0.5;
/** So many lines nearest to it are worth a thought */
const LINES_TRIED = 4;

/** Marking a line of this block, for someone standing there: the nearest lines first */
function strokeJobs(snap: PageSnapshot, p: Platform, lines: readonly Rect2D[]): JobAt {
  const words = new Map<Rect2D, () => readonly Rect2D[]>();
  const { top = 0, bottom = snap.viewport.height } = snap.viewport;
  const shown = linesShown(snap, p, lines, top, bottom);
  return (who) => {
    const head = { x: who.x, y: who.y - who.h };
    return byHead(shown, head).slice(0, LINES_TRIED).flatMap((on): Offer[] => {
      const stroke = strokeOn(who, on, snap.viewport.width);
      if (!stroke) return [];
      let off = words.get(on);
      if (!off) words.set(on, (off = keepOff(snap, p, () => lines, on)));
      const y = on.y + on.height * PEN_DOWN;
      // from the margin along the blank under the line, if there is enough of it
      const dips = [on.height * (UNDER_ROW - PEN_DOWN), 0];
      const far = Math.hypot(Math.max(0, on.x - who.x, who.x - on.x - on.width), y - head.y);
      return [{ job: { spots: [{ x: stroke.x - PEN_PAST_PX, y, dips }, { x: stroke.x + stroke.width + PEN_PAST_PX, y, dips }], on, tool: 0 }, far, words: off }];
    });
  };
}

/** How far along a block is, for someone standing at `x` */
const alongside = (r: Rect2D) => (x: number): number => clamp(x, r.x, r.x + r.width);

/**
 * Asked to mark all of this line, someone standing in the middle of it has some of it on either side. Ahead of it its
 * ribbon gets there from above; to the other side it goes along the blank over the line, if it stands above it, or under
 * it, not flat along the words it is marking.
 */
function alongLine(ctx: SkillExecutionContext, p: Platform, line: Rect2D): { readonly dips: readonly number[]; readonly way: (x: number) => RibbonWay } {
  const who = holding(ctx);
  const y = line.y + line.height * PEN_DOWN;
  const dips = [...(under(who, y) ? OVER_ROWS : []), UNDER_ROW].map((row) => line.height * (row - PEN_DOWN));
  // the line it marks counts as much as the others: the visitor is watching it
  const words = [line, ...wordsBut(ctx.world.getSnapshot(), p, linesOf(ctx, p), line)];
  const wayTo = (x: number): RibbonWay => leastWay(who, { x, y, dips }, words);
  const [left, right] = [wayTo(line.x), wayTo(line.x + line.width)];
  // with the pen right under its hand it is all the same way down: there it goes over from one to the other
  const hand = handOf(who).x;
  return { dips, way: (x) => (x < hand ? left : right) };
}

/** The stroke a plan is about */
function strokeOf({ job: { spots, on } }: Plan): Rect2D | null {
  const [a, b] = [spots[0], spots[1]];
  return a && b && on ? { ...on, x: a.x + PEN_PAST_PX, width: b.x - a.x - PEN_PAST_PX * 2 } : null;
}

/** Highlighter: when you stop on a paragraph to read it closely, sweeps its ribbon along a line, leaving yellow. */
function highlight(reader: ReaderWatch): SkillDefinition {
  const isText = semanticIs('text');
  const pause = new PauseGate(reader);
  // where it has drawn of its own accord: one line to a screenful, or someone reading slowly gets a new one every minute
  // and the seal and the lens never get their turn
  const drew = new Set<EntityId>();
  const already = (snap: PageSnapshot): boolean => {
    const { top = 0, bottom = snap.viewport.height } = snap.viewport;
    return snap.platforms.some((p) => drew.has(p.id) && p.rect.y < bottom && p.rect.y + p.rect.height > top);
  };
  // of its own accord: only in real text, and from where its ribbon does not run across the rest of it
  const marks = sameAsLast((snap, loco, p) => {
    if (!isReading(p)) return false;
    const h = tallIn(loco);
    return workPlace(snap, clearOf(snap, h), loco, h, alongside(p.rect), strokeJobs(snap, p, rowsOf(p)), true) !== null;
  });
  // to pick from: words with a line on screen that it can mark, not a header with nothing but links and a search box in
  // it. A box out of the window altogether may yet be scrolled to
  const canMark = (p: Platform, snap: PageSnapshot, linesOf: (id: EntityId) => ReadonlyArray<Rect2D>): boolean => {
    const { top = 0, bottom = snap.viewport.height } = snap.viewport;
    return p.rect.y >= bottom || p.rect.y + p.rect.height <= top || linesShown(snap, p, linesOf(p.id), top, bottom).length > 0;
  };
  return {
    meta: { id: 'highlight', nameKey: 'skill.highlight.name', cooldownSec: 35, maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['mark'],
    scoreSuitability: reactive(reader, ['mark'], isText, true, (snap, _can, loco) => (pause.open(snap, CLOSE_READ_MS) && !already(snap) ? readingSpot(snap, (p) => marks(snap, loco, p)) : null), {
      // on a whim too: words it can get to, not the box they are in
      rest: (snap, loco) => pickTarget(['mark'], snap, loco, { allowAnchored: true, filter: (p) => isWritten(p) && comesTo(snap, loco, p) }).targetId,
      gets: marks,
    }),
    canTarget: (id, snap, _picking, linesOf) => only((p) => isText(p) && (linesOf === undefined || canMark(p, snap, linesOf)), 'reason.highlight.target')(id, snap),
    async execute(ctx) {
      pause.use();
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        const jobAt: JobAt = (who) => {
          const p = platformOf(ctx);
          return p ? strokeJobs(ctx.world.getSnapshot(), p, linesOf(ctx, p))(who) : [];
        };
        const spotAt = (x: number): number => alongside(platformOf(ctx)?.rect ?? { x, y: 0, width: 0, height: 0 })(x);
        let up = false;
        if (ctx.origin === 'auto') {
          const from = await walkUpToWork(ctx, spotAt, jobAt, true);
          if (!from || stopped()) return;
          await faceTo(ctx, from.facing);
          up = overhead(ctx, from.job.on?.y ?? 0);
        } else {
          const p0 = platformOf(ctx);
          if (!p0) return;
          // its ribbon stretches: from where it stands, if it can sweep along a line from there, and otherwise straight to
          // where it can, once: it stands still to draw, as the ribbon comes from its raised hand
          if (!ribbonReach(ctx) || !drawsFrom(ctx, lineNear(ctx, p0))) {
            await approach(ctx, (on) => drawingSpot(ctx, p0, on));
            if (stopped()) return;
            if (!ribbonReach(ctx) && !(await fromAfar(ctx, middleOf(ctx, p0)))) return;
            if (stopped()) return;
            // it got to some other stand than it had in mind: along that
            if (!drawsFrom(ctx, lineNear(ctx, p0)) && ctx.locomotion.moveToPoint(drawingSpot(ctx, p0, platformOf(ctx, ctx.locomotion.getState().anchorPlatformId) ?? p0))) {
              await ctx.waitUntilArrived(4);
              // not there yet (a long line, the way cut short): from where it is
              const at = ctx.locomotion.getState();
              if (at.inTransit && at.stance === 'grounded') ctx.locomotion.moveToPoint(at.x);
            }
          }
          if (stopped()) return;
          const under = lineNear(ctx, p0);
          // no line there to mark: it says it can't (the runner, for a skill that never got going)
          if (!under && ctx.world.domSandbox.textLines) return;
          // with the longer part of the line in front of it
          if (under) await faceTo(ctx, under.x + under.width / 2 - ctx.locomotion.getState().x + SPOT_ENOUGH_PX * ctx.world.viewport.scale);
          up = !under || overhead(ctx, under.y);
        }
        if (stopped()) return;
        ctx.setStage('windup');
        callIfAsked(ctx, 'skill.highlight.call');
        ctx.setPoseAndExpr(up ? 'x-scan' : 'read', 'x-squint');
        await ctx.waitSeconds(ctx.origin === 'auto' ? LOOK_OVER_SEC : 1.2);
        if (stopped() || (ctx.origin === 'auto' && !(await readyFrom(ctx, spotAt, jobAt)))) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('x-lead', 'focused');
        await ctx.waitSeconds(TAKE_UP_SEC);
        if (stopped()) return;
        const p = platformOf(ctx);
        // the line next to its head, not the paragraph's first line a long way up: its ribbon reaches up to it and
        // sweeps along it (the words in between are no floor to stand on)
        const plan = ctx.origin === 'auto' ? await readyFrom(ctx, spotAt, jobAt) : null;
        if (ctx.origin === 'auto' && (!plan || plan.facing !== ctx.locomotion.getState().facing)) return;
        const line = plan ? strokeOf(plan) : p ? lineNear(ctx, p) : null;
        // the visitor has scrolled the words away meanwhile
        if (!line && ctx.world.domSandbox.textLines) {
          await letBe(ctx);
          return;
        }
        const drawSec = line ? clamp(line.width / HIGHLIGHT_PX_PER_SEC, 1.8, 4) : 2.2;
        let errand: Errand | null = null;
        let t0 = Infinity;
        if (p && line) {
          // nothing between its hand and the line: the call has been said
          ctx.world.bubble.hide();
          const along = plan ? null : alongLine(ctx, p, line);
          const rel = { y: line.y - p.rect.y + line.height * PEN_DOWN, dips: along?.dips ?? plan?.job.spots[0]?.dips };
          // the pen is at the end of the yellow all along it: the highlight is its doing, not the page's
          const penAt = (): number => line.x - 1 + (line.width + 4) * strokeAt((ctx.world.clock.now() - t0) / 1000 / drawSec);
          errand = sendRibbon(ctx, fx, p, () => ({ ...rel, x: penAt() - p.rect.x, way: along?.way(penAt()) }), drawPen, plan);
          await errand.go(1, 0, 0.35);
          if (stopped()) return;
          await errand.waitSeconds(0.12);
          if (stopped() || errand.lostAt() !== null) return;
        }
        t0 = ctx.world.clock.now();
        if (ctx.origin === 'auto' && ctx.targetPlatformId !== null) drew.add(ctx.targetPlatformId);
        const lifted = (): boolean => (errand?.lostAt() ?? null) !== null;
        // the line where it is now, scrolled along since it was picked: the pen has gone with it, and so must the ink
        const now = platformOf(ctx);
        const inked = line && p && now ? { ...line, x: line.x + now.rect.x - p.rect.x, y: line.y + now.rect.y - p.rect.y } : line;
        // picked up or called away in the middle of it too: the line ends there, it does not go on by itself
        const drawn = fx.mark({ kind: 'highlight', drawSec, ttlSec: MARK_STAYS_SEC, color: HIGHLIGHT_INK, lines: inked ? [inked] : undefined, until: () => stopped() || lifted() });
        // the squeak of the pen, now and then
        for (let left = drawSec; left > SQUEAK_SEC * 1.5 && !stopped() && !lifted(); left -= SQUEAK_SEC) {
          await (errand ?? ctx).waitSeconds(SQUEAK_SEC);
          if (!lifted()) fx.sound('rustle', 0.1);
        }
        await drawn;
        // the page has moved on under it: the pen came up where it was, and a good half of a stroke is a stroke
        if (stopped() || ((errand?.lostAt() ?? Infinity) - t0) / 1000 < drawSec * STROKE_ENOUGH) return;
        if (errand && !lifted()) {
          await errand.go(1, 6, 0.12);
          if (stopped()) return;
          await errand.go(0, 0, 0.3, (u) => u * u);
          errand.done();
        }
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr(up ? 'x-scan' : 'x-peer', 'happy');
        await ctx.waitSeconds(0.8);
        if (stopped()) return;
        ctx.setPoseAndExpr('idle', 'x-proud');
        await ctx.waitSeconds(1.4);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** How fast its lens goes along a line, slowly enough to read what is in it (px/s at scale 1), and how long one way at least and at most (seconds) */
const LENS_PX_PER_SEC = 62;
const LENS_WAY_SEC = [1.4, 3.3] as const;
/** ... with a stop at the far end, where something has caught its eye */
const LENS_STOP_SEC = 0.6;
/** From the end of the line by its hand (just ahead of the hand, where it stands over the line) this far along it (lens radii), and back; with less than this much of the line ahead of it, it turns round first */
const LENS_FROM = 0.5;
const LENS_SWEEP = 4.5;
const LENS_ROOM = 2;
/** The lens stays this much of itself (radii) inside either end of the line: there is nothing to read past it */
const LENS_INSIDE = 0.5;

/** Where along the line the middle of its lens goes, from the end by its hand, for someone standing there */
function sweepOn(who: Holder, line: Rect2D, radius: number): readonly [number, number] {
  const inset = Math.min(radius * LENS_INSIDE, line.width / 2);
  const [lo, hi] = [line.x + inset, line.x + line.width - inset];
  const from = clamp(handOf(who).x + who.facing * radius * LENS_FROM, lo, hi);
  return [from, clamp(from + who.facing * radius * LENS_SWEEP, lo, hi)];
}

/** Reading a line of this block with its lens, for someone standing there: the nearest lines first, none so short that the lens would hardly move */
function lensJobs(snap: PageSnapshot, p: Platform, lines: readonly Rect2D[], radius: number): JobAt {
  const words = new Map<Rect2D, () => readonly Rect2D[]>();
  const { top = 0, bottom = snap.viewport.height } = snap.viewport;
  const shown = linesShown(snap, p, lines, top, bottom).filter((l) => l.width >= radius * LENS_LINE);
  return (who) => {
    const head = { x: who.x, y: who.y - who.h };
    return byHead(shown, head).slice(0, LINES_TRIED).flatMap((on): Offer[] => {
      const [a, b] = sweepOn(who, on, radius);
      // it would stay where it is: from the other side of the line, or facing the other way, there is more to read
      if (Math.abs(b - a) < radius * LENS_ROOM) return [];
      let off = words.get(on);
      if (!off) words.set(on, (off = keepOff(snap, p, () => lines, on)));
      const y = on.y + on.height / 2;
      const far = Math.hypot(Math.max(0, on.x - who.x, who.x - on.x - on.width), y - head.y);
      return [{ job: { spots: [{ x: a, y }, { x: b, y }], on, tool: radius }, far, words: off }];
    });
  };
}
/** A line at least this long (lens radii) is worth reading with a lens */
const LENS_LINE = 3.5;

/** This far past either end of a line (body heights) it still stands beside it */
const LENS_BESIDE = 0.6;

/** Up on this, the nearest place with as much of a line ahead of it, on one side, as its lens goes along */
function readingFrom(ctx: SkillExecutionContext, p: Platform, on: Platform, radius: number): number {
  const { x } = ctx.locomotion.getState();
  const line = lineNear(ctx, p, radius * LENS_LINE, { x: clamp(x, p.rect.x, p.rect.x + p.rect.width), y: on.rect.y });
  if (!line) return p.rect.x + p.rect.width * 0.3;
  const beside = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale * LENS_BESIDE;
  const [x0, x1] = [line.x - beside, line.x + line.width + beside];
  const need = Math.min(radius * (LENS_SWEEP + LENS_FROM + LENS_INSIDE) + beside, x1 - x0);
  const sides = [[x0, x1 - need], [x0 + need, x1]] as const;
  const spots = sides.map(([a, b]) => clamp(x, a, b)).sort((a, b) => Math.abs(a - x) - Math.abs(b - x));
  return clearSpot(ctx, on, sides) ?? spots[0] ?? x;
}

/** Its clip, bent into a lens: steel wire with an ink outline to it */
const LENS_WIRE = { frame: PEN_INK, handle: '#8A8F96' };

/** Magnifier: bends its clip into a lens and slowly reads over the code block (or small print) you stopped on. */
function magnifier(reader: ReaderWatch): SkillDefinition {
  // only what comes out larger in it: a lens with everything in it the size it is outside is no lens
  const ok = (p: Platform): boolean => (p.semantic === 'text' || p.semantic === 'code') && enlarges(p);
  const pause = new PauseGate(reader);
  const reads = sameAsLast((snap, loco, p) => {
    const h = tallIn(loco);
    return workPlace(snap, clearOf(snap, h), loco, h, alongside(p.rect), lensJobs(snap, p, rowsOf(p), lensRadius(p.rect)), true) !== null;
  });
  return {
    meta: { id: 'magnifier', nameKey: 'skill.magnifier.name', cooldownSec: 40, maxTier: 'proxy', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['lens'],
    scoreSuitability: reactive(reader, ['lens'], ok, false, (snap, _can, loco) => {
      if (!pause.open(snap, CODE_READ_MS)) return null;
      const code = readingSpot(snap, (p) => p.semantic === 'code' && ok(p));
      // only when the code is what's in the middle of the screen
      const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
      const mid = vy + (vh - vy) * 0.45;
      return code && code.rect.y < mid + 160 && code.rect.y + code.rect.height > mid - 160 && reads(snap, loco, code) ? code : null;
    }, { gets: reads }),
    canTarget: only(ok, 'reason.magnifier.target'),
    async execute(ctx) {
      pause.use();
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        const jobAt: JobAt = (who) => {
          const p = platformOf(ctx);
          return p ? lensJobs(ctx.world.getSnapshot(), p, linesOf(ctx, p), lensRadius(p.rect))(who) : [];
        };
        const spotAt = (x: number): number => alongside(platformOf(ctx)?.rect ?? { x, y: 0, width: 0, height: 0 })(x);
        if (ctx.origin === 'auto') {
          const from = await walkUpToWork(ctx, spotAt, jobAt, true);
          if (!from || stopped()) return;
          await faceTo(ctx, from.facing);
        } else {
          const p0 = platformOf(ctx);
          if (!p0) return;
          await approach(ctx, (on) => readingFrom(ctx, p0, on, lensRadius(p0.rect)));
          if (stopped()) return;
          if (!reach(ctx) && !ribbonReach(ctx) && !(await fromAfar(ctx, middleOf(ctx, p0)))) return;
        }
        if (stopped()) return;
        ctx.setStage('windup');
        callIfAsked(ctx, 'skill.magnifier.call');
        ctx.setPoseAndExpr('x-adjustClip', 'curious');
        await ctx.waitSeconds(1);
        if (stopped()) return;
        const p = platformOf(ctx);
        // scrolled out of the window meanwhile: it says so
        if (!p || !targetShows(ctx)) {
          ctx.setStage('approach');
          return;
        }
        const radius = lensRadius(p.rect);
        const plan = ctx.origin === 'auto' ? await readyFrom(ctx, spotAt, jobAt) : null;
        if (ctx.origin === 'auto' && !plan) return;
        ctx.setStage('sustain');
        // a line with something to read in it, not the closing brace of the code; without line boxes, along the middle of what shows of it
        const line = plan?.job.on ?? lineNear(ctx, p, radius * LENS_LINE) ?? { ...p.rect, y: middleOf(ctx, p).y, height: 0 };
        // the lens stays in front of it all the way, never across its face: round to the other side, if there is next to
        // nothing to read ahead of it and more over there
        const goes = (facing: 1 | -1): number => {
          const [a, b] = sweepOn({ ...holding(ctx), facing }, line, radius);
          return Math.abs(b - a);
        };
        const { facing } = ctx.locomotion.getState();
        if (plan) await faceTo(ctx, plan.facing);
        else if (goes(facing) < radius * LENS_SWEEP * 0.75 && goes(facing > 0 ? -1 : 1) > goes(facing)) await faceTo(ctx, -facing);
        if (stopped()) return;
        ctx.world.bubble.hide();
        ctx.setPoseAndExpr('x-lead', 'x-squint');
        await ctx.waitSeconds(TAKE_UP_SEC);
        if (stopped()) return;
        const [x0, x1] = sweepOn(holding(ctx), line, radius).map((x) => x - p.rect.x) as [number, number];
        const y = clamp((line.y + line.height / 2 - p.rect.y) / Math.max(1, p.rect.height), 0, 1);
        const way = clamp(Math.abs(x1 - x0) / (LENS_PX_PER_SEC * ctx.world.viewport.scale), ...LENS_WAY_SEC);
        const lensSec = way * 2 + LENS_STOP_SEC;
        const clear = plan ? stillClear(ctx, p, plan) : null;
        const put = { away: false };
        // where the words are further away than the handle is long, its ribbon holds the handle, or the lens would float there
        let grip: { x: number; y: number } | null = null;
        let over = 0;
        const offRibbon = stretchRibbon(ctx, fx, () => grip, undefined, plan?.way);
        const looked = fx.magnify({
          durationSec: lensSec,
          fromHand: true,
          colors: LENS_WIRE,
          path: (u) => {
            const t = u * lensSec;
            const k = t < way ? strokeAt(t / way) : 1 - strokeAt((t - way - LENS_STOP_SEC) / way);
            over = (x0 + (x1 - x0) * k) / Math.max(1, p.rect.width);
            return { x: over, y };
          },
          holder: () => raisedHand(ctx),
          until: () => (put.away ||= clear?.() === false),
          // out to it as it comes up, back as it goes, and its end wrapped round the handle
          onMove: (at, _alpha, far) => {
            const hand = raisedHand(ctx);
            const k = 1 + (HANDLE_WRAP * ctx.world.viewport.scale) / Math.max(1, far);
            // the handle reaches its hand (as the lens comes up, and as it goes back): nothing to hold it by
            grip = far < 2 ? null : { x: hand.x + (at.x - hand.x) * k, y: hand.y + (at.y - hand.y) * k };
            // reading what is in the lens
            const r = fx.rectOf(p.id);
            if (r) watch(ctx.puppet, { x: r.x + r.width * over, y: r.y + r.height * y });
          },
        });
        await Promise.race([looked, ctx.waitSeconds(way)]);
        if (!stopped() && !put.away) ctx.setPoseAndExpr('x-lead', 'curious');
        await Promise.race([looked, ctx.waitSeconds(LENS_STOP_SEC)]);
        if (!stopped() && !put.away) ctx.setPoseAndExpr('x-lead', 'x-squint');
        const { degraded } = await looked;
        offRibbon();
        // the page has moved on under it, or the visitor wanted those words back: it has put its lens away, and that is that
        if (stopped() || put.away || (degraded && ctx.allowedTier === 'proxy')) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('look', 'happy');
        await ctx.waitSeconds(1.4);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** A stand whose top is in view with room on it, for a plane to land where it can be seen */
function landsInView(snap: PageSnapshot, p: Platform, h: number): boolean {
  const top = snap.viewport.top ?? 0;
  const bottom = snap.viewport.bottom ?? snap.viewport.height;
  return p.semantic !== 'edge' && p.semantic !== 'control' && p.perch !== 'never' && p.rect.x + p.rect.width >= 0 && p.rect.x <= snap.viewport.width && p.rect.y >= top + h && p.rect.y <= bottom - 8 && p.walkableSegments.length > 0;
}

/** Somewhere to stand that a paper plane could reach from here: far enough sideways, not much higher up. */
function planeTargets(clear: PageSnapshot, loco: LocomotionSnapshot, h: number): Platform[] {
  return clear.platforms.filter((p) => {
    if (p.rect.width < 64 || p.id === loco.anchorPlatformId || !landsInView(clear, p, h)) return false;
    const cx = p.rect.x + p.rect.width / 2;
    return Math.abs(cx - loco.x) >= PLANE_MIN_PX && p.rect.y > loco.y - h * 0.8;
  });
}

/** How long it likes to stay up (seconds): a loop and a turn round the page on the way, where there is room for them */
const AIR_SEC = 6;
/** Folding up takes a second and a half: in the air for less than this (seconds) is hardly a flight, and it had better take off from somewhere else */
const REAL_SEC = 1;
/** In a window narrower than this (body heights) it takes off and comes down near its sides: from the middle there is no room to turn in */
const NARROW = 9;
/** Landing this near a place that was picked (body heights) is as good as on it: words in the middle of a page are nothing to stand on */
const BESIDE = 2;
/** Working out a flight takes a moment: the nearest few places are tried, and what it stands on */
const LANDINGS_TRIED = 6;
/** It walks at most this far to the end of what it stands on to take off from there (px) */
const RUNWAY_PX = 360;
/** ... and stops this far short of the end (px) */
const RUNWAY_END_PX = 16;
/** It never stands nearer to the window's side than this, past half its width (px; as motion has it) */
const SCREEN_GAP_PX = 24;
/** With no flying from there: it looks at this many spots a short way off, and at the nearest few places to land from each */
const RUNWAYS_TRIED = 8;
const RUNWAY_LANDINGS = 2;

/** How far a stand is from a place on the page: 0 on it */
function standGap(q: Platform, r: Rect2D): number {
  const dy = Math.max(0, q.rect.y - r.y - r.height, r.y - q.rect.y);
  return Math.min(...q.walkableSegments.map(([a, b]) => Math.hypot(Math.max(0, a - r.x - r.width, r.x - b), dy)));
}

/** The page the way a plane sees it, for the picker: only where it could land without covering words (where there is no such place at all, straddling the edge of a card will do, as motion has it) */
function runwaysOn(snap: PageSnapshot, h: number): PageSnapshot {
  const clear = clearOf(snap, h);
  return clear.platforms.some((p) => landsInView(clear, p, h)) ? clear : withHeadroom(snap, h * BOOKMARK_PAINT_BOX.above, h * BOOKMARK_PAINT_BOX.halfWidth, true);
}

/** Somewhere to take off from */
interface Runway {
  readonly platformId: EntityId;
  readonly x: number;
}

/** A flight it can make: where to, whereabouts on it, and which way it sets off */
interface Trip {
  readonly id: EntityId;
  readonly ratio: number;
  readonly dir: -1 | 1;
  /** A round over the page, or a good long way over; not just there in a flash */
  readonly real: boolean;
  /** It comes down on the place it was given, or as good as that */
  readonly onIt: boolean;
  /** It comes down in front of some words */
  readonly over: boolean;
  /** It comes down clear of another pet standing or asleep there, not right through it */
  readonly clear: boolean;
  /** How far along the page that is (px) */
  readonly far: number;
}

/** Which flights will do */
interface TripWanted {
  /** Down in front of some words too */
  readonly over?: boolean;
  /** From there instead of from where it stands, to see whether it is worth the walk */
  readonly from?: Runway;
  /** This many of the nearest places to land, and what it stands on */
  readonly tried?: number;
}

/** The better of two flights: to the place it was given before anywhere else; and then a real one, and not through anybody */
const worth = (t: Trip | null): number => (t ? 1 + Number(t.real) + Number(t.clear) + 2 * Number(t.onIt) : 0);
/** There is none better than this */
const WORTH_MOST = 5;

/** How near a place counts as there (px): only what is within it, if it can land on that itself (`ground`: without covering words) */
function besideOf(ctx: SkillExecutionContext, to: Platform, ground: PageSnapshot = ctx.world.getSnapshot()): number {
  const h = tallIn(ctx.locomotion.getState());
  return ground.platforms.some((q) => q.id === to.id && landsInView(ground, q, h)) ? 0 : h * BESIDE;
}

/** No need to look for another: a real flight, and, picked by the visitor, to that very place if it is anything to land on */
const willDo = (ctx: SkillExecutionContext, to: Platform | undefined, trip: Trip | null): boolean => trip?.real === true && (trip.onIt || !to || ctx.origin !== 'user' || besideOf(ctx, to) > 0);

const isNarrow = (ctx: SkillExecutionContext): boolean => ctx.world.viewport.visible.width < NARROW * BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;

/** How long a flight it asks for: with reduced motion it only glides straight over */
const flightOf = (ctx: SkillExecutionContext, real: boolean): { readonly airSec?: number; readonly leastSec?: number } => (real && !ctx.world.viewport.reducedMotion ? { airSec: AIR_SEC, leastSec: REAL_SEC } : {});

/** The stretch of what it stands on that it is on */
function stretchHere(ctx: SkillExecutionContext, ground: PageSnapshot): readonly [number, number] | null {
  const s = ctx.locomotion.getState();
  const segs = ground.platforms.find((q) => q.id === s.anchorPlatformId)?.walkableSegments ?? [];
  return segs.find(([a, b]) => s.x >= a - 2 && s.x <= b + 2) ?? null;
}

/** As much of this stretch as it can stand on without half of it going out of the window, and the ends of it to take off from (null: too short) */
function runwayOn(ctx: SkillExecutionContext, [a, b]: readonly [number, number]): { readonly within: readonly [number, number]; readonly left: number; readonly right: number } | null {
  const vis = ctx.world.viewport.visible;
  const inset = tallIn(ctx.locomotion.getState()) * BOOKMARK_PAINT_BOX.halfWidth + SCREEN_GAP_PX;
  const within = [Math.max(a, vis.x + inset), Math.min(b, vis.x + vis.width - inset)] as const;
  const [left, right] = [Math.max(within[0], a + RUNWAY_END_PX), Math.min(within[1], b - RUNWAY_END_PX)];
  return left <= right ? { within, left, right } : null;
}

/** The page as a plane sees it: where it could come down without covering words, or (`over`) anywhere it can stand */
const landingsOn = (ctx: SkillExecutionContext, over: boolean): PageSnapshot => (over ? null : ctx.locomotion.clearGround?.()) ?? ctx.world.getSnapshot();

/**
 * The flight to make from here, asked of the motion layer before it folds: on to the place it was given; else on to
 * whatever is nearest to that, beside it or under it; and if that is what it stands on, a lap and back to the other end.
 * Without a place, as far as there is to go. With no room for a round to the place it was given, straight over to it.
 * Null: no room to fly anywhere from this spot.
 */
function tripFrom(ctx: SkillExecutionContext, to: Platform | undefined, { over = false, from, tried = LANDINGS_TRIED }: TripWanted = {}): Trip | null {
  const loco = ctx.locomotion;
  if (!loco.glideTo || !loco.glideFacing) return null;
  const ground = landingsOn(ctx, over);
  const here = loco.getState();
  const s = from ? { x: from.x, anchorPlatformId: from.platformId } : here;
  const h = tallIn(here);
  const vis = ctx.world.viewport.visible;
  const far = (q: Platform): number => {
    // the window's bottom edge only to come back to
    if (q.semantic === 'edge') return Infinity;
    if (to) return q.id === to.id ? -1 : standGap(q, to.rect);
    return q.id === s.anchorPlatformId ? 1 : -Math.abs(q.rect.x + q.rect.width / 2 - s.x);
  };
  // a place it can land on is reached by landing on it, not on what is next to it, let alone on what it took off from
  const near = to ? besideOf(ctx, to, ground) : 0;
  const nearOwn = to ? besideOf(ctx, to) : 0;
  const landings = ground.platforms.filter((q) => q.walkableSegments.length > 0 && (q.id === s.anchorPlatformId || landsInView(ground, q, h))).sort((a, b) => far(a) - far(b));
  const own = landings.findIndex((q) => q.id === s.anchorPlatformId);
  let best: Trip | null = null;
  for (const q of [...landings.slice(0, tried), ...landings.slice(Math.max(own, tried), own + 1)]) {
    const [a, b] = q.walkableSegments.reduce((m, seg) => (seg[1] - seg[0] > m[1] - m[0] ? seg : m));
    const onIt = !to || q.id === to.id || standGap(q, to.rect) <= (q.id === s.anchorPlatformId || q.id === here.anchorPlatformId ? nearOwn : near);
    // nearest first: anywhere else is no better than what there is
    if (best && !onIt && (best.onIt || best.real)) return best;
    const met = ctx.world.getPeers().some((o) => o.bounds !== null && Math.abs(o.y - q.rect.y) < h * 2 && o.x > q.rect.x && o.x < q.rect.x + q.rect.width);
    const away = (ratio: number): number => Math.abs(a + (b - a) * ratio - s.x);
    const ends = [0.05, 0.95].sort((u, v) => away(v) - away(u));
    // in a narrow window at the end by its side
    const side = (ratio: number): number => Math.min(a + (b - a) * ratio - vis.x, vis.x + vis.width - a - (b - a) * ratio);
    if (isNarrow(ctx)) ends.sort((u, v) => (Math.abs(side(u) - side(v)) < h ? 0 : side(u) - side(v)));
    // beside the place that was picked: whereabouts along it that is (one that is no wider than that place: in the middle)
    const by = to && q.id !== to.id && b - a > to.rect.width ? clamp((to.rect.x + to.rect.width / 2 - a) / (b - a), 0.05, 0.95) : 0.5;
    for (const ratio of isNarrow(ctx) ? [...ends, by] : q.id === s.anchorPlatformId && away(by) < h * 2 ? ends : [by, ...ends]) {
      // a round there; or else straight over, if that is no mere hop. Clear of whoever stands there, if it can be
      for (const [real, clear] of [[true, true], ...(met ? [[true, false]] : []), ...(away(ratio) >= h * 2 ? [[false, true], ...(met ? [[false, false]] : [])] : [])] as Array<[boolean, boolean]>) {
        if (best && worth({ ...best, onIt, real, clear }) <= worth(best)) continue;
        const dir = loco.glideFacing(q.id, { ...flightOf(ctx, real), anchorRatio: ratio, overContent: over, clearOfPeers: clear, from });
        if (dir === null) continue;
        best = { id: q.id, ratio, dir, real, onIt, over, clear, far: away(ratio) };
        break;
      }
      if (worth(best) >= WORTH_MOST) return best;
    }
  }
  return best;
}

/** The flight there will be from right here once it has turned round to take aim, if it has its back to it: that takes it a step along, and in a narrow window that may be a step too far */
function tripHere(ctx: SkillExecutionContext, to: Platform | undefined, wanted: TripWanted = {}): Trip | null {
  const s = ctx.locomotion.getState();
  const trip = tripFrom(ctx, to, wanted);
  return trip && s.anchorPlatformId !== null && trip.dir !== s.facing ? tripFrom(ctx, to, { ...wanted, from: { platformId: s.anchorPlatformId, x: s.x + trip.dir * TURN_STEP_PX * ctx.world.viewport.scale } }) : trip;
}

/** A flight from somewhere else, and where to stand for it: turning round to take aim is a step, so that step short of where it takes off (`within`: as far as it can go) */
function tripThere(ctx: SkillExecutionContext, to: Platform | undefined, from: Runway, within: readonly [number, number], wanted: TripWanted = {}): { readonly stand: number; readonly trip: Trip } | null {
  const s = ctx.locomotion.getState();
  const trip = tripFrom(ctx, to, { ...wanted, from });
  if (!trip || trip.dir === (Math.sign(from.x - s.x) || s.facing)) return trip && { stand: from.x, trip };
  const step = trip.dir * TURN_STEP_PX * ctx.world.viewport.scale;
  const stand = clamp(from.x - step, ...within);
  const turned = Math.abs(stand + step - from.x) < 1 ? trip : tripFrom(ctx, to, { ...wanted, from: { ...from, x: stand + step } });
  return turned && { stand, trip: turned };
}

/**
 * Walks to where it takes off from, and says where it will fly from there: the end of what it stands on that it will
 * leave by; for a flight across it, or in a window it can only just turn in, the end nearer to it (nearer to the
 * window's side), from where there is the whole width to fly in. Null: no room to fly at all.
 */
async function toRunway(ctx: SkillExecutionContext, to: () => Platform | undefined): Promise<Trip | null> {
  const loco = ctx.locomotion;
  const ground = loco.clearGround?.() ?? ctx.world.getSnapshot();
  const here = stretchHere(ctx, ground);
  const ends = here && runwayOn(ctx, here);
  const s = loco.getState();
  const trip = tripHere(ctx, to());
  const { anchorPlatformId } = s;
  if (!ends || anchorPlatformId === null || (trip && ground.platforms.find((q) => q.id === anchorPlatformId)?.semantic === 'edge')) return trip;
  const { left, right, within } = ends;
  const vis = ctx.world.viewport.visible;
  const narrow = isNarrow(ctx);
  const bySide = left - vis.x < vis.x + vis.width - right ? left : right;
  const nearer = s.x - left < right - s.x ? left : right;
  const lap = trip?.id === anchorPlatformId;
  const first = trip && !lap && !narrow ? (trip.dir < 0 ? left : right) : narrow && Math.abs(left - vis.x - (vis.x + vis.width - right)) > tallIn(s) ? bySide : nearer;
  // the other end only for want of a real flight there from here; and only where there is a flight to make from
  // (of two short ones the longer: the shorter is the steeper)
  const tried = (willDo(ctx, to(), trip) ? [first] : [first, first === left ? right : left]).filter((x) => Math.abs(x - s.x) < RUNWAY_PX);
  const [end] = tried.flatMap((x) => tripThere(ctx, to(), { platformId: anchorPlatformId, x }, within) ?? []).sort((u, v) => worth(v.trip) - worth(u.trip) || (u.trip.real ? 0 : v.trip.far - u.trip.far));
  if (!end || worth(end.trip) < worth(trip)) return trip;
  if (loco.moveToPoint(end.stand, { speed: paceTo(ctx, end.stand) })) await ctx.waitUntilArrived(6);
  if (aborted(ctx)) return null;
  return Math.abs(loco.getState().x - end.stand) < 4 ? end.trip : tripHere(ctx, to());
}

/**
 * No real flight from where it stands: a spot a short way off with a better one than `best`, on what it stands on or on
 * the nearest stands; for want of a real one, a short glide on to the place it was given. Asked of the motion layer from
 * here, one spot a frame, so it only goes where there really is one.
 */
async function runwayNear(ctx: SkillExecutionContext, to: () => Platform | undefined, over: boolean, best: Trip | null): Promise<StandChoice & { readonly trip: Trip } | null> {
  const s = ctx.locomotion.getState();
  const h = tallIn(s);
  const snap = landingsOn(ctx, over);
  if (!snap.platforms.some((q) => landsInView(snap, q, h))) return null;
  const spots: Array<Runway & { readonly way: number; readonly within: readonly [number, number] }> = [];
  const near = standsNear(snap, ctx.world.viewport.visible, s).filter((c) => c.id !== s.anchorPlatformId);
  // both ends of what it stands on, beside the words, have been asked already (toRunway)
  for (const id of [...(over ? [s.anchorPlatformId] : []), ...near.slice(0, 3).map((c) => c.id)]) {
    const q = snap.platforms.find((p) => p.id === id);
    for (const seg of q?.walkableSegments ?? []) {
      const on = runwayOn(ctx, seg);
      if (!q || !on) continue;
      for (const x of new Set([on.left, clamp(s.x, on.left, on.right), on.right])) spots.push({ platformId: q.id, x, way: Math.hypot(x - s.x, q.rect.y - s.y), within: on.within });
    }
  }
  let short: (StandChoice & { readonly trip: Trip }) | null = null;
  for (const { platformId, x, within } of spots.filter((r) => r.way < RUNWAY_PX).sort((a, b) => a.way - b.way).slice(0, RUNWAYS_TRIED)) {
    const there = tripThere(ctx, to(), { platformId, x }, within, { over, tried: RUNWAY_LANDINGS });
    const at = there && worth(there.trip) > worth(best) ? { id: platformId, x: there.stand, trip: there.trip } : null;
    if (at?.trip.real) return at;
    if (at?.trip.onIt) short ??= at;
    await ctx.waitSeconds(0);
    if (aborted(ctx)) return null;
  }
  return short;
}

/**
 * The visitor asked for a flight, and from where it stands there is no real one there: from a spot a short way off, then. With
 * no room to come down beside the words at all, in front of some for a moment. Else the short one there is (`best`), if
 * any. Null: nowhere to fly.
 */
async function anyTrip(ctx: SkillExecutionContext, to: () => Platform | undefined, best: Trip | null): Promise<Trip | null> {
  let trip = best;
  for (const over of [false, true]) {
    if (over && trip?.onIt) return trip;
    const here = over ? tripHere(ctx, to(), { over }) : null;
    if (worth(here) > worth(trip)) trip = here;
    if (willDo(ctx, to(), trip)) return trip;
    const at = await runwayNear(ctx, to, over, trip);
    if (aborted(ctx)) return null;
    if (at && (await goToStand(ctx, [at], 6))) trip = Math.abs(ctx.locomotion.getState().x - (at.x ?? 0)) < 4 ? at.trip : tripHere(ctx, to(), { over });
    if (aborted(ctx) || willDo(ctx, to(), trip)) return trip;
  }
  return trip;
}

/** Paper rustling in a turn: this much of one (radians a second), this long apart at the least (seconds), and this many times a flight */
const RUSTLE_TURN = 1.4;
const RUSTLE_GAP_SEC = 1.2;
const RUSTLES = 3;

/** Waits for it to come down; in the turns on the way its paper rustles */
async function aloft(ctx: SkillExecutionContext, fx: VerbEffects): Promise<void> {
  const flight = { over: false };
  const landed = ctx.waitUntilArrived(16).finally(() => (flight.over = true));
  let heading: number | null = null;
  let last = 0;
  let times = 0;
  await fx.frames(16, (dt, t) => {
    const { vx, vy } = ctx.locomotion.getState();
    const now = Math.atan2(vy, vx);
    const turned = heading === null ? 0 : Math.abs(Math.atan2(Math.sin(now - heading), Math.cos(now - heading)));
    heading = now;
    if (dt > 0 && turned / dt > RUSTLE_TURN && t - last > RUSTLE_GAP_SEC && times < RUSTLES) {
      last = t;
      times++;
      fx.sound('rustle', 0.12);
    }
    return !flight.over;
  });
  await landed;
}

async function fly(ctx: SkillExecutionContext, fx: VerbEffects, stopped: () => boolean): Promise<void> {
  const loco = ctx.locomotion;
  const to = (): Platform | undefined => platformOf(ctx);
  ctx.setStage('approach');
  // what there is to land on turns up in a moment, where the page has just jumped to (the window's bottom edge is always there)
  await readAround(ctx, () => {
    const trip = tripFrom(ctx, to());
    return loco.glideFacing === undefined || (trip?.real === true && platformOf(ctx, trip.id)?.semantic !== 'edge');
  });
  if (stopped()) return;
  // still dropping in (a demo card just opened under it): land first, a plane takes off from the ground. Waiting under the
  // window (words all over it) it is not coming by itself: over there, below
  const s = loco.getState();
  const vis = ctx.world.viewport.visible;
  if (s.stance !== 'grounded' && s.y < vis.y + vis.height + tallIn(s)) await ctx.waitUntilArrived(3);
  if (stopped()) return;
  const p = to();
  // out of sight, or nothing to glide with: over there first
  if (p && (!inSight(ctx) || !loco.glideTo)) {
    const near = [false, true].map((over) => standsNear(landingsOn(ctx, over), ctx.world.viewport.visible, middleOf(ctx, p)).slice(0, 4));
    await goToStand(ctx, [{ id: p.id }, ...(near.find((c) => c.length > 0) ?? [])], 10);
    if (stopped()) return;
  }
  let trip = await toRunway(ctx, to);
  if (!stopped() && loco.glideTo) trip = ctx.origin === 'user' && !willDo(ctx, to(), trip) ? await anyTrip(ctx, to, trip) : trip?.real ? trip : null;
  // it does not fold up for nothing. Asked for, it says it can't get there (the runner, for a skill that never got going)
  if (stopped() || (trip === null && loco.glideTo)) return;
  // the page may move on meanwhile, and that way be no good any more: wherever it can go then
  const now = (): Trip | null => tripFrom(ctx, to()) ?? (ctx.origin === 'user' ? tripFrom(ctx, to(), { over: true }) : null);
  ctx.setStage('windup');
  call(ctx, 'skill.paper-plane.call');
  ctx.setPoseAndExpr('windup', 'focused');
  await ctx.waitSeconds(0.35);
  if (stopped()) return;
  // the page has just been scrolled: what it stood on went under the header, and it is hopping back into view
  if (loco.getState().stance !== 'grounded') {
    await ctx.waitUntilArrived(3);
    if (stopped()) return;
    trip = now();
  }
  // a card high up near the edge of the window: it climbs the other way first, so it turns round to take aim that way
  if (trip && trip.dir !== loco.getState().facing) await faceTo(ctx, trip.dir);
  if (stopped()) return;
  // folds itself up where it stands, and takes aim, before it is off
  ctx.setPoseAndExpr('x-plane', 'joy');
  fx.sound('rustle', 0.45);
  await ctx.waitSeconds(FOLD_SEC * 0.45);
  if (stopped()) return;
  fx.sound('rustle', 0.3);
  await ctx.waitSeconds(FOLD_SEC * 0.55 + 0.3);
  if (stopped()) return;
  ctx.setStage('sustain');
  const off = (t: Trip | null): boolean => t !== null && loco.glideTo?.(t.id, { ...flightOf(ctx, t.real), anchorRatio: t.ratio, overContent: t.over, clearOfPeers: t.clear, facing: t.dir }) === true;
  const flying = off(trip) || off(now());
  if (flying) await aloft(ctx, fx);
  else if (!loco.glideTo) {
    // nothing to glide with: a hop in place is all it can do
    loco.hop();
    await ctx.waitSeconds(0.9);
  }
  if (stopped()) return;
  ctx.setStage('resolve');
  // unfolds on landing
  ctx.setPoseAndExpr('land', flying ? 'happy' : 'surprised');
  fx.sound('land', 0.2);
  await ctx.waitSeconds(0.1);
  if (stopped()) return;
  fx.sound('rustle', 0.35);
  await ctx.waitSeconds(UNFOLD_SEC - 0.05);
  // the page was scrolled during the flight and the card has gone under the header: nobody would see it cheer
  if (stopped() || !inSight(ctx)) return;
  // it got nowhere: nothing to cheer about
  ctx.setPoseAndExpr(flying ? 'cheer' : 'shrug', flying ? 'joy' : 'sad');
  await ctx.waitSeconds(1.6);
}

/**
 * Paper plane: folds itself into a paper plane, flies a round over the page and glides down on a card far away, then unfolds. The mind uses it
 * to travel (pet.ts); from the menu you can pick where it flies.
 */
function paperPlane(): SkillDefinition {
  // how tall it stands on this page: whoever asks what may be picked does not say
  let h: number = BOOKMARK_CHARACTER.heightPx;
  const fits = (p: Platform, snap: PageSnapshot): boolean => {
    if (p.semantic === 'edge' || p.semantic === 'control' || p.rect.width < 64) return false;
    // a box that has only just come on screen: whether there is room on it turns out in a moment
    if (p.framed === true && p.perch !== 'never' && p.walkableSegments.length === 0) return true;
    const ground = runwaysOn(snap, h);
    // nowhere to land but the window's bottom edge, which is what it stands on: a round over the page from there, and down below the place
    if (!ground.platforms.some((q) => landsInView(ground, q, h))) return true;
    return ground.platforms.some((q) => q.semantic !== 'edge' && q.semantic !== 'control' && q.perch !== 'never' && q.walkableSegments.length > 0 && standGap(q, p.rect) <= h * BESIDE);
  };
  return {
    meta: { id: 'paper-plane', nameKey: 'skill.paper-plane.name', cooldownSec: 30, maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: true },
    verbs: [],
    scoreSuitability: (snap, loco) => {
      h = tallIn(loco);
      const ground = runwaysOn(snap, h);
      const options = planeTargets(ground, loco, h);
      let best: Platform | null = null;
      let bestD = 0;
      for (const p of options) {
        // the farther (sideways) and the lower, the better a glide it makes
        const d = Math.abs(p.rect.x + p.rect.width / 2 - loco.x) + Math.max(0, p.rect.y - loco.y) * 0.5;
        if (d > bestD) {
          best = p;
          bestD = d;
        }
      }
      if (best) return { targetId: best.id, score: loco.stance === 'grounded' && loco.anchorPlatformId !== null ? 0.5 : 0.2 };
      // nothing far: any card in view will do from the menu, or else across the one it stands on. Never one off the
      // screen: it would fly out of sight, cheer where nobody sees it, and drop back in
      const near = ground.platforms.filter((p) => p.rect.width >= 64 && landsInView(ground, p, h));
      const any = near.find((p) => p.id !== loco.anchorPlatformId) ?? near[0];
      return { targetId: any?.id ?? null, score: any ? 0.05 : 0 };
    },
    canTarget: only(fits, 'reason.plane.target'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        await fly(ctx, fx, stopped);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** Turning over like a leaf, and the somersault after it (seconds) */
const LEAF_SEC = 1.2;
const FLIP_SEC = 1.15;

/** Page turn: when the site moves to another page, turns over like a page, throws in a somersault and calls out. */
function pageFlip(reader: ReaderWatch): SkillDefinition {
  return {
    meta: { id: 'page-flip', nameKey: 'skill.page-flip.name', cooldownSec: 8, maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: false },
    answersEvent: true,
    verbs: [],
    scoreSuitability: (snap) => {
      reader.observe(snap);
      const at = reader.routeChangedAt;
      return { targetId: null, score: at !== null && reader.now - at <= ROUTE_FRESH_MS ? TRIGGERED : RESTING };
    },
    async execute(ctx) {
      if (ctx.origin === 'auto') reader.consume('route');
      const { fx, stopped } = stage(ctx);
      const asked = ctx.origin === 'user';
      /** One beat of it: strikes the pose and holds it; false when it has been stopped */
      const beat = async (pose: string, expression: string, sec: number): Promise<boolean> => {
        ctx.setPoseAndExpr(pose, expression);
        await ctx.waitSeconds(sec);
        return !stopped();
      };
      try {
        ctx.setStage('approach');
        // asked to do it on a particular page (the demo card): over there first
        const on = ctx.targetPlatformId;
        if (on !== null && ctx.locomotion.getState().anchorPlatformId !== on) await goToStand(ctx, [{ id: on }], 8);
        if (stopped()) return;
        // stands still for it: stop walking first
        const st = ctx.locomotion.getState();
        if (st.stance === 'grounded' && Math.abs(st.vx) > 5 && ctx.locomotion.moveToPoint(st.x)) await ctx.waitUntilArrived(1);
        if (stopped()) return;
        ctx.setStage('windup');
        if (!(await beat('windup', 'curious', asked ? 0.45 : 0.3))) return;
        ctx.setStage('sustain');
        // turns over like the page did, and once more head over heels (not for a visitor who asked for less motion)
        ctx.setPoseAndExpr('x-leaf', 'happy');
        await ctx.waitSeconds(0.15);
        fx.sound('rustle', 0.35);
        await ctx.waitSeconds(LEAF_SEC - 0.15);
        if (stopped()) return;
        if (!ctx.world.viewport.reducedMotion) {
          ctx.setPoseAndExpr('x-flip', 'joy');
          await ctx.waitSeconds(0.27);
          fx.sound('rustle', 0.4);
          await ctx.waitSeconds(0.57);
          fx.sound('land', 0.22);
          await ctx.waitSeconds(FLIP_SEC - 0.84);
          if (stopped()) return;
        }
        ctx.setStage('resolve');
        call(ctx, 'skill.page-flip.call');
        if (!(await beat('cheer', 'happy', asked ? 1.3 : 1.5)) || !asked) return;
        // all that has knocked its clip crooked
        if (await beat('x-adjustClip', 'happy', 2.4)) await beat('idle', 'x-proud', 0.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** Fresh skill definitions every call; the skills of one call share one ReaderWatch. */
export function createBookmarkSkills(): SkillDefinition[] {
  const reader = new ReaderWatch();
  return [stamp(reader), foldCorner(reader), highlight(reader), magnifier(reader), paperPlane(), pageFlip(reader)];
}

/** The skills the sprite casts the moment the reader gives it a reason (pet.ts). */
export const BOOKMARK_REACTIONS: ReadonlyArray<string> = ['stamp', 'fold-corner', 'highlight', 'magnifier', 'page-flip'];
