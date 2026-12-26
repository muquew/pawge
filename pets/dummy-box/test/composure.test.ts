import type { LocomotionComposure, LocomotionSnapshot, PetPeerInfo, PuppetFrameInput, PageSnapshot, PetWorld, SkillDefinition } from '@pawge/contracts';
import { createModularPet } from '@pawge/kit-skills';
import { createFakeWorld, createSnapshot, type FakeWorld } from '@pawge/testkit';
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
    r.loco.moveToPoint(r.loco.getState().x + 300);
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
    await r.run(1.2);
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
    r.loco.patch = { offscreenDurationSec: 1.1 };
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
    loco.moveToPoint(loco.getState().x + 200);
    run(4);
    expect(fw.lastState().stance).not.toBe('sleeping');
    expect(mind.woken).toBeGreaterThan(0);
    expect(puppet.last?.expression).not.toBe('sleepy');
    pet.unmount();
  });
});
