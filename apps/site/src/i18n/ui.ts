/** 站点界面文案（导航、页脚、通用按钮）；正文在各页面与 content/ 下的 Markdown 中 */
export const LANGS = ['zh', 'en'] as const;
export type Lang = (typeof LANGS)[number];

export const NAV = [
  { path: '', key: 'nav.home' },
  { path: 'pets/', key: 'nav.pets' },
  { path: 'docs/start/', key: 'nav.start' },
  { path: 'docs/reference/', key: 'nav.reference' },
  { path: 'docs/create/', key: 'nav.create' },
  { path: 'extension/', key: 'nav.extension' },
  { path: 'privacy/', key: 'nav.privacy' },
  { path: 'playground/', key: 'nav.playground' },
  { path: 'changelog/', key: 'nav.changelog' },
] as const;

const UI = {
  zh: {
    'site.name': 'Pawge',
    'site.tagline': '住在网页上的小伙伴',
    'nav.label': '主导航',
    'nav.home': '首页',
    'nav.pets': '宠物图鉴',
    'nav.start': '快速开始',
    'nav.reference': '配置参考',
    'nav.create': '宠物创作',
    'nav.extension': '浏览器扩展',
    'nav.privacy': '隐私与安全',
    'nav.playground': '试验场',
    'nav.changelog': '更新日志',
    'skip': '跳到正文',
    'lang.switch': 'English',
    'footer.license': 'Apache-2.0 许可',
    'footer.noTracking': '本站零第三方脚本、零统计、零 Cookie。',
    'footer.source': '源代码',
    'pets.noscript': '宠物需要 JavaScript 才能出现；本页内容在不开启 JavaScript 时也完整可读。',
  },
  en: {
    'site.name': 'Pawge',
    'site.tagline': 'A little companion that lives on web pages',
    'nav.label': 'Main navigation',
    'nav.home': 'Home',
    'nav.pets': 'Pets',
    'nav.start': 'Get started',
    'nav.reference': 'Reference',
    'nav.create': 'Create a pet',
    'nav.extension': 'Browser extension',
    'nav.privacy': 'Privacy & security',
    'nav.playground': 'Playground',
    'nav.changelog': 'Changelog',
    'skip': 'Skip to content',
    'lang.switch': '中文',
    'footer.license': 'Apache-2.0 licensed',
    'footer.noTracking': 'No third-party scripts, no analytics, no cookies.',
    'footer.source': 'Source code',
    'pets.noscript': 'The pets need JavaScript to appear; everything on this page is readable without it.',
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
