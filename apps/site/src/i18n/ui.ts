/** 站点界面文案（导航、页脚、通用按钮）；正文在各页面与 content/ 下的 Markdown 中 */
export const LANGS = ['zh', 'en'] as const;
export type Lang = (typeof LANGS)[number];

/** 页头两页；`path` 相对语言根目录 */
export const NAV = [
  { path: 'pets/', key: 'nav.pets' },
  { path: 'install/', key: 'nav.install' },
] as const;

/** 不在页头，只在手机菜单与页脚里出现的入口 */
export const SECONDARY_NAV = [
  { path: '#privacy', key: 'nav.privacy' },
  { path: 'docs/reference/', key: 'nav.reference' },
] as const;

const UI = {
  zh: {
    'site.tagline': '在网页上养只宠物',
    'nav.label': '主导航',
    'nav.pets': '宠物',
    'nav.install': '安装',
    'nav.reference': '配置参考',
    'nav.privacy': '隐私',
    'nav.menu': '菜单',
    'skip': '跳到正文',
    'lang.switch': 'English',
    'cta.take': '安装 Pawge',
    'cta.pets': '看看有哪些宠物',
    'cta.sees': '宠物看什么、记什么',
    'moved.create': '自己做一只',
    'moved.changelog': '更新日志',
    'pets.pick': '看哪一只',
    'pets.take.touch': '想养的话，请用电脑装',
    'pets.back': '上一张',
    'pets.next': '下一张',
    'pets.more': '看下一只',
    'pets.noscript': '要打开 JavaScript 才能看到宠物，不过别的内容都能照常看。',
  },
  en: {
    'site.tagline': 'Keep a pet in your browser',
    'nav.label': 'Main navigation',
    'nav.pets': 'Pets',
    'nav.install': 'Install',
    'nav.reference': 'Reference',
    'nav.privacy': 'Privacy',
    'nav.menu': 'Menu',
    'skip': 'Skip to content',
    'lang.switch': '中文',
    'cta.take': 'Install Pawge',
    'cta.pets': 'Meet the pets',
    'cta.sees': 'What pets see and remember',
    'moved.create': 'Make your own pet',
    'moved.changelog': 'Release notes',
    'pets.pick': 'Choose a pet',
    'pets.take.touch': 'Install on a computer',
    'pets.back': 'Previous notice',
    'pets.next': 'Next notice',
    'pets.more': 'Next pet',
    'pets.noscript': 'You need JavaScript to see the pets, but you can read everything else without it.',
  },
} as const;

export type UiKey = keyof (typeof UI)['zh'];

export function t(lang: Lang, key: UiKey): string {
  return UI[lang][key];
}

export function otherLang(lang: Lang): Lang {
  return lang === 'zh' ? 'en' : 'zh';
}

export function href(lang: Lang, path: string): string {
  return `/${lang}/${path}`;
}

export function langPaths(): Array<{ params: { lang: Lang } }> {
  return LANGS.map((lang) => ({ params: { lang } }));
}

export const UI_MESSAGES = UI;
export const REPO_URL = 'https://github.com/muquew/pawge';
/** 正式站点（.github/workflows/pages.yml） */
export const SITE_URL = 'https://muquew.github.io/pawge/';
/** 宠物创作的文章留在仓库里，不在官网上 */
export const guideUrl = (lang: Lang): string => `${REPO_URL}/blob/main/docs/CREATE_A_PET${lang === 'zh' ? '.zh-CN' : ''}.md`;
