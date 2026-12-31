import { decodePixelFrame, viewportCell } from '@pawge/kit-render-2d';
import { createSnapshot, platform, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { CHAMELEON_CHARACTER, chameleonPixelPack, createChameleonConfig } from '../src/index.js';

/**
 * 被拎起来时画的是“捏着尾巴尖倒吊着”：访客的指针得真的落在尾巴尖上，不是按在脸上、尾巴在半空里谁也没捏着。
 * 尾巴尖在哪儿从像素帧里量，改了那几帧画、忘了改捏的位置，这里会红
 */
const PACK = chameleonPixelPack();
const card = platform('card', { x: 300, y: 500, width: 600, height: 200 });
const snap = createSnapshot({ platforms: [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), card] });

/** 一帧最上面四行有墨的格子：尾巴尖那一小截的左右边（相对脚底锚点，逻辑像素）和顶 */
function tailTip(frame: number): { left: number; right: number; top: number; bottom: number } {
  const px = decodePixelFrame(PACK.frames[frame] ?? '', PACK.width, PACK.height, PACK.bitsPerPixel);
  const xs: number[] = [];
  let top = -1;
  for (let y = 0; y < PACK.height && (top < 0 || y < top + 4); y++) {
    const row = Array.from({ length: PACK.width }, (_, x) => x).filter((x) => (px[y * PACK.width + x] ?? 0) !== 0);
    if (row.length === 0) continue;
    if (top < 0) top = y;
    // 蹬起来的脚有时也够到这几行：只看离尾巴近的那一撮
    if (xs.length === 0) xs.push(...row);
    else xs.push(...row.filter((x) => Math.abs(x - (xs[0] ?? x)) < 5));
  }
  return { left: Math.min(...xs) - PACK.anchor.x, right: Math.max(...xs) + 1 - PACK.anchor.x, top: top - PACK.anchor.y, bottom: top + 4 - PACK.anchor.y };
}

describe('捏着尾巴尖拎起来', () => {
  it.each([[0.5, 1, 1], [0.6, -1, 1], [0.74, 1, 1], [1, 1, 1], [1, -1, 1], [1.4, -1, 1], [2, 1, 1], [1, 1, 1.25], [1, -1, 1.1], [1.4, 1, 1.75]] as const)('大小 %f、面朝 %i、屏幕 × %f：指针落在尾巴尖上，每一帧都是', (scale, facing, dpr) => {
    const vp = { ...TEST_VIEWPORT, dpr, width: 1280, height: 800, scale, visible: { x: 0, y: 0, width: 1280, height: 800 } };
    const l = createChameleonConfig().createLocomotion();
    l.spawn(snap, [], vp);
    for (let i = 0; i < 120; i++) l.step(1 / 60, snap, [], vp);
    l.moveToPoint(l.getState().x + facing * 60);
    for (let i = 0; i < 120; i++) l.step(1 / 60, snap, [], vp);
    expect(l.getState().facing).toBe(facing);
    const at = { x: 620, y: 260 };
    l.beginDrag(at.x, at.y);
    for (let i = 0; i < 60; i++) l.step(1 / 60, snap, [], vp);
    const s = l.getState();
    const cell = viewportCell(PACK.pixelScale, vp);
    // 指针在画里的哪一格：朝左的整张画左右翻过来
    const cx = ((at.x - s.x) * s.facing) / cell;
    const cy = (at.y - s.y) / cell;
    const frames = PACK.clips['dragged']?.frames ?? [];
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) {
      const tip = tailTip(f);
      expect(cx, '左右').toBeGreaterThanOrEqual(tip.left - 0.5);
      expect(cx, '左右').toBeLessThanOrEqual(tip.right + 0.5);
      expect(cy, '上下').toBeGreaterThanOrEqual(tip.top);
      expect(cy, '上下').toBeLessThanOrEqual(tip.bottom);
    }
  });

  it.each([[1, 0.75], [1.25, 1], [1.5, 1], [2, 1], [1.25, 1.4], [1.5, 1.4]] as const)('屏幕 × %f、大小 %f：在卡片上捏着身子的哪一处拎起来、挪一点再放下，都站回这张卡片上，不掉到下面那张去', (dpr, scale) => {
    const words = platform('words', { x: 320, y: 518, width: 540, height: 60 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
    const page = createSnapshot({ width: 1280, height: 1100, platforms: [platform('ground', { x: 0, y: 1100, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), card, words, platform('low', { x: 300, y: 860, width: 600, height: 120 })] });
    const vp = { ...TEST_VIEWPORT, dpr, width: 1280, height: 1100, scale, visible: { x: 0, y: 0, width: 1280, height: 1100 } };
    const h = CHAMELEON_CHARACTER.heightPx * scale;
    for (const grab of [0.8, 0.5, 0.35, 0.2, 0.08]) {
      const l = createChameleonConfig().createLocomotion();
      l.spawn({ ...page, platforms: [card] }, [], vp);
      for (let i = 0; i < 120; i++) l.step(1 / 60, page, [], vp);
      const s0 = l.getState();
      expect(s0.anchorPlatformId).toBe(card.id);
      const y = s0.y - h * grab;
      const inward = s0.x < card.rect.x + card.rect.width / 2 ? 1 : -1; // 出生点是随机的：往卡片中间那头挪，不然贴着边的一挪就出了卡片
      l.beginDrag(s0.x, y);
      for (let i = 0; i < 50; i++) {
        l.moveDrag(s0.x + inward * Math.min(i * 6, 60), y, inward * 6, 0);
        l.step(1 / 60, page, [], vp);
      }
      l.releaseDrag(0, 0);
      let s = l.getState();
      for (let i = 0; i < 200 && s.stance !== 'grounded'; i++) s = l.step(1 / 60, page, [], vp);
      expect(s.anchorPlatformId, `捏在 ${grab}`).toBe(card.id);
    }
  });
});
