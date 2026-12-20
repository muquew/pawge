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
  'stamp': { demo: 'paragraph', desc: { zh: '你按正常速度读完一节，它就跑到这一节末尾，盖一个“已读”章。这是书签精灵的拿手好戏。', en: 'Read a section at a reading pace and it runs to the end of it and stamps it “read”. The Bookmark Sprite’s signature move.' } },
  'fold-corner': { demo: 'card', desc: { zh: '你切到别的标签页再回来，它会在你读到的那张卡片上折个角：“上次读到这儿。”', en: 'Leave for another tab and come back, and it dog-ears the card you were reading: “You were here.”' } },
  'highlight': { demo: 'paragraph', desc: { zh: '你在一段文字上停了好一会儿，它就沿着那一行画一道荧光线，几秒后淡去。', en: 'Linger on a passage and it runs a highlighter along that line, which fades after a few seconds.' } },
  'magnifier': { demo: 'code', desc: { zh: '你停在代码或小字上，它就举着放大镜凑过去，陪你一起看。', en: 'Stop on code or small print and it comes over with a magnifier to read along.' } },
  'paper-plane': { demo: 'card', desc: { zh: '要去很远的卡片时，它把自己折成纸飞机，滑翔过去，落地再展开。', en: 'For a long trip it folds itself into a paper plane, glides across and unfolds on landing.' } },
  'page-flip': { demo: 'none', desc: { zh: '网站换到新的一页时，它像翻书页一样翻个跟头：“新的一页！”', en: 'When the site moves to a new page, it somersaults like a turning page: “A new page!”' } },
  'camouflage': { demo: 'none', desc: { zh: '在亮色卡片上待久了，或者被指针猛地一扫吓到，它就从头到尾一波波变成脚下的颜色，眼睛还偷偷跟着你。它只改自己的颜色，不碰页面。这是变色龙的拿手好戏。', en: 'Left on a bright card for a while, or startled by a quick swipe of the pointer, it turns the colour underfoot in waves from head to tail while its eyes keep following you. It only recolours itself, never the page. The chameleon’s signature move.' } },
  'cursor-catch': { demo: 'none', desc: { zh: '把指针停在它旁边不动，它会当成小虫：两只眼一起盯住，晃两下瞄准，舌头一弹点一下。', en: 'Rest the pointer near it and it takes it for a bug: both eyes lock on, it rocks to aim, and its tongue flicks out to tap it.' } },
  'tongue-pull': { demo: 'button', desc: { zh: '吐舌卷住远处的按钮拽一下，按钮弹震回位。', en: 'Shoots its tongue across to a button, tugs it and lets it wobble back.' } },
  'tongue-glyph': { demo: 'heading', desc: { zh: '用舌头从标题里卷走一个字，含一会儿再放回去；复制文字始终完整。', en: 'Snatches a letter from a heading with its tongue, holds it a moment and puts it back. Copied text always stays intact.' } },
  'badge-carry': { demo: 'badge', desc: { zh: '把小徽章叼起来走一段路，再原样放回。', en: 'Picks up a small badge, carries it for a bit and puts it back exactly where it was.' } },
  'tail-hang': { demo: 'card', desc: { zh: '你往下滚了一大段再停下，它就爬到卡片底下，用尾巴倒挂着陪你读，看完再爬回去。', en: 'After a long scroll down and a pause, it climbs under a card and hangs there by its tail to read along, then climbs back.' } },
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

/** Where each castable skill is aimed on the home page's sample page (ids in pages/[lang]/index.astro); null: it needs no target */
export const TRICK_TARGETS: Readonly<Record<string, string | null>> = {
  'stamp': '#t-para',
  'fold-corner': '#t-card',
  'magnifier': '#t-code',
  'paper-plane': '#t-card',
  'page-flip': null,
  'camouflage': '#t-note',
  'tongue-pull': '#t-share',
  'tongue-glyph': '#t-title',
  'badge-carry': '#t-badge',
  'cursor-catch': null,
  'tail-hang': '#t-card',
};

function variantsOf(pet: PetModule): PetInfo['variants'] {
  return (pet.variants ?? []).map((v) => {
    const text = VARIANT_TEXT[v.id];
    if (!text) throw new Error(`site: no description for variant ${v.id}`);
    return { id: v.id, renderMode: v.renderMode, ...text };
  });
}

const SCHEDULE: Readonly<Record<'day' | 'balanced', Bi>> = {
  day: { zh: '白天型：早上八点到傍晚六点最有精神，夜里十点半以后找张卡片插进去睡觉。', en: 'Daytime: liveliest from 8 am to 6 pm, tucked into a card asleep after 10:30 pm.' },
  balanced: { zh: '均衡型：一天里精神起伏平缓，随时可能出来晃一圈。', en: 'Balanced: energy stays fairly even through the day; it may wander out at any time.' },
};

export const PETS: ReadonlyArray<PetInfo> = [
  {
    id: 'bookmark',
    name: nameOf(BOOKMARK_LOCALES, 'pet.name'),
    oneLiner: { zh: '在书页里长大的纸片精灵。爱读书，爱收拾，安静认真，偶尔有点得意。', en: 'A paper sprite raised between the pages of a book. Quiet, earnest, fond of tidying, and now and then a little proud of itself.' },
    story: { zh: '一张米白的纸签，别着一枚回形针，角上系着一条珊瑚红丝带，走起路来丝带跟着晃。它像个图书馆小助手，陪你读：你读完一节它盖个章，你停下细看它凑过来，你走开它替你折个角；困了就插进卡片上沿睡一会儿。', en: 'An off-white paper tag with a paper clip on top and a coral ribbon tied to one corner that swings as it walks. Like a small library helper it reads along with you: it stamps a section you finish, comes over when you linger, dog-ears your place when you step away, and tucks itself into the top of a card when it gets sleepy.' },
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
    story: { zh: '一只绿色的像素小龙，顶着粉色头冠，尾巴卷成一圈，能勾住边缘倒挂。它说话小声，心情都写在颜色上：开心时泛亮绿，害羞时透粉，睡着了慢慢变成卡片的颜色。最爱躲在卡片后面偷看，把停着不动的指针当成小虫；被吓到就变成脚下的颜色，假装自己是背景。', en: 'A green pixel lizard with a pink crest and a curled tail that can hook an edge to hang upside down. It speaks in a whisper and wears its mood in colour: bright green when happy, a pink flush when shy, the colour of the card when it falls asleep. It loves peeking from behind cards, takes a resting pointer for a bug, and when startled turns the colour underfoot and pretends to be the background.' },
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
