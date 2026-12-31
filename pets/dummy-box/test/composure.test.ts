import type { BrainDecision, LocomotionComposure, LocomotionSnapshot, PetPeerInfo, PuppetFrameInput, PageSnapshot, PetWorld, SkillDefinition } from '@pawge/contracts';
import { createModularPet } from '@pawge/kit-skills';
import { createFakeWorld, createSnapshot, entityId, type FakeWorld } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BoxLocomotion, BoxMind, BoxPuppet, DUMMY_CHARACTER, DUMMY_CONFIG } from '../src/index.js';

/** 身子归谁管：粘合层怎么跟运动层说“睡着、演着、闲着”，又怎么接住运动层报上来的意外 */
class QuietMind extends BoxMind {
  woken = 0;
  override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
    return { ...super.step(dt, ctx), decision: null };
  }
  wake(): void {
    this.woken++;
  }
}

class SpyPuppet extends BoxPuppet {
  last: PuppetFrameInput | null = null;
  override step(dt: number, input: PuppetFrameInput): void {
    this.last = input;
    super.step(dt, input);
  }
}

/** 照剧本报告状态的运动件 */
class ScriptedLocomotion extends BoxLocomotion {
  readonly told: LocomotionComposure[] = [];
  patch: Partial<LocomotionSnapshot> = {};
  setComposure(c: LocomotionComposure): void {
    if (this.told.at(-1) !== c) this.told.push(c);
  }
  override getState(): LocomotionSnapshot {
    return { ...super.getState(), ...this.patch };
  }
  override step(dt: number, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): LocomotionSnapshot {
    return { ...super.step(dt, snapshot, peers, viewport), ...this.patch };
  }
}

function show(approachSec: number, showSec: number): SkillDefinition {
  return {
    meta: { id: 'press', nameKey: 'skill.press', maxTier: 'overlay', trigger: 'both', cooldownSec: 2, signature: true },
    verbs: ['press'],
    scoreSuitability: () => ({ targetId: null, score: 0.9 }),
    async execute(ctx) {
      ctx.setStage('approach');
      await ctx.waitSeconds(approachSec);
      if (ctx.signal.aborted) return;
      ctx.setStage('sustain');
      ctx.setPoseAndExpr('press', 'happy');
      await ctx.waitSeconds(showSec);
    },
  };
}

/** 出生点是随机的，可能紧挨着窗口边：往窗口中间那头走，不然一步就走到头了 */
const inward = (x: number, by: number): number => (x < createSnapshot().viewport.width / 2 ? x + by : x - by);

interface Rig {
  readonly pet: ReturnType<typeof createModularPet>;
  readonly fw: FakeWorld;
  readonly loco: ScriptedLocomotion;
  readonly mind: QuietMind;
  readonly puppet: SpyPuppet;
  run(seconds: number): Promise<void>;
}

async function rig(skills: ReadonlyArray<SkillDefinition> = []): Promise<Rig> {
  const loco = new ScriptedLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
  const mind = new QuietMind();
  const puppet = new SpyPuppet({ character: DUMMY_CHARACTER });
  const pet = createModularPet({ ...DUMMY_CONFIG, skills, createMind: () => mind, createLocomotion: () => loco, createPuppet: () => puppet });
  const fw = createFakeWorld();
  await pet.mount(fw.world);
  const run = async (seconds: number): Promise<void> => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      fw.advance(1 / 60);
      pet.update(1 / 60, fw.world);
      for (let i = 0; i < 6; i++) await Promise.resolve();
    }
  };
  await run(1);
  return { pet, fw, loco, mind, puppet, run };
}

describe('createModularPet：身子归谁管', () => {
  it('脚下那块自己在动（内层滚动区在滚）：跟满帧，停下一会儿再歇', async () => {
    const r = await rig();
    const id = entityId('card');
    r.loco.patch = { stance: 'grounded', anchorPlatformId: id, inTransit: false, vx: 0, y: 300 };
    await r.run(1);
    expect(r.fw.frameRateRequests.at(-1)).toBe('idle');
    r.loco.patch = { ...r.loco.patch, y: 290 };
    await r.run(1 / 60);
    expect(r.fw.frameRateRequests.at(-1)).toBe('active');
    await r.run(1);
    expect(r.fw.frameRateRequests.at(-1)).toBe('idle');
    // 换到另一块上、自己走着去的不算
    r.loco.patch = { ...r.loco.patch, anchorPlatformId: entityId('other'), y: 200 };
    await r.run(1 / 60);
    expect(r.fw.frameRateRequests.at(-1)).toBe('idle');
  });

  it('睡着报 asleep；躺稳之前还醒着（睁着眼、不报 sleeping），躺稳了才摆睡姿', async () => {
    const r = await rig();
    r.loco.patch = { lying: false };
    expect(r.pet.onDirectorCommand({ type: 'rest', asleep: true }, r.fw.world)).toBe(true);
    await r.run(0.3);
    expect(r.loco.told.at(-1)).toBe('asleep');
    expect(r.fw.lastState().stance).not.toBe('sleeping');
    expect(r.puppet.last?.expression).not.toBe('sleepy');
    r.loco.patch = { lying: true };
    await r.run(0.1);
    expect(r.fw.lastState()).toMatchObject({ stance: 'sleeping', expression: 'sleepy' });
    r.pet.unmount();
  });

  it('演着报 busy，走去开演的路上不算；演完回到 free', async () => {
    const r = await rig([show(0.5, 0.5)]);
    expect(r.pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, r.fw.world)).toBe(true);
    await r.run(0.3);
    expect(r.loco.told.at(-1)).toBe('free');
    await r.run(0.4);
    expect(r.loco.told.at(-1)).toBe('busy');
    await r.run(0.8);
    expect(r.loco.told.at(-1)).toBe('free');
    r.pet.unmount();
  });

  it('走在半路被点了名：先站住再摆姿势；技能自己要走的那段照走', async () => {
    const r = await rig([show(0, 1)]);
    r.loco.moveToPoint(inward(r.loco.getState().x, 300));
    await r.run(0.3);
    expect(r.loco.getState().inTransit).toBe(true);
    r.pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, r.fw.world);
    await r.run(0.2);
    const { x, inTransit } = r.loco.getState();
    expect(inTransit).toBe(false);
    await r.run(0.4);
    expect(r.puppet.last?.pose).toBe('press');
    expect(r.loco.getState().x).toBeCloseTo(x, 0);
    r.pet.unmount();
  });

  it.each(['airborne', 'climbing'] as const)('该开演了，人还%s着：等它落了地再演，一秒不少', async (stance) => {
    const r = await rig([show(0.2, 1)]);
    r.pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, r.fw.world);
    r.loco.patch = { stance, inTransit: true };
    await r.run(2);
    expect(r.puppet.last?.pose).not.toBe('press');
    expect(r.loco.told.at(-1), '还没开演，路上归运动层').toBe('free');
    r.loco.patch = {};
    await r.run(0.6);
    expect(r.puppet.last?.pose).toBe('press');
    expect(r.loco.told.at(-1)).toBe('busy');
    await r.run(1);
    expect(r.pet.getInspectState().activeSkill ?? null).toBeNull();
    r.pet.unmount();
  });

  it('床没了：连大脑一起叫醒，吓一跳', async () => {
    const r = await rig();
    r.loco.patch = { lying: true };
    r.pet.onDirectorCommand({ type: 'rest', asleep: true }, r.fw.world);
    await r.run(0.3);
    r.loco.patch = { lying: false, disturbed: 'groundGone' };
    await r.run(1 / 60);
    r.loco.patch = { lying: false };
    await r.run(0.1);
    expect(r.mind.woken).toBeGreaterThan(0);
    expect(r.fw.lastState()).toMatchObject({ expression: 'surprised' });
    expect(r.fw.lastState().stance).not.toBe('sleeping');
    expect(r.loco.told.at(-1)).toBe('free');
    r.pet.unmount();
  });

  it('躺的地方冒出了字：先醒、伸完懒腰，身子这才归运动层挪', async () => {
    const r = await rig();
    r.loco.patch = { lying: true };
    r.pet.onDirectorCommand({ type: 'rest', asleep: true }, r.fw.world);
    await r.run(0.3);
    r.loco.patch = { lying: true, disturbed: 'inTheWay' };
    await r.run(1 / 60);
    r.loco.patch = { lying: false };
    await r.run(0.4);
    expect(r.puppet.last?.pose).toBe('stretch');
    expect(r.loco.told.at(-1)).toBe('rooted');
    await r.run(1.6);
    expect(r.loco.told.at(-1)).toBe('free');
    r.pet.unmount();
  });

  it('演到一半滚出了画面：一秒后收场；还在走过去的路上不收', async () => {
    const r = await rig([show(3, 6)]);
    r.pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, r.fw.world);
    r.loco.patch = { offscreenDurationSec: 2 };
    await r.run(2);
    expect(r.pet.getInspectState().activeSkill?.id).toBe('press');
    r.loco.patch = { offscreenDurationSec: 0 };
    await r.run(1.5);
    expect(r.pet.getInspectState().activeSkill?.stage).toBe('sustain');
    r.loco.patch = { offscreenDurationSec: 0.6 };
    await r.run(0.1);
    expect(r.pet.getInspectState().activeSkill?.id).toBe('press');
    // 站在窗口下沿上也算“出了画”，可身子明明都看得见：接着演
    r.loco.patch = { offscreenDurationSec: 1.1, y: 800 };
    await r.run(0.1);
    expect(r.pet.getInspectState().activeSkill?.id).toBe('press');
    r.loco.patch = { offscreenDurationSec: 1.1, y: 860 };
    await r.run(0.1);
    expect(r.pet.getInspectState().activeSkill ?? null).toBeNull();
    r.pet.unmount();
  });

  it('演到一半脚下空了：马上收场，不在半空接着演', async () => {
    const r = await rig([show(0, 6)]);
    r.pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, r.fw.world);
    await r.run(0.3);
    r.loco.patch = { stance: 'airborne', disturbed: 'groundGone', vy: 300 };
    await r.run(0.1);
    expect(r.pet.getInspectState().activeSkill ?? null).toBeNull();
    expect(r.puppet.last?.pose).toBe('fall');
    r.pet.unmount();
  });

  it('教操作的那一句：问好之后隔几秒说；中间被扔、被点，等它缓过来再说', async () => {
    class HelloMind extends QuietMind {
      #said = false;
      #t = 0;
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const out = super.step(dt, ctx);
        this.#t += dt;
        if (this.#said || this.#t < 1) return out;
        this.#said = true;
        return { ...out, say: { key: 'line.hello.first', durationMs: 2000 } };
      }
    }
    const locales = { en: { ...DUMMY_CONFIG.meta.locales?.['en'], 'line.hint.first': 'Try me.' }, zh: { ...DUMMY_CONFIG.meta.locales?.['zh'], 'line.hint.first': '试试我。' } };
    const hintAt = async (poke: boolean): Promise<number> => {
      const loco = new ScriptedLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
      const pet = createModularPet({ ...DUMMY_CONFIG, meta: { ...DUMMY_CONFIG.meta, locales }, skills: [], createMind: () => new HelloMind(), createLocomotion: () => loco });
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      const spoken = (key: string): boolean => fw.bubbles.some((b) => b !== 'hide' && b.key === key);
      let hello = Infinity;
      for (let t = 0; t < 30; t += 1 / 60) {
        fw.advance(1 / 60);
        pet.update(1 / 60, fw.world);
        if (hello === Infinity && spoken('line.hello.first')) hello = t;
        if (poke && Math.abs(t - hello - 3) < 1 / 120) pet.onInteraction({ type: 'tap', x: loco.getState().x, y: loco.getState().y - 20 }, fw.world);
        // 之后在半空里待一秒
        loco.patch = poke && t - hello > 3 && t - hello < 4 ? { stance: 'airborne' } : {};
        if (spoken('line.hint.first')) return t - hello;
      }
      return Infinity;
    };
    expect(await hintAt(false)).toBeCloseTo(4, 0);
    const later = await hintAt(true);
    expect(later).toBeGreaterThan(9.5);
    expect(later).toBeLessThan(14);
  });

  it('教操作的那一句还挂着、人已经上手了：收起来；过了那句的时间再点，不去动别的气泡', async () => {
    class HelloMind extends QuietMind {
      #n = 0;
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const out = super.step(dt, ctx);
        return ++this.#n === 30 ? { ...out, say: { key: 'line.hello.first', durationMs: 2000 } } : out;
      }
    }
    const locales = { en: { ...DUMMY_CONFIG.meta.locales?.['en'], 'line.hint.first': 'Try me.' }, zh: { ...DUMMY_CONFIG.meta.locales?.['zh'], 'line.hint.first': '试试我。' } };
    for (const [wait, hides] of [[1, true], [6, false]] as const) {
      const pet = createModularPet({ ...DUMMY_CONFIG, meta: { ...DUMMY_CONFIG.meta, locales }, skills: [], createMind: () => new HelloMind() });
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      let hinted = Infinity;
      for (let t = 0; t < 30 && t < hinted + wait; t += 1 / 60) {
        fw.advance(1 / 60);
        pet.update(1 / 60, fw.world);
        if (hinted === Infinity && fw.bubbles.some((b) => b !== 'hide' && b.key === 'line.hint.first')) hinted = t;
      }
      expect(hinted).toBeLessThan(30);
      const before = fw.bubbles.length;
      pet.onInteraction({ type: 'tap', x: 0, y: 0 }, fw.world);
      expect(fw.bubbles.slice(before).includes('hide'), `${String(wait)} 秒后`).toBe(hides);
    }
  });

  it('用力扔出去、落了地：脸上还晕着就原地晕，不挪窝；脸一收就放它走', async () => {
    class DizzyMind extends QuietMind {
      sec = 0;
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const out = super.step(dt, ctx);
        if (ctx.loco.stance === 'grounded' && this.sec > 0) this.sec -= dt;
        return this.sec > 0 ? { ...out, expression: 'dizzy' } : out;
      }
    }
    const loco = new ScriptedLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
    const mind = new DizzyMind();
    const puppet = new SpyPuppet({ character: DUMMY_CHARACTER });
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => mind, createLocomotion: () => loco, createPuppet: () => puppet });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    const run = (seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        fw.advance(1 / 60);
        pet.update(1 / 60, fw.world);
      }
    };
    run(1);
    for (const [vx, dazed] of [[1600, true], [300, false]] as const) {
      pet.onInteraction({ type: 'grabStart', x: 0, y: 0 }, fw.world);
      pet.onInteraction({ type: 'throwRelease', x: 0, y: 0, vx, vy: 0 }, fw.world);
      mind.sec = dazed ? 1.5 : 0;
      loco.patch = { stance: 'airborne' };
      run(0.5);
      loco.told.length = 0;
      loco.patch = { stance: 'grounded' };
      run(1);
      expect(loco.told.includes('rooted'), String(vx)).toBe(dazed);
      expect(puppet.last?.pose === 'dizzy', String(vx)).toBe(dazed);
      run(1);
      expect(loco.told.at(-1) ?? 'free', String(vx)).toBe('free');
    }
  });

  it('“减少动态效果”只是坐着不动，话照说；捂着眼、给弹窗让路的时候不说', async () => {
    class ChattyMind extends QuietMind {
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        return { ...super.step(dt, ctx), say: { key: 'line.hello.first', durationMs: 500 } };
      }
    }
    for (const [mode, speaks] of [['normal', true], ['quiet', true], ['avertGaze', false], ['yieldModal', false]] as const) {
      const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new ChattyMind(), createLocomotion: () => new ScriptedLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }) });
      const fw = createFakeWorld();
      fw.setSafety(mode);
      await pet.mount(fw.world);
      for (let i = 0; i < 60; i++) {
        fw.advance(1 / 60);
        pet.update(1 / 60, fw.world);
      }
      expect(fw.bubbles.some((b) => b !== 'hide' && b.key === 'line.hello.first'), mode).toBe(speaks);
      pet.unmount();
    }
  });

  it('坐着的时候一直摸它：不摸着摸着就到点站起来；手拿开接着坐完', async () => {
    class SitMind extends QuietMind {
      #sat = false;
      override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
        const out = super.step(dt, ctx);
        if (this.#sat) return out;
        this.#sat = true;
        return { ...out, decision: { type: 'pose', pose: 'sit', expression: 'neutral', gaze: null, durationSec: 6 } };
      }
    }
    const puppet = new SpyPuppet({ character: DUMMY_CHARACTER });
    const loco = new ScriptedLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], createMind: () => new SitMind(), createLocomotion: () => loco, createPuppet: () => puppet });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    const sits = (sec: number, petting: boolean): boolean[] =>
      Array.from({ length: Math.round(sec * 60) }, (_, i) => {
        if (petting && i % 15 === 0) pet.onInteraction({ type: 'pet', intensity: 1, x: loco.getState().x, y: loco.getState().y - 20 }, fw.world);
        fw.advance(1 / 60);
        pet.update(1 / 60, fw.world);
        return puppet.last?.pose === 'sit';
      });
    expect(sits(2, false).at(-1)).toBe(true);
    expect(sits(20, true).every(Boolean)).toBe(true);
    const after = sits(12, false);
    const left = after.indexOf(false) / 60;
    expect(left).toBeGreaterThan(5);
    expect(left).toBeLessThan(8);
    pet.unmount();
  });

  it('叫醒它，懒腰伸到一半又点一下：接着伸完，不半截收住', async () => {
    const r = await rig();
    r.pet.onDirectorCommand({ type: 'rest', asleep: true }, r.fw.world);
    await r.run(3);
    expect(r.fw.lastState().stance).toBe('sleeping');
    const tap = (): void => r.pet.onInteraction({ type: 'tap', x: r.loco.getState().x, y: r.loco.getState().y - 20 }, r.fw.world);
    r.pet.onInteraction({ type: 'doubleTap', x: r.loco.getState().x, y: r.loco.getState().y - 20 }, r.fw.world);
    let n = 0;
    for (let i = 0; i < 60 * 4; i++) {
      if (i === 48) tap();
      await r.run(1 / 60);
      if (r.puppet.last?.pose === 'stretch') n++;
    }
    expect(n / 60).toBeGreaterThan(1.5);
    r.pet.unmount();
  });

  it('有头有尾的姿势（poseSec）：大脑给得再短也摆满一遍；没登记的照大脑说的', async () => {
    const held = async (pose: string): Promise<number> => {
      class PoseMind extends QuietMind {
        #t = 0;
        #done = false;
        override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
          this.#t += dt;
          const out = super.step(dt, ctx);
          if (this.#done || this.#t < 0.5) return out;
          this.#done = true;
          return { ...out, decision: { type: 'pose', pose, expression: 'neutral', gaze: null, durationSec: 0.5 } };
        }
      }
      const puppet = new SpyPuppet({ character: DUMMY_CHARACTER });
      const pet = createModularPet({ ...DUMMY_CONFIG, skills: [], poseSec: { stretch: 2 }, createMind: () => new PoseMind(), createLocomotion: () => new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }), createPuppet: () => puppet });
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      let n = 0;
      for (let i = 0; i < 60 * 5; i++) {
        fw.advance(1 / 60);
        pet.update(1 / 60, fw.world);
        if (puppet.last?.pose === pose) n++;
      }
      pet.unmount();
      return n / 60;
    };
    expect(await held('stretch')).toBeCloseTo(2, 1);
    expect(await held('look')).toBeCloseTo(0.5, 1);
  });

  it('不认 setComposure 的运动件：睡着的身子一被挪动就醒，不闭着眼走', async () => {
    const puppet = new SpyPuppet({ character: DUMMY_CHARACTER });
    const mind = new QuietMind();
    const loco = new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
    const pet = createModularPet({ ...DUMMY_CONFIG, createMind: () => mind, createLocomotion: () => loco, createPuppet: () => puppet });
    const fw = createFakeWorld({ snapshot: createSnapshot() });
    await pet.mount(fw.world);
    const run = (n: number): void => {
      for (let i = 0; i < n; i++) {
        fw.advance(1 / 60);
        pet.update(1 / 60, fw.world);
      }
    };
    run(60);
    pet.onDirectorCommand({ type: 'rest', asleep: true }, fw.world);
    run(30);
    expect(fw.lastState().stance).toBe('sleeping');
    loco.moveToPoint(inward(loco.getState().x, 200));
    run(4);
    expect(fw.lastState().stance).not.toBe('sleeping');
    expect(mind.woken).toBeGreaterThan(0);
    expect(puppet.last?.expression).not.toBe('sleepy');
    pet.unmount();
  });
});

describe('createModularPet：照大脑的主意办', () => {
  /** 一句一句照着念的大脑：到时候就说那个决定；去不了的记下来 */
  class ScriptMind extends QuietMind {
    t = 0;
    readonly refusals: BrainDecision[] = [];
    readonly performing: boolean[] = [];
    readonly #script: Array<readonly [number, BrainDecision, number]>;
    constructor(script: ReadonlyArray<readonly [at: number, decision: BrainDecision, priority?: number]>) {
      super();
      this.#script = script.map(([at, d, p]) => [at, d, p ?? 3]);
    }
    override step(dt: number, ctx: Parameters<BoxMind['step']>[1]): ReturnType<BoxMind['step']> {
      this.t += dt;
      this.performing.push(ctx.performing === true);
      const out = super.step(dt, ctx);
      const due = this.#script[0];
      if (!due || this.t < due[0]) return out;
      this.#script.shift();
      return { ...out, decision: due[1], interruptPriority: due[2] as 2 | 3 };
    }
    refused(decision: BrainDecision): void {
      this.refusals.push(decision);
    }
  }
  const pose = (name: string, durationSec: number, more: Partial<Extract<BrainDecision, { type: 'pose' }>> = {}): BrainDecision => ({ type: 'pose', pose: name, expression: 'neutral', gaze: null, durationSec, ...more });

  interface Seen {
    readonly t: number;
    readonly pose: string | undefined;
    readonly x: number;
    readonly facing: 1 | -1;
    readonly vx: number;
  }
  async function play(mind: ScriptMind, seconds: number, opts: { loco?: BoxLocomotion; poseSec?: Readonly<Record<string, number>>; skills?: ReadonlyArray<SkillDefinition>; each?: (t: number, pet: ReturnType<typeof createModularPet>, fw: FakeWorld) => void } = {}): Promise<Seen[]> {
    const puppet = new SpyPuppet({ character: DUMMY_CHARACTER });
    const loco = opts.loco ?? new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
    const pet = createModularPet({ ...DUMMY_CONFIG, skills: opts.skills ?? [], ...(opts.poseSec && { poseSec: opts.poseSec }), createMind: () => mind, createLocomotion: () => loco, createPuppet: () => puppet });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    const seen: Seen[] = [];
    for (let i = 0; i < seconds * 60; i++) {
      opts.each?.(i / 60, pet, fw);
      fw.advance(1 / 60);
      pet.update(1 / 60, fw.world);
      for (let k = 0; k < 6; k++) await Promise.resolve();
      const at = loco.getState();
      seen.push({ t: (i + 1) / 60, pose: puppet.last?.pose, x: at.x, facing: at.facing, vx: at.vx });
    }
    pet.unmount();
    return seen;
  }

  it('坐着时想去的地方去不了：接着坐，一帧也不站起来，并且告诉大脑去不了', async () => {
    class Stranded extends BoxLocomotion {
      override navigateToPlatform(): boolean {
        return false;
      }
    }
    const away: BrainDecision = { type: 'navigate', targetPlatformId: createSnapshot().platforms[2]?.id ?? expect.fail('少了台面'), speed: 'walk', expression: 'curious' };
    const mind = new ScriptMind([[1, pose('sit', 20)], [4, away], [6, { type: 'peek', occluderId: away.targetPlatformId, durationSec: 5 }]]);
    const seen = await play(mind, 9, { loco: new Stranded({ heightPx: DUMMY_CHARACTER.heightPx }) });
    expect(new Set(seen.filter((f) => f.t > 1.2).map((f) => f.pose))).toEqual(new Set(['sit']));
    expect(mind.refusals.map((d) => d.type)).toEqual(['navigate', 'peek']);
  });

  it('坐着时只挪一两步的散步不值得起身；去得了的，脚一动坐姿就收起来', async () => {
    const loco = new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
    const near: BrainDecision = { type: 'wanderPlatform', offsetRatio: 0, speed: 'walk' };
    const far: BrainDecision = { type: 'wanderPlatform', offsetRatio: 0, speed: 'walk' };
    const mind = new ScriptMind([[1, pose('sit', 30)], [4, near], [6, far]]);
    const seen = await play(mind, 12, {
      loco,
      each: (t) => {
        // 决定说出来之前，按它这会儿站的地方定去哪儿：前一回只差几个像素，后一回隔着半个窗口
        const x = loco.getState().x;
        if (t < 4) Object.assign(near, { offsetRatio: (x + 8) / 1280 });
        else if (t < 6) Object.assign(far, { offsetRatio: x > 640 ? 0.1 : 0.9 });
      },
    });
    const until = seen.findIndex((f) => f.t > 1.2 && f.pose !== 'sit');
    expect(seen[until]?.t).toBeGreaterThan(5.9);
    expect(Math.abs(seen[until]?.vx ?? 0), '脚动了才收').toBeGreaterThan(0);
    expect(seen.slice(until).some((f) => f.pose === 'sit')).toBe(false);
    expect(mind.refusals).toEqual([near]);
  });

  it('叫它往窗口边外面走：走到身子到得了的最近处就停，不对着墙一直迈步', async () => {
    for (const x of [-50, 1400]) {
      const loco = new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
      const seen = await play(new ScriptMind([]), 30, { loco, each: (t) => {
        if (t === 2) loco.moveToPoint(x);
      } });
      expect(seen.some((f) => f.t > 2 && Math.abs(f.vx) > 1), String(x)).toBe(true);
      expect(seen.at(-1)?.vx, String(x)).toBe(0);
      expect(loco.getState().inTransit, String(x)).toBe(false);
    }
  });

  it('背对着同伴挥手：先转过身来再挥，挥够原来那么久；就在头顶的不转', async () => {
    const x = createSnapshot().viewport.width;
    const wave = pose('wave', 1.6, { gaze: { x: 0, y: 700 } });
    const other = pose('wave', 1.6, { gaze: { x, y: 700 } });
    const seen = await play(new ScriptMind([[1, wave, 2], [5, other, 2], [9, wave, 2]]), 13);
    for (const [from, to, facing] of [[5, 9, 1], [9, 13, -1]] as const) {
      const waves = seen.filter((f) => f.t > from && f.t <= to && f.pose === 'wave');
      expect(new Set(waves.map((f) => f.facing))).toEqual(new Set([facing]));
      expect(waves.length / 60).toBeGreaterThan(1.4);
      expect(waves.length / 60).toBeLessThan(1.8);
    }
  });

  it('有头有尾的姿势还没演完，大脑接着想坐下：演完再坐；访客碰它、同伴来了照旧马上换', async () => {
    const lasts = async (priority: number): Promise<number> => (await play(new ScriptMind([[1, pose('stretch', 1.6)], [2.8, pose('sit', 6), priority]]), 6, { poseSec: { stretch: 2.4 } })).filter((f) => f.pose === 'stretch').length / 60;
    expect(await lasts(3)).toBeCloseTo(2.4, 1);
    expect(await lasts(2)).toBeCloseTo(1.8, 1);
  });

  it('把戏演着没有，每一帧都告诉大脑', async () => {
    const mind = new ScriptMind([]);
    await play(mind, 4, {
      skills: [show(0.3, 1)],
      each: (t, pet, fw) => {
        if (t === 1) pet.onDirectorCommand({ type: 'castSkill', skillId: 'press', origin: 'user' }, fw.world);
      },
    });
    const on = mind.performing.filter(Boolean).length / 60;
    expect(on).toBeGreaterThan(1.2);
    expect(on).toBeLessThan(2);
    expect(mind.performing.at(-1)).toBe(false);
  });
});
