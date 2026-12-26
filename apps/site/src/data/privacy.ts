import type { Lang } from '../i18n/ui';

type Bi = Readonly<Record<Lang, string>>;
interface Group {
  readonly title: Bi;
  readonly items: ReadonlyArray<Bi>;
}

/** 清单的日期：改了下面任何一条，或者 Pawge 看的、存的东西变了，就一起改 */
export const PRIVACY_UPDATED = '2026-12-26';

/**
 * 完整清单（首页 #privacy-list，也给应用商店审核看）：Pawge 看什么、记什么、留下什么。每条都照代码核对过：
 * 看的在 packages/perception、packages/stage/src/input.ts、packages/dom-sandbox；记的在 packages/kit-brain/src/memory.ts、
 * packages/core/src/prefs.ts、packages/storage、apps/extension/src/shared/settings.ts；权限在 apps/extension/build/manifest.mjs。
 * 代码里多看一样、多存一样，这里就要多写一条。
 */
export const PRIVACY_LIST: ReadonlyArray<Group> = [
  {
    title: { zh: '它会看', en: 'It looks at' },
    items: [
      {
        zh: '网页上的东西在哪儿、多大、什么颜色，哪些是标题、图片、按钮、弹窗，输入框是哪一类。',
        en: 'Where things on the page are, how big and what colour, which are headings, pictures, buttons or pop-ups, and what kind each field is.',
      },
      {
        zh: '表演的时候，临时抄下一个字、一小块字或一张小图来画。最多留 25 秒，从不保存。',
        en: 'For a trick, a copy of one letter, a small patch of text or a small picture, to draw it. Kept for 25 seconds at most and never saved.',
      },
      {
        zh: '鼠标或手指在哪儿、动得多快、按了什么，网页滚到哪儿，你是不是走开又回来。',
        en: 'Where your pointer or finger is, how fast it moves and what it presses, how far the page has scrolled, and whether you left and came back.',
      },
      {
        zh: '你是不是在打字，有没有选中或复制文字，不看是什么字。网站给它设了快捷键的话，会看你按的是不是那几个键。',
        en: 'Whether you are typing, or have text selected or are copying, but not which words. If a site gives the pet a keyboard shortcut, it checks whether you pressed it.',
      },
      {
        zh: '有没有在放声音，几点了，什么语言，开没开深色和“减少动态效果”，窗口多大，屏幕多清晰，用手指还是鼠标。',
        en: 'Whether sound is playing, the time, the language, dark mode and reduced motion, the window size, how sharp the screen is, and whether you use touch or a mouse.',
      },
      {
        zh: '网站的域名，站长给宠物留的记号，还有图片文件的地址，好认出哪些是照片。',
        en: 'The site’s domain, any marks its owner left for pets, and the addresses of picture files, to tell which are photos.',
      },
      {
        zh: '你在看哪个标签页，标签页怎么排，窗口在屏幕哪边，好跟着你走。别的标签页是什么网页，它不看。',
        en: 'Which tab you are looking at, how your tabs are ordered and where the window sits, so it can follow you. It doesn’t look at what your other tabs are.',
      },
    ],
  },
  {
    title: { zh: '它会记住', en: 'It remembers' },
    items: [
      {
        zh: '它的精力、心情、好奇心，跟你有多亲，都是 0 到 100 的数字。',
        en: 'Its energy, mood and curiosity, and how close you two are, each a number from 0 to 100.',
      },
      {
        zh: '上次见你的时间，几天没玩，重逢过几次，在哪类东西上歇过脚，见过哪些宠物，提示你看过没有。',
        en: 'When it last saw you, days without play, how often you came back after a long gap, what kinds of things it has rested on, which pets it has met, and whether you have seen its tips.',
      },
      {
        zh: '你改过的设置：活跃度、效果、静音、显不显示技能名。养在浏览器里的，还记着你选了哪几只、哪种画风。',
        en: 'The settings you changed: liveliness, effects, mute and skill names. With the extension, also which pets and which art style you chose.',
      },
      {
        zh: '养在浏览器里的，记着你亲手给哪些网站定过规矩：只有域名和你的选择。你去过哪些网站，它不记。',
        en: 'With the extension, the sites you set a rule for yourself: only the domain and your choice. It keeps no record of the sites you visit.',
      },
      {
        zh: '在这个官网上切换过语言，会记住你选的是中文还是英文。',
        en: 'If you switch languages on this website, whether you chose Chinese or English.',
      },
      {
        zh: '这些都只存在这个浏览器里，没有期限，不会同步到别的设备。“清零”删掉一只宠物的记忆，不动设置和网站规矩。移除扩展，或者清除那个网站的数据，就全没了。你导出的文件归你自己保管。',
        en: 'All of this stays in this browser, with no expiry, and is never synced to your other devices. Reset erases one pet’s memory but not settings or site rules. Removing the extension, or clearing that site’s data, erases everything. Files you exported are yours to keep.',
      },
    ],
  },
  {
    title: { zh: '网站能知道的', en: 'What a site can tell' },
    items: [
      {
        zh: '你离开一页时，它留的小条子：哪只宠物，站在哪儿，什么表情，精力、心情、好奇心和跟你有多亲。条子存在这个标签页里，只有那个网站读得到，“清零”不删它，关掉标签页就没了。',
        en: 'The note it leaves when you leave a page: which pet, where it stood, its expression, its energy, mood and curiosity, and how close you two are. It is kept in that tab, only that site can read it, Reset doesn’t remove it, and it’s gone when you close the tab.',
      },
      {
        zh: '网站自己养的宠物，那个网站读得到它的记忆，也知道你点过、摸过、拖过它。',
        en: 'When a site has its own pet, the site can read the pet’s memory and can tell when you click, stroke or drag it.',
      },
    ],
  },
  {
    title: { zh: '它从不', en: 'It never' },
    items: [
      { zh: '读你在输入框里打的字，读剪贴板和 Cookie。', en: 'Reads what you type into fields, your clipboard or your cookies.' },
      { zh: '看你这一页的完整网址和标签页标题。', en: 'Looks at the full address of the page you are on, or the title of a tab.' },
      { zh: '把任何东西发到网上。没有统计，没有跟踪，Pawge 也没有收集数据的服务器。', en: 'Sends anything over the internet. There are no analytics, no tracking and no Pawge server that collects data.' },
    ],
  },
  {
    title: { zh: '扩展要的权限', en: 'Permissions the extension asks for' },
    items: [
      { zh: 'storage：存它的记忆和你的设置。', en: 'storage: to keep its memory and your settings.' },
      { zh: 'activeTab 和 scripting：你叫它的时候，进那一页。', en: 'activeTab and scripting: to enter the page you call it to.' },
      { zh: '访问所有网站：默认不要，你打开“在所有网站出现”才会问你。', en: 'Access to all sites: off by default, asked for only if you turn on “Show up on every site”.' },
    ],
  },
];
