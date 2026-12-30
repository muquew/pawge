import type { InteractionVerb, PageSnapshot } from '@pawge/contracts';
import { createFakeLocomotion, createFakePuppet, createFakeWorld, createSnapshot, defaultPlatforms, platform, withPlatform } from '@pawge/testkit';
import { REACTION_MIN_INTERVAL_SEC, SKILL_FREQUENCY_MIN_INTERVAL_SEC } from '@pawge/vocab';
import { describe, expect, it, vi } from 'vitest';
import { ABORT_SETTLE_LIMIT_SEC, AUTO_AFTER_USER_SEC, AUTO_RETRY_SEC, FIRST_AUTO_SEC, MARKER_FALLBACK_SEC, pickTarget, REACTION_AFTER_AUTO_SEC, SkillRunner, USER_QUEUE_TIMEOUT_SEC } from '../src/index.js';
import { DT, flushMicrotasks, id, rig, testSkill } from './helpers.js';

const NORMAL_GAP = SKILL_FREQUENCY_MIN_INTERVAL_SEC.normal;

function residue(r: ReturnType<typeof rig>): { leases: number; props: number; active: boolean } {
  return { leases: r.fw.sandbox.activeLeaseCount, props: r.runner.props.length, active: r.runner.active !== null };
}
const CLEAN = { leases: 0, props: 0, active: false };

describe('SkillRunner：自主施放与就绪表（蓝图 5.8 第一部分）', () => {
  it('自主施放：只在就绪时开始，完整走完后零残留、上报 start → complete，并进入冷却', async () => {
    const s = testSkill('poke', { meta: { cooldownSec: 5 } });
    const r = rig([s]);
    expect(r.ready('poke')).toBe(true);
    expect(r.cast({ skillId: 'poke', origin: 'auto' })).toBe('started');
    expect(r.runner.active?.id).toBe('poke');
    expect(r.fw.sandbox.activeLeaseCount).toBe(1);
    expect(r.runner.props.length).toBe(1);
    expect(r.runner.poseOverride?.pose).toBe('crouch');
    expect(r.ready('poke')).toBe(false); // 进行中不再就绪
    await r.run(1.2);
    expect(residue(r)).toEqual(CLEAN);
    expect(r.events).toEqual([['poke', 'start'], ['poke', 'complete']]);
    expect(s.seenTiers).toEqual(['composite']);
    expect(r.runner.states(r.fw.world)[0]).toMatchObject({ ready: false, disabledReasonKey: 'kit.skill.cooldown' });
    expect(r.runner.states(r.fw.world)[0]?.cooldownRemainingSec).toBeGreaterThan(3.5);
    // 印记在协程结束后开始渐隐
    expect(r.runner.decals[0]?.alpha).toBeLessThan(1);
    await r.run(2.1);
    expect(r.runner.decals.length).toBe(0);
  });

  it('刚演过的技能，访客马上点播：排上队，隔开那几秒就演（不回“忙着”）；访客点播过的再点也一样，不等冷却', async () => {
    const s = testSkill('poke', { meta: { cooldownSec: 60 } });
    const r = rig([s]);
    expect(r.cast({ skillId: 'poke', origin: 'auto' })).toBe('started');
    await r.run(1.2);
    expect(r.cast({ skillId: 'poke', origin: 'user' })).toBe('queued');
    expect(r.fw.bubbles.some((b) => b !== 'hide' && b.key === 'kit.skill.wait')).toBe(true);
    await r.run(0.4);
    expect(r.runner.active).toBeNull();
    expect(r.ready('poke')).toBe(false);
    await r.run(0.8);
    expect(r.runner.active?.id).toBe('poke');
    expect(r.events.filter(([, stage]) => stage === 'start')).toHaveLength(2);
    await r.run(1.2);
    await r.run(10);
    // 访客点的那次演完、离冷却结束还早：再点照样演（官网首页开场替访客点过纸飞机，访客再点不能是个哑按钮）
    expect(r.ready('poke')).toBe(false);
    expect(r.cast({ skillId: 'poke', origin: 'user' })).toBe('started');
    await r.run(1.2);
    expect(r.cast({ skillId: 'poke', origin: 'user' })).toBe('queued');
  });

  it('它自己正演着，访客点的就是这一个：放下手里的马上重新演给访客看，不再干等', async () => {
    const r = rig([testSkill('poke', { meta: { cooldownSec: 60 } })]);
    expect(r.cast({ skillId: 'poke', origin: 'auto' })).toBe('started');
    await r.run(0.3);
    r.cast({ skillId: 'poke', origin: 'user' });
    await r.run(0.1);
    expect(r.runner.active?.id).toBe('poke');
    expect(r.events.map(([, stage]) => stage)).toEqual(['start', 'aborted', 'start']);
  });

  it('技能名气泡与 skillNameBubble 偏好：它自己起手时顶一下；访客点的不顶（点的人知道是什么）', () => {
    const r = rig([testSkill('a'), testSkill('b')]);
    r.fw.setPrefs({ skillNameBubble: true });
    r.cast({ skillId: 'a', origin: 'auto' });
    // 访客自己打开的：不受一页隔一会儿才说一句的限制，也不占掉接着那句台词的份
    expect(r.fw.bubbles.find((b) => b !== 'hide' && b.key === 'skill.a')).toMatchObject({ asked: true });
    r.runner.abort();
    const u = rig([testSkill('a')]);
    u.fw.setPrefs({ skillNameBubble: true });
    u.cast({ skillId: 'a', origin: 'user' });
    expect(u.fw.bubbles.some((b) => b !== 'hide' && b.key === 'skill.a')).toBe(false);
    const q = rig([testSkill('a')]);
    q.fw.setPrefs({ skillNameBubble: false });
    q.cast({ skillId: 'a', origin: 'auto' });
    expect(q.fw.bubbles).toEqual([]);
  });

  it(`SkillFrequency：两次自主技能之间至少隔 ${String(NORMAL_GAP)}s（normal）；off 永不自主；点播不受限`, async () => {
    const r = rig([testSkill('a'), testSkill('b')]);
    expect(r.cast({ skillId: 'a', origin: 'auto' })).toBe('started');
    await r.run(1.2);
    expect(r.ready('b')).toBe(false);
    expect(r.cast({ skillId: 'b', origin: 'auto' })).toBe('rejected');
    expect(r.cast({ skillId: 'b', origin: 'user' })).toBe('started');
    await r.run(1.2);
    await r.run(NORMAL_GAP - 2);
    expect(r.ready('b')).toBe(true);
    r.fw.setPrefs({ skillFrequency: 'off' });
    expect(r.ready('b')).toBe(false);
    expect(r.cast({ skillId: 'b', origin: 'user' })).toBe('started');
  });

  it('回应访客的把戏（适合度到触发线）另算间隔：它刚自己耍过，隔一小会儿照样回应；两次回应之间也隔开；自己想耍的仍等满', async () => {
    const r = rig([testSkill('habit'), testSkill('answer', { score: 0.95 })]);
    const answers = (): boolean => r.runner.readiness(r.fw.world, r.fw.snapshot, r.loco.getState()).find((x) => x.meta.id === 'answer')?.answers === true;
    r.cast({ skillId: 'habit', origin: 'auto' });
    await r.run(2);
    expect(answers()).toBe(false);
    await r.run(REACTION_AFTER_AUTO_SEC);
    // 自己起意的仍要等满：ready 说不行，answers 说能回应
    expect(r.ready('answer')).toBe(false);
    expect(answers()).toBe(true);
    expect(r.cast({ skillId: 'answer', origin: 'auto' })).toBe('started');
    await r.run(REACTION_MIN_INTERVAL_SEC.normal - 2);
    expect(answers()).toBe(false);
    await r.run(3);
    expect(answers()).toBe(true);
    // 回应过的，自己想耍的也重新算起
    expect(r.ready('habit')).toBe(false);
    r.fw.setPrefs({ skillFrequency: 'off' });
    expect(answers()).toBe(false);
  });

  it('访客做的一件事（换了一页、离开又回来）难得一回：刚回应过他读书也照样答；两件事之间隔开，答过以后读书的那类重新算起', async () => {
    const r = rig([testSkill('read', { score: 0.95 }), testSkill('event', { score: 0.95, answersEvent: true })]);
    const answers = (id: string): boolean => r.runner.readiness(r.fw.world, r.fw.snapshot, r.loco.getState()).find((x) => x.meta.id === id)?.answers === true;
    r.cast({ skillId: 'read', origin: 'auto' });
    await r.run(2);
    expect([answers('read'), answers('event')], '刚演完，都先歇一小会儿').toEqual([false, false]);
    await r.run(REACTION_AFTER_AUTO_SEC);
    expect([answers('read'), answers('event')]).toEqual([false, true]);
    expect(r.cast({ skillId: 'event', origin: 'auto' })).toBe('started');
    await r.run(REACTION_MIN_INTERVAL_SEC.normal - 2);
    expect([answers('read'), answers('event')]).toEqual([false, false]);
    await r.run(3);
    expect([answers('read'), answers('event')]).toEqual([true, true]);
  });

  it('起了意、没走到就收场（没有空白可盖章）：什么也没演，不占间隔，过几秒就能演别的', async () => {
    const nothing = testSkill('nothing', { execute: (ctx) => {
      ctx.setStage('approach');
      return Promise.resolve();
    } });
    const r = rig([nothing, testSkill('b')]);
    expect(r.cast({ skillId: 'nothing', origin: 'auto' })).toBe('started');
    await r.run(0.2);
    expect(r.events).toEqual([['nothing', 'start'], ['nothing', 'aborted']]);
    expect(r.ready('b')).toBe(false);
    await r.run(AUTO_RETRY_SEC);
    expect(r.ready('b')).toBe(true);
  });

  it('一上来就是 off：头一次也不自主（从没演过不等于隔够了）；点播照常', () => {
    const r = rig([testSkill('a')]);
    r.fw.setPrefs({ skillFrequency: 'off' });
    expect(r.ready('a')).toBe(false);
    expect(r.cast({ skillId: 'a', origin: 'auto' })).toBe('rejected');
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('started');
  });

  it(`访客点播的技能演完后，它自己的技能隔 ${String(AUTO_AFTER_USER_SEC)}s 才就绪（刚按完“演示”的指针不该紧接着引出另一出戏）`, async () => {
    const r = rig([testSkill('a'), testSkill('b')]);
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('started');
    await r.run(1.2);
    expect(r.runner.active).toBeNull();
    expect(r.ready('b')).toBe(false);
    await r.run(AUTO_AFTER_USER_SEC - 1);
    expect(r.ready('b')).toBe(false);
    await r.run(1.2);
    expect(r.ready('b')).toBe(true);
  });

  it('访客点播的技能开演时站定不让位，一演完就告诉运动层：不让位、准它站在字前面的许可都到此为止；它自己演的没有这些', async () => {
    const r = rig([testSkill('a')]);
    let ended = 0;
    let held = 0;
    r.loco.endOverContent = () => {
      ended++;
    };
    r.loco.holdGround = () => {
      held++;
    };
    r.cast({ skillId: 'a', origin: 'auto' });
    await r.run(1.2);
    expect([held, ended]).toEqual([0, 0]);
    await r.run(60);
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('started');
    await r.run(0.5);
    expect([held, ended]).toEqual([1, 0]);
    await r.run(0.7);
    expect(ended).toBe(1);
  });

  it(`刚上场的 ${String(FIRST_AUTO_SEC)}s 里不自己演（页面一打开不同时折纸飞机、变色）；点播照常`, async () => {
    const r = rig([testSkill('a'), testSkill('b')], { firstAutoSec: FIRST_AUTO_SEC });
    expect(r.ready('a')).toBe(false);
    expect(r.cast({ skillId: 'a', origin: 'auto' })).toBe('rejected');
    await r.run(FIRST_AUTO_SEC - 0.5);
    expect(r.ready('a')).toBe(false);
    await r.run(0.6);
    expect(r.ready('a')).toBe(true);
    const u = rig([testSkill('a')], { firstAutoSec: FIRST_AUTO_SEC });
    expect(u.cast({ skillId: 'a', origin: 'user' })).toBe('started');
  });

  it('静默时机：打字、刚滚动、有选区、指针靠近目标时不就绪；点播照常', () => {
    const r = rig([testSkill('a')]);
    r.fw.snapshot = { ...r.fw.snapshot, signals: { ...r.fw.snapshot.signals, isTyping: true } };
    expect(r.ready('a')).toBe(false);
    r.fw.snapshot = { ...r.fw.snapshot, signals: { ...r.fw.snapshot.signals, isTyping: false, msSinceScroll: 100 } };
    expect(r.ready('a')).toBe(false);
    r.fw.snapshot = { ...r.fw.snapshot, signals: { ...r.fw.snapshot.signals, msSinceScroll: 10_000, pointer: { x: 300, y: 300, speed: 0, insideViewport: true } } };
    expect(r.ready('a')).toBe(false);
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('started');
  });

  it('trigger：user-only 技能不进就绪表，auto-only 技能不能点播', () => {
    const r = rig([testSkill('u', { meta: { trigger: 'user' } }), testSkill('x', { meta: { trigger: 'auto' } })]);
    const ids = r.runner.readiness(r.fw.world, r.fw.snapshot, r.loco.getState()).map((x) => x.meta.id);
    expect(ids).toEqual(['x']);
    expect(r.cast({ skillId: 'x', origin: 'user' })).toBe('rejected');
    expect(r.cast({ skillId: 'u', origin: 'auto' })).toBe('rejected');
  });

  it('适配度为 0 或目标被材质反应表排除时不就绪', () => {
    const r = rig([testSkill('zero', { score: 0 }), testSkill('glass', { verbs: ['fold'], target: 'code' })]);
    expect(r.ready('zero')).toBe(false);
    // code 材质不支持 fold：目标被过滤，分数归零
    expect(r.ready('glass')).toBe(false);
  });
});

describe('打扰配额与会话（蓝图 5.5 第 1 条、5.8）', () => {
  it('自主会话配额用尽时需要 DOM 的技能不就绪，纯覆盖层技能不受影响', () => {
    const r = rig([testSkill('dom'), testSkill('ink', { meta: { maxTier: 'overlay' }, verbs: ['mark'] })]);
    for (let i = 0; i < 4; i++) r.fw.sandbox.autoSessionStarts.push(r.fw.nowMs());
    expect(r.fw.world.domSandbox.sessionAvailable('auto')).toBe(false);
    expect(r.ready('dom')).toBe(false);
    expect(r.ready('ink')).toBe(true);
  });

  it('点播遇到会话被占：排队并说“稍等”，空出后自动开始', async () => {
    const r = rig([testSkill('a')]);
    r.fw.sandbox.openSessionSlot = 'slot-other';
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('queued');
    expect(r.fw.bubbles.some((b) => b !== 'hide' && b.key === 'kit.skill.wait')).toBe(true);
    await r.run(0.5);
    expect(r.runner.active).toBeNull();
    r.fw.sandbox.openSessionSlot = null;
    await r.run(0.1);
    expect(r.runner.active?.id).toBe('a');
    expect(r.runner.active?.origin).toBe('user');
  });

  it(`排队超过 ${String(USER_QUEUE_TIMEOUT_SEC)}s 放弃并摊手`, async () => {
    const r = rig([testSkill('a')]);
    r.fw.sandbox.openSessionSlot = 'slot-other';
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('queued');
    await r.run(USER_QUEUE_TIMEOUT_SEC + 0.2);
    expect(r.runner.active).toBeNull();
    expect(r.runner.poseOverride?.pose).toBe('shrug');
    expect(r.fw.bubbles.some((b) => b !== 'hide' && b.key === 'kit.skill.blocked')).toBe(true);
    r.fw.sandbox.openSessionSlot = null;
    await r.run(0.2);
    expect(r.runner.active).toBeNull();
  });

  it('安全裁决禁止技能时：不就绪、点播被拒并摊手；进行中的技能被中止且零残留', async () => {
    const r = rig([testSkill('a', { durationSec: 3 })]);
    r.fw.setSafety('avertGaze');
    expect(r.ready('a')).toBe(false);
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('rejected');
    expect(r.runner.poseOverride?.pose).toBe('shrug');
    r.fw.setSafety('normal');
    await r.run(2);
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('started');
    await r.run(0.5);
    r.fw.setSafety('yieldModal');
    await r.run(0.1);
    expect(residue(r)).toEqual(CLEAN);
    expect(r.events.at(-1)).toEqual(['a', 'aborted']);
  });

  it('被拎起即中止', async () => {
    const r = rig([testSkill('a', { durationSec: 3 })]);
    r.cast({ skillId: 'a', origin: 'user' });
    await r.run(0.3);
    r.loco.beginDrag(0, 0);
    await r.run(0.1);
    expect(residue(r)).toEqual(CLEAN);
    expect(r.ready('a')).toBe(false);
  });
});

describe('降级：技能拿到的 allowedTier', () => {
  it('domEffects、减动效与安全模式逐级压低；覆盖层等级不签发租约', async () => {
    const s = testSkill('a', { meta: { maxTier: 'proxy' }, verbs: ['press', 'pluck'], target: 'heading' });
    const r = rig([s]);
    const once = async (): Promise<void> => {
      r.cast({ skillId: 'a', origin: 'user' });
      await r.run(1.2);
    };
    await once();
    r.fw.sandbox.setPolicy('composite-only');
    await once();
    r.fw.sandbox.setPolicy('full');
    r.fw.setViewport({ reducedMotion: true });
    await once();
    r.fw.setViewport({ reducedMotion: false });
    r.fw.setSafety('quiet');
    await once();
    r.fw.setSafety('normal');
    r.fw.sandbox.setPolicy('off');
    await once();
    expect(s.seenTiers).toEqual(['proxy', 'composite', 'overlay', 'overlay', 'overlay']);
    expect(r.fw.sandbox.leases.length).toBe(2);
    expect(r.runner.states(r.fw.world)[0]?.degradedTo).toBe('overlay');
  });

  it('目标能力参与：不能合成的平台把技能压到覆盖层', async () => {
    const s = testSkill('a');
    const r = rig([s]);
    r.fw.snapshot = withPlatform(r.fw.snapshot, id('card-a'), { domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null } });
    r.cast({ skillId: 'a', origin: 'user' });
    await r.run(1.2);
    expect(s.seenTiers).toEqual(['overlay']);
  });
});

describe('中止（蓝图 5.6）', () => {
  it('任意时刻中止都在当帧腾出位置、零残留，并上报 aborted', async () => {
    for (const at of [0, 0.01, 0.1, 0.37, 0.5, 0.99]) {
      const r = rig([testSkill('a')]);
      r.cast({ skillId: 'a', origin: 'user' });
      await r.run(at);
      r.runner.abort();
      // 效果当帧复原，不等协程退栈
      expect(residue(r), `中止于 ${String(at)}s（同步）`).toEqual(CLEAN);
      await r.run(1 / 30);
      expect(residue(r), `中止于 ${String(at)}s`).toEqual(CLEAN);
      expect(r.events, `中止于 ${String(at)}s`).toEqual([['a', 'start'], ['a', 'aborted']]);
    }
  });

  it('点播让位：新点播中止自己正在进行的技能，等旧协程结算后再开始，绝不并行', async () => {
    const r = rig([testSkill('a', { durationSec: 3 }), testSkill('b', { target: 'card-b' })]);
    r.cast({ skillId: 'a', origin: 'user' });
    await r.run(0.2);
    expect(r.cast({ skillId: 'b', origin: 'user' })).toBe('queued');
    await r.run(0.1);
    expect(r.runner.active?.id).toBe('b');
    expect(r.fw.sandbox.activeLeaseCount).toBe(1);
    expect(r.events.map((e) => e.join(':'))).toEqual(['a:start', 'a:aborted', 'b:start']);
  });

  it(`无视中止信号的技能：${String(ABORT_SETTLE_LIMIT_SEC)}s 后按故障处理并强制回滚`, async () => {
    const stubborn = testSkill('stubborn', {
      execute: async (ctx) => {
        const s = ctx.world.domSandbox.openSession({ origin: ctx.origin, signal: new AbortController().signal });
        if (s.ok && ctx.targetPlatformId !== null) s.session.composite(ctx.targetPlatformId, { maxDurationMs: 25_000 });
        await new Promise<void>(() => undefined); // 永不结算
      },
    });
    const r = rig([stubborn]);
    r.cast({ skillId: 'stubborn', origin: 'user' });
    await r.run(0.1);
    r.runner.abort();
    await r.run(ABORT_SETTLE_LIMIT_SEC + 0.2);
    const fault = r.runner.takeFault();
    expect(fault).toBeInstanceOf(Error);
    expect(r.runner.takeFault()).toBeNull();
    expect(r.fw.sandbox.rollbacks.some((x) => x.reason === 'skill-aborted')).toBe(true);
    expect(r.events.at(-1)).toEqual(['stubborn', 'aborted']);
  });

  it('自己演的那一出很长：回应访客前的那段空档从演完算起，不是一落地就又开演', async () => {
    const r = rig([testSkill('long', { durationSec: REACTION_AFTER_AUTO_SEC - 1 }), testSkill('answer', { score: 0.95 })]);
    const answers = (): boolean => r.runner.readiness(r.fw.world, r.fw.snapshot, r.loco.getState()).find((x) => x.meta.id === 'answer')?.answers === true;
    r.cast({ skillId: 'long', origin: 'auto' });
    await r.run(REACTION_AFTER_AUTO_SEC + 1);
    expect(r.runner.active).toBeNull();
    expect(answers()).toBe(false);
    await r.run(REACTION_AFTER_AUTO_SEC);
    expect(answers()).toBe(true);
  });

  it('中止时当场叫停还在飞的滑翔（endGlide）：姿势已经换了，不能照着航线接着飞', async () => {
    const r = rig([testSkill('fly')]);
    let ended = 0;
    r.loco.endGlide = () => {
      ended++;
    };
    r.cast({ skillId: 'fly', origin: 'user' });
    await r.run(0.1);
    expect(ended).toBe(0);
    r.runner.abort();
    expect(ended).toBe(1);
  });

  it('看门狗从协程拿到结算机会起计时：同步推进期间（微任务未运行）流逝的真实时间不算技能拖延', async () => {
    const honest = testSkill('honest');
    const r = rig([honest]);
    r.cast({ skillId: 'honest', origin: 'user' });
    await r.run(0.1);
    r.runner.abort();
    // 同步连推 5 秒（模拟测试驱动一口气跑完长时模拟）：期间没有任何微任务检查点
    for (let i = 0; i < 300; i++) {
      r.fw.advance(1 / 60);
      r.runner.step(1 / 60, r.fw.world, r.fw.snapshot, r.loco.getState());
    }
    expect(r.runner.takeFault()).toBeNull();
    await r.run(0.1);
    expect(r.runner.takeFault()).toBeNull();
    expect(r.events.at(-1)).toEqual(['honest', 'aborted']);
  });

  it('协程抛出的异常交给内核的槽位熔断器', async () => {
    const r = rig([testSkill('boom', { execute: () => Promise.reject(new Error('boom')) })]);
    r.cast({ skillId: 'boom', origin: 'user' });
    await r.run(0.05);
    expect((r.runner.takeFault() as Error).message).toBe('boom');
    expect(r.runner.active).toBeNull();
  });

  it('dispose 中止一切并拒绝新施放', async () => {
    const r = rig([testSkill('a', { durationSec: 3 })]);
    r.cast({ skillId: 'a', origin: 'user' });
    r.runner.dispose();
    await r.run(0.1);
    expect(residue(r)).toEqual(CLEAN);
    expect(r.cast({ skillId: 'a', origin: 'user' })).toBe('rejected');
    expect(r.runner.decals.length).toBe(0);
  });
});

describe('等到达', () => {
  it('协程刚下移动指令就等到达：拿上一帧的运动快照不会当场判到，要等真的走完', async () => {
    const fw = createFakeWorld();
    const base = createFakeLocomotion(fw);
    // 走一段要 0.5 秒的运动件：moveToPoint 之后在途，step 推进到点
    let left = 0;
    let state = base.getState();
    const loco = {
      ...base,
      getState: () => state,
      moveToPoint(x: number) {
        left = 0.5;
        state = { ...state, x, inTransit: true };
        return true;
      },
      step(dt: number) {
        left = Math.max(0, left - dt);
        if (left === 0) state = { ...state, inTransit: false };
        return state;
      },
    };
    const got: Array<[number, boolean]> = [];
    let t = 0;
    const s = testSkill('walk', {
      target: null,
      execute: async (ctx) => {
        await ctx.waitSeconds(0.2);
        ctx.locomotion.moveToPoint(ctx.locomotion.getState().x + 200);
        const ok = await ctx.waitUntilArrived(5);
        got.push([t, ok]);
      },
    });
    const runner = new SkillRunner({ skills: [s], locomotion: loco, puppet: () => createFakePuppet(), now: () => fw.nowMs() });
    expect(runner.cast({ skillId: 'walk', origin: 'user' }, fw.world, fw.snapshot, loco.getState())).toBe('started');
    // 宠物件的顺序：技能步进拿上一帧运动步进后的快照，再推进运动；协程在两帧之间（微任务里）继续
    let prev = loco.getState();
    for (; t < 1.5; t += DT) {
      fw.advance(DT);
      runner.step(DT, fw.world, fw.snapshot, prev);
      prev = loco.step(DT);
      await flushMicrotasks();
    }
    expect(got.length).toBe(1);
    expect(got[0]?.[1]).toBe(true);
    // 0.2 秒起步，走 0.5 秒：不早于 0.7 秒到达
    expect(got[0]?.[0]).toBeGreaterThanOrEqual(0.7 - 1e-6);
  });

  it('上一出还倒挂在那儿不动，访客点了就地演的：先叫身子爬回去，站稳了才接着演，不挂着演', async () => {
    const fw = createFakeWorld();
    let state: ReturnType<ReturnType<typeof createFakeLocomotion>['getState']> = { ...createFakeLocomotion(fw).getState(), stance: 'climbing', anchorPlatformId: null, inTransit: false };
    let left = Infinity;
    // 挂着不动，收到停下的指令才花 1 秒爬回台面
    const loco = {
      ...createFakeLocomotion(fw),
      getState: () => state,
      abortTransit() {
        left = 1;
        state = { ...state, inTransit: true };
      },
    };
    const got: string[] = [];
    const s = testSkill('here', {
      target: null,
      execute: async (ctx) => {
        ctx.setStage('windup');
        await ctx.waitSeconds(0.3);
        got.push(state.stance);
      },
    });
    const runner = new SkillRunner({ skills: [s], locomotion: loco, puppet: () => createFakePuppet(), now: () => fw.nowMs() });
    expect(runner.cast({ skillId: 'here', origin: 'user' }, fw.world, fw.snapshot, state)).toBe('started');
    for (let t = 0; t < 3; t += DT) {
      fw.advance(DT);
      runner.step(DT, fw.world, fw.snapshot, state);
      left -= DT;
      if (left <= 0) state = { ...state, stance: 'grounded', inTransit: false };
      await flushMicrotasks();
    }
    expect(got).toEqual(['grounded']);
  });
});

describe('接触标记与目标选择', () => {
  it('躯体支持的标记按事件到达；不支持的标记以短延时代替；超时返回 false', async () => {
    const got: Array<[string, boolean]> = [];
    const s = testSkill('m', {
      execute: async (ctx) => {
        got.push(['handHit', await ctx.waitForMarker('handHit', 1)]);
        got.push(['grabClose', await ctx.waitForMarker('grabClose', 1)]);
      },
    });
    const r = rig([s]);
    r.cast({ skillId: 'm', origin: 'user' });
    await r.run(0.1);
    r.puppet.emit('handHit');
    await r.run(1.1); // grabClose 由替身支持但不发出：超时
    expect(got).toEqual([['handHit', true], ['grabClose', false]]);

    const partial = rig([s]);
    (partial.puppet.capabilities as { markers: unknown }).markers = [];
    got.length = 0;
    partial.cast({ skillId: 'm', origin: 'user' });
    await partial.run(MARKER_FALLBACK_SEC * 2 + 0.1);
    expect(got).toEqual([['handHit', true], ['grabClose', true]]);
  });

  it('选目标候选：先过材质反应表，再交技能自己的 canTarget', () => {
    const s = testSkill('p', { verbs: ['pluck'], canTarget: (pid) => (pid === id('card-a') ? { reasonKey: 'skill.p.tooShort' } : true) });
    const r = rig([s]);
    const c = Object.fromEntries(r.runner.candidates('p', r.fw.world, r.fw.snapshot, r.loco.getState()).map((x) => [x.id, x.ok]));
    expect(c[id('heading')]).toBe(true);
    expect(c[id('card-a')]).toEqual({ reasonKey: 'skill.p.tooShort' });
    expect(c[id('code')]).toEqual({ reasonKey: 'kit.target.material' });
    expect(c[id('ground')]).toEqual({ reasonKey: 'kit.target.material' });
    expect(r.runner.candidates('nope', r.fw.world, r.fw.snapshot, r.loco.getState())).toEqual([]);
  });

  describe('总在最前面的条（手机标签栏、Cookie 横幅）盖着的地方', () => {
    const bar = { x: 0, y: 700, width: 1280, height: 100 };
    const snapshot = createSnapshot({
      platforms: [
        ...defaultPlatforms(1280, 800),
        platform('tabs', bar, { isFixed: true }),
        platform('in-tabs', { x: 40, y: 720, width: 200, height: 40 }, { isFixed: true }),
        platform('peeking', { x: 300, y: 640, width: 300, height: 140 }),
        platform('tucked', { x: 700, y: 710, width: 300, height: 80 }),
        platform('sliver', { x: 1040, y: 675, width: 200, height: 70 }),
        platform('line', { x: 300, y: 684, width: 300, height: 26 }),
        platform('below', { x: 700, y: 900, width: 300, height: 80 }),
      ],
      occluders: [{ id: id('tabs'), scrollParentId: null, rect: bar, borderRadius: 0, zOrder: 50, alwaysFront: true }],
    });
    const offered = (verbs: readonly InteractionVerb[], userTargeting = true, snap: PageSnapshot = snapshot): string[] => {
      const r = rig([testSkill('s', { verbs, meta: { userTargeting } })], { snapshot: snap });
      return r.runner.candidates('s', r.fw.world, snap, r.loco.getState()).flatMap((c) => (c.ok === true ? [c.id] : []));
    };

    it.each([['mark'], ['fold', 'mark'], ['lens']] as const)('画在目标上头的（%s）：看不见的不给选，点名也不去，说一句；露着的地方够画的、窗口外面的、没有条的时候照给', (...verbs) => {
      const now = offered(verbs);
      for (const hidden of ['tabs', 'in-tabs', 'tucked', 'sliver']) expect(now).not.toContain(id(hidden));
      for (const seen of ['card-a', 'peeking', 'line', 'below']) expect(now).toContain(id(seen));
      // 别处一个也没少
      const bare = offered(verbs, true, { ...snapshot, occluders: [] });
      expect(now).toEqual(bare.filter((c) => !['tabs', 'in-tabs', 'tucked', 'sliver'].some((x) => c === id(x))));
      const r = rig([testSkill('s', { verbs, meta: { userTargeting: true } })], { snapshot });
      expect(r.cast({ skillId: 's', targetId: id('tabs'), origin: 'user' })).toBe('rejected');
      expect(r.fw.bubbles.some((b) => b !== 'hide' && b.key === 'kit.skill.noTarget')).toBe(true);
    });

    it('自己落上去的（纸飞机）、动网页自己元素的、在自己身上演的：照给', () => {
      for (const c of [offered([]), offered(['tilt']), offered(['mark'], false)]) expect(c).toContain(id('tabs'));
    });

    it('技能自己挑目标：不挑盖着的', () => {
      const r = rig([]);
      const at = { ...r.loco.getState(), x: 850, y: 700, anchorPlatformId: id('tabs') };
      expect(['tabs', 'in-tabs', 'tucked', 'sliver'].map(id)).not.toContain(pickTarget(['mark'], snapshot, at, { allowAnchored: true }).targetId);
      expect(pickTarget(['mark'], { ...snapshot, occluders: [] }, at, { allowAnchored: true, filter: (p) => p.id === id('tabs') }).targetId).toBe(id('tabs'));
      expect(pickTarget(['mark'], snapshot, at, { allowAnchored: true, filter: (p) => p.id === id('tabs') }).targetId).toBeNull();
    });
  });

  it('点播指定的目标不合法：摊手并说明', () => {
    const r = rig([testSkill('p', { verbs: ['pluck'] })]);
    expect(r.cast({ skillId: 'p', targetId: id('code'), origin: 'user' })).toBe('rejected');
    expect(r.fw.bubbles.some((b) => b !== 'hide' && b.key === 'kit.skill.noTarget')).toBe(true);
  });

  it('技能自己说得出为什么不行、宠物词典里也有这句：就说这句', () => {
    for (const known of [true, false]) {
      const fw = createFakeWorld();
      const loco = createFakeLocomotion(fw);
      const s = testSkill('p', { verbs: ['pluck'], canTarget: () => ({ reasonKey: 'reason.words' }) });
      const runner = new SkillRunner({ skills: [s], locomotion: loco, puppet: () => createFakePuppet(), hasLine: (k) => known && k === 'reason.words', now: () => fw.nowMs() });
      const target = fw.snapshot.platforms.find((p) => p.semantic === 'heading')?.id ?? id('heading');
      expect(runner.cast({ skillId: 'p', targetId: target, origin: 'user' }, fw.world, fw.snapshot, loco.getState())).toBe('rejected');
      expect(fw.bubbles.find((b) => b !== 'hide')).toMatchObject({ key: known ? 'reason.words' : 'kit.skill.noTarget' });
    }
  });

  it('宠物词典有 line.skill.* 时优先说角色化台词，{verb} 取宠物的动词名', () => {
    const fw = createFakeWorld();
    const loco = createFakeLocomotion(fw);
    const puppet = createFakePuppet();
    const own = new Set(['line.skill.noTarget', 'verb.pluck']);
    const runner = new SkillRunner({ skills: [testSkill('p', { verbs: ['pluck'] })], locomotion: loco, puppet: () => puppet, hasLine: (k) => own.has(k), now: () => fw.nowMs() });
    expect(runner.cast({ skillId: 'p', targetId: id('code'), origin: 'user' }, fw.world, fw.snapshot, loco.getState())).toBe('rejected');
    expect(fw.bubbles.find((b) => b !== 'hide')).toMatchObject({ key: 'line.skill.noTarget', params: { verb: 'verb.pluck' } });
    runner.sayInterrupted(fw.world);
    expect(fw.bubbles.at(-1)).toMatchObject({ key: 'kit.skill.interrupted' });
  });

  it('宠物词典里没有这个技能的动词：说通用的句子，不把 {verb} 或英文动词露出来', () => {
    const fw = createFakeWorld();
    const loco = createFakeLocomotion(fw);
    const puppet = createFakePuppet();
    const own = new Set(['line.skill.noTarget']);
    const runner = new SkillRunner({ skills: [testSkill('p', { verbs: ['pluck'] })], locomotion: loco, puppet: () => puppet, hasLine: (k) => own.has(k), now: () => fw.nowMs() });
    expect(runner.cast({ skillId: 'p', targetId: id('code'), origin: 'user' }, fw.world, fw.snapshot, loco.getState())).toBe('rejected');
    const said = fw.bubbles.find((b) => b !== 'hide');
    expect(said).toMatchObject({ key: 'kit.skill.noTarget' });
    expect(said).not.toHaveProperty('params.verb');
  });

  it('锚定平台规则：宠物站在卡片上时，卡片只能被 press / bump', () => {
    const r = rig([testSkill('fold', { verbs: ['fold'] }), testSkill('press', { verbs: ['press'] })]);
    r.loco.navigateToPlatform(id('card-a'));
    const fold = Object.fromEntries(r.runner.candidates('fold', r.fw.world, r.fw.snapshot, r.loco.getState()).map((x) => [x.id, x.ok]));
    const press = Object.fromEntries(r.runner.candidates('press', r.fw.world, r.fw.snapshot, r.loco.getState()).map((x) => [x.id, x.ok]));
    expect(fold[id('card-a')]).toEqual({ reasonKey: 'kit.target.anchored' });
    expect(fold[id('card-b')]).toBe(true);
    expect(press[id('card-a')]).toBe(true);
  });

  it('动手前自己会从目标上走下来的技能（leavesTarget）：脚下那块也能点；自主施放照旧不挑脚下的', async () => {
    const verbs = ['fold'] as const;
    const r = rig([testSkill('stays', { verbs }), testSkill('leaves', { verbs, leavesTarget: true })]);
    r.loco.navigateToPlatform(id('card-a'));
    await r.run(3);
    expect(r.loco.getState().anchorPlatformId).toBe(id('card-a'));
    expect(r.cast({ skillId: 'stays', targetId: id('card-a'), origin: 'user' })).toBe('rejected');
    expect(r.runner.candidates('leaves', r.fw.world, r.fw.snapshot, r.loco.getState()).find((c) => c.id === id('card-a'))?.ok).toBe(true);
    expect(r.ready('leaves')).toBe(false);
    expect(r.cast({ skillId: 'leaves', targetId: id('card-a'), origin: 'user' })).toBe('started');
  });

  it('停在“走过去”就收场的（到不了目标）报中止，不报演完；没说过自己在哪一步的照旧算演完', async () => {
    const gaveUp = testSkill('gave-up', {
      execute: async (ctx) => {
        ctx.setStage('approach');
        await ctx.waitSeconds(0.2);
      },
    });
    const silent = testSkill('silent', { execute: (ctx) => ctx.waitSeconds(0.2) });
    const r = rig([gaveUp, silent]);
    r.cast({ skillId: 'gave-up', origin: 'user' });
    await r.run(1);
    r.cast({ skillId: 'silent', origin: 'user' });
    await r.run(1);
    expect(r.events).toEqual([
      ['gave-up', 'start'],
      ['gave-up', 'aborted'],
      ['silent', 'start'],
      ['silent', 'complete'],
    ]);
  });

  it('访客点了名、它却到不了：说一句够不着，不一声不响地走开；它自己想演没演成的不说', async () => {
    const gaveUp = (): ReturnType<typeof testSkill> =>
      testSkill('gave-up', {
        execute: async (ctx) => {
          ctx.setStage('approach');
          await ctx.waitSeconds(0.2);
        },
      });
    const said = async (origin: 'user' | 'auto'): Promise<boolean> => {
      const r = rig([gaveUp()]);
      r.cast({ skillId: 'gave-up', origin });
      await r.run(1);
      return r.fw.bubbles.some((b) => b !== 'hide' && b.key === 'kit.skill.outOfReach');
    };
    expect([await said('user'), await said('auto')]).toEqual([true, false]);
  });

  it('推掉访客点的，那句回话不是可省的闲话：头顶压着字也得说；技能名、“稍等”这些照旧可省', async () => {
    const gaveUp = testSkill('gave-up', {
      execute: async (ctx) => {
        ctx.setStage('approach');
        await ctx.waitSeconds(0.2);
      },
    });
    const r = rig([gaveUp, testSkill('nowhere', { score: 0 }), testSkill('busy', { meta: { cooldownSec: 5 } })]);
    const show = vi.spyOn(r.fw.world.bubble, 'show');
    r.cast({ skillId: 'gave-up', origin: 'user' });
    await r.run(1);
    r.cast({ skillId: 'nowhere', origin: 'user' });
    await r.run(0.1);
    r.cast({ skillId: 'busy', origin: 'user' });
    r.cast({ skillId: 'busy', origin: 'user' });
    // asked：网页滚得它出了窗口，回话跟着收起
    expect(show.mock.calls.map(([, , o]) => [o.key, o.optional === true, o.asked === true])).toEqual([
      ['kit.skill.outOfReach', false, true],
      ['kit.skill.noTarget', false, true],
      ['kit.skill.wait', true, false],
    ]);
  });
});
