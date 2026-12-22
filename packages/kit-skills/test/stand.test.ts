import type { EntityId, SkillExecutionContext } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { goToStand } from '../src/stand.js';

const id = (s: string): EntityId => s as EntityId;

/** clear: stands it can reach without covering words; crowded: reachable only over words */
function ctxFor(origin: SkillExecutionContext['origin'], clear: string[], crowded: string[]) {
  const tried: string[] = [];
  let waited = 0;
  const ctx = {
    origin,
    locomotion: {
      navigateToPlatform: (p: EntityId, o?: { overContent?: boolean }) => {
        tried.push(`${p}${o?.overContent === true ? '!' : ''}`);
        return clear.includes(p) || (o?.overContent === true && crowded.includes(p));
      },
    },
    waitUntilArrived: () => {
      waited++;
      return Promise.resolve();
    },
  } as unknown as SkillExecutionContext;
  return { ctx, tried, waits: () => waited };
}

describe('goToStand', () => {
  const choices = [{ id: id('a') }, { id: id('b') }];

  it('takes a clear stand further down the list before a nearer one that covers words', async () => {
    const t = ctxFor('user', ['b'], ['a']);
    expect(await goToStand(t.ctx, choices, 5)).toBe(true);
    expect(t.tried).toEqual(['a', 'b']);
    expect(t.waits()).toBe(1);
  });

  it('asked for by the visitor with nothing clear: covers some words rather than doing nothing', async () => {
    const t = ctxFor('user', [], ['b']);
    expect(await goToStand(t.ctx, choices, 5)).toBe(true);
    expect(t.tried).toEqual(['a', 'b', 'a!', 'b!']);
  });

  it('on its own it never covers words', async () => {
    const t = ctxFor('auto', [], ['a', 'b']);
    expect(await goToStand(t.ctx, choices, 5)).toBe(false);
    expect(t.tried).toEqual(['a', 'b']);
    expect(t.waits()).toBe(0);
  });
});
