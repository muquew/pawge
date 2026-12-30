import type { LocomotionSnapshot, PageSnapshot, PetWorld, Rect2D, SkillExecutionContext, SlotSurface, SlotSurfaces } from '@pawge/contracts';
import { createSnapshot, entityId, frameInput, platform, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleonConfig, createChameleonPipeline, createChameleonPuppet, mouthOf, TongueProp } from '../src/index.js';

type Viewport = PetWorld['viewport'];

/** Pet size × screen ratio. 125% and 175% are common Windows laptops, 110% a page zoomed in one step */
const SCREENS: ReadonlyArray<readonly [scale: number, dpr: number]> = [
  [1, 1],
  [1, 1.1],
  [1, 1.25],
  [1, 1.5],
  [1, 1.75],
  [1, 2],
  [0.75, 1.25],
  [1.5, 1.25],
  [1.5, 1.75],
];

const RECT: Rect2D = { x: 48, y: 48, width: 384, height: 480 };

/** A real canvas set up the way the stage does it */
function surface(dpr: number): { readonly surfaces: SlotSurfaces; readonly ctx: CanvasRenderingContext2D; readonly alphas: () => Uint8ClampedArray; readonly width: number; readonly height: number } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(RECT.width * dpr);
  canvas.height = Math.round(RECT.height * dpr);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d');
  const begin = (): CanvasRenderingContext2D => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, -RECT.x * dpr, -RECT.y * dpr);
    return ctx;
  };
  const body: SlotSurface = { layer: 'body', canvas, rect: RECT, dpr, begin };
  const alphas = (): Uint8ClampedArray => ctx.getImageData(0, 0, canvas.width, canvas.height).data.filter((_, i) => i % 4 === 3);
  return { surfaces: { body, acquire: () => body, releaseIdle: () => undefined }, ctx, alphas, width: canvas.width, height: canvas.height };
}

/** The solid pixels on the canvas, as a box on the page (CSS px) */
function drawnBox(s: ReturnType<typeof surface>, dpr: number): { left: number; top: number; right: number; bottom: number } {
  const a = s.alphas();
  let [left, top, right, bottom] = [s.width, s.height, 0, 0];
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++)
      if ((a[y * s.width + x] ?? 0) > 250) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
  return { left: RECT.x + left / dpr, top: RECT.y + top / dpr, right: RECT.x + right / dpr, bottom: RECT.y + bottom / dpr };
}

const LOCO: LocomotionSnapshot = {
  x: 0, y: 0, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 9999, anchorPlatformId: null, scrollParentId: null,
  peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

/** Draws the body the way it goes on the page and says where a skill takes its mouth to be */
function put(pose: string, viewport: Viewport, at: { x: number; y: number; facing: 1 | -1 }, steps: number) {
  const s = surface(viewport.dpr);
  const pipeline = createChameleonPipeline('pixel');
  const puppet = createChameleonPuppet('pixel');
  pipeline.mount(s.surfaces, viewport);
  puppet.mount(viewport);
  const loco = { ...LOCO, ...at };
  for (let i = 0; i < steps; i++) puppet.step(1 / 60, frameInput(pose, at));
  pipeline.render({ puppet, loco, snapshot: createSnapshot({ platforms: [] }), decals: [], props: [], viewport });
  const skill = { puppet, locomotion: { getState: () => loco }, world: { viewport } } as unknown as SkillExecutionContext;
  return { s, puppet, mouth: mouthOf(skill), box: drawnBox(s, viewport.dpr) };
}

/** One art pixel as it was drawn (CSS px), going by how wide the body came out */
function cellOf(box: { left: number; right: number }, unit: { left: number; right: number }): number {
  return ((box.right - box.left) / (unit.right - unit.left)) * 2;
}

describe('everything goes by the size its body really has on the screen', () => {
  // the frame the tongue comes out in (mouth open, head forward) and one standing still
  for (const [pose, steps] of [['x-tongueShot', 34], ['idle', 8]] as const)
    it(`the tongue starts at the mouth on every screen: ${pose}`, () => {
      for (const facing of [1, -1] as const) {
        const at = { x: 231.3, y: 301.7, facing };
        const one = put(pose, { ...TEST_VIEWPORT, scale: 1, dpr: 1 }, at, steps);
        for (const [scale, dpr] of SCREENS) {
          const q = put(pose, { ...TEST_VIEWPORT, scale, dpr }, at, steps);
          const cell = cellOf(q.box, one.box);
          // counted in art pixels from the corner of the drawn body, the mouth is where it is at 1:1
          const label = `scale ${String(scale)} dpr ${String(dpr)} facing ${String(facing)}`;
          expect(Math.abs((q.mouth.x - q.box.left) / cell - (one.mouth.x - one.box.left) / 2), label).toBeLessThan(0.3);
          expect(Math.abs((q.mouth.y - q.box.top) / cell - (one.mouth.y - one.box.top) / 2), label).toBeLessThan(0.3);
          // and the box others ask for (bubbles, room for a second pet, the pointer) is the body as drawn
          const b = q.puppet.getBounds();
          expect(b === null ? 0 : b.width, label).toBeCloseTo(q.box.right - q.box.left, 1);
        }
      }
    });

  it('the tongue is made of the same whole pixels as the body', () => {
    for (const [scale, dpr] of SCREENS) {
      const s = surface(dpr);
      const root = { x: 201, y: 181 };
      const tongue = new TongueProp(() => root, () => ({ x: 330, y: 120 }), () => scale);
      tongue.extension = 1;
      s.surfaces.body.begin(RECT);
      tongue.renderForegroundProps(s.ctx);
      const alphas = s.alphas();
      expect(alphas.some((v) => v === 255)).toBe(true);
      expect([...new Set(alphas)].filter((v) => v !== 0 && v !== 255), `scale ${String(scale)} dpr ${String(dpr)}`).toEqual([]);
    }
  });

  it('hung up by its tail, the hook goes round the bottom edge of the card on every screen', () => {
    const card = { x: 60, y: 200, width: 320, height: 60 };
    const snapshot: PageSnapshot = createSnapshot({ width: 480, height: 560, platforms: [platform('card', card, { climbLeft: true, climbRight: true }), platform('ground', { x: 0, y: 560, width: 480, height: 0 }, { semantic: 'edge', material: 'ground' })] });
    /** How far above the card's bottom edge its tail reaches, in art pixels */
    const hook = (scale: number, dpr: number): number => {
      const viewport: Viewport = { ...TEST_VIEWPORT, width: 480, height: 560, visible: { x: 0, y: 0, width: 480, height: 560 }, scale, dpr };
      const loco = createChameleonConfig().createLocomotion();
      loco.spawn(snapshot, [], viewport);
      let st = loco.step(1 / 60, snapshot, [], viewport);
      for (let i = 0; i < 600 && st.stance !== 'grounded'; i++) st = loco.step(1 / 60, snapshot, [], viewport);
      loco.navigateToPlatform(entityId('card'));
      for (let i = 0; i < 900 && (st.inTransit || st.anchorPlatformId !== entityId('card') || st.stance !== 'grounded'); i++) st = loco.step(1 / 60, snapshot, [], viewport);
      expect(loco.hangUnder?.(entityId('card'), 200)).toBe(true);
      for (let i = 0; i < 900 && (i < 5 || st.inTransit); i++) st = loco.step(1 / 60, snapshot, [], viewport);
      const one = put('hang', { ...TEST_VIEWPORT, scale: 1, dpr: 1 }, { x: st.x, y: st.y, facing: 1 }, 8);
      const q = put('hang', viewport, { x: st.x, y: st.y, facing: 1 }, 8);
      return (card.y + card.height - q.box.top) / cellOf(q.box, one.box);
    };
    const usual = hook(1, 1);
    expect(usual).toBeGreaterThan(2);
    for (const [scale, dpr] of SCREENS) expect(Math.abs(hook(scale, dpr) - usual), `scale ${String(scale)} dpr ${String(dpr)}`).toBeLessThan(1.1);
  });
});
