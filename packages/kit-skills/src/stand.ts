import type { EntityId, PageSnapshot, Rect2D, SkillExecutionContext } from '@pawge/contracts';

/** One place to stand: the platform, and how far along it (0 left, 1 right; the middle by default) */
export interface StandChoice {
  readonly id: EntityId;
  readonly anchorRatio?: number | undefined;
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
 * hop in and out at the window's edge. Resolves to false if it could get to none of them, or the one it was going to was
 * scrolled away. `orOverContent: false` leaves out the second choice (to look again in a moment, say, when the page is
 * still being read). A visitor's choice that is only just coming on screen gets a moment to be read first: setting off
 * at once, it would fall past the box and give up.
 */
export async function goToStand(ctx: SkillExecutionContext, choices: ReadonlyArray<StandChoice>, maxWaitSec: number, orOverContent: boolean = ctx.origin === 'user'): Promise<boolean> {
  const first = choices[0];
  if (first !== undefined && ctx.origin === 'user') {
    await scrolledIn(ctx, first.id);
    await whileReading(ctx, () => unreadStands(ctx, choices), READ_WAIT_SEC);
    if (ctx.signal.aborted) return false;
  }
  for (const overContent of orOverContent ? [false, true] : [false]) {
    for (const c of choices) {
      if (!inView(ctx, c.id)) continue;
      if (!ctx.locomotion.navigateToPlatform(c.id, { anchorRatio: c.anchorRatio, overContent, ...(ctx.origin === 'user' ? { speed: 'run' as const } : {}) })) continue;
      return arrive(ctx, c.id, maxWaitSec);
    }
  }
  return false;
}

/**
 * Right after a jump to another part of the page, all that is known there may be the thing the visitor pointed at; what
 * is around it, and could be stood on, turns up a moment later (seconds later on a slow machine). Picking a stand before
 * that finds none, and the pet gives up. Waits until `found` says there is one, or the page has been read and there is
 * none; not at all for what a pet does on its own.
 */
export async function readAround(ctx: SkillExecutionContext, found: () => boolean): Promise<void> {
  if (ctx.origin === 'user') await whileReading(ctx, () => !found(), 0);
}

/** Waits as long as `pending`: at least `sec`, and past that only while the page on screen is still being read */
async function whileReading(ctx: SkillExecutionContext, pending: () => boolean, sec: number): Promise<void> {
  for (let t = 0; !ctx.signal.aborted && pending() && t < (ctx.world.getSnapshot().signals.stillReading === true ? READING_MAX_SEC : sec); t += 0.1) await ctx.waitSeconds(0.1);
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
 * The stands on screen, nearest to a point first; `anchorRatio` is the spot along each that is closest to it. For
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
    if (best) found.push({ stand: { id: p.id, anchorRatio: (best.x - r.x) / Math.max(1, r.width) }, d: best.d });
  }
  return found.sort((a, b) => a.d - b.d).map((f) => f.stand);
}
