import type { CharacterSpec, PetMeta, PetVoice } from '@pawge/contracts';
import { ACTION_POSES, API_VERSION, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { BOOKMARK_LOCALES } from './locales.js';

/** 书签精灵的私有姿态与表情（蓝图 2.5.2），括号内为回退目标 */
export const BOOKMARK_PRIVATE_POSES = ['x-curlSleep', 'x-sleepInCard', 'x-standInCard', 'x-adjustClip', 'x-pageTurn', 'x-yawn', 'x-wake', 'x-peekUp', 'x-plane', 'x-flip', 'x-lead', 'x-tug', 'x-smooth', 'x-scan', 'x-peer', 'x-leaf', 'x-poked', 'x-flat'] as const;
export const BOOKMARK_PRIVATE_EXPRESSIONS = ['x-proud', 'x-squint', 'x-glum'] as const;

/**
 * Bookmark Sprite character spec (blueprint 2.5): heightPx 72 (ground to the top of the tag).
 * One look: a sheet of paper with soft limbs, drawn as vector outlines traced from the character's design sheets (src/art/).
 * The palette is the art's own: paper #FFF0E9, coral ribbon #F26B61, ink #323130 and the paper's back #EBDBD0.
 * The ink keeps >= 3:1 against #ffffff; on dark themes the sprite gets a sticker outline in the PaletteRemapper's
 * lifted ink, >= 3:1 against #111111 (blueprint 2.4 item 3, asserted in tests).
 */
/**
 * How big the drawn sprite is around its feet, in heightPx: the paper clip stands about a third above the tag and the
 * arms reach a bit past the collision box. Used to keep the whole drawn body off text and card edges where it stands.
 */
export const BOOKMARK_PAINT_BOX = { above: 1.32, halfWidth: 0.58 } as const;

export const BOOKMARK_CHARACTER: CharacterSpec = {
  id: 'bookmark',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#FFF0E9', accent: '#F26B61', outline: '#323130', shade: '#EBDBD0' },
  poses: [...CORE_POSES, ...ACTION_POSES, ...BOOKMARK_PRIVATE_POSES],
  expressions: [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS],
  markers: CONTACT_MARKERS,
  fallback: {
    'x-curlSleep': 'sleep',
    'x-sleepInCard': 'sleep',
    'x-standInCard': 'sit',
    'x-yawn': 'stretch',
    'x-wake': 'stretch',
    'x-peekUp': 'look',
    'x-plane': 'jump',
    'x-flip': 'jump',
    'x-adjustClip': 'stretch',
    'x-flat': 'lie',
    'x-pageTurn': 'turnAway',
    'x-lead': 'wave',
    'x-tug': 'pull',
    'x-smooth': 'pull',
    'x-scan': 'look',
    'x-peer': 'look',
    'x-leaf': 'jump',
    'x-poked': 'look',
    'x-proud': 'happy',
    'x-squint': 'focused',
    'x-glum': 'neutral',
    // 动作姿态的回退链终止于必备姿态（2.4）：本角色都实现了它们，链只为外部校验与第三方后端兜底
    look: 'idle',
    stretch: 'idle',
    stomp: 'jump',
    grab: 'idle',
    wave: 'idle',
    pull: 'grab',
    kick: 'stomp',
    lick: 'grab',
  },
  variants: [{ id: 'paper', nameKey: 'variant.paper', renderMode: 'canvas2d' }],
  defaultVariant: 'paper',
};

/** 性格五维（蓝图 2.5.1）：安静认真、爱读爱整理 */
export const BOOKMARK_PERSONALITY: Readonly<Record<'curious' | 'playful' | 'studious' | 'social' | 'shy', number>> = { curious: 0.55, playful: 0.45, studious: 0.95, social: 0.6, shy: 0.35 };

/** 音色（蓝图 6.3）：纸感更亮，脚步与 rustle 偏高频 */
export const BOOKMARK_VOICE: PetVoice = { pitch: 1.0, brightness: 1.2 };

/** “探访有趣元素”偏向标题与正文（蓝图 2.5.1、8.4） */
export const BOOKMARK_INTERESTS = { heading: 1.6, text: 1.4, code: 1.1, control: 0.8, media: 0.7, edge: 0.6 } as const;

/**
 * Private poses that turn up by chance in place of the common ones (sleeping, waking and resting are chosen by
 * place instead: mind.ts createBookmarkStyle). Sometimes it rests standing in a card's edge like a bookmark, sometimes
 * a stretch turns into straightening its clip, and in a huff it may turn over like a page instead of folding its arms.
 */
export const BOOKMARK_POSE_STYLE: Readonly<Record<string, ReadonlyArray<readonly [string, number]>>> = {
  sit: [['x-standInCard', 0.3]],
  stretch: [['x-adjustClip', 0.45]],
  turnAway: [['x-pageTurn', 0.35]],
};

export const BOOKMARK_META: PetMeta = {
  id: 'bookmark',
  version: '1.1.0',
  apiVersion: API_VERSION,
  schemaVersion: 1,
  renderMode: 'canvas2d',
  defaultLocale: 'zh',
  locales: BOOKMARK_LOCALES,
};
