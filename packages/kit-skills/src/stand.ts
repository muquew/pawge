import type { EntityId, PageSnapshot, Rect2D, SkillExecutionContext } from '@pawge/contracts';

/** One place to stand: the platform, and how far along it (0 left, 1 right; the middle by default) */
export interface StandChoice {
  readonly id: EntityId;
  readonly anchorRatio?: number | undefined;
  /** Where on it to stand (viewport px): as near to this as it can. Give it when it matters what it stands next to */
  readonly x?: number | undefined;
}

/** A button on the page often scrolls to the thing first: a stand that isn't in view yet gets this long to come in (s) */
const SCROLL_IN_SEC = 1.5;
/** ... as long as the page is moving; it gets this long to start (s) */
const SCROLL_STARTS_SEC = 0.3;
/** On its way to a stand that has been out of view this long, it gives up (s) */
const OUT_OF_VIEW_SEC = 1;
const LOOK_SEC = 0.25;

/** Longest it waits for a box that has just come on screen to turn out to be a place to stand (s) ... */
const READ_WAIT_SEC = 2;
/** ... and while the page on screen is still being read, which a slow machine takes its time over (s) */
const READING_MAX_SEC = 5;

/**
 * A box perception has not looked at yet: no stretch of its top to stand on so far. After a jump to another part of the
 * page (a link, the back button), or a scroll that has only just brought it in, that takes a moment, longer on a slow machine.
 */
function unread(ctx: SkillExecutionContext, id: EntityId): boolean {
  const p = ctx.world.getSnapshot().platforms.find((q) => q.id === id);
  return p !== undefined && p.perch !== 'never' && (p.framed ?? (p.climbLeft || p.climbRight)) && p.walkableSegments.length === 0;
}

/** None of them can be stood on yet, and one of them may turn out to be: words without a box never will, so they don't count */
function unreadStands(ctx: SkillExecutionContext, choices: ReadonlyArray<StandChoice>): boolean {
  const { platforms } = ctx.world.getSnapshot();
  return choices.some((c) => unread(ctx, c.id)) && !choices.some((c) => platforms.some((q) => q.id === c.id && q.walkableSegments.length > 0));
}

/**
 * Goes to the first of these stands it can get to and waits until it is there. Stands where its body covers no words
 * come first, all of them. On a page packed with text there may be none near the target; if the visitor asked for the
 * skill, it then takes the first one it can reach even though it covers some words for a moment: doing nothing when
 * asked is worse, and it runs there: the visitor is waiting. What a pet does on its own never covers words. It never
 * goes out of the window to a stand the visitor can't see: it would only be brought back in, set out for it again, and
 * hop in and out at the window's edge. On its own accord it walks and hops there like on any stroll, or not at all: no
 * flying leap across the screen, no way round through the outside of the window. Resolves to false if it could get to none of them, or the one it was going to was
 * scrolled away. `orOverContent: false` leaves out the second choice (to look again in a moment, say, when the page is
 * still being read). A visitor's choice that is only just coming on screen gets a moment to be read first: setting off
 * at once, it would fall past the box and give up. `'only'`: only the second choice (the first was tried before).
 * `leap`: it may take that flying leap after all. For what it does on its own, only when it is answering the visitor
 * there and then (they have just come back to the page), and staying where it is would read as not having noticed.
 */
export async function goToStand(ctx: SkillExecutionContext, choices: ReadonlyArray<StandChoice>, maxWaitSec: number, orOverContent: boolean | 'only' = ctx.origin === 'user', leap: boolean = ctx.origin === 'user'): Promise<boolean> {
  const first = choices[0];
  if (first !== undefined && ctx.origin === 'user') {
    await scrolledIn(ctx, first.id);
    await whileReading(ctx, () => unreadStands(ctx, choices), READ_WAIT_SEC, () => placeOf(ctx, first));
    if (ctx.signal.aborted) return false;
  }
  for (const overContent of orOverContent === 'only' ? [true] : orOverContent ? [false, true] : [false]) {
    for (const c of overContent ? buttonsLast(ctx, choices) : choices) {
      if (!inView(ctx, c.id)) continue;
      if (!ctx.locomotion.navigateToPlatform(c.id, { anchorRatio: c.anchorRatio, x: c.x, overContent, ...(ctx.origin === 'user' ? { speed: 'run' as const } : {}), ...(leap ? {} : { viaOffscreen: false }) })) continue;
      return arrive(ctx, c.id, maxWaitSec);
    }
  }
  return false;
}

/** About how much of the page its body covers from where it stands (px at scale 1): half its width, and up */
const BODY_HALF_PX = 40;
const BODY_TALL_PX = 80;

/** Where it has to stand in front of something: rather words than a button, which the visitor may want to press */
function buttonsLast(ctx: SkillExecutionContext, choices: ReadonlyArray<StandChoice>): StandChoice[] {
  const { platforms, avoidZones } = ctx.world.getSnapshot();
  const buttons = [...platforms.filter((q) => q.semantic === 'control'), ...avoidZones].map((q) => ({ id: q.id, r: q.rect }));
  if (buttons.length === 0) return [...choices];
  const scale = ctx.world.viewport.scale;
  const covers = (c: StandChoice): boolean => {
    const p = platforms.find((q) => q.id === c.id);
    if (!p) return false;
    const want = c.x ?? p.rect.x + p.rect.width * (c.anchorRatio ?? 0.5);
    const spots = p.walkableSegments.map(([a, b]) => Math.min(b, Math.max(a, want))).sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
    const x = spots[0] ?? want;
    const [half, y] = [BODY_HALF_PX * scale, p.rect.y];
    return buttons.some(({ id, r }) => id !== p.id && r.x < x + half && r.x + r.width > x - half && r.y < y - 2 && r.y + r.height > y - BODY_TALL_PX * scale);
  };
  const on = new Map(choices.map((c) => [c, covers(c)]));
  return [...choices.filter((c) => on.get(c) !== true), ...choices.filter((c) => on.get(c) === true)];
}

/**
 * Right after a jump to another part of the page, all that is known there may be the thing the visitor pointed at; what
 * is around it, and could be stood on, turns up a moment later (seconds later on a slow machine). Picking a stand before
 * that finds none, and the pet gives up. Waits until `found` says there is one, or the page has been read and there is
 * none; not at all for what a pet does on its own. `towards` (viewport px): how far along the page it is going to work;
 * it turns that way meanwhile. Give it when that is some spot of the target, such as the end of the text.
 */
export async function readAround(ctx: SkillExecutionContext, found: () => boolean, towards?: () => number | undefined): Promise<void> {
  if (ctx.origin === 'user') await whileReading(ctx, () => !found(), 0, towards);
}

/** Where on this stand it was told to go (viewport px); undefined: anywhere on it will do */
function placeOf(ctx: SkillExecutionContext, c: StandChoice): number | undefined {
  if (c.x !== undefined || c.anchorRatio === undefined) return c.x;
  const r = ctx.world.getSnapshot().platforms.find((q) => q.id === c.id)?.rect;
  return r && r.x + r.width * c.anchorRatio;
}

/** How long each skill has waited for the page to be read, all in all (s): however many times it looks for a stand, it waits once */
const waited = new WeakMap<SkillExecutionContext, number>();
/** Close to its feet (px at scale 1) it needn't turn to it */
const TURN_FROM_PX = 40;
/** A step this long (px at scale 1) turns it round; any shorter counts as there already */
const TURN_STEP_PX = 14;

/**
 * Waits as long as `pending`: at least `sec`, and past that only while the page on screen is still being read; with the
 * page all read, not at all. The visitor is waiting too, so it turns to where it is going to work meanwhile (`towards`; or
 * else to what they picked): they see it has heard.
 */
async function whileReading(ctx: SkillExecutionContext, pending: () => boolean, sec: number, towards?: () => number | undefined): Promise<void> {
  const most = (): number => {
    const { stillReading } = ctx.world.getSnapshot().signals;
    return stillReading === true ? READING_MAX_SEC : stillReading === false ? 0 : sec;
  };
  for (let t = waited.get(ctx) ?? 0; !ctx.signal.aborted && pending() && t < most(); t += 0.1) {
    turnTo(ctx, towards?.());
    waited.set(ctx, t + 0.1);
    await ctx.waitSeconds(0.1);
  }
}

/**
 * Turns to `x`, or without one to its target, if it has its back to it, standing about. Standing over or under its target
 * it has no back to it: turned to the middle of a wide paragraph, it would have to turn away again to work on the end of it.
 */
function turnTo(ctx: SkillExecutionContext, x: number | undefined): void {
  const r = x === undefined ? ctx.world.getSnapshot().platforms.find((q) => q.id === ctx.targetPlatformId)?.rect : { x, width: 0 };
  if (!r) return;
  const s = ctx.locomotion.getState();
  const scale = ctx.world.viewport.scale;
  const side = Math.max(0, r.x - s.x) - Math.max(0, s.x - r.x - r.width);
  if (s.stance === 'grounded' && !s.inTransit && Math.abs(side) > TURN_FROM_PX * scale && Math.sign(side) !== s.facing) ctx.locomotion.moveToPoint(s.x + Math.sign(side) * TURN_STEP_PX * scale);
}

async function scrolledIn(ctx: SkillExecutionContext, id: EntityId): Promise<void> {
  for (let t = 0; t < SCROLL_IN_SEC && !ctx.signal.aborted && !inView(ctx, id); t += LOOK_SEC) {
    if (t >= SCROLL_STARTS_SEC && ctx.world.getSnapshot().signals.msSinceScroll > SCROLL_STARTS_SEC * 1000) return;
    await ctx.waitSeconds(LOOK_SEC);
  }
}

/** Waits until it is there; false when the stand was scrolled out of the window on the way */
async function arrive(ctx: SkillExecutionContext, id: EntityId, maxWaitSec: number): Promise<boolean> {
  let gone = 0;
  for (let t = 0; t < maxWaitSec; t += LOOK_SEC) {
    if ((await ctx.waitUntilArrived(Math.min(LOOK_SEC, maxWaitSec - t))) || ctx.signal.aborted) return true;
    gone = inView(ctx, id) ? 0 : gone + LOOK_SEC;
    if (gone >= OUT_OF_VIEW_SEC) {
      ctx.locomotion.abortTransit();
      return false;
    }
  }
  return true;
}

/** Whether a pet standing there has its feet inside the visible part of the window */
function inView(ctx: SkillExecutionContext, id: EntityId): boolean {
  const p = ctx.world.getSnapshot().platforms.find((q) => q.id === id);
  if (!p) return true;
  const vis = ctx.world.viewport.visible;
  return p.rect.y > vis.y && p.rect.y <= vis.y + vis.height;
}

/** Farther than this (px at scale 1) it runs to where a visitor asked it to perform */
const RUN_FROM_PX = 90;

/** How fast to go along to `x`: a visitor who pressed a button is waiting, so anything more than a few steps is run; on its own it strolls */
export function paceTo(ctx: SkillExecutionContext, x: number): 'walk' | 'run' {
  return ctx.origin === 'user' && Math.abs(x - ctx.locomotion.getState().x) > RUN_FROM_PX * ctx.world.viewport.scale ? 'run' : 'walk';
}

/** A stand this close to the top or bottom of the visible area leaves the pet without its head, or its feet (px) */
const NEAR_HEAD_PX = 40;
const NEAR_FEET_PX = 8;

/**
 * The stands on screen, nearest to a point first; `x` is the spot along each that is closest to it (`anchorRatio`: the
 * same as a share of its whole width, for a locomotion that only knows that; cut up by a heading above it, it is not the
 * share of the stretch it lands on). For
 * “come here”: a pet that only walked along the ledge it is on would stay a screen away from a pointer above or below.
 */
export function standsNear(snap: PageSnapshot, visible: Rect2D, at: { readonly x: number; readonly y: number }): StandChoice[] {
  const found: Array<{ readonly stand: StandChoice; readonly d: number }> = [];
  for (const p of snap.platforms) {
    const r = p.rect;
    if (p.semantic === 'edge' || p.perch === 'never' || r.y < visible.y + NEAR_HEAD_PX || r.y > visible.y + visible.height - NEAR_FEET_PX) continue;
    let best: { readonly x: number; readonly d: number } | null = null;
    for (const [x0, x1] of p.walkableSegments) {
      const x = Math.max(x0, Math.min(x1, at.x));
      const d = Math.hypot(at.x - x, at.y - r.y);
      if (best === null || d < best.d) best = { x, d };
    }
    if (best) found.push({ stand: { id: p.id, x: best.x, anchorRatio: (best.x - r.x) / Math.max(1, r.width) }, d: best.d });
  }
  return found.sort((a, b) => a.d - b.d).map((f) => f.stand);
}
