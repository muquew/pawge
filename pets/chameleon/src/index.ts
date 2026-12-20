/**
 * @pawge/pet-chameleon —— 旗舰宠物像素变色龙（蓝图 2.5）：好奇心旺盛又有点怕生的像素小龙，喜欢躲起来观察，被发现会害羞。
 * 位打包像素方案（调色板拟态、心情写在颜色上），六个技能大多由访客的举动引出来（skills.ts）；外观是 Pixel Frog《Pixel Adventure 2》的变色龙（CC0，art/CREDITS.md），
 * 缺的动作照原作逐帧改出（src/art/sprite.ts）。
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
export { BADGE_MAX_AREA, CAMO_HOLD_SEC, CHAMELEON_HABITS, CHAMELEON_REACTIONS, createChameleonSkills, TRIGGERED } from './skills.js';
export { CHAMELEON_INTENTS, createChameleonMind, createChameleonStyle, HIDE_AND_PEEK, SHY_ANNOYANCE, SHY_CAMOUFLAGE } from './mind.js';
export { CHAMELEON_CONFIG, chameleonPixelPack, chameleonWalkPulse, createChameleon, createChameleonConfig, createChameleonPipeline, createChameleonPuppet } from './pet.js';
export { buildChameleonPixelPack, CHAMELEON_CLIPS, CHAMELEON_EXPRESSIONS, CHAMELEON_PIXEL_INDEX, CHAMELEON_PIXEL_PALETTE, chameleonMouth, TONGUE_COLOR, TONGUE_LIGHT, TONGUE_OUTLINE } from './art/sprite.js';
export { TONGUE_RANGE_PX, TongueProp, mouthAt, mouthOf, tongueCells } from './tongue.js';
