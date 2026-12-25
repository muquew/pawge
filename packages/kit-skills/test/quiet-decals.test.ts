import type { SafetyVerdict, WorldDecalSpec } from '@pawge/contracts';
import { createSnapshot, entityId } from '@pawge/testkit';
import { REACTION_MIN_INTERVAL_SEC, SKILL_FREQUENCY_MIN_INTERVAL_SEC } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import { DECAL_POOL_LIMIT, DecalPool, QUIET_AFTER_SCROLL_MS, QUIET_POINTER_PX, minAutoIntervalSec, minReactionIntervalSec, quietReason, withKitLocales, KIT_SKILL_LOCALES } from '../src/index.js';

const NORMAL: SafetyVerdict = { mode: 'normal', avoidRects: [], allowSkills: true, allowDomEffects: true };
const card = entityId('card-a'); // 默认快照中 x 120..480, y 260..440

describe('静默时机（蓝图 5.8 第一部分第 3 条）', () => {
  it('打字、刚滚动、有选区、安全模式时不发起自主技能', () => {
    expect(quietReason(createSnapshot(), NORMAL, card)).toBeNull();
    expect(quietReason(createSnapshot({ signals: { isTyping: true } }), NORMAL, card)).toBe('typing');
    expect(quietReason(createSnapshot({ signals: { msSinceScroll: QUIET_AFTER_SCROLL_MS - 1 } }), NORMAL, card)).toBe('scrolling');
    expect(quietReason(createSnapshot({ signals: { msSinceScroll: QUIET_AFTER_SCROLL_MS } }), NORMAL, card)).toBeNull();
    expect(quietReason(createSnapshot({ signals: { hasSelection: true } }), NORMAL, card)).toBe('selection');
    expect(quietReason(createSnapshot(), { ...NORMAL, mode: 'quiet', allowDomEffects: false }, card)).toBe('safety');
  });

  it('指针靠近目标（用户可能正要点它）与目标压着播放中的视频时不发起', () => {
    const near = createSnapshot({ signals: { pointer: { x: 480 + QUIET_POINTER_PX - 1, y: 300, speed: 0, insideViewport: true } } });
    const far = createSnapshot({ signals: { pointer: { x: 480 + QUIET_POINTER_PX + 1, y: 300, speed: 0, insideViewport: true } } });
    expect(quietReason(near, NORMAL, card)).toBe('pointer');
    expect(quietReason(far, NORMAL, card)).toBeNull();
    expect(quietReason(near, NORMAL, null)).toBeNull();
    const video = createSnapshot({ avoidZones: [{ id: entityId('v'), rect: { x: 100, y: 250, width: 100, height: 100 }, reason: 'video' }] });
    expect(quietReason(video, NORMAL, card)).toBe('video');
  });

  it('SkillFrequency 映射到单宠最短间隔；off 永不自主', () => {
    for (const f of ['off', 'rare', 'normal', 'lively'] as const) {
      expect(minAutoIntervalSec(f)).toBe(SKILL_FREQUENCY_MIN_INTERVAL_SEC[f]);
      expect(minReactionIntervalSec(f)).toBe(REACTION_MIN_INTERVAL_SEC[f]);
    }
    expect(minAutoIntervalSec('off')).toBe(Number.POSITIVE_INFINITY);
  });
});

function decal(ttlSec: number): WorldDecalSpec {
  return { platformId: card, ttlSec, render: () => undefined };
}

describe('随页印记池（蓝图 2.2 WorldDecalSpec）', () => {
  it(`上限 ${String(DECAL_POOL_LIMIT)} 个，FIFO 挤出最旧的`, () => {
    const pool = new DecalPool();
    const specs = Array.from({ length: DECAL_POOL_LIMIT + 3 }, () => decal(1));
    for (const s of specs) pool.add(s);
    expect(pool.size).toBe(DECAL_POOL_LIMIT);
    expect(pool.view()[0]?.spec).toBe(specs[3]);
  });

  it('协程进行中保持不透明；结束后按 ttlSec 线性渐隐并移除；clear 即刻清空', () => {
    const pool = new DecalPool();
    const a = decal(2);
    pool.add(a);
    pool.step(5);
    expect(pool.view()[0]?.alpha).toBe(1);
    pool.release([a]);
    pool.step(1);
    expect(pool.view()[0]?.alpha).toBeCloseTo(0.5);
    pool.step(1.01);
    expect(pool.size).toBe(0);
    const remove = pool.add(decal(2));
    pool.add(decal(2));
    remove();
    expect(pool.size).toBe(1);
    pool.clear();
    expect(pool.size).toBe(0);
  });
});

describe('引擎文案并入宠物词典', () => {
  it('宠物同名键优先，只补宠物声明的语言；无词典时按默认语言建一份', () => {
    const merged = withKitLocales({ zh: { 'kit.skill.blocked': '不行', mine: '我的' }, 'zh-TW': { mine: 'x' } }, 'zh');
    expect(Object.keys(merged).sort()).toEqual(['zh', 'zh-TW']);
    expect(merged['zh']?.['kit.skill.blocked']).toBe('不行');
    expect(merged['zh']?.['kit.skill.wait']).toBe(KIT_SKILL_LOCALES['zh']?.['kit.skill.wait']);
    expect(merged['zh-TW']?.['kit.skill.wait']).toBe(KIT_SKILL_LOCALES['zh']?.['kit.skill.wait']);
    expect(Object.keys(withKitLocales(undefined, 'fr'))).toEqual(['fr']);
    expect(withKitLocales(undefined, 'fr')['fr']?.['kit.skill.wait']).toBe(KIT_SKILL_LOCALES['en']?.['kit.skill.wait']);
    for (const lang of Object.keys(KIT_SKILL_LOCALES)) expect(Object.keys(KIT_SKILL_LOCALES[lang] ?? {}).sort()).toEqual(Object.keys(KIT_SKILL_LOCALES['en'] ?? {}).sort());
  });
});
