import type { EffectTier, EntityId, LocomotionSnapshot, PageSnapshot, PetPeerInfo, Rect2D, SkillDefinition } from '@pawge/contracts';
import {
  createFakeSkillContext,
  type FakeSkillContext,
  type FakeWorld,
  createFakeWorld,
  createSnapshot,
  defaultPlatforms,
  entityId,
  describePetModuleConformance,
  describeSkillConformance,
  drivePet,
  drivePetAsync,
  withSeededRandom,
  platform,
} from '@pawge/testkit';
import { allowedTierFor } from '@pawge/kit-skills';
import { DOM_EFFECTS_POLICIES } from '@pawge/vocab';
import { Canvas2DPipeline } from '@pawge/kit-render-2d';
import { describe, expect, it } from 'vitest';
import {
  BOOKMARK_CHARACTER,
  BOOKMARK_LOCALES,
  BOOKMARK_META,
  BOOKMARK_PERSONALITY,
  BOOKMARK_POSE_STYLE,
  BOOKMARK_PRIVATE_EXPRESSIONS,
  BOOKMARK_PRIVATE_POSES,
  createBookmark,
  createBookmarkStyle,
  createBookmarkPipeline,
  createBookmarkSkills,
} from '../src/index.js';

const character = BOOKMARK_CHARACTER;

const LOCO: LocomotionSnapshot = {
  x: 300, y: 800, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0,
  anchorPlatformId: null, scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

describePetModuleConformance('bookmark', { create: createBookmark, character });
for (const skill of createBookmarkSkills()) {
  describeSkillConformance(`bookmark ${skill.meta.id}`, { create: () => createBookmarkSkills().find((s) => s.meta.id === skill.meta.id) ?? skill });
}

/** Line table: key → [first Chinese line, first English line] (the voice of the behaviour redesign) */
const LINES: Readonly<Record<string, readonly [string, string]>> = {
  'line.hello.first': ['你好，这页由我来夹着', "Hi! I'll keep your place on this page."],
  'line.hello.again': ['你的位置，我还夹着呢', 'Your place is still marked.'],
  'line.hint.first': ['想看我的本事？右键点我。', 'Want to see my tricks? Right-click me.'],
  'line.hint.firstTouch': ['想看我的本事？长按我。', 'Want to see my tricks? Press and hold me.'],
  'line.petted': ['嘿嘿，纸边要被你摸皱啦', "Hehe, you'll crease my edges."],
  'line.poked.annoyed': ['在读呢，别闹', 'Reading here. Shh.'],
  'line.thrown.dizzy': ['页码全乱了……', 'My page numbers are all mixed up...'],
  'line.wake': ['唔，读到哪儿了？', 'Mm... where were we?'],
  'line.sleep': ['这页先夹着，我眯一会儿', 'Holding this page. Quick nap.'],
  'line.skill.noTarget': ['这儿没有能{verb}的地方', 'Nothing here I can {verb}.'],
  'line.skill.wait': ['稍等，上一页还没理好', 'One moment, still tidying the last page.'],
  'line.skill.interrupted': ['等等，还差最后一下', 'Wait, I was nearly done!'],
  'line.peer.greet': ['你也在读这页？', 'Reading this page too?'],
  'line.route.new': ['这页写了什么？', "What's on this page?"],
  'line.roam.leave': ['我去隔壁那页看看', "I'll check the next page."],
  'line.privacy.cover': ['我不看，我不看', "I'm not looking, I promise."],
};

/** The six skills: name, call, verbs, top tier and trigger */
const SKILLS: ReadonlyArray<{ id: string; name: readonly [string, string]; call: readonly [string, string]; verbs: string[]; maxTier: EffectTier; trigger: string }> = [
  { id: 'stamp', name: ['读完盖章', 'Read Stamp'], call: ['啪！已读', 'There. Marked as read.'], verbs: ['mark'], maxTier: 'overlay', trigger: 'both' },
  { id: 'fold-corner', name: ['折个书签角', 'Dog-ear'], call: ['折个角，记着这儿', 'One small fold, to mark the spot.'], verbs: ['fold', 'mark'], maxTier: 'composite', trigger: 'both' },
  { id: 'highlight', name: ['荧光划线', 'Highlighter'], call: ['好，这行替你划上', 'Right. Marking this line for you.'], verbs: ['mark'], maxTier: 'overlay', trigger: 'both' },
  { id: 'magnifier', name: ['放大镜', 'Magnifier'], call: ['拿镜子来，慢慢看', 'Glass out. No rushing.'], verbs: ['lens'], maxTier: 'proxy', trigger: 'both' },
  { id: 'paper-plane', name: ['纸飞机', 'Paper Plane'], call: ['起飞！', 'Takeoff!'], verbs: [], maxTier: 'overlay', trigger: 'both' },
  { id: 'page-flip', name: ['翻页', 'Page Turn'], call: ['翻过来了！', 'There, turned over!'], verbs: [], maxTier: 'overlay', trigger: 'both' },
];

describe('书签精灵角色档案', () => {
  it('性格、作息与体型', () => {
    expect(BOOKMARK_PERSONALITY).toEqual({ curious: 0.55, playful: 0.45, studious: 0.95, social: 0.6, shy: 0.35 });
    expect(character.heightPx).toBe(72);
    expect(BOOKMARK_META.renderMode).toBe(character.variants.find((v) => v.id === character.defaultVariant)?.renderMode);
    expect(character.defaultVariant).toBe('paper');
  });

  it('私有姿态都有回退目标；随机出现的私有姿态经 poseStyle', () => {
    for (const pose of BOOKMARK_PRIVATE_POSES) expect(character.fallback[pose], pose).toBeDefined();
    for (const pose of ['x-standInCard', 'x-adjustClip', 'x-pageTurn']) expect(Object.values(BOOKMARK_POSE_STYLE).flat().map(([p]) => p)).toContain(pose);
    for (const expr of BOOKMARK_PRIVATE_EXPRESSIONS) expect(character.fallback[expr]).toBeDefined();
  });

  it('睡觉、醒来、歇脚按所在的地方选姿态：卡片上、窗口下沿上插进去睡、醒来弹出；歇脚时卡片上插着站、窗口下沿上坐着', () => {
    const snap = createSnapshot();
    const card = snap.platforms.find((p) => p.id === entityId('card-a'));
    expect(card).toBeDefined();
    if (!card) return;
    const onCard = { snapshot: snap, loco: { ...LOCO, x: card.rect.x + 100, y: card.rect.y, anchorPlatformId: card.id } };
    const onGround = { snapshot: snap, loco: { ...LOCO, anchorPlatformId: entityId('ground') } };
    const style = createBookmarkStyle();
    expect(style('sleep', onCard)).toBe('x-sleepInCard');
    expect(style('stretch', onCard)).toBe('x-wake');
    expect(style('stretch', onCard)).toBeNull();
    expect(style('lie', onCard)).toBe('x-standInCard');
    expect(style('sleep', onGround)).toBe('x-sleepInCard');
    expect(style('stretch', onGround)).toBe('x-wake');
    expect(style('stretch', onGround)).toBeNull();
    expect(style('lie', onGround)).toBe('sit');
    expect(style('sit', onGround)).toBe('sit');
  });

  it('一条细线上：空着才坐在线上睡；旁边挨着字就插进线后面睡，不歪过去压着字，醒来照样弹出来', () => {
    const base = createSnapshot();
    const proto = base.platforms[0];
    if (!proto) throw new Error('no platform');
    const line = { ...proto, id: entityId('line'), semantic: 'media' as const, framed: true, rect: { x: 100, y: 500, width: 400, height: 1 } };
    const words = { ...proto, id: entityId('words'), rect: { x: 330, y: 470, width: 120, height: 20 }, semantic: 'text' as const, framed: false };
    const at = (platforms: typeof base.platforms, on: typeof proto): Parameters<ReturnType<typeof createBookmarkStyle>>[1] => ({
      snapshot: { ...base, platforms, bareText: [] },
      loco: { ...LOCO, x: 300, y: on.rect.y, anchorPlatformId: on.id },
    });
    const style = createBookmarkStyle();
    expect(style('sleep', at([line], line))).toBe('x-curlSleep');
    expect(style('stretch', at([line], line))).toBeNull();
    expect(style('sleep', at([line, words], line))).toBe('x-sleepInCard');
    expect(style('stretch', at([line, words], line))).toBe('x-wake');
  });

  it('词典：中英键集合一致；每条台词至少两条变体；首条与蓝图台词表一致', () => {
    const zh = BOOKMARK_LOCALES['zh'] ?? {};
    const en = BOOKMARK_LOCALES['en'] ?? {};
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const [key, [z, e]] of Object.entries(LINES)) {
      expect(zh[key], key).toBe(z);
      expect(en[key], key).toBe(e);
    }
    const lineKeys = Object.keys(zh).filter((k) => (k.startsWith('line.') || k.endsWith('.call')) && !k.includes('#'));
    for (const k of lineKeys) {
      expect(zh[`${k}#2`], `${k} 缺少第二条变体`).toBeDefined();
      // 插值参数两种语言一致
      const params = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
      expect(params(zh[k] ?? ''), k).toEqual(params(en[k] ?? ''));
    }
  });

  it('六个技能：id、名称、喊名、动词、最高等级与触发方式；招牌技能是读完盖章', () => {
    const skills = createBookmarkSkills();
    expect(skills.map((s) => s.meta.id)).toEqual(SKILLS.map((s) => s.id));
    for (const spec of SKILLS) {
      const s = skills.find((x) => x.meta.id === spec.id);
      expect(s).toBeDefined();
      if (!s) continue;
      expect([...s.verbs]).toEqual(spec.verbs);
      expect(s.meta.maxTier).toBe(spec.maxTier);
      expect(s.meta.trigger).toBe(spec.trigger);
      expect(s.meta.nameKey).toBe(`skill.${spec.id}.name`);
      expect(BOOKMARK_LOCALES['zh']?.[`skill.${spec.id}.name`]).toBe(spec.name[0]);
      expect(BOOKMARK_LOCALES['en']?.[`skill.${spec.id}.name`]).toBe(spec.name[1]);
      expect(BOOKMARK_LOCALES['zh']?.[`skill.${spec.id}.call`]).toBe(spec.call[0]);
      expect(BOOKMARK_LOCALES['en']?.[`skill.${spec.id}.call`]).toBe(spec.call[1]);
    }
    expect(skills.filter((s) => s.meta.signature === true).map((s) => s.meta.id)).toEqual(['stamp']);
  });

  it('纸片造型走 Canvas 2D 管线', () => {
    expect(createBookmarkPipeline('paper')).toBeInstanceOf(Canvas2DPipeline);
  });
});

describe('六个技能在四档 domEffects 策略下都完整表演', () => {
  const snap = createSnapshot();
  const NORMAL = { mode: 'normal', avoidRects: [], allowSkills: true, allowDomEffects: true } as const;
  for (const skill of createBookmarkSkills()) {
    for (const policy of DOM_EFFECTS_POLICIES) {
      it(`${skill.meta.id} · domEffects ${policy}：走完四个阶段、喊出起手台词、摆出姿态，结束零残留`, async () => {
        const s = createBookmarkSkills().find((x) => x.meta.id === skill.meta.id) ?? skill;
        const fw = createFakeWorld({ snapshot: snap });
        fw.sandbox.setPolicy(policy);
        const target = s.scoreSuitability(snap, createFakeSkillContext(fw).ctx.locomotion.getState()).targetId;
        if (s.verbs.length > 0 || s.meta.userTargeting === true) expect(target, '默认快照里应能找到目标').not.toBeNull();
        const platform = snap.platforms.find((p) => p.id === target) ?? null;
        const tier: EffectTier = allowedTierFor({ maxTier: s.meta.maxTier, policy, reducedMotion: false, safety: NORMAL, verbs: s.verbs, platform });
        const fc = createFakeSkillContext(fw, { allowedTier: tier, targetPlatformId: target, origin: 'user' });
        const st = { done: false };
        const p = s.execute(fc.ctx).finally(() => {
          st.done = true;
        });
        for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
        await p;
        expect(st.done).toBe(true);
        expect(fc.stages).toEqual(['approach', 'windup', 'sustain', 'resolve']);
        expect(fc.poses.length).toBeGreaterThanOrEqual(3);
        expect(fw.bubbles.some((b) => b !== 'hide' && b.key === `skill.${s.meta.id}.call`)).toBe(true);
        expect(fw.sandbox.activeLeaseCount).toBe(0);
        expect(fc.liveLayers.size).toBe(0);
        if (policy === 'off' || policy === 'overlay-only') expect(fw.sandbox.leases.length, '只允许覆盖层时不签发 DOM 租约').toBe(0);
        // 划线与盖章在任何策略下都留下 T0 覆盖层印记
        if (s.meta.id === 'highlight' || s.meta.id === 'stamp') expect(fc.decals.length).toBeGreaterThan(0);
      });
    }
  }
});

it('划线：先走到那一行中间站定，再抬手划；划的时候脚不动', async () => {
  const para = platform('para', { x: 240, y: 300, width: 800, height: 80 }, { semantic: 'text' });
  const snap = createSnapshot({ platforms: [para] });
  const fw = createFakeWorld({ snapshot: snap });
  const s = createBookmarkSkills().find((x) => x.meta.id === 'highlight');
  if (!s) throw new Error('highlight');
  Object.assign(fw.world.domSandbox, { textLines: () => [{ x: 240, y: 310, width: 800, height: 24 }] });
  const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: entityId('para'), origin: 'user' });
  const moves: string[] = [];
  const go = fc.ctx.locomotion.moveToPoint.bind(fc.ctx.locomotion);
  Object.assign(fc.ctx.locomotion, {
    navigateToPlatform: () => false,
    getState: ((get) => () => ({ ...get(), y: 400 }))(fc.ctx.locomotion.getState.bind(fc.ctx.locomotion)),
    moveToPoint: (x: number) => {
      moves.push(`${fc.stages.at(-1) ?? '-'} ${x.toFixed(0)}`);
      return go(x);
    },
  });
  const st = { done: false };
  const p = s.execute(fc.ctx).finally(() => {
    st.done = true;
  });
  for (let t = 0; t < 20 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
  await p;
  expect(fc.stages).toEqual(['approach', 'windup', 'sustain', 'resolve']);
  expect(moves).toEqual(['approach 640']);
});

describe('划线和放大镜不在没有它的地方自己冒出来', () => {
  for (const [id, why] of [['highlight', 'auto'], ['magnifier', 'auto'], ['highlight', 'away'], ['magnifier', 'away']] as const) {
    it(`${id}：${why === 'auto' ? '它自己想演、走不到跟前（没有路、被滚走）就不画' : '访客点的，可它人在画外、进不来，也不画'}`, async () => {
      const snap = createSnapshot();
      const fw = createFakeWorld({ snapshot: snap });
      const s = createBookmarkSkills().find((x) => x.meta.id === id);
      expect(s).toBeDefined();
      if (!s) return;
      const target = s.scoreSuitability(snap, createFakeSkillContext(fw).ctx.locomotion.getState()).targetId;
      expect(target).not.toBeNull();
      const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: target, origin: why === 'auto' ? 'auto' : 'user' });
      // 够不着：导航不接单，宠物一直站在视口底边那头（或者画外）
      const state = fc.ctx.locomotion.getState.bind(fc.ctx.locomotion);
      Object.assign(fc.ctx.locomotion, { navigateToPlatform: () => false, ...(why === 'away' ? { getState: () => ({ ...state(), y: fw.world.viewport.height + 200, offscreenDurationSec: 3 }) } : {}) });
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      for (let t = 0; t < 20 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
      await p;
      expect(fc.stages).not.toContain('sustain');
      expect(fc.decals.length).toBe(0);
      expect(fc.liveLayers.size).toBe(0);
    });
  }
});

describe('走在半路上，读者又往下滚了', () => {
  /** 访客点了名；它一动身，页面就滚走，把点名的那块带出窗口。anchored：它到底有没有站到那张卡片上 */
  async function run(id: string, gone: boolean): Promise<FakeSkillContext> {
    const card = (y: number): PageSnapshot =>
      createSnapshot({
        platforms: [platform('card', { x: 100, y, width: 400, height: 160 }, { semantic: 'text' }), platform('other', { x: 700, y: 500, width: 400, height: 160 }, { semantic: 'text' })],
      });
    const fw = createFakeWorld({ snapshot: card(300) });
    Object.assign(fw.world.domSandbox, { textLines: () => [{ x: 110, y: 310, width: 300, height: 24 }] });
    const s = createBookmarkSkills().find((x) => x.meta.id === id) ?? expect.fail(id);
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: entityId('card'), origin: 'user' });
    const go = fc.ctx.locomotion.navigateToPlatform.bind(fc.ctx.locomotion);
    Object.assign(fc.ctx.locomotion, {
      navigateToPlatform: (...args: Parameters<typeof go>) => {
        if (gone) fw.snapshot = card(-600);
        return args[0] === entityId('card') && gone ? false : go(...args);
      },
      ...(gone ? { moveToPoint: () => false } : {}),
    });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    return fc;
  }

  it.each(['fold-corner', 'highlight', 'magnifier', 'stamp'])('%s：点名的那块已经不在窗口里，就不对着空气演', async (id) => {
    expect((await run(id, false)).stages, '前提：没滚走时演得成').toContain('windup');
    const fc = await run(id, true);
    expect(fc.stages).toEqual(['approach']);
    expect(fc.decals.length).toBe(0);
    expect(fc.liveLayers.size).toBe(0);
  });
});

describe('折角：框给访客挑的，都是真折得到的', () => {
  /** 一块纸一样的框；segs 不给就整条上沿都能站 */
  const sheet = (n: string, x: number, y: number, width: number, height: number, extra: Partial<PageSnapshot['platforms'][number]> = {}): PageSnapshot['platforms'][number] => platform(n, { x, y, width, height }, { semantic: 'text', framed: true, material: 'paper', ...extra });
  const page = (): PageSnapshot => {
    const base = createSnapshot({
      platforms: [
        sheet('header', 0, 0, 1280, 56),
        sheet('band', 0, 56, 1280, 64),
        sheet('sidebar', 0, 0, 234, 800),
        sheet('half', 300, 24, 264, 180),
        sheet('chip', 600, 9, 91, 36, { perch: 'never', walkableSegments: [] }),
        sheet('full', 300, 640, 400, 60, { walkableSegments: [] }),
        sheet('card', 300, 300, 400, 200),
        sheet('low', 820, 700, 400, 260),
        sheet('later', 300, 1200, 400, 200),
        // 钉在窗口底下的提示条总在最前面，画上去的折角看不见；页脚的一条让它盖着，也一样
        sheet('behind', 24, 744, 760, 56, { walkableSegments: [] }),
        sheet('notice', 0, 740, 800, 60, { isFixed: true }),
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', walkableSegments: [] }),
      ],
      walls: [],
      occluders: [{ id: entityId('notice'), scrollParentId: null, rect: { x: 0, y: 740, width: 800, height: 60 }, borderRadius: 0, zOrder: 100, alwaysFront: true }],
    });
    return { ...base, signals: { ...base.signals, stillReading: false } };
  };
  const mounted = async (snapshot: PageSnapshot): Promise<{ pet: ReturnType<typeof createBookmark>; fw: FakeWorld }> => {
    const pet = createBookmark();
    const fw = createFakeWorld({ snapshot });
    await pet.mount(fw.world);
    await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
    return { pet, fw };
  };
  const offered = (pet: ReturnType<typeof createBookmark>): string[] => pet.getTargetCandidates('fold-corner').filter((c) => c.ok === true).map((c) => c.id);

  it('页头、紧挨着页头的一条、整列侧栏、滚掉一截的卡片、站不上去的、提示条和让它盖住的：折不到、折了也看不见，不给选；站得了的一个也不少', () =>
    withSeededRandom(9, async () => {
      const { pet } = await mounted(page());
      // 'later' 还在窗口外面：访客看不见，也选不着
      expect(offered(pet)).toEqual(['e:card', 'e:low', 'e:later']);
      pet.unmount();
    }));

  it('页面还没认全、框上站不站得了还不知道：先给选', () =>
    withSeededRandom(9, async () => {
      const p = page();
      const { pet } = await mounted({ ...p, signals: { ...p.signals, stillReading: true } });
      expect(offered(pet)).toContain('e:full');
      pet.unmount();
    }));

  it('角的上方正好有几行字：访客点了，就走过那几行字到角跟前去折，不站在半道上隔空折', () =>
    withSeededRandom(9, async () => {
      const p = page();
      const words = platform('words', { x: 640, y: 230, width: 360, height: 50 }, { semantic: 'text', perch: 'never', walkableSegments: [] });
      const { pet, fw } = await mounted({ ...p, platforms: [sheet('wide', 300, 300, 700, 200), words] });
      pet.onDirectorCommand({ type: 'goToPoint', x: 400, y: 300 }, fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 3 });
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'fold-corner', targetId: entityId('wide'), origin: 'user' }, fw.world)).toBe(true);
      for (let f = 0; f < 60 * 8 && pet.getInspectState().activeSkill?.stage !== 'windup'; f++) await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
      expect(pet.getInspectState().activeSkill?.stage).toBe('windup');
      expect(1000 - pet.getInspectState().position.x).toBeLessThan(72);
      pet.unmount();
    }));

  it('网站按名字点的照样接：那张卡片可能正滚进来', () =>
    withSeededRandom(9, async () => {
      const { pet, fw } = await mounted(page());
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'fold-corner', targetId: entityId('half'), origin: 'user' }, fw.world)).toBe(true);
      pet.unmount();
    }));

  it.each([
    ['离那一处几步远，在它左边', -60, 0],
    ['就在跟前', -8, 0],
    ['在它右边，得折回来', 24, 1],
  ] as const)('就站在这张卡片上，%s：直着过去，不来回蹭', (_name, off, turns) =>
    withSeededRandom(9, async () => {
      const spot = 700 - 72 * 0.55;
      const only = page();
      const { pet, fw } = await mounted({ ...only, platforms: only.platforms.filter((q) => q.id === entityId('card')) });
      for (const x of [spot + off - 40, spot + off]) {
        pet.onDirectorCommand({ type: 'goToPoint', x, y: 300 }, fw.world);
        await drivePetAsync(pet, fw, { fps: 60, seconds: 1.2 });
      }
      expect(Math.abs(pet.getInspectState().position.x - spot - off)).toBeLessThan(3);
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'fold-corner', targetId: entityId('card'), origin: 'user' }, fw.world)).toBe(true);
      const xs = [pet.getInspectState().position.x];
      for (let f = 0; f < 60 * 4 && pet.getInspectState().activeSkill?.stage !== 'windup'; f++) {
        await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
        xs.push(pet.getInspectState().position.x);
      }
      expect(pet.getInspectState().activeSkill?.stage).toBe('windup');
      expect(Math.abs((xs.at(-1) ?? 0) - spot)).toBeLessThan(9);
      const ways = xs.flatMap((x, i) => (i > 0 && Math.abs(x - (xs[i - 1] ?? 0)) > 0.2 ? [Math.sign(x - (xs[i - 1] ?? 0))] : [])).filter((d, i, a) => d !== a[i - 1]);
      expect(ways.length).toBeLessThanOrEqual(turns + 1);
      expect(ways.at(-1) ?? 1).toBe(1);
      pet.unmount();
    }));
});

describe('荧光划线：框给访客挑的，都有一行字真划得上', () => {
  const box = (n: string, y: number, height: number): PageSnapshot['platforms'][number] => platform(n, { x: 200, y, width: 600, height }, { semantic: 'text', framed: true });
  const row = (y: number, x = 220, width = 300): Rect2D => ({ x, y, width, height: 24 });
  /** 认得出来的每一行字：页头只有链接和搜索框（认不出）；按钮上的字不算；半张卡片只露着半行 */
  const lines: Record<string, Rect2D[]> = { 'e:para': [row(320), row(344)], 'e:header': [], 'e:buttons': [row(470, 230, 100)], 'e:cut': [row(790)], 'e:later': [row(1220)] };
  const world = (): { fw: FakeWorld; shown: { lines: Record<string, Rect2D[]> } } => {
    const base = createSnapshot({
      platforms: [box('header', 0, 60), box('para', 300, 90), box('buttons', 450, 60), platform('button', { x: 220, y: 460, width: 130, height: 40 }, { semantic: 'control' }), box('cut', 770, 200), box('later', 1200, 90), platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' })],
      walls: [],
    });
    const fw = createFakeWorld({ snapshot: { ...base, signals: { ...base.signals, stillReading: false } } });
    const shown = { lines };
    Object.assign(fw.world.domSandbox, { textLines: (id: EntityId) => shown.lines[id] ?? [] });
    return { fw, shown };
  };

  it('只有链接的页头、字都在按钮上的、只露半行的：没有一行划得上，不给选；还在窗口外面的照旧', () =>
    withSeededRandom(9, async () => {
      const pet = createBookmark();
      const { fw } = world();
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
      expect(pet.getTargetCandidates('highlight').filter((c) => c.ok === true).map((c) => c.id)).toEqual(['e:para', 'e:later']);
      pet.unmount();
    }));

  it('点名的那块没有一行划得上，或者摆好架势字没了：说划不了，不举着手装作划过了还得意', () =>
    withSeededRandom(9, async () => {
      for (const gone of ['header', 'para'] as const) {
        const pet = createBookmark();
        const { fw, shown } = world();
        await pet.mount(fw.world);
        await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
        const n = fw.bubbles.length;
        expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'highlight', targetId: entityId(gone), origin: 'user' }, fw.world)).toBe(true);
        let [seen, proud] = [false, false];
        for (let f = 0; f < 60 * 20; f++) {
          await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
          const s = pet.getInspectState();
          if (s.activeSkill?.stage === 'windup') shown.lines = {};
          if (s.activeSkill?.stage === 'resolve') proud = true;
          if (s.activeSkill) seen = true;
          else if (seen) break;
        }
        await drivePetAsync(pet, fw, { fps: 60, seconds: 0.5 });
        expect(seen, gone).toBe(true);
        expect(proud, gone).toBe(false);
        expect(fw.bubbles.slice(n).some((b) => b !== 'hide' && b.key?.startsWith('line.skill.outOfReach')), gone).toBe(true);
        pet.unmount();
      }
    }));
});

describe('刚滑到一张卡片就点演示：页面还没认全，先等一等再找落脚处', () => {
  /** clearAt：过多少秒才有不压字的落脚处（null = 一直没有）；压着字的地方随时去得了 */
  async function run(clearAt: number | null): Promise<{ first: { at: number; over: boolean } | null; stages: ReadonlyArray<string> }> {
    const snap = createSnapshot();
    const fw = createFakeWorld({ snapshot: snap });
    const s = createBookmarkSkills().find((x) => x.meta.id === 'stamp');
    if (!s) throw new Error('stamp');
    const target = s.scoreSuitability(snap, createFakeSkillContext(fw).ctx.locomotion.getState()).targetId;
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: target, origin: 'user' });
    const go = fc.ctx.locomotion.navigateToPlatform.bind(fc.ctx.locomotion);
    let t = 0;
    let first: { at: number; over: boolean } | null = null;
    Object.assign(fc.ctx.locomotion, {
      navigateToPlatform: (...args: Parameters<typeof go>) => {
        const over = args[1]?.overContent === true;
        if (!over && (clearAt === null || t < clearAt)) return false;
        const ok = go(...args);
        if (ok) first ??= { at: t, over };
        return ok;
      },
    });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (; t < 20 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    return { first, stages: fc.stages };
  }

  it('半秒后认出了空处：走过去，不压着字站', async () => {
    const r = await run(0.5);
    expect(r.first).not.toBeNull();
    expect(r.first?.over).toBe(false);
  });

  it('一直没有空处：等不到一秒就先压着几个字站，照样演', async () => {
    const r = await run(null);
    expect(r.first?.over).toBe(true);
    expect(r.first?.at).toBeGreaterThan(0.5);
    expect(r.first?.at).toBeLessThan(1);
  });
});

describe('读完盖章：访客点名的是一个大标题', () => {
  /** 标题底下一段字，再下面并排两个按钮；at：能站的那些按钮 */
  async function run(at: ReadonlyArray<string>, origin: 'user' | 'auto' = 'user'): Promise<{ on: string | null; sealed: boolean }> {
    const title = platform('title', { x: 100, y: 200, width: 350, height: 160 }, { semantic: 'heading' });
    const left = platform('left', { x: 100, y: 500, width: 180, height: 50 }, { semantic: 'control' });
    const right = platform('right', { x: 292, y: 500, width: 190, height: 50 }, { semantic: 'control' });
    const snap = createSnapshot({ platforms: [title, left, right] });
    const fw = createFakeWorld({ snapshot: snap });
    Object.assign(fw.world.domSandbox, { textLines: () => [{ x: 100, y: 200, width: 340, height: 80 }, { x: 100, y: 280, width: 200, height: 80 }] });
    const s = createBookmarkSkills().find((x) => x.meta.id === 'stamp');
    if (!s) throw new Error('stamp');
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: title.id, origin });
    const go = fc.ctx.locomotion.navigateToPlatform.bind(fc.ctx.locomotion);
    Object.assign(fc.ctx.locomotion, {
      navigateToPlatform: (...args: Parameters<typeof go>) => at.some((id) => entityId(id) === args[0]) && go(...args),
      // 只在它站着的那个按钮上走得动
      moveToPoint: () => false,
    });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 20 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    return { on: fc.ctx.locomotion.getState().anchorPlatformId, sealed: fc.decals.length > 0 };
  }

  it('两个按钮并排：站到离最后一个字近的那个上', async () => {
    expect(await run(['left', 'right'])).toEqual({ on: entityId('right'), sealed: true });
  });

  it('只有远一点的那个站得下：访客要的照样盖；它自己不隔这么远盖', async () => {
    expect(await run(['left'])).toEqual({ on: entityId('left'), sealed: true });
    expect((await run(['left'], 'auto')).sealed).toBe(false);
  });
});

describe('读完盖章：访客点的就是它站着的那张卡片', () => {
  /** 卡片里两行字，末行结束在 519；下面隔着 130px 还有一张。overhead：章的正上方、卡片外面有没有一行字 */
  async function run(startX: number, overhead = false): Promise<{ sec: number; low: number; x: number; stamped: boolean }> {
    return withSeededRandom(9, async () => {
      const lines = [{ x: 113, y: 377, width: 850, height: 24 }, { x: 113, y: 401, width: 380, height: 24 }];
      const card = platform('card', { x: 90, y: 353, width: 900, height: 96 }, { semantic: 'text', framed: true, lines });
      const text = platform('text', { x: 113, y: 377, width: 850, height: 48 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [], lines });
      const title = platform('title', { x: 440, y: 300, width: 110, height: 30 }, { semantic: 'heading', framed: false, walkableSegments: [] });
      const base = createSnapshot({ viewport: { width: 1080, height: 800 }, walls: [], platforms: [card, text, ...(overhead ? [title] : []), platform('next', { x: 90, y: 578, width: 900, height: 120 }), platform('ground', { x: 0, y: 800, width: 1080, height: 0 }, { semantic: 'edge', walkableSegments: [] })] });
      const page = { ...base, signals: { ...base.signals, stillReading: false } };
      const pet = createBookmark();
      const fw = createFakeWorld({ snapshot: { ...page, platforms: [card] } });
      Object.assign(fw.world.domSandbox, { textLines: () => lines });
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
      pet.onDirectorCommand({ type: 'goToPoint', x: startX, y: 353 }, fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 5 });
      fw.snapshot = page;
      await drivePetAsync(pet, fw, { fps: 60, seconds: 0.2 });
      expect(Math.abs(pet.getInspectState().position.x - startX)).toBeLessThan(6);
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'stamp', targetId: text.id, origin: 'user' }, fw.world)).toBe(true);
      let sec = 0;
      let low = 0;
      for (; sec < 12 && pet.getInspectState().activeSkill?.stage !== 'windup'; sec += 1 / 60) {
        await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
        low = Math.max(low, pet.getInspectState().position.y);
      }
      const { x } = pet.getInspectState().position;
      let stamped = false;
      for (let f = 0; f < 60 * 8 && pet.getInspectState().activeSkill; f++) {
        await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
        stamped ||= pet.getInspectState().activeSkill?.stage === 'resolve';
      }
      pet.unmount();
      return { sec, low, x, stamped };
    });
  }

  it('离盖章的地方只差几步：沿着卡片走过去就盖，不跳到下面那张再绕回来', async () => {
    for (const from of [632, 330]) {
      const r = await run(from);
      expect(r.low, String(from)).toBeLessThan(354);
      expect(r.sec, String(from)).toBeLessThan(1);
      expect(r.stamped, String(from)).toBe(true);
    }
  });

  it('章的正上方有一行标题：停在标题旁边、够得着的地方，不站到标题前面', async () => {
    const r = await run(700, true);
    expect(r.low).toBeLessThan(354);
    expect(r.x).toBeGreaterThan(550 + 36);
    expect(r.stamped).toBe(true);
  });
});

describe('读完盖章：它自己盖到一半，读者又往下滚了', () => {
  /** 站在这段字正下方那条线上开始盖；第 at 秒（从摆开架势算起）页面往上走 px。返回演到哪几步、章盖在哪儿、最后那段字在哪儿 */
  async function run(at: number, px: number): Promise<{ stages: ReadonlyArray<string>; seal: number | null; words: number }> {
    const page = (y: number): PageSnapshot =>
      createSnapshot({
        platforms: [
          platform('words', { x: 300, y, width: 600, height: 100 }, { semantic: 'text', framed: false, walkableSegments: [], lines: [{ x: 300, y, width: 600, height: 28 }, { x: 300, y: y + 60, width: 200, height: 28 }] }),
          platform('line', { x: 300, y: 720, width: 600, height: 2 }, { semantic: 'media' }),
        ],
      });
    const fw = createFakeWorld({ snapshot: page(560) });
    Object.assign(fw.world.domSandbox, { textLines: (id: EntityId) => fw.snapshot.platforms.find((p) => p.id === id)?.lines ?? [] });
    const s = createBookmarkSkills().find((x) => x.meta.id === 'stamp');
    if (!s) throw new Error('stamp');
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: entityId('words'), origin: 'auto' });
    fc.ctx.locomotion.navigateToPlatform(entityId('line'));
    let seal: number | null = null;
    const spawn = fc.ctx.spawnDecal.bind(fc.ctx);
    const ctx = {
      ...fc.ctx,
      spawnDecal: (d: Parameters<typeof spawn>[0]) => {
        const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 800 }).getContext('2d');
        const r = fw.snapshot.platforms.find((p) => p.id === entityId('words'))?.rect;
        if (!c || !r) throw new Error('canvas');
        d.render(c, r, 1, 1);
        const px = c.getImageData(0, 0, 1280, 800).data;
        const rows = Array.from({ length: 800 }, (_, y) => y).filter((y) => Array.from({ length: 1280 }, (_, x) => px[(y * 1280 + x) * 4 + 3] ?? 0).some((v) => v > 40));
        seal = ((rows[0] ?? NaN) + (rows.at(-1) ?? NaN)) / 2;
        return spawn(d);
      },
    };
    const st = { done: false };
    const p = s.execute(ctx).finally(() => {
      st.done = true;
    });
    let since: number | null = null;
    for (let t = 0; t < 20 && !st.done; t += 1 / 30) {
      if (fc.stages.includes('windup')) since ??= t;
      if (since !== null && t - since >= at) fw.snapshot = page(560 - px);
      await fc.pump(1 / 30);
    }
    await p;
    return { stages: fc.stages, seal, words: 560 - px };
  }

  it('没滚：盖在最后一行后面', async () => {
    const r = await run(0, 0);
    expect(r.stages).toContain('resolve');
    // the last line's middle; the label's tilt and the spatter of ink shift what is painted by a few pixels
    expect(Math.abs((r.seal ?? NaN) - (r.words + 74))).toBeLessThan(16);
  });

  it('摆架势的时候滚远了：不隔着半个窗口甩丝带，也不盖到看不见的地方，收手', async () => {
    for (const px of [460, 620]) {
      const r = await run(0.4, px);
      expect(r.stages).not.toContain('sustain');
      expect(r.seal).toBeNull();
    }
  });

  it('落章的当口滚了一小截：章还是落在瞄准的那几个字后面', async () => {
    const still = await run(0, 0);
    const r = await run(1.25, 60);
    expect(r.stages).toContain('resolve');
    expect(Math.abs((r.seal ?? NaN) - r.words - ((still.seal ?? NaN) - still.words))).toBeLessThan(6);
  });
});

describe('读完盖章：访客点的那段字下半截在窗口外面', () => {
  it('盖在看得见的最后一行末尾，不盖到窗口底下去', async () => {
    const base = createSnapshot();
    const bottom = base.viewport.height;
    const words = platform('words', { x: 300, y: bottom - 70, width: 400, height: 200 }, { semantic: 'text' });
    const line = platform('line', { x: 60, y: bottom - 200, width: 700, height: 2 }, { semantic: 'media' });
    const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [words, line] }) });
    Object.assign(fw.world.domSandbox, { textLines: () => [0, 1, 2, 3, 4].map((i) => ({ x: 300, y: bottom - 70 + i * 40, width: 260, height: 28 })) });
    const s = createBookmarkSkills().find((x) => x.meta.id === 'stamp');
    if (!s) throw new Error('stamp');
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: words.id, origin: 'user' });
    fc.ctx.locomotion.navigateToPlatform(line.id);
    // 把印记真的画出来，看墨落在哪几行像素上
    let ink: ReadonlyArray<number> = [];
    const c = Object.assign(document.createElement('canvas'), { width: 1280, height: bottom + 200 }).getContext('2d');
    if (!c) throw new Error('canvas');
    const spawn = fc.ctx.spawnDecal.bind(fc.ctx);
    const ctx = {
      ...fc.ctx,
      spawnDecal: (d: Parameters<typeof spawn>[0]) => {
        d.render(c, words.rect, 1, 1);
        const px = c.getImageData(0, 0, c.canvas.width, c.canvas.height).data;
        ink = Array.from({ length: c.canvas.height }, (_, y) => y).filter((y) => Array.from({ length: c.canvas.width }, (_, x) => px[(y * c.canvas.width + x) * 4 + 3] ?? 0).some((v) => v > 40));
        return spawn(d);
      },
    };
    const st = { done: false };
    const p = s.execute(ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    expect(fc.stages).toContain('resolve');
    expect(ink.length).toBeGreaterThan(8);
    expect(ink.at(-1)).toBeLessThanOrEqual(bottom);
  });

  /** 一张刚在窗口下沿露出一条边的卡片，字全在窗口底下；上面有一行标题（字后面没有空白），再给一块没有字的大框 */
  const fold = (picture: boolean): { fw: FakeWorld; page: PageSnapshot; loco: LocomotionSnapshot; words: Rect2D[] } => {
    const bottom = createSnapshot().viewport.height;
    const words = [0, 1, 2].map((i) => ({ x: 323, y: bottom + 14 + i * 20, width: 400, height: 18 }));
    const page = createSnapshot({
      platforms: [
        platform('title', { x: 60, y: 100, width: 418, height: 50 }, { semantic: 'heading', framed: false, walkableSegments: [] }),
        ...(picture ? [platform('picture', { x: 40, y: 250, width: 1000, height: 260 }, { semantic: 'text', framed: true })] : []),
        platform('card', { x: 300, y: bottom - 10, width: 466, height: 238 }, { semantic: 'text', framed: true }),
        platform('words', { x: 323, y: bottom + 14, width: 411, height: 60 }, { semantic: 'text', framed: false, lines: words, walkableSegments: [] }),
      ],
    });
    const fw = createFakeWorld({ snapshot: page });
    return { fw, page, loco: { ...createFakeSkillContext(fw).ctx.locomotion.getState(), x: 533, y: bottom - 10, anchorPlatformId: entityId('card') }, words };
  };
  const stampSkill = (): SkillDefinition => {
    const s = createBookmarkSkills().find((x) => x.meta.id === 'stamp');
    if (!s) throw new Error('stamp');
    return s;
  };

  it('双击它：站的那张卡片只露出一条边、字全在窗口底下，就盖在看得见的地方；没有空白就盖在标题后面', () => {
    const withBox = fold(true);
    expect(stampSkill().scoreSuitability(withBox.page, withBox.loco).targetId).toBe(entityId('picture'));
    const { page, loco } = fold(false);
    expect(stampSkill().scoreSuitability(page, loco).targetId).toBe(entityId('title'));
  });

  it('点名要它盖那张只露出一条边的卡片：没有一处看得见，不演，先说去不了', async () => {
    const { fw, loco, words } = fold(true);
    Object.assign(fw.world.domSandbox, { textLines: () => words });
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: entityId('card'), origin: 'user' });
    Object.assign(fc.ctx.locomotion, { getState: () => loco });
    const st = { done: false };
    const p = stampSkill().execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 20 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    expect(fc.stages).toEqual(['approach']);
    expect(fc.decals).toEqual([]);
  });
});

describe('访客点了一段前后左右都没处站的字：隔着一段距离用丝带演，不是什么也不演', () => {
  /** 字在上头，唯一能站的是老远的一条线。返回演到了哪几步、站在哪儿、留了几个印子 */
  async function run(skillId: string, origin: 'user' | 'auto'): Promise<{ stages: ReadonlyArray<string>; on: string | null; marks: number }> {
    const words = platform('words', { x: 700, y: 120, width: 300, height: 60 }, { semantic: 'text' });
    const line = platform('line', { x: 60, y: 520, width: 360, height: 2 }, { semantic: 'media' });
    const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [words, line] }) });
    Object.assign(fw.world.domSandbox, { textLines: () => [{ x: 700, y: 120, width: 290, height: 28 }, { x: 700, y: 150, width: 180, height: 28 }] });
    const s = createBookmarkSkills().find((x) => x.meta.id === skillId);
    if (!s) throw new Error(skillId);
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: words.id, origin });
    const go = fc.ctx.locomotion.navigateToPlatform.bind(fc.ctx.locomotion);
    go(line.id);
    Object.assign(fc.ctx.locomotion, { navigateToPlatform: (...args: Parameters<typeof go>) => args[0] === line.id && go(...args), moveToPoint: () => false });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 40 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    expect(st.done).toBe(true);
    expect(fc.liveLayers.size).toBe(0);
    return { stages: fc.stages, on: fc.ctx.locomotion.getState().anchorPlatformId, marks: fc.decals.length };
  }

  for (const id of ['stamp', 'highlight', 'magnifier']) {
    it(`${id}：访客要的演完整；它自己想演的不隔这么远演`, async () => {
      const asked = await run(id, 'user');
      expect(asked.stages).toEqual(['approach', 'windup', 'sustain', 'resolve']);
      expect(asked.on).toBe(entityId('line'));
      if (id !== 'magnifier') expect(asked.marks).toBeGreaterThan(0);
      expect((await run(id, 'auto')).stages).not.toContain('sustain');
    });
  }
});

describe('放大镜：宠物本来就站在那块代码框上', () => {
  const code = entityId('code');
  const floor = entityId('floor');
  /** floorClear：框底下那条线上有没有不压字的地方；gap：那条线在框下面多远；from：它原来站在哪儿。返回演的时候脚下是什么 */
  async function run(floorClear: boolean, gap?: number, from = code): Promise<{ on: string | null; stages: ReadonlyArray<string> }> {
    const base = createSnapshot();
    const box = base.platforms.find((p) => p.id === code)?.rect;
    if (!box) throw new Error('code');
    const under = base.platforms.find((p) => p.id === entityId('card-a'));
    if (!under) throw new Error('card-a');
    const snap = { ...base, platforms: [...base.platforms, { ...under, id: floor, rect: { x: 100, y: gap === undefined ? 690 : box.y + box.height + gap, width: 500, height: 40 } }] };
    const fw = createFakeWorld({ snapshot: snap });
    const s = createBookmarkSkills().find((x) => x.meta.id === 'magnifier');
    if (!s) throw new Error('magnifier');
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: code, origin: 'user' });
    const go = fc.ctx.locomotion.navigateToPlatform.bind(fc.ctx.locomotion);
    go(from);
    Object.assign(fc.ctx.locomotion, {
      navigateToPlatform: (...args: Parameters<typeof go>) => (args[0] === floor && !floorClear && args[1]?.overContent !== true ? false : go(...args)),
    });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    let on: string | null = null;
    for (let t = 0; t < 20 && !st.done; t += 1 / 30) {
      await fc.pump(1 / 30);
      if (on === null && fc.stages.includes('sustain')) on = fc.ctx.locomotion.getState().anchorPlatformId;
    }
    await p;
    return { on, stages: fc.stages };
  }

  it('底下站着会挡住字：留在框上演，不爬下来挡在自己要看的那行前面', async () => {
    const r = await run(false);
    expect(r.stages).toContain('sustain');
    expect(r.on).toBe(code);
  });

  it('从别处过来：底下近处有空就站在下面；那条线离得远就直接上框，不先跑下去再回来', async () => {
    expect((await run(true, 40, entityId('card-a'))).on).toBe(floor);
    expect((await run(true, 130, entityId('card-a'))).on).toBe(code);
  });

  it('底下有空处也不下来绕一圈：就在框上演', async () => {
    const r = await run(true);
    expect(r.stages).toContain('sustain');
    expect(r.on).toBe(code);
  });
});

describe('组装后的书签精灵', () => {
  it('约定台词：初次招呼后说操作提示；进入隐私回避时说“我不看”', async () => {
    await withSeededRandom(9, async () => {
      const pet = createBookmark();
      // 这条只看提示说不说：去掉标题，免得它（划线演完）站到标题正下方、提示因为头顶一整排字一直不说
      const platforms = defaultPlatforms(1280, 800).filter((q) => q.id !== entityId('heading'));
      const fw = createFakeWorld({ snapshot: createSnapshot({ viewport: { width: 1280, height: 800 }, platforms }) });
      await pet.mount(fw.world);
      const keys = (): string[] => fw.bubbles.flatMap((b) => (b !== 'hide' && b.key !== undefined ? [b.key] : []));
      // 异步推进：它自己演的技能（协程里有 await）要真的演完，提示等技能演完几秒才说（一开场就飞一趟纸飞机，要十来秒）
      await drivePetAsync(pet, fw, { fps: 60, seconds: 30 });
      expect(keys()).toContain('line.hello.first');
      expect(keys()).toContain('line.hint.first');
      fw.setSafety('avertGaze');
      drivePet(pet, fw, { fps: 60, seconds: 0.5 });
      expect(keys()).toContain('line.privacy.cover');
      pet.unmount();
    });
  });

  it('访客已经打开过菜单：照样招呼，不再教“右键点我”', async () => {
    await withSeededRandom(9, async () => {
      const pet = createBookmark();
      const platforms = defaultPlatforms(1280, 800).filter((q) => q.id !== entityId('heading'));
      const fw = createFakeWorld({ menuOpened: true, snapshot: createSnapshot({ viewport: { width: 1280, height: 800 }, platforms }) });
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 30 });
      const keys = fw.bubbles.flatMap((b) => (b !== 'hide' && b.key !== undefined ? [b.key] : []));
      expect(keys).toContain('line.hello.first');
      expect(keys).not.toContain('line.hint.first');
      pet.unmount();
    });
  });

  it('访客刚点了演示：演着、刚演完的几秒里不插“右键点我”', async () => {
    await withSeededRandom(9, async () => {
      const pet = createBookmark();
      const platforms = defaultPlatforms(1280, 800).filter((q) => q.id !== entityId('heading'));
      const fw = createFakeWorld({ snapshot: createSnapshot({ viewport: { width: 1280, height: 800 }, platforms }) });
      await pet.mount(fw.world);
      const said = (key: string): number => fw.bubbles.findIndex((b) => b !== 'hide' && b.key === key);
      let t = 0;
      while (said('line.hello.first') < 0 && t < 20) {
        drivePet(pet, fw, { fps: 60, seconds: 0.25 });
        t += 0.25;
      }
      expect(said('line.hello.first')).toBeGreaterThanOrEqual(0);
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'paper-plane', origin: 'user' }, fw.world)).toBe(true);
      let endedAt: number | null = null;
      let hintAt: number | null = null;
      for (let k = 0; k < 30 / 0.1 && hintAt === null; k++) {
        await drivePetAsync(pet, fw, { fps: 60, seconds: 0.1 });
        const skill = pet.getInspectState().activeSkill ?? null;
        if (skill === null && endedAt === null) endedAt = k * 0.1;
        if (said('line.hint.first') >= 0) hintAt = k * 0.1;
      }
      expect([endedAt === null, hintAt === null], '演完了、也说了提示').toEqual([false, false]);
      expect(hintAt ?? 0).toBeGreaterThanOrEqual((endedAt ?? 0) + 3.9);
      pet.unmount();
    });
  });

  it('点了纸飞机：在空中兜一圈再落下，不是一下就到；开了“减少动态效果”的只直接滑过去', async () => {
    const flight = async (reducedMotion: boolean): Promise<{ sec: number; ways: number }> =>
      withSeededRandom(9, async () => {
        const pet = createBookmark();
        const platforms = [platform('left', { x: 80, y: 420, width: 320, height: 90 }), platform('right', { x: 800, y: 480, width: 320, height: 90 }), platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' })];
        const fw = createFakeWorld({ snapshot: createSnapshot({ viewport: { width: 1280, height: 800 }, platforms }), reducedMotion });
        await pet.mount(fw.world);
        await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
        expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'paper-plane', targetId: entityId('right'), origin: 'user' }, fw.world)).toBe(true);
        let up = 0;
        const ways = new Set<number>();
        let x = pet.getInspectState().position.x;
        for (let f = 0; f < 60 * 20; f++) {
          await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
          const s = pet.getInspectState();
          if (s.activeSkill?.id !== 'paper-plane' && up > 0) break;
          if (s.stance === 'airborne' && s.activeSkill?.id === 'paper-plane' && s.activeSkill.stage === 'sustain') {
            up++;
            if (Math.abs(s.position.x - x) > 1) ways.add(Math.sign(s.position.x - x));
          }
          x = s.position.x;
        }
        pet.unmount();
        return { sec: up / 60, ways: ways.size };
      });
    const full = await flight(false);
    expect(full.sec).toBeGreaterThan(5);
    expect(full.sec).toBeLessThan(8);
    expect(full.ways).toBe(2);
    const plain = await flight(true);
    expect(plain.sec).toBeLessThan(3.5);
    expect(plain.ways).toBe(1);
  });

  it('刚落地还蹲着、还坐着就开演：起手那句放在站直以后的头顶上，不等它一站直就顶出窗口、闪一下没了', () =>
    withSeededRandom(9, async () => {
      const pet = createBookmark();
      const fw = createFakeWorld({ snapshot: createSnapshot({ viewport: { width: 1280, height: 800 }, platforms: [platform('high', { x: 80, y: 300, width: 620, height: 90 }), platform('low', { x: 80, y: 520, width: 620, height: 90 }), platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' })] }) });
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
      for (const [skillId, on] of [['fold-corner', 'high'], ['fold-corner', 'low'], ['paper-plane', 'high']] as const) {
        expect(pet.onDirectorCommand({ type: 'castSkill', skillId, targetId: entityId(on), origin: 'user' }, fw.world)).toBe(true);
        let said: number | null = null;
        let rose = 0;
        for (let f = 0; f < 60 * 25; f++) {
          const n = fw.bubbles.length;
          await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
          const s = pet.getInspectState();
          const b = fw.bubbles.slice(n).find((q) => q !== 'hide' && q.key === `skill.${skillId}.call`);
          if (b && b !== 'hide') said = s.position.y - b.y;
          const head = pet.getBubbleAnchor();
          if (said !== null && head && s.activeSkill?.stage === 'windup') rose = Math.max(rose, s.position.y - head.y - said);
          if (said !== null && s.activeSkill === null) break;
        }
        expect(said, skillId).not.toBeNull();
        // 气泡贴着窗口上沿还等得住的那十几像素（舞台浮层的 TOP_SLACK_PX）
        expect(rose, skillId).toBeLessThan(14);
        await drivePetAsync(pet, fw, { fps: 60, seconds: 6 });
      }
      pet.unmount();
    }));

  /** 点了纸飞机以后：在天上飞了多久、横着飞开多远、落在哪张台面上 */
  const flown = async (platforms: PageSnapshot['platforms'], targetId: string | undefined, size = { width: 1280, height: 800 }): Promise<{ sec: number; span: number; on: string | null }> =>
    withSeededRandom(9, async () => {
      const pet = createBookmark();
      const fw = createFakeWorld({ snapshot: createSnapshot({ viewport: size, platforms }) });
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 5 });
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'paper-plane', ...(targetId === undefined ? {} : { targetId: entityId(targetId) }), origin: 'user' }, fw.world)).toBe(true);
      const xs: number[] = [];
      let on: string | null = null;
      for (let f = 0; f < 60 * 30; f++) {
        await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
        const s = pet.getInspectState();
        if (s.activeSkill?.id !== 'paper-plane' && xs.length > 0) break;
        if (s.stance === 'airborne' && s.activeSkill?.stage === 'sustain') xs.push(s.position.x);
        else if (s.activeSkill?.stage === 'resolve' && s.stance === 'grounded') on ??= platforms.find((q) => Math.abs(q.rect.y - s.position.y) < 2)?.id ?? null;
      }
      pet.unmount();
      return { sec: xs.length / 60, span: xs.length ? Math.max(...xs) - Math.min(...xs) : 0, on };
    });

  it('点了纸飞机，指的是正文里一段字（上面站不了）：飞到它旁边、下面最近的一块上，不在原地蹦一下', async () => {
    const floor = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' });
    const text = platform('text', { x: 520, y: 360, width: 600, height: 120 }, { framed: false, walkableSegments: [] });
    const under = platform('under', { x: 520, y: 600, width: 600, height: 120 });
    const far = await flown([platform('left', { x: 60, y: 420, width: 320, height: 90 }), text, under, floor], 'text');
    expect(far.on).toBe(entityId('under'));
    expect(far.sec).toBeGreaterThan(4);
    expect(far.span).toBeGreaterThan(300);
    // 整页都是字，只有窗口底边能站：从底边起飞兜一圈，落回底边
    const only = await flown([text, floor], 'text');
    expect(only.on).toBe(entityId('ground'));
    expect(only.sec).toBeGreaterThan(4);
    expect(only.span).toBeGreaterThan(300);
  });

  it('手机上点了纸飞机：指它站着的那张、头顶上那张、什么都没指，都真的飞一圈', async () => {
    const size = { width: 360, height: 740 };
    const platforms = [platform('up', { x: 16, y: 110, width: 328, height: 170 }), platform('low', { x: 16, y: 450, width: 328, height: 170 }), platform('ground', { x: 0, y: 740, width: 360, height: 0 }, { semantic: 'edge' })];
    for (const to of ['up', 'low', undefined]) {
      const r = await flown(platforms, to, size);
      if (to !== undefined) expect(r.on, to).toBe(entityId(to));
      expect(r.sec, to ?? '没指').toBeGreaterThan(4);
      expect(r.span, to ?? '没指').toBeGreaterThan(150);
    }
  });

  /** 手机上站在 on 上（窗口下沿：等它自己落下来）、点了纸飞机指着 to，一直看到收场：折没折、在天上多久、演起来以后身子最低到哪儿、说了什么 */
  const onPhone = async (platforms: PageSnapshot['platforms'], to: string, on?: string, startX?: number, asleep?: PetPeerInfo): Promise<{ folded: boolean; sec: number; low: number; said: string[]; through: number; landed: string | null }> =>
    withSeededRandom(9, async () => {
      const pet = createBookmark();
      const foot = platforms.find((q) => q.semantic === 'edge')?.rect;
      const page = createSnapshot({ viewport: { width: foot?.width ?? 360, height: foot?.y ?? 740 }, platforms, walls: [] });
      // 站的那块先扫出来，它就落在上面；别的随后才认全
      const fw = createFakeWorld({ snapshot: on === undefined ? page : { ...page, platforms: platforms.filter((q) => q.id === entityId(on)) }, peers: asleep ? [asleep] : [] });
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
      if (startX !== undefined) {
        pet.onDirectorCommand({ type: 'goToPoint', x: startX, y: platforms.find((q) => q.id === entityId(on ?? ''))?.rect.y ?? 0 }, fw.world);
        await drivePetAsync(pet, fw, { fps: 60, seconds: 3 });
      }
      fw.snapshot = page;
      await drivePetAsync(pet, fw, { fps: 60, seconds: 0.2 });
      const before = fw.bubbles.length;
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'paper-plane', targetId: entityId(to), origin: 'user' }, fw.world)).toBe(true);
      let [folded, up, low, through] = [false, 0, 0, 0];
      let seen = false;
      let landed: string | null = null;
      for (let f = 0; f < 60 * 20; f++) {
        await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
        const s = pet.getInspectState();
        const on = s.activeSkill?.id === 'paper-plane';
        if (on && s.activeSkill.stage === 'resolve' && s.stance === 'grounded') landed ??= platforms.find((q) => Math.abs(q.rect.y - s.position.y) < 2)?.id ?? null;
        if (on) seen = true;
        else if (seen) break;
        if (!on) continue;
        if (s.activeSkill.stage !== 'approach') folded = true;
        if (folded) low = Math.max(low, s.position.y);
        if (s.stance !== 'airborne' || s.activeSkill.stage !== 'sustain') continue;
        up++;
        // 睡着的那只被机身（左右各半个多身高）盖住了多大一块
        const b = asleep?.bounds;
        const { x, y } = s.position;
        if (b) through = Math.max(through, (Math.max(0, Math.min(x + 43, b.x + b.width) - Math.max(x - 43, b.x)) * Math.max(0, Math.min(y, b.y + b.height) - Math.max(y - 47, b.y))) / b.width / b.height);
      }
      await drivePetAsync(pet, fw, { fps: 60, seconds: 0.5 });
      const said = fw.bubbles.slice(before).flatMap((b) => (b === 'hide' || b.key === undefined ? [] : [b.key]));
      pet.unmount();
      return { folded, sec: up / 60, low, said, through, landed };
    });
  const phoneFloor = platform('ground', { x: 0, y: 740, width: 360, height: 0 }, { semantic: 'edge', walkableSegments: [] });
  const line = (n: string, y: number): PageSnapshot['platforms'][number] => platform(n, { x: 16, y, width: 328, height: 46 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });

  it('手机上一屏都是字、落在哪儿都压着字：点了纸飞机也真的飞一圈，不折了半天原地蹦一下、从窗口底下掉出去', async () => {
    const box = (y: number): PageSnapshot['platforms'][number] => platform('box', { x: 16, y, width: 328, height: 44 });
    const pages = {
      站在窗口最上面那个框上: [box(158), line('t0', 88), line('t1', 234), line('t2', 332), line('t3', 444), line('t4', 556), line('t5', 680), phoneFloor],
      站在半腰的框上: [box(330), line('t0', 40), line('t1', 154), line('t2', 262), line('t3', 420), line('t4', 556), line('t5', 680), phoneFloor],
    };
    for (const [name, page] of Object.entries(pages)) {
      const r = await onPhone(page, 't1', 'box', 250);
      expect(r.folded, name).toBe(true);
      expect(r.sec, name).toBeGreaterThan(2);
      expect(r.low, name).toBeLessThanOrEqual(741);
    }
  });

  it('窄窗口里站的地方兜不开圈：先去旁边起飞得了的地方，不是折了半天、嗖一下落到下面那张', async () => {
    const page = [line('t0', 400), platform('foot', { x: 20, y: 474, width: 320, height: 1 }), platform('band', { x: 20, y: 590, width: 320, height: 3 }), platform('card', { x: 20, y: 593, width: 320, height: 434 }), phoneFloor];
    const r = await onPhone(page, 'band', 'foot', 200);
    expect(r.folded).toBe(true);
    expect(r.sec).toBeGreaterThan(2);
  });

  it('最窄的手机上点了下面那张卡片，兜不成圈：短短地滑下去也落在它上面，不在头顶兜一圈又回到原来那张', async () => {
    const floor = platform('ground', { x: 0, y: 640, width: 320, height: 0 }, { semantic: 'edge', walkableSegments: [] });
    const card = (n: string, y: number, height: number, width = 288): PageSnapshot['platforms'][number] => platform(n, { x: 16, y, width, height }, { lines: [{ x: 38, y: y + 18, width: width - 50, height: height - 36 }] });
    // 隔着一张够不着的，斜着往下一大截
    const steep = await onPhone([card('top', 120, 71, 254), card('mid', 261, 187, 312), card('low', 569, 96, 312), floor], 'low', 'top', 155);
    // 站在半截宽的卡片上，另一头才滑得过去
    const short = await onPhone([card('top', 124, 78), card('mid', 262, 110, 181), card('low', 500, 90), floor], 'low', 'mid', 147);
    // 紧挨在脚下那张底下：落上去身子会挡住脚下这张的几个字，也去，不在自己这张上滑一截就算到了
    const tight = await onPhone([card('top', 128, 230), card('mid', 479, 70), card('low', 615, 90), floor], 'low', 'mid', 235);
    for (const [name, r] of Object.entries({ steep, short, tight })) {
      expect(r.landed, name).toBe(entityId('low'));
      expect(r.sec, name).toBeGreaterThan(0.4);
    }
  });

  it('窄窗口里点的那张卡片正中睡着一只：不从它身上穿过去', async () => {
    const page = [platform('up', { x: 16, y: 327, width: 288, height: 140 }), platform('low', { x: 16, y: 590, width: 288, height: 140 }), platform('ground', { x: 0, y: 640, width: 320, height: 0 }, { semantic: 'edge', walkableSegments: [] })];
    const r = await onPhone(page, 'up', 'low', 160, { slotId: 'b', petId: 'p', x: 160, y: 327, facing: -1, stance: 'grounded', anchorPlatformId: entityId('up'), action: 'sleep', expression: 'sleepy', bounds: { x: 124, y: 277, width: 72, height: 50 } });
    expect(r.folded).toBe(true);
    expect(r.sec).toBeGreaterThan(0.3);
    expect(r.through).toBeLessThan(0.25);
  });

  it('真的哪儿也飞不了：不折，先说去不了', async () => {
    const r = await onPhone([line('t0', 120), line('t1', 234), line('t2', 332), line('t3', 444), line('t4', 556), line('t5', 680), phoneFloor], 't2');
    expect(r.folded).toBe(false);
    expect(r.said).toContain('line.skill.outOfReach');
  });

  it('纸飞机哪儿也飞不了（运动层没有滑翔）：只蹦一下，也不装作到了去欢呼', async () => {
    const plane = createBookmarkSkills().find((s) => s.meta.id === 'paper-plane');
    const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: defaultPlatforms(1280, 800) }) });
    const fc = createFakeSkillContext(fw, { origin: 'user' });
    const ran = { over: false };
    void plane?.execute(fc.ctx).then(() => (ran.over = true));
    for (let k = 0; k < 400 && !ran.over; k++) await fc.pump(0.05);
    expect(ran.over).toBe(true);
    expect(fc.poses.map((q) => q.pose)).not.toContain('cheer');
  });

  it('纸飞机只让挑飞得到的地方：站得住的，或者紧挨着一块站得住的', () => {
    const plane = createBookmarkSkills().find((s) => s.meta.id === 'paper-plane');
    const snap = createSnapshot({
      platforms: [
        platform('card', { x: 60, y: 300, width: 320, height: 90 }),
        platform('near', { x: 60, y: 410, width: 320, height: 60 }, { framed: false, walkableSegments: [] }),
        platform('alone', { x: 800, y: 300, width: 320, height: 60 }, { framed: false, walkableSegments: [] }),
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' }),
      ],
    });
    expect(plane?.canTarget?.(entityId('card'), snap)).toBe(true);
    expect(plane?.canTarget?.(entityId('near'), snap)).toBe(true);
    expect(plane?.canTarget?.(entityId('alone'), snap)).toEqual({ reasonKey: 'reason.plane.target' });
    // 整页没有一块站得住的（全是正文）：从窗口底边飞一圈就是了，哪儿都能挑
    expect(plane?.canTarget?.(entityId('alone'), createSnapshot({ platforms: snap.platforms.filter((p) => p.id !== entityId('card')) }))).toBe(true);
  });

  it('纸飞机飞到一半点了别的把戏：身子一展开就落下来去演，不立着接着绕圈', async () => {
    await withSeededRandom(9, async () => {
      const pet = createBookmark();
      const platforms = [platform('left', { x: 80, y: 420, width: 320, height: 90 }), platform('right', { x: 800, y: 480, width: 320, height: 90 }), platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' })];
      const fw = createFakeWorld({ snapshot: createSnapshot({ viewport: { width: 1280, height: 800 }, platforms }) });
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
      expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'paper-plane', targetId: entityId('right'), origin: 'user' }, fw.world)).toBe(true);
      const until = async (ok: () => boolean, sec: number): Promise<number> => {
        for (let f = 0; f < sec * 60; f++) {
          if (ok()) return f / 60;
          await drivePetAsync(pet, fw, { fps: 60, seconds: 1 / 60 });
        }
        return Infinity;
      };
      const s = (): ReturnType<typeof pet.getInspectState> => pet.getInspectState();
      expect(await until(() => s().stance === 'airborne' && s().activeSkill?.stage === 'sustain', 12)).toBeLessThan(12);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 1 });
      pet.onDirectorCommand({ type: 'castSkill', skillId: 'page-flip', origin: 'user' }, fw.world);
      expect(await until(() => s().activeSkill?.id !== 'paper-plane', 2)).toBeLessThan(2);
      const y = s().position.y;
      expect(await until(() => s().stance === 'grounded', 4)).toBeLessThan(2.5);
      expect(s().position.y).toBeGreaterThan(y - 10);
      expect(await until(() => s().activeSkill?.id === 'page-flip' && s().activeSkill?.stage !== 'windup', 6)).toBeLessThan(6);
      pet.unmount();
    });
  });

  it('点它翻页：平时翻过来还要翻个跟头；开了减动效的只慢慢翻个身，不翻跟头、不蹦', async () => {
    for (const calm of [false, true]) {
      await withSeededRandom(9, async () => {
        const pet = createBookmark();
        const fw = createFakeWorld();
        if (calm) fw.setViewport({ reducedMotion: true });
        if (calm) fw.setSafety('quiet');
        await pet.mount(fw.world);
        await drivePetAsync(pet, fw, { fps: 60, seconds: 4 });
        const from = fw.states.length;
        expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'page-flip', origin: 'user' }, fw.world)).toBe(true);
        await drivePetAsync(pet, fw, { fps: 60, seconds: 6 });
        const poses = new Set(fw.states.slice(from).map((s) => s.action));
        expect(poses.has('x-leaf')).toBe(true);
        for (const p of ['x-flip', 'cheer']) expect(poses.has(p), `${p}，减动效 ${String(calm)}`).toBe(!calm);
        pet.unmount();
      });
    }
  });

  it.each([
    ['手机', 390, 844, true, 'line.hint.firstTouch', 'line.hint.first'],
    ['平板', 768, 1024, true, 'line.hint.firstTouch', 'line.hint.first'],
    ['电脑上拉窄的窗口', 390, 844, undefined, 'line.hint.first', 'line.hint.firstTouch'],
  ] as const)('操作提示照手上用的东西说：%s', async (_, width, height, touch, said, unsaid) => {
    await withSeededRandom(9, async () => {
      const pet = createBookmark();
      // 这条只看提示怎么说：去掉标题，免得它站到标题正下方、提示因为头顶一整排字先不说
      const platforms = defaultPlatforms(width, height).filter((q) => q.id !== entityId('heading'));
      const fw = createFakeWorld({ touch, snapshot: createSnapshot({ viewport: { width, height }, platforms }) });
      await pet.mount(fw.world);
      const keys = (): string[] => fw.bubbles.flatMap((b) => (b !== 'hide' && b.key !== undefined ? [b.key] : []));
      // 异步推进：它自己演的技能（协程里有 await）要真的演完，提示等技能演完几秒才说
      await drivePetAsync(pet, fw, { fps: 60, seconds: 20 });
      expect(keys()).toContain('line.hello.first');
      expect(keys()).toContain(said);
      expect(keys()).not.toContain(unsaid);
      pet.unmount();
    });
  });

  it('60fps 自主生活 600s：数值有限、动作多样、会说台词', async () => {
    await withSeededRandom(72, async () => {
      const pet = createBookmark();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      const actions = new Set<string>();
      await drivePetAsync(pet, fw, {
        fps: 60,
        seconds: 600,
        onFrame: () => {
          const s = fw.states.at(-1);
          if (!s) return;
          actions.add(s.action);
          expect(Number.isFinite(s.x ?? 0) && Number.isFinite(s.y ?? 0)).toBe(true);
        },
      });
      expect(actions.size).toBeGreaterThanOrEqual(4);
      expect(fw.bubbles.some((b) => b !== 'hide' && b.key?.startsWith('line.') === true)).toBe(true);
      pet.unmount();
    });
  }, 120_000);
});
