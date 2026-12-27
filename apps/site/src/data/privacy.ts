import type { Lang } from '../i18n/ui';

type Bi = Readonly<Record<Lang, string>>;
interface Group {
  readonly title: Bi;
  readonly items: ReadonlyArray<Bi>;
}

/** 清单的日期：改了下面任何一条，或者 Pawge 看的、存的东西变了，就一起改 */
export const PRIVACY_UPDATED = '2026-12-27';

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
      { zh: '网页上的东西都在哪儿，有多大，是什么颜色。', en: 'Where things are on the page, how big they are and what color.' },
      { zh: '哪些是标题、图片、按钮、弹窗，输入框是哪一类。', en: 'Which parts are headings, pictures, buttons or pop-ups, and what type each text box is.' },
      { zh: '网页上的一个字、一小块字或者一张小图。有的表演要用到，宠物会临时复制下来，25 秒之内就会丢掉，不会保存。', en: 'A copy of one letter, a small patch of text or a small picture, for tricks that need to draw part of the page. The copy is gone within 25 seconds and is never saved.' },
      { zh: '鼠标或者手指在哪儿，动得有多快，点了什么。', en: 'Where your pointer or finger is, how fast it moves and what it presses.' },
      { zh: '网页滚到了哪儿，你是不是走开以后又回来了。', en: 'How far the page has scrolled, and whether you left and came back.' },
      { zh: '你是不是在打字，有没有选中或者复制文字，但不看是哪些字。', en: 'Whether you’re typing, selecting text or copying it, but not what the words are.' },
      { zh: '如果网站给宠物设了快捷键，会看你按的是不是那几个键。', en: 'Whether you pressed one of the pets’ keyboard shortcuts, if the site has set any.' },
      { zh: '现在几点，网页有没有在放声音，网页和浏览器用的是什么语言。', en: 'The time, whether the page is playing sound, and which languages the page and your browser use.' },
      { zh: '深色模式和“减少动态效果”开没开。', en: 'Whether dark mode and reduced motion are on.' },
      { zh: '窗口多大，屏幕多清晰，你用手指还是鼠标。', en: 'The window size, how sharp the screen is, and whether you use touch or a mouse.' },
      { zh: '网站的域名，还有站长写给宠物的标记，比如“不让宠物来这一块”。', en: 'The site’s domain, and any instructions for pets that its owner put in the page.' },
      { zh: '图片文件的地址，用来认出哪些是照片。', en: 'The addresses of picture files, to tell which are photos.' },
      { zh: '你在哪个标签页，标签页是怎么排的，窗口在屏幕的哪一边。宠物要靠这些才能跟着你走，但不会去看别的标签页里是什么网页。', en: 'Which tab you’re on, how your tabs are ordered and where the window sits on the screen. Pets need this to follow you, but they don’t look up which pages your other tabs have open.' },
    ],
  },
  {
    title: { zh: '会记住', en: 'They remember' },
    items: [
      { zh: '宠物的精力、心情、好奇心，还有跟你有多亲，每一样都是一个 0 到 100 的数字。', en: 'A pet’s energy, mood and curiosity, and how close you two are. Each is a number from 0 to 100.' },
      { zh: '上次是什么时候见到你，你们有多少天没一起玩，有过几次是隔了很久才又见面的。', en: 'When it last saw you, how many days you’ve gone without playing, and how often you came back after a long gap.' },
      { zh: '在哪类东西上歇过脚，见过哪些宠物，你看没看过提示。', en: 'What kinds of things it has rested on, which pets it has met, and whether you have seen its tips.' },
      { zh: '你改过的设置：活跃度、效果深度、静音、显不显示技能名。', en: 'The settings you changed: liveliness, effect depth, mute and skill names.' },
      { zh: '扩展还记着你选了哪几只宠物、哪种画风。', en: 'The extension remembers which pets and which art style you chose.' },
      { zh: '你给哪些网站设过规则，扩展也记着，不过只记域名和你选了什么。你去过哪些网站，扩展是不会记的。', en: 'If you set a rule for a site, the extension keeps that site’s domain and what you chose, and nothing else. It keeps no record of the sites you visit.' },
      { zh: '如果你在这个官网上切换过语言，官网会记下你选的是中文还是英文。', en: 'The language you chose, if you switched languages on this website.' },
      { zh: '上面这些都只保存在这个浏览器里，不会过期，也不会同步到你的其他设备上。', en: 'All of this stays in this browser. It doesn’t expire, and it isn’t synced to your other devices.' },
      { zh: '如果你在某个网站选了“关到退出浏览器为止”，扩展也会记下它的域名，等你关掉浏览器就忘了。', en: 'If you turn pets off on a site with “Only until I quit the browser”, the extension keeps that site’s domain until you close the browser.' },
    ],
  },
  {
    title: { zh: '怎么删', en: 'How to delete it' },
    items: [
      { zh: '想清掉一只宠物记得的事，就右键点它（手机上是长按），在“记忆”里点“清零”。这样只会删掉它自己的记忆，不会动你的设置和站点规则。', en: 'To clear what one pet remembers, right-click it (or press and hold it on a phone) and choose “Reset” under “Memory”. That doesn’t touch your settings or site rules.' },
      { zh: '想删掉给某个网站设的规则，就点工具栏上的 Pawge 图标，到“更多设置”的“站点规则”里移除。', en: 'To remove a rule you set for a site, click the Pawge icon in the toolbar and look under “Site rules” in “More settings”.' },
      { zh: '移除扩展以后，扩展记下的东西就全删了。要是你清除了某个网站的数据，在那个网站上记下的也会一起删掉。', en: 'Removing the extension erases everything it keeps. Clearing a site’s data erases everything pets have saved on that site.' },
      { zh: '你导出的文件会一直留在你的电脑里，不想要了得自己删。', en: 'Files you exported stay on your computer until you delete them.' },
    ],
  },
  {
    title: { zh: '网站能知道', en: 'What a site can tell' },
    items: [
      { zh: '扩展带来的宠物站在网页上，那个网站看得出来有宠物在。', en: 'When a pet from the extension is standing on a page, that site can tell.' },
      { zh: '宠物离开一个网页的时候，会留一条记录，写着是哪只宠物、站在哪儿、什么表情，还有它的精力、心情、好奇心，以及跟你有多亲。', en: 'When a pet leaves a page, it saves a short note: which pet, where it stood, its expression, its energy, mood and curiosity, and how close you two are.' },
      { zh: '这条记录放在标签页里，只有那个网站读得到。点“清零”删不掉它，不过你关掉标签页，它就没了。', en: 'The note is kept in that tab, and only that site can read it. “Reset” doesn’t remove it; closing the tab does.' },
      { zh: '有的网站自己养了宠物，比如这个官网，你不装扩展也看得到。那个网站读得到自家宠物的记忆，也知道你点过、摸过、拖过它。', en: 'Some sites, like this one, have pets of their own, which show up even if you don’t have the extension. Such a site can read its own pets’ memory, and can tell when you click, stroke or drag them.' },
      { zh: '打开这样的网页，浏览器要先下载宠物的文件。如果那个网站把文件放在 unpkg.com 上，unpkg.com 就会看到你的 IP 地址。', en: 'Your browser has to download those pets’ files when you open the page. If the site keeps them on unpkg.com, that service will see your IP address.' },
    ],
  },
  {
    title: { zh: '不看，不传', en: 'Never read, never sent' },
    items: [
      { zh: '宠物不会读你在输入框里打的字，也不会读剪贴板和 Cookie。', en: 'Pets don’t read what you type into text boxes, your clipboard or your cookies.' },
      { zh: '宠物不会看你打开的网页的完整网址，也不会看标签页的标题。', en: 'They don’t look at the full address of the page you’re on or the titles of your tabs, either.' },
      { zh: '宠物不会把任何东西发到网上。我们不做统计，也不做跟踪，Pawge 根本就没有用来收集数据的服务器。', en: 'Pets don’t send anything over the internet. We don’t run analytics or tracking, and Pawge has no server for collecting data in the first place.' },
    ],
  },
  {
    title: { zh: '扩展的权限', en: 'Permissions the extension asks for' },
    items: [
      { zh: 'storage：用来存宠物的记忆和你的设置。', en: 'storage: this is where your pets’ memory and your settings are kept.' },
      { zh: 'activeTab 和 scripting：你叫宠物的时候，扩展要靠它们进到那一页。只要你没打开“在所有网站出现”，扩展就只会进到你点了“叫它到这一页”的网页。', en: 'activeTab and scripting: the extension needs these to enter the page you call a pet to. Unless you turn on “Show up on every site”, it only enters pages where you click “Bring it here”.' },
      { zh: '访问所有网站：默认是不要的，等你打开“在所有网站出现”，浏览器才会来问你同不同意。', en: 'Access to every site: this is off to begin with, and your browser will only ask you about it if you turn on “Show up on every site”.' },
    ],
  },
];
