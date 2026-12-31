import type { EntityId, SkillExecutionContext } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { goToStand, paceTo, readAround } from '../src/stand.js';

const id = (s: string): EntityId => s as EntityId;

/** clear: stands it can reach without covering words; crowded: reachable only over words */
function ctxFor(origin: SkillExecutionContext['origin'], clear: string[], crowded: string[], tops: Record<string, number> = {}, arrives = true, onWait: (t: number) => void = () => undefined) {
  const tried: string[] = [];
  const leaps: boolean[] = [];
  let waited = 0;
  let t = 0;
  let sinceScroll = 5000;
  const signals = { get msSinceScroll() { return sinceScroll; } };
  const ctx = {
    origin,
    signal: { aborted: false },
    world: { getSnapshot: () => ({ signals, avoidZones: [], platforms: Object.entries(tops).map(([p, y]) => ({ id: p, rect: { x: 0, y, width: 300, height: 40 } })) }), viewport: { visible: { x: 0, y: 0, width: 390, height: 844 } } },
    locomotion: {
      navigateToPlatform: (p: EntityId, o?: { overContent?: boolean; viaOffscreen?: boolean }) => {
        leaps.push(o?.viaOffscreen !== false);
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
  return { ctx, tried, leaps, waits: () => waited, time: () => t, scrolling: (on: boolean) => (sinceScroll = on ? 0 : 5000) };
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

  it('leaps across the screen when asked, or when it is answering someone; not on a stroll of its own', async () => {
    for (const [origin, leap, want] of [['user', undefined, true], ['auto', undefined, false], ['auto', true, true]] as const) {
      const t = ctxFor(origin, ['a'], []);
      expect(await goToStand(t.ctx, choices, 5, false, leap)).toBe(true);
      expect(t.leaps).toEqual([want]);
    }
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
        getSnapshot: () => ({ signals: { msSinceScroll: 5000, stillReading: stillReading && t < readSec }, avoidZones: [], platforms: [{ id: 'a', perch: 'normal', framed: true, rect: { x: 0, y: 300, width: 300, height: 40 }, walkableSegments: t < readSec ? [] : [[0, 300]] }] }),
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

describe('goToStand, asked again and again within one request (the pet looks round several times)', () => {
  /** A framed box that never turns out to be a stand; the pet stands to the right of what the visitor picked, looking away */
  function never(stillReading: boolean | undefined) {
    let t = 0;
    const steps: number[] = [];
    let facing = 1;
    const ctx = {
      origin: 'user',
      signal: { aborted: false },
      targetPlatformId: 'words',
      world: {
        getSnapshot: () => ({
          signals: { msSinceScroll: 5000, stillReading },
          avoidZones: [],
          platforms: [
            { id: 'a', perch: 'normal', framed: true, rect: { x: 0, y: 300, width: 300, height: 40 }, walkableSegments: [] },
            { id: 'words', perch: 'normal', framed: false, rect: { x: 20, y: 200, width: 200, height: 24 }, walkableSegments: [] },
          ],
        }),
        viewport: { visible: { x: 0, y: 0, width: 390, height: 844 }, scale: 1 },
      },
      locomotion: {
        navigateToPlatform: () => false,
        getState: () => ({ x: 340, y: 844, stance: 'grounded', inTransit: false, facing }),
        moveToPoint: (x: number) => {
          steps.push(x);
          facing = x < 340 ? -1 : 1;
          return true;
        },
      },
      waitSeconds: (sec: number) => {
        t += sec;
        return Promise.resolve();
      },
      waitUntilArrived: () => Promise.resolve(true),
    } as unknown as SkillExecutionContext;
    return { ask: () => goToStand(ctx, [{ id: id('a') }], 5, false), time: () => t, steps };
  }

  it('waits for that box once, not once each time', async () => {
    const p = never(undefined);
    for (let look = 0; look < 3; look++) expect(await p.ask()).toBe(false);
    expect(p.time()).toBeGreaterThan(1);
    expect(p.time()).toBeLessThan(2.5);
  });

  it('the page has been read: that box is no stand, and it does not wait at all', async () => {
    const p = never(false);
    for (let look = 0; look < 3; look++) expect(await p.ask()).toBe(false);
    expect(p.time()).toBe(0);
  });

  it('while it waits it turns to what the visitor picked, once', async () => {
    const p = never(true);
    await p.ask();
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0]).toBeLessThan(340);
  });
});

describe('waiting for the page to be read, it turns to where it is going to work', () => {
  /** A paragraph 1000 wide; the pet stands on the card around it at 640, to the right of its middle, and the page is being read for half a second */
  function above(facing: 1 | -1) {
    let t = 0;
    let at = { x: 640, facing };
    const ctx = {
      origin: 'user',
      signal: { aborted: false },
      targetPlatformId: 'words',
      world: {
        getSnapshot: () => ({ signals: { msSinceScroll: 5000, stillReading: t < 0.5 }, avoidZones: [], platforms: [{ id: 'words', perch: 'normal', framed: false, rect: { x: 40, y: 600, width: 1000, height: 24 }, walkableSegments: [] }] }),
        viewport: { visible: { x: 0, y: 0, width: 1080, height: 860 }, scale: 1 },
      },
      locomotion: {
        getState: () => ({ ...at, y: 570, stance: 'grounded', inTransit: false }),
        moveToPoint: (x: number) => {
          at = { x, facing: x < at.x ? -1 : 1 };
          return true;
        },
      },
      waitSeconds: (sec: number) => {
        t += sec;
        return Promise.resolve();
      },
    } as unknown as SkillExecutionContext;
    return { ctx, at: () => at };
  }
  const never = (): boolean => false;

  it('over the words already, it does not turn away to the middle of them', async () => {
    const p = above(1);
    await readAround(p.ctx, never);
    expect(p.at()).toEqual({ x: 640, facing: 1 });
  });

  it('to work on the end of the text: it looks there, whichever way the middle is', async () => {
    const ahead = above(1);
    await readAround(ahead.ctx, never, () => 730);
    expect(ahead.at()).toEqual({ x: 640, facing: 1 });
    const behind = above(-1);
    await readAround(behind.ctx, never, () => 730);
    expect(behind.at().facing).toBe(1);
  });
});

describe('goToStand, with nowhere clear to stand', () => {
  it('rather in front of words than in front of a button', async () => {
    const tried: string[] = [];
    const ctx = {
      origin: 'user',
      signal: { aborted: false },
      world: {
        getSnapshot: () => ({
          signals: { msSinceScroll: 5000 },
          avoidZones: [],
          platforms: [
            { id: 'near', perch: 'normal', framed: true, semantic: 'text', rect: { x: 0, y: 300, width: 300, height: 40 }, walkableSegments: [[0, 300]] },
            { id: 'copy', perch: 'normal', framed: true, semantic: 'control', rect: { x: 130, y: 240, width: 40, height: 40 }, walkableSegments: [] },
            { id: 'far', perch: 'normal', framed: true, semantic: 'text', rect: { x: 0, y: 500, width: 300, height: 40 }, walkableSegments: [[0, 300]] },
          ],
        }),
        viewport: { visible: { x: 0, y: 0, width: 390, height: 844 }, scale: 1 },
      },
      locomotion: {
        navigateToPlatform: (p: EntityId, o?: { overContent?: boolean }) => {
          if (o?.overContent === true) tried.push(p);
          return o?.overContent === true;
        },
      },
      waitSeconds: () => Promise.resolve(),
      waitUntilArrived: () => Promise.resolve(true),
    } as unknown as SkillExecutionContext;
    expect(await goToStand(ctx, [{ id: id('near') }, { id: id('far') }], 5)).toBe(true);
    expect(tried).toEqual(['far']);
    // over to the end of the nearer one, clear of the button: as good as any
    tried.length = 0;
    expect(await goToStand(ctx, [{ id: id('near'), anchorRatio: 0.9 }, { id: id('far') }], 5)).toBe(true);
    expect(tried).toEqual(['near']);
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
