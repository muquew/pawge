import type { BrainDecision, MindAdapter, PuppetFrameInput, SkillDefinition } from '@pawge/contracts';
import { createModularPet, FIRST_AUTO_SEC } from '@pawge/kit-skills';
import { createFakeWorld, createSnapshot, describePetModuleConformance, describeSkillConformance, entityId, platform, withSeededRandom, type FakeWorld } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BoxMind, BoxPuppet, DUMMY_CHARACTER, DUMMY_CONFIG } from '../src/index.js';

/** 经 createModularPet 组装的灰盒 + 一个按压技能：验证粘合层把技能、安全裁决与内核事件串起来 */
function pressSkill(opts: { signature?: boolean; durationSec?: number } = {}): SkillDefinition {
  return {
    meta: { id: 'press', nameKey: 'skill.press', maxTier: 'composite', trigger: 'both', cooldownSec: 2, signature: opts.signature ?? true },
    verbs: ['press'],
    scoreSuitability: () => ({ targetId: entityId('card-a'), score: 0.9 }),
    async execute(ctx) {
      ctx.setStage('windup');
      ctx.setPoseAndExpr('press', 'happy');
      const off = ctx.registerRenderLayer({ renderForegroundProps: () => null });
      const s = ctx.allowedTier === 'overlay' || ctx.targetPlatformId === null ? null : ctx.world.domSandbox.openSession({ origin: ctx.origin, signal: ctx.signal });
      try {
        if (s?.ok && ctx.targetPlatformId !== null) s.session.composite(ctx.targetPlatformId, { maxDurationMs: 4000 });
        ctx.setStage('sustain');
        await ctx.waitSeconds(opts.durationSec ?? 1);
      } finally {
        if (s?.ok) s.session.close();
        off();
      }
    },
  };
}

function skilledBox(skills: ReadonlyArray<SkillDefinition> = [pressSkill()], mind?: () => MindAdapter): ReturnType<typeof createModularPet> {
  return createModularPet({ ...DUMMY_CONFIG, skills, ...(mind ? { createMind: mind } : {}) });
}

async function run(pet: ReturnType<typeof createModularPet>, fw: FakeWorld, seconds: number, fps = 60): Promise<void> {
  const dt = 1 / fps;
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    fw.advance(dt);
    pet.update(dt, fw.world);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
}

describePetModuleConformance('dummy-box + 技能（createModularPet）', { create: () => skilledBox(), character: DUMMY_CHARACTER });
describeSkillConformance('dummy-box press', { create: () => pressSkill() });

describe('createModularPet 粘合层（实施计划 P2.2）', () => {
  it('双击清醒的宠物点播招牌技能；技能生命周期经 emitState.skillEvent 上报', async () => {
    const pet = skilledBox();
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.5);
    pet.onInteraction({ type: 'doubleTap', x: 0, y: 0 }, fw.world);
    await run(pet, fw, 0.1);
    expect(pet.getInspectState().activeSkill?.id).toBe('press');
    expect(fw.sandbox.activeLeaseCount).toBe(1);
    await run(pet, fw, 1.5);
    const events = fw.states.flatMap((s) => (s.skillEvent ? [`${s.skillEvent.skillId}:${s.skillEvent.stage}`] : []));
    expect(events).toEqual(['press:start', 'press:complete']);
    expect(fw.sandbox.activeLeaseCount).toBe(0);
    expect(pet.getSkillStates()[0]).toMatchObject({ id: 'press', disabledReasonKey: 'kit.skill.cooldown' });
    pet.unmount();
  });

  it('站长点名去一块刚出现的台面（这一刻感知才认得它）：照样认得、走过去', async () => {
    const pet = skilledBox();
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.3);
    // 演示卡片刚打开：台面这一刻才进快照，运动层还没步进过
    fw.snapshot = { ...fw.snapshot, platforms: [...fw.snapshot.platforms, platform('fresh', { x: 600, y: 400, width: 200, height: 60 })] };
    expect(pet.onDirectorCommand({ type: 'goToPlatform', targetId: entityId('fresh') }, fw.world)).toBe(true);
    pet.unmount();
  });

  it('双击熟睡的宠物只唤醒它，不点播技能', async () => {
    const pet = skilledBox();
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.3);
    expect(pet.onDirectorCommand({ type: 'rest', asleep: true }, fw.world)).toBe(true);
    await run(pet, fw, 0.3);
    expect(fw.lastState().stance).toBe('sleeping');
    pet.onInteraction({ type: 'doubleTap', x: 0, y: 0 }, fw.world);
    await run(pet, fw, 0.2);
    expect(pet.getInspectState().activeSkill).toBeNull();
    expect(fw.lastState().stance).not.toBe('sleeping');
    pet.unmount();
  });

  it('拎起与安全裁决打断技能：当帧零残留并上报 aborted；安全强制姿态压过技能姿态', async () => {
    const pet = skilledBox([pressSkill({ durationSec: 5 })]);
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.3);
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, fw.world)).toBe(true);
    await run(pet, fw, 0.3);
    expect(fw.lastState().action).toBe('press');
    fw.setSafety('avertGaze');
    await run(pet, fw, 1 / 60);
    expect(fw.sandbox.activeLeaseCount).toBe(0);
    expect(pet.getInspectState().activeSkill).toBeNull();
    expect(fw.states.at(-1)?.safetyAck).toBe('avertGaze');
    fw.setSafety('normal');
    await run(pet, fw, 2.5);
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, fw.world)).toBe(true);
    await run(pet, fw, 0.2);
    pet.onInteraction({ type: 'grabStart', x: 200, y: 700 }, fw.world);
    await run(pet, fw, 1 / 60);
    expect(fw.sandbox.activeLeaseCount).toBe(0);
    const stages = fw.states.flatMap((s) => (s.skillEvent ? [s.skillEvent.stage] : []));
    expect(stages).toEqual(['start', 'aborted', 'start', 'aborted']);
    pet.unmount();
  });

  it('大脑只能在就绪表里选技能；外接规划返回不就绪的技能被丢弃', async () => {
    const plans: Array<ReadonlyArray<string>> = [];
    let answer: BrainDecision | null = { type: 'castSkill', skillId: 'press', targetPlatformId: entityId('card-a') };
    const mind = (): MindAdapter => {
      const base = new BoxMind();
      return Object.assign(base, {
        step: (dt: number, ctx: Parameters<MindAdapter['step']>[1]) => {
          const out = BoxMind.prototype.step.call(base, dt, ctx);
          return { ...out, decision: null };
        },
        plan: (ctx: Parameters<NonNullable<MindAdapter['plan']>>[0]) => {
          plans.push(ctx.availableSkills.filter((s) => s.ready).map((s) => s.meta.id));
          return Promise.resolve(answer);
        },
      });
    };
    const pet = skilledBox([pressSkill()], mind);
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    fw.setPrefs({ skillFrequency: 'lively' });
    // 刚上场的几秒不自己演：那几秒里的规划拿到的就绪表是空的
    await run(pet, fw, FIRST_AUTO_SEC - 0.2);
    expect(plans.every((p) => p.length === 0)).toBe(true);
    plans.length = 0;
    await run(pet, fw, 0.4);
    expect(plans[0]).toEqual(['press']);
    expect(pet.getInspectState().activeSkill?.id).toBe('press');
    await run(pet, fw, 1.5);
    // 第二次规划时技能在冷却：返回它会被丢弃
    answer = { type: 'castSkill', skillId: 'press', targetPlatformId: entityId('card-a') };
    fw.snapshot = { ...fw.snapshot, signals: { ...fw.snapshot.signals, isTyping: true } };
    await run(pet, fw, 8.5);
    expect(plans.length).toBeGreaterThanOrEqual(2);
    expect(plans[1]).toEqual([]);
    const starts = fw.states.filter((s) => s.skillEvent?.stage === 'start').length;
    expect(starts).toBe(1);
    pet.unmount();
  });

  it('访客点名的技能不被大脑的问好、社交打断，演完前台词也不插嘴', async () => {
    // 每帧都想挥手问好（P2）的大脑
    const mind = (): MindAdapter => {
      const base = new BoxMind();
      return Object.assign(base, {
        step: (dt: number, ctx: Parameters<MindAdapter['step']>[1]) => {
          const out = BoxMind.prototype.step.call(base, dt, ctx);
          return { ...out, decision: { type: 'pose', pose: 'wave', expression: 'happy', gaze: null, durationSec: 2 }, interruptPriority: 2, say: { key: 'line.hello.first', durationMs: 2600 } } as const;
        },
      });
    };
    const pet = skilledBox([pressSkill({ signature: true, durationSec: 1.2 })], mind);
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.2);
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', targetId: entityId('card-a'), origin: 'user' }, fw.world)).toBe(true);
    await run(pet, fw, 0.1);
    expect(pet.getInspectState().activeSkill?.id).toBe('press');
    const bubbles = fw.bubbles.length;
    await run(pet, fw, 1);
    expect(fw.bubbles.slice(bubbles).some((b) => b !== 'hide' && b.key === 'line.hello.first')).toBe(false);
    await run(pet, fw, 1);
    const stages = fw.states.flatMap((s) => (s.skillEvent ? [s.skillEvent.stage] : []));
    expect(stages).toEqual(['start', 'complete']);
    pet.unmount();
  });

  it('选目标候选与技能表经 PetModule 暴露；未知技能指令返回 false', async () => {
    const pet = skilledBox();
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.1);
    expect(pet.getSkills().map((s) => s.id)).toEqual(['press']);
    const c = Object.fromEntries(pet.getTargetCandidates('press').map((x) => [x.id, x.ok]));
    expect(c[entityId('card-a')]).toBe(true);
    expect(c[entityId('ground')]).toEqual({ reasonKey: 'kit.target.material' });
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'nope', origin: 'user' }, fw.world)).toBe(false);
    // 引擎文案并入宠物词典
    expect(pet.meta.locales?.[pet.meta.defaultLocale]?.['kit.skill.wait']).toBeTruthy();
    pet.unmount();
  });

  it('自主生活 300s：技能会被自主施放，且任何时刻租约都不越过会话上限、结束后零残留', async () => {
    await withSeededRandom(11, async () => {
      const pet = skilledBox();
      const fw = createFakeWorld();
      fw.setPrefs({ skillFrequency: 'lively' });
      await pet.mount(fw.world);
      let maxLeases = 0;
      for (let t = 0; t < 300; t += 1) {
        await run(pet, fw, 1, 30);
        maxLeases = Math.max(maxLeases, fw.sandbox.activeLeaseCount);
      }
      expect(fw.states.some((s) => s.skillEvent?.stage === 'start')).toBe(true);
      expect(maxLeases).toBeLessThanOrEqual(1);
      pet.unmount();
      expect(fw.sandbox.activeLeaseCount).toBe(0);
    });
  });
});

describe('姿态个性化 poseStyle（蓝图 2.5.2）', () => {
  class SitMind extends BoxMind {
    #sent = false;
    override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
      const out = super.step(dt, ctx);
      if (this.#sent) return { ...out, decision: null };
      this.#sent = true;
      const decision: BrainDecision = { type: 'pose', pose: 'sit', expression: 'neutral', gaze: null, durationSec: 5 };
      return { ...out, decision };
    }
  }

  it('通用姿态按概率换成指定姿态；概率为 0 时保留原姿态', async () => {
    for (const [weight, expected] of [[1, 'wave'], [0, 'sit']] as const) {
      const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new SitMind(), poseStyle: { sit: [['wave', weight]] } });
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      await run(pet, fw, 0.5);
      expect(fw.states.at(-1)?.action).toBe(expected);
      pet.unmount();
    }
  });
});

describe('按场合挑姿态与随台面变色', () => {
  class SitMind extends BoxMind {
    #sent = false;
    override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
      const out = super.step(dt, ctx);
      if (this.#sent) return { ...out, decision: null };
      this.#sent = true;
      const decision: BrainDecision = { type: 'pose', pose: 'sit', expression: 'neutral', gaze: null, durationSec: 5 };
      return { ...out, decision };
    }
  }

  /** 不再自己拿主意的大脑：睡下后不会被新的决策叫醒 */
  class QuietMind extends BoxMind {
    override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
      return { ...super.step(dt, ctx), decision: null };
    }
  }

  class SpyPuppet extends BoxPuppet {
    readonly inputs: PuppetFrameInput[] = [];
    override step(dt: number, input: PuppetFrameInput): void {
      this.inputs.push(input);
      super.step(dt, input);
    }
  }

  it('stylePose 看场合先挑：返回私有姿态就用它，返回 null 时退回 poseStyle 概率表', async () => {
    for (const [onPlatform, expected] of [[true, 'wave'], [false, 'press']] as const) {
      const pet = createModularPet({
        ...DUMMY_CONFIG,
        skills: [],
        createMind: () => new SitMind(),
        stylePose: (pose, { loco }) => (pose === 'sit' && onPlatform && loco.anchorPlatformId !== null ? 'wave' : null),
        poseStyle: { sit: [['press', 1]] },
      });
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      await run(pet, fw, 0.5);
      expect(fw.states.at(-1)?.action).toBe(expected);
      pet.unmount();
    }
  });

  it('surfaceTint：睡得越久越接近脚下台面的颜色（封顶 sleepMax），醒来立刻褪掉', async () => {
    let puppet: SpyPuppet | null = null;
    const pet = createModularPet({
      ...DUMMY_CONFIG,
      skills: [],
      createMind: () => new QuietMind(),
      createPuppet: () => (puppet = new SpyPuppet({ character: DUMMY_CHARACTER })),
      surfaceTint: { sleepSec: 2, sleepMax: 0.8, poses: { coverEyes: 1 } },
    });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.3);
    const spy = puppet as SpyPuppet | null;
    if (!spy) throw new Error('puppet not created');
    expect(spy.inputs.at(-1)?.paletteOverride ?? null).toBeNull();
    expect(pet.onDirectorCommand({ type: 'rest', asleep: true }, fw.world)).toBe(true);
    await run(pet, fw, 1);
    const early = spy.inputs.at(-1);
    expect(early?.paletteOverride).toEqual([255, 255, 255]);
    expect(early?.paletteStrength ?? 0).toBeGreaterThan(0.2);
    expect(early?.paletteStrength ?? 1).toBeLessThan(0.6);
    await run(pet, fw, 3);
    expect(spy.inputs.at(-1)?.paletteStrength).toBeCloseTo(0.8, 5);
    pet.onInteraction({ type: 'doubleTap', x: 0, y: 0 }, fw.world);
    await run(pet, fw, 0.1);
    expect(spy.inputs.at(-1)?.paletteOverride ?? null).toBeNull();
    pet.unmount();
  });

  /** 减动效：spy 看画到身子上的姿势和脸 */
  async function calm(skills: ReadonlyArray<SkillDefinition>, mind: () => MindAdapter = () => new QuietMind()): Promise<{ pet: ReturnType<typeof createModularPet>; fw: FakeWorld; spy: SpyPuppet }> {
    let puppet: SpyPuppet | null = null;
    const pet = createModularPet({ ...DUMMY_CONFIG, skills, createMind: mind, createPuppet: () => (puppet = new SpyPuppet({ character: DUMMY_CHARACTER })) });
    const fw = createFakeWorld();
    fw.setViewport({ reducedMotion: true });
    fw.setSafety('quiet');
    await pet.mount(fw.world);
    await run(pet, fw, 2);
    const spy = puppet as SpyPuppet | null;
    if (!spy) throw new Error('puppet not created');
    expect(spy.inputs.at(-1)).toMatchObject({ pose: 'sit', expression: 'neutral' });
    return { pet, fw, spy };
  }

  it('减动效时访客点的戏还是它在演：手上摆着这出戏的姿势和表情，演完接着安静坐着；最后欢呼的只站着笑，不蹦', async () => {
    const show: SkillDefinition = {
      ...pressSkill(),
      async execute(ctx) {
        ctx.setPoseAndExpr('press', 'focused');
        await ctx.waitSeconds(1);
        ctx.setPoseAndExpr('cheer', 'joy');
        await ctx.waitSeconds(1);
      },
    };
    const { pet, fw, spy } = await calm([show]);
    const from = spy.inputs.length;
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, fw.world)).toBe(true);
    await run(pet, fw, 4);
    const during = spy.inputs.slice(from);
    expect(during.filter((i) => i.pose === 'press' && i.expression === 'focused').length).toBeGreaterThan(50);
    expect(during.filter((i) => i.pose === 'idle' && i.expression === 'joy').length).toBeGreaterThan(50);
    expect(during.filter((i) => i.pose === 'cheer')).toHaveLength(0);
    expect(spy.inputs.at(-1)).toMatchObject({ pose: 'sit', expression: 'neutral' });
    pet.unmount();
  });

  it('减动效时摸它：照样坐着，脸上看得出来；不是在回应访客的，脸还是安静的', async () => {
    let feel: { expression: string; reacting: boolean } = { expression: 'joy', reacting: false };
    class FeelingMind extends QuietMind {
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        return { ...super.step(dt, ctx), ...feel };
      }
    }
    const { pet, fw, spy } = await calm([], () => new FeelingMind());
    feel = { expression: 'love', reacting: true };
    await run(pet, fw, 0.5);
    expect(spy.inputs.at(-1)).toMatchObject({ pose: 'sit', expression: 'love' });
    // 要它捂眼、让路的时候，捂眼的脸不让位
    fw.setSafety('avertGaze');
    await run(pet, fw, 0.5);
    expect(spy.inputs.at(-1)?.expression).toBe('shy');
    pet.unmount();
  });

  it('睡着时被点名演技能：先醒过来，走过去和演完都不带睡脸，也不躺回睡姿', async () => {
    class WakeSpyMind extends QuietMind {
      woken = 0;
      wake(): void {
        this.woken++;
      }
    }
    /** 先走一段再摆姿势的技能：走的这段用的是平常的走路表情 */
    const walkThenPress: SkillDefinition = {
      ...pressSkill(),
      async execute(ctx) {
        ctx.setStage('approach');
        const { x } = ctx.locomotion.getState(); // 出生点是随机的：往窗口中间那头走，不然可能一步就走到头
        if (ctx.locomotion.moveToPoint(x < fw.world.viewport.width / 2 ? x + 160 : x - 160)) await ctx.waitUntilArrived(4);
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('press', 'happy');
        await ctx.waitSeconds(0.5);
      },
    };
    let mind: WakeSpyMind | null = null;
    let puppet: SpyPuppet | null = null;
    const pet = createModularPet({
      ...DUMMY_CONFIG,
      skills: [walkThenPress],
      createMind: () => (mind = new WakeSpyMind()),
      createPuppet: () => (puppet = new SpyPuppet({ character: DUMMY_CHARACTER })),
    });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.3);
    expect(pet.onDirectorCommand({ type: 'rest', asleep: true }, fw.world)).toBe(true);
    await run(pet, fw, 0.5);
    const spy = puppet as SpyPuppet | null;
    if (!spy) throw new Error('puppet not created');
    expect(spy.inputs.at(-1)?.expression).toBe('sleepy');
    const from = spy.inputs.length;
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, fw.world)).toBe(true);
    expect((mind as WakeSpyMind | null)?.woken).toBe(1);
    await run(pet, fw, 3);
    const during = spy.inputs.slice(from);
    expect(during.some((i) => i.pose === 'walk')).toBe(true);
    expect(during.filter((i) => i.expression === 'sleepy')).toHaveLength(0);
    expect(during.filter((i) => i.pose === 'sleep')).toHaveLength(0);
    expect(fw.lastState().stance).not.toBe('sleeping');
    pet.unmount();
  });

  it('自己睡下的，睡多久睡姿就摆多久，不到半分钟就闭着眼站起来；叫醒了就收', async () => {
    class DozeMind extends BoxMind {
      doze: 'yes' | 'done' | 'no' = 'no';
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const out = super.step(dt, ctx);
        const now = this.doze === 'yes';
        if (now) this.doze = 'done';
        return { ...out, decision: now ? { type: 'sleep' } : null };
      }
    }
    const mind = new DozeMind();
    let puppet: SpyPuppet | null = null;
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => mind, createPuppet: () => (puppet = new SpyPuppet({ character: DUMMY_CHARACTER })) });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.3);
    mind.doze = 'yes';
    await run(pet, fw, 1);
    const spy = puppet as SpyPuppet | null;
    if (!spy) throw new Error('puppet not created');
    const asleep = spy.inputs.at(-1)?.pose;
    expect(asleep).not.toBe('idle');
    await run(pet, fw, 45);
    expect(fw.lastState().stance).toBe('sleeping');
    expect(spy.inputs.at(-1)?.pose).toBe(asleep);
    expect(pet.onDirectorCommand({ type: 'rest', asleep: false }, fw.world)).toBe(true);
    await run(pet, fw, 3);
    expect(spy.inputs.at(-1)?.pose).not.toBe(asleep);
    pet.unmount();
  });

  it('睡姿照躺下的地方挑，躺着不重挑；睡的卡片没了就醒，不睡着换地方；换个地方再睡下，照新地方重挑', async () => {
    let puppet: SpyPuppet | null = null;
    const asked: Array<string | null> = [];
    const pet = createModularPet({
      ...DUMMY_CONFIG,
      skills: [],
      createMind: () => new QuietMind(),
      createPuppet: () => (puppet = new SpyPuppet({ character: DUMMY_CHARACTER })),
      stylePose: (pose, { loco }) => {
        if (pose !== 'sleep') return null;
        asked.push(loco.anchorPlatformId);
        return loco.anchorPlatformId === entityId('ground') ? 'sit' : 'sleep';
      },
    });
    const all = createSnapshot();
    const fw = createFakeWorld({ snapshot: all });
    await pet.mount(fw.world);
    await run(pet, fw, 2);
    const spy = puppet as SpyPuppet | null;
    if (!spy) throw new Error('puppet not created');
    const card = all.platforms.find((p) => p.id === entityId('card-a'));
    if (!card) throw new Error('no card');
    fw.snapshot = { ...all, platforms: all.platforms.filter((p) => p.id === entityId('ground') || p.id === card.id) };
    pet.onDirectorCommand({ type: 'goToPlatform', targetId: card.id }, fw.world);
    // 出生在哪儿是随机的：从窗口最右头走过来再爬上去要十秒出头
    for (let i = 0; i < 80 && fw.lastState().anchorPlatformId !== card.id; i++) await run(pet, fw, 0.25);
    expect(fw.lastState().anchorPlatformId).toBe(card.id);
    expect(pet.onDirectorCommand({ type: 'rest', asleep: true }, fw.world)).toBe(true);
    await run(pet, fw, 2);
    expect(spy.inputs.at(-1)?.pose).toBe('sleep');
    expect(asked).toHaveLength(1);
    fw.snapshot = { ...all, platforms: all.platforms.filter((p) => p.id === entityId('ground')) };
    const from = spy.inputs.length;
    await run(pet, fw, 4);
    expect(fw.lastState()).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('ground') });
    expect(spy.inputs.slice(from + 3).filter((i) => i.pose === 'sleep' || i.expression === 'sleepy')).toHaveLength(0);
    pet.onDirectorCommand({ type: 'rest', asleep: true }, fw.world);
    await run(pet, fw, 1);
    expect(fw.lastState()).toMatchObject({ stance: 'sleeping', anchorPlatformId: entityId('ground') });
    expect(spy.inputs.at(-1)?.pose).toBe('sit');
    expect(asked).toHaveLength(2);
    pet.unmount();
  });

  it('站在卡片角上睡下：先往里挪，睡着的身子整个在卡片里，不伸出角外悬着', async () => {
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new QuietMind() });
    const all = createSnapshot();
    const fw = createFakeWorld({ snapshot: all });
    await pet.mount(fw.world);
    await run(pet, fw, 2);
    const card = all.platforms.find((p) => p.id === entityId('card-a'));
    if (!card) throw new Error('no card');
    pet.onDirectorCommand({ type: 'goToPlatform', targetId: card.id }, fw.world);
    for (let i = 0; i < 40 && fw.lastState().anchorPlatformId !== card.id; i++) await run(pet, fw, 0.25);
    expect(pet.onDirectorCommand({ type: 'goToPoint', x: card.rect.x + 6, y: card.rect.y }, fw.world)).toBe(true);
    await run(pet, fw, 5);
    const half = DUMMY_CHARACTER.heightPx * fw.world.viewport.scale * 0.5;
    expect(fw.lastState().x).toBeLessThan(card.rect.x + half - 8);
    pet.onDirectorCommand({ type: 'rest', asleep: true }, fw.world);
    await run(pet, fw, 4);
    expect(fw.lastState()).toMatchObject({ stance: 'sleeping', anchorPlatformId: card.id });
    expect(fw.lastState().x).toBeGreaterThan(card.rect.x + half - 4);
    pet.unmount();
  });

  it('叫它到上面那一点：上到离那一点最近的台面上，不光在脚下这块上横着走', async () => {
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new QuietMind() });
    const all = createSnapshot();
    const fw = createFakeWorld({ snapshot: all });
    await pet.mount(fw.world);
    await run(pet, fw, 2);
    const card = all.platforms.find((p) => p.id === entityId('card-a'));
    if (!card) throw new Error('no card');
    pet.onDirectorCommand({ type: 'goToPlatform', targetId: entityId('ground') }, fw.world);
    for (let i = 0; i < 40 && fw.lastState().anchorPlatformId !== entityId('ground'); i++) await run(pet, fw, 0.25);
    const x = card.rect.x + card.rect.width / 2;
    expect(pet.onDirectorCommand({ type: 'goToPoint', x, y: card.rect.y - 20 }, fw.world)).toBe(true);
    for (let i = 0; i < 40 && fw.lastState().anchorPlatformId !== card.id; i++) await run(pet, fw, 0.25);
    await run(pet, fw, 1);
    expect(fw.lastState().anchorPlatformId).toBe(card.id);
    expect(Math.abs((fw.lastState().x ?? 0) - x)).toBeLessThan(40);
    pet.unmount();
  });

  it('正走去别处时叫它到脚边：就停在这儿，不接着走去原来那处', async () => {
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new QuietMind() });
    const all = createSnapshot();
    const fw = createFakeWorld({ snapshot: all });
    await pet.mount(fw.world);
    await run(pet, fw, 2);
    const card = all.platforms.find((p) => p.id === entityId('card-a'));
    if (!card) throw new Error('no card');
    pet.onDirectorCommand({ type: 'goToPlatform', targetId: card.id }, fw.world);
    for (let i = 0; i < 600 && fw.lastState().anchorPlatformId !== card.id; i++) await run(pet, fw, 1 / 60);
    const x = fw.lastState().x ?? 0;
    expect(Math.abs(x - (card.rect.x + card.rect.width / 2))).toBeGreaterThan(60);
    expect(pet.onDirectorCommand({ type: 'goToPoint', x, y: card.rect.y }, fw.world)).toBe(true);
    await run(pet, fw, 3);
    expect(Math.abs((fw.lastState().x ?? 0) - x)).toBeLessThan(20);
    pet.unmount();
  });

  it('叫过来了先陪几秒：大脑这时想去别处也先放一放，过后照去', async () => {
    let restless = false;
    class RestlessMind extends BoxMind {
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const away = restless && ctx.loco.anchorPlatformId === entityId('card-a') && !ctx.loco.inTransit;
        return { ...super.step(dt, ctx), decision: away ? { type: 'navigate', targetPlatformId: entityId('ground'), speed: 'walk' } : null };
      }
    }
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new RestlessMind() });
    const all = createSnapshot();
    const fw = createFakeWorld({ snapshot: all });
    await pet.mount(fw.world);
    await run(pet, fw, 2);
    const card = all.platforms.find((p) => p.id === entityId('card-a'));
    if (!card) throw new Error('no card');
    pet.onDirectorCommand({ type: 'goToPlatform', targetId: entityId('ground') }, fw.world);
    for (let i = 0; i < 40 && fw.lastState().anchorPlatformId !== entityId('ground'); i++) await run(pet, fw, 0.25);
    restless = true;
    expect(pet.onDirectorCommand({ type: 'goToPoint', x: card.rect.x + card.rect.width / 2, y: card.rect.y - 20 }, fw.world)).toBe(true);
    for (let i = 0; i < 40 && fw.lastState().anchorPlatformId !== card.id; i++) await run(pet, fw, 0.25);
    await run(pet, fw, 4);
    expect(fw.lastState().anchorPlatformId).toBe(card.id);
    for (let i = 0; i < 40 && fw.lastState().anchorPlatformId === card.id; i++) await run(pet, fw, 0.25);
    expect(fw.lastState().anchorPlatformId).not.toBe(card.id);
    pet.unmount();
  });

  it('访客打开了它的菜单：正闲逛的站住，开着的时候哪儿也不去、不自己演；关了照常；被叫着过来的不停在半路', async () => {
    let restless = false;
    const refused: string[] = [];
    class RestlessMind extends BoxMind {
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        return { ...super.step(dt, ctx), decision: restless && !ctx.loco.inTransit ? { type: 'wanderPlatform', offsetRatio: ctx.loco.x > 640 ? 0.05 : 0.95, speed: 'walk' } : null };
      }
      refused(d: BrainDecision): void {
        refused.push(d.type);
      }
    }
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new RestlessMind() });
    const fw = createFakeWorld();
    const choose = (on: boolean): void => void Object.assign(fw.world, { choosing: on });
    await pet.mount(fw.world);
    await run(pet, fw, 2);
    pet.onDirectorCommand({ type: 'goToPlatform', targetId: entityId('ground') }, fw.world);
    for (let i = 0; i < 40 && fw.lastState().anchorPlatformId !== entityId('ground'); i++) await run(pet, fw, 0.25);
    await run(pet, fw, 4);
    restless = true;
    const from = fw.lastState().x ?? 0;
    await run(pet, fw, 1);
    const met = fw.lastState().x ?? 0;
    expect(Math.abs(met - from), '没走起来').toBeGreaterThan(20);
    choose(true);
    await run(pet, fw, 0.6);
    const stood = fw.lastState().x ?? 0;
    expect(Math.abs(stood - met)).toBeLessThan(40);
    await run(pet, fw, 5);
    expect(fw.lastState().x).toBeCloseTo(stood, 0);
    expect(refused).toContain('wanderPlatform');
    choose(false);
    await run(pet, fw, 2);
    expect(Math.abs((fw.lastState().x ?? 0) - stood)).toBeGreaterThan(20);
    // 访客叫它去哪儿：开着菜单也照走
    restless = false;
    const to = (fw.lastState().x ?? 0) > 640 ? 200 : 1080;
    pet.onDirectorCommand({ type: 'goToPoint', x: to, y: 800 }, fw.world);
    await run(pet, fw, 0.5);
    choose(true);
    for (let i = 0; i < 80 && Math.abs((fw.lastState().x ?? 0) - to) > 20; i++) await run(pet, fw, 0.25);
    expect(Math.abs((fw.lastState().x ?? 0) - to)).toBeLessThan(20);
    pet.unmount();
  });

  it('给访客演技能时大脑决定睡下：这一下没采纳，就叫大脑别当自己睡着了', async () => {
    class SleepyMind extends QuietMind {
      woken = 0;
      wantSleep = false;
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const out = super.step(dt, ctx);
        return this.wantSleep ? { ...out, decision: { type: 'sleep' } } : out;
      }
      wake(): void {
        this.woken++;
      }
    }
    let mind: SleepyMind | null = null;
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [pressSkill({ durationSec: 1 })], createMind: () => (mind = new SleepyMind()) });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.3);
    const m = mind as SleepyMind | null;
    if (!m) throw new Error('mind not created');
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, fw.world)).toBe(true);
    m.wantSleep = true;
    await run(pet, fw, 0.5);
    expect(pet.getInspectState().activeSkill?.id).toBe('press');
    expect(m.woken).toBeGreaterThan(0);
    expect(fw.lastState().stance).not.toBe('sleeping');
    pet.unmount();
  });

  it('surfaceTint.poses：摆出指定姿态时立刻整只随了台面色，换姿态就褪掉', async () => {
    class CoverMind extends BoxMind {
      #sent = false;
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const out = super.step(dt, ctx);
        if (this.#sent) return { ...out, decision: null };
        this.#sent = true;
        const decision: BrainDecision = { type: 'pose', pose: 'coverEyes', expression: 'shy', gaze: null, durationSec: 1 };
        return { ...out, decision };
      }
    }
    let puppet: SpyPuppet | null = null;
    const pet = createModularPet({
      ...DUMMY_CONFIG,
      skills: [],
      createMind: () => new CoverMind(),
      createPuppet: () => (puppet = new SpyPuppet({ character: DUMMY_CHARACTER })),
      surfaceTint: { sleepSec: 2, sleepMax: 0.8, poses: { coverEyes: 1 } },
    });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    await run(pet, fw, 0.5);
    const spy = puppet as SpyPuppet | null;
    if (!spy) throw new Error('puppet not created');
    const covered = spy.inputs.at(-1);
    expect(covered?.pose).toBe('coverEyes');
    expect(covered?.paletteOverride).toEqual([255, 255, 255]);
    expect(covered?.paletteStrength).toBe(1);
    await run(pet, fw, 1);
    expect(spy.inputs.at(-1)?.pose).not.toBe('coverEyes');
    expect(spy.inputs.at(-1)?.paletteOverride ?? null).toBeNull();
    pet.unmount();
  });

  it('记忆在别处变过：重读盘上的；别处清零了，这边也清零', async () => {
    const calls: string[] = [];
    class Refreshing extends BoxMind {
      refreshMemory(data: unknown, nowMs: number): void {
        calls.push('refresh');
        this.restoreMemory(data, nowMs);
      }
    }
    for (const mind of [() => new BoxMind(), () => new Refreshing()]) {
      const pet = skilledBox([], mind);
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      await run(pet, fw, 0.2);
      await fw.world.storage.writeState({ v: 1, interactions: 7, thrown: 2, lastSeenMs: 5 });
      await pet.onMemoryChanged(fw.world);
      await fw.flush();
      expect(await fw.world.storage.readState()).toMatchObject({ interactions: 7, thrown: 2 });
      await fw.world.storage.clear();
      await pet.onMemoryChanged(fw.world);
      await fw.flush();
      expect(await fw.world.storage.readState()).toMatchObject({ interactions: 0, thrown: 0 });
      pet.unmount();
    }
    expect(calls).toEqual(['refresh']);
  });
});
