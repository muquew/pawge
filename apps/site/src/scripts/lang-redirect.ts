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

/**
 * 访客在这一页的哪儿，两种语言通用的地址：正看着带进来的 #（那一节，不是某一个选项）就还是它；不然是滚到的那一节
 * （两种语言里 id 一样）；还没往下看，就是手动选过的那一项（scripts/tabs.ts、deck.ts）
 */
function whereabouts(): string {
  const radios = [...document.querySelectorAll<HTMLInputElement>('.pick input[type="radio"]')];
  const { hash } = location;
  const section = hash !== '' && !radios.some((r) => `#${r.value}` === hash) ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
  // “跳到正文”留下的 #main 是整页，说不出在哪儿
  if (section && section.localName !== 'main') {
    const at = section.getBoundingClientRect();
    // 只在窗口底下露个头的不算在看；网页到底了，再也滚不上来的算
    const atEnd = scrollY + innerHeight > document.documentElement.scrollHeight - 2;
    if (at.top < innerHeight / (atEnd ? 1 : 2) && at.bottom > 0) return hash;
  }
  const options = new Set(radios.map((r) => r.value));
  const read = [...document.querySelectorAll('main :is(section, h2)[id]')].filter((el) => !options.has(el.id) && !el.closest('.notice') && el.getClientRects().length > 0 && el.getBoundingClientRect().top < innerHeight / 2).at(-1);
  if (read && scrollY > 0) return read.id;
  // 藏着的那一份里也有选中的，不算；原本就选着的不用说
  return radios.filter((r) => r.checked && !r.defaultChecked && r.getClientRects().length > 0).at(-1)?.value ?? '';
}

/** 记住访客的语言切换，换过去还在原来的地方 */
export function rememberLangChoice(): void {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[data-lang-switch]');
    const lang = a?.getAttribute('data-lang-switch');
    if (!a || (lang !== 'zh' && lang !== 'en')) return;
    a.hash = whereabouts();
    try {
      localStorage.setItem(CHOICE_KEY, lang);
    } catch {
      // 存储被禁用
    }
  });
}
