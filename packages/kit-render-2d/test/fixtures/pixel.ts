import { CORE_POSES } from '@pawge/vocab';
import { buildPlaceholderPixelPack, PLACEHOLDER_PIXEL_H, PLACEHOLDER_PIXEL_W, type PixelPackV1 } from '../../src/index.js';
import { FIXTURE_ACTIONS, FIXTURE_CHARACTER, FIXTURE_MARKERS } from './character.js';

export const PX_W: number = PLACEHOLDER_PIXEL_W;
export const PX_H: number = PLACEHOLDER_PIXEL_H;

/** 夹具：占位像素包，只生成核心姿态与夹具动作（'kick' 留给 fallback 测试） */
export function buildPixelFixture(): PixelPackV1 {
  return buildPlaceholderPixelPack(FIXTURE_CHARACTER, { poses: [...CORE_POSES, ...FIXTURE_ACTIONS], markers: FIXTURE_MARKERS });
}
