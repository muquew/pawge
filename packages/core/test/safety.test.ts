import type { EntityId, SafetyMode } from '@pawge/contracts';
import { createSnapshot } from '@pawge/testkit';
import { SAFETY_MODE_CAPABILITIES } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import { ComplianceTracker, computeVerdict, SAFETY_ACK_GRACE_MS, SENSITIVE_MARGIN_PX } from '../src/index.js';

const PW = 'e:pw' as EntityId;
const INPUT = 'e:in' as EntityId;
const ORDER: readonly SafetyMode[] = ['avertGaze', 'yieldModal', 'dragged', 'yieldInput', 'quiet'];

function inputsFor(active: ReadonlySet<SafetyMode>) {
  const focus = active.has('avertGaze') ? PW : active.has('yieldInput') ? INPUT : null;
  return {
    snapshot: createSnapshot({
      viewport: { modalActive: active.has('yieldModal') },
      avoidZones: [
        { id: PW, rect: { x: 100, y: 100, width: 200, height: 30 }, reason: 'sensitiveInput' },
        { id: INPUT, rect: { x: 100, y: 200, width: 200, height: 30 }, reason: 'input' },
      ],
      signals: { focusedAvoidZoneId: focus },
    }),
    reducedMotion: active.has('quiet'),
    pageVisible: true,
    dragged: active.has('dragged'),
  };
}

describe('安全裁决真值表（蓝图 7.2）', () => {
  // 五个条件的全部 32 种组合
  const combos: Array<Set<SafetyMode>> = [];
  for (let mask = 0; mask < 1 << ORDER.length; mask++) combos.push(new Set(ORDER.filter((_, i) => (mask & (1 << i)) !== 0)));

  it.each(combos.map((c) => [[...c].join('+') || 'none', c] as const))('%s', (_, active) => {
    // avertGaze 与 yieldInput 都来自焦点：同一时刻焦点只能在一处，avertGaze 优先占用焦点
    const v = computeVerdict(inputsFor(active), null);
    const expected = ORDER.find((m) => active.has(m)) ?? 'normal';
    expect(v.mode).toBe(expected);
    const caps = SAFETY_MODE_CAPABILITIES[expected];
    expect(v.allowSkills).toBe(caps.skills !== 'none');
    expect(v.allowDomEffects).toBe(caps.domEffects);
  });

  it('页面隐藏同样进入 quiet；打字（无焦点区）进入 yieldInput', () => {
    expect(computeVerdict({ ...inputsFor(new Set()), pageVisible: false }, null).mode).toBe('quiet');
    const typing = createSnapshot({ signals: { isTyping: true } });
    expect(computeVerdict({ snapshot: typing, reducedMotion: false, pageVisible: true, dragged: false }, null).mode).toBe('yieldInput');
  });

  it('avertGaze 的 avoidRects 为全部敏感框外扩边距；yieldInput 只含焦点输入区', () => {
    const v = computeVerdict(inputsFor(new Set(['avertGaze'])), null);
    expect(v.avoidRects).toEqual([{ x: 100 - SENSITIVE_MARGIN_PX, y: 100 - SENSITIVE_MARGIN_PX, width: 200 + 2 * SENSITIVE_MARGIN_PX, height: 30 + 2 * SENSITIVE_MARGIN_PX }]);
    const y = computeVerdict(inputsFor(new Set(['yieldInput'])), null);
    expect(y.avoidRects).toHaveLength(1);
    expect(y.avoidRects[0]?.y).toBeLessThan(200);
  });

  it('内容不变时返回同一对象', () => {
    const inp = inputsFor(new Set(['avertGaze']));
    const a = computeVerdict(inp, null);
    expect(computeVerdict(inp, a)).toBe(a);
    expect(computeVerdict(inputsFor(new Set()), null)).toBe(computeVerdict(inputsFor(new Set()), null));
  });

  it('合规跟踪：宽限期内不判违规；确认后只看包围盒', () => {
    const c = new ComplianceTracker();
    c.observe('yieldModal', 1000);
    expect(c.violates(1000 + SAFETY_ACK_GRACE_MS - 1, null, [])).toBe(false);
    expect(c.violates(1000 + SAFETY_ACK_GRACE_MS, null, [])).toBe(true);
    c.acknowledge('yieldModal');
    expect(c.violates(2000, { x: 0, y: 0, width: 10, height: 10 }, [])).toBe(false);
    expect(c.violates(2000, { x: 0, y: 0, width: 10, height: 10 }, [{ x: 5, y: 5, width: 10, height: 10 }])).toBe(true);
    c.observe('normal', 3000);
    expect(c.violates(9000, null, [])).toBe(false);
  });
});
