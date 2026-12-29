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
import { bubbleAnchor, createSkillEffects, FOLD_MAX_PX, FOLD_MAX_RATIO, goToStand, inPlainSight, isWritten, LABEL_SEAL_LANDING, labelSealWidth, lensRadius, paceTo, pickTarget, readAround, ReaderWatch, readingSpot, rectInside, sceneAround, sectionEnd, standsIn, standsNear, strokeAt, type VerbEffects } from '@pawge/kit-skills';
import { FOLD_SEC, LEADING_CARD, RAISED_HAND, UNFOLD_SEC } from './art/body.js';
import { drawRibbon } from './art/ribbon.js';
import { BOOKMARK_CHARACTER, BOOKMARK_PAINT_BOX, BOOKMARK_VOICE } from './character.js';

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

/** Call out a line (bubble over the head). */
function call(ctx: SkillExecutionContext, key: string): void {
  const a = bubbleAnchor(ctx.puppet);
  if (a) ctx.world.bubble.show(a.x, a.y, { key, durationMs: 1600, optional: true });
}

/**
 * The line of a skill that answers someone reading: only when you asked for it. Of its own accord it works in silence. It
 * gets to most of what it sets out for, a line over every one is chatter, and what it leaves on the words speaks for itself.
 */
function callIfAsked(ctx: SkillExecutionContext, key: string): void {
  if (ctx.origin === 'user') call(ctx, key);
}

/**
 * Walk to the target: onto stands on it (the anchoring rule only allows press and mark on the platform underfoot),
 * below walks to a point under it (ratio across its width).
 */
async function approach(ctx: SkillExecutionContext, how: 'onto' | 'below', ratio = 0.5, nearX?: number): Promise<void> {
  const p = platformOf(ctx);
  if (!p) return;
  if (how === 'below') {
    await approachBelow(ctx, p, ratio, nearX);
    return;
  }
  // straight to the spot, not to the middle first and back
  await goToStand(ctx, [{ id: p.id, anchorRatio: ratio }], 10);
  if (!ctx.signal.aborted && ratio !== 0.5) {
    if (ctx.locomotion.moveToPoint(p.rect.x + p.rect.width * ratio)) await ctx.waitUntilArrived(6);
  }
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
 * many looks in all, and only the last one settles for a spot where it covers some of them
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
 * To the words from underneath: onto whatever it can stand on just below them (the line under a paragraph, the card a
 * code block sits in), or onto the words themselves; nearest first. Then along to `ratio` of their width.
 */
async function approachBelow(ctx: SkillExecutionContext, target: Platform, ratio: number, nearX?: number): Promise<void> {
  const now = (): Platform => platformOf(ctx, target.id) ?? target;
  // the page has just jumped here: what there is to stand on turns up in a moment
  await readAround(ctx, () => inReach(ctx, now(), nearX) || groundBelow(ctx, now()).some((q) => q.walkableSegments.length > 0));
  if (aborted(ctx)) return;
  const p = now();
  for (let look = 1; !(await standBelow(ctx, p, ratio, nearX, look === LOOKS)) && look < LOOKS && !aborted(ctx); look++) await ctx.waitSeconds(LOOK_AGAIN_SEC);
  if (aborted(ctx) || inReach(ctx, p, nearX) || ctx.locomotion.getState().anchorPlatformId === p.id) return;
  // nothing underneath to stand on: onto the words themselves
  if (ctx.locomotion.navigateToPlatform(p.id, { anchorRatio: ratio })) await ctx.waitUntilArrived(10);
}

/** One go at it; false when it found nowhere to stand there (worth another look), whether or not it is in reach */
async function standBelow(ctx: SkillExecutionContext, p: Platform, ratio: number, nearX: number | undefined, last: boolean): Promise<boolean> {
  const r = p.rect;
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const wantX = r.x + r.width * ratio;
  let there = true;
  // already on the box the words are in: it works from up there, clear of them, rather than climb down in front of the
  // very line it reads, or go for a stroll underneath first
  if (!inReach(ctx, p, nearX)) {
    const snap = ctx.world.getSnapshot();
    // inside the card (demo scene) the words are in: never from the card next door
    const scene = sceneAround(snap, r);
    const all = groundBelow(ctx, p);
    const mine = all.filter((q) => scene === null || (q.id !== scene.id && rectInside(scene.rect, q.rect)));
    // nearest to the spot it works on: of two buttons side by side under a headline, the one under the end of it
    const far = (q: Platform): number => q.rect.y + Math.max(0, q.rect.x - wantX, wantX - (q.rect.x + q.rect.width));
    const below = (mine.length > 0 ? mine : all).sort((a, b) => far(a) - far(b));
    const at = (q: Platform): number => Math.min(0.95, Math.max(0.05, (wantX - q.rect.x) / Math.max(1, q.rect.width)));
    // a line far down the page comes after the box itself: from up there it has the words right at its feet, instead of
    // hopping over the box, down to that line and back
    const close = (q: Platform): boolean => q.rect.y <= r.y + r.height + CLOSE_BELOW * h;
    const stands = [...below.filter(close), p, ...below.filter((q) => !close(q))];
    const went = await goToStand(ctx, stands.map((q) => ({ id: q.id, anchorRatio: at(q) })), 10, last && ctx.origin === 'user');
    const on = ctx.locomotion.getState().anchorPlatformId;
    there = went && stands.some((q) => q.id === on);
  }
  if (aborted(ctx) || !there) return there;
  // along to the spot; where that is right under the words (it can't stand there), just past either end of them
  const hw = h * 0.6;
  // a step or two short of it will do: shuffling a few pixels one way and back reads as a twitch
  const here = ctx.locomotion.getState();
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

/** How far its ribbon stretches from its hand to what it works on (body heights) */
const RIBBON_REACH = 4.5;
/** ... and how far up from its feet that hand is, held out */
const HAND_UP = 1.08;

/** How tall it stands on this page (a site can show it larger or smaller) */
const tallIn = (loco: LocomotionSnapshot): number => BOOKMARK_CHARACTER.heightPx * (loco.scale ?? 1);

/** The page with only those places left to stand on where its body covers no words (cached per frame) */
function clearOf(snap: PageSnapshot, h: number): PageSnapshot {
  return withHeadroom(snap, h * BOOKMARK_PAINT_BOX.above, h * BOOKMARK_PAINT_BOX.halfWidth);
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

/** Once it is there, a seal this much further off than it set out for still gets its ribbon: the reader scrolled a line or two meanwhile */
const RIBBON_STRETCH = 1.4;

/** Of a seal at least this much (px, either side of its middle) has to show */
const SEAL_SHOWS_PX = 8;

/** On its feet in sight, with this spot in sight too (not under a sticky header) and within its ribbon's reach */
function ribbonGoesTo(ctx: SkillExecutionContext, at: { readonly x: number; readonly y: number }): boolean {
  const s = ctx.locomotion.getState();
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const seal = { x: at.x - SEAL_SHOWS_PX, y: at.y - SEAL_SHOWS_PX, width: SEAL_SHOWS_PX * 2, height: SEAL_SHOWS_PX * 2 };
  return inSight(ctx) && rectInside(ctx.world.viewport.visible, { x: at.x, y: at.y, width: 0, height: 0 }) && inPlainSight(ctx.world.getSnapshot(), seal) && Math.hypot(s.x - at.x, s.y - h - at.y) <= h * RIBBON_REACH * RIBBON_STRETCH;
}

/**
 * Walks up to where the seal is within its reach (`sealAt`: where the seal goes when it stands at x, the way the page is
 * scrolled at that moment). If the reader has scrolled on by the time it gets there, it goes after it once more. False:
 * no such place, or no way there.
 */
async function walkUpToSeal(ctx: SkillExecutionContext, sealAt: (x: number) => { readonly x: number; readonly y: number } | null): Promise<boolean> {
  const loco = ctx.locomotion;
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  for (let go = 0; go < 2; go++) {
    const at = stampStand(loco.clearGround?.() ?? ctx.world.getSnapshot(), loco.getState(), h, sealAt);
    if (!at) return false;
    if (!at.here) {
      const r = platformOf(ctx, at.id)?.rect;
      if (!r || !(await goToStand(ctx, [{ id: at.id, anchorRatio: (at.x - r.x) / Math.max(1, r.width) }], 10))) return false;
      // a step or two short of it will do: shuffling a few pixels one way and back reads as a twitch
    } else if (Math.abs(at.x - loco.getState().x) >= h * NEAR_ENOUGH && loco.moveToPoint(at.x)) await ctx.waitUntilArrived(8);
    if (aborted(ctx)) return false;
    const seal = sealAt(loco.getState().x);
    if (seal && ribbonGoesTo(ctx, seal)) return true;
  }
  return false;
}

/** A step this long (px) turns it round on the spot: any shorter and it counts as there already */
const TURN_STEP_PX = 14;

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

function only(filter: (p: Platform) => boolean, reasonKey: string): NonNullable<SkillDefinition['canTarget']> {
  return (id, snapshot) => {
    const p = snapshot.platforms.find((q) => q.id === id);
    return p && filter(p) ? true : { reasonKey };
  };
}

/** `id` as a target for these verbs, if the material table and the anchoring rule allow it. */
function asTarget(verbs: ReadonlyArray<InteractionVerb>, snap: PageSnapshot, loco: LocomotionSnapshot, id: EntityId | undefined, allowAnchored: boolean): EntityId | null {
  if (id === undefined) return null;
  return pickTarget(verbs, snap, loco, { allowAnchored, filter: (p) => p.id === id }).targetId;
}

interface ReactiveOptions {
  readonly score?: number;
  readonly rest?: (snap: PageSnapshot, loco: LocomotionSnapshot) => EntityId | null | undefined;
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
    const targetId = asTarget(verbs, snap, loco, rest?.(snap, loco) ?? undefined, allowAnchored) ?? r.targetId;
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
 * of the shorter side. Given `nearX` (where the pet stands), the text seal slides along that blank towards it, as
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
    return { at: { x: Math.min(right - radius * SEAL_LANDING, x0 + radius * SEAL_LANDING), y: Math.max(y0 + radius * SEAL_LANDING, bottom - radius * SEAL_LANDING) }, radius, ...(right - x0 < SEAL_ROOM_PX ? { onWords: true } : {}) };
  }
  const radius = Math.min(46, Math.max(16, Math.min(box.width, box.height) * 0.3));
  const r = radius * SEAL_LANDING;
  return { at: { x: box.x + Math.max(box.width / 2, box.width - r - 2), y: box.y + Math.max(box.height / 2, box.height - r - 2) }, radius };
}

/**
 * The words of the target the visitor can see: a paragraph running on below the window ends, for the stamp, at the last
 * line on screen. Stamped after the last word of all, the seal would land where nobody sees it.
 */
function wordsShown(ctx: SkillExecutionContext, p: Platform): { readonly box: Rect2D; readonly lines: ReadonlyArray<Rect2D> } {
  const lines = ctx.world.domSandbox.textLines?.(p.id) ?? [];
  const vis = ctx.world.viewport.visible;
  const end = vis.y + vis.height;
  const shown = lines.filter((l) => l.y >= vis.y && l.y + l.height <= end);
  if (ctx.origin !== 'user' || shown.length === 0 || shown.length === lines.length || p.rect.y + p.rect.height <= end) return { box: p.rect, lines };
  return { box: { ...p.rect, height: Math.max(...shown.map((l) => l.y + l.height)) + 2 - p.rect.y }, lines: shown };
}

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

/** Standing this near the seal (share of the ribbon's reach) it needs no closer: it would only shuffle about */
const NEAR_SEAL = 0.6;
/** Of its own accord it walks at most this far for a seal (body heights): by the time it got there, the reader would have scrolled on */
const STAMP_WALK_MAX = 6;
/** Seal to measure the blank with before the skill runs: the wider of its two languages */
const MEASURE_LABEL = 'READ';

/**
 * Where it goes, of its own accord, to stamp the end of this block: the spot nearest the seal, along what it stands on
 * or on another stand, where its body covers no words and the seal is within its ribbon's reach. `clear` is the page
 * with only such spots left to stand on. Null: nowhere, and then it does not set out at all.
 */
function stampStand(clear: PageSnapshot, loco: LocomotionSnapshot, h: number, sealAt: (x: number) => { readonly x: number; readonly y: number } | null): { readonly id: EntityId; readonly x: number; readonly here: boolean } | null {
  if (loco.stance !== 'grounded' || loco.offscreenDurationSec > 0) return null;
  const { top = 0, bottom = clear.viewport.height } = clear.viewport;
  const far = (x: number, y: number): number => {
    const seal = sealAt(x);
    return seal ? Math.hypot(x - seal.x, y - h - seal.y) : Infinity;
  };
  let best: { readonly id: EntityId; readonly x: number; readonly here: boolean; readonly d: number } | null = null;
  for (const p of clear.platforms) {
    const here = p.id === loco.anchorPlatformId;
    const y = p.rect.y;
    if (p.perch === 'never' || y - h < top || y > bottom + 1 || (p.semantic === 'edge' && !here)) continue;
    for (const [a, b] of p.walkableSegments) {
      // along the window's bottom edge only as far as the words let it: not past a paragraph to its other side
      if (here && p.semantic === 'edge' && (loco.x < a - 1 || loco.x > b + 1)) continue;
      const stay = here && loco.x >= a && loco.x <= b && far(loco.x, y) <= h * RIBBON_REACH * NEAR_SEAL;
      const x = stay ? loco.x : clamp(sealAt(clamp(loco.x, a, b))?.x ?? loco.x, a, b);
      const d = far(x, y);
      if (d > h * RIBBON_REACH || Math.hypot(x - loco.x, y - loco.y) > h * STAMP_WALK_MAX) continue;
      // where it stands already beats a spot a little nearer
      if (best === null || d - (here ? h : 0) < best.d) best = { id: p.id, x, here, d: d - (here ? h : 0) };
    }
  }
  return best;
}

/** Read stamp (signature): when the reader gets to the end of a section at reading pace, walks up to it and stamps it. */
function stamp(reader: ReaderWatch): SkillDefinition {
  const ok = semanticIs('heading', 'text');
  // one seal to a section
  const stamped = new Set<EntityId>();
  const blank = (snap: PageSnapshot, p: Platform): boolean => {
    const spot = sealSpot(p.rect, p.lines ?? [p.rect], MEASURE_LABEL);
    return spot.onWords !== true && !overOthers(snap, p, spot);
  };
  const reachable = (snap: PageSnapshot, loco: LocomotionSnapshot, p: Platform): boolean => {
    const h = tallIn(loco);
    return stampStand(clearOf(snap, h), loco, h, (x) => sealSpot(p.rect, p.lines ?? [p.rect], MEASURE_LABEL, x).at) !== null;
  };
  // where a double click or the site's own call puts it, for as long as nothing on the page moves
  let resting: { readonly on: PageSnapshot['platforms']; readonly at: Platform | null } | null = null;
  const rest = (snap: PageSnapshot): Platform | null => {
    if (resting?.on !== snap.platforms) resting = { on: snap.platforms, at: sectionEnd(snap, (p) => blank(snap, p)) };
    return resting.at;
  };
  // The same page and the same place to set out from: the same answer. It is asked every frame while the reader is still
  let asked: { readonly on: PageSnapshot['platforms']; readonly from: string; readonly got: Map<EntityId, boolean> } | null = null;
  const worthIt = (snap: PageSnapshot, loco: LocomotionSnapshot, p: Platform): boolean => {
    const from = [Math.round(loco.x / 4), Math.round(loco.y / 4), loco.stance, loco.anchorPlatformId, loco.offscreenDurationSec > 0].join();
    if (asked?.on !== snap.platforms || asked.from !== from) asked = { on: snap.platforms, from, got: new Map() };
    let ok = asked.got.get(p.id);
    if (ok === undefined) asked.got.set(p.id, (ok = blank(snap, p) && reachable(snap, loco, p)));
    return ok;
  };
  return {
    // it answers once a minute at the most, and the end of a section is on screen at nearly every stop: every other time it
    // leaves the answer to the highlighter and the lens
    meta: { id: 'stamp', nameKey: 'skill.stamp.name', cooldownSec: 100, maxTier: 'overlay', trigger: 'both', signature: true, userTargeting: true },
    verbs: ['mark'],
    // only a seal it can get to: one it sets out for and gives up on is no seal at all
    scoreSuitability: reactive(reader, ['mark'], ok, true, (snap, can, loco) => {
      if (snap.signals.msSinceScroll < STAMP_SETTLE_MS || snap.signals.msSinceScroll > PAUSE_STALE_MS) return null;
      return reader.sectionsRead(snap).find((p) => !stamped.has(p.id) && can(p) && worthIt(snap, loco, p)) ?? null;
    }, { rest: (snap) => rest(snap)?.id, gets: worthIt }),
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
        if (ctx.origin === 'auto') {
          const sealAt = (x: number): { readonly x: number; readonly y: number } | null => {
            const p = platformOf(ctx);
            const w = p ? wordsShown(ctx, p) : null;
            return w ? sealSpot(w.box, w.lines, label, x).at : null;
          };
          if (!p0 || !(await walkUpToSeal(ctx, sealAt))) return;
        } else await approach(ctx, 'below', p0 && spot ? Math.min(0.95, Math.max(0.05, (spot.at.x - p0.rect.x) / Math.max(1, p0.rect.width))) : 0.9, sealX);
        if (stopped()) return;
        // where it got to: the seal slides along the blank after the last word towards it (the floor under the words
        // can be cut where its body would cover them, so it may stand past the end of the paragraph)
        let stood = ctx.locomotion.getState().x;
        // but not onto something else written in that blank
        const sealOn = (q: Platform): SealSpot => {
          const { box, lines } = wordsShown(ctx, q);
          const slid = sealSpot(box, lines, label, stood);
          return overOthers(ctx.world.getSnapshot(), q, slid) ? sealSpot(box, lines, label) : slid;
        };
        const there = platformOf(ctx);
        const near = there ? sealOn(there) : null;
        if (!reach(ctx, near?.at.x ?? sealX)) {
          // by itself only as far as its ribbon goes: the reader may have scrolled on while it was on its way
          if (!near || !(ctx.origin === 'auto' ? ribbonGoesTo(ctx, near.at) : await fromAfar(ctx, near.at))) return;
          stood = ctx.locomotion.getState().x;
        }
        if (near && Math.abs(near.at.x - stood) > UNDER_FOOT * tallIn(ctx.locomotion.getState())) await faceTo(ctx, near.at.x - stood);
        if (stopped()) return;
        ctx.setStage('windup');
        // reads it over first: the seal says it has been read
        ctx.setPoseAndExpr(near && overhead(ctx, near.at.y) ? 'x-scan' : 'read', 'focused');
        await ctx.waitSeconds(1.5);
        if (stopped()) return;
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.45);
        if (stopped()) return;
        const p = platformOf(ctx);
        const seal = p ? sealOn(p) : null;
        if (ctx.origin === 'auto') {
          // the reader has read on meanwhile: not after them across the window, nor where nobody sees it
          if (!seal || !ribbonGoesTo(ctx, seal.at)) return;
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
          const rel = { x: seal.at.x - p.rect.x, y: seal.at.y - p.rect.y + seal.radius * 0.4 - SEAL_TALL * sc };
          errand = sendRibbon(ctx, fx, p, () => rel, drawSealBlock);
          fx.sound('rustle', 0.2);
          await errand.go(1, SEAL_LIFT_PX, FLING_SEC);
          if (stopped()) return;
          await ctx.waitSeconds(0.15);
          if (stopped()) return;
          await errand.go(1, 0, 0.08, (u) => u * u);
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

/** How far along the top of the card its hands come down on the corner (its arms' length from the end, clear of the part that folds), as a share of its width */
function cornerRatio(ctx: SkillExecutionContext): number {
  const p = platformOf(ctx);
  return p ? Math.min(0.96, Math.max(0.5, 1 - (BOOKMARK_CHARACTER.heightPx * 0.55 * ctx.world.viewport.scale) / Math.max(1, p.rect.width))) : 0.88;
}

/** On the card, or within arm's length of its corner */
function byCorner(ctx: SkillExecutionContext): boolean {
  const s = ctx.locomotion.getState();
  if (s.anchorPlatformId === ctx.targetPlatformId) return true;
  const r = platformOf(ctx)?.rect;
  return r !== undefined && inSight(ctx) && Math.hypot(r.x + r.width - s.x, r.y - s.y) <= BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale * REACH_SIDE;
}

/** Dog-ear: folds down the corner of the card you were reading; when you come back, smooths it out for you. */
function foldCorner(reader: ReaderWatch): SkillDefinition {
  // (a sheet one can see the edge of: words without a box have no corner, nor a top edge to stand on beside it)
  const isPaper = (p: Platform): boolean => p.material === 'paper' && p.semantic !== 'heading' && p.semantic !== 'edge' && p.framed !== false;
  return {
    meta: { id: 'fold-corner', nameKey: 'skill.fold-corner.name', cooldownSec: 45, maxTier: 'composite', trigger: 'both', signature: false, userTargeting: true },
    answersEvent: true,
    verbs: ['fold', 'mark'],
    scoreSuitability: reactive(reader, ['fold'], isPaper, false, (snap, can) => {
      const back = reader.returnedAt;
      return back !== null && reader.now - back <= RETURN_FRESH_MS ? readingSpot(snap, (p) => isPaper(p) && can(p)) : null;
    }, { score: TRIGGERED_FIRST }),
    canTarget: only(isPaper, 'kit.target.material'),
    async execute(ctx) {
      // Coming back to the tab: the corner it kept for you
      const welcomeBack = ctx.origin === 'auto' && reader.returnedAt !== null;
      if (welcomeBack) reader.consume('return');
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'onto', cornerRatio(ctx));
        // round to the corner's side, if it came along the top from there
        if (!stopped() && ctx.locomotion.getState().facing < 0 && ctx.locomotion.moveToPoint(ctx.locomotion.getState().x - TURN_STEP_PX)) {
          await ctx.waitUntilArrived(2);
          const p = platformOf(ctx);
          if (p && !stopped() && ctx.locomotion.moveToPoint(p.rect.x + p.rect.width * cornerRatio(ctx))) await ctx.waitUntilArrived(2);
        }
        // it never got there (scrolled away while it was on its way): no folding thin air from another card
        if (stopped() || !byCorner(ctx)) return;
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
const smooth = (u: number): number => {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (u: number): number => 1 - Math.pow(1 - u, 3);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** How fast the highlight runs along a line (px/s at scale 1): with care, slower than it runs */
const HIGHLIGHT_PX_PER_SEC = 165;
/** It stands this far along a line it can reach the end of from there (a longer one: as far along as it takes), and draws away from itself */
const LINE_START_PX = 10;
const LINE_REACH_PX = 300;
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
/** A seal this near its feet (body heights) it stamps with its foot */
const UNDER_FOOT = 0.35;
const SQUEAK_SEC = 0.6;
/** It takes its ribbon up in its hand before that goes anywhere (seconds) */
const TAKE_UP_SEC = 0.26;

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

/** The paragraph's line nearest its head, on screen (null: no line boxes to be had). */
function lineNear(ctx: SkillExecutionContext, p: Platform): Rect2D | null {
  const s = ctx.locomotion.getState();
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const vp = ctx.world.viewport;
  const head = { x: s.x, y: s.y - h };
  // a button's label inside the block is not a line to read: yellow across it looks like a stain on the button
  const snap = ctx.world.getSnapshot();
  const buttons = [...snap.platforms.filter((q) => q.id !== p.id && q.semantic === 'control').map((q) => q.rect), ...snap.avoidZones.map((z) => z.rect)];
  const onButton = (l: Rect2D): boolean => buttons.some((r) => l.x + l.width / 2 > r.x && l.x + l.width / 2 < r.x + r.width && l.y + l.height / 2 > r.y && l.y + l.height / 2 < r.y + r.height);
  let best: Rect2D | null = null;
  let d0 = Infinity;
  for (const l of ctx.world.domSandbox.textLines?.(p.id) ?? []) {
    if (l.width < 8 || l.height < 4 || l.y < vp.visible.y || l.y + l.height > vp.visible.y + vp.visible.height || onButton(l)) continue;
    // scrolled out of the box the block shows them in: there, but not to be seen
    if (l.y < p.rect.y - 2 || l.y + l.height > p.rect.y + p.rect.height + 2) continue;
    const dx = Math.max(0, l.x - head.x, head.x - (l.x + l.width));
    const dy = Math.abs(l.y + l.height / 2 - head.y);
    const d = Math.hypot(dx, dy * 2);
    if (d < d0) {
      d0 = d;
      best = l;
    }
  }
  return best;
}

/** The hand its ribbon is in when it leads it somewhere (the 'x-lead' pose, which keeps that hand still), where a stretched ribbon starts. */
function raisedHand(ctx: SkillExecutionContext): { x: number; y: number } {
  const s = ctx.locomotion.getState();
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  return { x: s.x + s.facing * h * RAISED_HAND.x, y: s.y - h * RAISED_HAND.y };
}

/** How far its end goes on along the handle of the lens it holds (px at scale 1) */
const HANDLE_WRAP = 9;
/** Points along the stretched ribbon, and how wide it is pulled that thin */
const STRETCH_POINTS = 24;
const STRETCH_WIDTH = 0.68;

/** What it has in the end of its ribbon, drawn at the end of it (`side`: which way the ribbon goes) */
type Tool = (c: CanvasRenderingContext2D, at: { readonly x: number; readonly y: number }, sc: number, side: number) => void;

/** Its ribbon stretched from its raised hand to `tipOf()` (null: not drawn), with a tool in its end. */
function stretchRibbon(ctx: SkillExecutionContext, fx: VerbEffects, tipOf: () => { x: number; y: number } | null, tool?: Tool): () => void {
  return fx.layer({
    renderForegroundProps: (c) => {
      const tip = tipOf();
      if (!tip) return null;
      const sc = ctx.world.viewport.scale;
      const hand = raisedHand(ctx);
      const far = Math.hypot(tip.x - hand.x, tip.y - hand.y);
      if (far < 6 * sc) return null;
      // out along its own height first and only then over to the words, so it hangs across as few of them as it can;
      // and the ripple of ribbon in the air
      const s = ctx.locomotion.getState();
      const h = BOOKMARK_CHARACTER.heightPx * sc;
      const ahead = (tip.x - s.x) * s.facing;
      const below = tip.y > s.y + h * 0.1;
      // to words under its feet, or on its other side but down there: straight down past its side and round under its
      // feet, or the ribbon would come out from between its legs
      const round = below ? 1 - smooth((ahead / h - 0.05) / 0.45) : 0;
      const mid = {
        x: mix(hand.x + (tip.x - hand.x) * 0.85, hand.x + s.facing * h * 0.12, round),
        y: mix(hand.y + (tip.y - hand.y) * 0.12, Math.max(tip.y, s.y + h * 0.4), round),
      };
      const path = Array.from({ length: STRETCH_POINTS }, (_, i) => {
        const t = i / (STRETCH_POINTS - 1);
        const u = 1 - t;
        const ripple = Math.sin(t * Math.PI * 3) * Math.sin(t * Math.PI) * Math.min(5 * sc, far * 0.05);
        return { x: u * u * hand.x + 2 * u * t * mid.x + t * t * tip.x, y: u * u * hand.y + 2 * u * t * mid.y + t * t * tip.y + ripple };
      });
      c.save();
      // with what it leads it to on its other side, level with it, the ribbon goes behind it, not across its face
      if (ahead < 0 && !below) {
        c.beginPath();
        c.rect(-1e5, -1e5, 2e5, 2e5);
        LEADING_CARD.forEach((q, i) => (i === 0 ? c.moveTo(s.x + s.facing * h * q.x, s.y - h * q.y) : c.lineTo(s.x + s.facing * h * q.x, s.y - h * q.y)));
        c.closePath();
        c.clip('evenodd');
      }
      drawRibbon(c, path, sc * STRETCH_WIDTH, tip.x < hand.x ? -1 : 1, { ink: 1.1 * sc, rim: null });
      tool?.(c, tip, sc, tip.x < hand.x ? -1 : 1);
      c.restore();
      const pad = 20 * sc;
      const x0 = Math.min(hand.x, tip.x, mid.x) - pad;
      const y0 = Math.min(hand.y, tip.y, mid.y) - pad;
      return { x: x0, y: y0, width: Math.max(hand.x, tip.x, mid.x) + pad - x0, height: Math.max(hand.y, tip.y, mid.y) + pad - y0 };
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

/** Its ribbon sent out from its raised hand to work on a spot, with a tool in its end */
interface Errand {
  /** On to `k` of the way there (0: its hand, 1: the spot) and this far above it (px at scale 1), in `sec` seconds */
  go(k: number, lift: number, sec: number, ease?: (u: number) => number): Promise<void>;
  /** The ribbon is its own again */
  done(): void;
}

/** `spot`: where on the target it goes, from the target's top left corner, so that it keeps its place as the page scrolls */
function sendRibbon(ctx: SkillExecutionContext, fx: VerbEffects, p: Platform, spot: () => { readonly x: number; readonly y: number }, tool: Tool): Errand {
  const clock = ctx.world.clock;
  let from = { k: 0, lift: 0 };
  let to = { k: 0, lift: 0 };
  let ease = easeOut;
  let t0 = clock.now();
  let took = 1;
  const at = (): { k: number; lift: number } => {
    const e = ease(clamp((clock.now() - t0) / 1000 / took, 0, 1));
    return { k: from.k + (to.k - from.k) * e, lift: from.lift + (to.lift - from.lift) * e };
  };
  const done = stretchRibbon(ctx, fx, () => {
    const r = fx.rectOf(p.id);
    if (!r) return null;
    const { k, lift } = at();
    const hand = raisedHand(ctx);
    const there = spot();
    return { x: hand.x + (r.x + there.x - hand.x) * k, y: hand.y + (r.y + there.y - lift * ctx.world.viewport.scale - hand.y) * k };
  }, tool);
  return {
    async go(k, lift, sec, how = easeOut) {
      from = at();
      to = { k, lift };
      ease = how;
      took = Math.max(0.01, sec);
      t0 = clock.now();
      await ctx.waitSeconds(sec);
    },
    done,
  };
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
  return {
    meta: { id: 'highlight', nameKey: 'skill.highlight.name', cooldownSec: 35, maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['mark'],
    scoreSuitability: reactive(reader, ['mark'], isText, true, (snap, _can, loco) => (pause.open(snap, CLOSE_READ_MS) && !already(snap) ? readingSpot(snap, (p) => isWritten(p) && comesTo(snap, loco, p)) : null), {
      // on a whim too: words it can get to, not the box they are in
      rest: (snap, loco) => pickTarget(['mark'], snap, loco, { allowAnchored: true, filter: (p) => isWritten(p) && comesTo(snap, loco, p) }).targetId,
      gets: (snap, loco, p) => isWritten(p) && comesTo(snap, loco, p),
    }),
    canTarget: only(isText, 'reason.highlight.target'),
    async execute(ctx) {
      pause.use();
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'below', 0.1);
        // its ribbon stretches: close enough is a line within its reach from where it stands (in sight, on its feet),
        // not only right above it
        if (stopped()) return;
        const p0 = platformOf(ctx);
        if (!ribbonReach(ctx) && !(p0 && (await fromAfar(ctx, middleOf(ctx, p0))))) return;
        if (stopped()) return;
        // first over to near the start of the line, then it stands and draws away from itself: the ribbon comes from its
        // raised hand, which it hasn't got up while it walks, and it is not to come out from behind its back
        const under = p0 ? lineNear(ctx, p0) : null;
        const sc = ctx.world.viewport.scale;
        const want = under ? under.x + (under.width <= LINE_REACH_PX * sc ? LINE_START_PX * sc : Math.min(under.width / 2, under.width - LINE_REACH_PX * sc)) : null;
        if (want !== null && Math.abs(want - ctx.locomotion.getState().x) > SPOT_ENOUGH_PX * sc && ctx.locomotion.moveToPoint(want)) {
          await ctx.waitUntilArrived(4);
          // not there yet (a long line, the way cut short): from where it is
          const at = ctx.locomotion.getState();
          if (at.inTransit && at.stance === 'grounded') ctx.locomotion.moveToPoint(at.x);
        }
        if (stopped()) return;
        // could not get there (no room under a heading)? then towards the longer part of the line
        if (under) await faceTo(ctx, under.x + under.width / 2 - ctx.locomotion.getState().x + SPOT_ENOUGH_PX * sc);
        if (stopped()) return;
        ctx.setStage('windup');
        callIfAsked(ctx, 'skill.highlight.call');
        const up = !under || overhead(ctx, under.y);
        ctx.setPoseAndExpr(up ? 'x-scan' : 'read', 'x-squint');
        await ctx.waitSeconds(1.2);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('x-lead', 'focused');
        await ctx.waitSeconds(TAKE_UP_SEC);
        if (stopped()) return;
        const p = platformOf(ctx);
        // the line next to its head, not the paragraph's first line a long way up: its ribbon reaches up to it and
        // sweeps along it (the words in between are no floor to stand on)
        const line = p ? lineNear(ctx, p) : null;
        const drawSec = line ? clamp(line.width / HIGHLIGHT_PX_PER_SEC, 1.8, 4) : 2.2;
        let errand: Errand | null = null;
        let t0 = Infinity;
        if (p && line) {
          // nothing between its hand and the line: the call has been said
          ctx.world.bubble.hide();
          const rel = { x: line.x - p.rect.x, y: line.y - p.rect.y + line.height * 0.75 };
          // the pen is at the end of the yellow all along it: the highlight is its doing, not the page's
          errand = sendRibbon(ctx, fx, p, () => ({ x: rel.x - 1 + (line.width + 4) * strokeAt((ctx.world.clock.now() - t0) / 1000 / drawSec), y: rel.y }), drawPen);
          await errand.go(1, 0, 0.35);
          if (stopped()) return;
          await ctx.waitSeconds(0.12);
          if (stopped()) return;
        }
        t0 = ctx.world.clock.now();
        if (ctx.origin === 'auto' && ctx.targetPlatformId !== null) drew.add(ctx.targetPlatformId);
        const drawn = fx.mark({ kind: 'highlight', drawSec, ttlSec: MARK_STAYS_SEC, color: HIGHLIGHT_INK, lines: line ? [line] : undefined });
        // the squeak of the pen, now and then
        for (let left = drawSec; left > SQUEAK_SEC * 1.5 && !stopped(); left -= SQUEAK_SEC) {
          await ctx.waitSeconds(SQUEAK_SEC);
          fx.sound('rustle', 0.1);
        }
        await drawn;
        if (stopped()) return;
        if (errand) {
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

/** There and back along the line with its lens, slowly enough to read what is in it (seconds) */
const LENS_SEC = 5.6;

/** ... with a stop at the far end, where something has caught its eye */
const LENS_STOP_SEC = 0.6;
/** From just ahead of its hand to this far along (lens radii), and back; with less than this much of the line ahead of it, it turns round first */
const LENS_FROM = 0.5;
const LENS_TO = 3;
const LENS_ROOM = 2;
/** Its clip, bent into a lens: steel wire with an ink outline to it */
const LENS_WIRE = { frame: PEN_INK, handle: '#8A8F96' };

/** Magnifier: bends its clip into a lens and slowly reads over the code block (or small print) you stopped on. */
function magnifier(reader: ReaderWatch): SkillDefinition {
  const ok = semanticIs('text', 'code');
  const isCode = semanticIs('code');
  const pause = new PauseGate(reader);
  return {
    meta: { id: 'magnifier', nameKey: 'skill.magnifier.name', cooldownSec: 40, maxTier: 'proxy', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['lens'],
    scoreSuitability: reactive(reader, ['lens'], ok, false, (snap, _can, loco) => {
      if (!pause.open(snap, CODE_READ_MS)) return null;
      const code = readingSpot(snap, isCode);
      // only when the code is what's in the middle of the screen
      const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
      const mid = vy + (vh - vy) * 0.45;
      return code && code.rect.y < mid + 160 && code.rect.y + code.rect.height > mid - 160 && comesTo(snap, loco, code) ? code : null;
    }, { gets: comesTo }),
    canTarget: only(ok, 'reason.magnifier.target'),
    async execute(ctx) {
      pause.use();
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'below', 0.3);
        if (stopped()) return;
        const p0 = platformOf(ctx);
        if (!reach(ctx) && !ribbonReach(ctx) && !(p0 && (await fromAfar(ctx, middleOf(ctx, p0))))) return;
        if (stopped()) return;
        ctx.setStage('windup');
        callIfAsked(ctx, 'skill.magnifier.call');
        ctx.setPoseAndExpr('x-adjustClip', 'curious');
        await ctx.waitSeconds(1);
        if (stopped()) return;
        ctx.setStage('sustain');
        const p = platformOf(ctx);
        if (!p) return;
        const line = lineNear(ctx, p) ?? { x: p.rect.x, y: p.rect.y, width: p.rect.width, height: p.rect.height };
        const radius = lensRadius(p.rect);
        // the lens stays in front of it all the way, never across its face: round to the side with more of the line, if there is next to none ahead
        const ahead = (dir: number): number => (dir > 0 ? line.x + line.width - raisedHand(ctx).x : raisedHand(ctx).x - line.x);
        const facing = ctx.locomotion.getState().facing;
        if (ahead(facing) < radius * LENS_ROOM && ahead(-facing) > ahead(facing)) await faceTo(ctx, -facing);
        if (stopped()) return;
        ctx.world.bubble.hide();
        ctx.setPoseAndExpr('x-lead', 'x-squint');
        await ctx.waitSeconds(TAKE_UP_SEC);
        if (stopped()) return;
        const hand0 = raisedHand(ctx).x;
        const dir = ctx.locomotion.getState().facing;
        const inset = Math.min(radius * 0.5, line.width / 2);
        const along = (r: number): number => clamp(hand0 + dir * r * radius, line.x + inset, line.x + line.width - inset) - p.rect.x;
        const [x0, x1] = [along(LENS_FROM), along(LENS_TO)];
        const y = clamp((line.y + line.height / 2 - p.rect.y) / Math.max(1, p.rect.height), 0, 1);
        const way = (LENS_SEC - LENS_STOP_SEC) / 2;
        // where the words are further away than the handle is long, its ribbon holds the handle, or the lens would float there
        let grip: { x: number; y: number } | null = null;
        const offRibbon = stretchRibbon(ctx, fx, () => grip);
        const looked = fx.magnify({
          durationSec: LENS_SEC,
          fromHand: true,
          colors: LENS_WIRE,
          path: (u) => {
            const t = u * LENS_SEC;
            const k = t < way ? strokeAt(t / way) : 1 - strokeAt((t - way - LENS_STOP_SEC) / way);
            return { x: (x0 + (x1 - x0) * k) / Math.max(1, p.rect.width), y };
          },
          holder: () => raisedHand(ctx),
          // out to it as it comes up, back as it goes, and its end wrapped round the handle
          onMove: (at, _alpha, far) => {
            const hand = raisedHand(ctx);
            const k = 1 + (HANDLE_WRAP * ctx.world.viewport.scale) / Math.max(1, far);
            // the handle reaches its hand (as the lens comes up, and as it goes back): nothing to hold it by
            grip = far < 2 ? null : { x: hand.x + (at.x - hand.x) * k, y: hand.y + (at.y - hand.y) * k };
          },
        });
        await ctx.waitSeconds(way);
        if (!stopped()) ctx.setPoseAndExpr('x-lead', 'curious');
        await ctx.waitSeconds(LENS_STOP_SEC);
        if (!stopped()) ctx.setPoseAndExpr('x-lead', 'x-squint');
        await looked;
        offRibbon();
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('look', 'happy');
        await ctx.waitSeconds(1.4);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** A card whose top is in view with room to stand on, for a plane to land where it can be seen */
function landsInView(snap: PageSnapshot, p: Platform, h: number): boolean {
  const top = snap.viewport.top ?? 0;
  const bottom = snap.viewport.bottom ?? snap.viewport.height;
  return p.rect.x + p.rect.width >= 0 && p.rect.x <= snap.viewport.width && p.rect.y >= top + h && p.rect.y <= bottom - 8 && p.walkableSegments.length > 0;
}

/** Somewhere to stand that a paper plane could reach from here: far enough sideways, not much higher up. */
function planeTargets(snap: PageSnapshot, loco: LocomotionSnapshot, h: number): Platform[] {
  return snap.platforms.filter((p) => {
    if (p.semantic === 'edge' || p.semantic === 'control' || p.rect.width < 64 || p.id === loco.anchorPlatformId || !landsInView(snap, p, h)) return false;
    const cx = p.rect.x + p.rect.width / 2;
    return Math.abs(cx - loco.x) >= PLANE_MIN_PX && p.rect.y > loco.y - h * 0.8;
  });
}

/** How long it likes to stay up (seconds): a loop and a turn round the page on the way, where there is room for them */
const AIR_SEC = 6;
/** In a window narrower than this (body heights) it comes down at the far end of the card: the middle is too near to turn in */
const NARROW = 9;

/** Where the plane is to land: the card it was given, or if that is out of sight the one in view nearest to it (undefined: none) */
function landable(ctx: SkillExecutionContext): Platform | undefined {
  const p = platformOf(ctx);
  const h = BOOKMARK_CHARACTER.heightPx * ctx.world.viewport.scale;
  const snap = ctx.world.getSnapshot();
  const s = ctx.locomotion.getState();
  if (!p || p.id === s.anchorPlatformId || landsInView(snap, p, h)) return p;
  const off = (q: Platform): number => Math.abs(q.rect.x + q.rect.width / 2 - p.rect.x - p.rect.width / 2) + Math.abs(q.rect.y - p.rect.y) * 0.5;
  return planeTargets(snap, s, h).sort((a, b) => off(a) - off(b))[0];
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
  // a card out of sight (below the window): it would fly out of the picture. The one in view nearest to it, or a hop in place
  await readAround(ctx, () => ctx.targetPlatformId === null || landable(ctx) !== undefined);
  if (stopped()) return;
  const p = landable(ctx);
  const canGlide = typeof loco.glideTo === 'function';
  ctx.setStage('approach');
  // still dropping in (a demo card just opened under it): land first, a plane takes off from the ground
  if (loco.getState().stance !== 'grounded') await ctx.waitUntilArrived(3);
  if (stopped()) return;
  let ratio: number | undefined;
  let on = loco.getState();
  const vis = ctx.world.viewport.visible;
  const from = platformOf(ctx, on.anchorPlatformId);
  if (p && canGlide && (!from || from.semantic === 'edge' || on.y < vis.y || on.y > vis.y + vis.height)) {
    // nothing to take off from (off screen, or on the window's bottom edge): go to the card first and fly across it
    const nearLeft = Math.abs(on.x - p.rect.x) < Math.abs(on.x - (p.rect.x + p.rect.width));
    await goToStand(ctx, [{ id: p.id, anchorRatio: nearLeft ? 0.05 : 0.95 }], 8);
    if (stopped()) return;
    on = loco.getState();
  }
  if (p && canGlide && on.anchorPlatformId === p.id) {
    // already on the card it should fly to (on a phone the demo card fills the row): walk to the nearer end and
    // fly across to the far one
    const fromLeft = on.x < p.rect.x + p.rect.width / 2;
    const end = fromLeft ? p.rect.x + 16 : p.rect.x + p.rect.width - 16;
    if (loco.moveToPoint(end, { speed: paceTo(ctx, end) })) await ctx.waitUntilArrived(4);
    ratio = fromLeft ? 0.95 : 0.05;
  } else if (p && canGlide) {
    // walk out to the edge of the card it stands on, facing where it will fly
    const st = loco.getState();
    const here = platformOf(ctx, st.anchorPlatformId);
    const dir = p.rect.x + p.rect.width / 2 > st.x ? 1 : -1;
    if (here && here.semantic !== 'edge') {
      const edge = dir > 0 ? here.rect.x + here.rect.width - 16 : here.rect.x + 16;
      if (Math.abs(edge - st.x) < 360 && loco.moveToPoint(edge, { speed: paceTo(ctx, edge) })) await ctx.waitUntilArrived(6);
    } else if (loco.moveToPoint(st.x + dir * 24)) await ctx.waitUntilArrived(2);
  } else if (p) await goToStand(ctx, [{ id: p.id }], 12);
  if (stopped()) return;
  ctx.setStage('windup');
  call(ctx, 'skill.paper-plane.call');
  ctx.setPoseAndExpr('windup', 'focused');
  await ctx.waitSeconds(0.35);
  if (stopped()) return;
  // the page has just been scrolled: what it stood on went under the header, and it is hopping back into view
  if (loco.getState().stance !== 'grounded') {
    await ctx.waitUntilArrived(3);
    if (stopped()) return;
  }
  const view = ctx.world.viewport;
  if (p && ratio === undefined && view.visible.width < NARROW * BOOKMARK_CHARACTER.heightPx * view.scale) ratio = loco.getState().x < p.rect.x + p.rect.width / 2 ? 0.95 : 0.05;
  const flight = { anchorRatio: ratio, airSec: view.reducedMotion ? undefined : AIR_SEC };
  // a card high up near the edge of the window: it climbs the other way first, so it turns round to take aim that way
  const off = p ? (loco.glideFacing?.(p.id, flight) ?? null) : null;
  if (off !== null && off !== loco.getState().facing) await faceTo(ctx, off);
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
  const flying = p !== undefined && canGlide && loco.glideTo?.(p.id, { ...flight, facing: off ?? undefined }) === true;
  if (flying) await aloft(ctx, fx);
  else {
    // no glide here (or nowhere to glide to): a little loop in place
    loco.hop();
    await ctx.waitSeconds(0.9);
  }
  if (stopped()) return;
  ctx.setStage('resolve');
  // unfolds on landing
  ctx.setPoseAndExpr('land', 'happy');
  fx.sound('land', 0.2);
  await ctx.waitSeconds(0.1);
  if (stopped()) return;
  fx.sound('rustle', 0.35);
  await ctx.waitSeconds(UNFOLD_SEC - 0.05);
  // the page was scrolled during the flight and the card has gone under the header: nobody would see it cheer
  if (stopped() || !inSight(ctx)) return;
  ctx.setPoseAndExpr('cheer', 'joy');
  await ctx.waitSeconds(1.6);
}

/**
 * Paper plane: folds itself into a paper plane, flies a round over the page and glides down on a card far away, then unfolds. The mind uses it
 * to travel (pet.ts); from the menu you can pick where it flies.
 */
function paperPlane(): SkillDefinition {
  const h = BOOKMARK_CHARACTER.heightPx;
  const fits = (p: Platform): boolean => p.semantic !== 'edge' && p.semantic !== 'control' && p.rect.width >= 64;
  return {
    meta: { id: 'paper-plane', nameKey: 'skill.paper-plane.name', cooldownSec: 30, maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: true },
    verbs: [],
    scoreSuitability: (snap, loco) => {
      const options = planeTargets(snap, loco, h);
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
      const near = snap.platforms.filter((p) => fits(p) && landsInView(snap, p, h));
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
        // turns over like the page did, and once more head over heels
        ctx.setPoseAndExpr('x-leaf', 'happy');
        await ctx.waitSeconds(0.15);
        fx.sound('rustle', 0.35);
        await ctx.waitSeconds(LEAF_SEC - 0.15);
        if (stopped()) return;
        ctx.setPoseAndExpr('x-flip', 'joy');
        await ctx.waitSeconds(0.27);
        fx.sound('rustle', 0.4);
        await ctx.waitSeconds(0.57);
        fx.sound('land', 0.22);
        await ctx.waitSeconds(FLIP_SEC - 0.84);
        if (stopped()) return;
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
