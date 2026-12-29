import { createSimStage, SimPage, withSeededRandom, type SimBlock, type SimFrame, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

/** A feed: cards one under another in the middle of the window, a small gap between them, words in each. */
function feed(phone: boolean): SimPage {
  const blocks: Record<string, SimBlock> = {};
  const [x, width] = phone ? [12, 369] : [430, 580];
  for (let i = 0; i < 12; i++) blocks[`c${String(i)}`] = { rect: { x, y: 80 + i * 260, width, height: 236 } };
  return new SimPage({ ...(phone ? { width: 393, height: 760 } : { width: 1440, height: 900 }), blocks });
}

/** Each time it hid behind a card and looked out over it: for how long (seconds) */
function peeks(st: SimStage): number[] {
  const out: number[] = [];
  let since: number | null = null;
  for (const f of st.pets[0]?.frames ?? []) {
    const seen = f.pose === 'peek' && f.stance === 'grounded';
    if (seen) since ??= f.t;
    else if (since !== null) {
      out.push(f.t - since);
      since = null;
    }
  }
  // still there when the recording ends: no telling for how long
  return out;
}

describe('普通网页上的卡片', () => {
  it.each([['电脑上', false], ['手机上', true]] as const)('它自己躲到卡片后面去偷看：几分钟里总有一两回，又不是没完没了（%s）', async (_where, phone) => {
    await withSeededRandom(1, async () => {
      const st = await createSimStage({ page: feed(phone), pets: [createChameleon] });
      try {
        await st.run(480);
        const p = peeks(st);
        expect(p.length).toBeGreaterThanOrEqual(1);
        expect(p.length).toBeLessThanOrEqual(8);
        for (const sec of p) expect(sec).toBeGreaterThan(5);
        for (const sec of p) expect(sec, '躲进去就不出来了').toBeLessThan(20);
      } finally {
        st.dispose();
      }
    });
  }, 60_000);

  /** Runs until it has been looking out from behind a card for a second or two */
  async function hidden(st: SimStage): Promise<SimStage['pets'][number]> {
    const pet = st.pets[0];
    if (!pet) throw new Error('no pet');
    for (let i = 0; i < 600 && pet.now().pose !== 'peek'; i++) await st.run(0.5);
    await st.run(2.5);
    expect(pet.now().pose, '前提：正躲着').toBe('peek');
    return pet;
  }

  it.each([
    ['叫它睡觉', { type: 'rest', asleep: true }, (f: SimFrame) => f.stance === 'sleeping'],
    ['点名演一个', { type: 'castSkill', skillId: 'camouflage', origin: 'user' }, (f: SimFrame) => f.skill === 'camouflage' && f.pose.startsWith('x-')],
    ['网站让它招呼一声', { type: 'hostCue', cueId: 'hi', targetId: null }, (f: SimFrame) => f.pose === 'wave'],
    ['叫它过来', { type: 'goToPoint', x: 720, y: 600 }, (f: SimFrame) => f.stance === 'grounded' && f.pose !== 'peek' && Math.abs(f.x - 720) < 40],
  ] as const)('躲着的时候%s：先从卡片后面出来，几秒里就照办，不蹲在后面装没听见', async (_what, cmd, done) => {
    await withSeededRandom(2, async () => {
      const st = await createSimStage({ page: feed(false), pets: [createChameleon] });
      try {
        const pet = await hidden(st);
        const { t } = pet.now();
        expect(pet.command(cmd)).toBe(true);
        await st.run(8);
        const at = pet.frames.find((f) => f.t > t && done(f));
        expect(at?.t).toBeLessThan(t + 8);
        // out where all of it can be seen by then, not down behind the card
        // (no ground recorded: on the window's bottom edge)
        expect(Math.abs((at?.y ?? 0) - (at?.ground?.y ?? 900))).toBeLessThan(2);
      } finally {
        st.dispose();
      }
    });
  }, 60_000);

  it.each([
    ['老远叫它', 900],
    ['就在旁边叫它', 545],
  ])('躲在标题底下（头顶有字，站不起来），%s到这张卡片上来：绕出来以后还是到这张卡片上，不留在跳出来时落脚的别处', async (_what, x) => {
    const words = { semantic: 'heading', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } as const;
    const page = (): SimPage =>
      new SimPage({ width: 1440, height: 900, blocks: { card: { rect: { x: 430, y: 470, width: 580, height: 200 } }, title: { rect: { x: 430, y: 410, width: 200, height: 24 }, over: words }, side: { rect: { x: 60, y: 560, width: 300, height: 90 } } } });
    let under = 0;
    for (let seed = 1; seed <= 9; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: page(), pets: [createChameleon] });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          for (let i = 0; i < 600 && pet.now().pose !== 'peek'; i++) await st.run(0.5);
          await st.run(2.5);
          if (pet.now().pose !== 'peek' || pet.now().x > 630) return;
          under++;
          expect(pet.command({ type: 'goToPoint', x, y: 440 })).toBe(true);
          await st.run(7);
          expect(pet.now()).toMatchObject({ anchor: 'e:card', stance: 'grounded' });
          // the part of its top edge with no words over it
          expect(pet.now().x).toBeGreaterThan(640);
        } finally {
          st.dispose();
        }
      });
    }
    expect(under, '前提：有几回躲在标题底下').toBeGreaterThan(1);
  }, 60_000);

  /** A run in which it leaps behind another card, rather than ducking behind the one it is on */
  const LEAPS = 1;

  /** Runs until it is in the air on its way behind a card */
  async function leaping(st: SimStage): Promise<SimStage['pets'][number]> {
    const pet = st.pets[0];
    if (!pet) throw new Error('no pet');
    for (let i = 0; i < 30 * 400 && !(pet.now().intent === 'peek' && pet.now().stance === 'airborne'); i++) await st.run(1 / 30);
    expect(pet.now().stance, '前提：正往卡片后面跳').toBe('airborne');
    return pet;
  }

  it('藏在卡片后面、正往后面跳的时候：卡片上那一块的点击、右键都归网页', async () => {
    for (const enter of [leaping, hidden]) {
      await withSeededRandom(LEAPS, async () => {
        const st = await createSimStage({ page: feed(false), pets: [createChameleon] });
        try {
          const pet = await enter(st);
          let behind = 0;
          for (let i = 0; i < 40; i++) {
            const { x, y } = pet.now();
            if (pet.pet.isBehindAt?.(x, y - 4) === true) {
              behind++;
              expect(pet.pet.hitTest(x, y - 4)).toBe(false);
              expect(pet.fw.snapshot.occluders.some((o) => x > o.rect.x && x < o.rect.x + o.rect.width && y - 4 > o.rect.y && y - 4 < o.rect.y + o.rect.height)).toBe(true);
            }
            await st.run(1 / 30);
          }
          expect(behind).toBeGreaterThan(5);
          expect(pet.pet.isBehindAt?.(10, 10)).toBe(false);
        } finally {
          st.dispose();
        }
      });
    }
  }, 60_000);

  it.each([
    ['camouflage', '躲着的时候'],
    ['cursor-catch', '躲着的时候'],
    ['tail-hang', '躲着的时候'],
    ['camouflage', '正往后面跳的时候'],
    ['cursor-catch', '正往后面跳的时候'],
    ['tail-hang', '正往后面跳的时候'],
  ])('点名演 %s（%s）：先从卡片后面出来，站好了才开演，不边演边从后面冒出来', async (skillId, when) => {
    // a line of words over each card: room for a head, not for all of it, so it has to leap out
    for (const words of [false, true]) {
      await withSeededRandom(LEAPS, async () => {
        const page = feed(false);
        const blocks: Record<string, SimBlock> = Object.fromEntries(page.blocks);
        if (words) {
          for (let i = 0; i < 12; i++) blocks[`w${String(i)}`] = { rect: { x: 420, y: 22 + i * 260, width: 600, height: 18 }, over: { semantic: 'heading', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } };
          for (let i = 0; i < 12; i++) blocks[`c${String(i)}`] = { rect: { x: 430, y: 80 + i * 260, width: 580, height: 190 } };
          blocks['side'] = { rect: { x: 60, y: 500, width: 260, height: 90 } };
        }
        const st = await createSimStage({ page: new SimPage({ width: 1440, height: 900, blocks }), pets: [createChameleon] });
        try {
          const pet = await (when === '躲着的时候' ? hidden : leaping)(st);
          const { t } = pet.now();
          expect(pet.command({ type: 'castSkill', skillId, origin: 'user' }), '说“没有合适的地方”，不演').toBe(true);
          await st.run(12);
          // its own poses for a trick begin with x-: from the first of them on, all of it is out and it stays where it is
          const from = pet.frames.findIndex((f) => f.t > t && f.skill === skillId && f.pose.startsWith('x-'));
          expect(from, '没演').toBeGreaterThan(0);
          for (const f of pet.frames.slice(from, from + 15)) {
            expect(f.stance).toBe('grounded');
            // no ground recorded: on the window's bottom edge
            expect(Math.abs(f.y - (f.ground?.y ?? 900))).toBeLessThan(2);
            expect(f.x).toBeCloseTo(pet.frames[from]?.x ?? NaN, 0);
          }
        } finally {
          st.dispose();
        }
      });
    }
  }, 60_000);
});
