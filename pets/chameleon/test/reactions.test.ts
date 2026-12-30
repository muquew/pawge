import type { LocomotionSnapshot, PageSnapshot, SkillDefinition } from '@pawge/contracts';
import { decodePixelFrame } from '@pawge/kit-render-2d';
import { createSnapshot, entityId, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { CHAMELEON_CHARACTER, CHAMELEON_CLIPS, chameleonPixelPack, chameleonWalkPulse, createChameleonSkills, createChameleonStyle, TRIGGERED } from '../src/index.js';

type Platform = PageSnapshot['platforms'][number];

const LOCO: LocomotionSnapshot = {
  x: 300, y: 800, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0,
  anchorPlatformId: entityId('ground'), scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

function page(scroll: number, extra: Platform[] = []): Platform[] {
  const out: Platform[] = [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', material: 'ground', climbLeft: false, climbRight: false }), ...extra];
  for (let i = 0; i < 8; i++) {
    const top = 120 + i * 300 - scroll;
    out.push(platform(`h${String(i)}`, { x: 120, y: top, width: 600, height: 40 }, { semantic: 'heading' }));
    // 卡片下面空出 90px：倒挂的身子（尾巴勾着下沿，垂下去 80）垂得下来，压不到下一节的标题
    out.push(platform(`p${String(i)}`, { x: 120, y: top + 80, width: 600, height: 130 }));
  }
  return out;
}

class World {
  readonly skills: SkillDefinition[] = createChameleonSkills();
  t = 0;
  frame = 0;
  scroll = 0;
  sinceScroll = 60_000;
  idle = 0;
  pointer = { x: -1, y: -1, speed: 0, insideViewport: false };
  loco: LocomotionSnapshot = LOCO;
  extra: Platform[] = [];

  snap(): PageSnapshot {
    return createSnapshot({ platforms: page(this.scroll, this.extra), frameId: this.frame, timestamp: this.t, signals: { msSinceScroll: this.sinceScroll, idleMs: this.idle, pointer: this.pointer } });
  }

  tick(ms: number, scrollPx = 0): void {
    const n = Math.max(1, Math.round(ms / 33));
    for (let i = 0; i < n; i++) {
      this.t += ms / n;
      this.frame++;
      this.scroll += scrollPx / n;
      this.sinceScroll = scrollPx !== 0 ? 0 : this.sinceScroll + ms / n;
      this.idle += ms / n;
      const s = this.snap();
      for (const k of this.skills) k.scoreSuitability(s, this.loco);
    }
  }

  score(id: string): number {
    const s = this.skills.find((x) => x.meta.id === id);
    if (!s) throw new Error(id);
    return s.scoreSuitability(this.snap(), this.loco).score;
  }
}

describe('像素变色龙的技能由访客的举动引出来', () => {
  it('平时都在触发线以下', () => {
    const w = new World();
    w.tick(5000);
    for (const s of w.skills) expect(w.score(s.meta.id), s.meta.id).toBeLessThan(0.8);
  });

  it('指针从旁边猛地掠过：吓得立刻拟态；1.5 秒后作废', () => {
    const w = new World();
    w.tick(500);
    w.pointer = { x: 330, y: 760, speed: 2400, insideViewport: true };
    w.idle = 0;
    w.tick(33);
    expect(w.score('camouflage')).toBeGreaterThanOrEqual(TRIGGERED);
    w.pointer = { ...w.pointer, x: 900, speed: 0 };
    w.tick(1600);
    expect(w.score('camouflage')).toBeLessThan(0.8);
  });

  it('指针停在嘴边 2 秒：当成虫子去抓；指针动一下之前不会再抓', () => {
    const w = new World();
    w.pointer = { x: 380, y: 740, speed: 0, insideViewport: true };
    w.idle = 0;
    w.tick(1500);
    expect(w.score('cursor-catch')).toBeLessThan(0.8);
    w.tick(600);
    expect(w.score('cursor-catch')).toBeGreaterThanOrEqual(TRIGGERED);
    // on top of the pet: you may be about to pick it up
    const on = new World();
    on.pointer = { x: 302, y: 770, speed: 0, insideViewport: true };
    on.tick(2500);
    expect(on.score('cursor-catch')).toBeLessThan(0.8);
  });

  it('往下读了一长段、停下来：去卡片底下倒挂；滚得短不算', () => {
    const w = new World();
    w.tick(500);
    w.tick(1200, 1200);
    w.tick(1000);
    expect(w.score('tail-hang')).toBeLessThan(0.8);
    w.tick(700);
    expect(w.score('tail-hang')).toBeGreaterThanOrEqual(TRIGGERED);
    const short = new World();
    short.tick(500);
    short.tick(600, 400);
    short.tick(2000);
    expect(short.score('tail-hang')).toBeLessThan(0.8);
  });

  it('自己倒挂只挑下面没写字的卡片：下沿两头底下都紧挨着字的不挂，空着一头就行', () => {
    const card = platform('card', { x: 800, y: 300, width: 360, height: 120 });
    const under = (id: string, x: number, width: number): Platform => platform(id, { x, y: 436, width, height: 24 }, { semantic: 'text', climbLeft: false, climbRight: false, framed: false });
    const hang = createChameleonSkills().find((s) => s.meta.id === 'tail-hang');
    const only = (...extra: Platform[]): PageSnapshot => createSnapshot({ platforms: [...page(0).slice(0, 1), card, ...extra] });
    expect(hang?.scoreSuitability(only(), LOCO).targetId).toBe(card.id);
    expect(hang?.scoreSuitability(only(under('title', 820, 200)), LOCO).targetId).toBe(card.id);
    expect(hang?.scoreSuitability(only(under('title', 820, 320)), LOCO).targetId).toBeNull();
    // 点名要看的照样演
    expect(hang?.canTarget?.(card.id, only(under('title', 820, 320)))).toBe(true);
  });

  it('点名倒挂：卡片底下留得出它的身子就行；底边贴着视口下沿的不行', () => {
    const hang = createChameleonSkills().find((s) => s.meta.id === 'tail-hang');
    const low = platform('low', { x: 800, y: 540, width: 300, height: 120 }); // 底边 660，视口 800（它自己挑时要在 600 以上）
    const edge = platform('edge', { x: 800, y: 600, width: 300, height: 140 }); // 底边 740
    const snap = createSnapshot({ platforms: page(0, [low, edge]) });
    expect(hang?.canTarget?.(entityId('low'), snap)).toBe(true);
    expect(hang?.canTarget?.(entityId('edge'), snap)).toEqual({ reasonKey: 'reason.hang.target' });
  });

  it('倒挂只挂有外框的卡片：没有框的一段字（爬不上侧边、底下也没有画出来的边）不挂', () => {
    const hang = createChameleonSkills().find((s) => s.meta.id === 'tail-hang');
    const words = platform('words', { x: 800, y: 300, width: 300, height: 60 }, { climbLeft: false, climbRight: false });
    const snap = createSnapshot({ platforms: page(0, [words]) });
    expect(hang?.canTarget?.(entityId('words'), snap)).toEqual({ reasonKey: 'reason.hang.target' });
  });

  it('在颜色鲜明的卡片上坐一会儿，越来越想融进去（习惯分，不到触发线）；白卡片不会', () => {
    const bright = platform('bright', { x: 800, y: 500, width: 300, height: 120 }, { surfaceColor: [255, 225, 74, 255] });
    const white = platform('white', { x: 800, y: 500, width: 300, height: 120 });
    for (const [card, hi] of [[bright, true], [white, false]] as const) {
      const w = new World();
      w.extra = [card];
      w.loco = { ...LOCO, x: 900, y: 500, anchorPlatformId: card.id };
      w.tick(500);
      const early = w.score('camouflage');
      w.tick(4500);
      const late = w.score('camouflage');
      expect(late).toBeLessThan(0.8);
      if (hi) {
        expect(late).toBeGreaterThan(0.6);
        expect(early).toBeLessThan(late);
      } else expect(late).toBeLessThan(0.3);
    }
  });
});

describe('像素变色龙的身体', () => {
  it('摇摆步：腾空那几帧快，脚着地那几帧慢，几乎不往前挪，不在地上滑着走', () => {
    const pack = chameleonPixelPack();
    const stridePx = CHAMELEON_CHARACTER.heightPx * 0.6;
    for (const name of ['walk', 'carry']) {
      const clip = pack.clips[name];
      if (!clip) throw new Error(name);
      const d = clip.durationMs;
      const ms = clip.frames.map((_, k) => (typeof d === 'number' ? d : (d[k] ?? 0)));
      const total = ms.reduce((a, b) => a + b, 0);
      let [travelled, time, onFeet, resting, bothDown] = [0, 0, 0, 0, 0];
      clip.frames.forEach((f, k) => {
        const px = decodePixelFrame(pack.frames[f] ?? '', pack.width, pack.height, pack.bitsPerPixel);
        // feet touching the ground: separate runs of ink in the row the ground is right under
        const row = Array.from(px.slice((pack.anchor.y - 1) * pack.width, pack.anchor.y * pack.width), (c) => c !== 0);
        const feet = row.filter((ink, x) => ink && row[x - 1] !== true).length;
        // the clip goes by distance: how long the frame is up depends on the pace over its share of the stride
        const share = (ms[k] ?? 0) / total;
        let sec = 0;
        for (let i = 0; i < 100; i++) sec += ((share / 100) * stridePx) / (95 * chameleonWalkPulse(travelled + ((i + 0.5) / 100) * share));
        travelled += share;
        time += sec;
        if (feet > 0) [onFeet, resting] = [onFeet + share * stridePx, resting + sec];
        if (feet > 1) bothDown += share * stridePx;
      });
      expect(onFeet, name).toBeLessThan(9);
      expect(bothDown, name).toBeLessThan(3.5);
      // it does rest on them, about as long as it is in the air
      expect(resting / time, name).toBeGreaterThan(0.4);
      expect(resting / time, name).toBeLessThan(0.6);
      // over a stride it must not crawl
      expect(stridePx / time / 95, name).toBeGreaterThan(0.8);
    }
    const pulse = Array.from({ length: 1000 }, (_, i) => chameleonWalkPulse(i / 1000));
    expect(Math.min(...pulse)).toBeGreaterThan(0.15);
    // one quick and one slow spell a cycle, with no jumps in the pace, and the peak still reads as a walk
    expect(pulse.filter((v, i) => v > 1 && (pulse.at(i - 1) ?? 0) <= 1)).toHaveLength(1);
    pulse.forEach((v, i) => expect(Math.abs(v - (pulse.at(i - 1) ?? 0))).toBeLessThan(0.02));
    expect(Math.max(...pulse) * 95).toBeLessThan(150);
  });

  it('心情写在颜色上：开心、害羞、喜欢、困、不高兴、难过、吃惊都有颜色', () => {
    const tints = chameleonPixelPack().moodTints ?? {};
    for (const mood of ['happy', 'joy', 'surprised', 'shy', 'love', 'sleepy', 'annoyed', 'sad']) expect(tints[mood], mood).toBeDefined();
  });

  it('待机里每隔几秒穿插一个小动作，小动作的帧眼睛照原作画', () => {
    const idle = CHAMELEON_CLIPS['idle'];
    expect(idle).toBeDefined();
    if (!idle) return;
    const ms = typeof idle.ms === 'number' ? idle.frames.map(() => idle.ms as number) : idle.ms;
    const total = ms.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(15_000);
    const eyes = idle.eyes;
    expect(Array.isArray(eyes)).toBe(true);
    if (!Array.isArray(eyes)) return;
    // three runs of fidget frames
    let runs = 0;
    eyes.forEach((e, i) => {
      if (e === 'hidden' && eyes[i - 1] !== 'hidden') runs++;
    });
    expect(runs).toBe(2);
    const pack = chameleonPixelPack();
    expect(pack.clips['idle']?.eyes).toEqual(expect.arrayContaining(['open', 'hidden']));
  });

  it('醒来先左右看看', () => {
    const style = createChameleonStyle();
    const ctx = { snapshot: createSnapshot(), loco: LOCO };
    expect(style('sleep', ctx)).toBeNull();
    expect(style('stretch', ctx)).toBe('x-eyeSwivel');
    expect(style('stretch', ctx)).toBeNull();
  });
});
