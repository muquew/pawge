/**
 * README 门面里的网页：一篇普通的博客文章，两张小动图用的卡片，一张短片的片尾。宠物只认得出边框和底色，不靠任何标记。
 * 每张给出 (lang) => { lang, css, html }。画面下面还有一截拍不到，免得宠物把窗口底边当地面。
 */
const INK = '#16130f';
const pick = (lang, zh, en) => (lang === 'zh' ? zh : en);
const sans = (lang) => (lang === 'zh' ? '"PingFang SC","Noto Sans SC",sans-serif' : '"Bricolage Grotesque",sans-serif');
const page = (lang, bg, css, html) => ({
  lang, html,
  css: `:root{--ink:${INK};--ink2:#48423b;--mark:#ffe14a}body{background:${bg};overflow:hidden;color:var(--ink);font:500 15px/1.65 ${sans(lang)};-webkit-font-smoothing:antialiased}
h1,h2,p{margin:0}button{border:0;border-radius:99px;background:var(--ink);color:#fff;font-family:inherit;font-weight:600;line-height:1}.a{position:absolute}
.d{font-family:${pick(lang, '"Smiley Sans"', '"Bricolage Grotesque"')};font-weight:${pick(lang, 400, 750)};line-height:1.16;letter-spacing:${pick(lang, '0', '-.02em')}}
.card{position:absolute;border:2px solid var(--ink);border-radius:14px;background:#fff}${css}`,
});

/** 那篇文章，整段故事都在这一页上 */
export const article = (lang) => page(lang, '#cfe6ff', `
.nav{left:0;right:0;top:0;height:56px;display:flex;align-items:center;gap:22px;padding:0 32px;font-size:14px;color:var(--ink2)}.nav .d{font-size:23px;color:var(--ink);margin-right:4px}
h1{left:32px;top:92px;font-size:${pick(lang, 62, 54)}px;white-space:nowrap}.by{left:33px;top:68px;font-size:13px;color:var(--ink2)}
#lead{position:absolute;left:32px;top:300px;width:380px;padding:16px 36px 16px 20px;border:2px solid var(--ink);border-radius:14px;background:#fff;color:var(--ink2);font-size:15.5px;line-height:${pick(lang, 1.75, 1.6)}}
.card{padding:16px 20px;box-shadow:5px 5px 0 var(--ink)}.card h2{font-size:24px}.card p{margin-top:4px;font-size:14px;color:var(--ink2)}
#save{right:16px;bottom:16px;height:36px;padding:0 20px;font-size:14.5px}#next{background:var(--mark)}#next p{color:#3d3410}`,
`<div class="a nav"><b class="d">${pick(lang, '阳台日记', 'Balcony Notes')}</b>${pick(lang, '<span>最近</span><span>种过的</span><span>关于我</span>', '<span>Latest</span><span>Grown</span><span>About</span>')}</div>
<div class="a by">${pick(lang, '周六上午', 'Saturday morning')}</div><h1 class="a d">${pick(lang, '阳台上的番茄红了', 'The tomato is red')}</h1>
<p id="lead">${pick(lang, '种了三个月，中间差点养死两回。今天早上去浇水，看见第一个红了，没舍得吃。', 'Three months, two near misses, and this morning one of them was red. I took a photo before I ate it.')}</p>
<section class="card" id="like" style="left:556px;top:78px;width:242px;height:126px"><h2 class="d">${pick(lang, '喜欢这篇？', 'Like this one?')}</h2><p>${pick(lang, '收藏起来，下次再看。', 'Keep it for later.')}</p><button class="a" id="save">${pick(lang, '收藏', 'Save')}</button></section>
<section class="card" id="next" style="left:556px;top:330px;width:242px;height:104px"><h2 class="d">${pick(lang, '下一篇', 'Up next')}</h2><p>${pick(lang, '蚜虫来了怎么办', 'What to do about aphids')}</p></section>`);

/** 小动图：415 × 290，一张网页上的一角 */
const tile = (lang, bg, css, html) => page(lang, bg, `.card{padding:16px 20px}.card h2{font-size:25px}.card p{margin-top:2px;font-size:15px;color:var(--ink2)}${css}`, html);
export const bread = (lang) => tile(lang, '#ffe14a', `#para{left:28px;top:170px;width:359px;height:98px;margin:0;padding:${pick(lang, '18px 92px 18px 22px', '19px 92px 19px 22px')};font-size:${pick(lang, 16.5, 17)}px;line-height:${pick(lang, 1.8, 1.6)};color:var(--ink)}`,
  `<p class="card" id="para">${pick(lang, '第一次做面包，忘了放盐。大家都说好吃，就是水喝得有点多。', 'My first loaf had no salt. Everyone was very kind about it.')}</p>`);
export const save = (lang) => tile(lang, '#dff0e4', '#save{right:16px;bottom:16px;width:94px;height:40px;font-size:16px}',
  `<section class="card" style="left:50px;top:18px;width:315px;height:120px"><h2 class="d">${pick(lang, '喜欢这篇？', 'Like this one?')}</h2><p>${pick(lang, '下次再看', 'For later')}</p><button class="a" id="save">${pick(lang, '收藏', 'Save')}</button></section>
<section class="card" id="next" style="left:50px;top:242px;width:315px;height:130px;padding-top:12px"><h2 class="d">${pick(lang, '下一篇', 'Up next')}</h2></section>`);

/** 短片片尾：标语，宠物站在“宠物”两个字上，下面是官网地址 */
export const ending = (lang) => page(lang, '#fff', `
.line{white-space:nowrap;font-size:${pick(lang, 100, 92)}px;line-height:124px}#pet{border:3px solid var(--ink);border-radius:16px;background:var(--mark);height:124px;line-height:${pick(lang, 114, 110)}px;text-align:center}
.url{left:0;right:0;top:392px;text-align:center;font:650 25px/1 "Bricolage Grotesque";letter-spacing:-.01em;color:var(--ink2)}`,
  pick(lang,
    '<div class="a d line" style="left:36px;top:214px">在网页上养只</div><div class="a d line" id="pet" style="left:532px;top:214px;width:212px">宠物</div><div class="a d line" style="left:752px;top:214px">。</div>',
    '<div class="a d line" style="left:128px;top:148px">Keep a</div><div class="a d line" id="pet" style="left:466px;top:148px;width:226px">pet</div><div class="a d line" style="left:62px;top:270px">in your browser.</div>')
  + '<div class="a url">muquew.github.io/pawge</div>');
