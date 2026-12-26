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
    'footer.license': 'Apache-2.0 许可',
    'cta.take': '安装 Pawge',
    'cta.sees': '宠物看什么，不看什么',
    'moved.create': '自己做一只',
    'moved.changelog': '更新日志',
    'pets.pick': '看哪一只',
    'pets.strip': '带我回家',
    'pets.take': '想养？撕一条去安装',
    'pets.take.touch': '想养？撕一条，到电脑上装',
    'pets.back': '上一张',
    'pets.next': '下一张',
    'pets.more': '看下一只',
    'pets.noscript': '打开 JavaScript 才能看到宠物，别的内容不受影响。',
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
    'footer.license': 'Apache-2.0 licensed',
    'cta.take': 'Install Pawge',
    'cta.sees': 'What pets see, and what they don’t',
    'moved.create': 'Make your own pet',
    'moved.changelog': 'Release notes',
    'pets.pick': 'Choose a pet',
    'pets.strip': 'Adopt me',
    'pets.take': 'Want one? Tear off a strip to install',
    'pets.take.touch': 'Want one? Install it on a computer',
    'pets.back': 'Previous notice',
    'pets.next': 'Next notice',
    'pets.more': 'See the next pet',
    'pets.noscript': 'Turn on JavaScript to see the pets. Everything else works without it.',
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
/** 宠物创作的文章留在仓库里，不在官网上 */
export const guideUrl = (lang: Lang): string => `${REPO_URL}/blob/next/docs/CREATE_A_PET${lang === 'zh' ? '.zh-CN' : ''}.md`;
