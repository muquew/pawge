import type { EntityId, PetModule, RoamingSlotHandoff } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { behaviourFaults } from '../behaviour.js';
import { entityId } from '../ids.js';
import { SimPage, createSimStage, type SimBlock, type SimFrame, type SimStage } from '../page-sim.js';
import { seededRandom, withSeededRandom } from './util.js';

export interface BehaviourConformanceOptions {
  readonly create: () => PetModule;
  /** 同一页上的另一只；不给就用两只一样的 */
  readonly peer?: () => PetModule;
  /** 宠物自己的、边走边摆的姿势（见 BehaviourRules） */
  readonly movingPoses?: ReadonlyArray<string>;
  /** 爱往卡片后面躲（MotionLocomotionOptions.peekOver）：等它躲起来探头的那几条，等不到就算没过。false：从来不躲（关了 peekOccluder 意图），只查它真的不躲 */
  readonly hides?: boolean;
  /** 随机种子：想多查几种巧合时换几个数各跑一遍 */
  readonly seed?: number;
}

const SLOW_MACHINE_MS = 60_000;
const BODY = 0;
const PEER = 1;

/** 一列内容块；头几块里各带一个标题、一个按钮、一枚徽章，挑目标的把戏才有东西可用 */
function page(phone: boolean): SimPage {
  const blocks: Record<string, SimBlock> = {};
  for (let i = 0; i < 16; i++) {
    const y = 170 + i * 260;
    const rect = phone ? { x: 16, y, width: 361, height: 130 } : { x: 260 + (i % 3) * 120, y, width: 620 - (i % 3) * 60, height: 130 };
    blocks[`c${String(i)}`] = { rect };
    if (i === 0 || i > 4) continue;
    const x = rect.x + rect.width - 150;
    if (i % 3 === 1) blocks[`h${String(i)}`] = { rect: { x: rect.x + 24, y: y + 24, width: 260, height: 34 }, over: { semantic: 'heading' } };
    else blocks[`b${String(i)}`] = i % 3 === 2 ? { rect: { x, y: y + 60, width: 110, height: 36 }, over: { semantic: 'control', material: 'control' } } : { rect: { x, y: y + 50, width: 48, height: 48 }, over: { semantic: 'media' } };
  }
  return new SimPage({ ...(phone ? { width: 393, height: 760 } : { width: 1440, height: 900 }), header: 56, blocks });
}

/** 它此刻站的那一块（站在窗口下沿上、半空时取第三张卡片） */
function standOn(st: SimStage): string {
  const at = st.pets[BODY]?.now().anchor ?? null;
  for (const id of st.page.blocks.keys()) if (entityId(id) === at) return id;
  return 'c2';
}

function subject(st: SimStage): SimStage['pets'][number] {
  const p = st.pets[BODY];
  if (!p) throw new Error('没有宠物');
  return p;
}

type Step = (st: SimStage) => Promise<void>;

const HALF_TIRED: RoamingSlotHandoff = { petId: '', yRatio: 0.4, vxSign: 1, enterEdge: 'left', liveDrives: { energy: 42, mood: 60, affinity: 20, curiosity: 40 } };

/** 等它自己躲到卡片后面去要多久：有的宠物不爱躲，等不到就算了 */
const HIDE_WITHIN_SEC = 180;
/** 事情过去以后再看这么久：躲着的早该出来了 */
const HIDE_OVER_SEC = 24;

/** 等它自己躲到一张卡片后面：正跳过去的半空里（leaping），或者已经探出头来；这么久都没躲是 false */
async function hides(st: SimStage, leaping: boolean): Promise<boolean> {
  await st.run(4);
  if (leaping) {
    const off = (): boolean => subject(st).now().stance === 'airborne' && subject(st).now().intent === 'peek';
    for (let i = 0; i < HIDE_WITHIN_SEC * 10 && !off(); i++) await st.run(0.1);
    return off();
  }
  for (let i = 0; i < HIDE_WITHIN_SEC * 2 && subject(st).now().pose !== 'peek'; i++) await st.run(0.5);
  await st.run(2.5);
  return subject(st).now().pose === 'peek';
}

/** 事情发生时它正在做什么 */
const STATES: Readonly<Record<string, Step>> = {
  被哄睡了: async (st) => {
    await st.run(3);
    subject(st).command({ type: 'rest', asleep: true });
    // 正爬着墙的先爬完，找个躺得下的地方
    for (let i = 0; i < 25 && subject(st).now().stance !== 'sleeping'; i++) await st.run(1);
    await st.run(2);
    expect(subject(st).now().stance, '前提：已经睡下').toBe('sleeping');
  },
  站着: async (st) => {
    await st.run(6);
  },
  正走去别处: async (st) => {
    await st.run(4);
    const at = Number(standOn(st).slice(1));
    subject(st).command({ type: 'goToPlatform', targetId: entityId(`c${String(at > 0 ? at - 1 : at + 1)}`) });
    await st.run(0.5);
  },
  刚被点了一下: async (st) => {
    await st.run(6);
    subject(st).touch({ type: 'tap', x: 0, y: 0 });
    await st.run(0.3);
  },
};

/** 外界发生了什么 */
const EVENTS: Readonly<Record<string, Step>> = {
  轻轻滚一下: async (st) => {
    await st.scrollTo(st.page.scrollY + 80, 0.3);
    await st.run(8);
  },
  往下滚走一屏: async (st) => {
    await st.scrollTo(st.page.scrollY + 750, 0.6);
    await st.run(75);
  },
  滚走又滚回来: async (st) => {
    await st.scrollTo(750, 0.6);
    await st.run(3);
    await st.scrollTo(0, 0.6);
    await st.run(8);
  },
  一下跳到页尾: async (st) => {
    st.page.scrollTo(3000, subject(st).fw.nowMs());
    await st.run(10);
  },
  滚到贴着页头: async (st) => {
    await st.scrollTo(Math.max(0, subject(st).now().docY - 96), 0.5);
    await st.run(12);
  },
  滚到钻进页头后面: async (st) => {
    await st.scrollTo(Math.max(0, subject(st).now().docY - 30), 0.5);
    await st.run(12);
  },
  沉到底部条后面: async (st) => {
    st.page.footer = 60;
    const down = st.page.height - 30 - subject(st).now().y;
    for (const [k, b] of st.page.blocks) st.page.blocks.set(k, { ...b, rect: { ...b.rect, y: b.rect.y + down } });
    await st.run(12);
  },
  脚下那块收起来了: async (st) => {
    st.page.blocks.delete(standOn(st));
    await st.run(15);
  },
  脚下那块原地重建: async (st) => {
    const at = standOn(st);
    const b = st.page.blocks.get(at);
    st.page.blocks.delete(at);
    if (b) st.page.blocks.set(`again-${at}`, b);
    await st.run(8);
  },
  上面插进一段内容: async (st) => {
    for (const [k, b] of st.page.blocks) st.page.blocks.set(k, { ...b, rect: { ...b.rect, y: b.rect.y + 150 } });
    await st.run(8);
  },
  脚下那块变窄: async (st) => {
    const at = standOn(st);
    const b = st.page.blocks.get(at);
    if (b) st.page.blocks.set(at, { ...b, rect: { ...b.rect, width: b.rect.width * 0.45 } });
    await st.run(8);
  },
  改窗口大小: async (st) => {
    st.page.width *= 0.7;
    for (const [k, b] of st.page.blocks) st.page.blocks.set(k, { ...b, rect: { ...b.rect, x: b.rect.x * 0.5, width: b.rect.width * 0.75 } });
    await st.run(8);
  },
  它挡住了正文: async (st) => {
    const f = subject(st).now();
    st.page.bareText = [{ x: f.x - 60, y: f.docY - 50, width: 120, height: 22 }];
    await st.run(10);
  },
  被点一下: async (st) => {
    subject(st).touch({ type: 'tap', x: 0, y: 0 });
    await st.run(20);
  },
  被拎起来扔出去: async (st) => {
    const p = subject(st);
    const from = p.now();
    let x = from.x;
    p.touch({ type: 'grabStart', x, y: from.y - 30 });
    await st.run(0.8, () => {
      x += 6;
      p.touch({ type: 'dragMove', x, y: from.y - 200, dx: 6, dy: 0 });
    });
    p.touch({ type: 'throwRelease', x, y: from.y - 200, vx: 60, vy: 0 });
    await st.run(20);
  },
  同伴走到跟前: async (st) => {
    const { x, y } = subject(st).now();
    st.pets[PEER]?.command({ type: 'goToPoint', x, y });
    await st.run(20);
  },
  同伴在脚边演把戏: async (st) => {
    const { anchor } = subject(st).now();
    st.pets[PEER]?.command({ type: 'castSkill', origin: 'user', ...(anchor === null ? {} : { targetId: anchor }) });
    await st.run(20);
  },
  换了一页: async (st) => {
    st.page.routeEpoch++;
    await st.run(10);
  },
  被叫着说一句: async (st) => {
    subject(st).command({ type: 'say', textOrKey: 'hi', expression: 'happy' });
    await st.run(8);
  },
  旁边出现密码框: async (st) => {
    const { x, y } = subject(st).now();
    subject(st).fw.setSafety('avertGaze', [{ x: x - 80, y: y - 100, width: 160, height: 120 }]);
    await st.run(4);
    subject(st).fw.setSafety('normal');
    await st.run(8);
  },
  又点了一个把戏: async (st) => {
    const p = subject(st);
    const all = p.pet.getSkills?.() ?? [];
    const now = all.findIndex((s) => s.id === p.now().skill);
    // 接在后面的那个：几个把戏两两相接都轮得到
    const next = all[(now + 1) % Math.max(1, all.length)];
    if (next) p.command({ type: 'castSkill', skillId: next.id, origin: 'user' });
    await st.run(16);
  },
  说完又叫它过来: async (st) => {
    subject(st).command({ type: 'goToPoint', x: st.page.width * 0.6, y: st.page.height * 0.7 });
    await st.run(12);
  },
  站长发来提示: async (st) => {
    subject(st).command({ type: 'hostCue', cueId: 'cheer', targetId: null });
    await st.run(10);
  },
  弹出对话框又关掉: async (st) => {
    subject(st).fw.setSafety('yieldModal');
    await st.run(3);
    subject(st).fw.setSafety('normal');
    await st.run(6);
  },
};

/** 歪卡片的上沿两头差多少像素 */
const ASKEW_PX = 26;

/** 同一页，卡片都歪着放：一张左头高，一张右头高 */
function askew(phone: boolean): SimPage {
  const p = page(phone);
  for (const [id, b] of p.blocks) if (/^c\d/.test(id)) p.blocks.set(id, { ...b, rect: { ...b.rect, height: b.rect.height + ASKEW_PX }, lean: Number(id.slice(1)) % 2 === 1 ? ASKEW_PX : -ASKEW_PX });
  return p;
}

/** 访客把它放到第二张歪卡片靠低的那一头：它自己只认得出高的那一头，在这儿才看得出是照哪一份算的 */
const putLow: Step = async (st) => {
  await st.run(3);
  const p = subject(st);
  const r = st.page.rectOf('c1') ?? { x: 0, y: 0, width: 0 };
  const [x, y] = [r.x + r.width * 0.7, r.y + ASKEW_PX * 0.7 - 24];
  p.touch({ type: 'grabStart', x: p.now().x, y: p.now().y - 30 });
  await st.run(0.5, () => {
    p.touch({ type: 'dragMove', x, y, dx: 0, dy: 0 });
  });
  p.touch({ type: 'throwRelease', x, y, vx: 0, vy: 0 });
  await st.run(2);
  expect(p.now(), '前提：站在歪卡片上').toMatchObject({ stance: 'grounded', anchor: entityId('c1') });
};

/** 站在歪的上面时最容易出岔子的几件事：脚下的高度要跟着它的横坐标算，挪了、窄了、翻了页都不能算成最高的那一头 */
const ASKEW_EVENTS = ['轻轻滚一下', '往下滚走一屏', '滚走又滚回来', '滚到钻进页头后面', '沉到底部条后面', '脚下那块原地重建', '脚下那块变窄', '改窗口大小'] as const;

/** 演着把戏时最容易出岔子的几件事 */
const SKILL_EVENTS = ['轻轻滚一下', '往下滚走一屏', '滚走又滚回来', '脚下那块收起来了', '滚到贴着页头', '改窗口大小', '弹出对话框又关掉', '旁边出现密码框', '又点了一个把戏', '说完又叫它过来'] as const;

/**
 * 行为一致性：把宠物放到一张会滚动、会变的假网页上，在它做每件事的当口各出一次状况，
 * 整段记录都不能有说不通的举动（见 behaviourFaults），并核对几条“该怎样”的规矩：睡着的不挪地方，醒了就不马上再睡。
 */
export function describeBehaviourConformance(name: string, opts: BehaviourConformanceOptions): void {
  const on = async (run: (st: SimStage) => Promise<void>, o: { readonly phone?: boolean; readonly hour?: number; readonly page?: SimPage } = {}): Promise<void> => {
    await withSeededRandom(opts.seed ?? 3, async () => {
      const st = await createSimStage({ page: o.page ?? page(o.phone === true), pets: [opts.create, opts.peer ?? opts.create], localHour: o.hour ?? 14 });
      try {
        await run(st);
      } finally {
        st.dispose();
      }
    });
  };
  const sound = (st: SimStage): void => {
    for (const p of st.pets) {
      const faults = behaviourFaults(p.frames, opts.movingPoses ? { movingPoses: opts.movingPoses } : {}).map((f) => `${f.t.toFixed(1)}s ${f.rule}：${f.detail}`);
      if (faults.length > 0) expect.fail(`${p.pet.meta.id} 有说不通的举动：\n${faults.join('\n')}`);
    }
  };

  // 每条都在一帧一帧地演上几十秒到几分钟；机器忙的时候慢，不等于行为有错
  describe(`行为一致性：${name}`, { timeout: SLOW_MACHINE_MS }, () => {
    for (const [state, enter] of Object.entries(STATES)) {
      it.each(Object.keys(EVENTS))(`${state}，%s`, async (event) => {
        await on(async (st) => {
          await enter(st);
          await EVENTS[event]?.(st);
          sound(st);
        }, { phone: Object.keys(EVENTS).indexOf(event) % 3 === 1 });
      });
    }

    it.each(['被哄睡了', '站着'].flatMap((state) => ASKEW_EVENTS.map((e) => [state, e] as const)))('在歪着放的卡片上%s，%s', async (state, event) => {
      await on(async (st) => {
        await putLow(st);
        await STATES[state]?.(st);
        await EVENTS[event]?.(st);
        sound(st);
      }, { page: askew(false) });
    });

    if (opts.hides === false) {
      it('从不躲到卡片后面去', async () => {
        await on(async (st) => {
          expect(await hides(st, false)).toBe(false);
          sound(st);
        });
      });
    }

    it.for((opts.hides === false ? [] : ['正往卡片后面跳', '躲在卡片后面偷看']).flatMap((s) => Object.keys(EVENTS).map((e) => [s, e] as const)))('%s，%s', async ([state, event], { skip }) => {
      await on(async (st) => {
        const leaping = state === '正往卡片后面跳';
        if (!(await hides(st, leaping))) {
          // 正站在卡片上沿上的，原地蹲下去就躲好了，用不着跳
          if (!leaping) expect(opts.hides, '爱躲的，这么久都没躲').not.toBe(true);
          skip(leaping ? '它这回没有跳过去躲' : '它不爱躲');
        }
        await EVENTS[event]?.(st);
        await st.run(HIDE_OVER_SEC);
        sound(st);
      }, { phone: Object.keys(EVENTS).indexOf(event) % 3 === 1 });
    });

    const skills = (opts.create().getSkills?.() ?? []).map((s) => s.id);
    if (skills.length > 0) {
      it.for(skills.flatMap((s) => SKILL_EVENTS.map((e) => [s, e] as const)))('正在演 %s，%s', async ([skillId, event], { skip }) => {
        await on(async (st) => {
          await st.run(4);
          if (!subject(st).command({ type: 'castSkill', skillId, origin: 'user' })) skip('这张假网页上没有它能用的目标');
          await st.run(2.5);
          await EVENTS[event]?.(st);
          sound(st);
        });
      });
    }

    if (skills.length > 0) {
      it.each(skills)('正在演 %s，被哄去睡觉：收了把戏，找地方躺下', async (skillId) => {
        for (const after of [1, 4]) {
          await on(async (st) => {
            await st.run(4);
            subject(st).command({ type: 'castSkill', skillId, origin: 'user' });
            await st.run(after);
            subject(st).command({ type: 'rest', asleep: true });
            await st.run(20);
            expect(subject(st).now()).toMatchObject({ stance: 'sleeping', skill: null });
            sound(st);
          });
        }
      });
    }

    it('同伴正坐在去下面那块的路上，左右各来一回：谁也不从谁身上走过去', async () => {
      // 通栏的一条压在上面，下面左右各一块：往下去要穿过脚下这条，落下去的地方就在同伴脚边
      const app = new SimPage({ width: 1440, height: 900, header: 56, blocks: { top: { rect: { x: 80, y: 300, width: 1280, height: 60 } }, left: { rect: { x: 80, y: 620, width: 330, height: 160 } }, right: { rect: { x: 1030, y: 620, width: 330, height: 160 } } } });
      await on(async (st) => {
        await st.run(4);
        for (const [to, x, at] of [['left', 1200, 250], ['right', 240, 1190]] as const) {
          subject(st).command({ type: 'goToPoint', x, y: 300 });
          st.pets[PEER]?.command({ type: 'goToPoint', x: at, y: 300 });
          await st.run(7);
          subject(st).command({ type: 'goToPlatform', targetId: entityId(to) });
          await st.run(7);
        }
        sound(st);
      }, { page: app });
    });

    describe('睡着的', () => {
      // 把窗口下沿当地面的宠物也先请到一块内容上再睡：这里查的是床跟着页面走
      const asleep: Step = async (st) => {
        await st.run(3);
        const onCard = (): boolean => subject(st).now().stance === 'grounded' && [...st.page.blocks.keys()].some((id) => entityId(id) === subject(st).now().anchor);
        for (let i = 0; i < 40 && !onCard(); i++) {
          const card = [...st.page.blocks.keys()].filter((id) => /^c\d/.test(id))[2];
          if (i % 20 === 0 && card !== undefined) subject(st).command({ type: 'goToPlatform', targetId: entityId(card) });
          await st.run(1);
        }
        await STATES['被哄睡了']?.(st);
      };
      /** 从头到尾都睡着，而且还睡在那块内容上、没沿着它挪 */
      const sleptThrough = (st: SimStage, from: number, bed: EntityId | null): void => {
        const after = subject(st).frames.filter((f) => f.t >= from);
        expect(after.length).toBeGreaterThan(0);
        expect(after.filter((f) => f.stance !== 'sleeping').map((f) => [f.t, f.pose]), '一直睡着').toEqual([]);
        if (bed !== null) expect(new Set(after.map((f) => f.anchor)), '还是那张床').toEqual(new Set([bed]));
        sound(st);
      };

      it.each(['轻轻滚一下', '滚走又滚回来', '滚到贴着页头', '滚到钻进页头后面', '沉到底部条后面', '上面插进一段内容', '改窗口大小', '同伴走到跟前'])('%s：接着睡，不换地方', async (event) => {
        for (const phone of [false, true]) {
          await on(async (st) => {
            await asleep(st);
            const { t, anchor } = subject(st).now();
            await EVENTS[event]?.(st);
            sleptThrough(st, t, anchor);
          }, { phone });
        }
      });

      it('一小段一小段地读过去：床还在画面里，就一直睡在那儿', async () => {
        await on(async (st) => {
          await asleep(st);
          const { t, anchor, y } = subject(st).now();
          for (let i = 1; i <= 5; i++) {
            await st.scrollTo((i * (y - 90)) / 5, 0.25);
            await st.run(2);
          }
          sleptThrough(st, t, anchor);
        });
      });

      it.each([
        ['叫它过来', { type: 'goToPoint', x: 420, y: 430 }],
        ['叫它去另一块', { type: 'goToPlatform', targetId: entityId('c1') }],
        ['从菜单里叫醒它', { type: 'rest', asleep: false }],
        ['点名演一个', { type: 'castSkill', origin: 'user' }],
      ] as const)('睡着时%s：先睁开眼，再动身', async (_what, cmd) => {
        await on(async (st) => {
          await asleep(st);
          const { t, x, anchor } = subject(st).now();
          // 叫它去的地方离它躺的地方得有几步路
          if (cmd.type === 'goToPoint' && Math.abs(cmd.x - x) < 150) subject(st).command({ ...cmd, x: 860 });
          else if (cmd.type === 'goToPlatform' && cmd.targetId === anchor) subject(st).command({ ...cmd, targetId: entityId('c0') });
          else subject(st).command(cmd);
          await st.run(12);
          const start = subject(st).frames.filter((f) => f.t > t && f.t < t + 0.4);
          expect(start.filter((f) => f.stance !== 'grounded' || Math.abs(f.x - x) > 2).map((f) => `${f.pose} ${f.stance}`), '还没睁开眼就动了').toEqual([]);
          if (cmd.type !== 'rest' && cmd.type !== 'castSkill') expect(subject(st).frames.some((f) => f.t > t && Math.abs(f.x - x) > 40), '去了').toBe(true);
          sound(st);
        });
      });

      it('节点重建（框架重新渲染）：接着睡', async () => {
        await on(async (st) => {
          await asleep(st);
          const { t, docY } = subject(st).now();
          await EVENTS['脚下那块原地重建']?.(st);
          sleptThrough(st, t, null);
          expect(subject(st).now().docY).toBeCloseTo(docY, 0);
        });
      });

      it('睡在内层滚动区里：跟着那一区滚，不跳出来', async () => {
        const blocks: Record<string, SimBlock> = {};
        for (let i = 0; i < 12; i++) blocks[`c${String(i)}`] = { rect: { x: 340, y: 140 + i * 210, width: 680, height: 120 }, inside: 'main' };
        const app = new SimPage({ width: 1440, height: 900, header: 0, blocks, scrollers: { main: { rect: { x: 300, y: 60, width: 760, height: 780 }, scrollTop: 0 } } });
        await on(async (st) => {
          await asleep(st);
          const { t, anchor, y } = subject(st).now();
          expect(anchor, '前提：睡在滚动区里').not.toBeNull();
          for (let top = 0; top <= y - 160; top += 12) {
            await st.run(1 / 30, () => {
              st.page.scrollInner('main', top, subject(st).fw.nowMs());
            });
          }
          await st.run(5);
          sleptThrough(st, t, anchor);
        }, { page: app });
      });

      it('卡片贴着滚动区的边，窗口拉窄、右边展开一栏：还睡在那张卡片上', async () => {
        for (const width of [500, 760]) {
          const blocks: Record<string, SimBlock> = {};
          for (let i = 0; i < 6; i++) blocks[`c${String(i)}`] = { rect: { x: 260, y: 200 + i * 220, width, height: 120 }, inside: 'main' };
          const app = new SimPage({ width: 1020, height: 900, header: 0, blocks, scrollers: { main: { rect: { x: 260, y: 60, width: 760, height: 840 }, scrollTop: 0 } } });
          await on(async (st) => {
            await asleep(st);
            const { t, anchor } = subject(st).now();
            st.page.width = 780;
            st.page.scrollers.set('main', { rect: { x: 260, y: 60, width: 520, height: 840 }, scrollTop: 0 });
            for (const [k, b] of st.page.blocks) st.page.blocks.set(k, { ...b, rect: { ...b.rect, width: b.rect.width * 0.68 } });
            await st.run(5);
            sleptThrough(st, t, anchor);
            const f = subject(st).now();
            expect(f.ground && f.x > f.ground.x && f.x < f.ground.x + f.ground.width, '人在卡片上').toBe(true);
          }, { page: app });
        }
      });

      it('只露着一截的时候被点醒（大半藏在页头后面、沉在底边下面）：先在原地醒过来，再走开', async () => {
        for (const y of [30, 62, 75, 95, 895, 905, 915, 930]) {
          await on(async (st) => {
            await asleep(st);
            // 第三张卡片那么靠下才够得着底边：整页的内容往下挪
            const down = Math.max(0, y - subject(st).now().y);
            for (const [k, b] of st.page.blocks) st.page.blocks.set(k, { ...b, rect: { ...b.rect, y: b.rect.y + down } });
            await st.run(0.5);
            await st.scrollTo(Math.max(0, subject(st).now().docY - y), 0.5);
            await st.run(3);
            expect(subject(st).now().stance, `床面在 ${String(y)}：还睡着`).toBe('sleeping');
            const seen = subject(st).now().inView;
            const { t } = subject(st).now();
            subject(st).touch({ type: 'tap', x: 0, y: 0 });
            await st.run(10);
            const still = subject(st).frames.filter((f) => f.t > t && f.t < t + 0.4);
            if (seen) expect(still.filter((f) => f.stance === 'airborne').map((f) => f.y), `床面在 ${String(y)}：先醒再走`).toEqual([]);
            sound(st);
          });
        }
      });

      it('滚动区把床滚到了窗口底边下面、还露着头：点一下，不掉出画去', async () => {
        const blocks: Record<string, SimBlock> = {};
        for (let i = 0; i < 12; i++) blocks[`c${String(i)}`] = { rect: { x: 340, y: 140 + i * 210, width: 680, height: 120 }, inside: 'main' };
        const app = new SimPage({ width: 1440, height: 900, header: 0, blocks, scrollers: { main: { rect: { x: 300, y: 60, width: 760, height: 840 }, scrollTop: 1000 } } });
        await on(async (st) => {
          await asleep(st);
          const by = 909 - subject(st).now().y;
          for (let k = 1; k <= 20; k++) {
            await st.run(1 / 30, () => {
              st.page.scrollInner('main', 1000 - (by * k) / 20, subject(st).fw.nowMs());
            });
          }
          await st.run(3);
          expect(subject(st).now().stance).toBe('sleeping');
          const { t } = subject(st).now();
          subject(st).touch({ type: 'tap', x: 0, y: 0 });
          await st.run(8);
          expect(Math.max(...subject(st).frames.filter((f) => f.t > t).map((f) => f.y))).toBeLessThan(912);
          sound(st);
        }, { page: app });
      });

      it('睡在同一块上的两只，窗口拉窄又拉回来：窄的时候不叠在一起，宽回来各回原处', async () => {
        const wide = { x: 200, y: 400, width: 1000, height: 200 };
        const app = new SimPage({ width: 1440, height: 900, header: 56, blocks: { a: { rect: wide } } });
        await on(async (st) => {
          await st.run(6);
          st.pets[BODY]?.command({ type: 'goToPoint', x: 960, y: 400 });
          st.pets[PEER]?.command({ type: 'goToPoint', x: 1120, y: 400 });
          await st.run(8);
          for (const p of st.pets) p.command({ type: 'rest', asleep: true });
          await st.run(10);
          const was = st.pets.map((p) => p.now().x);
          expect(st.pets.map((p) => [p.now().stance, p.now().anchor]), '前提：睡在同一块上').toEqual(st.pets.map(() => ['sleeping', entityId('a')]));
          const drag = async (from: number, to: number): Promise<void> => {
            for (let k = 1; k <= 30; k++) {
              await st.run(1 / 30, () => {
                const width = from + ((to - from) * k) / 30;
                st.page.width = width + 440;
                st.page.blocks.set('a', { rect: { ...wide, width } });
              });
            }
            await st.run(2);
          };
          await drag(1000, 500);
          const [a, b] = st.pets.map((p) => p.now().x) as [number, number];
          expect(Math.abs(a - b), '窄的时候').toBeGreaterThan(50);
          await drag(500, 1000);
          st.pets.forEach((p, i) => expect(Math.abs(p.now().x - (was[i] ?? 0)), '宽回来').toBeLessThan(2));
          for (const p of st.pets) expect(p.now().stance).toBe('sleeping');
          sound(st);
        }, { page: app });
      });

      it.each(['站长发来提示', '说完又叫它过来', ...(skills.length > 0 ? ['又点了一个把戏'] : [])])('滚到画面外去了，%s：醒过来，回到画面里', async (event) => {
        await on(async (st) => {
          await asleep(st);
          await st.scrollTo(st.page.scrollY + 1300, 0.5);
          await st.run(2);
          expect(subject(st).now(), '前提：睡在画外').toMatchObject({ stance: 'sleeping', inView: false });
          await EVENTS[event]?.(st);
          expect(subject(st).now()).toMatchObject({ inView: true });
          expect(subject(st).now().stance).not.toBe('sleeping');
          sound(st);
        }, { hour: 23 });
      });

      it('睡在画外时点名演一个：回到画面里演给人看', async () => {
        for (const skillId of skills) {
          await on(async (st) => {
            await asleep(st);
            await st.scrollTo(st.page.scrollY + 1300, 0.5);
            await st.run(2);
            const { t } = subject(st).now();
            if (!subject(st).command({ type: 'castSkill', skillId, origin: 'user' })) return;
            await st.run(16);
            const shown = subject(st).frames.filter((f) => f.t > t && f.inView && f.skill === skillId && f.skillStage !== 'approach' && f.stance !== 'airborne');
            expect(shown.length / 30, `${skillId} 露面演了几秒`).toBeGreaterThan(0.5);
            sound(st);
          });
        }
      });

      it.each(['脚下那块收起来了', '被点一下', '被拎起来扔出去', '被叫着说一句'])('%s：先醒，醒了一分钟内不再睡', async (event) => {
        await on(async (st) => {
          await asleep(st);
          const { t } = subject(st).now();
          await EVENTS[event]?.(st);
          await st.run(45);
          const after = subject(st).frames.filter((f) => f.t > t + 0.7);
          expect(after.filter((f) => f.stance === 'sleeping').map((f) => f.t), '醒着').toEqual([]);
          sound(st);
        }, { hour: 23 });
      });
    });

    it.each(['轻轻滚一下', '往下滚走一屏', '滚走又滚回来', '滚到贴着页头', '滚到钻进页头后面'])('站着时只是滚了滚页面（%s）：不吓一跳', async (event) => {
      for (const phone of [false, true]) {
        await on(async (st) => {
          await st.run(6);
          const { t } = subject(st).now();
          await EVENTS[event]?.(st);
          // 演把戏时故意瞪大眼（舌头一滑、往后一仰）是演的，不是吓的
          for (const p of st.pets) expect(p.frames.filter((f) => f.t > t && f.expression === 'surprised' && (f.skill === null || f.skillStage === 'approach')).map((f) => f.t.toFixed(1)), p.pet.meta.id).toEqual([]);
        }, { phone });
      }
    });

    describe('站在内层滚动区里（聊天窗口、应用外壳）', () => {
      const STARTS = ['站着', '正走去别处', '演着把戏'] as const;
      const MOVES: Readonly<Record<string, ReadonlyArray<readonly [by: number, sec: number]>>> = { 轻轻滚一下: [[80, 0.3]], 滚走一屏: [[700, 0.6]], 滚走又滚回来: [[700, 0.5], [-700, 0.5]], 往回翻: [[-700, 0.6]], 一下跳到底: [[1600, 0]] };
      for (const [place, pane] of [['占满窗口', { x: 300, y: 60, width: 760, height: 840 }], ['在页面中间', { x: 300, y: 330, width: 760, height: 420 }]] as const) {
        for (const start of STARTS) {
          it.each(Object.keys(MOVES))(`滚动区${place}，${start}，%s：跟着台面走，不吓一跳、不悬在框边上、不一路掉下去`, async (move) => {
            const blocks: Record<string, SimBlock> = {};
            for (let i = 0; i < 16; i++) blocks[`c${String(i)}`] = { rect: { x: 340, y: pane.y + 60 + i * 210, width: 680, height: 120 }, inside: 'main' };
            const app = new SimPage({ width: 1440, height: 900, header: 0, blocks, scrollers: { main: { rect: pane, scrollTop: 840 } } });
            await on(async (st) => {
              await st.run(6);
              if (start === '正走去别处') subject(st).command({ type: 'goToPoint', x: 420, y: subject(st).now().y });
              else if (start === '演着把戏') subject(st).command({ type: 'castSkill', origin: 'user' });
              await st.run(start === '演着把戏' ? 1.5 : 0.4);
              const { t } = subject(st).now();
              for (const [by, sec] of MOVES[move] ?? []) {
                const from = st.page.scrollers.get('main')?.scrollTop ?? 0;
                const n = Math.max(1, Math.round(sec * 30));
                for (let k = 1; k <= n; k++) {
                  await st.run(1 / 30, () => {
                    st.page.scrollInner('main', from + (by * k) / n, subject(st).fw.nowMs());
                  });
                }
                await st.run(4);
              }
              await st.run(8);
              for (const p of st.pets) expect(p.frames.filter((f) => f.t > t && f.expression === 'surprised').map((f) => f.t.toFixed(1)), p.pet.meta.id).toEqual([]);
              sound(st);
            }, { page: app });
          });
        }
      }
    });

    it('站在窗口下沿上被叫去睡：两秒内就找地方躺下，不睁着眼干站着', async () => {
      const words = Array.from({ length: 30 }, (_, i) => ({ x: 300, y: 40 + i * 28, width: 840, height: 20 }));
      await on(async (st) => {
        await st.run(8);
        subject(st).command({ type: 'rest', asleep: true });
        await st.run(2);
        expect(subject(st).now().stance).toBe('sleeping');
        sound(st);
      }, { page: new SimPage({ width: 1440, height: 900, blocks: {}, bareText: words }) });
    });

    it.each([
      ['一整块', [{ x: 0, y: 44, width: 1280, height: 756 }], []],
      ['左右两块', [{ x: 0, y: 44, width: 640, height: 756 }, { x: 640, y: 44, width: 640, height: 756 }], []],
      ['上面半屏是字', [{ x: 0, y: 344, width: 1280, height: 456 }], Array.from({ length: 9 }, (_, i) => ({ x: 0, y: 56 + i * 32, width: 1280, height: 20 }))],
    ] as const)('整块画布的单屏应用（%s）：没有别处可站，就站在画布前面，不掉到窗口外面等着', async (_name, backdrops, bareText) => {
      await on(async (st) => {
        await st.run(40);
        for (const p of st.pets) {
          const later = p.frames.filter((f) => f.t > 5);
          expect(later.filter((f) => f.inView).length / later.length, p.pet.meta.id).toBeGreaterThan(0.9);
        }
        sound(st);
      }, { page: new SimPage({ width: 1280, height: 800, blocks: { bar: { rect: { x: 0, y: 0, width: 1280, height: 44 } } }, bareText, backdrops }) });
    });

    // 工具条底下的空地：窄的站不下，宽一点的只站得下一只，再宽的都站得下
    it.each([60, 80, 88, 96, 104, 120, 140, 240])('整块画布的单屏应用，左边一条 %s 像素宽的工具条：两只都在窗口里', async (width) => {
      await on(async (st) => {
        await st.run(40);
        for (const p of st.pets) {
          const later = p.frames.filter((f) => f.t > 5);
          expect(later.filter((f) => f.inView).length / later.length, p.pet.meta.id).toBeGreaterThan(0.9);
        }
        sound(st);
      }, { page: new SimPage({ width: 1280, height: 800, blocks: { bar: { rect: { x: 0, y: 0, width: 1280, height: 44 } } }, backdrops: [{ x: width, y: 44, width: 1280 - width, height: 756 }] }) });
    });

    it.each([['醒着', false], ['睡着', true]] as const)('整块画布前面站着（%s），画布上冒出一张只站得下一只的小卡片：谁也不走到窗口外面', async (_name, asleep) => {
      const app = new SimPage({ width: 1280, height: 800, blocks: { bar: { rect: { x: 0, y: 0, width: 1280, height: 44 } } }, backdrops: [{ x: 0, y: 44, width: 1280, height: 756 }] });
      await on(async (st) => {
        await st.run(8);
        if (asleep) for (const p of st.pets) p.command({ type: 'rest', asleep: true });
        await st.run(4);
        const t = subject(st).now().t;
        const was = st.pets.map((p) => p.now().stance);
        app.blocks.set('card', { rect: { x: 400, y: 500, width: 60, height: 60 } });
        await st.run(30);
        st.pets.forEach((p, i) => {
          const later = p.frames.filter((f) => f.t > t);
          expect(later.filter((f) => f.inView).length / later.length, p.pet.meta.id).toBeGreaterThan(0.95);
          if (asleep) {
            expect(was[i], p.pet.meta.id).toBe('sleeping');
            expect(later.filter((f) => f.stance !== 'sleeping').map((f) => f.t.toFixed(1)), p.pet.meta.id).toEqual([]);
          }
        });
        sound(st);
      }, { page: app });
    });

    it('单屏的图表下面有卡片、卡片下面还有空地：站着时不挡图表，不管它占窗口多大', async () => {
      const chart = { x: 60, y: 12, width: 1240, height: 420 };
      const card = (x: number): { rect: { x: number; y: number; width: number; height: number } } => ({ rect: { x, y: 440, width: 390, height: 60 } });
      await on(async (st) => {
        await st.run(40);
        for (const p of st.pets) {
          const standing = p.frames.filter((f, i, all) => f.t > 5 && f.stance === 'grounded' && f.skill === null && all[i - 1]?.x === f.x);
          expect(standing.length, p.pet.meta.id).toBeGreaterThan(0);
          expect(standing.filter((f) => f.y > chart.y && f.y - 40 < chart.y + chart.height && f.x > chart.x && f.x < chart.x + chart.width).map((f) => f.t.toFixed(1)), p.pet.meta.id).toEqual([]);
        }
        sound(st);
      }, { page: new SimPage({ width: 1366, height: 600, blocks: { a: card(60), b: card(485), c: card(910) }, backdrops: [chart] }) });
    });

    it('站着时改窗口大小：还站在原来那块上，不掉下去、不另找地方', async () => {
      await on(async (st) => {
        await st.run(6);
        for (let i = 0; i < 20 && subject(st).now().stance !== 'grounded'; i++) await st.run(1);
        const { t, anchor } = subject(st).now();
        await EVENTS['改窗口大小']?.(st);
        // 本来就要去爬窗口侧边的，照爬
        const soon: SimFrame[] = subject(st).frames.filter((f) => f.t >= t && f.t < t + 2 && f.stance !== 'climbing');
        expect(new Set(soon.map((f) => f.anchor))).toEqual(new Set([anchor]));
      });
    });

    it.each([
      ['白天，电脑上', { hour: 14 }],
      ['白天，手机上', { hour: 10, phone: true }],
      ['夜里，电脑上', { hour: 23 }],
      ['夜里，手机上', { hour: 2, phone: true }],
    ] as const)('有人在看网页，时不时滚一下，偶尔点它一下（%s，五分钟）', async (_when, where) => {
      const reader = seededRandom((opts.seed ?? 3) + 999);
      await on(async (st) => {
        while (st.timeSec() < 300) {
          await st.run(2 + reader() * reader() * 40);
          const r = reader();
          const by = r < 0.6 ? 80 + reader() * 250 : r < 0.85 ? 500 + reader() * 500 : -300 - reader() * 600;
          const to = Math.max(0, st.page.scrollY + by);
          await st.scrollTo(to > 3300 ? 0 : to, 0.2 + reader() * 0.5);
          if (reader() < 0.15) st.pets[reader() < 0.5 ? BODY : PEER]?.touch({ type: 'tap', x: 0, y: 0 });
        }
        sound(st);
      }, where);
    });

    it('累了打盹时被点醒：接下来一分多钟不再闭眼', async () => {
      await on(async (st) => {
        await st.run(4);
        // 从别的标签页过来，体力只剩四成：歇一会儿就会打盹
        subject(st).command({ type: 'roamEnter', handoff: HALF_TIRED });
        for (let i = 0; i < 240 && subject(st).now().stance !== 'sleeping'; i++) await st.run(1);
        // 换到边上进来的那一下是主人安排的，从打盹算起
        subject(st).frames.length = 0;
        await st.run(0.5);
        subject(st).touch({ type: 'tap', x: 0, y: 0 });
        const { t } = subject(st).now();
        await st.run(100);
        expect(subject(st).frames.filter((f) => f.t > t + 0.5 && f.stance === 'sleeping').map((f) => f.t)).toEqual([]);
        sound(st);
      }, { hour: 15 });
    });

    it('系统开了“减少动态效果”：白天睁着眼歇着，跟着人走；夜里躺下睡，床滚走也不换地方', async () => {
      for (const hour of [14, 23]) {
        await on(async (st) => {
          for (const p of st.pets) {
            p.fw.setViewport({ reducedMotion: true });
            p.fw.setSafety('quiet');
          }
          await st.run(40);
          await st.scrollTo(700, 0.6);
          await st.run(20);
          await st.scrollTo(1300, 0.6);
          await st.run(20);
          for (const p of st.pets) {
            const still = p.frames.filter((f) => f.t > 5 && f.stance === 'grounded' && f.expression === 'sleepy');
            expect(still.length / 30, `${p.pet.meta.id} 睁着眼（醒来伸懒腰那几秒不算）`).toBeLessThan(5);
            expect(p.frames.filter((f) => f.said === 'line.sleep').length).toBeLessThanOrEqual(2);
          }
          sound(st);
        }, { hour });
      }
    });

    it('半夜没人理：自己睡下，一觉到底，不在睡梦里挪窝', async () => {
      await on(async (st) => {
        await st.run(150, (t) => {
          if (t > 60 && t < 64) st.page.scrollTo((t - 60) * 40, subject(st).fw.nowMs());
        });
        sound(st);
      }, { hour: 2 });
    });
  });
}
