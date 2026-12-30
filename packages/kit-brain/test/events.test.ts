import type { BrainDecision, LocomotionSnapshot, MindAdapter, PetPeerInfo } from '@pawge/contracts';
import { createSnapshot, entityId, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createLifeMind, type LifeMind } from '../src/index.js';

/** 身子被网页折腾了、同伴做了什么：大脑都得知道，先有反应再接着过日子，不当没这回事 */
type Out = ReturnType<MindAdapter['step']>;
type Ctx = Parameters<MindAdapter['step']>[1];

const LOCO: LocomotionSnapshot = {
  x: 300, y: 800, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0,
  anchorPlatformId: entityId('ground'), scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};
const PEER: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 420, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
const DT = 0.1;
const NOON = 1_800_000_000_000;
const SEATED = ['sit', 'read', 'lie'];

function met(seed: number, cfg: Parameters<typeof createLifeMind>[0] = {}, energy = 78): LifeMind {
  const m = createLifeMind({ random: seededRandom(seed), ...cfg });
  m.restoreMemory({ v: 1, drives: { energy, mood: 68, affinity: 25, curiosity: 55 }, affinityPeak: 25, lastInteractionMs: NOON, decayedDays: 0, lastSeenMs: NOON, semanticCounts: {}, peers: {}, reunions: 0 }, NOON + 1000);
  return m;
}
interface Said { readonly t: number; readonly d: BrainDecision; readonly id: string }
function run(m: LifeMind, sec: number, each: Partial<Ctx> | ((t: number) => Partial<Ctx>) = {}): { readonly outs: Out[]; readonly said: Said[] } {
  const said: Said[] = [];
  const outs = Array.from({ length: Math.round(sec / DT) }, (_, i) => {
    const t = i * DT;
    const r = m.step(DT, { snapshot: createSnapshot(), loco: LOCO, peers: [], localHour: 14, reducedMotion: false, availableSkills: [], ...(typeof each === 'function' ? each(t) : each) });
    if (r.decision) said.push({ t, d: r.decision, id: r.inspect.intent ?? '' });
    return r;
  });
  return { outs, said };
}
const poseOf = (s: Said | undefined): string | null => (s?.d.type === 'pose' ? s.d.pose : null);
/** 歇到坐下来为止 */
function seated(seed: number): LifeMind {
  const m = met(seed);
  let sat = false;
  for (let i = 0; i < 120 && !sat; i++) sat = run(m, 1).said.some((s) => SEATED.includes(poseOf(s) ?? ''));
  expect(sat, `种子 ${String(seed)}`).toBe(true);
  run(m, 1.5);
  return m;
}

describe('LifeMind：网页动了它的身子', () => {
  const FALLING: LocomotionSnapshot = { ...LOCO, stance: 'airborne', y: 600, anchorPlatformId: null };
  const slip = (m: LifeMind): Said[] => {
    run(m, DT, { loco: { ...FALLING, disturbed: 'groundGone' } });
    run(m, 0.4, { loco: FALLING });
    return run(m, 6).said;
  };

  it('脚下的卡片忽然没了：落稳了吃一惊，回头看看原来站的地方，再做别的', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const said = slip(seated(seed));
      expect(said.slice(0, 2).map((s) => s.id), String(seed)).toEqual(['bumped', 'lookUp']);
      expect(said[1]?.d, String(seed)).toMatchObject({ pose: 'look', gaze: { x: 300, y: 600 } });
    }
  });

  it('接连几回：不再每次都吃一惊，一回比一回烦，最后板起脸来；过一阵子又像头一回', () => {
    const m = seated(3);
    const faces = [slip(m), slip(m), slip(m), slip(m)].map((said) => (said[0]?.d.type === 'pose' ? said[0].d.expression : null));
    expect(faces[0]).toBe('surprised');
    expect(faces[1]).toBe('curious');
    expect(faces.at(-1)).toBe('annoyed');
    run(m, 240);
    expect(slip(m)[0]?.id).toBe('bumped');
  });

  it('身子就要自己挪开了：先看过去是什么惹的，坐着的不站起来', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = seated(seed);
      const said = run(m, 0.9, { loco: { ...LOCO, stirring: { x: 380, y: 700 } } }).said;
      expect(said.length, String(seed)).toBe(1);
      expect(said[0]?.id, String(seed)).toBe('notice');
      expect(said[0]?.d, String(seed)).toMatchObject({ type: 'pose', expression: 'curious', gaze: { x: 380, y: 700 } });
    }
  });

  it('身子说要挪、却一直没挪成，隔几秒又说一遍：看过一眼就算了，不没完没了地抬头', () => {
    const m = seated(2);
    const said = run(m, 60, (t) => ({ loco: { ...LOCO, stirring: t % 3 < 0.8 ? { x: 380, y: 760 } : null } })).said;
    expect(said.filter((s) => s.id === 'notice').length).toBeLessThanOrEqual(1);
    // 真的挪开、又站定过了：再有事惹它，还是先看一眼
    run(m, 1, { loco: { ...LOCO, x: 340, vx: 80, inTransit: true } });
    run(m, 4, { loco: { ...LOCO, x: 420 } });
    expect(run(m, 0.9, { loco: { ...LOCO, x: 420, stirring: { x: 500, y: 760 } } }).said.map((s) => s.id)).toContain('notice');
  });

  it('访客一屏一屏往下读，它一回回被滚走再回来：不为这个生气，照样肯给访客演', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const m = seated(seed);
      const faces = new Set<string>();
      for (let i = 0; i < 25; i++) {
        for (const r of [...run(m, 1, (t) => ({ loco: { ...LOCO, y: -200, offscreenDurationSec: t + DT } })).outs, ...run(m, 3).outs]) faces.add(r.expression);
        expect(m.receptive(), `种子 ${String(seed)}，第 ${String(i)} 屏`).toBe(true);
      }
      expect(faces.has('annoyed'), String(seed)).toBe(false);
    }
  });

  it('歇着、张望着没有特别要看的：不写明看哪儿，眼睛跟着访客的指针', () => {
    const snapshot = createSnapshot({ signals: { pointer: { x: 900, y: 200, speed: 0, insideViewport: true } } });
    const said = run(met(5), 600, { snapshot }).said.filter((s) => s.id === 'restSit' || s.id === 'idleObserve');
    expect(said.length).toBeGreaterThan(5);
    for (const s of said) expect(s.d).toMatchObject({ gaze: null });
  });

  it('被滚出了画面再回来：先看看这是哪儿，不接着刚才那一页书读', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = seated(seed);
      const out = run(m, 2, (t) => ({ loco: { ...LOCO, y: -200, offscreenDurationSec: t + DT } }));
      expect(out.said, String(seed)).toEqual([]);
      const back = run(m, 5).said;
      expect(back[0]?.id, String(seed)).toBe('whereAmI');
      expect(poseOf(back[0]), String(seed)).toBe('look');
    }
  });

  it('还气着就换了一页：到了新的一页也绷着脸，不挥手，过一阵才缓过来', () => {
    const m = met(4);
    m.adoptLiveDrives({ energy: 70, mood: 50, affinity: 25, curiosity: 40 }, 70);
    const first = run(m, 4);
    expect(new Set(first.outs.slice(1).map((r) => r.expression))).toEqual(new Set(['annoyed']));
    expect(first.said.some((s) => ['wave', 'cheer'].includes(poseOf(s) ?? ''))).toBe(false);
    expect(run(m, 120).outs.at(-1)?.expression).not.toBe('annoyed');
  });
});

describe('LifeMind：同伴朝它挥手', () => {
  it('会回应，坐着的不站起来；没朝着它的不管', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = seated(seed);
      run(m, 1, { peers: [PEER] });
      const said = run(m, 5, (t) => ({ peers: [{ ...PEER, action: t < 2 ? 'wave' : 'idle' }] })).said;
      const reply = said.find((s) => s.id === 'answerPeer');
      expect(reply, `种子 ${String(seed)}`).toBeDefined();
      expect(SEATED.includes(poseOf(reply) ?? ''), `种子 ${String(seed)}：${String(poseOf(reply))}`).toBe(true);
      const k = seated(seed);
      run(k, 1, { peers: [PEER] });
      expect(run(k, 5, (t) => ({ peers: [{ ...PEER, facing: 1, action: t < 2 ? 'wave' : 'idle' }] })).said.some((s) => s.id === 'answerPeer')).toBe(false);
    }
  });
});

describe('LifeMind：前后接得上', () => {
  it('演完一出，那股劲留一会儿：脸还是演完那张，过几秒才淡下去', () => {
    const m = met(2);
    run(m, 20);
    run(m, DT, { acted: 'proud' });
    const after = run(m, 8).outs.map((r) => r.expression);
    expect(after.slice(0, 20).every((e) => e === 'proud')).toBe(true);
    expect(after.at(-1)).not.toBe('proud');
  });

  it('白天精神好好的不犯困；夜里累了要睡，先打哈欠、伸懒腰，再趴下闭眼，不站着站着就睡着了', () => {
    let slept = 0;
    for (let seed = 1; seed <= 6; seed++) {
      expect(run(met(seed, {}, 85), 600).said.some((s) => s.d.type === 'sleep' || s.id === 'routine:bedtime'), `种子 ${String(seed)}：白天`).toBe(false);
      const said = run(met(seed, {}, 15), 600, { localHour: 1 }).said;
      const i = said.findIndex((s) => s.d.type === 'sleep');
      if (i < 0) continue;
      slept++;
      expect(said.slice(Math.max(0, i - 3), i).some((s) => s.id === 'routine:bedtime'), `种子 ${String(seed)}`).toBe(true);
    }
    expect(slept).toBeGreaterThan(3);
  });

  it('站着张望过一回，半分钟里不再站着张望一遍：不像节拍器一样歪头、站直、又歪头', () => {
    let looks = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = met(seed, { personality: { studious: 0 }, builtinRoutines: false, disableIntents: ['restSit', 'sleep', 'visitInterestingElement', 'patrolPlatform', 'followPointer'] });
      const at = run(m, 300).said.filter((s) => s.id === 'idleObserve' && poseOf(s) === 'look').map((s) => s.t);
      looks += at.length;
      at.forEach((t, i) => {
        if (i > 0) expect(t - (at[i - 1] ?? 0), `种子 ${String(seed)}，${t.toFixed(1)} 秒`).toBeGreaterThan(30);
      });
    }
    expect(looks).toBeGreaterThan(5);
  });

  it('坐着张望：头转过去看，身子接着坐着', () => {
    let looked = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const said = run(met(seed), 400).said;
      said.forEach((s, i) => {
        if (s.id !== 'idleObserve' || !SEATED.includes(poseOf(said[i - 1]) ?? '')) return;
        const sat = poseOf(said[i - 1]) ?? '';
        const gap = s.t - (said[i - 1]?.t ?? 0);
        const { d } = said[i - 1] ?? s;
        if (d.type !== 'pose' || gap >= d.durationSec) return;
        looked++;
        expect(SEATED, `种子 ${String(seed)}，${s.t.toFixed(1)} 秒，原来${sat}`).toContain(poseOf(s));
      });
    }
    expect(looked).toBeGreaterThan(0);
  });
});
