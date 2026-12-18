/** 首访按浏览器语言跳转（蓝图 9.5）：中文进 /zh/，其余进 /en/；访客点过语言切换后按其选择 */
const CHOICE_KEY = 'pawge-site:lang';

export function preferredLang(languages: ReadonlyArray<string>, stored: string | null): 'zh' | 'en' {
  if (stored === 'zh' || stored === 'en') return stored;
  for (const l of languages) {
    const low = l.toLowerCase();
    if (low.startsWith('zh')) return 'zh';
    if (low.startsWith('en')) return 'en';
  }
  return 'en';
}

export function redirectByLanguage(): void {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(CHOICE_KEY);
  } catch {
    // 存储被禁用
  }
  location.replace(`${import.meta.env.BASE_URL}${preferredLang(navigator.languages.length > 0 ? navigator.languages : [navigator.language], stored)}/`);
}

/** 记住访客的语言切换 */
export function rememberLangChoice(): void {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest('a[data-lang-switch]');
    const lang = a?.getAttribute('data-lang-switch');
    if (lang !== 'zh' && lang !== 'en') return;
    try {
      localStorage.setItem(CHOICE_KEY, lang);
    } catch {
      // 存储被禁用
    }
  });
}
