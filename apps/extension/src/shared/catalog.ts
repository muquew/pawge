/**
 * Popup 展示用的官方宠物目录：Popup 不加载宠物代码，只需要名字、美术方案与记忆版本号。
 * 与宠物包本身的一致性由单元测试逐项对账（宠物新增方案或升级记忆版本时测试会失败）。
 */
import type { OfficialPetName } from './settings.js';

export interface CatalogEntry {
  readonly schemaVersion: number;
  readonly defaultVariant: string;
  readonly variants: ReadonlyArray<string>;
}

export const PET_CATALOG: Readonly<Record<OfficialPetName, CatalogEntry>> = Object.freeze({
  bookmark: { schemaVersion: 1, defaultVariant: 'rig', variants: ['rig', 'vector', 'toon3d'] },
  chameleon: { schemaVersion: 1, defaultVariant: 'pixel', variants: ['pixel'] },
});
