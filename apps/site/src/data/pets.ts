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
  'press-key': { demo: 'button', desc: { zh: '跳上按钮踩一脚，按钮下沉再弹回。', en: 'Stomps on a button, which sinks and springs back.' } },
  'fold-corner': { demo: 'card', desc: { zh: '把卡片右上角折成书签角，过一会儿抚平。', en: 'Dog-ears the top-right corner of a card, then smooths it out.' } },
  'pluck-glyph': { demo: 'heading', desc: { zh: '从标题里借一个字颠着玩，再放回原处。', en: 'Borrows a letter from a heading to juggle, then puts it back.' } },
  'highlight': { demo: 'paragraph', desc: { zh: '给一行正文画上荧光线，几秒后淡去。', en: 'Draws a highlighter stroke under a line of text that fades after a few seconds.' } },
  'stamp': { demo: 'paragraph', desc: { zh: '在你读完的段落末尾盖一个“已读”章。', en: 'Stamps “read” at the end of a paragraph you finished.' } },
  'magnifier': { demo: 'code', desc: { zh: '举起放大镜，凑近看小字或代码。', en: 'Holds up a magnifier to read small text or code.' } },
  'camouflage': { demo: 'none', desc: { zh: '取脚下的颜色，从头到尾把自己染成一样。', en: 'Takes the colour underfoot and sweeps it from head to tail.' } },
  'tongue-pull': { demo: 'button', desc: { zh: '吐舌卷住按钮拽一下，按钮弹回原位。', en: 'Shoots its tongue at a button, tugs it and lets it wobble back.' } },
  'tongue-glyph': { demo: 'heading', desc: { zh: '用舌头卷走标题里的一个字，再放回去。', en: 'Snatches a letter from a heading with its tongue, then puts it back.' } },
  'badge-carry': { demo: 'badge', desc: { zh: '叼起小徽章走一段，再原样放回。', en: 'Carries a small badge for a while, then puts it back.' } },
  'card-hop': { demo: 'card', desc: { zh: '在卡片上跳着走，卡片轻轻下沉。', en: 'Hops across cards, which dip under its feet.' } },
  'shed': { demo: 'none', desc: { zh: '在脚下的平台蜕下一层像素皮，慢慢淡去。', en: 'Sheds a layer of pixel skin on the ledge, which slowly fades.' } },
};

function skillsOf(defs: ReadonlyArray<SkillDefinition>, locales: Locales): SkillInfo[] {
  return defs.map((d) => {
    const text = SKILL_TEXT[d.meta.id];
    if (!text) throw new Error(`site: no description for skill ${d.meta.id}`);
    return { id: d.meta.id, name: nameOf(locales, d.meta.nameKey), signature: d.meta.signature === true, trigger: d.meta.trigger, maxTier: d.meta.maxTier, verbs: d.verbs, desc: text.desc, demo: text.demo };
  });
}

const VARIANT_TEXT: Readonly<Record<string, { readonly name: Bi; readonly desc: Bi }>> = {
  rig: { name: { zh: '2D 骨骼', en: '2D rig' }, desc: { zh: '默认。骨骼驱动的纸片，转身最自然。', en: 'Default. A bone-driven paper figure with the most natural turns.' } },
  vector: { name: { zh: '程序化矢量', en: 'Procedural vector' }, desc: { zh: '纯代码几何，线条最干净。', en: 'Pure code geometry with the cleanest lines.' } },
  toon3d: { name: { zh: '3D 平面化', en: 'Flat-shaded 3D' }, desc: { zh: '卡通着色的 3D 模型，需要 WebGL2。', en: 'A toon-shaded 3D model. Needs WebGL2.' } },
  pixel: { name: { zh: '位打包像素', en: 'Bit-packed pixels' }, desc: { zh: '索引色像素帧，伪装时整体换色。', en: 'Indexed-colour pixel frames that recolour for camouflage.' } },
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
    oneLiner: { zh: '在书页里长大的纸片精灵。安静认真，爱收拾，偶尔有点得意。', en: 'A paper sprite raised between the pages of a book. Quiet, tidy, and now and then a little proud of itself.' },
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
    oneLiner: { zh: '好奇又怕生的像素小龙。被你发现了，就变成脚下的颜色。', en: 'A curious, slightly shy pixel lizard. Spot it, and it turns the colour of whatever it stands on.' },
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
