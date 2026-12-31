import type { ModularPetConfig, PageSnapshot, PetPeerInfo, PetWorld, PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { createVerletChain, type HoldAt, MotionLocomotion } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createPixelPuppet, type PixelPackV1 } from '@pawge/kit-render-2d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { buildChameleonPixelPack } from './art/sprite.js';
import { CHAMELEON_CHARACTER, CHAMELEON_HANG_DROP, CHAMELEON_META, CHAMELEON_PAINT_BOX, CHAMELEON_PEEK_OVER, CHAMELEON_POSE_STYLE, CHAMELEON_VOICE } from './character.js';
import { createChameleonMind, createChameleonStyle } from './mind.js';
import { drawnScale, PIXEL_SCALE } from './size.js';
import { createChameleonSkills } from './skills.js';

const character = CHAMELEON_CHARACTER;
/** The pixel pack is built once on demand and shared (read-only) */
let pixelPack: PixelPackV1 | null = null;

export function chameleonPixelPack(): PixelPackV1 {
  pixelPack ??= buildChameleonPixelPack(character);
  return pixelPack;
}

/** Body: bit-packed pixel frames (the only look) */
export function createChameleonPuppet(_variantId: string): PuppetAdapter {
  return createPixelPuppet({ character, pack: chameleonPixelPack(), chainFactory: createVerletChain });
}

/** Pixel pipeline: no smoothing, render origin snapped to whole pixels at pixelScale */
export function createChameleonPipeline(_variantId: string): RenderPipeline {
  return createCanvas2DPipeline({ pixelScale: chameleonPixelPack().pixelScale });
}

/**
 * A chameleon's walk: a quick step through the air, then a slow rock on its feet before the next one. One slow spell per
 * cycle, over the frames with its feet on the ground (WALK_MS in sprite.ts): it hardly moves along while they are down.
 * Smooth, and over a stride it keeps about 0.8 of walking pace.
 */
export function chameleonWalkPulse(gaitPhase: number): number {
  // how far from the middle of the grounded frames, round the cycle (0 to 0.5)
  const away = Math.abs(((((gaitPhase - 0.9) % 1) + 1.5) % 1) - 0.5);
  const down = away < 0.24 ? Math.cos((Math.PI / 2) * (away / 0.24)) ** 2 : 0;
  // the peak stays under the run threshold (150 px/s at walk 95 px/s), so it still reads as a walk
  return 1.54 - 1.34 * down;
}

type Viewport = PetWorld['viewport'];

/**
 * It moves as big as it is drawn (size.ts). At 125% its body is a fifth larger than heightPx: the room it needs above a
 * card, how far down it hangs from one, how much of it shows when it peeks over an edge and the length of its stride all go
 * by the body on screen, or its tail curls round nothing and its back covers the line above.
 */
class ChameleonLocomotion extends MotionLocomotion {
  #seen: Viewport | null = null;
  #sized: Viewport | null = null;

  override spawn(snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: Viewport): void {
    super.spawn(snapshot, peers, this.#asDrawn(viewport));
  }

  override step(dt: number, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: Viewport): ReturnType<MotionLocomotion['step']> {
    return super.step(dt, snapshot, peers, this.#asDrawn(viewport));
  }

  override enterFromEdge(edge: 'left' | 'right', yRatio: number, vxSign: -1 | 1, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: Viewport): void {
    super.enterFromEdge(edge, yRatio, vxSign, snapshot, peers, this.#asDrawn(viewport));
  }

  /** The same viewport with the drawn scale; one object per viewport, and handed one of its own it leaves it as it is */
  #asDrawn(viewport: Viewport): Viewport {
    if (this.#sized === null || (viewport !== this.#seen && viewport !== this.#sized)) {
      const scale = drawnScale(viewport);
      this.#seen = viewport;
      this.#sized = scale === viewport.scale ? viewport : { ...viewport, scale };
    }
    return this.#sized;
  }
}

/**
 * Picked up, it hangs upside down from the tip of its tail (the 'dragged' clip): the visitor's fingers pinch it two rows
 * under the end of the tail (44 rows above the feet anchor), three columns behind the middle. In body heights:
 * ChameleonLocomotion already goes by the drawn size, so the same share fits every screen.
 */
const CHAMELEON_HOLD_AT: HoldAt = { up: (42 * PIXEL_SCALE) / character.heightPx, side: (-3 * PIXEL_SCALE) / character.heightPx };

/**
 * The Pixel Chameleon, assembled from the official kits: a shy, nosy mind (mind.ts), motion with its rocking walk,
 * climbing and hanging, the pixel body, and six skills (skills.ts). It takes on the colour of the card it sleeps on,
 * and goes the colour of the background when it covers its eyes. Each call gives fresh skills and pose style.
 */
export function createChameleonConfig(): ModularPetConfig {
  return {
    meta: CHAMELEON_META,
    character,
    createPuppet: createChameleonPuppet,
    // it never breaks into a run on its own, however far it goes: only a fright (a 'run' decision) makes it hurry
    createLocomotion: () => new ChameleonLocomotion({ heightPx: character.heightPx, paintBox: CHAMELEON_PAINT_BOX, peekOver: CHAMELEON_PEEK_OVER, holdAt: CHAMELEON_HOLD_AT, walkPulse: chameleonWalkPulse, params: { runDistancePx: Number.POSITIVE_INFINITY, climbViewportWalls: false, hangDropRatio: CHAMELEON_HANG_DROP } }),
    createMind: createChameleonMind,
    createRenderPipeline: createChameleonPipeline,
    skills: createChameleonSkills(),
    poseStyle: CHAMELEON_POSE_STYLE,
    stylePose: createChameleonStyle(),
    surfaceTint: { sleepSec: 20, sleepMax: 0.85, poses: { coverEyes: 1 } },
    knockedDown: { pose: 'x-flat', sec: 1.1 },
    touchSounds: { tap: { preset: 'pop', volume: 0.2 } },
    voice: CHAMELEON_VOICE,
  };
}

/** A ready-made config (one pet's worth of state: use createChameleonConfig for each further pet). */
export const CHAMELEON_CONFIG: ModularPetConfig = createChameleonConfig();

/** Factory: a fresh instance every time (the kernel creates one per slot) */
export function createChameleon(): ModularPet {
  return createModularPet(createChameleonConfig());
}
