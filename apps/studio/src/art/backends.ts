/**
 * 美术制作与后端对比台（蓝图 9.2 第 3 条）的后端表：同一角色的四种 2D 躯体后端。
 * 资产缺省用 kit-render-2d 的占位包；导入的资产替换对应后端的那一份。
 */
import type { CharacterSpec, PetWorld, PuppetAdapter, PuppetFrameInput } from '@pawge/contracts';
import {
  buildPlaceholderAtlasPack,
  buildPlaceholderPixelPack,
  buildPlaceholderRigPack,
  createAtlasPuppet,
  createPixelPuppet,
  createProceduralVectorPuppet,
  createRigPuppet,
  type AtlasPackV1,
  type PixelPackV1,
  type RigPackV1,
} from '@pawge/kit-render-2d';
import { createVerletChain } from '@pawge/kit-motion';

export const BACKENDS = [
  { id: 'vector', label: '程序化矢量' },
  { id: 'rig', label: '2D 骨骼（RigPack）' },
  { id: 'pixel', label: '像素（PixelPack）' },
  { id: 'atlas', label: '序列帧图集（AtlasPack）' },
] as const;
export type BackendId = (typeof BACKENDS)[number]['id'];

export interface BackendAssets {
  readonly rig: RigPackV1;
  readonly pixel: PixelPackV1;
  readonly atlas: AtlasPackV1;
}

export async function placeholderAssets(character: CharacterSpec): Promise<BackendAssets> {
  return { rig: buildPlaceholderRigPack(character), pixel: buildPlaceholderPixelPack(character), atlas: await buildPlaceholderAtlasPack(character) };
}

export function createPuppetFor(id: BackendId, character: CharacterSpec, assets: BackendAssets): PuppetAdapter {
  switch (id) {
    case 'vector':
      return createProceduralVectorPuppet({ character, chainFactory: createVerletChain });
    case 'rig':
      return createRigPuppet({ character, pack: assets.rig, chainFactory: createVerletChain });
    case 'pixel':
      return createPixelPuppet({ character, pack: assets.pixel, chainFactory: createVerletChain });
    case 'atlas':
      return createAtlasPuppet({ character, pack: assets.atlas });
  }
}

const GAIT_RATE: Readonly<Record<string, number>> = { walk: 1.25, run: 2, climb: 1 };
const GAIT_VX: Readonly<Record<string, number>> = { walk: 95, run: 220 };

/** 预览格子的一帧输入：步态类姿态推进步相，其余原地；脚底在 (x, y) */
export function previewInput(pose: string, expression: string, t: number, x: number, y: number, facing: -1 | 1): PuppetFrameInput {
  const rate = GAIT_RATE[pose];
  return {
    x,
    y,
    vx: (GAIT_VX[pose] ?? 0) * facing,
    vy: 0,
    facing,
    pose,
    gaitPhase: rate ? (t * rate) % 1 : 0,
    expression,
    gazeTarget: null,
    blinkMode: 'normal',
    chainMoodScale: { stiffness: 1, amplitude: 1 },
    squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
    groundDistancePx: 0,
  };
}

export function cellViewport(width: number, height: number, scale: number, dpr: number, theme: 'light' | 'dark'): PetWorld['viewport'] {
  return { width, height, dpr, scale, visible: { x: 0, y: 0, width, height }, pinchScale: 1, reducedMotion: false, theme, modalActive: false };
}
