import { createRecordingContext2D } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { drawRibbon, isChainRibbonStyle, type ChainRibbonStyle } from '../src/index.js';

const STYLE: ChainRibbonStyle = { outlineWidth: 1.8, underside: 0.2, twist: 1.3, bendTwist: 0.8, fork: 0.6, minWidth: 0.72 };
const COLORS = { front: [234, 107, 88] as const, outline: [60, 54, 51] as const };
const nodes = Array.from({ length: 9 }, (_v, i) => ({ x: Math.sin(i * 0.6) * 6, y: i * 10 }));

describe('布带式物理链', () => {
  it('风格参数校验：越界或缺项被拒', () => {
    expect(isChainRibbonStyle(STYLE)).toBe(true);
    expect(isChainRibbonStyle({ ...STYLE, minWidth: 0 })).toBe(false);
    expect(isChainRibbonStyle({ ...STYLE, underside: 2 })).toBe(false);
    expect(isChainRibbonStyle({ outlineWidth: 1 })).toBe(false);
  });

  it('翻面时用背面色填充，正反两色都出现；描边一笔闭合且带燕尾剪口', () => {
    const rec = createRecordingContext2D();
    const fills: unknown[] = [];
    const ctx = new Proxy(rec.ctx, {
      set(t, k, v) {
        if (k === 'fillStyle') fills.push(v);
        return Reflect.set(t, k, v);
      },
    });
    drawRibbon(ctx, nodes, [5, 12], STYLE, COLORS, 1);
    expect(new Set(fills).size).toBeGreaterThanOrEqual(2);
    expect(fills).toContain('rgb(234, 107, 88)');
    const strokes = rec.calls.filter((c) => c.method === 'stroke').length;
    expect(strokes).toBe(2); // 折痕 + 墨线
    // 尖端：剪口点在末节点之前（沿脊线回退 fork × 尖宽）
    const lines = rec.calls.filter((c) => c.method === 'lineTo').map((c) => c.args as [number, number]);
    expect(lines.some(([x, y]) => Math.abs(y - (80 - 12 * 0.6)) < 1.5 && Math.abs(x - Math.sin(8 * 0.6) * 6) < 3)).toBe(true);
  });

  it('不描边、平头也能画；节点不足时什么都不画', () => {
    const rec = createRecordingContext2D();
    drawRibbon(rec.ctx, nodes, [5, 12], { ...STYLE, outlineWidth: 0, fork: 0 }, COLORS, 1);
    expect(rec.calls.filter((c) => c.method === 'stroke').length).toBe(1);
    const empty = createRecordingContext2D();
    drawRibbon(empty.ctx, [{ x: 0, y: 0 }], [5, 12], STYLE, COLORS, 1);
    expect(empty.calls.length).toBe(0);
  });
});
