import type { EntityId, PageSnapshot, Rect2D, SkillExecutionContext } from '@pawge/contracts';

/** One place to stand: the platform, and how far along it (0 left, 1 right; the middle by default) */
export interface StandChoice {
  readonly id: EntityId;
  readonly anchorRatio?: number | undefined;
}

/** Longest it waits (seconds) for a box that has just come on screen to turn out to be a place to stand */
const READ_WAIT_SEC = 2;

/**
 * A box perception has not looked at yet: it has sides, but no stretch of its top to stand on so far. After a jump to
 * another part of the page (a link, the back button) that takes a moment, longer on a slow machine.
 */
function unread(ctx: SkillExecutionContext, id: EntityId): boolean {
  const p = ctx.world.getSnapshot().platforms.find((q) => q.id === id);
  return p !== undefined && p.perch !== 'never' && (p.climbLeft || p.climbRight) && p.walkableSegments.length === 0;
}

/**
 * Goes to the first of these stands it can get to and waits until it is there. Stands where its body covers no words
 * come first, all of them. On a page packed with text there may be none near the target; if the visitor asked for the
 * skill, it then takes the first one it can reach even though it covers some words for a moment: doing nothing when
 * asked is worse, and it runs there: the visitor is waiting. What a pet does on its own never covers words, and never takes it out of the window to a stand the
 * visitor can't see. Resolves to false if it could get to none of them. `orOverContent: false` leaves out the second
 * choice (to look again in a moment, say, when the page is still being read). A visitor's choice that is only just
 * coming on screen gets a moment to be read first: setting off at once, it would fall past the box and give up.
 */
export async function goToStand(ctx: SkillExecutionContext, choices: ReadonlyArray<StandChoice>, maxWaitSec: number, orOverContent: boolean = ctx.origin === 'user'): Promise<boolean> {
  if (ctx.origin === 'user') {
    for (let t = 0; t < READ_WAIT_SEC && choices.length > 0 && choices.every((c) => unread(ctx, c.id)); t += 0.1) {
      await ctx.waitSeconds(0.1);
      if (ctx.signal.aborted) return false;
    }
  }
  for (const overContent of orOverContent ? [false, true] : [false]) {
    for (const c of choices) {
      if (ctx.origin !== 'user' && !inView(ctx, c.id)) continue;
      if (!ctx.locomotion.navigateToPlatform(c.id, { anchorRatio: c.anchorRatio, overContent, ...(ctx.origin === 'user' ? { speed: 'run' as const } : {}) })) continue;
      await ctx.waitUntilArrived(maxWaitSec);
      return true;
    }
  }
  return false;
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
