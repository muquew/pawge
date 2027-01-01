import type { ModularPetConfig, RenderPipeline } from '@pawge/contracts';
import { createMotionLocomotion, type HoldAt } from '@pawge/kit-motion';
import { createFxLayers } from '@pawge/kit-render-2d';
import { createToonGltfPuppet, createWebGLBodyPipeline, type ToonModel } from '@pawge/kit-render-3d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { loadSheepdogModel } from './art/model.js';
import { SHEEPDOG_CHARACTER, SHEEPDOG_META, SHEEPDOG_PAINT_BOX, SHEEPDOG_VOICE } from './character.js';
import { createSheepdogMind, createSheepdogStyle, SHEEPDOG_POSE_SEC, SHEEPDOG_RISE_SEC } from './mind.js';

const character = SHEEPDOG_CHARACTER;

/** Picked up by the scruff of its neck */
const HOLD_AT: HoldAt = { up: 0.8, side: 0.1 };

export function createSheepdogPipeline(_variantId?: string): RenderPipeline {
  return createWebGLBodyPipeline({ fx: createFxLayers() });
}

/**
 * The sheepdog, assembled from the official kits: a calm mind without tricks (mind.ts), motion on four legs (it doesn't
 * climb: where it can't jump it walks off the side of the screen and drops in from above), and a 3D body.
 * Each call gives a fresh pose style. The model is shared.
 */
export function createSheepdogConfig(model: ToonModel): ModularPetConfig {
  return {
    meta: SHEEPDOG_META,
    character,
    createPuppet: () => createToonGltfPuppet({ character, model }),
    createLocomotion: () =>
      createMotionLocomotion({
        heightPx: character.heightPx,
        widthRatio: 1.05,
        paintBox: SHEEPDOG_PAINT_BOX,
        holdAt: HOLD_AT,
        // an amble; the strides are as long as the clips' paws travel, so they don't slide
        params: { climbViewportWalls: false, climbCards: false, walkSpeedPx: 58, runSpeedPx: 165, strideRatio: 0.66, runStrideRatio: 1, accelPx: 150, runDistancePx: Number.POSITIVE_INFINITY },
      }),
    createMind: createSheepdogMind,
    createRenderPipeline: createSheepdogPipeline,
    stylePose: createSheepdogStyle(),
    poseSec: SHEEPDOG_POSE_SEC,
    riseSec: SHEEPDOG_RISE_SEC,
    // its eyes are under the fringe: following the mouse, the whole head and body would turn after it all the time
    watchesPointer: false,
    knockedDown: { pose: 'lie', sec: 1.4 },
    touchSounds: { tap: { preset: 'rustle', volume: 0.15 }, pet: { preset: 'rustle', volume: 0.12 } },
    voice: SHEEPDOG_VOICE,
  };
}

/** A fresh instance around a model that is already unpacked (loadSheepdogModel) */
export function createSheepdogFrom(model: ToonModel): ModularPet {
  return createModularPet(createSheepdogConfig(model));
}

/** Factory: a fresh instance every time. Asynchronous, because the first one unpacks the model */
export async function createSheepdog(): Promise<ModularPet> {
  return createSheepdogFrom(await loadSheepdogModel());
}
