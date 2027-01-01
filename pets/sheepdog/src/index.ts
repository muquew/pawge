/**
 * @pawge/pet-sheepdog: a quiet, shaggy 3D dog. No tricks: it keeps you company, with expressions and moves of its own.
 * Its model and animation come from the dog in Blender Studio's game DOGWALK (CC BY 4.0, art/CREDITS.md).
 */
export { SHEEPDOG_CHARACTER, SHEEPDOG_INTERESTS, SHEEPDOG_META, SHEEPDOG_PAINT_BOX, SHEEPDOG_PERSONALITY, SHEEPDOG_PRIVATE_POSES, SHEEPDOG_VOICE } from './character.js';
export { SHEEPDOG_LOCALES } from './locales.js';
export { createSheepdogMind, createSheepdogStyle, SHEEPDOG_POSE_SEC, SHEEPDOG_RISE_SEC } from './mind.js';
export { createSheepdog, createSheepdogConfig, createSheepdogFrom, createSheepdogPipeline } from './pet.js';
export { loadSheepdogModel } from './art/model.js';
