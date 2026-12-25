import type { ModularPetConfig, PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { createMotionLocomotion, createVerletChain } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createProceduralVectorPuppet } from '@pawge/kit-render-2d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { createBookmarkCutoutBody, whenBookmarkArtReady } from './art/cutout.js';
import { BOOKMARK_CHARACTER, BOOKMARK_META, BOOKMARK_PAINT_BOX, BOOKMARK_POSE_STYLE, BOOKMARK_VOICE } from './character.js';
import { createBookmarkMind, createBookmarkStyle } from './mind.js';
import { createBookmarkSkills } from './skills.js';

const character = BOOKMARK_CHARACTER;

/** The Bookmark Sprite has one look: the cut-out puppet made from its original design sheets. */
export function createBookmarkPuppet(_variantId?: string): PuppetAdapter {
  return createProceduralVectorPuppet({ character, body: createBookmarkCutoutBody(), chainFactory: createVerletChain });
}

export function createBookmarkPipeline(_variantId?: string): RenderPipeline {
  return createCanvas2DPipeline();
}

/**
 * The Bookmark Sprite, assembled from the official kits: a studious mind on a daytime schedule that answers the
 * reader (mind.ts), motion with climbing and gliding, the cut-out paper body, and six skills (skills.ts). Each call
 * gives fresh skills and a fresh pose style, which keep a little state per pet.
 */
export function createBookmarkConfig(): ModularPetConfig {
  return {
    meta: BOOKMARK_META,
    character,
    createPuppet: createBookmarkPuppet,
    createLocomotion: () => createMotionLocomotion({ heightPx: character.heightPx, paintBox: BOOKMARK_PAINT_BOX, params: { climbViewportWalls: false } }),
    createMind: createBookmarkMind,
    createRenderPipeline: createBookmarkPipeline,
    skills: createBookmarkSkills(),
    poseStyle: BOOKMARK_POSE_STYLE,
    stylePose: createBookmarkStyle(),
    voice: BOOKMARK_VOICE,
    // The cut-out art decodes once per page; mounting after it means the first frame already shows the real pieces
    preload: whenBookmarkArtReady,
  };
}

/** A ready-made config (one pet's worth of state: use createBookmarkConfig for each further pet). */
export const BOOKMARK_CONFIG: ModularPetConfig = createBookmarkConfig();

/** Factory: a fresh instance every time (the kernel creates one per slot). */
export function createBookmark(): ModularPet {
  return createModularPet(createBookmarkConfig());
}
