import type { CharacterSpec } from '@pawge/contracts';
import { ACTION_POSES, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';

/** 书签精灵的私有姿态与表情（蓝图 2.5.2），括号内为回退目标 */
export const BOOKMARK_PRIVATE_POSES = ['x-curlSleep', 'x-standInCard', 'x-adjustClip', 'x-pageTurn'] as const;
export const BOOKMARK_PRIVATE_EXPRESSIONS = ['x-proud', 'x-squint'] as const;

/**
 * 书签精灵的角色规格（蓝图 2.5）：heightPx 72；纸色为底、书签丝带红为强调色、墨棕描边。
 * 描边 #8a5a3a 对 #ffffff 与 #111111 的对比度都不低于 3:1（蓝图 2.4 第 3 条，测试逐一断言）。
 * variants 列出 P4.1 的三套候选方案；选定方案成为 defaultVariant，其余保留为可选皮肤。
 */
export const BOOKMARK_CHARACTER: CharacterSpec = {
  id: 'bookmark',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#f5ecd7', accent: '#d64f45', outline: '#8a5a3a', shade: '#e0cfa9' },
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
