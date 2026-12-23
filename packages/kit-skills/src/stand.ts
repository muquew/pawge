import type { EntityId, SkillExecutionContext } from '@pawge/contracts';

/** One place to stand: the platform, and how far along it (0 left, 1 right; the middle by default) */
export interface StandChoice {
  readonly id: EntityId;
  readonly anchorRatio?: number | undefined;
}

/**
 * Goes to the first of these stands it can get to and waits until it is there. Stands where its body covers no words
 * come first, all of them. On a page packed with text there may be none near the target; if the visitor asked for the
 * skill, it then takes the first one it can reach even though it covers some words for a moment: doing nothing when
 * asked is worse. What a pet does on its own never covers words, and never takes it out of the window to a stand the
 * visitor can't see. Resolves to false if it could get to none of them. `orOverContent: false` leaves out the second
 * choice (to look again in a moment, say, when the page is still being read).
 */
export async function goToStand(ctx: SkillExecutionContext, choices: ReadonlyArray<StandChoice>, maxWaitSec: number, orOverContent: boolean = ctx.origin === 'user'): Promise<boolean> {
  for (const overContent of orOverContent ? [false, true] : [false]) {
    for (const c of choices) {
      if (ctx.origin !== 'user' && !inView(ctx, c.id)) continue;
      if (!ctx.locomotion.navigateToPlatform(c.id, { anchorRatio: c.anchorRatio, overContent })) continue;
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
