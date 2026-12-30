import type { PetDirectorCommand } from '@pawge/contracts';
import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock, type SimFrame } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

const CARD = { x: 300, y: 240, width: 460, height: 160 };
const BOTTOM = CARD.y + CARD.height;
const BY_TAIL = new Set(['x-tailHang', 'hang']);
const HANG: PetDirectorCommand = { type: 'castSkill', skillId: 'tail-hang', targetId: entityId('card'), origin: 'user' };

/** Every frame from the moment it is asked to hang, setting out from the given end of the card's top; `then` runs while it hangs */
async function hangFrom(startX: number, scale: number, then?: PetDirectorCommand): Promise<SimFrame[]> {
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
        for (let i = 0; i < 100 && pet.now().pose !== 'hang'; i++) await st.run(0.1);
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

const WORDS = { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } as const;

/** The visitor asks it to hang (from that card, or from no card in particular), with a friend asleep on the card or without */
async function asked(o: { width: number; blocks: Record<string, SimBlock>; from: number; friend?: number; target?: boolean }): Promise<{ frames: SimFrame[]; taken: boolean; widest: { left: number; right: number }; bodies: ReadonlyArray<{ x: number; y: number; width: number; height: number }> }> {
  return withSeededRandom(3, async () => {
    const page = new SimPage({ width: o.width, height: 800, blocks: o.blocks });
    const st = await createSimStage({ page, pets: o.friend === undefined ? [createChameleon] : [createChameleon, createChameleon], localHour: 14 });
    try {
      const [pet, friend] = st.pets;
      if (!pet) throw new Error('no pet');
      const y = page.rectOf('card')?.y ?? 0;
      // onto the card one after the other, the one that goes furthest first
      const seat = async (who: typeof pet, x: number): Promise<void> => {
        for (let i = 0; i < 12 && Math.abs(who.now().x - x) > 12; i++) {
          if (who.now().anchor !== entityId('card')) who.command({ type: 'goToPlatform', targetId: entityId('card') });
          else who.command({ type: 'goToPoint', x, y });
          await st.run(3);
        }
        expect(who.now()).toMatchObject({ anchor: entityId('card'), stance: 'grounded' });
      };
      await st.run(2);
      if (friend && o.friend !== undefined) {
        await seat(friend, o.friend);
        friend.command({ type: 'rest', asleep: true });
        await st.run(4);
      }
      await seat(pet, o.from);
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

  it('nowhere under the card but in front of the next one, full of words: it stays up and says that it cannot', async () => {
    const r = await asked({
      width: 900,
      blocks: { card: { rect: { x: 100, y: 200, width: 600, height: 120 } }, next: { rect: { x: 100, y: 336, width: 600, height: 120 } }, words: { rect: { x: 116, y: 350, width: 568, height: 90 }, over: WORDS } },
      from: 400,
    });
    expect(hung(r.frames)).toBe(false);
    expect(r.frames.every((f) => f.stance === 'grounded')).toBe(true);
    expect(r.taken).toBe(false);
    expect(r.frames.slice(0, 60).some((f) => f.said?.startsWith('kit.skill.') === true || f.said?.startsWith('line.skill.') === true)).toBe(true);
  }, 60_000);

  it('a line of loose text under the card: asked for it hangs, at the end that hides least', async () => {
    const r = await asked({ width: 900, blocks: { card: { rect: { x: 100, y: 200, width: 600, height: 120 } }, words: { rect: { x: 100, y: 340, width: 600, height: 24 }, over: { ...WORDS, lines: [{ x: 100, y: 340, width: 590, height: 24 }] } } }, from: 300 });
    expect(hung(r.frames)).toBe(true);
    expect(r.frames.find((f) => f.pose === 'x-tailHang')?.x).toBeGreaterThan(400);
  }, 60_000);
});
