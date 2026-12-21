/**
 * @pawge/pet-bookmark —— 旗舰宠物书签精灵（蓝图 2.5）：夹在书页间长大的纸片精灵，爱读、爱整理，安静而认真，偶尔得意。
 * 一种外观：用原设定图抠出的纸偶；六个技能大多由读者的举动引出来（skills.ts）。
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
export { BOOKMARK_REACTIONS, createBookmarkSkills, HIGHLIGHT_INK, STAMP_INK, TRIGGERED } from './skills.js';
export { createBookmarkMind, createBookmarkStyle } from './mind.js';
export { BOOKMARK_CONFIG, createBookmark, createBookmarkConfig, createBookmarkPipeline, createBookmarkPuppet } from './pet.js';
export { bookmarkArtDecoded, createBookmarkCutoutBody, whenBookmarkArtReady } from './art/cutout.js';
