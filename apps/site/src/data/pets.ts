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
  paper: { name: { zh: '纸片', en: 'Paper' }, desc: { zh: '剪纸木偶：身体、手脚、回形针、丝带和表情都取自原设定图。', en: 'A paper puppet: body, limbs, clip, ribbon and faces all cut from its design sheets.' } },
  pixel: { name: { zh: '像素', en: 'Pixels' }, desc: { zh: 'Pixel Adventure 2 的原作像素，运行时换色。', en: 'The original Pixel Adventure 2 sprite, recoloured at run time.' } },
};

/** Where each castable skill is aimed on the home page's sample page (ids in pages/[lang]/index.astro) */
export const TRICK_TARGETS: Readonly<Record<string, string>> = {
  'press-key': '#t-save',
  'fold-corner': '#t-card',
  'pluck-glyph': '#t-title',
  'stamp': '#t-para',
  'magnifier': '#t-code',
  'camouflage': '#t-note',
  'tongue-pull': '#t-share',
  'tongue-glyph': '#t-title',
  'badge-carry': '#t-badge',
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
    story: { zh: '一张米白的纸签，别着一枚回形针，角上系着一条珊瑚红丝带，走起路来丝带跟着晃。它最喜欢在标题和正文上散步，看到读完的段落就忍不住盖个章；困了就往页面上一躺。', en: 'An off-white paper tag with a paper clip on top and a coral ribbon tied to one corner that swings as it walks. It loves strolling along headings and text, cannot resist stamping a paragraph you have finished, and lies down on the page when it gets sleepy.' },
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
    story: { zh: '一只绿色的像素小龙，顶着粉色头冠，尾巴卷成一圈，能勾住边缘倒挂。它最爱躲在卡片后面偷看，舌头一弹就能拽到远处的按钮；被连戳几下就变成脚下的颜色，假装自己不在。', en: 'A green pixel lizard with a pink crest and a curled tail that can hook an edge to hang upside down. It loves peeking from behind cards and can flick its tongue across to tug a far-off button; after a few pokes it turns the colour of whatever it stands on and pretends not to be there.' },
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
