import { platform } from '@pawge/testkit';
import { INTERACTION_VERBS, PLATFORM_MATERIALS } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import { ANCHORED_VERBS, FALLBACK_VERBS, MATERIAL_RESPONSES, platformBusy, responseFor, skillCanTarget, verbAllowed, type VerbContext } from '../src/index.js';

const VIEWPORT = 1280 * 800;
const free: VerbContext = { viewportArea: VIEWPORT, anchoredIds: new Set() };
const rect = { x: 0, y: 0, width: 300, height: 60 };

describe('材质反应表（蓝图 5.7）', () => {
  it('覆盖全部材质，动词都在引擎词表内，mark 处处可用', () => {
    for (const m of PLATFORM_MATERIALS) {
      const r = MATERIAL_RESPONSES[m];
      expect(r.material).toBe(m);
      for (const v of r.verbs) expect(INTERACTION_VERBS).toContain(v);
      expect(r.verbs).toContain('mark');
      expect(Object.isFrozen(MATERIAL_RESPONSES)).toBe(true);
    }
  });

  it('玻璃只能轻敲与留痕；地面只能留痕', () => {
    expect([...MATERIAL_RESPONSES.glass.verbs].sort()).toEqual(['bump', 'mark']);
    expect(MATERIAL_RESPONSES.ground.verbs).toEqual(['mark']);
  });

  it('规则 1：抠字只限纸面的标题与正文', () => {
    expect(verbAllowed('pluck', platform('h', rect, { semantic: 'heading' }), free)).toBe(true);
    expect(verbAllowed('pluck', platform('t', rect, { semantic: 'text' }), free)).toBe(true);
    expect(verbAllowed('pluck', platform('c', rect, { semantic: 'edge' }), free)).toBe('kit.target.semantic');
    expect(verbAllowed('pluck', platform('k', rect, { semantic: 'code', material: 'code' }), free)).toBe('kit.target.material');
  });

  it('规则 2：材质推断不出（fallback）时只开放 bump 与 mark', () => {
    const p = platform('x', rect, { materialSource: 'fallback' });
    expect(responseFor(p).verbs).toEqual(FALLBACK_VERBS);
    for (const v of INTERACTION_VERBS) expect(verbAllowed(v, p, free) === true, v).toBe(FALLBACK_VERBS.includes(v));
  });

  it('规则 3：media 上 lift 只限小图标与徽章', () => {
    const small = platform('s', { x: 0, y: 0, width: 40, height: 40 }, { material: 'media', semantic: 'media' });
    const big = platform('b', { x: 0, y: 0, width: 600, height: 400 }, { material: 'media', semantic: 'media' });
    expect(verbAllowed('lift', small, free)).toBe(true);
    expect(verbAllowed('lift', big, free)).toBe('kit.target.size');
  });

  it('规则 4：宠物所在的锚定平台只许 press / bump（mark 不动元素）', () => {
    const p = platform('a', rect);
    const anchored: VerbContext = { viewportArea: VIEWPORT, anchoredIds: new Set([p.id]) };
    for (const v of INTERACTION_VERBS) {
      const r = verbAllowed(v, p, anchored);
      if (ANCHORED_VERBS.includes(v)) expect(r, v).toBe(true);
      else expect(r, v).toBe('kit.target.anchored');
    }
    expect(skillCanTarget(['fold', 'press'], p, anchored)).toBe(true);
    expect(skillCanTarget(['fold', 'lift'], p, anchored)).toBe('kit.target.anchored');
    expect(skillCanTarget([], p, anchored)).toBe(true);
  });

  it('承受 T1 效果的平台标记为忙（不得被选为新的跳跃目标）', () => {
    expect(platformBusy(platform('a', rect))).toBe(false);
    expect(platformBusy(platform('b', rect, { effectOffset: { dx: 0, dy: 3, rotRad: 0 } }))).toBe(true);
  });
});
