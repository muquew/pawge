/**
 * Pawge rig — generic 2D skeletal runtime. Entry: createRigPet(container, pack).
 */
export { RAD, clamp, lerp, matLocal, matMul, matApply, matInvert } from './math.js';
export { Skeleton } from './skeleton.js';
export { Animation, AnimationState, easeFn, EASE_NAMES } from './animation.js';
export { IkConstraint, PhysicsConstraint } from './constraints.js';
export { parseSkinPath, bindSkinPath, deformSkinPath } from './skin.js';
export { SvgRigRenderer, ART_TAGS } from './renderer-svg.js';
export { RigPet, createRigPet, ACTION_FALLBACKS, REQUIRED_ACTIONS, CONTRACT_EXPRESSIONS } from './pet.js';
