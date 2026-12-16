/**
 * @pawge/pet-bookmark —— 旗舰宠物书签精灵（蓝图 2.5）：夹在书页间长大的纸片精灵，爱读、爱整理，安静而认真，偶尔得意。
 * 默认方案为 2D 骨骼，程序化矢量与 3D 平面化为可切换皮肤；六个技能见蓝图 5.9。
 */
export {
  BOOKMARK_CHARACTER,
  BOOKMARK_INTERESTS,
  BOOKMARK_META,
  BOOKMARK_PERSONALITY,
  BOOKMARK_POSE_STYLE,
  BOOKMARK_PRIVATE_EXPRESSIONS,
  BOOKMARK_PRIVATE_POSES,
  BOOKMARK_VOICE,
} from './character.js';
export { BOOKMARK_LOCALES } from './locales.js';
export { createBookmarkSkills, HIGHLIGHT_INK, STAMP_INK } from './skills.js';
export { BOOKMARK_CONFIG, createBookmark, createBookmarkPipeline, createBookmarkPuppet } from './pet.js';
export { buildBookmarkRigPack } from './art/rig.js';
export { createBookmarkVectorBody } from './art/vector.js';
export { buildBookmarkGlb } from './art/toon.js';
