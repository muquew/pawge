import type { CharacterSpec, PetMeta, PetVoice } from '@pawge/contracts';
import { ACTION_POSES, API_VERSION, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { CHAMELEON_LOCALES } from './locales.js';

/** 像素变色龙的私有姿态与表情（蓝图 2.5.2），括号内为回退目标 */
export const CHAMELEON_PRIVATE_POSES = ['x-tongueShot', 'x-camoFreeze', 'x-eyeSwivel', 'x-tailHang'] as const;
export const CHAMELEON_PRIVATE_EXPRESSIONS = ['x-sneaky', 'x-blep'] as const;

/**
 * 像素变色龙的角色规格（蓝图 2.5）：heightPx 64（地面到头冠）。造型为本仓库从零手绘的 72 × 72 像素精灵
 * （设定见 design/README.md）：叶绿身体 #52B068、青绿暗部 #2D7B6A、墨绿描边 #173837、侧身黄绿纵纹 #D9E56B；
 * 其余色阶由这四个色派生，伪装时随页面取色整体换色。
 * 描边对 #ffffff 的对比度 >= 3:1；暗色主题下由 PaletteRemapper 自适应提亮到对 #111111 >= 3:1（蓝图 2.4 第 3 条，测试断言）。
 * 方案：位打包像素（蓝图 2.3 美术后端矩阵为它指定的方案）。
 */
export const CHAMELEON_CHARACTER: CharacterSpec = {
  id: 'chameleon',
  heightPx: 64,
  footAnchor: 'bottomCenter',
  palette: { base: '#52B068', accent: '#D9E56B', outline: '#173837', shade: '#2D7B6A' },
  poses: [...CORE_POSES, ...ACTION_POSES, ...CHAMELEON_PRIVATE_POSES],
  expressions: [...CORE_EXPRESSIONS, ...CHAMELEON_PRIVATE_EXPRESSIONS],
  markers: CONTACT_MARKERS,
  fallback: {
    'x-tongueShot': 'lick',
    'x-camoFreeze': 'idle',
    'x-eyeSwivel': 'look',
    'x-tailHang': 'hang',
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
  version: '0.0.0',
  apiVersion: API_VERSION,
  schemaVersion: 1,
  renderMode: 'canvas2d',
  defaultLocale: 'zh',
  locales: CHAMELEON_LOCALES,
};
