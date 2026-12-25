/** 站点界面文案（导航、页脚、通用按钮）；正文在各页面与 content/ 下的 Markdown 中 */
export const LANGS = ['zh', 'en'] as const;
export type Lang = (typeof LANGS)[number];

export const NAV = [
  { path: 'pets/bookmark/', match: 'pets/', key: 'nav.pets' },
  { path: 'docs/start/', match: 'docs/', key: 'nav.docs' },
  { path: 'extension/', match: 'extension/', key: 'nav.extension' },
] as const;

/** 不在页头、但在手机菜单与页脚里出现的入口 */
export const SECONDARY_NAV = [{ path: 'privacy/', key: 'nav.privacy' }] as const;

/** 文档侧栏：三篇文档按阅读顺序排列 */
export const DOCS_NAV = [
  { path: 'docs/start/', key: 'nav.start' },
  { path: 'docs/reference/', key: 'nav.reference' },
  { path: 'docs/create/', key: 'nav.create' },
] as const;

const UI = {
  zh: {
    'site.tagline': '给网页养只宠物',
    'nav.label': '主导航',
    'nav.pets': '宠物',
    'nav.docs': '文档',
    'nav.menu': '菜单',
    'nav.start': '快速开始',
    'nav.reference': '配置参考',
    'nav.create': '宠物创作',
    'nav.extension': '扩展',
    'nav.privacy': '隐私',
    'skip': '跳到正文',
    'lang.switch': 'English',
    'footer.license': 'Apache-2.0 许可',
    'cta.site': '装进我的网站',
    'cta.extension': '或者装浏览器扩展',
    'pets.noscript': '宠物要开启 JavaScript 才会出现。页面内容不受影响。',
  },
  en: {
    'site.tagline': 'Keep a pet on your page',
    'nav.label': 'Main navigation',
    'nav.pets': 'Pets',
    'nav.docs': 'Docs',
    'nav.menu': 'Menu',
    'nav.start': 'Get started',
    'nav.reference': 'Reference',
    'nav.create': 'Create a pet',
    'nav.extension': 'Extension',
    'nav.privacy': 'Privacy',
    'skip': 'Skip to content',
    'lang.switch': '中文',
    'footer.license': 'Apache-2.0 licensed',
    'cta.site': 'Add it to my site',
    'cta.extension': 'or get the extension',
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
/** 装进网站的那一行：首页和“快速开始”给的是同一段 */
export const SCRIPT_TAG = '<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"\n        data-pets="bookmark,chameleon"\n        defer></script>';
