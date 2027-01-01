import type { PetModule } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { entityId } from '../ids.js';
import { SimPage, createSimStage, type SimFrame, type SimStage } from '../page-sim.js';
import { motionFaults, type MotionFault, type MotionFrame, type MotionRules } from '../smoothness.js';
import { withSeededRandom } from './util.js';

/** 一处记在案的老毛病：眼下还改不掉，但不许更厉害，也不许出现在别的地方 */
export interface KnownMotionFault {
  readonly rule: MotionFault['rule'];
  /** 哪一块：整只（whole）、手脚身子合在一起（body）、一块一块的（limb）、飘带这类软的（loose），或者手里的工具（prop） */
  readonly part: 'whole' | 'body' | 'limb' | 'loose' | 'prop';
  /** 出在哪些姿势上（对着“前一帧 > 这一帧”找），不写就是哪儿都有。几条都对得上时，算在前面那条头上 */
  readonly pose?: RegExp;
  /** 最厉害到多少。同一个毛病赶在一帧的哪一刻，量出来就不一样：按它最厉害能到多少写，不按这一回碰巧是多少 */
  readonly upTo: number;
  /** 是怎么回事，给以后来修的人看 */
  readonly why: string;
  /** 碰巧才出得来：这一趟没见着，不等于修好了 */
  readonly rare?: boolean;
}

export interface MotionConformanceOptions extends Omit<MotionRules, 'loose'> {
  readonly create: () => PetModule;
  /** 身上哪些是软的、自己会飘（对着 DrawnPart.key 找）：单独算，不和手脚混在一起 */
  readonly loose?: RegExp;
  readonly known?: ReadonlyArray<KnownMotionFault>;
  /** 随机种子：想多查几种巧合时换几个数各跑一遍 */
  readonly seed?: number;
}

/** 屏幕一秒刷这么多次，一帧一帧都要看 */
const FPS = 60;
const SLOW_MACHINE_MS = 60_000;
/** 量出来的还不到上限的这么多，就是修好了一些 */
const HALF_FIXED = 0.5;

/** 两张并排的卡片、一张在下面的，上面那张里有标题和按钮：把戏才有东西可用 */
function page(cue: string | null): SimPage {
  return new SimPage({
    width: 1366,
    height: 860,
    header: 64,
    blocks: {
      c0: { rect: { x: 80, y: 330, width: 700, height: 150 }, over: { hostCue: cue, perch: 'preferred' } },
      c1: { rect: { x: 700, y: 600, width: 500, height: 120 } },
      c2: { rect: { x: 60, y: 620, width: 420, height: 120 } },
      h0: { rect: { x: 110, y: 350, width: 260, height: 34 }, over: { semantic: 'heading' } },
      b0: { rect: { x: 560, y: 400, width: 110, height: 36 }, over: { semantic: 'control', material: 'control' } },
    },
  });
}

type Scene = (st: SimStage) => Promise<void>;

function subject(st: SimStage): SimStage['pets'][number] {
  const [p] = st.pets;
  if (!p) throw new Error('没有宠物');
  return p;
}

const tap = (st: SimStage): void => {
  subject(st).touch({ type: 'tap', x: 0, y: 0 });
};

/** 拎起来挪开一点再松手。手是慢慢挪的：测的是它，不是手 */
async function carry(st: SimStage, vx: number, vy: number): Promise<void> {
  const p = subject(st);
  const from = p.now();
  const MOVE_SEC = 0.8;
  let [x, y, t] = [from.x, from.y - 30, 0];
  p.touch({ type: 'grabStart', x, y });
  await st.run(MOVE_SEC + 0.1, (_, dt) => {
    t = Math.min(1, t + dt / MOVE_SEC);
    const e = t * t * (3 - 2 * t);
    const [nx, ny] = [from.x + 140 * e, from.y - 30 - 130 * e];
    p.touch({ type: 'dragMove', x: nx, y: ny, dx: nx - x, dy: ny - y });
    [x, y] = [nx, ny];
  });
  p.touch({ type: 'throwRelease', x, y, vx, vy });
}

const SCENES: Readonly<Record<string, Scene>> = {
  自己待着: (st) => st.run(90),
  夜里自己待着: (st) => st.run(60),
  连着被点: async (st) => {
    await st.run(8);
    for (const wait of [0.4, 2.5, 1, 6, 0.3, 8]) {
      tap(st);
      await st.run(wait);
    }
  },
  被摸: async (st) => {
    await st.run(8);
    for (let i = 0; i < 20; i++) {
      subject(st).touch({ type: 'pet', intensity: 1, x: 0, y: 0 });
      await st.run(0.15);
    }
    await st.run(8);
  },
  被拎起来放下: async (st) => {
    await st.run(8);
    await carry(st, 0, 0);
    await st.run(10);
  },
  被抛出去: async (st) => {
    await st.run(8);
    await carry(st, 500, -300);
    await st.run(14);
  },
  被甩出窗口: async (st) => {
    await st.run(8);
    await carry(st, 1400, -500);
    await st.run(18);
  },
  被哄睡又被吵醒: async (st) => {
    await st.run(6);
    subject(st).command({ type: 'rest', asleep: true });
    await st.run(20);
    tap(st);
    await st.run(8);
  },
  走来走去: async (st) => {
    await st.run(6);
    for (const x of [500, 200, 600, 560]) {
      subject(st).command({ type: 'goToPoint', x, y: 330 });
      await st.run(5);
    }
  },
  慢慢走: async (st) => {
    await st.run(6);
    // 远处是跑着去的。先跑到卡片的一头，再叫它回中间：这点路它走着
    for (const x of [740, 120]) {
      subject(st).command({ type: 'goToPoint', x, y: 330 });
      await st.run(4);
      subject(st).command({ type: 'goToPlatform', targetId: entityId('c0') });
      await st.run(7);
    }
    expect(subject(st).frames.filter((f) => f.pose === 'walk').length / FPS, '前提：真的走了几步（秒）').toBeGreaterThan(3);
  },
  去别的卡片: async (st) => {
    await st.run(6);
    for (const id of ['c1', 'c2', 'c0']) {
      subject(st).command({ type: 'goToPlatform', targetId: entityId(id) });
      await st.run(10);
    }
  },
  走到一半被点: async (st) => {
    await st.run(6);
    for (const x of [500, 200, 600]) {
      subject(st).command({ type: 'goToPoint', x, y: 330 });
      await st.run(1.2);
      tap(st);
      await st.run(5);
    }
  },
  从窗口边探头亮相: (st) => st.run(8),
  旁边出现密码框: async (st) => {
    await st.run(8);
    const { x, y } = subject(st).now();
    subject(st).fw.setSafety('avertGaze', [{ x: x - 80, y: y - 100, width: 160, height: 120 }]);
    await st.run(4);
    subject(st).fw.setSafety('normal');
    await st.run(6);
  },
};

/** 看得见：整只出了窗口、钻到页头后面的不算 */
const unseen = (f: SimFrame, heightPx: number): boolean => !f.inView || f.y - heightPx / 2 > 860;

function motionOf(frames: ReadonlyArray<SimFrame>, heightPx: number): MotionFrame[] {
  const onFoot = (f: SimFrame | undefined): boolean => f?.stance === 'grounded' || f?.stance === 'sleeping';
  return frames.map((f, i) => ({
    t: f.t,
    x: f.x,
    y: f.y,
    parts: f.drawn ?? [],
    pose: f.pose,
    air: !onFoot(f) || !onFoot(frames[i - 1]),
    held: f.stance === 'dragged',
    unseen: unseen(f, heightPx),
  }));
}

/** 手里的工具、舌头：跟着手走，也会自己伸出去，只看有没有哪一帧画到别处去了 */
const propFaults = (frames: ReadonlyArray<SimFrame>, rules: MotionRules): MotionFault[] =>
  motionFaults(frames.map((f) => ({ t: f.t, x: f.x, y: f.y, parts: f.front ?? [], pose: f.pose, held: true, unseen: (f.front ?? []).length === 0 })), rules).filter((f) => f.rule === 'flash');

/**
 * 动作一致性：让宠物把平常的事一帧一帧做一遍，量画出来的身子，不能一下子跳开、闪一下、一下子停住（见 motionFaults）。
 * 眼下还改不掉的写进 known：不许更厉害；改好了这里会提醒把它从单子上划掉。
 * 像素画一格画面本来就停好几帧，停没停住（freeze、stall）量不出来，不查。
 * 量不到的还有：胳膊短，一帧里从下甩到上、然后停在那儿，轮廓也只挪了两成多身高，跟停下脚步那一下差不多大；没演到的姿势
 */
export function describeMotionConformance(name: string, opts: MotionConformanceOptions): void {
  const { create, known = [], seed = 3, ...rules } = opts;
  const { heightPx, loose } = rules;
  /** 记在案的每一条，这一趟里最厉害到了多少 */
  const worst = new Map<KnownMotionFault, number>();
  let [played, softs] = [0, 0];
  const skills = (create().getSkills?.() ?? []).map((s) => s.id);
  const scenes: (readonly [string, Scene])[] = [
    ...Object.entries(SCENES),
    ...skills.map((skillId): readonly [string, Scene] => [`演 ${skillId}`, async (st) => {
      await st.run(6);
      expect(subject(st).command({ type: 'castSkill', skillId, origin: 'user' }), '前提：这张假网页上有它能用的目标').toBe(true);
      await st.run(20);
    }]),
  ];
  /** 记在案、又没更厉害的是 null；别的写成一行，照着找得到是哪一帧、哪一块 */
  const judge = (f: MotionFault, prop: boolean): string | null => {
    const part = prop ? 'prop' : f.part === 'whole' || f.part === 'body' ? f.part : loose?.test(f.part) === true ? 'loose' : 'limb';
    const old = known.find((k) => k.rule === f.rule && k.part === part && (k.pose?.test(f.pose) ?? true));
    if (old) worst.set(old, Math.max(worst.get(old) ?? 0, f.by));
    if (old && f.by <= old.upTo) return null;
    const where = f.at ? `，在脚的 (${f.at.map((v) => v.toFixed(0)).join(', ')})` : '';
    return `第 ${String(f.frame)} 帧 ${f.t.toFixed(2)}s ${f.rule} ${f.by.toFixed(2)} ${f.part}${where}：${f.pose}${old ? `（记在案的上限 ${String(old.upTo)}：${old.why}）` : ''}`;
  };

  describe(`动作一致性：${name}（种子 ${String(seed)}）`, { timeout: SLOW_MACHINE_MS }, () => {
    it.each(scenes)('%s，一下都不跳', async (scene, play) => {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: page(scene === '从窗口边探头亮相' ? 'peek' : null), pets: [create], fps: FPS, drawn: true, localHour: scene === '夜里自己待着' ? 2 : 14 });
        try {
          await play(st);
          const { frames } = subject(st);
          expect(frames.some((f) => (f.drawn ?? []).length > 0), '前提：画出来了').toBe(true);
          softs += frames.filter((f) => f.drawn?.some((p) => loose?.test(p.key) === true)).length;
          const fresh = [...motionFaults(motionOf(frames, heightPx), rules).map((f) => judge(f, false)), ...propFaults(frames, rules).map((f) => judge(f, true))].filter((l) => l !== null);
          played++;
          if (fresh.length > 0) expect.fail(`动得不顺：\n${fresh.join('\n')}`);
        } finally {
          st.dispose();
        }
      });
    });

    it('记在案的老毛病都还在、还那么厉害：修好了要划掉，修好一半要把上限降下来', ({ skip }) => {
      if (played < scenes.length) skip('有几段没跑，或者没过');
      if (loose) expect(softs, '前提：loose 对得上画出来的东西（颜色或者点数改过，这里也要跟着改）').toBeGreaterThan(0);
      expect(known.filter((k) => k.rare !== true && (worst.get(k) ?? 0) < k.upTo * HALF_FIXED).map((k) => `${k.why}：上限 ${String(k.upTo)}，这一趟最多 ${(worst.get(k) ?? 0).toFixed(2)}`)).toEqual([]);
    });
  });
}
