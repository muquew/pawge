/**
 * @pawge/pet-chameleon —— 旗舰宠物像素变色龙（蓝图 2.5）：好奇心旺盛又有点怕生的像素小龙，喜欢躲起来观察，被发现会害羞。
 * 位打包像素方案（炮塔眼、调色板拟态），六个技能见蓝图 5.9；外观是原生分辨率的程序化像素画（art/draw.ts）。
 */
export {
  CHAMELEON_CHARACTER,
  CHAMELEON_INTERESTS,
  CHAMELEON_META,
  CHAMELEON_PERSONALITY,
  CHAMELEON_POSE_STYLE,
  CHAMELEON_PRIVATE_EXPRESSIONS,
  CHAMELEON_PRIVATE_POSES,
  CHAMELEON_VOICE,
} from './character.js';
export { CHAMELEON_LOCALES } from './locales.js';
export { BADGE_MAX_AREA, CAMO_HOLD_SEC, SHED_SKIN, createChameleonSkills } from './skills.js';
export { CHAMELEON_INTENTS, HIDE_AND_PEEK, SHY_ANNOYANCE, SHY_CAMOUFLAGE } from './mind.js';
export { CHAMELEON_CONFIG, chameleonPixelPack, createChameleon, createChameleonPipeline, createChameleonPuppet } from './pet.js';
export { buildChameleonPixelPack, CHAMELEON_CLIPS, CHAMELEON_EXPRESSIONS, CHAMELEON_PIXEL_INDEX, CHAMELEON_PIXEL_PALETTE, TONGUE_COLOR, TONGUE_DARK } from './art/pixel.js';
export { TONGUE_RANGE_PX, TongueProp, mouthLocal, mouthOf } from './tongue.js';
