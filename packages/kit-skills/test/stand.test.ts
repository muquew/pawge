import type { EntityId, SkillExecutionContext } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { goToStand, paceTo } from '../src/stand.js';

const id = (s: string): EntityId => s as EntityId;

/** clear: stands it can reach without covering words; crowded: reachable only over words */
function ctxFor(origin: SkillExecutionContext['origin'], clear: string[], crowded: string[], tops: Record<string, number> = {}) {
  const tried: string[] = [];
  let waited = 0;
  const ctx = {
    origin,
    world: { getSnapshot: () => ({ platforms: Object.entries(tops).map(([p, y]) => ({ id: p, rect: { x: 0, y, width: 300, height: 40 } })) }), viewport: { visible: { x: 0, y: 0, width: 390, height: 844 } } },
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

  it('told to leave the crowded ones out, it reports there is nowhere yet instead of covering words', async () => {
    const t = ctxFor('user', [], ['b']);
    expect(await goToStand(t.ctx, choices, 5, false)).toBe(false);
    expect(t.tried).toEqual(['a', 'b']);
  });

  it('on its own it never covers words', async () => {
    const t = ctxFor('auto', [], ['a', 'b']);
    expect(await goToStand(t.ctx, choices, 5)).toBe(false);
    expect(t.tried).toEqual(['a', 'b']);
    expect(t.waits()).toBe(0);
  });

  it('on its own it stays in the window: a stand below the fold is left out; the visitor can still ask for it', async () => {
    const auto = ctxFor('auto', ['a', 'b'], [], { a: 956, b: 500 });
    expect(await goToStand(auto.ctx, choices, 5)).toBe(true);
    expect(auto.tried).toEqual(['b']);
    const user = ctxFor('user', ['a'], [], { a: 956 });
    expect(await goToStand(user.ctx, choices, 5)).toBe(true);
    expect(user.tried).toEqual(['a']);
  });
});

describe('paceTo', () => {
  const at = (origin: SkillExecutionContext['origin']) => ({ origin, world: { viewport: { scale: 1 } }, locomotion: { getState: () => ({ x: 300 }) } }) as unknown as SkillExecutionContext;

  it('runs a long way to where the visitor asked for a trick, walks the last few steps; on its own it always walks', () => {
    expect(paceTo(at('user'), 600)).toBe('run');
    expect(paceTo(at('user'), 20)).toBe('run');
    expect(paceTo(at('user'), 340)).toBe('walk');
    expect(paceTo(at('auto'), 600)).toBe('walk');
  });
});
