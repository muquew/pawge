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
 * asked is worse. What a pet does on its own never covers words. Resolves to false if it could get to none of them.
 */
export async function goToStand(ctx: SkillExecutionContext, choices: ReadonlyArray<StandChoice>, maxWaitSec: number): Promise<boolean> {
  for (const overContent of ctx.origin === 'user' ? [false, true] : [false]) {
    for (const c of choices) {
      if (!ctx.locomotion.navigateToPlatform(c.id, { anchorRatio: c.anchorRatio, overContent })) continue;
      await ctx.waitUntilArrived(maxWaitSec);
      return true;
    }
  }
  return false;
}
