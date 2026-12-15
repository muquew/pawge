import type { CharacterSpec } from '@pawge/contracts';
import { CORE_POSES } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import { contrastRatio, privacyViolations, validateCharacterSpec } from '../src/index.js';

const good: CharacterSpec = {
  id: 'demo-pet',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#888888', accent: '#ffaa00', outline: '#6b6b6b', shade: '#555555' },
  poses: [...CORE_POSES, 'wave', 'x-spin'],
  expressions: ['neutral', 'happy', 'x-grin'],
  markers: ['footDown'],
  fallback: { 'x-spin': 'turnAway', 'x-grin': 'happy', kick: 'stomp', stomp: 'jump' },
  variants: [{ id: 'box', nameKey: 'variant.box', renderMode: 'canvas2d' }],
  defaultVariant: 'box',
};

describe('角色规格校验（蓝图 2.4）', () => {
  it('合规规格零问题', () => {
    expect(validateCharacterSpec(good)).toEqual([]);
  });

  it('逐条抓出违规', () => {
    const bad: CharacterSpec = {
      ...good,
      id: 'Bad_Id',
      heightPx: 120,
      palette: { ...good.palette, outline: '#f0f0f0' },
      poses: good.poses.filter((p) => p !== 'idle').concat(['dance' as never]),
      expressions: ['x-nofallback'],
      fallback: { a: 'b', b: 'a' },
      defaultVariant: 'missing',
    };
    const problems = validateCharacterSpec(bad).join('\n');
    for (const needle of ['Bad_Id', 'heightPx', '对比度', '"idle"', '"dance"', 'x-nofallback', '"a"', 'missing']) expect(problems).toContain(needle);
  });

  it('对比度计算', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('rgb(255, 255, 255)', '#ffffff')).toBeCloseTo(1, 5);
  });
});

describe('持久化隐私检查（蓝图 6.1、11.3）', () => {
  it('放行数值、布尔与短枚举', () => {
    expect(privacyViolations({ energy: 50, asleep: false, mood: 'happy', visits: [1, 2] })).toEqual([]);
  });
  it('拦下 URL、长文本与过深嵌套', () => {
    expect(privacyViolations({ u: 'https://example.com/a' })).toHaveLength(1);
    expect(privacyViolations({ t: 'x'.repeat(65) })).toHaveLength(1);
    let deep: unknown = 1;
    for (let i = 0; i < 10; i++) deep = { d: deep };
    expect(privacyViolations(deep).length).toBeGreaterThan(0);
  });
});
