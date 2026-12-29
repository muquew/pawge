import type { EntityId, SkillExecutionContext } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { goToStand, paceTo, readAround } from '../src/stand.js';

const id = (s: string): EntityId => s as EntityId;

/** clear: stands it can reach without covering words; crowded: reachable only over words */
function ctxFor(origin: SkillExecutionContext['origin'], clear: string[], crowded: string[], tops: Record<string, number> = {}, arrives = true, onWait: (t: number) => void = () => undefined) {
  const tried: string[] = [];
  let waited = 0;
  let t = 0;
  let sinceScroll = 5000;
  const signals = { get msSinceScroll() { return sinceScroll; } };
  const ctx = {
    origin,
    signal: { aborted: false },
    world: { getSnapshot: () => ({ signals, platforms: Object.entries(tops).map(([p, y]) => ({ id: p, rect: { x: 0, y, width: 300, height: 40 } })) }), viewport: { visible: { x: 0, y: 0, width: 390, height: 844 } } },
    locomotion: {
      navigateToPlatform: (p: EntityId, o?: { overContent?: boolean }) => {
        tried.push(`${p}${o?.overContent === true ? '!' : ''}`);
        return clear.includes(p) || (o?.overContent === true && crowded.includes(p));
      },
      abortTransit: () => {
        tried.push('stop');
      },
    },
    waitSeconds: (sec: number) => {
      onWait((t += sec));
      return Promise.resolve();
    },
    waitUntilArrived: (sec: number) => {
      waited++;
      onWait((t += sec));
      return Promise.resolve(arrives);
    },
  } as unknown as SkillExecutionContext;
  return { ctx, tried, waits: () => waited, time: () => t, scrolling: (on: boolean) => (sinceScroll = on ? 0 : 5000) };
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

  it('it stays in the window, asked or not: a stand below the fold is left out, and it takes the next one in view', async () => {
    for (const origin of ['auto', 'user'] as const) {
      const t = ctxFor(origin, ['a', 'b'], [], { a: 956, b: 500 });
      expect(await goToStand(t.ctx, choices, 5)).toBe(true);
      expect(t.tried).toEqual(['b']);
      const none = ctxFor(origin, ['a'], ['a'], { a: 956, b: 900 });
      expect(await goToStand(none.ctx, choices, 5)).toBe(false);
      expect(none.tried).toEqual([]);
      expect(none.time(), 'gives up at once where nothing is scrolling').toBeLessThan(1);
    }
  });

  it('asked for by a button that scrolls the page there first: waits for the stand to come into view', async () => {
    const tops = { a: 956 };
    const t = ctxFor('user', ['a'], [], tops, true, (at) => {
      if (at > 0.7) {
        tops.a = 500;
        t.scrolling(false);
      }
    });
    t.scrolling(true);
    expect(await goToStand(t.ctx, [{ id: id('a') }], 5)).toBe(true);
    expect(t.tried).toEqual(['a']);
  });

  it('scrolled out of the window while it is on its way: stops within about a second instead of hopping in and out at the edge', async () => {
    const tops = { a: 500 };
    const t = ctxFor('user', ['a'], [], tops, false, (at) => {
      if (at > 0.4) tops.a = 1200;
    });
    expect(await goToStand(t.ctx, [{ id: id('a') }], 10)).toBe(false);
    expect(t.tried).toEqual(['a', 'stop']);
    expect(t.time()).toBeLessThan(2);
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

describe('goToStand, a box whose top has not been looked at yet', () => {
  /** The box turns out to be a stand after `readSec`; the page says it is still being read, or that it is done */
  async function go(readSec: number, stillReading: boolean): Promise<{ readonly there: boolean; readonly t: number }> {
    let t = 0;
    const ctx = {
      origin: 'user',
      signal: { aborted: false },
      world: {
        getSnapshot: () => ({ signals: { msSinceScroll: 5000, stillReading: stillReading && t < readSec }, platforms: [{ id: 'a', perch: 'normal', framed: true, rect: { x: 0, y: 300, width: 300, height: 40 }, walkableSegments: t < readSec ? [] : [[0, 300]] }] }),
        viewport: { visible: { x: 0, y: 0, width: 390, height: 844 } },
      },
      locomotion: { navigateToPlatform: () => t >= readSec, abortTransit: () => undefined },
      waitSeconds: (sec: number) => {
        t += sec;
        return Promise.resolve();
      },
      waitUntilArrived: () => Promise.resolve(true),
    } as unknown as SkillExecutionContext;
    return { there: await goToStand(ctx, [{ id: id('a') }], 5), t };
  }

  it('waits longer while the page is still being read, and gives up sooner once it has been', async () => {
    expect((await go(3.5, true)).there).toBe(true);
    const done = await go(3.5, false);
    expect(done.there).toBe(false);
    expect(done.t).toBeLessThan(2.5);
  });
});

describe('readAround', () => {
  /** The page is being read for `readSec`; a stand turns up at `foundSec` */
  async function wait(origin: SkillExecutionContext['origin'], readSec: number, foundSec: number): Promise<number> {
    let t = 0;
    const ctx = {
      origin,
      signal: { aborted: false },
      world: { getSnapshot: () => ({ signals: { stillReading: t < readSec }, platforms: [] }) },
      waitSeconds: (sec: number) => {
        t += sec;
        return Promise.resolve();
      },
    } as unknown as SkillExecutionContext;
    await readAround(ctx, () => t >= foundSec);
    return t;
  }

  it('the page has just jumped and is still being read: waits until there is somewhere to stand', async () => {
    expect(await wait('user', 4, 2)).toBeCloseTo(2, 0);
  });

  it('the page has been read and there is nowhere: no more waiting', async () => {
    expect(await wait('user', 0, 99)).toBe(0);
    expect(await wait('user', 1, 99)).toBeCloseTo(1, 0);
  });

  it('a page that never gets read does not hold it forever, and on its own it does not wait at all', async () => {
    expect(await wait('user', 99, 99)).toBeLessThan(6);
    expect(await wait('auto', 4, 2)).toBe(0);
  });
});
