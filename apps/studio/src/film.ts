import { createStudioRuntime } from './runtime.js';
import './film.css';

/**
 * 宣传短片的布景（film.html）：一篇普通文章，书签精灵与像素变色龙住在上面。
 * scripts/render-film.mjs 用 Playwright 的假时钟逐帧推进，经 window.__pawgeFilm 编排宠物，再一帧一帧截下来。
 */
const TEXT = {
  zh: {
    url: 'your-site.com/notes/the-life-of-a-page',
    kicker: '随笔 · 三分钟读完',
    title: '夹在书里的时间',
    lead: '每一本被翻开的书里，都夹着一点没读完的时间。书签记得你停在哪里，也记得你在哪一句上多看了一眼。',
    quote: '有些句子，要停下来再念一遍。',
    cardA: '喜欢这篇？',
    cardAText: '收藏起来，下次从这里接着读。',
    save: '收藏',
    nook: '阅读角',
    nookText: '窗边，一杯茶，一本书。',
  },
  en: {
    url: 'your-site.com/notes/the-life-of-a-page',
    kicker: 'Essay · 3 min read',
    title: 'The life of a page',
    lead: 'Every open book holds a little unread time. A bookmark remembers where you stopped, and which line you lingered on.',
    quote: 'Some lines ask you to stop and read them again.',
    cardA: 'Enjoyed this?',
    cardAText: 'Save it and pick up right here next time.',
    save: 'Save',
    nook: 'Reading nook',
    nookText: 'A window, a cup of tea, a book.',
  },
} as const;

type FilmLang = keyof typeof TEXT;

declare global {
  interface Window {
    __pawgeFilm?: {
      readonly ready: Promise<ReadonlyArray<string>>;
      readonly runtime: ReturnType<typeof createStudioRuntime>;
    };
  }
}

function start(): void {
  const params = new URLSearchParams(location.search);
  const lang: FilmLang = params.get('lang') === 'zh' ? 'zh' : 'en';
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) {
    const key = el.dataset['t'] as keyof (typeof TEXT)['en'];
    el.textContent = TEXT[lang][key];
  }
  const runtime = createStudioRuntime();
  const ready = (async () => {
    await runtime.pawge.mount();
    await runtime.pawge.setLocale(lang);
    runtime.pawge.setScale(Number(params.get('scale') ?? '1.6'));
    runtime.pawge.setSkillFrequency('off');
    const slots: string[] = [];
    for (const kind of ['bookmark', 'chameleon'] as const) {
      const slot = await runtime.addDummy(kind);
      if (slot !== null) slots.push(slot);
    }
    return slots;
  })();
  window.__pawgeFilm = { ready, runtime };
}

start();
