import type { ModularPetConfig, PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion, createVerletChain } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createProceduralVectorPuppet } from '@pawge/kit-render-2d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { createBookmarkCutoutBody, whenBookmarkArtReady } from './art/cutout.js';
import { BOOKMARK_CHARACTER, BOOKMARK_INTERESTS, BOOKMARK_META, BOOKMARK_PERSONALITY, BOOKMARK_POSE_STYLE, BOOKMARK_VOICE } from './character.js';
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
 * The Bookmark Sprite, assembled from the official kits: a studious mind on a daytime schedule that likes
 * headings and body text, motion with climbing, the cut-out paper body, and six skills. Private poses show up through
 * poseStyle when it sleeps, sits, stretches or turns away.
 */
export const BOOKMARK_CONFIG: ModularPetConfig = {
  meta: BOOKMARK_META,
  character,
  createPuppet: createBookmarkPuppet,
  createLocomotion: () => createMotionLocomotion({ heightPx: character.heightPx }),
  createMind: () => createLifeMind({ personality: BOOKMARK_PERSONALITY, schedule: 'day', heightPx: character.heightPx, interests: BOOKMARK_INTERESTS }),
  createRenderPipeline: createBookmarkPipeline,
  skills: createBookmarkSkills(),
  poseStyle: BOOKMARK_POSE_STYLE,
  voice: BOOKMARK_VOICE,
  // The cut-out art decodes once per page; mounting after it means the first frame already shows the real pieces
  preload: whenBookmarkArtReady,
};

/** Factory: a fresh instance every time (the kernel creates one per slot). */
export function createBookmark(): ModularPet {
  return createModularPet({ ...BOOKMARK_CONFIG, skills: createBookmarkSkills() });
}
