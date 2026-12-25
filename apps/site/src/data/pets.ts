/**
 * 宠物页的数据：宠物与本事的名字、顺序直接取自宠物包，站点只写一句介绍、每个本事平时什么时候会做、点播时对着样张上的谁做。
 * 只列它自己也会做的本事（trigger 'both'）：别的只在宠物自己的菜单里。与宠物包的一致性由单元测试对账。
 */
import type { SkillDefinition } from '@pawge/contracts';
import { BOOKMARK_LOCALES, createBookmarkSkills } from '@pawge/pet-bookmark';
import { CHAMELEON_LOCALES, createChameleonSkills } from '@pawge/pet-chameleon';
import type { Lang } from '../i18n/ui';

type Bi = Readonly<Record<Lang, string>>;
type Locales = Readonly<Record<string, Readonly<Record<string, string>>>>;

export interface TrickInfo {
  readonly id: string;
  readonly name: Bi;
  /** 它平时自己挑什么时候做 */
  readonly when: Bi;
  /** 样张（components/SamplePage.astro）里的元素；null：这个本事不需要目标 */
  readonly target: string | null;
}

export interface PetInfo {
  readonly id: 'bookmark' | 'chameleon';
  readonly name: Bi;
  readonly oneLiner: Bi;
  /** 页尾的一行小字 */
  readonly aside: Bi;
  readonly tricks: ReadonlyArray<TrickInfo>;
}

const TRICKS: Readonly<Record<string, { readonly when: Bi; readonly target: string | null }>> = {
  'stamp': { when: { zh: '你读完一节时', en: 'You finish a section' }, target: '#t-para' },
  'fold-corner': { when: { zh: '你离开又回来时', en: 'You leave and come back' }, target: '#t-card' },
  'highlight': { when: { zh: '你在一段话上停久了', en: 'You linger on a passage' }, target: '#t-para' },
  'magnifier': { when: { zh: '你停在代码上时', en: 'You stop at some code' }, target: '#t-code' },
  'paper-plane': { when: { zh: '要去很远的地方时', en: 'It has far to go' }, target: '#t-card' },
  // 翻页不需要目标；对着卡片做，访客正看着那里
  'page-flip': { when: { zh: '网页没刷新就换了内容时', en: 'The page changes in place' }, target: '#t-card' },
  'camouflage': { when: { zh: '在颜色鲜艳的卡片上待久了', en: 'It lingers on a colourful card' }, target: '#t-note' },
  'tongue-pull': { when: { zh: '看到附近有按钮时', en: 'It spots a button nearby' }, target: '#t-share' },
  'tongue-glyph': { when: { zh: '标题里有个字好吃时', en: 'A letter looks tasty' }, target: '#t-title' },
  'cursor-catch': { when: { zh: '鼠标停在它旁边时', en: 'Your pointer rests nearby' }, target: null },
  'tail-hang': { when: { zh: '你一口气滚了很远时', en: 'You scroll a long way' }, target: '#t-card' },
};

const nameOf = (locales: Locales, key: string): Bi => ({ zh: locales['zh']?.[key] ?? key, en: locales['en']?.[key] ?? key });

function tricksOf(defs: ReadonlyArray<SkillDefinition>, locales: Locales): TrickInfo[] {
  return defs
    .filter((d) => d.meta.trigger === 'both')
    .map((d) => {
      const text = TRICKS[d.meta.id];
      if (!text) throw new Error(`site: no text for skill ${d.meta.id}`);
      return { id: d.meta.id, name: nameOf(locales, d.meta.nameKey), ...text };
    });
}

export const PETS: ReadonlyArray<PetInfo> = [
  {
    id: 'bookmark',
    name: nameOf(BOOKMARK_LOCALES, 'pet.name'),
    oneLiner: { zh: '在书页里长大的纸片精灵。爱读书，爱收拾，安静认真，偶尔有点得意。', en: 'A paper sprite raised between the pages of a book. Quiet, earnest, fond of tidying, and now and then a little proud of itself.' },
    aside: { zh: '天黑以后它越来越困，会找张卡片睡觉。', en: 'After dark it gets sleepier and finds a card to sleep in.' },
    tricks: tricksOf(createBookmarkSkills(), BOOKMARK_LOCALES),
  },
  {
    id: 'chameleon',
    name: nameOf(CHAMELEON_LOCALES, 'pet.name'),
    oneLiner: { zh: '好奇又怕生的像素小龙。爱躲在卡片后面偷看，被发现了就变成脚下的颜色。', en: 'A curious, slightly shy pixel lizard. It peeks out from behind cards, and when you spot it, it turns the colour of whatever it is standing on.' },
    aside: { zh: '像素原作来自 Pixel Frog《Pixel Adventure 2》（CC0）。', en: 'Original pixels by Pixel Frog, from Pixel Adventure 2 (CC0).' },
    tricks: tricksOf(createChameleonSkills(), CHAMELEON_LOCALES),
  },
];
