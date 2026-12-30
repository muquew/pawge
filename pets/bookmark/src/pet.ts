import type { ModularPetConfig, PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { createMotionLocomotion, createVerletChain } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createProceduralVectorPuppet } from '@pawge/kit-render-2d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { createBookmarkBody, embody } from './art/body.js';
import { BOOKMARK_CHARACTER, BOOKMARK_META, BOOKMARK_PAINT_BOX, BOOKMARK_POSE_STYLE, BOOKMARK_VOICE } from './character.js';
import { BOOKMARK_POSE_SEC, createBookmarkMind, createBookmarkStyle } from './mind.js';
import { createBookmarkSkills } from './skills.js';

const character = BOOKMARK_CHARACTER;

/** The Bookmark Sprite has one look: a bending sheet of paper with jointed limbs, traced from its design sheets. */
export function createBookmarkPuppet(_variantId?: string): PuppetAdapter {
  const body = createBookmarkBody();
  return embody(createProceduralVectorPuppet({ character, body, chainFactory: createVerletChain }), body);
}

export function createBookmarkPipeline(_variantId?: string): RenderPipeline {
  return createCanvas2DPipeline();
}

/**
 * The Bookmark Sprite, assembled from the official kits: a studious mind on a daytime schedule that answers the
 * reader (mind.ts), motion with climbing and gliding, the paper body, and six skills (skills.ts). Each call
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
    poseSec: BOOKMARK_POSE_SEC,
    knockedDown: { pose: 'x-flat', sec: 1.1 },
    // paper, not fur
    touchSounds: { tap: { preset: 'rustle', volume: 0.2 }, pet: { preset: 'rustle', volume: 0.15 } },
    voice: BOOKMARK_VOICE,
  };
}

/** A ready-made config (one pet's worth of state: use createBookmarkConfig for each further pet). */
export const BOOKMARK_CONFIG: ModularPetConfig = createBookmarkConfig();

/** Factory: a fresh instance every time (the kernel creates one per slot). */
export function createBookmark(): ModularPet {
  return createModularPet(createBookmarkConfig());
}
