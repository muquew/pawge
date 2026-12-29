import { createSnapshot, entityId, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { bubbleWidth, crowdedAbove } from '../src/bubble.js';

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

  it('横贯整个窗口的色块两侧爬不了，但有外框，不算字；没有外框的字两侧看着能爬也算字', () => {
    const at = (framed: boolean, climb: boolean): ReturnType<typeof createSnapshot> =>
      createSnapshot({ width: 412, platforms: [ground, platform('p', { x: 0, y: 380, width: 412, height: 90 }, { framed, climbLeft: climb, climbRight: climb })] });
    expect(crowdedAbove(at(true, false), 200, 470)).toBe(false);
    expect(crowdedAbove(at(false, true), 200, 470)).toBe(true);
  });

  it('吸顶的页头也让开：气泡画在最上层，会压住导航', () => {
    const header = { id: entityId('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 412, height: 90 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
    const snap = createSnapshot({ width: 412, platforms: [ground], occluders: [header] });
    expect(crowdedAbove(snap, 200, 150)).toBe(true);
    expect(crowdedAbove(createSnapshot({ width: 412, platforms: [ground], occluders: [{ ...header, alwaysFront: false }] }), 200, 150)).toBe(false);
  });

  it('按那句话有多长来量：旁边的空只够短的一句', () => {
    const snap = createSnapshot({ width: 390, platforms: [ground, platform('button', { x: 20, y: 414, width: 171, height: 50 }, { ...words, semantic: 'control' })] });
    expect(crowdedAbove(snap, 300, 498)).toBe(true);
    expect(crowdedAbove(snap, 300, 498, [], bubbleWidth('你好，这页由我来夹着', 390))).toBe(false);
    expect(crowdedAbove(snap, 300, 498, [], bubbleWidth("Hi! I'll keep your place on this page.", 390))).toBe(true);
  });

  it('当不了台面的图、密码框也不能压；离窗口上沿太近的放不下', () => {
    const rect = { x: 20, y: 400, width: 372, height: 60 };
    expect(crowdedAbove(createSnapshot({ width: 412, platforms: [ground, platform('art', rect, { semantic: 'media', perch: 'never' })] }), 200, 470)).toBe(true);
    expect(crowdedAbove(createSnapshot({ width: 412, platforms: [ground], avoidZones: [{ id: entityId('pw'), rect, reason: 'sensitiveInput' }] }), 200, 470)).toBe(true);
    const empty = createSnapshot({ width: 412, platforms: [ground] });
    expect(crowdedAbove(empty, 200, 70)).toBe(true);
    expect(crowdedAbove(empty, 200, 100)).toBe(false);
  });

  it('整块画布的应用里它就站在画布前面：身后那张滚不走的画面不算，画布上的字照样算；站在画布外面的照样让开', () => {
    const canvas = { x: 0, y: 44, width: 412, height: 756 };
    const at = (more: ReadonlyArray<{ x: number; y: number; width: number; height: number }> = []) => createSnapshot({ width: 412, platforms: [ground], bareText: [canvas, ...more], backdrops: [canvas] });
    expect(crowdedAbove(at(), 200, 700)).toBe(false);
    expect(crowdedAbove(at([{ x: 0, y: 630, width: 412, height: 40 }]), 200, 700)).toBe(true);
    const low = { ...canvas, y: 300, height: 100 };
    expect(crowdedAbove(createSnapshot({ width: 412, platforms: [ground], bareText: [low], backdrops: [low] }), 200, 450)).toBe(true);
  });
});
