import type { CharacterSpec } from '@pawge/contracts';
import { ACTION_POSES, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';

/** 书签精灵的私有姿态与表情（蓝图 2.5.2），括号内为回退目标 */
export const BOOKMARK_PRIVATE_POSES = ['x-curlSleep', 'x-standInCard', 'x-adjustClip', 'x-pageTurn'] as const;
export const BOOKMARK_PRIVATE_EXPRESSIONS = ['x-proud', 'x-squint'] as const;

/**
 * 书签精灵的角色规格（蓝图 2.5）：heightPx 72（地面到纸签顶）；色板取自原设定 design/petpack.json：
 * 米白纸色 #FFF3E8、纸影 #F0D9C8、深棕描边 #3C3633、珊瑚红丝带 #EA6B58。
 * 描边对 #ffffff 的对比度 >= 3:1；暗色主题下由 PaletteRemapper 自适应提亮到对 #111111 >= 3:1（蓝图 2.4 第 3 条，测试断言）。
 * variants 列出 P4.1 的三套候选方案；选定方案成为 defaultVariant，其余保留为可选皮肤。
 */
export const BOOKMARK_CHARACTER: CharacterSpec = {
  id: 'bookmark',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#FFF3E8', accent: '#EA6B58', outline: '#3C3633', shade: '#F0D9C8' },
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
