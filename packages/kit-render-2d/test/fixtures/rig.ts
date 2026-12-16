import { CORE_POSES } from '@pawge/vocab';
import { buildPlaceholderRigPack, type RigPackV1 } from '../../src/index.js';
import { FIXTURE_ACTIONS, FIXTURE_CHARACTER, FIXTURE_MARKERS } from './character.js';

/** 夹具：占位骨骼包，只生成核心姿态与夹具动作（'kick' 留给 fallback 测试） */
export function buildRigFixture(): RigPackV1 {
  return buildPlaceholderRigPack(FIXTURE_CHARACTER, { poses: [...CORE_POSES, ...FIXTURE_ACTIONS], markers: FIXTURE_MARKERS });
}
