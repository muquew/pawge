import type { CharacterSpec, PetMeta, PetVoice } from '@pawge/contracts';
import { ACTION_POSES, API_VERSION, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { BOOKMARK_LOCALES } from './locales.js';

/** 书签精灵的私有姿态与表情（蓝图 2.5.2），括号内为回退目标 */
export const BOOKMARK_PRIVATE_POSES = ['x-curlSleep', 'x-standInCard', 'x-adjustClip', 'x-pageTurn'] as const;
export const BOOKMARK_PRIVATE_EXPRESSIONS = ['x-proud', 'x-squint'] as const;

/**
 * 书签精灵的角色规格（蓝图 2.5）：heightPx 72（地面到纸签顶）；色板取自设定（src/art/design.ts，设定图在 design/）：
 * 暖白纸色 #FBF6EE、纸影 #E8DAC4、墨色描边 #2A2420、朱红丝带与小印 #DF4A2F。
 * 描边对 #ffffff 的对比度 >= 3:1；暗色主题下由 PaletteRemapper 自适应提亮到对 #111111 >= 3:1（蓝图 2.4 第 3 条，测试断言）。
 * 三套方案：2D 骨骼为默认（用户选定），程序化矢量与 3D 平面化保留为可切换皮肤。
 */
export const BOOKMARK_CHARACTER: CharacterSpec = {
  id: 'bookmark',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#FBF6EE', accent: '#DF4A2F', outline: '#2A2420', shade: '#E8DAC4' },
  poses: [...CORE_POSES, ...ACTION_POSES, ...BOOKMARK_PRIVATE_POSES],
  expressions: [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS],
  markers: CONTACT_MARKERS,
  fallback: {
    'x-curlSleep': 'sleep',
    'x-standInCard': 'sit',
    'x-adjustClip': 'stretch',
    'x-pageTurn': 'turnAway',
    'x-proud': 'happy',
    'x-squint': 'focused',
    // 动作姿态的回退链终止于必备姿态（2.4）：本角色三套方案都实现了它们，链只为外部校验与第三方后端兜底
    stretch: 'idle',
    stomp: 'jump',
    grab: 'idle',
    kick: 'stomp',
    lick: 'grab',
  },
  variants: [
    { id: 'rig', nameKey: 'variant.rig', renderMode: 'canvas2d' },
    { id: 'vector', nameKey: 'variant.vector', renderMode: 'canvas2d' },
    { id: 'toon3d', nameKey: 'variant.toon3d', renderMode: 'webgl2' },
  ],
  defaultVariant: 'rig',
};

/** 性格五维（蓝图 2.5.1）：安静认真、爱读爱整理 */
export const BOOKMARK_PERSONALITY: Readonly<Record<'curious' | 'playful' | 'studious' | 'social' | 'shy', number>> = { curious: 0.55, playful: 0.45, studious: 0.95, social: 0.6, shy: 0.35 };

/** 音色（蓝图 6.3）：纸感更亮，脚步与 rustle 偏高频 */
export const BOOKMARK_VOICE: PetVoice = { pitch: 1.0, brightness: 1.2 };

/** “探访有趣元素”偏向标题与正文（蓝图 2.5.1、8.4） */
export const BOOKMARK_INTERESTS = { heading: 1.6, text: 1.4, code: 1.1, control: 0.8, media: 0.7, edge: 0.6 } as const;

/**
 * 私有姿态的出现方式（蓝图 2.5.2）：通用姿态按概率换成私有姿态。
 * 睡觉多半卷成纸卷；坐下有时像书签一样插在卡片边上立正；伸懒腰时有时顺手扶正回形针；背身让路时像翻书页一样转过去。
 */
export const BOOKMARK_POSE_STYLE: Readonly<Record<string, ReadonlyArray<readonly [string, number]>>> = {
  sleep: [['x-curlSleep', 0.7]],
  sit: [['x-standInCard', 0.3]],
  stretch: [['x-adjustClip', 0.45]],
  turnAway: [['x-pageTurn', 1]],
};

export const BOOKMARK_META: PetMeta = {
  id: 'bookmark',
  version: '0.0.0',
  apiVersion: API_VERSION,
  schemaVersion: 1,
  renderMode: 'canvas2d',
  defaultLocale: 'zh',
  locales: BOOKMARK_LOCALES,
};
