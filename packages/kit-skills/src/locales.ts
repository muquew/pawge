/**
 * 技能引擎自带的通用台词与原因文案（蓝图 5.8 第三部分第 2 条）：createModularPet 把它们并入宠物词典，
 * 宠物自己的同名键优先。键都以 `kit.` 开头，不与宠物私有键冲突。
 */
export const KIT_SKILL_LOCALES: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
  en: Object.freeze({
    'kit.skill.noTarget': "There's nothing here I can play with.",
    'kit.skill.outOfReach': "I can't get there from here.",
    'kit.skill.blocked': 'Not now.',
    'kit.skill.cooldown': 'Let me catch my breath.',
    'kit.skill.wait': 'One moment…',
    'kit.skill.interrupted': 'Oops — all yours!',
    'kit.target.material': "That surface doesn't work for this",
    'kit.target.semantic': 'Only headings and text can do this',
    'kit.target.anchored': "I'm standing on it",
    'kit.target.size': 'Too big to carry',
    'kit.target.capability': "This one can't move safely",
    'kit.target.unavailable': 'Not available',
  }),
  zh: Object.freeze({
    'kit.skill.noTarget': '这里没有我能玩的东西。',
    'kit.skill.outOfReach': '从这儿够不着……',
    'kit.skill.blocked': '现在不行哦。',
    'kit.skill.cooldown': '让我歇口气。',
    'kit.skill.wait': '稍等一下…',
    'kit.skill.interrupted': '哎呀，你先来！',
    'kit.target.material': '这种表面玩不了这个',
    'kit.target.semantic': '只有标题和正文可以',
    'kit.target.anchored': '我正站在它上面',
    'kit.target.size': '太大了，叼不动',
    'kit.target.capability': '这个没法安全地动',
    'kit.target.unavailable': '暂不可用',
  }),
});

/**
 * 把引擎文案并入宠物词典（宠物同名键优先）。只补宠物已声明的语言，引擎没有的语言用英文补；
 * 宠物没有词典时以其默认语言建一份。
 */
export function withKitLocales(locales: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined, defaultLocale: string): Readonly<Record<string, Readonly<Record<string, string>>>> {
  const kitFor = (lang: string): Readonly<Record<string, string>> => KIT_SKILL_LOCALES[lang] ?? KIT_SKILL_LOCALES[lang.split('-')[0] ?? ''] ?? KIT_SKILL_LOCALES['en'] ?? {};
  const langs = locales && Object.keys(locales).length > 0 ? Object.keys(locales) : [defaultLocale];
  const out: Record<string, Readonly<Record<string, string>>> = {};
  for (const lang of langs) out[lang] = Object.freeze({ ...kitFor(lang), ...(locales?.[lang] ?? {}) });
  return Object.freeze(out);
}
