/** 站点界面文案（导航、页脚、通用按钮）；正文在各页面与 content/ 下的 Markdown 中 */
export const LANGS = ['zh', 'en'] as const;
export type Lang = (typeof LANGS)[number];

export const NAV = [
  { path: 'pets/', match: 'pets/', key: 'nav.pets' },
  { path: 'docs/start/', match: 'docs/', key: 'nav.docs' },
  { path: 'extension/', match: 'extension/', key: 'nav.extension' },
  { path: 'playground/', match: 'playground/', key: 'nav.playground' },
  { path: 'privacy/', match: 'privacy/', key: 'nav.privacy' },
] as const;

/** 不在页头、但在手机菜单与页脚里出现的入口 */
export const SECONDARY_NAV = [{ path: 'changelog/', key: 'nav.changelog' }] as const;

/** 文档侧栏：三篇文档按阅读顺序排列 */
export const DOCS_NAV = [
  { path: 'docs/start/', key: 'nav.start' },
  { path: 'docs/reference/', key: 'nav.reference' },
  { path: 'docs/create/', key: 'nav.create' },
] as const;

const UI = {
  zh: {
    'site.name': 'Pawge',
    'site.tagline': '住在网页上的小宠物',
    'nav.label': '主导航',
    'nav.home': '首页',
    'nav.pets': '宠物',
    'nav.docs': '文档',
    'nav.menu': '菜单',
    'nav.cta': '开始使用',
    'nav.start': '快速开始',
    'nav.reference': '配置参考',
    'nav.create': '宠物创作',
    'nav.extension': '浏览器扩展',
    'nav.privacy': '隐私',
    'nav.playground': '试验场',
    'nav.changelog': '更新日志',
    'skip': '跳到正文',
    'lang.switch': 'English',
    'footer.license': 'Apache-2.0 许可',
    'footer.noTracking': '本站没有第三方脚本、统计和 Cookie。',
    'footer.source': '源代码',
    'pets.noscript': '宠物要开启 JavaScript 才会出现。页面内容不受影响。',
  },
  en: {
    'site.name': 'Pawge',
    'site.tagline': 'A small pet that lives on web pages',
    'nav.label': 'Main navigation',
    'nav.home': 'Home',
    'nav.pets': 'Pets',
    'nav.docs': 'Docs',
    'nav.menu': 'Menu',
    'nav.cta': 'Get started',
    'nav.start': 'Get started',
    'nav.reference': 'Reference',
    'nav.create': 'Create a pet',
    'nav.extension': 'Extension',
    'nav.privacy': 'Privacy',
    'nav.playground': 'Playground',
    'nav.changelog': 'Changelog',
    'skip': 'Skip to content',
    'lang.switch': '中文',
    'footer.license': 'Apache-2.0 licensed',
    'footer.noTracking': 'No third-party scripts, no analytics, no cookies.',
    'footer.source': 'Source code',
    'pets.noscript': 'The pets need JavaScript to appear. Everything else on this page works without it.',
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
