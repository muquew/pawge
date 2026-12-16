import { CORE_POSES } from '@pawge/vocab';
import { buildPlaceholderAtlasPack, type AtlasPackV1 } from '../../src/index.js';
import { FIXTURE_ACTIONS, FIXTURE_CHARACTER, FIXTURE_MARKERS } from './character.js';

/** 纯色块便于像素采样 */
export const ATLAS_COLOR: readonly [number, number, number] = [200, 80, 60];

/** 夹具：占位图集包，只生成核心姿态与夹具动作（'kick' 留给 fallback 测试） */
export function buildAtlasFixture(): Promise<AtlasPackV1> {
  return buildPlaceholderAtlasPack(FIXTURE_CHARACTER, { poses: [...CORE_POSES, ...FIXTURE_ACTIONS], markers: FIXTURE_MARKERS, fill: `rgb(${ATLAS_COLOR.join(',')})` });
}
