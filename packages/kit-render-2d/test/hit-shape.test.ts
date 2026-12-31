import type { LocomotionSnapshot, PuppetAdapter } from '@pawge/contracts';
import { createSnapshot, frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createCanvas2DPipeline, createPixelPuppet, createProceduralVectorPuppet, createRigPuppet } from '../src/index.js';
import { HIT_SLOP_PX } from '../src/hit-test.js';
import { FIXTURE_CHARACTER } from './fixtures/character.js';
import { buildPixelFixture } from './fixtures/pixel.js';
import { buildRigFixture } from './fixtures/rig.js';
import { realSurfaces } from './helpers.js';

const character = FIXTURE_CHARACTER;
const PIXEL = buildPixelFixture();
const RIG = buildRigFixture();

type Screen = readonly [scale: number, dpr: number];
/** 这几种屏幕上每个姿态都量；别的几种轮着来，每种量三分之一：一格一格地问很慢，全量要跑上一两分钟 */
const EVERY_POSE: ReadonlySet<string> = new Set(['1,1', '1,1.5', '1,2']);
/** 宠物倍率 × 屏幕倍率：整数倍、分数倍、手机的三倍屏，以及缩小网页时不足一的倍率 */
const SCREENS: ReadonlyArray<Screen> = [
  [1, 1],
  [1, 1.25],
  [1, 1.5],
  [1, 2],
  [1, 3],
  [1, 0.67],
  [0.75, 1],
  [1.25, 1],
  [1.5, 1.25],
  [2, 2],
];
/** 矢量与骨骼后端不凑整格，屏幕倍率差不出什么，挑几种看着就行 */
const FEW_SCREENS: ReadonlyArray<Screen> = [
  [1, 1],
  [1.5, 1.25],
  [1, 2],
];

const BACKENDS: ReadonlyArray<readonly [name: string, pixelScale: number | undefined, screens: ReadonlyArray<Screen>, create: () => PuppetAdapter]> = [
  ['PixelPuppet', PIXEL.pixelScale, SCREENS, () => createPixelPuppet({ character, pack: PIXEL, random: () => 0.5 })],
  ['ProceduralVectorPuppet', undefined, FEW_SCREENS, () => createProceduralVectorPuppet({ character, random: () => 0.5 })],
  ['RigPuppet', undefined, FEW_SCREENS, () => createRigPuppet({ character, pack: RIG, random: () => 0.5 })],
];

const LOCO: LocomotionSnapshot = {
  x: 0, y: 0, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 9999, anchorPlatformId: null, scrollParentId: null,
  peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

/** 轮廓外这么近（CSS 像素）处处都算点中。放宽是 3px，但拾取图一格有半个多像素粗，单独凸出来的一小格旁边只保得住 1px */
const NEAR_PX = 1;
/** 轮廓外再远这么多就一定不算 */
const FAR_PX = 5;

interface Shape {
  readonly drawn: number;
  /** 画出来却点不中的 */
  readonly missed: number;
  /** 紧挨着轮廓、该算点中却没有的 */
  readonly tight: number;
  /** 离轮廓老远却点得中的 */
  readonly stray: number;
  /** 绘制盒比画出来的加上放宽的那一圈小了多少（CSS 像素）：内核先拿盒子粗筛，小了那一圈就用不上 */
  readonly cut: number;
}

/** 照舞台的样子把一个姿态画到真画布上，再拿画出来的设备像素去问 hitTest */
function compare(puppet: PuppetAdapter, pixelScale: number | undefined, pose: string, scale: number, dpr: number, at: { x: number; y: number; facing: 1 | -1 }, squash = 1): Shape {
  const viewport = { ...TEST_VIEWPORT, scale, dpr };
  const surfaces = realSurfaces(dpr);
  const pipeline = createCanvas2DPipeline({ pixelScale });
  pipeline.mount(surfaces, viewport);
  puppet.mount(viewport);
  const squashStretch = { sx: 1 / Math.sqrt(squash), sy: squash, tiltRad: 0 };
  const input = frameInput(pose, { ...at, squashStretch, gaitPhase: 0.3, vx: 0 });
  const loco = { ...LOCO, ...at, squashStretch };
  for (let i = 0; i < 14; i++) puppet.step(1 / 60, input);
  // 画两遍：头一遍画完才知道屏幕倍率
  for (let i = 0; i < 2; i++) {
    pipeline.render({ puppet, loco, snapshot: createSnapshot(), decals: [], props: [], viewport });
  }
  const layer = surfaces.layers.get('body');
  if (!layer) throw new Error('no body layer');
  const { width, height } = layer.canvas;
  const data = layer.ctx.getImageData(0, 0, width, height).data;
  const opaque = (x: number, y: number): boolean => (data[(y * width + x) * 4 + 3] ?? 0) > 250;
  const inked = (x: number, y: number): boolean => (data[(y * width + x) * 4 + 3] ?? 0) > 0;

  /** 离画出来的东西不超过 FAR_PX（方形，比圆形宽一点，判得松）。只有远处误中的才问，平时一次都用不上 */
  const r = Math.ceil(FAR_PX * dpr);
  const near = (x: number, y: number): boolean => {
    for (let j = Math.max(0, y - r); j <= Math.min(height - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(width - 1, x + r); i++) if (inked(i, j)) return true;
    return false;
  };

  const hit = (x: number, y: number): boolean => puppet.hitTest(layer.rect.x + (x + 0.5) / dpr, layer.rect.y + (y + 0.5) / dpr);
  const n = NEAR_PX * dpr;
  let drawn = 0;
  let missed = 0;
  let tight = 0;
  let stray = 0;
  let [left, top, right, bottom] = [width, height, 0, 0];
  // 轮廓上的像素一个不漏地问；身子里面和远处一片都一样，隔几个问一个，省得跑上几分钟
  const skip = Math.max(2, Math.round(dpr * 4));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sampled = x % skip === 0 && y % skip === 0;
      if (opaque(x, y)) {
        drawn++;
        [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
        const [l, r2, u, d] = [!opaque(x - 1, y), !opaque(x + 1, y), !opaque(x, y - 1), !opaque(x, y + 1)];
        if ((l || r2 || u || d || sampled) && !hit(x, y)) missed++;
        if ((l && !hit(x - n, y)) || (r2 && !hit(x + n, y)) || (u && !hit(x, y - n)) || (d && !hit(x, y + n))) tight++;
      } else if (sampled && hit(x, y) && !near(x, y)) stray++;
    }
  }
  pipeline.dispose();
  for (const l of surfaces.layers.values()) l.canvas.width = l.canvas.height = 0; // 画布的内存这就还回去，不等回收
  const box = puppet.getPaintBounds();
  if (!box) throw new Error('no paint bounds');
  const room = Math.min(
    layer.rect.x + left / dpr - box.x,
    layer.rect.y + top / dpr - box.y,
    box.x + box.width - (layer.rect.x + right / dpr),
    box.y + box.height - (layer.rect.y + bottom / dpr),
  );
  return { drawn, missed, tight, stray, cut: Math.max(0, HIT_SLOP_PX - room) };
}

describe('点得中的就是看得见的', () => {
  for (const [name, pixelScale, screens, create] of BACKENDS) {
    it.each(screens)(`${name}：画出来的像素都点得中，远处点不中（宠物 × %d，屏幕 × %d）`, async (scale, dpr) => {
      const bad: string[] = [];
      const turn = screens.findIndex((s) => s[0] === scale && s[1] === dpr) % 3;
      // 落脚点不在整格上、左右都朝过：每个姿态换一处
      for (const [i, pose] of character.poses.entries()) {
        if (i % 3 !== turn && !EVERY_POSE.has(`${String(scale)},${String(dpr)}`)) continue;
        await new Promise((done) => setTimeout(done)); // 一口气跑完整份文件，Firefox 一直没空回收，内存能涨到 6 到 10 GB，机器跟着卡死
        const p = create();
        const at = { x: 400 + (i % 7) * 0.45, y: 600 - (i % 5) * 0.6, facing: i % 2 === 0 ? (1 as const) : (-1 as const) };
        const s = compare(p, pixelScale, pose, scale, dpr, at);
        p.dispose();
        expect(s.drawn, pose).toBeGreaterThan(200 * scale * scale * dpr * dpr);
        if (s.cut > 0) bad.push(`${pose}：绘制盒把放宽的那一圈截掉 ${s.cut.toFixed(2)}px`);
        if (s.missed + s.tight + s.stray > 0) bad.push(`${pose}：轮廓上点不中 ${String(s.missed)}，挨着轮廓点不中 ${String(s.tight)}，远处误中 ${String(s.stray)}`);
      }
      expect(bad).toEqual([]);
    }, 60_000);
  }

  it.each([0.65, 0.8, 1.25])('PixelPuppet：落地压扁、拉长时（× %d）也一样；像素风不变形，拾取也不跟着变形', (squash) => {
    for (const dpr of [1, 1.5, 2]) {
      const p = createPixelPuppet({ character, pack: PIXEL, random: () => 0.5 });
      const s = compare(p, PIXEL.pixelScale, 'land', 1, dpr, { x: 400.4, y: 600.3, facing: -1 }, squash);
      p.dispose();
      expect([s.missed, s.tight, s.stray], `屏幕 × ${String(dpr)}`).toEqual([0, 0, 0]);
    }
  });
});
