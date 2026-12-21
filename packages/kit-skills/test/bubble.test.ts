import { createSnapshot, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { crowdedAbove } from '../src/bubble.js';

const ground = platform('ground', { x: 0, y: 800, width: 412, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
const words = { climbLeft: false, climbRight: false } as const;

describe('crowdedAbove：头顶上是不是挤满了字（可以晚点说的话先不说）', () => {
  it('头顶两侧都是正文：气泡左右怎么挪都会压字', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('para', { x: 20, y: 400, width: 372, height: 60 }, { ...words })],
    });
    expect(crowdedAbove(snap, 200, 470)).toBe(true);
  });

  it('只有左边一个短链接：气泡往右挪就让开了', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('link', { x: 20, y: 430, width: 112, height: 19 }, { ...words })],
    });
    expect(crowdedAbove(snap, 200, 470)).toBe(false);
  });

  it('当不了台面的小字也算：页脚两栏栏目名把头顶的左右都占了', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground],
      bareText: [
        { x: 20, y: 420, width: 150, height: 18 },
        { x: 200, y: 420, width: 190, height: 18 },
      ],
    });
    expect(crowdedAbove(snap, 200, 470)).toBe(true);
  });

  it('有外框的卡片不算字（气泡本来就浮在卡片上）', () => {
    const snap = createSnapshot({ width: 412, platforms: [ground, platform('card', { x: 20, y: 300, width: 372, height: 300 })] });
    expect(crowdedAbove(snap, 200, 470)).toBe(false);
  });
});
