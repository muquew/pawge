import type { ModularPetConfig, PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { createMotionLocomotion, createVerletChain } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createPixelPuppet, type PixelPackV1 } from '@pawge/kit-render-2d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { buildChameleonPixelPack } from './art/sprite.js';
import { CHAMELEON_CHARACTER, CHAMELEON_HANG_DROP, CHAMELEON_META, CHAMELEON_PAINT_BOX, CHAMELEON_PEEK_OVER, CHAMELEON_POSE_STYLE, CHAMELEON_VOICE } from './character.js';
import { createChameleonMind, createChameleonStyle } from './mind.js';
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
 * A chameleon's walk: a quick step, then a slow rock before the next one (speed per half stride, peaking in the
 * middle of the step frames). Smooth, and never so slow it crawls: over a stride it keeps about 0.8 of walking pace.
 */
export function chameleonWalkPulse(gaitPhase: number): number {
  const u = (gaitPhase * 2) % 1;
  // the peak stays under the run threshold (150 px/s at walk 95 px/s), so it still reads as a walk
  return 1 + 0.55 * Math.cos(2 * Math.PI * (u - 0.175));
}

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
    createLocomotion: () => createMotionLocomotion({ heightPx: character.heightPx, paintBox: CHAMELEON_PAINT_BOX, peekOver: CHAMELEON_PEEK_OVER, walkPulse: chameleonWalkPulse, params: { runDistancePx: Number.POSITIVE_INFINITY, climbViewportWalls: false, hangDropRatio: CHAMELEON_HANG_DROP } }),
    createMind: createChameleonMind,
    createRenderPipeline: createChameleonPipeline,
    skills: createChameleonSkills(),
    poseStyle: CHAMELEON_POSE_STYLE,
    stylePose: createChameleonStyle(),
    surfaceTint: { sleepSec: 20, sleepMax: 0.85, poses: { coverEyes: 1 } },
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
