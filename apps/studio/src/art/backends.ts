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
  type VectorBody,
} from '@pawge/kit-render-2d';
import { buildPlaceholderGlb, createToonGltfPuppet, type ToonModel } from '@pawge/kit-render-3d';
import { createVerletChain } from '@pawge/kit-motion';
import { BOOKMARK_CHARACTER, createBookmarkBody } from '@pawge/pet-bookmark';
import { CHAMELEON_CHARACTER, chameleonPixelPack } from '@pawge/pet-chameleon';
import { DUMMY_CHARACTER } from '@pawge/pet-dummy-box';
import { loadSheepdogModel, SHEEPDOG_CHARACTER } from '@pawge/pet-sheepdog';

export type BackendId = 'vector' | 'rig' | 'pixel' | 'atlas' | 'toon3d';

export const BACKEND_LABELS: Readonly<Record<BackendId, string>> = {
  vector: '程序化矢量',
  rig: '2D 骨骼（RigPack）',
  pixel: '像素（PixelPack）',
  atlas: '序列帧图集（AtlasPack）',
  toon3d: '3D 平面化（glTF）',
};

export interface BackendAssets {
  readonly rig: RigPackV1;
  readonly pixel: PixelPackV1;
  readonly atlas: AtlasPackV1;
  readonly glb: Uint8Array | ToonModel;
  /** 程序化矢量躯体；缺省为内置软团子 */
  readonly vectorBody?: (() => VectorBody) | undefined;
}

/** 对比台的一个评审对象：一个角色 + 参与并排的后端 + 各后端资产 */
export interface ArtSubject {
  readonly id: string;
  readonly label: string;
  readonly character: CharacterSpec;
  readonly backends: ReadonlyArray<BackendId>;
  readonly assets: BackendAssets;
}

export async function placeholderAssets(character: CharacterSpec): Promise<BackendAssets> {
  return { rig: buildPlaceholderRigPack(character), pixel: buildPlaceholderPixelPack(character), atlas: await buildPlaceholderAtlasPack(character), glb: buildPlaceholderGlb(character) };
}

/**
 * 评审对象：灰盒用占位资产看四种 2D 后端；书签精灵看它的矢量纸片（照原设定图描的）；
 * 像素变色龙看它的位打包像素方案（Pixel Adventure 2 原作像素）；牧羊犬看它的三维模型。
 */
export async function artSubjects(): Promise<ReadonlyArray<ArtSubject>> {
  const bookmarkBase = await placeholderAssets(BOOKMARK_CHARACTER);
  return [
    { id: 'dummy-box', label: '方块宠物（练习素材）', character: DUMMY_CHARACTER, backends: ['vector', 'rig', 'pixel', 'atlas'], assets: await placeholderAssets(DUMMY_CHARACTER) },
    {
      id: 'bookmark',
      label: '书签精灵',
      character: BOOKMARK_CHARACTER,
      backends: ['vector'],
      assets: { ...bookmarkBase, vectorBody: createBookmarkBody },
    },
    {
      id: 'chameleon',
      label: '像素变色龙',
      character: CHAMELEON_CHARACTER,
      backends: ['pixel'],
      assets: { ...(await placeholderAssets(CHAMELEON_CHARACTER)), pixel: chameleonPixelPack() },
    },
    {
      id: 'sheepdog',
      label: '牧羊犬',
      character: SHEEPDOG_CHARACTER,
      backends: ['toon3d'],
      assets: { ...(await placeholderAssets(SHEEPDOG_CHARACTER)), glb: await loadSheepdogModel() },
    },
  ];
}

export function renderModeOf(id: BackendId): 'canvas2d' | 'webgl2' {
  return id === 'toon3d' ? 'webgl2' : 'canvas2d';
}

export function createPuppetFor(id: BackendId, character: CharacterSpec, assets: BackendAssets): PuppetAdapter {
  switch (id) {
    case 'vector':
      return createProceduralVectorPuppet({ character, body: assets.vectorBody?.(), chainFactory: createVerletChain });
    case 'rig':
      return createRigPuppet({ character, pack: assets.rig, chainFactory: createVerletChain });
    case 'pixel':
      return createPixelPuppet({ character, pack: assets.pixel, chainFactory: createVerletChain });
    case 'atlas':
      return createAtlasPuppet({ character, pack: assets.atlas });
    case 'toon3d':
      return createToonGltfPuppet({ character, model: assets.glb, chainFactory: createVerletChain });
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
