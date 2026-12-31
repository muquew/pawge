import type { CharacterSpec, PetMeta, PetVoice } from '@pawge/contracts';
import { ACTION_POSES, API_VERSION, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { CHAMELEON_LOCALES } from './locales.js';

/** 像素变色龙的私有姿态与表情（蓝图 2.5.2），括号内为回退目标 */
export const CHAMELEON_PRIVATE_POSES = ['x-tongueShot', 'x-camoFreeze', 'x-eyeSwivel', 'x-tailHang', 'x-flat'] as const;
export const CHAMELEON_PRIVATE_EXPRESSIONS = ['x-sneaky', 'x-blep'] as const;

/**
 * Pixel Chameleon character spec: heightPx 64 (ground to the top of the casque, 32 sprite rows at 2×).
 * The sprite is Pixel Frog's Pixel Adventure 2 chameleon (CC0): green body #30B173 with a teal shade #1C8C82,
 * a pink casque and tail #F89CC0 and a dark violet ink outline #211F30 (>= 3:1 on white; the PaletteRemapper
 * lifts it to >= 3:1 on #111 in dark themes). Rendering: bit-packed pixel frames (src/art/sprite.ts).
 */
/** How big the drawn sprite is around its feet, in heightPx: the casque is the top, the tail curls out to the sides. */
export const CHAMELEON_PAINT_BOX = { above: 1.0, halfWidth: 0.58 } as const;

/**
 * Peeking over the top of a card: how far below the edge its feet are, and how much of the 'peek' pose sticks out above
 * it (in heightPx, whole sprite rows): the casque and the eyes, with the card's edge right under the eyes.
 */
export const CHAMELEON_PEEK_OVER: { readonly sink: number; readonly show: number } = { sink: 13 / 32, show: 15 / 32 };

/**
 * Hanging under a card: how much further down than a standing body's height (in heightPx, whole sprite rows), so that the
 * curl of its tail goes round the card's edge instead of floating inside the card.
 */
export const CHAMELEON_HANG_DROP: number = 8 / 32;

export const CHAMELEON_CHARACTER: CharacterSpec = {
  id: 'chameleon',
  heightPx: 64,
  footAnchor: 'bottomCenter',
  palette: { base: '#30B173', accent: '#F89CC0', outline: '#211F30', shade: '#1C8C82' },
  poses: [...CORE_POSES, ...ACTION_POSES, ...CHAMELEON_PRIVATE_POSES],
  expressions: [...CORE_EXPRESSIONS, ...CHAMELEON_PRIVATE_EXPRESSIONS],
  markers: CONTACT_MARKERS,
  fallback: {
    'x-tongueShot': 'lick',
    'x-camoFreeze': 'idle',
    'x-eyeSwivel': 'look',
    'x-tailHang': 'hang',
    'x-flat': 'lie',
    'x-sneaky': 'happy',
    'x-blep': 'curious',
    // 动作姿态的回退链终止于必备姿态（2.4）：像素包实现了它们，链只为外部校验与第三方后端兜底
    lick: 'grab',
    grab: 'idle',
    carry: 'walk',
    pull: 'grab',
    push: 'idle',
    press: 'stomp',
    kick: 'stomp',
    stomp: 'jump',
    toss: 'grab',
    catch: 'grab',
    windup: 'sit',
    stretch: 'idle',
    cheer: 'jump',
    read: 'sit',
    look: 'idle',
    wave: 'idle',
    shrug: 'idle',
  },
  variants: [{ id: 'pixel', nameKey: 'variant.pixel', renderMode: 'canvas2d' }],
  defaultVariant: 'pixel',
};

/** 性格五维（蓝图 2.5.1）：好奇心旺盛又有点怕生 */
export const CHAMELEON_PERSONALITY: Readonly<Record<'curious' | 'playful' | 'studious' | 'social' | 'shy', number>> = { curious: 0.95, playful: 0.75, studious: 0.3, social: 0.4, shy: 0.65 };

/** 音色（蓝图 6.3）：更轻更软，tongue 是招牌音 */
export const CHAMELEON_VOICE: PetVoice = { pitch: 1.25, brightness: 0.8 };

/** 探访偏好：爱看图片与按钮这类“会动的东西”，对长段正文兴趣一般 */
export const CHAMELEON_INTERESTS = { media: 1.5, control: 1.35, heading: 1.1, code: 0.9, text: 0.8, edge: 1.2 } as const;

/**
 * 私有姿态的出现方式（蓝图 2.5.2）：通用姿态按概率换成私有姿态。
 * 东张西望时多半两只眼各看一边；害羞背身时常常干脆伪装定格；挂着时用尾巴倒挂；舔一下时有时是弹射吐舌。
 */
export const CHAMELEON_POSE_STYLE: Readonly<Record<string, ReadonlyArray<readonly [string, number]>>> = {
  look: [['x-eyeSwivel', 0.65]],
  turnAway: [['x-camoFreeze', 0.6]],
  hang: [['x-tailHang', 0.7]],
  lick: [['x-tongueShot', 0.5]],
};

export const CHAMELEON_META: PetMeta = {
  id: 'chameleon',
  version: '1.0.0',
  apiVersion: API_VERSION,
  schemaVersion: 1,
  renderMode: 'canvas2d',
  defaultLocale: 'zh',
  locales: CHAMELEON_LOCALES,
};
