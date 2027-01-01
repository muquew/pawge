/**
 * README 门面里的网页。第一张就是 Pawge 自己：官网的荧光黄和那句标语，整段故事都在它上面演；
 * 后面是几张小画面用的一角网页。宠物只认得出边框和底色，不靠任何标记。
 * 每张给出 (lang) => { lang, css, html }，里面的位置都从画面左上角算起；画面下面还有一截拍不到，免得宠物把窗口底边当地面。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPO } from './rig.mjs';

const pick = (lang, zh, en) => (lang === 'zh' ? zh : en);
const sans = (lang) => (lang === 'zh' ? '"PingFang SC","Noto Sans SC",sans-serif' : '"Bricolage Grotesque",sans-serif');
const logo = (name) => readFileSync(join(REPO, `brand/${name}.svg`), 'utf8');
const SKY = '#cfe6ff', PEACH = '#ffd9cc', LEAF = '#dff0e4', MARK = '#ffe14a', NIGHT = '#3a3a5c', WALL = '#e8e5dd';
const page = (lang, bg, css, html) => ({
  lang, html,
  css: `:root{--ink:#16130f;--ink2:#48423b;--mark:${MARK}}body{background:${bg};overflow:hidden;color:var(--ink);font:500 15px/1.65 ${sans(lang)};-webkit-font-smoothing:antialiased}
h1,h2,p{margin:0}button{border:0;border-radius:99px;background:var(--ink);color:#fff;font-family:inherit;font-weight:600;line-height:1}.a{position:absolute}
.d{font-family:${pick(lang, '"Smiley Sans"', '"Bricolage Grotesque"')};font-weight:${pick(lang, 400, 750)};line-height:1.16;letter-spacing:${pick(lang, '0', '-.02em')}}
.card{position:absolute;border:2px solid var(--ink);border-radius:14px;background:#fff}${css}`,
});

/** 浏览器窗口最上面那条：三个点、地址栏，Pawge 的图标钉在工具栏里 */
const BAR = `.bar{display:flex;align-items:center;gap:7px;height:42px;padding:0 13px;border-bottom:2px solid var(--ink);background:#fff}.bar i{width:11px;height:11px;border:2px solid var(--ink);border-radius:50%}
.bar u{flex:1;height:24px;margin:0 7px;border-radius:99px;background:#ece9e3;color:var(--ink2);font:600 13px/24px "Bricolage Grotesque";text-align:center;text-decoration:none}.bar svg{width:26px;height:26px}`;
const bar = (url = '') => `<div class="bar" data-pawge-ignore><i></i><i></i><i></i><u>${url}</u>${logo('pawge-logo')}</div>`;
const LABEL = 'border:3px solid var(--ink);border-radius:14px;background:#fff;text-align:center';

/** 开头那一页：变色龙站在“宠物”两个字上，书签精灵站在下面那句介绍上。工具栏压在宠物上面：网页里的东西跑不到浏览器的工具栏上 */
export const home = (lang) => page(lang, MARK, `${BAR}.bar{position:fixed;z-index:2147483647;left:0;right:0;top:0}
.line{white-space:nowrap;font-size:${pick(lang, 66, 60)}px;line-height:${pick(lang, 84, 70)}px}
#pet{${LABEL};height:${pick(lang, 84, 68)}px;line-height:${pick(lang, 74, 56)}px}
#lead{left:24px;width:${pick(lang, 304, 368)}px;padding:${pick(lang, '10px 16px', '8px 16px')};border-width:3px;box-shadow:5px 5px 0 var(--ink);font-size:15px;line-height:${pick(lang, 1.6, 1.5)}}`,
`${bar('muquew.github.io/pawge')}${pick(lang,
  '<div class="a d line" style="left:22px;top:126px">在网页上养只</div><div class="a d line" id="pet" style="left:348px;top:126px;width:142px">宠物</div><div class="a d line" style="left:496px;top:126px">。</div><p class="card" id="lead" style="top:312px">装好以后，你上网的时候，<br>就可以叫一只出来陪你。</p>',
  '<div class="a d line" style="left:24px;top:108px">Keep a</div><div class="a d line" id="pet" style="left:214px;top:108px;width:146px">pet</div><div class="a d line" style="left:24px;top:174px;line-height:62px">in your browser.</div><p class="card" id="lead" style="top:341px">Call one over to keep you company.</p>')}`);

/** 转发链接时带出来的图：1280 × 640 的卡片在聊天窗口里只有巴掌大，所以只留标语、名字和两只宠物，都放大 */
export const share = (lang) => page(lang, MARK, `.line{white-space:nowrap;font-size:${pick(lang, 78, 74)}px;line-height:${pick(lang, 98, 82)}px}
#pet{${LABEL};border-width:4px;border-radius:18px;height:${pick(lang, 98, 82)}px;line-height:${pick(lang, 86, 66)}px}
#name{display:flex;align-items:center;gap:9px;height:${pick(lang, 66, 56)}px;padding:${pick(lang, '13px 34px 0 14px', '0 22px 0 14px')};border:4px solid var(--ink);border-radius:99px;background:#fff;color:var(--ink);font:750 27px/1 "Bricolage Grotesque";letter-spacing:-.025em}#name svg{width:32px;height:32px}`,
`<button class="a" id="name" style="${pick(lang, 'left:56px;top:126px', 'left:440px;top:136px')}">${logo('pawge-logo')}Pawge</button>${pick(lang,
  '<div class="a d line" style="left:28px;top:204px">在网页上养只</div><div class="a d line" id="pet" style="left:410px;top:204px;width:168px">宠物</div><div class="a d line" style="left:584px;top:204px">。</div>',
  '<div class="a d line" style="left:30px;top:136px">Keep a</div><div class="a d line" id="pet" style="left:264px;top:136px;width:150px">pet</div><div class="a d line" style="left:30px;top:224px">in your browser.</div>')}`);

/** 小画面：415 宽的一角网页 */
const tile = (lang, bg, css, html) => page(lang, bg, `.card{padding:16px 20px}.card h2{font-size:25px}.card p{margin-top:2px;font-size:15px;color:var(--ink2)}${css}`, html);
export const hop = (lang) => tile(lang, SKY, pick(lang, '', '#from h2{font-size:23px}'),
  `<section class="card" id="from" style="left:104px;top:240px;width:122px;height:130px;padding:12px 10px"><h2 class="d">${pick(lang, '上一篇', 'Previous')}</h2></section>
<section class="card" id="to" style="left:264px;top:212px;width:129px;height:160px;padding:12px 14px"><h2 class="d">${pick(lang, '下一篇', 'Next')}</h2><p>${pick(lang, '蚜虫来了', 'Aphids!')}</p></section>`);
export const save = (lang) => tile(lang, LEAF, '#save{right:16px;bottom:16px;width:94px;height:40px;font-size:16px}',
  `<section class="card" style="left:50px;top:18px;width:315px;height:120px"><h2 class="d">${pick(lang, '喜欢这篇？', 'Like this one?')}</h2><p>${pick(lang, '下次再看', 'Keep it for later.')}</p><button class="a" id="save">${pick(lang, '收藏', 'Save')}</button></section>
<section class="card" id="next" style="left:50px;top:242px;width:315px;height:130px;padding-top:12px"><h2 class="d">${pick(lang, '下一篇', 'Up next')}</h2></section>`);

/** 登录框：三只都在，有人要输密码了 */
export const password = (lang) => page(lang, PEACH, `#sign{left:80px;top:112px;width:400px;height:240px;padding:12px 20px}label{display:block;font-size:15px;font-weight:600;line-height:1.3}
input{display:block;width:100%;height:38px;margin-top:6px;padding:0 14px;border:2px solid var(--ink);border-radius:10px;background:#fff;color:var(--ink);font:600 20px/1 "Bricolage Grotesque",sans-serif;letter-spacing:.08em}input:focus{outline:3px solid #2a5bff;outline-offset:1px}`,
  `<form class="card" id="sign"><label>${pick(lang, '密码', 'Password')}<input type="password" id="pw" autocomplete="off"></label></form>`);

/** 两个入口：一个开在浏览器里，一个开在你的网站上。没有要翻译的字，中英文共用 */
export const browser = (lang) => tile(lang, WALL, `${BAR}#win{left:42px;top:150px;width:331px;height:240px;padding:0;overflow:hidden;box-shadow:6px 6px 0 var(--ink)}
.words b{display:block;height:11px;margin:0 0 11px;border-radius:9px;background:#e4e0d8}`,
  `<section class="card" id="win">${bar()}<div class="words" style="padding:20px 22px"><b style="width:52%;height:17px;background:#cfc9bf"></b><b style="width:92%"></b></div></section>`);
export const code = (lang) => tile(lang, WALL, `#code{left:42px;top:150px;width:331px;height:240px;padding:15px 18px;background:var(--ink);color:#fff;font:500 14px/1.75 ui-monospace,"SF Mono",Menlo,"DejaVu Sans Mono",monospace;white-space:pre}#code b{font-weight:500;color:var(--mark)}#code i{font-style:normal;color:#9b9488}`,
  `<section class="card" id="code"><i>&lt;/article&gt;</i>
<b>&lt;script</b> src="…/pawge.js"<b>&gt;&lt;/script&gt;</b>
<i>&lt;/body&gt;</i></section>`);

/** 收尾：夜里，三只在官网地址上睡着了，中英文共用 */
export const night = (lang) => page(lang, NIGHT, '#url{left:92px;top:92px;width:376px;height:54px;border-width:3px;background:var(--mark);text-align:center;font:700 26px/46px "Bricolage Grotesque";letter-spacing:-.015em}',
  '<div class="card" id="url">muquew.github.io/pawge</div>');

/** 按钮：GitHub 上放不了真按钮，拍成图。黄底墨边，浅色、深色网页上都看得清 */
export const BUTTONS = {
  play: { main: true, zh: '去跟它们玩', en: 'Play with them' },
  install: { main: false, zh: '装到浏览器', en: 'Add to your browser' },
};
export const button = (lang, { main, [lang]: text }) => page(lang, 'transparent',
  `#b{position:absolute;left:20px;top:20px;padding:0 24px;height:46px;border:2.5px solid var(--ink);border-radius:99px;background:${main ? MARK : '#fff'};box-shadow:3px 3px 0 var(--ink);font:650 17px/${pick(lang, 41, 43)}px ${sans(lang)};white-space:nowrap}`,
  `<span id="b">${text}</span>`);
