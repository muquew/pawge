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
    title: { zh: '会看', en: 'They look at' },
    items: [
      { zh: '网页上的东西在哪儿、多大、什么颜色。', en: 'Where things on the page are, how big and what color.' },
      { zh: '哪些是标题、图片、按钮、弹窗，输入框是哪一类。', en: 'Which are headings, pictures, buttons or pop-ups, and what kind each text box is.' },
      { zh: '有的表演要临时复制网页上的一个字、一小块字或一张小图来画。最多留 25 秒，不保存。', en: 'For some tricks, a copy of one letter, a small patch of text or a small picture, to draw it. Kept for 25 seconds at most and never saved.' },
      { zh: '鼠标或手指在哪儿、动得多快、按了什么。', en: 'Where your pointer or finger is, how fast it moves and what it presses.' },
      { zh: '网页滚到哪儿，你是不是走开又回来了。', en: 'How far the page has scrolled, and whether you left and came back.' },
      { zh: '你是不是在打字，有没有选中或复制文字。不看是什么字。', en: 'Whether you are typing, or have text selected, or are copying. Not which words.' },
      { zh: '网站给宠物设了快捷键的话，你按的是不是那几个键。', en: 'If a site gives the pets keyboard shortcuts, whether you pressed those keys.' },
      { zh: '网页有没有在放声音，现在几点，网页和浏览器用什么语言。', en: 'Whether the page is playing sound, the time, and the languages of the page and your browser.' },
      { zh: '深色模式和“减少动态效果”开没开。', en: 'Whether dark mode and reduced motion are on.' },
      { zh: '窗口多大，屏幕多清晰，你用手指还是鼠标。', en: 'The window size, how sharp the screen is, and whether you use touch or a mouse.' },
      { zh: '网站的域名，还有站长写给宠物的标记，比如“不让宠物来这一块”。', en: 'The site’s domain, and any instructions for pets that its owner put in the page.' },
      { zh: '图片文件的地址，用来认出哪些是照片。', en: 'The addresses of picture files, to tell which are photos.' },
      { zh: '你在哪个标签页，标签页怎么排，窗口在屏幕哪边。宠物靠这些跟着你走，不看别的标签页是什么网页。', en: 'Which tab you are on, how your tabs are ordered and where the window sits, so the pets can follow you. Not what your other tabs are.' },
    ],
  },
  {
    title: { zh: '会记住', en: 'They remember' },
    items: [
      { zh: '宠物的精力、心情、好奇心，跟你有多亲。都是 0 到 100 的数字。', en: 'A pet’s energy, mood and curiosity, and how close you two are. Each is a number from 0 to 100.' },
      { zh: '上次见你的时间，几天没玩，隔了很久又见面的次数。', en: 'When it last saw you, days without play, and how often you came back after a long gap.' },
      { zh: '在哪类东西上歇过脚，见过哪些宠物，你看没看过提示。', en: 'What kinds of things it has rested on, which pets it has met, and whether you have seen its tips.' },
      { zh: '你改过的设置：活跃度、效果深度、静音、显不显示技能名。', en: 'The settings you changed: liveliness, effect depth, mute and skill names.' },
      { zh: '扩展还记着你选了哪几只宠物、哪种画风。', en: 'The extension also keeps which pets and which art style you chose.' },
      { zh: '扩展还记着你亲手给哪些网站设过规则，只记域名和你的选择。你去过哪些网站，不记。', en: 'The extension also keeps the sites you set a rule for: only the domain and your choice. It keeps no record of the sites you visit.' },
      { zh: '你在这个官网上切换过语言的话，你选的是中文还是英文。', en: 'If you switch languages on this website, whether you chose Chinese or English.' },
      { zh: '以上都只存在这个浏览器里，没有期限，不会同步到别的设备。', en: 'All of this stays in this browser, with no expiry, and isn’t synced to your other devices.' },
      { zh: '你选了“这次关掉”的网站，扩展也记着域名，关掉浏览器就忘。', en: 'The extension also keeps the domain of any site you set to “Off for now”, until you close the browser.' },
      { zh: '“清零”删掉一只宠物的记忆，不动设置和站点规则。', en: '“Reset” erases one pet’s memory, but not settings or site rules.' },
      { zh: '移除扩展，扩展记的就全删了。清除某个网站的数据，那个网站上记的就全删了。', en: 'Removing the extension erases everything it keeps. Clearing a site’s data erases everything kept on that site.' },
      { zh: '你导出的文件一直在你的电脑里，要自己删。', en: 'Files you exported stay on your computer until you delete them.' },
    ],
  },
  {
    title: { zh: '网站能知道', en: 'What a site can tell' },
    items: [
      { zh: '扩展带来的宠物站在网页上时，那个网站看得出来。', en: 'When a pet from the extension is standing on a page, that site can tell.' },
      { zh: '宠物离开一页时会留一条记录：是哪只宠物，站在哪儿，什么表情，精力、心情、好奇心，还有跟你有多亲。', en: 'When a pet leaves a page, it saves a short note: which pet, where it stood, its expression, its energy, mood and curiosity, and how close you two are.' },
      { zh: '这条记录存在这个标签页里，只有那个网站读得到。“清零”不删这条记录，关掉标签页就没了。', en: 'The note is kept in that tab, and only that site can read it. “Reset” doesn’t remove it; closing the tab does.' },
      { zh: '网站自己养的宠物，那个网站读得到宠物的记忆，也知道你点过、摸过、拖过宠物。', en: 'When a site has its own pets, the site can read their memory, and can tell when you click, stroke or drag them.' },
    ],
  },
  {
    title: { zh: '不看，不传', en: 'Never read, never sent' },
    items: [
      { zh: '不读你在输入框里打的字，不读剪贴板和 Cookie。', en: 'Pets don’t read what you type into text boxes, your clipboard or your cookies.' },
      { zh: '不看你这一页的完整网址，不看标签页的标题。', en: 'Pets don’t look at the full address of the page you are on, or at the titles of your tabs.' },
      { zh: '不把任何东西发到网上。没有统计，没有跟踪，Pawge 也没有收集数据的服务器。', en: 'Pets send nothing over the internet. There are no analytics, no tracking and no Pawge server that collects data.' },
    ],
  },
  {
    title: { zh: '扩展的权限', en: 'Permissions the extension asks for' },
    items: [
      { zh: 'storage：存宠物的记忆和你的设置。', en: 'storage: to keep the pets’ memory and your settings.' },
      { zh: 'activeTab 和 scripting：你叫宠物的时候，进那一页。', en: 'activeTab and scripting: to enter the page you call a pet to.' },
      { zh: '访问所有网站：默认不要。你打开“在所有网站出现”，浏览器才会问你。', en: 'Access to all sites: off by default. Your browser asks only if you turn on “Show up on every site”.' },
    ],
  },
];
