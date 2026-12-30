import type { PetDirectorCommand } from '@pawge/contracts';
import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock, type SimFrame } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

const CARD = { x: 300, y: 240, width: 460, height: 160 };
const BOTTOM = CARD.y + CARD.height;
const BY_TAIL = new Set(['x-tailHang', 'hang']);
const HANG: PetDirectorCommand = { type: 'castSkill', skillId: 'tail-hang', targetId: entityId('card'), origin: 'user' };

/** Every frame from the moment it is asked to hang, setting out from the given end of the card's top; `then` runs a second after it first shows that pose */
async function hangFrom(startX: number, scale: number, then?: PetDirectorCommand, pose = 'hang'): Promise<SimFrame[]> {
  return withSeededRandom(1, async () => {
    const page = new SimPage({ width: 1280, height: 720, blocks: { card: { rect: CARD }, other: { rect: { x: 900, y: 240, width: 300, height: 160 } } } });
    const st = await createSimStage({ page, pets: [createChameleon], localHour: 14, scale });
    try {
      const pet = st.pets[0];
      if (!pet) throw new Error('no pet');
      await st.run(4);
      pet.command({ type: 'goToPlatform', targetId: entityId('card') });
      for (let i = 0; i < 40 && (pet.now().anchor !== entityId('card') || pet.now().stance !== 'grounded'); i++) await st.run(0.5);
      pet.command({ type: 'goToPoint', x: startX, y: CARD.y });
      await st.run(5);
      const from = pet.frames.length;
      expect(pet.command(HANG)).toBe(true);
      if (then) {
        for (let i = 0; i < 100 && pet.now().pose !== pose; i++) await st.run(0.1);
        await st.run(1);
        pet.command(then);
      }
      await st.run(20);
      return pet.frames.slice(from);
    } finally {
      st.dispose();
    }
  });
}

/** Climbing, its paws are this far above its feet (px at scale 1) */
const PAWS_UP = 26;

describe('hanging from a card by the tail', () => {
  it.each([
    ['the left end', CARD.x + 60, 1, undefined],
    ['the right end', CARD.x + CARD.width - 60, 1, undefined],
    ['the right end, half as big again', CARD.x + CARD.width - 60, 1.5, undefined],
    ['the right end, called away while it hangs there', CARD.x + CARD.width - 60, 1, { type: 'goToPlatform', targetId: entityId('other') }],
    ['the left end, told to sleep while it hangs there', CARD.x + 60, 1, { type: 'rest', asleep: true }],
  ] as const)('from %s: past the bottom corner its tail has it, there and back; it never stands upright in the empty air', async (_, startX, scale, then) => {
    const climbing = (await hangFrom(startX, scale, then)).filter((f) => f.stance === 'climbing');
    const below = climbing.filter((f) => f.y > BOTTOM + (PAWS_UP + 4) * scale);
    expect(below.length, 'never got below the card').toBeGreaterThan(30);
    expect(below.filter((f) => !BY_TAIL.has(f.pose)).map((f) => `${f.t.toFixed(2)}s ${f.pose} ${(f.y - BOTTOM).toFixed(0)}px below`)).toEqual([]);
    // and beside the card it climbs on its feet
    const beside = climbing.filter((f) => f.y < BOTTOM + (PAWS_UP - 4) * scale);
    expect(beside.length).toBeGreaterThan(20);
    expect(beside.filter((f) => BY_TAIL.has(f.pose)).map((f) => `${f.t.toFixed(2)}s ${f.pose}`)).toEqual([]);
  }, 60_000);
});

describe('asked for camouflage while it hangs by the tail', () => {
  it.each([['on its way there', 'climb'], ['hanging still', 'x-tailHang']])('%s: it climbs back up at once and turns the colour of the card once it stands there; not a word about finding nothing to blend into', async (_, pose) => {
    const frames = await hangFrom(CARD.x + 60, 1, { type: 'castSkill', skillId: 'camouflage', origin: 'user' }, pose);
    const from = frames.findIndex((f) => f.skill === 'camouflage');
    expect(from, 'never did it').toBeGreaterThan(0);
    const after = frames.slice(from);
    expect(after.filter((f) => f.said?.endsWith('noTarget')).map((f) => f.said)).toEqual([]);
    const froze = after.filter((f) => f.pose === 'x-camoFreeze');
    expect(froze.length).toBeGreaterThan(30);
    for (const f of froze) expect(f).toMatchObject({ stance: 'grounded', anchor: entityId('card') });
    expect((froze[0]?.t ?? Infinity) - (after[0]?.t ?? 0)).toBeLessThan(4);
  }, 60_000);
});

const WORDS = { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } as const;

/** The visitor asks it to hang (from that card, or from no card in particular), with a friend asleep on the card (or on another one) or without */
async function asked(o: { width: number; blocks: Record<string, SimBlock>; from: number; on?: string; friend?: number; friendOn?: string; target?: boolean }): Promise<{ frames: SimFrame[]; taken: boolean; widest: { left: number; right: number }; bodies: ReadonlyArray<{ x: number; y: number; width: number; height: number }> }> {
  return withSeededRandom(3, async () => {
    const page = new SimPage({ width: o.width, height: 800, blocks: o.blocks });
    const st = await createSimStage({ page, pets: o.friend === undefined ? [createChameleon] : [createChameleon, createChameleon], localHour: 14 });
    try {
      const [pet, friend] = st.pets;
      if (!pet) throw new Error('no pet');
      // onto the card one after the other, the one that goes furthest first
      const seat = async (who: typeof pet, x: number, on = 'card'): Promise<void> => {
        const id = entityId(on);
        for (let i = 0; i < 12 && (Math.abs(who.now().x - x) > 12 || who.now().anchor !== id); i++) {
          if (who.now().anchor !== id) who.command({ type: 'goToPlatform', targetId: id });
          else who.command({ type: 'goToPoint', x, y: page.rectOf(on)?.y ?? 0 });
          await st.run(3);
        }
        expect(who.now()).toMatchObject({ anchor: id, stance: 'grounded' });
      };
      await st.run(2);
      if (friend && o.friend !== undefined) {
        await seat(friend, o.friend, o.friendOn);
        friend.command({ type: 'rest', asleep: true });
        await st.run(4);
      }
      await seat(pet, o.from, o.on);
      const from = pet.frames.length;
      const taken = pet.command({ type: 'castSkill', skillId: 'tail-hang', origin: 'user', ...(o.target === false ? {} : { targetId: entityId('card') }) });
      const bodies: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (let t = 0; t < 20; t += 0.1) {
        await st.run(0.1);
        const b = pet.pet.getBounds?.();
        if (b && pet.now().stance === 'climbing') bodies.push(b);
      }
      return { frames: pet.frames.slice(from), taken, bodies, widest: { left: Math.min(...bodies.map((b) => b.x)), right: Math.max(...bodies.map((b) => b.x + b.width)) } };
    } finally {
      st.dispose();
    }
  });
}
const hung = (frames: ReadonlyArray<SimFrame>): boolean => frames.some((f) => f.pose === 'x-tailHang');

describe('asked to hang by the tail', () => {
  it.each([
    ['a wide card, a friend asleep at the near corner', 1280, { x: 280, y: 260, width: 640, height: 160 }, 860, 690],
    ['a very wide one', 1400, { x: 280, y: 260, width: 900, height: 160 }, 325, 620],
    ['the other end close to the edge of the window', 800, { x: 420, y: 260, width: 372, height: 160 }, 460, 590],
  ] as const)('%s: it goes to the other end, and hangs there', async (_, width, rect, friend, from) => {
    const r = await asked({ width, blocks: { card: { rect } }, from, friend });
    expect(r.taken).toBe(true);
    expect(hung(r.frames)).toBe(true);
    const mid = rect.x + rect.width / 2;
    for (const f of r.frames.filter((q) => q.pose === 'x-tailHang')) expect(f.x < mid).toBe(friend > mid);
  }, 60_000);

  it('a friend asleep at the only end it can use: past the friend for a moment, and never in front of the words of the card next door', async () => {
    const next = { x: 576, y: 260, width: 360, height: 200 };
    const words = { x: 584, y: 272, width: 330, height: 180 };
    const r = await asked({ width: 1280, blocks: { card: { rect: { x: 200, y: 260, width: 360, height: 200 } }, next: { rect: next }, words: { rect: words, over: WORDS } }, from: 366, friend: 240 });
    expect(hung(r.frames)).toBe(true);
    expect(r.bodies.filter((b) => b.x + b.width > words.x + 4 && b.y < words.y + words.height && b.y + b.height > words.y)).toEqual([]);
  }, 60_000);

  it.each([[390, 16], [390, 40], [768, 32]])('a window %i wide with %i px beside the cards, no card named: it does it, all of it inside the window', async (width, margin) => {
    const card = (y: number, height: number): SimBlock => ({ rect: { x: margin, y, width: width - margin * 2, height } });
    const r = await asked({ width, blocks: { card: card(160, 140), below: card(440, 120) }, from: width / 2, target: false });
    expect(r.taken).toBe(true);
    expect(hung(r.frames)).toBe(true);
    expect(r.widest.left).toBeGreaterThan(-6);
    expect(r.widest.right).toBeLessThan(width + 6);
  }, 60_000);

  /** The next card right below, and what is written in it */
  const over = (words: SimBlock): Record<string, SimBlock> => ({ card: { rect: { x: 100, y: 200, width: 600, height: 120 } }, next: { rect: { x: 100, y: 336, width: 600, height: 120 } }, words });
  const LINES = [350, 380, 410].map((y, i) => ({ x: 116, y, width: i < 2 ? 560 : 200, height: 22 }));

  it('nowhere under the card but in front of a heading in the next one: it stays up and says why it cannot', async () => {
    const r = await asked({ width: 900, blocks: over({ rect: { x: 116, y: 350, width: 568, height: 34 }, over: { ...WORDS, semantic: 'heading' } }), from: 400 });
    expect(hung(r.frames)).toBe(false);
    expect(r.frames.every((f) => f.stance === 'grounded')).toBe(true);
    expect(r.taken).toBe(false);
    expect(r.frames.slice(0, 60).map((f) => f.said)).toContain('reason.hang.words');
  }, 60_000);

  it('cards close together, full of lines: asked for it hangs in front of the ends of the lines, never in front of where they start', async () => {
    const r = await asked({ width: 900, blocks: over({ rect: { x: 116, y: 350, width: 568, height: 90 }, over: { ...WORDS, lines: LINES } }), from: 300 });
    expect(hung(r.frames)).toBe(true);
    // three quarters of every line can still be read
    for (const b of r.bodies) for (const l of LINES) if (b.y + b.height > l.y && b.x + b.width > l.x) expect(b.x).toBeGreaterThan(l.x + l.width * 0.75);
  }, 60_000);

  it('a line of loose text under the card: asked for it hangs, at the end that hides least', async () => {
    const r = await asked({ width: 900, blocks: { card: { rect: { x: 100, y: 200, width: 600, height: 120 } }, words: { rect: { x: 100, y: 340, width: 600, height: 24 }, over: { ...WORDS, lines: [{ x: 100, y: 340, width: 590, height: 24 }] } } }, from: 300 });
    expect(hung(r.frames)).toBe(true);
    expect(r.frames.find((f) => f.pose === 'x-tailHang')?.x).toBeGreaterThan(400);
  }, 60_000);

  const heading = (x: number, y: number, width: number): SimBlock => ({ rect: { x, y, width, height: 34 }, over: { ...WORDS, semantic: 'heading' } });
  const CARD_UNDER_HEADING: SimBlock = { rect: { x: 140, y: 248, width: 800, height: 88 } };
  it.each([
    // the heading leaves the left corner out of reach: the right one is free
    ['a heading over its left end, from the card below', { heading: heading(140, 200, 246), below: { rect: { x: 140, y: 526, width: 800, height: 60 } } }, 'below', 300, 'right'],
    ['a heading over its left end, from beside the heading', { heading: heading(140, 200, 246) }, 'card', 440, 'right'],
    // the free end is on the far side of the heading: a jump over it
    ['a heading over the middle, and one under the end it stands at', { heading: heading(440, 200, 250), under: heading(140, 350, 330) }, 'card', 200, 'right'],
    // nowhere else to go: it gets to the corner in front of the heading
    ['a long heading over the left end, nothing but words under the right one', { heading: heading(140, 200, 460), under: heading(560, 350, 380) }, 'card', 800, 'left'],
  ] as const)('%s: it is offered, so it hangs, from an end its feet get to', async (_, around, on, from, end) => {
    const r = await asked({ width: 1080, blocks: { card: CARD_UNDER_HEADING, ...around }, on, from });
    expect(r.taken).toBe(true);
    const at = r.frames.filter((f) => f.pose === 'x-tailHang');
    expect(at.length).toBeGreaterThan(0);
    for (const f of at) expect(f.x > 540 ? 'right' : 'left').toBe(end);
  }, 60_000);

  it('a friend on the card below, under the near end: it hangs from the other end, not in front of the friend', async () => {
    const r = await asked({ width: 1000, blocks: { card: { rect: { x: 100, y: 180, width: 800, height: 88 } }, below: { rect: { x: 100, y: 378, width: 800, height: 60 } } }, from: 340, friend: 150, friendOn: 'below' });
    expect(hung(r.frames)).toBe(true);
    for (const f of r.frames.filter((q) => q.pose === 'x-tailHang')) expect(f.x).toBeGreaterThan(500);
  }, 60_000);
});
