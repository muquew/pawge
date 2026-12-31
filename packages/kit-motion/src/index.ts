/**
 * @pawge/kit-motion —— 帧率无关空间运动与寻路包（蓝图 8.3）。
 * 只依赖契约；宠物包把 createMotionLocomotion 填进 ModularPetConfig.createLocomotion，
 * 把 createVerletChain 作为 PhysicsChainFactory 注入躯体后端（实施计划 G14）。
 */
export { FLING_SPEED, MotionLocomotion, createMotionLocomotion, type HoldAt, type MotionLocomotionOptions } from './locomotion.js';
export { hangSpots, withHeadroom, wordRects, type HangRoom } from './surfaces.js';
export { MOTION_PARAMS, FIXED_DT, type MotionParams } from './params.js';
export { SmartSpawnSolver, reservePerch, type SpawnPoint, type SpawnRequest } from './spawn.js';
export { planPath, solveJump, type PathStep, type PlanRequest } from './planner.js';
export { VerletChain, createVerletChain } from './chain.js';
