/** 三个风格方向预览共用的中文文案（与正式首页同源，方便只比较视觉） */
export const HERO = {
  title: ['把整张网页，', '变成它的小世界。'] as const,
  lead: 'Pawge 让一只小宠物住进网页。它在标题上散步、在卡片边上打盹，会踩按钮、折书角、给读完的段落盖章。离开时，页面一字不差。',
  primary: '装进我的网站',
  secondary: '试用浏览器扩展',
  install: 'npm install @pawge/sdk',
  note: '这不是视频。两只宠物此刻就住在这一页上，右键或长按它们试试。',
};

export const ARTICLE = {
  url: 'your-site.com/essays/the-life-of-a-page',
  kicker: '随笔 · 三分钟',
  title: '一页书的一生',
  p1a: '每一本被翻开的书里，都夹着一点没被读完的时间。',
  mark: '书签记得你停在哪里，',
  p1b: '也记得你在哪一句话上多看了一眼。它不催你，只是安静地等。',
  p2: '有些句子适合一口气读完，有些句子要停下来，在心里再念一遍。',
  card: '纸张会记住折痕',
  save: '收藏',
};

export const FEATURES = [
  { icon: 'terrain', title: '整页都是地形', text: '标题、卡片、按钮、粘性栏、嵌套滚动区，都会被读成它能走的地面。' },
  { icon: 'hand', title: '真的会动手', text: '踩按钮、折书角、借一个字颠着玩、给读完的段落盖章。先借后还。' },
  { icon: 'layers', title: '四档效果深度', text: '从完整互动到完全不碰页面，一行配置决定它能碰多少。' },
  { icon: 'offline', title: '零网络请求', text: '不联网、不统计、不读你输入的内容。默认静音。' },
  { icon: 'puzzle', title: '可插拔的四层契约', text: '身体、动作、大脑、渲染各自独立，随意组合，或写一只自己的。' },
  { icon: 'keyboard', title: '任何站点都能装', text: '一行 script、React / Vue / Svelte 组件或 Web Component，严格 CSP 照常运行。' },
] as const;

export const VERBS = ['踩', '拽', '撞', '折', '抠', '叼', '放大', '盖章'] as const;

export const TRUST = [
  { icon: 'offline', title: '不联网', text: '运行时零请求，所有资源随包内联。' },
  { icon: 'eye', title: '不偷看', text: '从不读取输入框，自动避开密码框。' },
  { icon: 'restore', title: '不留痕', text: '页面效果经事务沙箱租借，离开时自检复原。' },
  { icon: 'a11y', title: '不打扰', text: '不进入无障碍树，尊重减少动效与静音。' },
] as const;

export const PETS = [
  {
    id: 'bookmark',
    name: '书签精灵',
    en: 'Bookmark Sprite',
    line: '夹在书页间长大的纸片精灵。安静、认真，偶尔得意。',
    skill: '给读完的段落盖章',
    img: '/images/pets/bookmark-wave.png',
    w: 158,
    h: 262,
  },
  {
    id: 'chameleon',
    name: '像素变色龙',
    en: 'Pixel Chameleon',
    line: '好奇又怕生的像素小龙。爱躲在卡片后面偷看，被发现会害羞。',
    skill: '变成脚下的颜色',
    img: '/images/pets/chameleon-curious.png',
    w: 272,
    h: 164,
  },
] as const;

export const SNIPPET_SCRIPT = '<script src="pawge.iife.js" data-pets="bookmark,chameleon" defer></script>';
export const SNIPPET_NPM = "import { createPawge } from '@pawge/sdk';\nimport { OFFICIAL_PETS } from '@pawge/sdk/pets';\n\ncreatePawge({ pets: [OFFICIAL_PETS.bookmark] }).mount();";
