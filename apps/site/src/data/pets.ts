/**
 * 宠物图鉴的数据（蓝图 2.5、5.9）：数值（性格五维、体型、色板、方案、技能元数据）在构建时直接取自宠物包，
 * 只有介绍文字由站点撰写。技能清单与宠物包的一致性由单元测试对账。
 */
import type { PetModule, SkillDefinition } from '@pawge/contracts';
import { BOOKMARK_CHARACTER, BOOKMARK_LOCALES, BOOKMARK_PERSONALITY, createBookmark, createBookmarkSkills } from '@pawge/pet-bookmark';
import { CHAMELEON_CHARACTER, CHAMELEON_LOCALES, CHAMELEON_PERSONALITY, createChameleon, createChameleonSkills } from '@pawge/pet-chameleon';
import type { Lang } from '../i18n/ui';

type Bi = Readonly<Record<Lang, string>>;
type Trait = 'curious' | 'playful' | 'studious' | 'social' | 'shy';

export const TRAITS: ReadonlyArray<Trait> = ['curious', 'playful', 'studious', 'social', 'shy'];
export const TRAIT_NAMES: Readonly<Record<Trait, Bi>> = {
  curious: { zh: '好奇', en: 'Curious' },
  playful: { zh: '爱玩', en: 'Playful' },
  studious: { zh: '好学', en: 'Studious' },
  social: { zh: '亲人', en: 'Social' },
  shy: { zh: '怕生', en: 'Shy' },
};

/** 技能演示卡片上放什么目标 */
export type DemoTarget = 'button' | 'card' | 'heading' | 'paragraph' | 'code' | 'badge' | 'none';

export interface SkillInfo {
  readonly id: string;
  readonly name: Bi;
  readonly signature: boolean;
  readonly trigger: 'auto' | 'user' | 'both';
  readonly maxTier: string;
  readonly verbs: ReadonlyArray<string>;
  readonly desc: Bi;
  readonly demo: DemoTarget;
}

export interface PetInfo {
  readonly id: 'bookmark' | 'chameleon';
  readonly name: Bi;
  readonly oneLiner: Bi;
  readonly story: Bi;
  readonly personality: Readonly<Record<Trait, number>>;
  readonly schedule: 'day' | 'balanced';
  readonly scheduleText: Bi;
  readonly heightPx: number;
  readonly palette: Readonly<Record<string, string>>;
  readonly variants: ReadonlyArray<{ readonly id: string; readonly name: Bi; readonly desc: Bi; readonly renderMode: string }>;
  readonly defaultVariant: string;
  readonly skills: ReadonlyArray<SkillInfo>;
}

type Locales = Readonly<Record<string, Readonly<Record<string, string>>>>;
const nameOf = (locales: Locales, key: string): Bi => ({ zh: locales['zh']?.[key] ?? key, en: locales['en']?.[key] ?? key });

const SKILL_TEXT: Readonly<Record<string, { readonly desc: Bi; readonly demo: DemoTarget }>> = {
  'press-key': { demo: 'button', desc: { zh: '跳到按钮上踩一脚，按钮下沉再弹回；宠物站在上面会跟着一起下沉。', en: 'Hops onto a button and stomps; the button sinks and springs back, and the pet sinks with it.' } },
  'fold-corner': { demo: 'card', desc: { zh: '把卡片右上角折起一个书签角，过一会儿再抚平。', en: 'Folds the top-right corner of a card into a dog-ear, then smooths it out a little later.' } },
  'pluck-glyph': { demo: 'heading', desc: { zh: '从标题里“借”一个字颠着玩，玩够了磁吸归位；复制文字始终完整。', en: 'Borrows a letter from a heading to juggle, then snaps it back. Copied text always stays intact.' } },
  'highlight': { demo: 'paragraph', desc: { zh: '自己挑一行正文画荧光线，随滚动裁剪，几秒后渐隐。', en: 'Picks a line of body text on its own and draws a highlighter stroke that scrolls with it and fades.' } },
  'stamp': { demo: 'paragraph', desc: { zh: '在你读完的段落末尾或标题旁，盖一个“已读”章。这是书签精灵的拿手好戏。', en: 'Stamps “read” at the end of a paragraph you finished, or beside a heading. The Bookmark Sprite’s signature move.' } },
  'magnifier': { demo: 'code', desc: { zh: '举起放大镜凑近看小字或代码。', en: 'Holds up a magnifier to look closely at small text or code.' } },
  'camouflage': { demo: 'none', desc: { zh: '取脚下的颜色，从头到尾把自己染成一样的。它只改自己的颜色，不碰页面。这是变色龙的拿手好戏。', en: 'Takes the colour of the surface underfoot and sweeps it from head to tail. It only recolours itself, never the page. The chameleon’s signature move.' } },
  'tongue-pull': { demo: 'button', desc: { zh: '跨屏吐舌卷住按钮拽一下，按钮弹震回位。', en: 'Shoots its tongue across the screen, tugs a button and lets it wobble back.' } },
  'tongue-glyph': { demo: 'heading', desc: { zh: '用舌头从标题里卷走一个字，含一会儿再放回去。', en: 'Snatches a letter from a heading with its tongue, holds it for a moment and puts it back.' } },
  'badge-carry': { demo: 'badge', desc: { zh: '把小徽章叼起来走一段路，再原样放回。', en: 'Picks up a small badge, carries it for a bit and puts it back exactly where it was.' } },
  'card-hop': { demo: 'card', desc: { zh: '在卡片上跳着踩，卡片轻轻下沉。', en: 'Hops across cards, which dip slightly under its feet.' } },
  'shed': { demo: 'none', desc: { zh: '在所站的平台上蜕下一层像素皮，慢慢淡去。', en: 'Sheds a layer of pixel skin on the surface it stands on, which slowly fades.' } },
};

function skillsOf(defs: ReadonlyArray<SkillDefinition>, locales: Locales): SkillInfo[] {
  return defs.map((d) => {
    const text = SKILL_TEXT[d.meta.id];
    if (!text) throw new Error(`site: no description for skill ${d.meta.id}`);
    return { id: d.meta.id, name: nameOf(locales, d.meta.nameKey), signature: d.meta.signature === true, trigger: d.meta.trigger, maxTier: d.meta.maxTier, verbs: d.verbs, desc: text.desc, demo: text.demo };
  });
}

const VARIANT_TEXT: Readonly<Record<string, { readonly name: Bi; readonly desc: Bi }>> = {
  rig: { name: { zh: '2D 骨骼', en: '2D rig' }, desc: { zh: '默认方案：骨骼与插槽驱动的手绘纸片，多视角附件实现转身。', en: 'Default: a hand-drawn paper figure driven by bones and slots, turning with multi-view attachments.' } },
  vector: { name: { zh: '程序化矢量', en: 'Procedural vector' }, desc: { zh: '纯代码几何与参数化形变，线条最干净。', en: 'Pure code geometry and parametric deformation, with the cleanest lines.' } },
  toon3d: { name: { zh: '3D 平面化', en: 'Flat-shaded 3D' }, desc: { zh: 'glTF 模型以卡通着色与背面描边呈现 2D 观感；需要 WebGL2，不可用时自动退回原方案。', en: 'A glTF model with toon shading and back-face outlines for a 2D look. Needs WebGL2 and falls back automatically when it is unavailable.' } },
  pixel: { name: { zh: '位打包像素', en: 'Bit-packed pixels' }, desc: { zh: '索引色像素帧、炮塔眼与运行时调色板插值。', en: 'Indexed-colour pixel frames, turret eyes and run-time palette blending.' } },
};

function variantsOf(pet: PetModule): PetInfo['variants'] {
  return (pet.variants ?? []).map((v) => {
    const text = VARIANT_TEXT[v.id];
    if (!text) throw new Error(`site: no description for variant ${v.id}`);
    return { id: v.id, renderMode: v.renderMode, ...text };
  });
}

const SCHEDULE: Readonly<Record<'day' | 'balanced', Bi>> = {
  day: { zh: '白天型：早上八点到傍晚六点最有精神，夜里十点半以后卷成纸卷睡觉。', en: 'Daytime: liveliest from 8 am to 6 pm, curled up asleep after 10:30 pm.' },
  balanced: { zh: '均衡型：一天里精神起伏平缓，随时可能出来晃一圈。', en: 'Balanced: energy stays fairly even through the day; it may wander out at any time.' },
};

export const PETS: ReadonlyArray<PetInfo> = [
  {
    id: 'bookmark',
    name: nameOf(BOOKMARK_LOCALES, 'pet.name'),
    oneLiner: { zh: '在书页里长大的纸片精灵。爱读书，爱收拾，安静认真，偶尔有点得意。', en: 'A paper sprite raised between the pages of a book. Quiet, earnest, fond of tidying, and now and then a little proud of itself.' },
    story: { zh: '米白的纸身中间有一道折线，底部是燕尾缺口，头顶别着银色回形针，侧边飘着一条珊瑚红丝带。它最喜欢在标题和正文上散步，看到读完的段落就忍不住盖个章。', en: 'An off-white paper body with a fold down the middle, a swallow-tail notch at the bottom, a silver paperclip on top and a coral ribbon at its side. It loves strolling along headings and text, and cannot resist stamping a paragraph you have finished.' },
    personality: BOOKMARK_PERSONALITY,
    schedule: 'day',
    scheduleText: SCHEDULE.day,
    heightPx: BOOKMARK_CHARACTER.heightPx,
    palette: BOOKMARK_CHARACTER.palette,
    variants: variantsOf(createBookmark()),
    defaultVariant: BOOKMARK_CHARACTER.defaultVariant,
    skills: skillsOf(createBookmarkSkills(), BOOKMARK_LOCALES),
  },
  {
    id: 'chameleon',
    name: nameOf(CHAMELEON_LOCALES, 'pet.name'),
    oneLiner: { zh: '好奇又怕生的像素小龙。爱躲在卡片后面偷看，被发现了就变成脚下的颜色。', en: 'A curious, slightly shy pixel lizard. It peeks out from behind cards, and when you spot it, it turns the colour of whatever it is standing on.' },
    story: { zh: '两只炮塔眼各看各的，尾巴能卷住边缘倒挂。它最爱躲在卡片后面偷看，被连戳几下就会变成脚下的颜色假装自己不在。', en: 'Its two turret eyes look different ways and its tail can hook an edge to hang upside down. It loves peeking from behind cards, and after a few pokes it turns the colour of whatever it stands on and pretends not to be there.' },
    personality: CHAMELEON_PERSONALITY,
    schedule: 'balanced',
    scheduleText: SCHEDULE.balanced,
    heightPx: CHAMELEON_CHARACTER.heightPx,
    palette: CHAMELEON_CHARACTER.palette,
    variants: variantsOf(createChameleon()),
    defaultVariant: CHAMELEON_CHARACTER.defaultVariant,
    skills: skillsOf(createChameleonSkills(), CHAMELEON_LOCALES),
  },
];

/** 性格五维雷达图的顶点（SVG 坐标，中心 150,150，半径 110） */
export function radarPoints(values: Readonly<Record<Trait, number>>, radius = 110, cx = 150, cy = 150): string {
  return TRAITS.map((t, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / TRAITS.length;
    const r = radius * Math.max(0, Math.min(1, values[t]));
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

export function axisEnd(i: number, radius = 110, cx = 150, cy = 150): { x: number; y: number } {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / TRAITS.length;
  return { x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) };
}
