import type { EntityId, PageSnapshot } from '@pawge/contracts';
import { installLeakGuard, privacyViolations } from '@pawge/testkit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GROUND_ID } from '../src/constants.js';
import { groundSegments } from '../src/perception.js';
import { $, cleanup, fixture, rectOf, rig, type Rig } from './helpers.js';

let r: Rig | null = null;
afterEach(() => {
  r?.dispose();
  r = null;
  cleanup();
});

const CARD = 'width:300px;height:120px;margin:40px;background:#fff;border:1px solid #ccc;border-radius:8px';

describe('平台识别、语义与材质推断（蓝图 4.3、5.7）', () => {
  it('卡片、标题、段落、按钮、代码、图片、玻璃面板与声明材质', async () => {
    fixture(`
      <div id="card" style="${CARD}">card</div>
      <h2 id="h">A heading here</h2>
      <p id="para" style="width:400px">Some paragraph text that is long enough.</p>
      <button id="btn" style="width:120px;height:36px">Go</button>
      <a id="cta" href="#x" style="display:inline-flex;align-items:center;height:48px;padding:0 26px;border-radius:24px;background:#111;color:#fff;cursor:auto">Get started</a>
      <pre id="code" style="width:300px;height:60px">const a = 1;</pre>
      <img id="img" width="120" height="80" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />
      <div style="background:#2b5fb4;padding:20px"><div id="glass" style="width:200px;height:80px;background:rgba(255,255,255,0.4)">glass</div></div>
      <div id="decl" data-pawge-material="code" style="${CARD}">declared</div>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 10 && r?.platformOf($('#decl')) !== undefined);
    const pick = (id: string) => r?.platformOf($(id));
    expect(pick('#card')).toMatchObject({ semantic: 'text', material: 'paper', materialSource: 'inferred', borderRadius: 8 });
    expect(pick('#h')).toMatchObject({ semantic: 'heading', material: 'paper' });
    expect(pick('#para')).toMatchObject({ semantic: 'text', material: 'paper' });
    expect(pick('#btn')).toMatchObject({ semantic: 'control', material: 'control' });
    expect(pick('#cta')).toMatchObject({ semantic: 'control', material: 'control' });
    expect(pick('#code')).toMatchObject({ semantic: 'code', material: 'code' });
    expect(pick('#img')).toMatchObject({ semantic: 'media', material: 'media' });
    expect(pick('#glass')).toMatchObject({ material: 'glass' });
    expect(pick('#decl')).toMatchObject({ material: 'code', materialSource: 'declared' });
    expect(pick('#card')?.surfaceColor).toEqual([255, 255, 255, 255]);
    const ground = r.p.getSnapshot().platforms.find((p) => p.id === GROUND_ID);
    expect(ground).toMatchObject({ semantic: 'edge', material: 'ground' });
  });

  it('贴着视口底边的标题：地面在字下面断开（真实页面上量出来的字的范围）', async () => {
    fixture(`<h2 id="low" style="position:absolute;left:240px;top:calc(100vh - 52px);margin:0;font:32px/1.2 sans-serif">Low heading</h2>`);
    r = rig();
    const s = await r.until((x) => x.platforms.some((p) => p.id === r?.idOf($('#low'))));
    const words = s.platforms.find((p) => p.id === r?.idOf($('#low')));
    const ground = s.platforms.find((p) => p.id === GROUND_ID);
    expect(words).toBeDefined();
    const x0 = words?.rect.x ?? 0;
    const x1 = x0 + (words?.rect.width ?? 0);
    expect(ground?.walkableSegments.length).toBeGreaterThan(0);
    for (const [a, b] of ground?.walkableSegments ?? []) expect(b <= x0 + 0.5 || a >= x1 - 0.5).toBe(true);
  });

  it('当不了台面的字（14px 高的页脚栏目名、并排的小字、卡片底下单独一行的链接）记进 bareText，不当台面；段落里的行内字、空容器不算', async () => {
    fixture(`
      <section style="margin:40px">
        <h2 id="label" style="margin:0 0 14px;font:600 14px/1 sans-serif">Docs</h2>
        <p id="para" style="width:300px;margin:0;font:16px/1.5 sans-serif">Long paragraph with an <span id="inline">inline span</span> inside it.</p>
        <div style="display:flex;gap:12px;margin-top:40px"><span id="legal">Apache-2.0</span><span id="empty"></span></div>
        <div style="margin-top:40px"><a id="link" href="#x" style="font:16px sans-serif">Get the extension</a></div>
      </section>`);
    r = rig();
    const s = await r.until((x) => (x.bareText?.length ?? 0) >= 3);
    // 字框可以比 line-height: 1 的行盒高出一两像素
    const inside = (outer: { x: number; y: number; width: number; height: number }, inner: { x: number; y: number; width: number; height: number }): boolean =>
      inner.x >= outer.x - 3 && inner.y >= outer.y - 3 && inner.x + inner.width <= outer.x + outer.width + 3 && inner.y + inner.height <= outer.y + outer.height + 3;
    const label = rectOf($('#label'));
    const legal = rectOf($('#legal'));
    const bare = s.bareText ?? [];
    expect(bare.some((t) => inside(label, t) && t.width < 60)).toBe(true);
    expect(bare.some((t) => inside(legal, t))).toBe(true);
    expect(bare.some((t) => inside(rectOf($('#link')), t))).toBe(true);
    expect(bare.some((t) => inside(rectOf($('#inline')), t))).toBe(false);
    expect(bare).toHaveLength(3);
    // 不当台面：不能站、不当目标
    expect(s.platforms.some((p) => p.id === r?.idOf($('#label')) || p.id === r?.idOf($('#legal')))).toBe(false);
  });

  it('样式表写上去的字（::before / ::after）也算字：目录里的 “deprecated” 小标签、章节号、空标签里的“New”、提示框的抬头；看不见的提示、清浮动的空串不算', async () => {
    fixture(`
      <style>
        #fixture .dep::after { content: 'deprecated'; margin-left: 6px; padding: 2px 6px; background: #c00; color: #fff; font: 14px sans-serif; }
        #fixture #title::before { content: 'Chapter 12  '; white-space: pre; }
        #fixture .new::after { content: attr(data-label); font: 12px sans-serif; }
        #fixture #tip::before { content: 'Warning'; display: block; font: 700 16px/20px sans-serif; }
        #fixture .corner::after { content: 'Beta'; position: absolute; left: 60px; top: 10px; font: 12px/16px sans-serif; }
        #fixture .hint::after { content: 'Copy this link'; position: absolute; left: 0; top: 0; opacity: 0; }
        #fixture .clear::after { content: ''; display: table; clear: both; }
      </style>
      <ul style="margin:40px;padding:0;list-style:none;font:16px/1.5 sans-serif;width:600px"><li id="item"><span id="dep" class="dep"><a href="#x">fs.exists(path, callback)</a></span></li></ul>
      <h2 id="title" style="margin:40px;width:500px;font:700 24px/1.3 sans-serif">The page</h2>
      <div style="margin:40px;display:flex;gap:12px"><span id="new" class="new" data-label="New"></span></div>
      <div id="tip" style="margin:40px;width:400px;height:140px;padding:16px;border:2px solid #222;box-sizing:border-box"><div style="height:30px"></div></div>
      <div id="corner" class="corner" style="position:relative;margin:40px;width:20px;height:20px"></div>
      <div id="hint" class="hint" style="position:relative;margin:40px;width:200px;height:20px"></div>
      <div id="clear" class="clear" style="margin:40px;width:200px;height:20px"></div>`);
    r = rig();
    const s = await r.until((x) => (x.bareText?.length ?? 0) >= 3 && x.platforms.some((p) => p.id === r?.idOf($('#title'))));
    const bare = s.bareText ?? [];
    const covers = (x: number, y: number): boolean => bare.some((t) => x > t.x && x < t.x + t.width && y > t.y && y < t.y + t.height);
    // 目录：小标签的右端也在字的范围里
    const dep = rectOf($('#dep'));
    const item = r.platformOf($('#item'));
    expect(item && item.rect.x + item.rect.width).toBeCloseTo(dep.x + dep.width, 0);
    // 标题：章节号从最左边开始
    const title = r.platformOf($('#title'));
    expect(title && Math.abs(title.rect.x - rectOf($('#title')).x)).toBeLessThan(12);
    const badge = rectOf($('#new'));
    expect(covers(badge.x + badge.width / 2, badge.y + badge.height / 2)).toBe(true);
    const tip = rectOf($('#tip'));
    expect(covers(tip.x + 40, tip.y + 28)).toBe(true);
    expect(covers(tip.x + 200, tip.y + 28)).toBe(false);
    const corner = rectOf($('#corner'));
    expect(covers(corner.x + 70, corner.y + 18)).toBe(true);
    for (const q of ['#hint', '#clear']) expect(covers(rectOf($(q)).x + 20, rectOf($(q)).y + 10)).toBe(false);
  });

  it('有底色的框里自己带的字也记进 bareText（便签上的字，框照样是台面）；贴着窗口上沿的工具条整条记下', async () => {
    fixture(`
      <div id="win" style="margin:40px;width:500px;height:240px;background:#fff;border:2px solid #222">
        <div id="bar" style="height:40px;background:#eee;border-bottom:1px solid #222;display:flex;align-items:center;padding:0 12px">
          <span id="pill" style="display:inline-block;width:300px;height:26px;background:#fff;border-radius:13px;font:14px/26px sans-serif;padding:0 10px">your-site.com/notes</span>
        </div>
      </div>
      <p id="note" style="margin:60px 40px;width:220px;padding:14px;background:#ffe98a;font:16px/1.4 sans-serif">Finish this page.</p>`);
    r = rig();
    const s = await r.until((x) => (x.bareText?.length ?? 0) >= 2);
    const near = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean =>
      Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
    const inside = (outer: { x: number; y: number; width: number; height: number }, inner: { x: number; y: number; width: number; height: number }): boolean =>
      inner.x >= outer.x - 3 && inner.y >= outer.y - 3 && inner.x + inner.width <= outer.x + outer.width + 3 && inner.y + inner.height <= outer.y + outer.height + 3;
    const bare = s.bareText ?? [];
    const note = rectOf($('#note'));
    // 工具条整条；便签只记字的范围，不是整个框
    expect(bare.some((t) => near(t, rectOf($('#bar'))))).toBe(true);
    expect(bare.some((t) => inside(note, t) && t.height < note.height - 20)).toBe(true);
    expect(s.platforms.some((p) => p.id === r?.idOf($('#note')))).toBe(true);
    expect(s.platforms.some((p) => p.id === r?.idOf($('#win')))).toBe(true);
    expect(s.platforms.some((p) => p.id === r?.idOf($('#bar')))).toBe(false);
  });

  it('几何：rect 与 getBoundingClientRect 一致（≤ 0.5px），顶边可站立段内缩圆角', async () => {
    fixture(`<div id="card" style="${CARD}">card</div>`);
    r = rig();
    const s = await r.until((x) => x.platforms.length >= 2);
    const p = s.platforms.find((x) => x.id === r?.idOf($('#card')));
    const real = rectOf($('#card'));
    expect(Math.abs((p?.rect.x ?? 0) - real.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((p?.rect.y ?? 0) - real.y)).toBeLessThanOrEqual(0.5);
    expect(p?.walkableSegments).toEqual([[real.x + 8, real.x + real.width - 8]]);
  });

  it('页面上什么也看不见的块不登记：空的状态行、占位的空段落不是台面；填上字以后算字。只装着卡片的长列表项由里面的卡片当台面', async () => {
    fixture(`
      <p id="status" style="width:500px;height:24px;margin:40px;font:16px/24px sans-serif"></p>
      <ul style="margin:40px;padding:0;list-style:none"><li id="item" style="width:500px;padding-top:30px">
        <div id="card" style="${CARD}">card</div>
        ${'<div style="float:left"><i></i></div>'.repeat(70)}
      </li></ul>
      <p id="long" style="width:900px;margin:40px;font:14px/1.3 sans-serif">${'<span>w</span> '.repeat(90)}</p>`);
    r = rig();
    const s = await r.until((x) => x.platforms.some((p) => p.id === r?.idOf($('#card'))) && x.platforms.some((p) => p.id === r?.idOf($('#long'))));
    expect(s.platforms.some((p) => p.id === r?.idOf($('#status')))).toBe(false);
    expect(s.platforms.some((p) => p.id === r?.idOf($('#item')))).toBe(false);
    expect(s.platforms.find((p) => p.id === r?.idOf($('#card')))?.walkableSegments.length).toBe(1);
    // 字太多没逐个量的长段落：整个框都算字，不站
    expect(s.platforms.find((p) => p.id === r?.idOf($('#long')))?.walkableSegments).toEqual([]);
    $('#status').textContent = 'Finished: page turn';
    const after = await r.until((x) => x.platforms.some((p) => p.id === r?.idOf($('#status'))));
    const line = after.platforms.find((p) => p.id === r?.idOf($('#status')));
    expect(line?.walkableSegments).toEqual([]);
    expect(line?.rect.width).toBeLessThan(300);
  });

  it('折起来的内容看不见：<details> 收着的时候，里面的卡片不是台面，字也不用让；展开以后才算，收起来又不算', async () => {
    fixture(`
      <div id="card" style="${CARD}">card</div>
      <details id="fold" style="width:400px;margin:40px"><summary id="ask">Question</summary><div id="inside" style="${CARD}">The answer, folded away.</div><p id="answer">Another line of it.</p></details>`);
    r = rig();
    const inside = (s: PageSnapshot): boolean => r?.platformOf($('#inside')) !== undefined || (s.bareText ?? []).some((b) => b.y + b.height > $('#ask').getBoundingClientRect().bottom + 4);
    const shut = await r.until(() => r?.platformOf($('#card')) !== undefined);
    expect(inside(shut)).toBe(false);
    $('#fold').setAttribute('open', '');
    await r.until(inside);
    $('#fold').removeAttribute('open');
    await r.until((s) => !inside(s));
  });

  it('看不见外框的文字块只算字：标题、正文都不当台面（rect 是字的外框，只到最后一个字），两侧不是墙；有外框的卡片照旧', async () => {
    fixture(`
      <h2 id="short" style="width:600px;margin:40px 0 0 40px;font:32px/1.4 sans-serif">Hi there</h2>
      <p id="para" style="width:400px;margin:40px;font:16px/1.5 sans-serif">One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen.</p>
      <div id="card" style="${CARD}"><h3 id="inner" style="margin:0;font:20px sans-serif">Card</h3></div>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 4);
    const range = document.createRange();
    range.selectNodeContents($('#short'));
    const text = range.getBoundingClientRect();
    const h = r.platformOf($('#short'));
    // 脚下没有可见的边：大标题也不站（站上去是悬在字上）
    expect(h?.walkableSegments).toEqual([]);
    const x0 = h?.rect.x ?? 0;
    const x1 = x0 + (h?.rect.width ?? 0);
    expect(Math.abs(x0 - text.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(x1 - text.right)).toBeLessThanOrEqual(1);
    expect(x1).toBeLessThan(rectOf($('#short')).x + 300);
    // rect 是字的外框：顶边是字的上沿（行盒顶边往下约 6.5% 行高，见 scanner GLYPH_TOP_INSET）
    expect(Math.abs((h?.rect.y ?? 0) - (text.top + text.height * 0.065))).toBeLessThanOrEqual(1);
    expect(h?.climbLeft).toBe(false);
    expect(h?.climbRight).toBe(false);
    const p = r.platformOf($('#para'));
    expect(p?.climbLeft).toBe(false);
    expect(p?.climbRight).toBe(false);
    expect(r.p.getSnapshot().walls.some((w) => w.platformId === p?.id)).toBe(false);
    // 正文同样不当台面，只当字让开
    expect(p?.walkableSegments).toEqual([]);
    const card = r.platformOf($('#card'));
    expect(card?.climbLeft).toBe(true);
    expect(Math.abs((card?.rect.width ?? 0) - rectOf($('#card')).width)).toBeLessThanOrEqual(0.5);
  });

  it('外层台面上沿下面几像素的子元素（标题栏里的地址框）不另算台面，离得远的照常算', async () => {
    fixture(`
      <div id="win" style="${CARD};height:260px;padding:0">
        <div id="bar" style="height:44px;background:#eee"><span id="pill" style="display:inline-block;margin:10px 0 0 60px;width:160px;height:22px;background:#fff;border:1px solid #ccc"></span></div>
        <button id="btn" style="margin:40px 20px 0;width:90px;height:40px">Go</button>
      </div>`);
    r = rig();
    await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#btn'))));
    expect(r.platformOf($('#win'))).toBeDefined();
    expect(r.p.getSnapshot().platforms.some((p) => p.id === r?.idOf($('#pill')))).toBe(false);
    // 后来才插进去的（只重扫标题栏这棵子树）也一样
    const late = document.createElement('span');
    late.id = 'late';
    late.style.cssText = 'display:inline-block;margin:10px 0 0 8px;width:40px;height:22px;background:#fff;border:1px solid #ccc';
    $('#pill').after(late);
    const far = document.createElement('div');
    far.id = 'far';
    far.style.cssText = 'margin:20px;width:120px;height:30px;background:#ddd';
    $('#btn').after(far);
    await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#far'))));
    expect(r.p.getSnapshot().platforms.some((p) => p.id === r?.idOf($('#late')) || p.id === r?.idOf($('#bar')))).toBe(false);
  });

  it('只有一道横线的条目、标了 perch=never 的插图两侧不是墙', async () => {
    fixture(`
      <ul style="list-style:none;margin:40px;padding:0;width:320px">
        <li id="row" style="border-top:1px solid #222;padding:16px 0;height:80px"><b>One</b> two three four five six seven eight nine ten eleven twelve.</li>
      </ul>
      <div id="framed" style="margin:40px;width:320px;height:80px;border:2px solid #222"></div>
      <canvas id="art" width="200" height="160" data-pawge-perch="never" style="display:block;margin:40px"></canvas>`);
    r = rig();
    // 两侧看不看得见要等画面里的边核对过才知道
    await r.until((s) => [$('#row'), $('#framed'), $('#art')].every((el) => s.platforms.some((p) => p.id === r?.idOf(el))) && r?.platformOf($('#framed'))?.climbLeft === true);
    const row = r.platformOf($('#row'));
    expect(row?.walkableSegments.length).toBe(1);
    expect(row?.climbLeft).toBe(false);
    expect(row?.climbRight).toBe(false);
    expect(r.platformOf($('#art'))?.climbLeft).toBe(false);
    expect(r.platformOf($('#framed'))?.climbLeft).toBe(true);
  });

  it('吸顶页头底下的台面：顶边被页头盖住或紧贴在它下面的那段不能站', async () => {
    fixture(`
      <header id="bar" data-pawge-avoid style="position:fixed;top:0;left:0;width:100%;height:60px;background:#fff;z-index:5"></header>
      <div style="height:200px"></div>
      <div id="card" style="${CARD};height:200px"></div>
      <div style="height:2000px"></div>`);
    r = rig();
    await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#card'))));
    await r.until(() => r?.platformOf($('#card'))?.walkableSegments.length === 1);
    // 卡片顶边滚到页头下面
    window.scrollTo(0, rectOf($('#card')).y - 30);
    const s = await r.until((x) => {
      const c = x.platforms.find((p) => p.id === r?.idOf($('#card')));
      return c !== undefined && Math.abs(c.rect.y - rectOf($('#card')).y) < 0.5;
    });
    expect(s.platforms.find((p) => p.id === r?.idOf($('#card')))?.walkableSegments).toEqual([]);
    // 两侧的墙也只从页头下面 40px 起算，爬不进页头底下
    const walls = s.walls.filter((w) => w.platformId === r?.idOf($('#card')));
    expect(walls.length).toBe(2);
    for (const w of walls) expect(w.top).toBeGreaterThanOrEqual(60 + 40 - 0.5);
    // 停稳了、重新核对过边也一样：看不见它的顶边不等于它没了，睡在上面的宠物还认得自己的床
    await r.settle(2500);
    expect(r.platformOf($('#card'))?.walkableSegments).toEqual([]);
    window.scrollTo(0, 0);
    await r.until(() => r?.platformOf($('#card'))?.walkableSegments.length === 1);
  });

  it('装着字的卡片顶边滚到了吸顶页头、底部条后面：停多久都还在快照里', async () => {
    fixture(`
      <header style="position:sticky;top:0;height:56px;background:#fff;border-bottom:1px solid #ddd;z-index:5"></header>
      <div style="position:fixed;left:0;right:0;bottom:0;height:60px;background:#fff;border-top:1px solid #ccc;z-index:6"></div>
      <div style="height:300px"></div>
      <section id="card" style="${CARD};padding:20px;height:auto"><h2>Section</h2><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor.</p></section>
      <div style="height:2000px"></div>`);
    r = rig();
    await r.until(() => r?.platformOf($('#card'))?.walkableSegments.length === 1);
    const at = rectOf($('#card')).y;
    for (const y of [30, window.innerHeight - 30]) {
      if (at - y < 0) $('#card').style.marginTop = `${String(40 + y - at)}px`; // 40 是卡片自己的外边距
      window.scrollTo(0, Math.max(0, at - y));
      await r.settle(2500);
      expect(rectOf($('#card')).y).toBeCloseTo(y, 0);
      expect(r.platformOf($('#card')), `顶边在 ${String(y)}`).toMatchObject({ walkableSegments: [] });
      expect(r.platformOf($('#card'))?.rect.y).toBeCloseTo(rectOf($('#card')).y, 0);
    }
  });

  it('声明式地标：perch、cue、ignore、no-fx', async () => {
    fixture(`
      <div id="pref" data-pawge-perch="preferred" data-pawge-cue="hello" style="${CARD}">a</div>
      <div id="never" data-pawge-perch="never" style="${CARD}">b</div>
      <div data-pawge-ignore><div id="ign" style="${CARD}">c</div></div>
      <div data-pawge-no-fx><div id="nofx" style="${CARD}">d</div></div>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 4);
    expect(r.platformOf($('#pref'))).toMatchObject({ perch: 'preferred', hostCue: 'hello' });
    expect(r.platformOf($('#never'))?.perch).toBe('never');
    expect(r.idOf($('#ign'))).toBeUndefined();
    expect(r.platformOf($('#nofx'))?.domCapabilities).toEqual({ canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null });
    expect(r.platformOf($('#pref'))?.domCapabilities.canComposite).toBe(true);
  });

  it('ignore 子树里的变更也不进感知（工具面板每次刷新都会改动内部节点）', async () => {
    fixture(`
      <div id="card" style="${CARD}">a</div>
      <aside data-pawge-ignore><section id="panel-sec"><div id="ign" style="${CARD}">c</div></section></aside>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 2);
    // 变更记录的目标落在被忽略的容器里面（不是容器本身）
    $('#ign').setAttribute('data-state', 'busy');
    const late = Object.assign(document.createElement('div'), { id: 'ign-late', textContent: 'late' });
    late.setAttribute('style', CARD);
    $('#panel-sec').append(late);
    await r.settle(300);
    expect(r.idOf($('#ign'))).toBeUndefined();
    expect(r.idOf(late)).toBeUndefined();
    expect(r.platformOf($('#card'))).toBeDefined();
  });
});

describe('台面的边要看得见（任何网站都不站在透明的盒子上）', () => {
  /** 画面里的台面都核对过边之后，某个元素能站的那几段（不在快照里、不能站都是空） */
  const segs = (id: string): ReadonlyArray<readonly [number, number]> => {
    const p = r?.platformOf($(id));
    return p && p.perch !== 'never' ? p.walkableSegments : [];
  };
  const SVG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><circle cx="100" cy="50" r="40" fill="red"/></svg>')}`;

  it('有盒子没有边的都不能站：底色和周围一样、投影全透明、描边和底色一样、渐变只染字、透明底插图', async () => {
    fixture(`
      <div id="ok" style="${CARD}">card</div>
      <div id="same" style="width:300px;height:60px;margin:20px;background:#fff">white on white</div>
      <div id="near" style="width:300px;height:60px;margin:20px;background:#fdfdfd">nearly white on white</div>
      <div id="ghost" style="width:300px;height:60px;margin:20px;box-shadow:rgba(0,0,0,0) 0 0 0 0, rgba(0,0,0,0) 0 1px 3px 0">tailwind shadow</div>
      <div id="border" style="width:300px;height:60px;margin:20px;border:1px solid #fff">white border</div>
      <h2 id="title" style="width:300px;margin:20px;background-image:linear-gradient(90deg,#f00,#00f);background-clip:text;-webkit-background-clip:text;color:transparent">Gradient</h2>
      <img id="art" width="200" height="100" src="${SVG}" />`);
    r = rig();
    await r.until(() => segs('#ok').length === 1);
    await r.settle(300);
    for (const id of ['#same', '#near', '#ghost', '#border', '#title', '#art']) expect(segs(id), id).toEqual([]);
    // 两侧也不是墙，躲在后面探头的遮挡物也不算
    const ids = ['#same', '#near', '#ghost', '#border', '#art'].map((id) => r?.idOf($(id)));
    const s = r.p.getSnapshot();
    expect(s.walls.filter((w) => ids.includes(w.platformId))).toEqual([]);
    expect(s.occluders.filter((o) => ids.includes(o.id))).toEqual([]);
    // 插图画着东西：不站，身子照样让开
    expect(r.platformOf($('#art'))?.perch).toBe('never');
  });

  describe('滚不走的整张画面（整块画布的应用）记进 backdrops：让开以后没处站时，宠物当它是背景', () => {
    const TOP = 44;
    const size = (): { w: number; h: number } => ({ w: window.innerWidth, h: window.innerHeight - TOP });
    const bar = '<div style="position:absolute;left:0;top:0;width:100%;height:44px;background:#1a73e8"></div>';
    const canvas = (id: string, x: number, y: number, w: number, h: number): string => `<canvas id="${id}" style="position:absolute;left:${String(x)}px;top:${String(y)}px;width:${String(w)}px;height:${String(h)}px;background:#eef"></canvas>`;
    const groundOf = (s: PageSnapshot): PageSnapshot['platforms'][number]['walkableSegments'] => s.platforms.find((p) => p.semantic === 'edge')?.walkableSegments ?? [];
    const box = (id: string): { x: number; y: number; width: number; height: number } => {
      const q = $(`#${id}`).getBoundingClientRect();
      return { x: q.x, y: q.y, width: q.width, height: q.height };
    };

    it('一整块、左右两块、上面一段字下面半屏的：都记下，窗口下沿也留着；平时照样让开（还在 bareText 或 perch 为 never 的台面里）', async () => {
      const { w, h } = size();
      const cases = [
        [canvas('a', 0, TOP, w, h)],
        [canvas('a', 0, TOP, w / 2, h), canvas('b', w / 2, TOP, w / 2, h)],
        [`<p style="position:absolute;left:0;top:${String(TOP)}px;margin:0;width:${String(w)}px">${'一段说明文字。'.repeat(20)}</p>`, canvas('a', 0, TOP + h * 0.45, w, h * 0.55)],
      ];
      for (const body of cases) {
        r?.dispose();
        fixture(bar + body.join(''));
        r = rig();
        const want = body.filter((q) => q.includes('<canvas')).map((_, i) => box(i === 0 ? 'a' : 'b'));
        const s = await r.until((x) => (x.backdrops?.length ?? 0) >= want.length && want.every((q) => x.backdrops?.some((b) => Math.abs(b.x - q.x) < 1 && Math.abs(b.y - q.y) < 1 && Math.abs(b.width - q.width) < 1 && Math.abs(b.height - q.height) < 1)));
        expect(groundOf(s)).toHaveLength(1);
        const same = (a: { x: number; y: number }, b: { x: number; y: number }): boolean => a.x === b.x && a.y === b.y;
        for (const b of s.backdrops ?? []) expect((s.bareText ?? []).some((q) => same(q, b)) || s.platforms.some((p) => p.perch === 'never' && same(p.rect, b))).toBe(true);
      }
    });

    it('会随页面滚走的不算：长文章里的图表，应用外壳里能滚的主内容区里的图表；窗口下沿照样在图表底下断开', async () => {
      const { w, h } = size();
      const chart = `<canvas id="a" style="display:block;width:${String(w)}px;height:${String(h * 0.55)}px"></canvas>`;
      for (const html of [
        `<div style="position:absolute;left:0;top:${String(TOP + h * 0.45)}px">${chart}<div style="height:3000px"></div></div>`,
        `<div style="position:absolute;left:0;top:${String(TOP + h * 0.45)}px;width:${String(w)}px;height:${String(h * 0.55)}px;overflow:auto">${chart}<div style="height:3000px"></div></div>`,
      ]) {
        r?.dispose();
        fixture(html);
        r = rig();
        const s = await r.until((x) => (x.bareText?.length ?? 0) > 0);
        await r.settle(300);
        expect(r.p.getSnapshot().backdrops ?? []).toEqual([]);
        expect(groundOf(s)).toEqual([]);
      }
    });

    it('外面不滚、body 当滚动区的网页（html 藏住溢出）：里面会滚走的图表也不算', async () => {
      const [html, body] = [document.documentElement, document.body];
      const was = [html.style.cssText, body.style.cssText];
      try {
        html.style.cssText = 'height:100%;overflow:hidden';
        body.style.cssText = 'margin:0;height:100%;overflow:auto';
        const { w, h } = size();
        fixture(`<canvas id="a" style="display:block;width:${String(w)}px;height:${String(h * 0.55)}px"></canvas><div style="height:3000px"></div>`);
        r = rig();
        await r.until((x) => (x.bareText?.length ?? 0) > 0);
        await r.settle(300);
        expect(r.p.getSnapshot().backdrops ?? []).toEqual([]);
      } finally {
        html.style.cssText = was[0] ?? '';
        body.style.cssText = was[1] ?? '';
      }
    });

    it('先登记时还小、应用随后才把它撑满窗口的画布：跟着量到新的大小，窗口下沿也回来', async () => {
      const { w, h } = size();
      fixture(`${bar}<canvas id="a" width="300" height="150" style="position:absolute;left:0;top:${String(TOP)}px;background:#eef"></canvas>`);
      r = rig();
      await r.until((x) => (x.backdrops?.length ?? 0) > 0);
      const el = $('#a') as HTMLCanvasElement;
      el.width = w;
      el.height = h;
      const s = await r.until((x) => x.backdrops?.some((b) => b.width >= w - 1 && b.height >= h - 1) === true);
      expect(groundOf(s)).toHaveLength(1);
    });
  });

  it('看得见的都能站：浅灰底、只有描边、只有投影、oklch 底色、带底色版块里的照片和切了圆角的封面图、不收指针事件的卡片、open shadow 里的卡片', async () => {
    const PHOTO = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="teal"/></svg>';
    fixture(`
      <div id="grey" style="width:200px;height:50px;margin:12px;background:#f3f4f6"></div>
      <div id="line" style="width:200px;height:50px;margin:12px;border:1px solid #ddd"></div>
      <div id="ring" style="width:200px;height:50px;margin:12px;box-shadow:0 0 0 1px rgba(0,0,0,.2)"></div>
      <div id="ok" style="width:200px;height:50px;margin:12px;background:oklch(0.6 0.2 250)"></div>
      <div style="background:#f3e9d2;padding:12px 0">
        <img id="photo" style="display:block;object-fit:cover;margin:12px" width="200" height="50" src='${PHOTO}' />
        <div style="width:200px;height:60px;margin:12px;overflow:hidden;border-radius:10px"><img id="cover" style="display:block" width="200" height="60" src='${PHOTO}' /></div>
      </div>
      <div id="inert" style="width:200px;height:50px;margin:12px;background:#234;pointer-events:none"></div>
      <div id="host"></div>`);
    const shadow = $('#host').attachShadow({ mode: 'open' });
    const inner = document.createElement('div');
    inner.style.cssText = 'width:200px;height:50px;margin:12px;background:#345';
    shadow.append(inner);
    r = rig();
    const all = ['#grey', '#line', '#ring', '#ok', '#photo', '#cover', '#inert'];
    await r.until(() => all.every((id) => segs(id).length === 1) && (r?.platformOf(inner)?.walkableSegments.length ?? 0) === 1);
    for (const id of all) expect(segs(id).length, id).toBe(1);
  });

  it('白页面、黑页面上的照片不知道底是不是一个颜色：没有描边、投影就不站；压暗的头图、写着白字的头图照站', async () => {
    // 网店的商品图：jpg，底和页面一样白
    const c = document.createElement('canvas');
    c.width = 300;
    c.height = 240;
    const g = c.getContext('2d');
    if (!g) throw new Error('no 2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 300, 240);
    g.fillStyle = '#c2410c';
    g.fillRect(110, 90, 80, 80);
    const SHOT = c.toDataURL('image/jpeg');
    const img = (id: string, css = ''): string => `<img id="${id}" style="display:block;object-fit:cover;margin:16px;${css}" width="300" height="60" src="${SHOT}" />`;
    const hero = (id: string, bg: string, words: string): string => `<section id="${id}" style="height:60px;margin:16px 0;background:${bg} center / cover">${words}</section>`;
    fixture(`
      <div id="ok" style="${CARD}"></div>
      ${img('bare')}${img('round', 'border-radius:12px')}
      <div style="width:300px;margin:16px"><img id="shot" style="display:block;object-fit:cover" width="300" height="60" src="${SHOT}" /><div id="caption" style="height:40px;background:#fff"></div></div>
      ${img('lined', 'border:1px solid #bbb')}
      ${hero('light', `url(${SHOT})`, '<p style="color:#222">Spring sale</p>')}
      ${hero('veiled', `linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,.5)), url(${SHOT})`, '')}
      ${hero('lettered', `url(${SHOT})`, '<h2 style="color:#fff;margin:0">Spring sale</h2>')}
      <div style="background:#000;padding:1px 0;margin-top:16px">${img('night')}</div>
      <div style="background:#d6e4f0;padding:1px 0">${img('tinted')}</div>`);
    r = rig();
    await r.until(() => ['#ok', '#lined', '#veiled', '#lettered', '#tinted'].every((id) => segs(id).length === 1));
    await r.settle(300);
    for (const id of ['#bare', '#round', '#shot', '#caption', '#light', '#night']) expect(segs(id), id).toEqual([]);
    // 照片前面照样能经过：不像插图那样当成字让开
    expect(r.platformOf($('#bare'))?.perch).toBe('normal');
  });

  it('紧挨着的同色版块之间没有边；换了颜色的才有', async () => {
    fixture(`
      <section id="a" style="height:100px;background:#eef2ff"></section>
      <section id="b" style="height:100px;background:#eef2ff"></section>
      <section id="c" style="height:100px;background:#1e293b"></section>`);
    r = rig();
    await r.until(() => segs('#c').length === 1);
    await r.settle(300);
    expect(segs('#b')).toEqual([]);
  });

  it('被浮层盖住的那一截不能站，浮层收走后又能站', async () => {
    fixture(`
      <div id="card" style="${CARD};width:600px"></div>
      <div id="sheet" style="position:fixed;left:300px;top:0;width:900px;height:300px;background:#fff"></div>`);
    r = rig();
    const right = (): number => Math.max(0, ...segs('#card').map((q) => q[1]));
    await r.until(() => segs('#card').length === 1);
    expect(right()).toBeLessThan(360);
    $('#sheet').style.display = 'none';
    await r.until(() => right() > 600);
  });

  it('透明的单选框、文件输入框、整块链接盖在上面：画在里面的描边、外面的一圈照样看得见；不透明的盖着才算挡住', async () => {
    // 单选按钮组、单选卡片、拖文件的框都这样写：真的输入框 opacity: 0 铺满整块，看见的是底下那一层
    const over = 'position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0';
    const tab = (id: string, css: string, top: string): string => `<label style="position:absolute;left:20px;top:${top};width:160px;height:44px">${css.includes('!') ? '<i style="position:absolute;inset:-4px;background:#fff;z-index:1"></i>' : ''}<input type="radio" name="t" style="${over}"><span id="${id}" style="display:block;height:44px;border-radius:8px;${css.replace('!', '')}"></span></label>`;
    fixture(`
      ${tab('inset', 'box-shadow:inset 0 0 0 1px #6b7280', '40px')}
      ${tab('ring', 'box-shadow:0 0 0 1px #6b7280', '140px')}
      ${tab('lifted', 'box-shadow:0 -3px 8px rgba(0,0,0,.45)', '240px')}
      ${tab('hidden', '!box-shadow:inset 0 0 0 1px #6b7280', '340px')}
      <div style="position:absolute;left:210px;top:40px;width:180px;height:110px"><div id="drop" style="height:100%;box-shadow:inset 0 0 0 2px #6b7280"></div><input type="file" style="${over}"></div>
      <div style="position:absolute;left:210px;top:240px;width:180px;height:110px"><div id="linked" style="height:100%;box-shadow:0 0 0 1px #6b7280"></div><a href="#x" style="position:absolute;inset:-6px"></a></div>`);
    r = rig();
    await r.settle(900);
    const wide = (id: string): number => segs(id).reduce((n, [a, b]) => n + b - a, 0);
    for (const id of ['inset', 'ring', 'lifted']) expect(wide(`#${id}`), id).toBeGreaterThan(130);
    for (const id of ['drop', 'linked']) expect(wide(`#${id}`), id).toBeGreaterThan(160);
    expect(segs('#hidden')).toEqual([]);
  });

  it('控件的底色、描边画在铺满它的 ::before / ::after 上：和画在自己身上一样能站；还没画出来的、藏在后面的、只占一条的不算', async () => {
    const at = (i: number): string => `position:absolute;left:${String(20 + (i % 2) * 195)}px;top:${String(40 + Math.floor(i / 2) * 110)}px;width:150px;height:48px;padding:0;border:0;background:none;color:#fff;z-index:0`;
    const ids = ['fill', 'ring', 'glow', 'gone', 'later', 'line', 'behind', 'own', 'block', 'slid', 'edgeOn', 'turned', 'masked'];
    const controls = ids.map((id, i) => (id === 'block' ? `<div id="block" class="p" style="${at(i)}"></div>` : id === 'ring' ? `<a id="ring" class="p" href="#x" style="${at(i)};color:#111">Docs</a>` : `<button id="${id}" class="p" style="${at(i)}${id === 'behind' ? ';z-index:auto' : ''}">Go</button>`));
    fixture(`<style>
      .p::before { content: ""; position: absolute; inset: 0; z-index: -1; border-radius: 24px; background: #0ea5e9; }
      #ring::before { background: none; border: 2px solid #0ea5e9; }
      #glow::before { background: linear-gradient(90deg, #f43f5e, #8b5cf6); inset: -2px; }
      #gone::before { opacity: 0; }
      #later::before { transform: scaleX(0); transform-origin: left; }
      #line::before { top: auto; height: 3px; }
      #own::before { background: #fff; }
      #slid { overflow: hidden; } #slid::before { translate: 0 100%; }
      #edgeOn::before { transform: rotateX(90deg); }
      #turned::before { rotate: 90deg; }
      #masked::before { -webkit-mask-image: linear-gradient(transparent, transparent); mask-image: linear-gradient(transparent, transparent); }
      </style><div style="position:absolute;inset:0;background:#fff">${controls.join('')}</div>`);
    r = rig();
    await r.settle(900);
    const wide = (id: string): number => segs(id).reduce((n, [a, b]) => n + b - a, 0);
    for (const id of ['fill', 'ring', 'glow']) {
      expect(wide(`#${id}`), id).toBeGreaterThan(90);
      expect(wide(`#${id}`), id).toBeLessThan(140); // 圆角是它的：两头的弧不站
      expect(r.platformOf($(`#${id}`)), id).toMatchObject({ semantic: 'control', framed: true, borderRadius: 24 });
    }
    for (const id of ['gone', 'later', 'line', 'behind', 'own', 'block', 'slid', 'edgeOn', 'turned', 'masked']) expect(segs(`#${id}`), id).toEqual([]);
    // 盖上去的浮层照样挡得住它
    $('#fixture').insertAdjacentHTML('beforeend', '<div id="sheet" style="position:fixed;left:0;top:0;width:95px;height:200px;background:#fff"></div>');
    await r.until(() => (segs('#fill')[0]?.[0] ?? 0) >= 90);
  });

  it('垫在按钮底下的 ::before（z-index: -1）：外面的卡片自成一层就垫在卡片的底上、看得见；不成一层的藏到卡片后面去了', async () => {
    const card = (id: string, i: number, css: string): string => `<div style="margin:10px;width:380px;height:110px;background:#fff;border:1px solid #ddd;${css}"><button id="${id}" class="b" style="margin:30px">Buy</button></div>`;
    fixture(`<style>.b { position: relative; width: 200px; height: 48px; border: 0; background: none; color: #fff } .b::before { content: ""; position: absolute; inset: 0; z-index: -1; background: #1f6feb; }</style>
      ${card('raised', 0, 'position:relative;z-index:1')}${card('apart', 1, 'isolation:isolate')}${card('hidden', 2, '')}${card('still', 3, 'z-index:1')}`);
    r = rig();
    await r.settle(900);
    for (const id of ['raised', 'apart']) expect(segs(`#${id}`).reduce((n, [a, b]) => n + b - a, 0), id).toBeGreaterThan(150);
    // 没定位的写了 z-index 也不算数
    for (const id of ['hidden', 'still']) expect(segs(`#${id}`), id).toEqual([]);
  });

  it('只有自己没画框的控件才去问 ::before / ::after 画没画底色：满页的卡片、段落不多花这一份', async () => {
    fixture(`${Array.from({ length: 60 }, () => `<section style="${CARD}"><p>words</p></section>`).join('')}<button id="b" style="width:120px;height:40px;background:#111">Go</button><button id="c" style="width:120px;height:40px;border:0;background:none">Go</button>`);
    const real = window.getComputedStyle.bind(window);
    const asked = new Map<Element, number>();
    window.getComputedStyle = (el: Element, which?: string | null): CSSStyleDeclaration => {
      if (which) asked.set(el, (asked.get(el) ?? 0) + 1);
      return real(el, which);
    };
    try {
      r = rig();
      await r.until((s) => s.platforms.length > 5);
      await r.settle(600);
    } finally {
      Reflect.deleteProperty(window, 'getComputedStyle');
      window.getComputedStyle = real;
    }
    const cards = [...document.querySelectorAll('section')].map((el) => asked.get(el) ?? 0);
    // 数字的来路是量字（styledWords），改这一条以前就有：每扫一遍一张卡片最多问四回
    expect(Math.max(...cards)).toBeLessThanOrEqual(8);
  });

  it('渐变描边（白底只铺到内边距、渐变铺到边框，边框本身透明）：看得见的一圈照站；两层都铺在里面的没有边', async () => {
    const box = 'width:300px;height:80px;margin:40px;border:3px solid transparent;border-radius:10px';
    fixture(`
      <button id="gb" style="${box};padding:0;background:linear-gradient(#fff,#fff) padding-box,linear-gradient(90deg,#f43f5e,#8b5cf6) border-box">Go</button>
      <div id="flat" style="${box};background:linear-gradient(90deg,#f43f5e,#8b5cf6) border-box;background-color:#fff"></div>
      <div id="inner" style="${box};background:linear-gradient(#fff,#fff) padding-box,linear-gradient(90deg,#f43f5e,#8b5cf6) padding-box"></div>
      <div id="pad" style="${box};background:#1f6feb;background-clip:padding-box"></div>
      <h2 id="words" style="width:300px;margin:40px;background:linear-gradient(90deg,#f00,#00f) text;color:transparent">Gradient</h2>`);
    r = rig();
    await r.until(() => segs('#gb').length === 1 && segs('#flat').length === 1);
    await r.settle(300);
    expect(r.platformOf($('#gb'))).toMatchObject({ semantic: 'control', framed: true });
    const [a, b] = segs('#gb')[0] ?? [0, 0];
    expect(b - a).toBeGreaterThan(270);
    expect(segs('#inner')).toEqual([]);
    expect(segs('#words')).toEqual([]);
  });

  describe('弹出来的东西盖住了台面的一截（covered）：说得出是盖住了、盖着它的是哪一块，不是台面没了', () => {
    type Seg = readonly [number, number];
    const holds = (list: ReadonlyArray<Seg> | undefined, x: number): boolean => list?.some(([a, b]) => a <= x && x <= b) === true;
    const under = (id: string): ReadonlyArray<Seg> | undefined => r?.platformOf($(id))?.covered?.map((c) => [c.x0, c.x1] as const);
    /** 一帧帧看到 done 为止；返回脚下 x 那一点既不能站、又没说是盖住了的帧数 */
    const watch = async (id: string, x: number, done: () => boolean): Promise<number> => {
      let gap = 0;
      for (let i = 0; i < 260 && !done(); i++) {
        await r?.settle(16);
        const p = r?.platformOf($(id));
        if (!holds(p?.walkableSegments, x) && !holds(under(id), x)) gap++;
      }
      expect(done()).toBe(true);
      return gap;
    };
    const page = `<div id="card" style="${CARD};position:absolute;left:0;top:200px;width:370px;margin:20px"></div>`;
    /** 自己画的弹窗：铺满窗口的一层，中间一块板子 */
    const modal = (mask: string, panel: string): string => `<div id="mask" style="position:fixed;inset:0;z-index:99;display:flex;align-items:center;justify-content:center;${mask}"><div id="panel" style="width:180px;height:${String(window.innerHeight - 40)}px;background:#fff;${panel}"><button style="width:100%;height:100%">ok</button></div></div>`;

    it.each([
      ['fixed 的下拉菜单', 'position:fixed;left:200px;top:60px;width:150px;height:400px;background:#fff;border:1px solid #888;z-index:50', 1],
      ['absolute 的下拉菜单，机器慢', 'position:absolute;left:200px;top:60px;width:150px;height:400px;background:#fff;border:1px solid #888;z-index:50', 4],
    ] as const)('%s：打开、收起，脚下那一点一帧都不落空；不当成能躲在后面的东西', async (_name, css, slow) => {
      fixture(page);
      r = rig(undefined, slow);
      const x = 270;
      await r.until(() => holds(segs('#card'), x), 6000);
      const before = r.p.getSnapshot().occluders.map((o) => o.id);
      $('#fixture').insertAdjacentHTML('beforeend', `<div id="menu" style="${css}"><p>one</p><p>two</p></div>`);
      expect(await watch('#card', x, () => !holds(segs('#card'), x))).toBe(0);
      await r.settle(700);
      const [lid] = r.platformOf($('#card'))?.covered ?? [];
      expect(Math.abs((lid?.x0 ?? 0) - 200)).toBeLessThanOrEqual(6);
      expect(Math.abs((lid?.x1 ?? 0) - 352)).toBeLessThanOrEqual(6);
      const box = rectOf($('#menu'));
      for (const k of ['x', 'y', 'width', 'height'] as const) expect(lid?.by[k], k).toBeCloseTo(box[k], 0);
      if (css.includes('fixed')) expect(r.p.getSnapshot().occluders.map((o) => o.id)).toEqual(before);
      expect(privacyViolations(r.p.getSnapshot())).toEqual([]);
      $('#menu').remove();
      expect(await watch('#card', x, () => holds(segs('#card'), x) && segs('#card').length === 1)).toBe(0);
      await r.settle(300);
      expect(r.platformOf($('#card'))).not.toHaveProperty('covered');
    }, 20000);

    it.each([
      ['半透明的暗幕', 'background:rgba(0,0,0,.5)'],
      ['更暗的一层，淡入', 'background:rgba(15,23,42,.7);animation:pawge-test-fade .3s'],
    ])('自己画的弹窗，%s：隔着暗幕还看得见的几截照站，只有板子后面的算盖住，关掉就回来', async (_name, mask) => {
      fixture(`<style>@keyframes pawge-test-fade { from { opacity: 0 } }</style>${page}<div id="faint" style="position:absolute;left:20px;top:420px;width:370px;height:80px;background:#f3f4f6"></div>`);
      r = rig();
      await r.until(() => segs('#card').length === 1 && segs('#faint').length === 1);
      const whole = segs('#card');
      const x = 207;
      $('#fixture').insertAdjacentHTML('beforeend', modal(mask, ''));
      let lost = 0;
      const done = (): boolean => holds(under('#card'), x) && holds(under('#faint'), x);
      for (let i = 0; i < 240 && (i < 90 || !done()); i++) {
        await r.settle(16);
        // 板子两边露着的：每一帧都站得住；板子后面的那一点，要么还没看出来，要么说得出盖住了
        if (![60, 350].every((at) => holds(segs('#card'), at) && holds(segs('#faint'), at)) || !(holds(segs('#card'), x) || holds(under('#card'), x))) lost++;
      }
      expect(done()).toBe(true);
      expect(lost).toBe(0);
      expect(holds(segs('#card'), x)).toBe(false);
      const by = r.platformOf($('#card'))?.covered?.[0]?.by;
      const panel = rectOf($('#panel'));
      for (const k of ['x', 'y', 'width', 'height'] as const) expect(by?.[k], k).toBeCloseTo(panel[k], 0);
      $('#mask').remove();
      expect(await watch('#card', x, () => holds(segs('#card'), x))).toBe(0);
      await r.until(() => JSON.stringify(segs('#card')) === JSON.stringify(whole) && under('#card') === undefined);
    }, 20000);

    it.each([
      ['不透明的（全屏菜单、看大图）', 'background:#fff'],
      ['几乎不透明的', 'background:rgba(17,24,39,.92)'],
      ['把后面糊开的毛玻璃', 'background:rgba(255,255,255,.3);backdrop-filter:blur(8px)'],
    ])('铺满窗口的一层，%s：整条都算盖住，盖着它的是整个窗口；收起来照旧', async (_name, css) => {
      fixture(page);
      r = rig();
      await r.until(() => segs('#card').length === 1);
      $('#fixture').insertAdjacentHTML('beforeend', `<div id="full" style="position:fixed;inset:0;z-index:99;${css}"></div>`);
      expect(await watch('#card', 200, () => segs('#card').length === 0)).toBe(0);
      const by = r.platformOf($('#card'))?.covered?.[0]?.by;
      const full = rectOf($('#full'));
      expect([by?.x, by?.y, by?.width, by?.height].map((v) => Math.round(v ?? -1))).toEqual([0, 0, full.width, full.height]);
      $('#full').remove();
      expect(await watch('#card', 200, () => segs('#card').length === 1)).toBe(0);
    }, 20000);

    describe('菜单、弹窗打开时，后面的网页整个点不中', () => {
      const white = '<section style="position:absolute;inset:0;background:#e8eef5"><div id="card" style="position:absolute;left:10px;top:220px;width:380px;height:120px;background:#fff"></div><button id="go" style="position:absolute;left:20px;top:500px;width:160px;height:44px;background:#111;border:0">Go</button></section>';
      const menu = '<div id="menu" style="position:absolute;left:220px;top:120px;width:120px;height:220px;background:#fff;border:1px solid #888;z-index:9;pointer-events:auto">x</div>';
      it.each([
        ['标了 inert', (on: boolean) => $('section').toggleAttribute('inert', on)],
        ['body 不收指针事件', (on: boolean) => (document.body.style.pointerEvents = on ? 'none' : '')],
      ] as const)('%s：露着的照样站，菜单盖着的说得出是盖住了，别处的按钮也还在', async (_name, lock) => {
        fixture(white);
        r = rig();
        await r.until(() => segs('#card').length === 1 && segs('#go').length === 1);
        await r.settle(300);
        try {
          lock(true);
          $('#fixture').insertAdjacentHTML('beforeend', menu);
          let lost = 0;
          for (let i = 0; i < 120; i++) {
            await r.settle(16);
            if (!holds(segs('#card'), 60) || !holds(segs('#go'), 100) || !(holds(segs('#card'), 280) || holds(under('#card'), 280))) lost++;
          }
          expect(lost).toBe(0);
          expect(holds(under('#card'), 280)).toBe(true);
        } finally {
          lock(false);
        }
        $('#menu').remove();
        expect(await watch('#card', 280, () => segs('#card').length === 1)).toBe(0);
      }, 20000);

      it('showModal() 打开的对话框：板子后面的算盖住，两边露着的照样站', async () => {
        fixture(`${white}<dialog id="d" style="position:fixed;left:107px;top:120px;width:200px;height:300px;margin:0;padding:0;border:1px solid #888">hi</dialog>`);
        r = rig();
        await r.until(() => segs('#card').length === 1);
        await r.settle(300);
        const d = $('#d') as HTMLDialogElement;
        d.showModal();
        const x = rectOf(d).x + 100;
        expect(await watch('#card', x, () => holds(under('#card'), x))).toBe(0);
        expect(holds(segs('#card'), 60)).toBe(true);
        d.close();
        expect(await watch('#card', x, () => segs('#card').length === 1)).toBe(0);
      }, 20000);
    });

    it('照片（自己没画框）让菜单盖住将近一半：露着的那一半照样站', async () => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [380, 220];
      const g = c.getContext('2d');
      if (g) g.fillStyle = '#285';
      g?.fillRect(0, 0, 380, 220);
      fixture(`<div style="position:absolute;inset:0;background:#dbe4ee"><img id="card" src="${c.toDataURL('image/jpeg')}" style="position:absolute;left:10px;top:220px;width:380px;height:220px"></div>`);
      r = rig();
      await r.until(() => segs('#card').length === 1);
      await r.settle(300);
      $('#fixture').insertAdjacentHTML('beforeend', '<div id="menu" style="position:absolute;left:190px;top:120px;width:200px;height:200px;background:#fff;border:1px solid #888;box-sizing:border-box;z-index:9">x</div>');
      let lost = 0;
      for (let i = 0; i < 120; i++) {
        await r.settle(16);
        if (!holds(segs('#card'), 60)) lost++;
      }
      expect(lost).toBe(0);
      expect(holds(under('#card'), 300)).toBe(true);
    }, 20000);

    it('菜单淡入到一半、还没变实的时候正好轮到核对：不当成没有边，等它变实了照样说得出是盖住了', async () => {
      fixture('<div style="position:absolute;inset:0;background:#f5f5f5"><div id="card" style="position:absolute;left:10px;top:220px;width:380px;height:120px;background:#fff"></div></div>');
      r = rig();
      await r.until(() => segs('#card').length === 1);
      await r.settle(1200);
      $('#fixture').insertAdjacentHTML('beforeend', '<div id="menu" style="position:absolute;left:150px;top:120px;width:150px;height:300px;background:#fff;border:1px solid #ddd;z-index:9;opacity:.42">x</div>');
      expect(await watch('#card', 225, (() => {
        let n = 0;
        return () => ++n > 60;
      })())).toBe(0);
      $('#menu').style.opacity = '1';
      expect(await watch('#card', 225, () => holds(under('#card'), 225))).toBe(0);
      $('#menu').remove();
      expect(await watch('#card', 225, () => segs('#card').length === 1)).toBe(0);
    }, 20000);

    it('鼠标一碰就整个冒出来的菜单（:hover 里写 display: block，没有过渡）：半秒内就知道盖住了', async () => {
      fixture(`<style>#menu { display: none }</style>${page}<div id="nav" style="position:absolute;left:180px;top:10px;width:120px;height:40px;background:#222"><div id="menu" style="position:absolute;left:0;top:40px;width:150px;height:300px;background:#fff;border:1px solid #888;z-index:9">x</div></div>`);
      r = rig();
      await r.until(() => segs('#card').length === 1);
      await r.settle(1200);
      const sheet = new CSSStyleSheet(); // :hover 没法在测试里装出来；样式表自己变了，和 :hover 一样没有任何变更记录
      document.adoptedStyleSheets = [sheet];
      const hover = (on: boolean): void => {
        $('#nav').dispatchEvent(new PointerEvent(on ? 'pointerover' : 'pointerout', { bubbles: true, composed: true }));
        sheet.replaceSync(on ? '#menu { display: block }' : '');
      };
      try {
        for (const on of [true, false]) {
          hover(on);
          const t0 = performance.now();
          expect(await watch('#card', 250, () => (on ? holds(under('#card'), 250) : segs('#card').length === 1))).toBe(0);
          expect(performance.now() - t0, String(on)).toBeLessThan(1500);
          await r.settle(600);
        }
      } finally {
        document.adoptedStyleSheets = [];
      }
    }, 20000);

    it('横在窗口当中的提示条、宽菜单（宽到算总盖在前面的条）：盖着的那一截也说得出来；贴着窗口上边的页头不算', async () => {
      fixture(page);
      r = rig();
      const x = 200;
      await r.until(() => holds(segs('#card'), x));
      await r.settle(300);
      const top = rectOf($('#card')).y;
      $('#fixture').insertAdjacentHTML('beforeend', `<div id="toast" style="position:fixed;left:12px;top:${String(top - 30)}px;width:380px;height:60px;background:#fff;border:1px solid #888;box-sizing:border-box;z-index:50">Saved</div>`);
      let lost = 0;
      for (let i = 0; i < 90; i++) {
        await r.settle(16);
        if (!holds(segs('#card'), x) && !holds(under('#card'), x)) lost++;
      }
      expect(lost).toBe(0);
      expect(holds(segs('#card'), x)).toBe(false);
      expect(r.platformOf($('#card'))?.covered?.[0]?.by.height).toBeCloseTo(60, 0);
      $('#toast').style.top = '0';
      $('#toast').style.height = `${String(top + 30)}px`;
      await r.until(() => under('#card') === undefined && !holds(segs('#card'), x));
    }, 20000);

    it('通宽的菜单、自己画的弹窗把上沿整个盖住：卡片还在快照里，一截能站的都没有；本来就压在底下的不冒出来', async () => {
      fixture(`${page}
        <div id="never" style="${CARD};position:absolute;left:0;top:400px;width:300px;margin:20px"></div>
        <div style="position:absolute;left:10px;top:400px;width:390px;height:240px;background:#fff"></div>`);
      r = rig();
      const x = 300;
      await r.until(() => holds(segs('#card'), x));
      await r.settle(300);
      expect(r.platformOf($('#never'))).toBeUndefined();
      $('#fixture').insertAdjacentHTML('beforeend', `<div id="mega" style="position:fixed;left:0;top:60px;width:100%;height:${String(window.innerHeight * 0.75)}px;background:#fff;border-bottom:1px solid #888;z-index:50"><p style="background:#eee">one</p></div>`);
      expect(await watch('#card', x, () => segs('#card').length === 0)).toBe(0);
      await r.settle(900);
      expect(r.platformOf($('#card'))).toMatchObject({ walkableSegments: [], climbLeft: false, climbRight: false });
      expect(holds(under('#card'), x)).toBe(true);
      expect(r.platformOf($('#card'))?.covered?.[0]?.by.height).toBeCloseTo(rectOf($('#mega')).height, 0);
      expect(r.platformOf($('#never'))).toBeUndefined();
      $('#mega').remove();
      expect(await watch('#card', x, () => segs('#card').length === 1)).toBe(0);
      // 换成套在铺满窗口的一层里的面板：盖着它的是面板，不是那一层
      $('#fixture').insertAdjacentHTML('beforeend', `<div id="mask" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:99"><div id="panel" style="width:200px;height:${String(window.innerHeight - 20)}px;background:#fff"><button style="width:100%;height:100%">ok</button></div></div>`);
      const mid = rectOf($('#panel')).x + 100;
      expect(await watch('#card', mid, () => holds(under('#card'), mid))).toBe(0);
      expect(r.platformOf($('#card'))?.covered?.[0]?.by.width).toBeCloseTo(200, 0);
      // 盖着的时候卡片真的拿走了：就是没了
      $('#card').remove();
      await r.until((s) => s.platforms.every((p) => p.covered === undefined));
    }, 20000);
  });

  it('横贯窗口底部的窄条（手机标签栏、一行高的 Cookie 条）：上沿能站，不当成角上的小挂件；圆形的聊天按钮照样让开', async () => {
    fixture(`
      <nav id="tabs" style="position:fixed;left:0;right:0;bottom:0;height:56px;background:#fff;border-top:1px solid #ccc;display:flex"><a href="#a">Home</a><a href="#b">Search</a></nav>
      <button id="chat" style="position:fixed;right:16px;bottom:80px;width:56px;height:56px;border-radius:50%;border:0;background:#4f46e5">?</button>`);
    r = rig();
    const s = await r.until(() => segs('#tabs').length === 1);
    expect(s.occluders.find((o) => o.id === r?.idOf($('#tabs')))?.alwaysFront).toBe(true);
    const zones = s.avoidZones.map((z) => z.id);
    expect(zones).toContain(r.idOf($('#chat')));
    expect(zones).not.toContain(r.idOf($('#tabs')));
  });

  it('吸在窗口底边的 sticky 条（加购条、保存条）：上沿照样能站，和 fixed 的一样；它盖住的台面不能站', async () => {
    fixture(`
      <main style="height:3000px;background:#fff"><div id="under" style="position:absolute;top:${String(window.innerHeight - 40)}px;left:40px;width:200px;height:200px;background:#ddd"></div></main>
      <div id="bar" style="position:sticky;bottom:0;height:72px;background:#111827;color:#fff">£38</div>`);
    r = rig();
    await r.until(() => segs('#bar').length === 1);
    expect(r.p.getSnapshot().occluders.find((o) => o.id === r?.idOf($('#bar')))?.alwaysFront).toBe(true);
    expect(segs('#under')).toEqual([]);
  });

  it('高一点的 Cookie 条里的按钮：不站到按钮上沿去（宠物画在条的后面，下半身会被切掉）；条的上沿照站', async () => {
    fixture(`
      <div id="bar" style="position:fixed;left:0;right:0;bottom:0;height:90px;background:#fff;border-top:1px solid #ccc">
        <button id="yes" style="position:absolute;left:162px;top:24px;width:70px;height:42px;border:0;background:#166534;color:#fff">Accept</button></div>`);
    r = rig();
    await r.until(() => segs('#bar').length === 1 && r?.platformOf($('#yes')) !== undefined);
    expect(r.platformOf($('#yes'))).toMatchObject({ perch: 'never', climbLeft: false, climbRight: false });
    // 只重扫条里面的一块时也一样
    $('#yes').textContent = 'Yes';
    $('#yes').style.width = '88px';
    await r.until(() => (r?.platformOf($('#yes'))?.rect.width ?? 0) > 80);
    expect(r.platformOf($('#yes'))).toMatchObject({ perch: 'never', climbLeft: false, climbRight: false });
  });

  it('提示淡出后还留在页面里（opacity: 0、连同里面的字）：不再挡着宠物、也不让开它；不用等页面滚动', async () => {
    const BAR = 'position:fixed;left:0;right:0;bottom:0;height:56px;background:#fff;border-top:1px solid #ccc';
    for (const how of ['transition', 'at once', 'parent'] as const) {
      fixture(`
        <div id="card" style="${CARD}"></div>
        <div id="wrap" style="${how === 'transition' ? 'transition:opacity 120ms' : ''}"><div id="bar" style="${BAR}${how === 'transition' ? ';transition:opacity 120ms' : ''}"></div></div>
        <div id="chip" style="position:fixed;left:40px;bottom:180px;width:110px;padding:12px;background:#222;color:#fff${how === 'transition' ? ';transition:opacity 120ms' : ''}">Sent</div>`);
      r?.dispose();
      r = rig();
      const chip = (): boolean => (r?.p.getSnapshot().bareText ?? []).some((q) => q.y > window.innerHeight - 260 && q.x < 200);
      await r.until((s) => segs('#card').length === 1 && s.occluders.some((o) => o.alwaysFront) && chip());
      $(how === 'parent' ? '#wrap' : '#bar').style.opacity = '0';
      $('#chip').style.opacity = '0';
      await r.until((s) => !s.occluders.some((o) => o.alwaysFront) && !chip());
      expect(r.platformOf($('#bar')), how).toBeUndefined();
      expect(r.platformOf($('#chip')), how).toBeUndefined();
      expect(segs('#card').length, how).toBe(1);
    }
  });

  it('提示淡入：动画开头它还是透明的，淡完就认得出（盖在宠物前面的条、要让开的字）', async () => {
    fixture(`
      <div id="card" style="${CARD}"></div>
      <div id="bar" style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#fff;border-top:1px solid #ccc;opacity:0;transition:opacity 300ms"><p style="margin:12px">We use cookies.</p><button>Only needed ones</button></div>
      <div id="chip" style="position:fixed;left:40px;bottom:180px;width:110px;padding:12px;background:#222;color:#fff;opacity:0;transition:opacity 300ms">Saved</div>`);
    r = rig();
    await r.until(() => segs('#card').length === 1);
    expect(r.p.getSnapshot().occluders.some((o) => o.alwaysFront)).toBe(false);
    $('#bar').style.opacity = '1';
    $('#chip').style.opacity = '1';
    await r.until((s) => s.occluders.some((o) => o.alwaysFront) && (s.bareText ?? []).some((q) => q.y > window.innerHeight - 260 && q.x < 200));
  });

  it('按比例缩进框里的图片：框的上沿是空的，不能站', async () => {
    const WIDE = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="teal"/></svg>';
    fixture(`<div id="ok" style="${CARD}"></div><img id="fit" style="object-fit:contain;border-radius:4px" width="200" height="200" src='${WIDE}' />`);
    r = rig();
    await r.until(() => segs('#ok').length === 1);
    await r.settle(300);
    expect(segs('#fit')).toEqual([]);
  });

  it('一道分隔线（1px 的 <hr>、细色条）也是看得见的边，能站；短的不算', async () => {
    fixture(`
      <hr id="hr" style="width:400px;margin:40px" />
      <div id="bar" style="width:300px;height:2px;margin:40px;background:#888"></div>
      <div id="dash" style="width:30px;height:2px;margin:40px;background:#888"></div>
      <div id="blank" style="width:300px;height:2px;margin:40px;background:#fff"></div>`);
    r = rig();
    await r.until(() => segs('#hr').length === 1 && segs('#bar').length === 1);
    expect(segs('#dash')).toEqual([]);
    expect(segs('#blank')).toEqual([]);
  });

  it('内联 SVG：画着满幅底的能站，四周透明的不能', async () => {
    fixture(`
      <svg id="full" width="240" height="90" style="display:block;margin:20px"><rect width="240" height="90" fill="#0b1020"/></svg>
      <svg id="round" width="240" height="90" style="display:block;margin:20px"><circle cx="120" cy="50" r="30" fill="#0b1020"/></svg>`);
    r = rig();
    await r.until(() => segs('#full').length === 1);
    expect(segs('#round')).toEqual([]);
  });

  it('圆形照片：顶上那一小段弧能站，百分比圆角按元素自己的大小算', async () => {
    const PHOTO = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="teal"/></svg>';
    fixture(`<div style="background:#f3e9d2;padding:40px"><img id="face" style="display:block;border-radius:50%" width="160" height="160" src='${PHOTO}' /></div>`);
    r = rig();
    await r.until(() => segs('#face').length === 1);
    const left = $('#face').getBoundingClientRect().left;
    const [a, b] = segs('#face')[0] ?? [0, 0];
    expect(a - left).toBeGreaterThan(20);
    expect((a + b) / 2 - left).toBeCloseTo(80, 0);
  });

  it('只有图标的按钮、链接也要让开：没有字、当不了台面，也记进 bareText', async () => {
    const ICON = '<svg width="20" height="20" viewBox="0 0 20 20"><circle cx="9" cy="9" r="6" fill="none" stroke="#111"/></svg>';
    fixture(`
      <a id="search" href="#s" style="display:inline-block;width:32px;height:32px;margin:40px">${ICON}</a>
      <button id="fold" style="width:40px;height:40px;border:0;border-radius:50%;background:#ccd"></button>
      <a id="empty" href="#e" style="display:inline-block;width:32px;height:32px"></a>`);
    r = rig();
    const at = (id: string): boolean => {
      const q = $(id).getBoundingClientRect();
      return (r?.p.getSnapshot().bareText ?? []).some((t) => Math.abs(t.x - q.x) < 1 && Math.abs(t.y - q.y) < 1);
    };
    await r.until(() => at('#search') && at('#fold'));
    expect(at('#empty')).toBe(false);
  });

  it('安装命令后面的复制按钮（只画了图标）：那段字只量了字，按钮也要记', async () => {
    const ICON = '<svg width="14" height="14" viewBox="0 0 20 20"><circle cx="9" cy="9" r="6" fill="none" stroke="#111"/></svg>';
    fixture(`<p id="cmd" style="width:320px;margin:60px 40px;font:16px/24px monospace;border:1px solid #ccc;padding:10px">pip install requests <button id="copy" style="width:30px;height:24px;padding:0;border:0;background:none">${ICON}</button></p>`);
    r = rig();
    await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#cmd'))));
    const b = $('#copy').getBoundingClientRect();
    await r.until((s) => (s.bareText ?? []).some((q) => q.x <= b.x + 1 && q.y <= b.y + 1 && q.x + q.width >= b.right - 1 && q.y + q.height >= b.bottom - 1));
  });

  it('一段里并排放着的按钮和链接（<p><a>安装</a> <a>看文档</a></p>）：有底色的按钮整个都记，不光它的字；没有底色的链接照旧只记字', async () => {
    fixture(`<p id="go" style="margin:200px 40px 60px;font:16px/22px sans-serif"><a id="btn" href="#i" style="display:inline-flex;padding:14px 30px;border-radius:99px;background:#111;color:#fff">Install it now</a> <a id="link" href="#d" style="display:inline-block;margin-left:24px;padding:14px 30px">Read the docs</a></p>`);
    r = rig();
    const holds = (s: PageSnapshot, id: string): boolean => {
      const b = $(id).getBoundingClientRect();
      return (s.bareText ?? []).some((q) => q.x <= b.x + 1 && q.y <= b.y + 1 && q.x + q.width >= b.right - 1 && q.y + q.height >= b.bottom - 1);
    };
    const snap = await r.until((s) => holds(s, '#btn'));
    expect(holds(snap, '#link')).toBe(false);
  });

  it('放大镜照得出放大的字（magnify）：带复制按钮的代码块、太长太碎的都行；底下是渐变的也行；整块搬得动的、竖排的、里面有输入框的不标', async () => {
    const tokens = Array.from({ length: 60 }, (_, i) => `<span>f${String(i)}();</span>`).join(' ');
    fixture(`<div style="background:#fff">
      <pre id="copy" style="width:400px;margin:20px;font:16px/24px monospace">npm install\nnpm start<button style="float:right">Copy</button></pre>
      <pre id="many" style="width:400px;margin:20px;font:16px/24px monospace;white-space:pre-wrap">${tokens}</pre>
      <pre id="field" style="width:400px;margin:20px;font:16px/24px monospace"><input type="checkbox">npm install\nnpm start</pre>
      <p id="plain" style="width:400px;margin:20px;font:16px/24px sans-serif">A few words that anyone could pick up and carry away with them.</p>
      <pre id="down" style="width:200px;height:200px;margin:20px;writing-mode:vertical-rl;font:16px/24px monospace">npm install\nnpm start<button>Copy</button></pre></div>
      <div style="background:linear-gradient(red, blue)"><pre id="pic" style="width:400px;margin:20px;font:16px/24px monospace">npm install\nnpm start<button style="float:right">Copy</button></pre></div>`);
    r = rig();
    const caps = (sel: string): PageSnapshot['platforms'][number]['domCapabilities'] | undefined => r?.platformOf($(sel))?.domCapabilities;
    await r.until(() => ['#copy', '#many', '#field', '#plain', '#pic'].every((sel) => caps(sel) !== undefined));
    expect(caps('#copy')).toMatchObject({ liftRegion: null, magnify: true });
    expect(caps('#many')).toMatchObject({ liftRegion: null, magnify: true });
    expect(caps('#plain')?.liftRegion).not.toBeNull();
    expect(caps('#plain')?.magnify).toBeUndefined();
    expect(caps('#field')?.magnify).toBeUndefined(); // 沙箱不碰里面有输入框的
    expect(caps('#pic')).toMatchObject({ liftRegion: null, magnify: true }); // 镜片自己垫一层玻璃，不靠底色
    expect(caps('#down')?.magnify).toBeUndefined();
  });

  it('勾选框、单选、滑杆、开关：多小都要让开（盖住就点不着），藏起来的不算', async () => {
    fixture(`
      <div style="width:300px;overflow:auto"><table><tr><td style="padding:12px 16px"><input id="tick" type="checkbox"></td><td>#2041</td></tr></table></div>
      <div><input id="pick" type="radio"><input id="slide" type="range"><span id="switch" role="switch" style="display:inline-block;width:30px;height:16px;border-radius:9px;background:#ccc"></span></div>
      <input id="gone" type="checkbox" style="opacity:0;position:absolute;top:300px;left:40px">`);
    r = rig();
    const over = (sel: string): boolean => {
      const b = $(sel).getBoundingClientRect();
      return (r?.p.getSnapshot().bareText ?? []).some((q) => q.x <= b.x + 1 && q.y <= b.y + 1 && q.x + q.width >= b.right - 1 && q.y + q.height >= b.bottom - 1);
    };
    await r.until(() => over('#tick') && over('#pick') && over('#slide') && over('#switch'));
    expect(over('#gone')).toBe(false);
  });

  it('画出来的控件：真正的勾选框藏着，旁边一小块颜色、一个开关，或者标签上画的空格子；小色块自己能点的也算。表演不拿它当一段字', async () => {
    fixture(`
      <style>
        #fixture label input { position: absolute; opacity: 0; width: 0; height: 0; }
        #fixture .dot { display: block; width: 34px; height: 34px; border-radius: 50%; }
        #fixture #custom { position: relative; margin-left: 40px; font: 16px/24px sans-serif; }
        #fixture #custom::before { content: ''; position: absolute; left: -24px; top: 4px; width: 16px; height: 16px; box-sizing: border-box; border: 1px solid #888; }
      </style>
      <label><input type="radio" name="c"><span id="swatch" class="dot" style="background:#7a2e2e"></span></label>
      <label style="position:relative;display:inline-block;width:52px;height:30px"><input type="checkbox"><span id="toggle" style="position:absolute;inset:0;background:#ccc;border-radius:30px"></span></label>
      <div><input id="t" type="checkbox" style="display:none"><label id="own" for="t" style="display:block;width:48px;height:24px;border-radius:12px;background:#2196f3"></label></div>
      <label id="custom"><input type="checkbox">Remember me</label>
      <div id="click" class="dot" style="background:#246;cursor:pointer"></div>
      <div id="deco" class="dot" style="width:60px;height:60px;background:#246"></div>
      <a href="#p" style="display:block;width:300px;height:60px;padding:30px;border:1px solid #888"><span id="inside" class="dot" style="width:60px;height:60px;background:#d9b44a"></span></a>`);
    r = rig();
    const over = (b: { left: number; top: number; right: number; bottom: number }): boolean => (r?.p.getSnapshot().bareText ?? []).some((q) => q.x <= b.left + 1 && q.y <= b.top + 1 && q.x + q.width >= b.right - 1 && q.y + q.height >= b.bottom - 1);
    const of = (sel: string): boolean => over($(sel).getBoundingClientRect());
    await r.until(() => of('#swatch') && of('#toggle') && of('#own') && of('#click'));
    const c = $('#custom').getBoundingClientRect();
    expect(over({ left: c.left - 24, top: c.top + 4, right: c.left - 8, bottom: c.top + 20 })).toBe(true);
    expect(of('#deco')).toBe(false);
    expect(of('#inside')).toBe(false);
    expect(r.platformOf($('#toggle'))?.semantic ?? 'control').toBe('control');
  });

  it('手机上把表格一格排成一行（td::before 写栏目名）：浮在左边的、弹性排版推到两头的、右对齐另起一行的都算字；中间空着的不算', async () => {
    const cells = (id: string): string => `<div id="${id}" class="cell" data-title="Total including tax">12.00</div>`;
    fixture(`
      <style>
        #fixture .cell { width: 340px; margin: 0 0 20px; padding: 9px 12px; border-top: 1px solid #ccc; font: 16px/24px sans-serif; text-align: right; box-sizing: border-box; }
        #fixture .cell::before { content: attr(data-title) ': '; font-weight: 700; }
        #fixture #float::before { float: left; }
        #fixture #flex { display: flex; justify-content: space-between; }
        #fixture #block::before { display: block; }
      </style>${cells('float')}${cells('flex')}${cells('block')}`);
    r = rig();
    const at = (id: string, dx: number, dy = 21): boolean => {
      const c = $(id).getBoundingClientRect();
      const [x, y] = [dx < 0 ? c.right + dx : c.left + dx, c.top + dy];
      return (r?.p.getSnapshot().bareText ?? []).some((q) => q.x < x && q.x + q.width > x && q.y < y && q.y + q.height > y);
    };
    await r.until(() => at('#float', 40) && at('#flex', 40) && at('#block', -120));
    for (const id of ['#float', '#flex']) {
      expect(at(id, 120)).toBe(true);
      expect(at(id, -30)).toBe(true);
      expect(at(id, 230)).toBe(false);
    }
    expect(at('#block', -30, 45)).toBe(true);
    expect(at('#block', 40)).toBe(false);
  });

  it('分栏排版的文章：一段接到下一栏，两栏里的字各算各的；夹在栏里的卡片不算“在这段字里面”，站它上面不压着接下来的那几行', async () => {
    const words = 'The council agreed on a new plan for the river path after two years of talks with residents. '.repeat(6);
    fixture(`
      <article style="columns:2 180px;column-gap:20px;width:380px;font:14px/20px sans-serif">
        <p id="p" style="margin:0">${words}</p><div id="box" style="border:1px solid #333;padding:16px;margin:8px 0;break-inside:avoid">Good to know</div><p style="margin:0">${words}</p><p style="margin:0">${words}</p>
      </article>`);
    // 让第一段断在两栏之间
    const p = $('#p');
    $('article').setAttribute('style', `${$('article').getAttribute('style') ?? ''};height:${String(Math.round(p.getBoundingClientRect().height * 0.7 / 20) * 20)}px`);
    expect(p.getClientRects().length).toBe(2);
    r = rig();
    const s = await r.until((x) => x.platforms.some((q) => q.id === r?.idOf($('#box'))) && x.platforms.some((q) => q.id === r?.idOf(p)));
    const [one, two] = [...p.getClientRects()];
    const lines = s.platforms.find((q) => q.id === r?.idOf(p))?.lines ?? [];
    // 每一块字只在一栏里
    for (const l of lines) expect(l.x >= (two?.x ?? 0) - 1 || l.x + l.width <= (one?.right ?? 0) + 1).toBe(true);
    const box = $('#box').getBoundingClientRect();
    const above = lines.filter((l) => l.x >= (two?.x ?? 0) - 1);
    expect(above.length).toBeGreaterThan(0);
    expect(Math.max(...above.map((l) => l.y + l.height))).toBeLessThanOrEqual(box.top + 1);
  });

  it('分栏排版的长文章：这一段从很下面（好几屏以外）的栏底接到眼前的栏顶，眼前的几行照样算字', async () => {
    const down = Math.round(window.innerHeight * 1.8);
    fixture(`
      <article style="columns:2 180px;column-gap:20px;width:380px;height:${String(down + 60)}px;column-fill:auto;font:14px/20px sans-serif">
        <div style="height:${String(down)}px"></div>
        <p id="p" style="margin:0">${'The council agreed on a new plan for the river path after two years of talks with residents. '.repeat(3)}</p>
        <div id="box" style="border:1px solid #333;padding:16px;margin:8px 0;break-inside:avoid">Good to know</div>
      </article>`);
    const parts = [...$('#p').getClientRects()];
    expect(parts.length).toBe(2);
    expect(parts[0]?.top).toBeGreaterThan(window.innerHeight * 1.5);
    r = rig();
    await r.until((x) => x.platforms.some((q) => q.id === r?.idOf($('#box')) && q.walkableSegments.length > 0));
    await r.settle(300);
    const lines = r.platformOf($('#p'))?.lines ?? [];
    expect(lines.some((l) => l.y < 40 && l.x >= (parts[1]?.x ?? 0) - 1)).toBe(true);
  });

  it('没有字的小图案：对比表里的勾和叉（SVG、小图片、CSS 底图、图标字体、样式表拼的）、状态圆点都让开；格子空着的地方不算', async () => {
    const PIC = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Cpath d='M3 11l5 5 9-12' stroke='green' fill='none'/%3E%3C/svg%3E";
    fixture(`
      <style>
        #fixture td { padding: 18px 40px; border-bottom: 1px solid #ddd; text-align: center; }
        #fixture .fa::before { content: '\\2713'; } #fixture .fa { font: 20px sans-serif; }
        #fixture .drawn::before { content: ''; display: inline-block; width: 9px; height: 17px; border: solid #16a34a; border-width: 0 3px 3px 0; transform: rotate(45deg); }
        #fixture .bg { display: inline-block; width: 20px; height: 20px; background: url("${PIC}"); }
        #fixture .dot { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: #f59e0b; }
      </style>
      <table style="border-collapse:collapse"><tr>
        <td id="svg"><svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 11l5 5 9-12" stroke="green" fill="none"/></svg></td>
        <td id="img"><img src="${PIC}" width="20" height="20"></td>
        <td id="bg"><span class="bg"></span></td>
        <td id="font"><i class="fa"></i></td>
      </tr><tr><td id="drawn" class="drawn"></td><td id="dot"><i class="dot"></i></td><td></td><td></td></tr></table>`);
    r = rig();
    const at = (id: string, dx = 0): boolean => {
      const c = $(id).getBoundingClientRect();
      const [x, y] = [c.x + c.width / 2 + dx, c.y + c.height / 2];
      return (r?.p.getSnapshot().bareText ?? []).some((q) => q.x < x && q.x + q.width > x && q.y < y && q.y + q.height > y);
    };
    const ids = ['#svg', '#img', '#bg', '#font', '#drawn', '#dot'];
    await r.until(() => ids.every((id) => at(id)));
    for (const id of ids) expect(at(id, 30)).toBe(false);
  });

  it('浏览器自带的播放器：声音的整条、视频最下面的控制条都让开；没有控制条的视频不算', async () => {
    fixture(`
      <audio id="sound" controls style="display:block;width:300px;height:54px;margin:20px"></audio>
      <video id="film" controls style="display:block;width:300px;height:170px;margin:20px"></video>
      <video id="mute" style="display:block;width:300px;height:170px;margin:20px"></video>`);
    r = rig();
    const at = (id: string, up: number): boolean => {
      const c = $(id).getBoundingClientRect();
      return (r?.p.getSnapshot().bareText ?? []).some((q) => q.x <= c.x + 1 && q.x + q.width >= c.right - 1 && q.y < c.bottom - up && q.y + q.height > c.bottom - up);
    };
    await r.until(() => at('#sound', 27) && at('#film', 20));
    $('#film').style.height = '200px'; // 重量一次也还是只有那一条
    await r.settle(400);
    expect(at('#film', 20)).toBe(true);
    expect(at('#film', 120)).toBe(false);
    expect(at('#mute', 20)).toBe(false);
  });

  it('标志链接里图标和站名并排（各是一个元素）：图标也要让开，不只是站名那几个字；链接外面大一点的装饰插图不算', async () => {
    const icon = (px: number): string => `<svg width="${String(px)}" height="${String(px)}" viewBox="0 0 20 20"><circle cx="9" cy="9" r="6" fill="#d33"/></svg>`;
    fixture(`
      <a id="logo" href="/" style="display:flex;align-items:center;width:200px;height:32px;margin:40px">${icon(32)}<span style="font:20px sans-serif">RubyGems</span></a>
      <div id="deco" style="width:200px;height:56px;margin:40px">${icon(56)}</div>`);
    r = rig();
    const over = (id: string): boolean => {
      const q = $(`${id} svg`).getBoundingClientRect();
      return (r?.p.getSnapshot().bareText ?? []).some((t) => t.x < q.x + 16 && t.x + t.width > q.x + 16 && t.y < q.y + 16 && t.y + t.height > q.y + 16);
    };
    await r.until(() => over('#logo'));
    expect(over('#deco')).toBe(false);
  });

  it('图标上带角标数字、没有底色的 role="button"：整个图标都让开，不只是角标那几个字', async () => {
    const ICON = '<svg width="20" height="20" viewBox="0 0 20 20"><circle cx="9" cy="9" r="6" fill="none" stroke="#111"/></svg>';
    fixture(`
      <ul style="display:flex;gap:20px;margin:40px;height:70px;list-style:none;padding:0">
        <li><a id="bell" href="#b" style="display:flex;align-items:center;width:44px;height:70px;position:relative">${ICON}<span style="position:absolute;left:26px;top:20px;font:10px monospace">3+</span></a></li>
        <div><a id="me" href="#m" role="button" style="display:flex;align-items:center;width:56px;height:70px"><span style="display:none">Me</span>${ICON}</a></div>
        <li id="word" style="width:70px;font:14px monospace">Docs</li>
      </ul>`);
    r = rig();
    /** 按钮下半截（角标和字都不在那儿）算不算有东西 */
    const low = (id: string): boolean => {
      const q = $(id).getBoundingClientRect();
      const [x, y] = [q.x + q.width / 2, q.bottom - 14];
      return (r?.p.getSnapshot().bareText ?? []).some((t) => t.x < x && t.x + t.width > x && t.y < y && t.y + t.height > y);
    };
    await r.until(() => low('#bell') && low('#me'));
    // 只有字的一项还是只算字的那一块
    expect(low('#word')).toBe(false);
  });

  it('站点点了名的小图案（画出来的光标）：认得它、不站上去；没点名的不登记，大的外壳点了名也不算', async () => {
    fixture(`
      <span id="bug" style="position:absolute;left:60px;top:60px;width:52px;height:52px"><svg width="20" height="28"><path d="M2 2 L2 22 L17 15 Z"/></svg></span>
      <div id="shell" style="width:600px;height:300px;margin-top:140px"><div style="${CARD}">card</div></div>`);
    r = rig();
    await r.settle(300);
    expect(r.platformOf($('#bug'))).toBeUndefined();
    r.p.registerDynamicElement($('#bug'));
    r.p.registerDynamicElement($('#shell'));
    await r.settle(100);
    expect(r.platformOf($('#bug'))?.perch).toBe('never');
    expect(r.platformOf($('#shell'))).toBeUndefined();
  });

  it('段落的末行比上面短：分成两块报，末行后面的空白不算字；一样长的、只有一行的不分', async () => {
    fixture(`
      <p id="short" style="margin:40px;width:300px;font:16px/24px monospace">aaaaaaaaaa bbbbbbbbbb cccccccccc dddddddddd eeeeeeeeee ff</p>
      <p id="one" style="margin:40px;width:300px;font:16px/24px monospace">aaaaaaaaaa</p>
      <div style="height:900px"></div>`);
    r = rig();
    await r.until(() => (r?.platformOf($('#short'))?.lines?.length ?? 0) === 2);
    const p = r.platformOf($('#short'));
    const [main, last] = p?.lines ?? [];
    if (!p || !main || !last) throw new Error('no lines');
    expect(last.width).toBeLessThan(main.width - 24);
    expect(last.y).toBeCloseTo(main.y + main.height, 0);
    expect(last.y + last.height).toBeCloseTo(p.rect.y + p.rect.height, 0);
    expect(r.platformOf($('#one'))?.lines).toBeUndefined();
  });

  it('一行字两头各有一点、中间空着一大截（标题和行尾的 “#”、菜名和价钱）：两头各算一块，当中的窗口下沿照样能站', async () => {
    const vh = document.documentElement.clientHeight;
    fixture(`
      <h2 id="head" style="position:absolute;margin:0;left:40px;width:340px;top:${String(vh - 40)}px;font:20px/28px sans-serif">Path<span><a href="#x" style="float:right">#</a></span></h2>
      <p id="price" style="position:absolute;margin:0;left:40px;top:40px;width:340px;font:16px/24px monospace">A long name for a dish on the menu that wraps<span style="float:right">$9</span> twice</p>
      <p id="near" style="position:absolute;margin:0;left:40px;top:180px;font:16px/24px monospace">two<span style="margin-left:60px">words</span></p>`);
    r = rig();
    await r.until(() => (r?.platformOf($('#head'))?.lines?.length ?? 0) === 2);
    const p = r.platformOf($('#head'));
    const [name, mark] = p?.lines ?? [];
    if (!p || !name || !mark) throw new Error('no lines');
    // 外框还是整行，字只有两头
    expect(p.rect.width).toBeGreaterThan(330);
    expect(name.x).toBeCloseTo(40, 0);
    expect(name.width).toBeLessThan(80);
    expect(mark.x + mark.width).toBeCloseTo(380, 0);
    expect(mark.width).toBeLessThan(30);
    const floor = (await r.settle(200)).platforms.find((q) => q.semantic === 'edge')?.walkableSegments ?? [];
    expect(floor.some(([a, b]) => a < 140 && b > 340 && b < 380), JSON.stringify(floor)).toBe(true);
    // 一行里挨得近的不拆
    expect(r.platformOf($('#near'))?.lines).toBeUndefined();
    // 折成几行的：只有空着一大截的那一行拆开
    const price = r.platformOf($('#price'))?.lines ?? [];
    expect(price.some((l) => l.x + l.width > 375 && l.width < 30), JSON.stringify(price)).toBe(true);
    expect(price.some((l) => l.width > 200)).toBe(true);
  });

  it('快照说得出哪块有外框、哪块只是字：横贯整个窗口的色块两侧爬不了，也算有外框', async () => {
    fixture(`<section id="band" style="height:120px;background:#1e293b"></section><p id="words" style="margin:40px">Plain words with no box around them.</p>`);
    r = rig();
    await r.until(() => segs('#band').length === 1 && r?.platformOf($('#words')) !== undefined);
    expect(r.platformOf($('#band'))?.framed).toBe(true);
    expect(r.platformOf($('#words'))?.framed).toBe(false);
  });

  it('卡片顶上只有一条高光（内阴影）、整个被提示条盖着：看不见，不能站；提示条收走后照站', async () => {
    fixture(`
      <div id="shiny" style="position:absolute;left:100px;top:200px;width:500px;height:200px;box-shadow:rgba(0,0,0,0.6) 0 1px 0 0 inset"></div>
      <div id="notice" style="position:fixed;left:60px;top:120px;width:600px;height:320px;background:#202020;color:#fff"></div>`);
    r = rig();
    await r.settle(700);
    expect(segs('#shiny')).toEqual([]);
    $('#notice').remove();
    await r.until(() => segs('#shiny').length === 1);
  });

  it('别的卡片盖住的那一截边不能站：看得见的一截刚好到卡片边上为止，窄窄一块盖在当中也断开', async () => {
    // 浅色的大版块，几张卡片压在它的下沿和下面一段之间（很多网站的首屏都这样）
    fixture(`
      <div style="width:400px;position:relative">
        <header id="hero" style="height:240px;background:#dde8f2"></header>
        <div id="dark" style="position:absolute;left:70px;top:190px;width:130px;height:120px;background:#000"></div>
        <div id="slim" style="position:absolute;left:270px;top:200px;width:60px;height:90px;background:#444"></div>
        <section style="height:300px"></section>
      </div>`);
    r = rig();
    const foot = () => r?.p.getSnapshot().platforms.find((p) => p.id === `${String(r?.idOf($('#hero')))}:foot`)?.walkableSegments ?? [];
    await r.until(() => foot().length >= 3);
    await r.settle(200);
    const left = rectOf($('#hero')).x;
    const at = foot().map(([a, b]) => [Math.round(a - left), Math.round(b - left)]);
    expect(at).toHaveLength(3);
    const near = (got: number | undefined, want: number): void => {
      expect(Math.abs((got ?? NaN) - want), `${String(got)} ~ ${String(want)}`).toBeLessThanOrEqual(5);
    };
    near(at[0]?.[0], 0);
    near(at[0]?.[1], 70);
    near(at[1]?.[0], 200);
    near(at[1]?.[1], 270);
    near(at[2]?.[0], 330);
    near(at[2]?.[1], 400);
    // 看得见的一截不伸进卡片里
    expect(at[0]?.[1]).toBeLessThanOrEqual(70);
    expect(at[1]?.[0]).toBeGreaterThanOrEqual(200);
    // 卡片挪走了，那一截照样能站
    $('#dark').remove();
    await r.until(() => foot().length === 2);
  });

  it('一头和上面那块同色：那一截不能站，只站颜色分得开的那一截', async () => {
    // 深色标签栏下面，左边接着同色的侧栏，右边才是另一种颜色的画面
    fixture(`<div style="height:60px"></div><div style="width:400px">
      <div style="height:40px;background:#141414"></div>
      <div id="stage" style="height:200px;background:linear-gradient(#531d3b,#531d3b);position:relative"><div style="position:absolute;left:0;top:0;width:44px;height:200px;background:#141414"></div></div></div>`);
    r = rig();
    await r.until(() => segs('#stage').length === 1);
    await r.settle(200);
    const [a, b] = segs('#stage')[0] ?? [0, 0];
    const left = rectOf($('#stage')).x;
    expect(a - left).toBeGreaterThanOrEqual(44);
    expect(a - left).toBeLessThanOrEqual(49);
    expect(b - left).toBeCloseTo(400, 0);
  });

  it('被蒙版淡掉的上沿、被滤镜变透明的框都看不见，不能站；蒙版只淡掉别处的照站', async () => {
    const box = 'width:340px;height:100px;margin:0 0 40px 40px;background:#2a7;';
    fixture(`<div style="height:30px"></div>
      <div id="faded" style="${box}-webkit-mask-image:linear-gradient(transparent 60%,#000 60%);mask-image:linear-gradient(transparent 60%,#000 60%)"></div>
      <div id="filtered" style="${box}filter:opacity(0)"></div>
      <div id="badge" style="${box}-webkit-mask-image:radial-gradient(#000 40%,transparent);mask-image:radial-gradient(#000 40%,transparent)"></div>
      <div id="foot" style="${box}-webkit-mask-image:linear-gradient(#000 60%,transparent);mask-image:linear-gradient(#000 60%,transparent)"></div>
      <div id="belt" style="width:340px;margin-left:40px;-webkit-mask-image:linear-gradient(to right,transparent,#000 20%,#000 80%,transparent);mask-image:linear-gradient(to right,transparent,#000 20%,#000 80%,transparent)"><div id="card" style="height:80px;background:#c40"></div></div>`);
    r = rig();
    await r.until(() => segs('#foot').length === 1 && segs('#card').length === 1);
    await r.settle(300);
    expect(segs('#faded')).toEqual([]);
    expect(segs('#filtered')).toEqual([]);
    expect(segs('#badge')).toEqual([]);
    // 两头淡出的传送带：中间照站
    const [a, b] = segs('#card')[0] ?? [0, 0];
    expect(b - a).toBeGreaterThan(200);
  });

  it('用投影描的一圈边（0 0 0 2px）和框里同一个颜色：照样站得上；罩住整个窗口的投影、和页面同色的一圈不算', async () => {
    fixture(`<div style="height:20px"></div>
      <div id="ring" style="${CARD};border:0;background:#1b1916;box-shadow:0 0 0 2px #1b1916"></div>
      <div id="glow" style="${CARD};margin-top:60px;border:0;background:#1b1916 radial-gradient(60% 46% at 50% 66%,rgba(255,255,255,.1),transparent 70%);box-shadow:0 0 0 1.5px #16130f,6px 6px 0 1.5px #16130f"></div>
      <div id="ghost" style="${CARD};margin-top:60px;border:0;background:#fff;box-shadow:0 0 0 2px #fff"></div>`);
    r = rig();
    await r.settle(500);
    const wide = (id: string): number => (r?.p.getSnapshot().platforms.find((q) => q.id === r?.idOf($(id)))?.walkableSegments ?? []).reduce((n, [a, b]) => n + b - a, 0);
    expect(wide('#ring')).toBeGreaterThan(100);
    expect(wide('#glow')).toBeGreaterThan(100);
    expect(wide('#ghost')).toBe(0);
  });

  it('光晕（放射渐变、虚化的色块）到边上已经淡没了：四条边都不能站、不能爬；画到边上的渐变照站看得见的那一截', async () => {
    const box = 'width:340px;height:240px;margin:0 0 60px 30px;';
    const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 240"><ellipse cx="170" cy="180" rx="90" ry="40" fill="#fc0"/></svg>')}`;
    fixture(`<div style="height:20px"></div>
      <div id="glow" style="${box}background:radial-gradient(circle,rgba(90,80,250,.45),transparent 70%)"></div>
      <div id="blob" style="${box}border-radius:50%;background:#7c5cff;filter:blur(60px);opacity:.6"></div>
      <div id="wrap" style="${box}"><div id="inner" style="height:100%;background:#7c5cff;filter:blur(40px)"></div></div>
      <div id="half" style="${box}background:radial-gradient(ellipse at bottom,rgba(20,140,255,.6),transparent 65%)"></div>
      <div id="spots" style="${box}background:url('${svg}') center/cover"></div>
      <div id="beam" style="${box}background:linear-gradient(90deg,transparent 25%,rgba(30,120,255,.6),transparent 75%)"></div>
      <div id="slant" style="${box}background:linear-gradient(135deg,#345,#89a)"></div>
      <div id="last" style="${CARD}"></div>`);
    r = rig();
    const look = async (id: string): Promise<{ top: number; foot: number; climb: boolean }> => {
      $(id).scrollIntoView({ block: 'center' });
      await r?.settle(500);
      const own = String(r?.idOf($(id)) ?? '?');
      const ps = r?.p.getSnapshot().platforms ?? [];
      const wide = (key: string): number => (ps.find((q) => q.id === key)?.walkableSegments ?? []).reduce((n, [a, b]) => n + b - a, 0);
      const top = ps.find((q) => q.id === own);
      return { top: wide(own), foot: wide(`${own}:foot`), climb: top?.climbLeft === true || top?.climbRight === true };
    };
    const none = { top: 0, foot: 0, climb: false };
    for (const id of ['#glow', '#blob', '#wrap', '#inner', '#spots']) expect(await look(id), id).toEqual(none);
    const half = await look('#half');
    expect(half).toMatchObject({ top: 0, climb: false });
    const beam = await look('#beam');
    expect(beam.top).toBeGreaterThan(100);
    expect(beam.top).toBeLessThan(200);
    expect(beam.climb).toBe(false);
    expect((await look('#slant')).top).toBeGreaterThan(300);
  });

  it('贴着外层上沿的标志图：不另算台面，但记成要让开的字；照片不记。两头是圆的长条没有直边，不能爬', async () => {
    const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="60"><circle cx="40" cy="30" r="20"/></svg>')}`;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [180, 60];
    canvas.getContext('2d')?.fillRect(0, 0, 180, 60);
    const jpg = canvas.toDataURL('image/jpeg');
    fixture(`
      <div style="${CARD}height:200px"><div style="height:8px"></div><img id="logo" src="${svg}" style="display:block"></div>
      <div style="${CARD}height:200px;margin-top:20px"><div style="height:8px"></div><img id="photo" src="${jpg}" style="display:block"></div>
      <div id="pill" style="${CARD}height:44px;border-radius:999px;margin-top:20px"></div>
      <div id="card" style="${CARD}height:44px;border-radius:8px;margin-top:20px"></div>`);
    await Promise.all([$('#logo'), $('#photo')].map((i) => (i as HTMLImageElement).decode()));
    r = rig();
    const s = await r.until((x) => (x.bareText?.length ?? 0) >= 1 && x.platforms.some((p) => p.id === r?.idOf($('#card')) && p.climbLeft));
    expect(s.bareText?.map((t) => Math.round(t.y))).toEqual([Math.round(rectOf($('#logo')).y)]);
    expect(s.platforms.find((p) => p.id === r?.idOf($('#pill')))).toMatchObject({ climbLeft: false, climbRight: false });
  });

  it('大版块的下沿也是台面：下面一段没有自己的框、还隔着空白也照样认；淡进页面的、下面紧接着另一块的不重复算；小卡片没有', async () => {
    const block = 'width:380px;height:240px;';
    fixture(`
      <header id="hero" style="${block}background:#345;margin-bottom:48px"></header><section style="height:60px"></section>
      <header id="fade" style="${block}background:linear-gradient(to bottom, #345, #fff)"></header><section style="height:60px"></section>
      <header id="one" style="${block}background:#345"></header><section id="two" style="${block}background:#cde"></section>
      <div id="card" style="${CARD}"></div>`);
    r = rig();
    const foot = (id: string) => r?.p.getSnapshot().platforms.find((p) => p.id === `${String(r?.idOf($(id)))}:foot`);
    const check = async (id: string, want: number): Promise<void> => {
      $(id).scrollIntoView({ block: 'center' });
      await r?.until(() => segs(id).length === 1);
      await r?.settle(300);
      expect(foot(id)?.walkableSegments.length ?? 0, id).toBe(want);
    };
    await check('#hero', 1);
    expect(foot('#hero')?.rect.y).toBeCloseTo(rectOf($('#hero')).y + 240, 0);
    expect(foot('#hero')).toMatchObject({ framed: true, climbLeft: false, climbRight: false });
    await check('#fade', 0);
    await check('#one', 0);
    await check('#two', 1);
    await check('#card', 0);
  });

  it('只在底下画了一道线的行（手机上的表格、列表、带下划线的标题）：那道线是台面；画着整个框的格子、太窄的、看不出颜色的不算', async () => {
    const row = 'display:block;width:350px;height:148px;';
    fixture(`
      <table style="display:block"><tbody style="display:block">
        <tr id="one" style="${row}border-bottom:1px solid #e6e2db"><td>scale</td></tr>
        <tr id="two" style="${row}border-bottom:1px solid #e6e2db"><td>zIndex</td></tr>
        <tr id="faint" style="${row}border-bottom:1px solid #f4f4f4"><td>shadow</td></tr>
        <tr id="none" style="${row}"><td>nonce</td></tr>
      </tbody></table>
      <div id="tab" style="width:80px;height:40px;border-bottom:2px solid #333">Tab</div>
      <div id="card" style="${CARD}"></div>`);
    r = rig();
    const foot = (id: string) => r?.p.getSnapshot().platforms.find((p) => p.id === `${String(r?.idOf($(id)))}:foot`);
    await r.until(() => (foot('#one')?.walkableSegments.length ?? 0) === 1 && (foot('#two')?.walkableSegments.length ?? 0) === 1);
    expect(foot('#one')?.rect.y).toBeCloseTo(rectOf($('#one')).y + rectOf($('#one')).height, 0);
    expect(foot('#one')?.rect.width).toBeCloseTo(350, 0);
    expect(foot('#one')).toMatchObject({ framed: true, climbLeft: false, climbRight: false });
    for (const id of ['#faint', '#none', '#tab', '#card']) {
      $(id).scrollIntoView({ block: 'center' });
      await r.settle(500);
      expect(foot(id)?.walkableSegments.length ?? 0, id).toBe(0);
    }
  });

  it('底色很浅的代码框（白底上的 #f6f8fa）能站，外面那层画底色的也一样；同样浅的空版块看不出边，不站', async () => {
    const box = 'width:320px;height:120px;margin:40px;background:#f6f8fa;';
    fixture(`<pre id="pre" style="${box}">const a = 1;</pre><div id="wrap" style="${box}"><pre style="margin:0;padding:16px">const b = 2;</pre></div><div id="plain" style="${box}"></div>`);
    r = rig();
    await r.until(() => segs('#pre').length === 1 && segs('#wrap').length === 1);
    await r.settle(300);
    expect(segs('#plain')).toEqual([]);
  });

  it('文字块中间夹着一道分隔线（<pre> 里的文件列表）：线上下的字分开量，线上没有字的那头不算压着字', async () => {
    const rows = Array.from({ length: 90 }, (_, i) => `<a href="#${String(i)}">dir-${String(i)}/</a>      2026-05-02 01:00    -\n`).join('');
    fixture(`<pre id="list" style="width:380px;margin:40px 0;font:14px/20px monospace"><pre style="margin:0"><a href="#n">Name</a>      <a href="#m">Last</a><hr id="rule" style="margin:4px 0">${rows}</pre></pre>`);
    r = rig();
    await r.until(() => (r?.platformOf($('#list'))?.lines?.length ?? 0) >= 2 && r?.platformOf($('#rule')) !== undefined);
    const rule = rectOf($('#rule'));
    const lines = r.platformOf($('#list'))?.lines ?? [];
    const head = lines.filter((q) => q.y + q.height <= rule.y + 2);
    expect(head.length).toBe(1);
    expect(head[0]?.width).toBeLessThan(300);
    // 没有哪一块横跨那道线
    expect(lines.some((q) => q.y < rule.y - 2 && q.y + q.height > rule.y + 4)).toBe(false);
  });

  it('列表里一层层套着列表：每一条各记各的字，外层不把里面几层合成整栏宽的一块', async () => {
    const nest = (depth: number): string => `<ul>${Array.from({ length: depth === 5 ? 80 : 3 }, (_, i) => `<li><a href="#x">item ${String(depth)} ${String(i)}</a>${depth < 5 && i === 0 ? nest(depth + 1) : ''}</li>`).join('')}</ul>`;
    fixture(`<div style="width:380px;font:16px/24px sans-serif">${nest(1)}</div>`);
    r = rig();
    await r.until((x) => x.platforms.filter((q) => q.framed === false).length > 8);
    const snap = await r.settle(400);
    const words = snap.platforms.filter((q) => q.framed === false).flatMap((q) => q.lines ?? [q.rect]);
    expect(Math.max(...words.map((q) => q.x + q.width))).toBeLessThan(330);
    // 最里面那几条没漏掉
    const [first, second] = document.querySelectorAll('ul ul ul ul ul li');
    for (const box of [first?.getBoundingClientRect(), second?.getBoundingClientRect()]) expect(box && [...words, ...(snap.bareText ?? [])].some((q) => q.y < box.bottom && q.y + q.height > box.top && q.x < box.left + 40)).toBe(true);
  });

  it('有外框的代码块：字只算到写着的地方（lines），四周的留白、短的末行后面不算；台面还是整个框', async () => {
    fixture(`<pre id="code" style="width:320px;margin:40px;padding:20px;background:#111;color:#fff;font:14px/20px monospace;box-sizing:border-box">const pawge = create({ pets });
go();</pre>`);
    r = rig();
    await r.until(() => segs('#code').length === 1);
    const box = rectOf($('#code'));
    const lines = r.platformOf($('#code'))?.lines ?? [];
    expect(lines.length).toBe(2);
    for (const t of lines) {
      expect(t.x).toBeGreaterThanOrEqual(box.x + 19);
      expect(t.y).toBeGreaterThanOrEqual(box.y + 19);
      expect(t.y + t.height).toBeLessThanOrEqual(box.y + box.height - 19);
    }
    expect(lines[1]?.width).toBeLessThan(60);
    expect(r.platformOf($('#code'))?.rect.width).toBeCloseTo(box.width, 0);
  });

  it('不是段落标签的大标题、标题下面的价钱、浮在页面上的提示里的字：都算字，身子让开', async () => {
    fixture(`
      <div id="hero" style="position:absolute;left:40px;top:40px;width:420px;font:700 60px/64px sans-serif">Big words on two lines</div>
      <div id="card" style="position:absolute;left:40px;top:190px;width:200px;padding:20px 0;border:1px solid #999;text-align:center"><h5 style="margin:0 0 30px">Fancy item</h5>$40.00 to $80.00</div>
      <div id="notice" style="position:fixed;left:40px;bottom:0;width:80%;height:60vh;background:#fff;border:1px solid #333"><div id="said" style="font:16px/20px sans-serif;height:140px">We keep a few cookies.</div></div>`);
    r = rig();
    const covered = (el: Element): boolean => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const q = [...range.getClientRects()].at(-1);
      if (!q) return false;
      const x = (q.left + q.right) / 2;
      const y = (q.top + q.bottom) / 2;
      return (r?.p.getSnapshot().bareText ?? []).some((t) => x > t.x && x < t.x + t.width && y > t.y && y < t.y + t.height);
    };
    await r.until(() => covered($('#hero')) && covered($('#card')) && covered($('#said')));
  });

  it('html、body 写死一屏高、内容长得多：滚下去好几屏，页面上的东西照样认得', async () => {
    fixture(`<div id="screen" style="height:100vh"><div style="height:3000px"></div><div id="deep" style="${CARD}">card</div><p id="words">Words far down the page.</p></div>`);
    const spacer = document.createElement('div');
    spacer.style.height = '2600px';
    document.body.append(spacer);
    r = rig();
    try {
      window.scrollTo(0, 2900);
      await r.until(() => segs('#deep').length === 1 && r?.platformOf($('#words')) !== undefined);
    } finally {
      window.scrollTo(0, 0);
      spacer.remove();
    }
  });

  it('刚打开、一下跳到好几屏以外：没认全的时候说得出（stillReading）；说认全了，那边的东西就已经在快照里、站得上', async () => {
    fixture(`<div style="${CARD}">top</div><div style="height:4000px"></div><div id="there" style="${CARD}">there</div><div style="height:1200px"></div>`);
    try {
      r = rig();
      expect(r.p.beginFrame(performance.now()).signals.stillReading, '刚打开').toBe(true);
      await r.until((s) => s.signals.stillReading === false);
      expect(r.platformOf($('#there'))).toBeUndefined();
      window.scrollTo(0, $('#there').offsetTop - 200);
      let early = 0;
      let known = 0;
      await r.until((s) => {
        if (s.signals.msSinceScroll > 5000) return false;
        const ready = segs('#there').length > 0;
        if (s.signals.stillReading === false && !ready) early++;
        return ready && ++known > 5;
      });
      expect(early, '还没认出来就说认全了').toBe(0);
    } finally {
      window.scrollTo(0, 0);
    }
  });

  it('画面里新冒出一大批卡片：边还没核对出来、还站不上去的那几帧，说得出还没认全', async () => {
    fixture(`<div style="${CARD}">top</div><div id="grid" style="display:flex;flex-wrap:wrap;gap:6px"></div>`);
    r = rig();
    await r.until((s) => s.signals.stillReading === false);
    $('#grid').innerHTML = Array.from({ length: 80 }, () => `<div class="new" style="width:60px;height:40px;background:#fff;border:1px solid #888">x</div>`).join('');
    const cards = [...document.querySelectorAll('.new')].filter((c) => c.getBoundingClientRect().bottom < window.innerHeight);
    expect(cards.length).toBeGreaterThan(20);
    let silent = 0;
    let waiting = 0;
    await r.until((s) => {
      const known = cards.flatMap((c) => r?.platformOf(c) ?? []);
      if (known.some((p) => p.walkableSegments.length === 0)) {
        waiting++;
        if (s.signals.stillReading !== true) silent++;
      }
      return known.length === cards.length && s.signals.stillReading === false;
    }, 8000);
    expect(silent).toBe(0);
    expect(waiting).toBeGreaterThan(0);
  });

  it.each([
    ['机器快，一片时间就看得完一轮', 1],
    ['机器慢，一轮要分好几片看', 12],
  ])('页面自己一直在变（每帧改一百来个元素，每次都要整页重看），%s：看过一遍就算认全了，不会一直说没认全；滚到别处也一样', async (_, speed) => {
    fixture(`<div style="${CARD}">card</div>${Array.from({ length: 100 }, (_, i) => `<i id="cell${String(i)}">0</i>`).join('')}<div style="height:3000px"></div><div id="far" style="${CARD}">far</div><div style="height:3000px"></div>`);
    // 不让它当成变更风暴：那样会停下来不看，测不到一直在重看的时候
    r = rig({ stormRecordsPerSec: 1e9 }, speed);
    const cells = Array.from({ length: 100 }, (_, i) => $(`#cell${String(i)}`));
    let on = true;
    const tick = (): void => {
      if (!on) return;
      for (const c of cells) c.classList.toggle('x');
      requestAnimationFrame(tick);
    };
    tick();
    const steady = async (): Promise<void> => {
      await r?.until((s) => s.signals.stillReading === false, 8000);
      let still = 0;
      let frames = 0;
      await r?.until((s) => {
        if (s.signals.stillReading === true) still++;
        return ++frames > 60;
      }, 8000);
      expect(still).toBe(0);
    };
    try {
      await steady();
      window.scrollTo(0, $('#far').getBoundingClientRect().top + window.scrollY - 200);
      await r.until(() => r?.platformOf($('#far')) !== undefined, 8000);
      await steady();
    } finally {
      on = false;
      window.scrollTo(0, 0);
    }
  }, 40_000);

  it('弹窗挂在页面末尾一个很小的空壳里：不因为空壳在画面外就漏掉它', async () => {
    fixture(`
      <div style="height:4000px"></div>
      <div style="position:relative;height:0"><div id="shell" style="position:absolute;width:30px;height:30px"><div id="modal" style="position:fixed;inset:0;display:flex;align-items:flex-end"><div id="box" style="width:600px;height:240px;background:#fff;border:1px solid #333"><p id="said">We keep a few cookies.</p></div></div></div></div>`);
    r = rig();
    await r.until(() => segs('#box').length === 1 && r?.platformOf($('#said')) !== undefined);
  });

  it('底部的条、悬浮按钮套在没有高度的空壳里、或者夹在远处的页脚里：照样认得出（手机标签栏、加购条、一行高的 Cookie 条）', async () => {
    const TABS = '<nav id="tabs" style="position:fixed;left:0;right:0;bottom:0;height:46px;background:#fff;border-top:1px solid #ccc;display:flex;justify-content:space-around"><a href="#a">Home</a><a href="#b">Saved</a></nav>';
    const PILL = '<button id="pill" style="position:fixed;left:50%;transform:translateX(-50%);bottom:12px;height:46px;width:160px;border:0;border-radius:999px;background:#111;color:#fff">Book a kayak</button>';
    const shells: ReadonlyArray<readonly [string, (inner: string) => string]> = [
      ['没有高度', (x) => `<div>${x}</div>`],
      ['宽高都是零', (x) => `<div style="position:absolute;width:0;height:0">${x}</div>`],
      ['行内的自定义元素', (x) => `<site-bar>${x}</site-bar>`],
      ['两层', (x) => `<div><div style="position:relative;width:0;height:0">${x}</div></div>`],
      ['远处的页脚', (x) => `<footer style="height:200px"><p>Footer</p>${x}</footer>`],
    ];
    for (const [name, shell] of shells) {
      fixture(`<div style="height:4000px"></div>${shell(TABS)}`);
      r?.dispose();
      r = rig();
      const s = await r.until(() => segs('#tabs').length === 1);
      expect(s.occluders.find((o) => o.id === r?.idOf($('#tabs')))?.alwaysFront, name).toBe(true);
      fixture(`<div style="height:4000px"></div>${shell(PILL)}`);
      r.dispose();
      r = rig();
      await r.until((x) => x.avoidZones.some((z) => z.id === r?.idOf($('#pill'))));
    }
    // 藏起来的壳不算
    fixture(`<div style="height:4000px"></div><div id="card" style="position:absolute;top:200px;left:20px;width:200px;height:80px;background:#ddd"></div><div style="display:none">${TABS}</div>`);
    r?.dispose();
    r = rig();
    await r.until(() => segs('#card').length === 1);
    expect(r.platformOf($('#tabs'))).toBeUndefined();
  });

  it('页面点名要宠物站的（data-pawge-perch="preferred"）照站', async () => {
    fixture(`<div id="stage" data-pawge-perch="preferred" style="width:300px;height:60px;margin:40px"></div>`);
    r = rig();
    await r.until(() => segs('#stage').length === 1);
  });
});

describe('浏览器能力基线（蓝图 11.5）', () => {
  it('没有 WAAPI composite: add 时不报 T1 / T1.5 能力（技能直接按 T0 规划）', async () => {
    const real = window.KeyframeEffect;
    // 旧引擎忽略未知的 composite 选项：读回来不是 'add'
    window.KeyframeEffect = function KeyframeEffect() {
      return { composite: 'replace' };
    } as unknown as typeof KeyframeEffect;
    try {
      fixture(`<div id="card" style="${CARD}">card</div>`);
      r = rig();
      await r.until((x) => x.platforms.length >= 2);
      expect(r.platformOf($('#card'))?.domCapabilities).toMatchObject({ canComposite: false, canClip: false });
    } finally {
      window.KeyframeEffect = real;
    }
  });
});

describe('回避区与敏感分级（蓝图 4.1 第 3、4 条）', () => {
  it('密码、支付自动填充、验证码、敏感容器、普通输入、悬浮挂件', async () => {
    fixture(`
      <input id="pw" type="password" />
      <input id="cc" autocomplete="cc-number" />
      <form><input id="otp" inputmode="numeric" name="otp-code" /></form>
      <div id="sens" data-pawge-sensitive style="width:200px;height:50px"><input id="inner" /></div>
      <input id="plain" />
      <textarea id="ta"></textarea>
      <div id="widget" style="position:fixed;right:16px;bottom:16px;width:56px;height:56px;border-radius:28px;background:#36f"></div>`);
    r = rig();
    const s = await r.until((x) => x.avoidZones.length >= 8);
    const reason = (id: string) => s.avoidZones.find((z) => z.id === r?.idOf($(id)))?.reason;
    expect(reason('#pw')).toBe('sensitiveInput');
    expect(reason('#cc')).toBe('sensitiveInput');
    expect(reason('#otp')).toBe('sensitiveInput');
    expect(reason('#sens')).toBe('sensitiveInput');
    expect(reason('#inner')).toBe('sensitiveInput');
    expect(reason('#plain')).toBe('input');
    expect(reason('#ta')).toBe('input');
    expect(reason('#widget')).toBe('floatingWidget');
    expect(r.platformOf($('#widget'))).toBeUndefined();
  });

  it('贴着底角、比里面的按钮大得多的透明框（聊天插件的 iframe）：让开角上那一块，不是整个框', async () => {
    const frame = 'position:fixed;bottom:0;width:380px;height:520px;border:0';
    fixture(`
      <iframe id="right" title="Chat" style="${frame};right:0"></iframe>
      <x-chat id="left" style="${frame};display:block;width:300px;left:0;bottom:10px"></x-chat>
      <iframe id="drawn" title="Player" style="${frame};right:0;background:#123"></iframe>
      <iframe id="high" title="Banner" style="${frame};right:0;bottom:auto;top:0;height:300px"></iframe>`);
    r = rig();
    const s = await r.until((x) => x.avoidZones.length >= 2);
    const zone = (id: string) => s.avoidZones.find((z) => z.id === r?.idOf($(id)));
    const { innerWidth: w, innerHeight: h } = window;
    expect(zone('#right')).toMatchObject({ reason: 'floatingWidget', rect: { x: w - 100, y: h - 100, width: 100, height: 100 } });
    expect(zone('#left')).toMatchObject({ reason: 'floatingWidget', rect: { x: 0, y: h - 110, width: 100, height: 100 } });
    expect(zone('#drawn')).toBeUndefined();
    expect(zone('#high')).toBeUndefined();
  });

  it('留白区 [data-pawge-avoid]：整块成为 keepClear 回避区，里面的元素不作平台，字不另外记，只留下访客放得上去的按钮', async () => {
    fixture(`
      <div id="card" style="${CARD}">a</div>
      <section id="keep" data-pawge-avoid style="width:400px;height:200px"><h2 id="kh">Big title</h2><button id="kb" style="width:100px;height:30px">b</button></section>`);
    r = rig();
    const s = await r.until((x) => x.avoidZones.some((z) => z.reason === 'keepClear') && x.platforms.length >= 2);
    const zone = s.avoidZones.find((z) => z.id === r?.idOf($('#keep')));
    expect(zone?.reason).toBe('keepClear');
    const real = rectOf($('#keep'));
    expect(Math.abs((zone?.rect.width ?? 0) - real.width)).toBeLessThanOrEqual(0.5);
    expect(r.platformOf($('#keep'))).toBeUndefined();
    await r.until((x) => x.ledges?.some((q) => q.id === r?.idOf($('#kb'))) === true);
    $('#kb').className = 'busy';
    await r.settle(300);
    expect(r.idOf($('#kh'))).toBeUndefined();
    expect(r.platformOf($('#kb'))).toBeUndefined();
    const now = r.p.getSnapshot();
    expect(now.avoidZones.map((z) => z.reason)).toEqual(['keepClear']);
    expect((now.bareText ?? []).filter((t) => t.y >= real.y && t.y < real.y + real.height)).toEqual([]);
    expect(r.platformOf($('#card'))).toBeDefined();
  });

  it('元素刚加上 [data-pawge-avoid]：里面原来的台面马上撤掉，不等下一整轮扫描', async () => {
    fixture(`<section id="keep" style="width:420px;padding:20px"><div id="inner" style="${CARD}">a</div></section>`);
    r = rig();
    await r.until((x) => x.platforms.some((p) => p.id === r?.idOf($('#inner'))));
    const innerId = r.idOf($('#inner'));
    $('#keep').setAttribute('data-pawge-avoid', '');
    const s = await r.until((x) => x.avoidZones.some((z) => z.reason === 'keepClear'), 1000);
    expect(s.platforms.some((p) => p.id === innerId)).toBe(false);
    expect(r.platformOf($('#inner'))).toBeUndefined();
  });

  it('视口底边地面在伸到底边的留白区下面断开，碎段不要；离底边远的留白区不影响地面', () => {
    const vp = { width: 1440, height: 900 };
    const zone = (x: number, y: number, w: number, h: number, reason: 'keepClear' | 'sensitiveInput' = 'keepClear') => ({ rect: { x, y, width: w, height: h }, reason });
    // 两张卡片占满中间：两边 160px 的页边还站得下，卡片之间 20px 的缝不算
    expect(groundSegments(vp, [zone(160, 500, 550, 600), zone(730, 500, 550, 600)])).toEqual([[0, 160], [1280, 1440]]);
    // 页边只有 100px：贴着卡片，不留地面
    expect(groundSegments(vp, [zone(100, 500, 610, 600), zone(730, 500, 610, 600)])).toEqual([]);
    // 卡片底边离视口底边还有一截（宠物站着碰不到）：地面整条都在
    expect(groundSegments(vp, [zone(100, 200, 1240, 500)])).toEqual([[0, 1440]]);
    // 只有留白区会断开地面，别的回避区不会
    expect(groundSegments(vp, [zone(100, 500, 1240, 600, 'sensitiveInput')])).toEqual([[0, 1440]]);
  });

  it('视口底边那一截有字、标题、按钮时地面在它们下面断开：宠物沿底边走不会压在内容前面', () => {
    const vp = { width: 1440, height: 900 };
    const r = (x: number, y: number, w: number, h: number) => ({ x, y, width: w, height: h });
    // 底边上方 40px 处一行标题：标题下面没有地面，两边空白里还有
    expect(groundSegments(vp, [], [r(200, 820, 600, 40)])).toEqual([[0, 200], [800, 1440]]);
    // 字离底边一个身高以上：不影响
    expect(groundSegments(vp, [], [r(200, 600, 600, 40)])).toEqual([[0, 1440]]);
    // 刚从底边露出几像素、还看不出是什么字：不为它断开
    expect(groundSegments(vp, [], [r(200, 893, 600, 40)])).toEqual([[0, 1440]]);
    // 整屏宽的段落压着底边：一段地面都不剩
    expect(groundSegments(vp, [], [r(20, 700, 1400, 260)])).toEqual([]);
    // 看得见的窗口在布局视口里平移了：按它的底边算
    expect(groundSegments({ x: 0, y: 300, width: 1440, height: 600 }, [], [r(200, 820, 600, 40), r(900, 400, 300, 40)])).toEqual([[0, 200], [800, 1440]]);
  });

  it('聚焦的交互控件在交互期间归 activeControl', async () => {
    fixture(`<button id="b" style="width:100px;height:30px">b</button>`);
    r = rig();
    await r.settle(100);
    $('#b').focus();
    const s = await r.until((x) => x.avoidZones.some((z) => z.reason === 'activeControl'));
    expect(s.avoidZones.find((z) => z.reason === 'activeControl')?.id).toBe(r.idOf($('#b')));
  });

  it('focusedAvoidZoneId 指向焦点所在的输入类回避区（含敏感容器内的输入框与 shadow 内输入框）', async () => {
    fixture(`
      <input id="pw" type="password" style="width:200px;height:30px" />
      <input id="q" type="search" style="width:200px;height:30px" />
      <div id="host"></div>`);
    const root = $('#host').attachShadow({ mode: 'open' });
    const inner = document.createElement('input');
    inner.style.cssText = 'width:200px;height:30px';
    root.append(inner);
    r = rig();
    await r.until((x) => x.avoidZones.length >= 3);
    expect(r.p.getSnapshot().signals.focusedAvoidZoneId).toBeNull();
    $('#pw').focus();
    let s = await r.until((x) => x.signals.focusedAvoidZoneId !== null);
    expect(s.signals.focusedAvoidZoneId).toBe(r.idOf($('#pw')));
    expect(s.avoidZones.find((z) => z.id === s.signals.focusedAvoidZoneId)?.reason).toBe('sensitiveInput');
    $('#q').focus();
    s = await r.until((x) => x.signals.focusedAvoidZoneId === r?.idOf($('#q')));
    expect(s.avoidZones.find((z) => z.id === s.signals.focusedAvoidZoneId)?.reason).toBe('input');
    inner.focus();
    s = await r.until((x) => x.signals.focusedAvoidZoneId === r?.idOf(inner));
    $('#q').blur();
    inner.blur();
    s = await r.until((x) => x.signals.focusedAvoidZoneId === null);
    expect(s.signals.focusedAvoidZoneId).toBeNull();
  });
});

describe('复杂拓扑（蓝图 4.2）', () => {
  it('嵌套滚动：滚内层与外层后几何误差 ≤ 0.5px，被裁掉的平台可站立段归零', async () => {
    fixture(`
      <div id="outer" style="height:300px;width:500px;overflow:auto;border:1px solid #000">
        <div style="height:80px"></div>
        <div id="inner" style="height:200px;width:420px;overflow:auto;border:1px solid #888">
          <div style="height:30px"></div>
          <div id="c1" style="${CARD}">one</div>
          <div id="c2" style="${CARD}">two</div>
          <div style="height:600px"></div>
        </div>
        <div style="height:800px"></div>
      </div>
      <div style="height:2000px"></div>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 3 && s.scrollContainers.length >= 2);
    const check = async (): Promise<void> => {
      const s = await r?.settle(60);
      for (const id of ['#c1', '#c2']) {
        const p = s?.platforms.find((x) => x.id === r?.idOf($(id)));
        const real = rectOf($(id));
        const clip = rectOf($('#inner'));
        const outerClip = rectOf($('#outer'));
        const visibleTop = Math.max(real.y, clip.y + 1, outerClip.y + 1);
        const visibleBottom = Math.min(real.y + real.height, clip.y + clip.height - 1, outerClip.y + outerClip.height - 1);
        if (visibleBottom - visibleTop > 2) {
          expect(p, `${id} 应可见`).toBeDefined();
          expect(Math.abs((p?.rect.y ?? 0) - visibleTop)).toBeLessThanOrEqual(1.5);
        }
        const topVisible = real.y >= Math.max(clip.y, outerClip.y) && real.y <= Math.min(clip.y + clip.height, outerClip.y + outerClip.height);
        if (!topVisible && p) expect(p.walkableSegments, `${id} 顶边被裁掉时不可站立`).toEqual([]);
      }
    };
    await check();
    $('#inner').scrollTop = 90;
    await check();
    $('#outer').scrollTop = 60;
    await check();
    window.scrollTo(0, 40);
    await check();
    $('#inner').scrollTop = 0;
    await check();
  });

  it('换了一页内容、滚动位置同时归零：已经拿走的那块不跟着滚，不往下一跳几百像素', async () => {
    const list = (id: string): string => `<div id="${id}">${Array.from({ length: 12 }, (_, i) => `<div class="m" style="width:260px;height:60px;margin:0 0 90px;background:#fff;border:1px solid #ccc">${String(i)}</div>`).join('')}</div>`;
    for (const inner of [true, false]) {
      fixture(inner ? `<div id="pane" style="height:420px;overflow:auto">${list('one')}</div>` : `<div id="pane">${list('one')}</div>`);
      const scroll = (top: number): void => (inner ? ($('#pane').scrollTop = top, undefined) : window.scrollTo(0, top));
      r = rig();
      await r.until((s) => s.platforms.length >= 4);
      scroll(450);
      await r.settle(300);
      const on = $('#one .m:nth-child(5)');
      const id = r.idOf(on);
      const y = rectOf(on).y;
      expect(Math.abs((r.platformOf(on)?.rect.y ?? 0) - y)).toBeLessThan(1);
      $('#pane').innerHTML = list('two');
      scroll(0);
      for (let i = 0; i < 6; i++) {
        await new Promise((done) => requestAnimationFrame(done));
        const p = r.p.beginFrame(performance.now()).platforms.find((q) => q.id === id);
        if (p && !on.isConnected) expect(Math.abs(p.rect.y - y), inner ? '内层滚动区' : '整页').toBeLessThan(1);
      }
      r.dispose();
      cleanup();
    }
  });

  it('sticky：随父平移与触顶吸附两态都与真实几何一致', async () => {
    fixture(`
      <div id="sc" style="height:300px;width:500px;overflow:auto">
        <div style="height:100px"></div>
        <section style="height:500px">
          <div id="st" style="position:sticky;top:0;height:40px;background:#eee;width:480px"></div>
          <div id="card" style="${CARD}">c</div>
        </section>
        <div style="height:800px"></div>
      </div>`);
    r = rig();
    await r.until((s) => s.occluders.length + s.platforms.length >= 3);
    for (const top of [0, 50, 160, 400, 700]) {
      $('#sc').scrollTop = top;
      await r.settle(60);
      const e = r.p.getSnapshot().occluders.find((o) => o.id === r?.idOf($('#st'))) ?? r.platformOf($('#st'));
      const real = rectOf($('#st'));
      const clip = rectOf($('#sc'));
      if (real.y + real.height > clip.y && real.y < clip.y + clip.height) {
        expect(e, `scrollTop=${String(top)}`).toBeDefined();
        expect(Math.abs((e?.rect.y ?? 0) - Math.max(real.y, clip.y))).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('缩放过的滚动区（zoom、transform: scale）：滚一下，记着的位置和看见的一致，裁剪框也按看见的大小', async () => {
    for (const css of ['zoom:0.75', 'transform:scale(0.75);transform-origin:0 0']) {
      fixture(`<div style="${css}"><div id="sc" style="height:300px;width:340px;overflow:auto"><div style="height:150px"></div><div id="card" style="${CARD}">c</div><div style="height:900px"></div></div></div>`);
      r = rig();
      await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#card'))));
      for (const top of [40, 100, 150]) {
        $('#sc').scrollTop = top;
        await r.settle(60);
        const real = rectOf($('#card'));
        expect(Math.abs((r.platformOf($('#card'))?.rect.y ?? -1) - real.y), `${css} ${String(top)}`).toBeLessThan(0.75);
      }
      const clip = r.p.getSnapshot().scrollContainers[0]?.clipRect;
      expect(clip?.height).toBeCloseTo(225, 0);
      r.dispose();
    }
  });

  it('滚动发现：从未测过的远处元素与输入框，滚到附近后被登记（窗口与内层滚动容器）', async () => {
    fixture(`
      <div style="height:${String(window.innerHeight * 4)}px"></div>
      <div id="far-card" style="${CARD}">far</div>
      <input id="far-input" type="password" />
      <div id="inner-sc" style="height:200px;width:500px;overflow:auto">
        <div style="height:${String(window.innerHeight * 3)}px"></div>
        <div id="deep-card" style="${CARD}">deep</div>
      </div>
      <div style="height:400px"></div>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 1);
    await r.settle(200);
    expect(r.platformOf($('#far-card'))).toBeUndefined();
    $('#far-card').scrollIntoView({ block: 'center' });
    const s = await r.until((x) => x.platforms.some((p) => p.id === r?.idOf($('#far-card'))) && x.avoidZones.length >= 1);
    expect(s.avoidZones.some((z) => z.reason === 'sensitiveInput')).toBe(true);
    $('#inner-sc').scrollTop = window.innerHeight * 3 - 60;
    await r.until((x) => x.platforms.some((p) => p.id === r?.idOf($('#deep-card'))));
  });

  it('Open Shadow 递归穿透；closed Shadow 宿主视为不透明盒子', async () => {
    fixture(`<div id="open-host"></div><x-closed id="closed-host" style="display:block;${CARD}"></x-closed>`);
    const open = $('#open-host').attachShadow({ mode: 'open' });
    open.innerHTML = `<div id="in-shadow" style="${CARD}">shadow card</div><input id="shadow-input" />`;
    $('#closed-host').attachShadow({ mode: 'closed' }).innerHTML = `<div style="${CARD}">hidden</div>`;
    r = rig();
    const s = await r.until((x) => x.platforms.length >= 3 && x.avoidZones.length >= 1);
    const inner = open.getElementById('in-shadow');
    const sInput = open.getElementById('shadow-input');
    expect(inner && r.platformOf(inner)).toBeTruthy();
    expect(s.avoidZones.some((z) => sInput && z.id === r?.idOf(sInput))).toBe(true);
    expect(r.platformOf($('#closed-host'))?.domCapabilities.canComposite).toBe(false);
  });

  it('SPA：主 landmark 大面积更替使 routeEpoch 自增，且不读 URL', async () => {
    fixture(`<main id="m"><div style="${CARD}">1</div><div style="${CARD}">2</div><div style="${CARD}">3</div><div style="${CARD}">4</div></main>`);
    r = rig();
    const s0 = await r.until((s) => s.platforms.length >= 4);
    const m = $('#m');
    m.replaceChildren(...Array.from({ length: 5 }, () => Object.assign(document.createElement('div'), { style: CARD })));
    const s1 = await r.until((s) => s.routeEpoch > s0.routeEpoch);
    expect(s1.signals.routeJustChanged).toBe(true);
    expect(privacyViolations(s1)).toEqual([]);
  });
});

describe('模态退让信息（蓝图 3.4）', () => {
  it('机器慢、页面上有一块每帧都在重画：后面的卡片照样认得出来，弹窗开了、关了照样知道', async () => {
    fixture(`<div id="busy" style="width:300px"></div><div id="cards">${Array.from({ length: 8 }, (_, i) => `<div class="card" style="width:300px;height:40px;margin:12px;border:2px solid #333">卡片 ${String(i)}</div>`).join('')}</div><div id="host"></div>`);
    const busy = $('#busy');
    let on = true;
    let n = 0;
    const tick = (): void => {
      if (!on) return;
      n++;
      busy.innerHTML = Array.from({ length: 60 }, (_, i) => `<div style="width:${String(200 + ((n + i) % 7))}px;height:4px;border:1px solid #888"><span>${String(n)}</span></div>`).join('');
      requestAnimationFrame(tick);
    };
    tick();
    try {
      const slow = rig({ stormRecordsPerSec: 1e9 }, 10);
      r = slow;
      const drive = async (cond: () => boolean, ms: number): Promise<boolean> => {
        for (const t0 = performance.now(); performance.now() - t0 < ms; ) {
          slow.p.beginFrame(performance.now() * 10);
          if (cond()) return true;
          await new Promise((k) => requestAnimationFrame(k));
        }
        return false;
      };
      const last = $('.card:last-child');
      expect(await drive(() => slow.platformOf(last) !== undefined, 4000)).toBe(true);
      $('#host').innerHTML = '<div id="shade" style="position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.5)"><div role="dialog" aria-modal="true" style="width:300px;height:200px;background:#fff;margin:100px auto">x</div></div>';
      expect(await drive(() => slow.p.getSnapshot().viewport.modalActive, 3000)).toBe(true);
      $('#host').innerHTML = '';
      expect(await drive(() => !slow.p.getSnapshot().viewport.modalActive, 3000)).toBe(true);
    } finally {
      on = false;
    }
  });

  it('自定义 aria-modal 弹窗：给出根层叠上下文 z-index', async () => {
    fixture(`<div style="position:relative;z-index:1000"><div style="position:fixed;inset:0;background:rgba(0,0,0,.5)"><div role="dialog" aria-modal="true" style="width:300px;height:200px;background:#fff;margin:100px auto">x</div></div></div>`);
    r = rig();
    const s = await r.until((x) => x.viewport.modalActive);
    expect(s.viewport.modalMinZIndex).toBe(1000);
  });

  it('原生 <dialog> showModal：modalActive 且无 z-index 可退', async () => {
    fixture(`<dialog id="d">hi</dialog>`);
    r = rig();
    await r.settle(100);
    ($('#d') as HTMLDialogElement).showModal();
    // 打开 dialog 改变 open 属性，触发脏区重扫
    const s = await r.until((x) => x.viewport.modalActive);
    expect(s.viewport.modalMinZIndex).toBeNull();
    ($('#d') as HTMLDialogElement).close();
  });

  it('全屏看视频：进、出全屏都马上知道，不用等网页再有动静', async () => {
    fixture(`<div style="${CARD}">x</div>`);
    r = rig();
    await r.settle(100);
    const full = vi.spyOn(document, 'fullscreenElement', 'get').mockReturnValue(document.body);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect((await r.until((x) => x.viewport.modalActive)).viewport.modalActive).toBe(true);
    full.mockRestore();
    document.dispatchEvent(new Event('fullscreenchange'));
    expect((await r.until((x) => !x.viewport.modalActive)).viewport.modalActive).toBe(false);
  });

  it('机器慢，弹窗刚弹出来就轮到核对边：还没来得及记下“有弹窗”，也不把盖住的卡片当成没画', async () => {
    fixture(`<section style="${CARD};height:auto;padding:20px"><h2>Section</h2><p>Lorem ipsum dolor sit amet.</p><button>Go</button></section>`.repeat(30));
    const card = $('section');
    // 感知眼里的钟快 12 倍：一片时间里做不了几件事，核对边排到了收尾前面
    r = rig(undefined, 12);
    await r.until(() => r?.platformOf(card)?.walkableSegments.length === 1, 9000);
    const was = r.platformOf(card)?.walkableSegments;
    const dialog = document.createElement('dialog');
    dialog.textContent = 'hi';
    $('#fixture').append(dialog);
    dialog.showModal();
    await r.until((x) => x.viewport.modalActive);
    await r.settle(400);
    expect(r.platformOf(card)?.walkableSegments).toEqual(was);
    dialog.close();
  });

  it('弹窗开着、暗幕盖住整页：底下的卡片还在，站在、睡在上面的宠物不掉下去', async () => {
    fixture(`
      <section id="card" style="${CARD};height:auto;padding:20px"><h2>Section</h2><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p></section>
      <dialog id="d">hi</dialog>`);
    r = rig();
    await r.until(() => r?.platformOf($('#card'))?.walkableSegments.length === 1);
    const was = r.platformOf($('#card'))?.walkableSegments;
    ($('#d') as HTMLDialogElement).showModal();
    await r.until((x) => x.viewport.modalActive);
    await r.settle(2500);
    expect(r.platformOf($('#card'))?.walkableSegments).toEqual(was);
    ($('#d') as HTMLDialogElement).close();
  });
});

describe('租约几何与动态补测（蓝图 4.4）', () => {
  it('effectOffset 原样进入快照；冻结期间不因尺寸变化重测', async () => {
    fixture(`<div id="card" style="${CARD}">c</div>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 2);
    const id = r.idOf($('#card'));
    if (!id) throw new Error('no id');
    r.offsets.set(id, { dx: 0, dy: 3, rotRad: 0 });
    r.frozen.add(id);
    const before = r.platformOf($('#card'))?.rect;
    $('#card').style.height = '200px';
    const s = await r.until((x) => x.platforms.find((p) => p.id === id)?.effectOffset?.dy === 3);
    await r.settle(150);
    expect(s.platforms.find((p) => p.id === id)?.rect.height).toBe(before?.height);
    r.frozen.delete(id);
    r.offsets.delete(id);
    $('#card').style.height = '210px';
    await r.until((x) => Math.abs((x.platforms.find((p) => p.id === id)?.rect.height ?? 0) - rectOf($('#card')).height) < 0.5);
  });

  it('入场位移动画结束后重测整棵子树：里面的标题、按钮不停在动画途中的位置', async () => {
    // 官网首页示范窗口：0.9s 从下方 18px 滑上来；子元素尺寸不变，ResizeObserver 不报，只重测外框会让里面的台面一直偏下
    fixture(`<style>@keyframes pawge-test-rise { from { transform: translateY(18px); } to { transform: none; } }
      .rise { animation: pawge-test-rise 0.4s 0.05s both; }</style>
      <div id="win" class="rise" style="${CARD};height:auto;padding:16px"><h3 id="title" style="margin:0 0 8px">A page</h3><button id="save" style="width:90px;height:32px">Save</button></div>`);
    r = rig();
    // 动画进行中第一轮扫描就登记了标题与按钮
    await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#save'))), 300);
    await r.settle(700);
    for (const sel of ['#win', '#title', '#save']) {
      const p = r.platformOf($(sel));
      // 标题按字面算（行盒顶边往下约 6.5% 行高）
      const range = document.createRange();
      range.selectNodeContents($(sel));
      const line = range.getClientRects()[0];
      const top = sel === '#title' && line ? line.top + line.height * 0.065 : rectOf($(sel)).y;
      expect(Math.abs((p?.rect.y ?? 0) - top), sel).toBeLessThanOrEqual(0.5);
    }
  });

  it('上面的折叠内容展开（在留白区、被忽略的面板里也一样）：下面没变大小的卡片跟着挪，收起来再挪回去', async () => {
    fixture(`<div data-pawge-avoid style="width:300px;padding:8px"><details id="fold"><summary>Settings</summary><div style="height:140px">rows</div></details></div>
      <div data-pawge-ignore><details id="panel"><summary>Panel</summary><div style="height:90px">rows</div></details></div>
      <div id="card" style="${CARD}">c</div>`);
    r = rig();
    await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#card'))));
    await r.settle(150);
    const matches = async (): Promise<void> => {
      const want = rectOf($('#card')).y;
      await r?.until((s) => Math.abs((s.platforms.find((p) => p.id === r?.idOf($('#card')))?.rect.y ?? -1) - want) < 0.5, 1500);
      expect(Math.abs((r?.platformOf($('#card'))?.rect.y ?? -1) - want)).toBeLessThan(0.5);
    };
    const start = rectOf($('#card')).y;
    ($('#fold') as HTMLDetailsElement).open = true;
    expect(rectOf($('#card')).y).toBeGreaterThan(start + 100);
    await matches();
    ($('#panel') as HTMLDetailsElement).open = true;
    await matches();
    ($('#fold') as HTMLDetailsElement).open = false;
    await matches();
  });

  it('固定高度的滚动区里插进一条内容：页面总高没变，下面的卡片也跟着挪', async () => {
    fixture(`<div id="pane" style="height:420px;overflow:auto"><div id="slot"></div><div id="card" style="${CARD}">c</div></div>`);
    r = rig();
    await r.until((s) => s.platforms.some((p) => p.id === r?.idOf($('#card'))));
    await r.settle(150);
    const bar = document.createElement('div');
    bar.style.height = '64px';
    $('#slot').append(bar);
    const want = rectOf($('#card')).y;
    await r.until((s) => Math.abs((s.platforms.find((p) => p.id === r?.idOf($('#card')))?.rect.y ?? -1) - want) < 0.5, 1500);
    expect(Math.abs((r.platformOf($('#card'))?.rect.y ?? -1) - want)).toBeLessThan(0.5);
  });

  it.each([1, 4])('列表隔一会儿整批换掉重画（innerHTML）：同一行还是同一个 id，一帧都不会没法站（机器慢 %i 倍）', async (slow) => {
    const draw = (t: number): string => `<table style="width:320px;border-collapse:collapse;background:#fff">${['Skerry', 'Harbour', 'Low Isle', 'North Pier'].map((n, i) => `<tr><td style="padding:14px 12px;border-bottom:1px solid #999">${n}</td><td style="padding:14px 12px;border-bottom:1px solid #999">${String(10 + ((t * 3 + i) % 50))}${t === 2 ? ' min' : ''}</td></tr>`).join('')}</table>`; // 换了字，列宽跟着变
    fixture(`<div id="board">${draw(0)}</div><div id="card" style="${CARD}">c</div>`);
    r = rig({}, slow);
    const standable = (s: PageSnapshot): EntityId[] => s.platforms.filter((p) => p.semantic !== 'edge' && p.walkableSegments.length > 0).map((p) => p.id);
    await r.until((s) => standable(s).length >= 4);
    await r.settle(700);
    const before = standable(r.p.getSnapshot());
    for (let t = 1; t <= 3; t++) {
      $('#board').innerHTML = draw(t);
      const t0 = performance.now();
      while (performance.now() - t0 < 600) {
        const now = new Set(standable(await r.settle(8)));
        expect(before.filter((id) => !now.has(id)), `redraw ${String(t)}`).toEqual([]);
      }
      for (const id of before) expect(r.ids.get(id.replace(':foot', '') as EntityId)?.isConnected).toBe(true);
    }
    // 真拿走了的不留着
    $('#board').innerHTML = '';
    await r.until((s) => standable(s).length === 1, 1500);
  });

  it('别处的数字一直在跳，版面没动：画了下边线的一行行（记的是底边的位置）不当成挪了，不跟着每一跳全部重测、重新核对', async () => {
    fixture(`<div style="width:320px">${[1, 2, 3, 4, 5, 6].map((i) => `<div class="row" style="padding:10px 12px;border-bottom:1px solid #999;background:#fff">row ${String(i)}</div>`).join('')}</div><p style="margin:80px 0 0">Live <b id="live">0</b></p>`);
    r = rig();
    await r.until((s) => s.platforms.some((p) => p.id === `${String(r?.idOf($('.row')))}:foot`));
    await r.settle(400);
    let asked = 0;
    const real = document.elementsFromPoint.bind(document);
    document.elementsFromPoint = (x: number, y: number) => {
      asked++;
      return real(x, y);
    };
    try {
      for (let i = 0; i < 20; i++) {
        $('#live').textContent = String(i);
        await r.settle(30);
      }
    } finally {
      Reflect.deleteProperty(document, 'elementsFromPoint');
    }
    expect(asked).toBeLessThan(200);
  });

  it('registerDynamicElement 即时补测新节点', async () => {
    fixture(`<div id="host"></div>`);
    r = rig();
    await r.settle(100);
    const el = Object.assign(document.createElement('div'), { id: 'late' });
    el.setAttribute('style', CARD);
    $('#host').append(el);
    const id = r.p.registerDynamicElement(el);
    expect(id).toBe(r.idOf(el));
    // 同一帧内（不等下一次 beginFrame）就能在快照里看到它：编排 API 登记后紧接着就要按快照校验目标
    expect(r.p.getSnapshot().platforms.some((p) => p.id === id)).toBe(true);
    expect(r.p.beginFrame(performance.now()).platforms.some((p) => p.id === id)).toBe(true);
  });

  it('画布、带文字的 SVG 图表：刻度日期是画上去的，整张按字让开；插画、铺在后面的背景画布、小走势线不算', async () => {
    fixture(`
      <div style="${CARD};height:auto"><canvas id="plot" width="280" height="100" style="display:block"></canvas></div>
      <svg id="labelled" width="280" height="100" style="display:block;margin-top:20px"><text x="4" y="90">Jan</text></svg>
      <svg id="art" width="280" height="100" style="display:block;margin-top:20px"><circle cx="50" cy="50" r="40"/></svg>
      <canvas id="spark" width="80" height="24" style="display:block;margin-top:20px"></canvas>
      <canvas id="behind" width="280" height="100" style="display:block;margin-top:20px;pointer-events:none"></canvas>`);
    r = rig();
    const marked = (s: ReturnType<Rig['p']['getSnapshot']>, q: string): boolean => (s.bareText ?? []).some((t) => Math.abs(t.y - rectOf($(q)).y) < 1 && Math.abs(t.height - rectOf($(q)).height) < 1);
    const s = await r.until((x) => marked(x, '#plot') && marked(x, '#labelled'));
    expect(['#art', '#spark', '#behind'].filter((q) => marked(s, q))).toEqual([]);
  });

  it('只画了顶上一道线、画了上下两道线、整个画了框：报得出两侧和下沿有没有边', async () => {
    fixture(`
      <div id="line" style="margin:40px;width:300px;height:80px;border-top:1px solid #999"></div>
      <div id="rows" style="margin:40px;width:300px;height:80px;border:solid #999;border-width:1px 0"></div>
      <div id="card" style="${CARD}"></div>`);
    r = rig();
    await r.until(() => ['#line', '#rows', '#card'].every((q) => (r?.platformOf($(q))?.walkableSegments.length ?? 0) > 0));
    expect(r.platformOf($('#line'))?.drawn).toEqual({ sides: false, bottom: false });
    expect(r.platformOf($('#rows'))?.drawn).toEqual({ sides: false, bottom: true });
    expect(r.platformOf($('#card'))?.drawn).toBeUndefined();
  });

  it('分节只有顶上一道线，里面的卡片和它左右对齐：只有卡片那一截是墙，上面空着的地方不能爬', async () => {
    fixture(`
      <div id="part" style="margin:40px;width:300px;border-top:4px solid #999">
        <div style="height:200px"></div>
        <div id="inner" style="${CARD};width:100%;box-sizing:border-box;height:160px"></div>
      </div>`);
    r = rig();
    const s = await r.until(() => r?.platformOf($('#inner'))?.climbRight === true && (r.platformOf($('#part'))?.walkableSegments.length ?? 0) > 0);
    expect(r.platformOf($('#part'))).toMatchObject({ climbLeft: false, climbRight: false });
    expect(Math.min(...s.walls.filter((w) => w.platformId !== undefined).map((w) => w.top))).toBeGreaterThan(rectOf($('#part')).y + 190);
  });

  it('页面往回滚、卡片刚从吸顶页头底下出来就被点名：这一刻就认得它，站得住的地方也在', async () => {
    fixture(`
      <header style="position:fixed;top:0;left:0;width:100%;height:60px;background:#fff;z-index:5"></header>
      <div style="height:900px"></div>
      <div id="card" style="${CARD};height:120px"></div>
      <div style="height:2000px"></div>`);
    const at = rectOf($('#card')).y;
    window.scrollTo(0, at + 200); // 卡片整个在画面上面
    r = rig();
    await r.settle(700);
    const step = async (y: number): Promise<void> => {
      window.scrollTo(0, at - y);
      await r?.settle(20);
    };
    for (let y = 4; y <= 48; y += 2) await step(y); // 上沿慢慢从页头底下经过
    window.scrollTo(0, at - 200);
    r.p.beginFrame(performance.now());
    const id = r.p.registerDynamicElement($('#card'));
    const card = r.p.getSnapshot().platforms.find((p) => p.id === id);
    expect(card?.walkableSegments.length).toBe(1);
  });
});

describe('信号（蓝图 4.3 signals，从不读内容）', () => {
  it('isTyping、hasSelection、指针', async () => {
    fixture(`<p id="t" style="width:300px">Select some of this text please.</p><input id="i" />`);
    r = rig();
    await r.settle(50);
    const range = document.createRange();
    range.selectNodeContents($('#t'));
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    await r.until((s) => s.signals.hasSelection);
    document.getSelection()?.removeAllRanges();
    $('#i').focus();
    $('#i').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    await r.until((s) => s.signals.isTyping);
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 50 }));
    const s = await r.until((x) => x.signals.pointer.x === 40);
    expect(s.signals.pointer.insideViewport).toBe(true);
    // a mouse button let go: the pointer is still there. A finger lifted off: nothing hovers where it tapped
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 40, clientY: 50, pointerType: 'mouse' }));
    expect((await r.settle(20)).signals.pointer.insideViewport).toBe(true);
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 60, clientY: 50, pointerType: 'touch' }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 60, clientY: 50, pointerType: 'touch' }));
    const lifted = await r.until((x) => !x.signals.pointer.insideViewport);
    expect(lifted.signals.pointer.x).toBe(60);
  });

  it('应用型页面：可用平台少于 3 个，或单屏主体被画布占据', async () => {
    fixture(`<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>`);
    r = rig();
    const s = await r.until((x) => x.signals.appLike, 2000);
    expect(s.signals.appLike).toBe(true);
  });
});

describe('隐私、预算与风暴（实施计划 P1.2 验收）', () => {
  it('整个扫描期间对 value / textContent / innerText / data / nodeValue 的读取次数为 0', async () => {
    fixture(`
      <input id="a" value="secret-value" /><textarea>secret</textarea>
      <div contenteditable="true">editable secret</div>
      ${Array.from({ length: 60 }, (_, i) => `<div style="${CARD}"><h3>Title ${String(i)}</h3><p>Body text ${String(i)}</p></div>`).join('')}`);
    const reads: string[] = [];
    const restore: Array<() => void> = [];
    const trap = (proto: object, prop: string): void => {
      const desc = Object.getOwnPropertyDescriptor(proto, prop);
      if (!desc?.get) return;
      Object.defineProperty(proto, prop, {
        ...desc,
        get(this: unknown): unknown {
          reads.push(prop);
          return desc.get?.call(this);
        },
      });
      restore.push(() => Object.defineProperty(proto, prop, desc));
    };
    trap(HTMLInputElement.prototype, 'value');
    trap(HTMLTextAreaElement.prototype, 'value');
    trap(Node.prototype, 'textContent');
    trap(Node.prototype, 'nodeValue');
    trap(HTMLElement.prototype, 'innerText');
    trap(CharacterData.prototype, 'data');
    try {
      r = rig();
      await r.until((s) => s.platforms.length > 10);
      // 向下滚过整页，让远处卡片也进入附近带并被扫描
      for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await r.settle(60);
      }
      window.scrollTo(0, 0);
      await r.settle(200);
    } finally {
      for (const f of restore) f();
    }
    expect(reads).toEqual([]);
    expect(privacyViolations(r.p.getSnapshot())).toEqual([]);
  });

  it('变更风暴触发降级，平息后恢复，两次切换都记入诊断', async () => {
    fixture(`<div id="storm"></div><div style="${CARD}">x</div>`);
    r = rig({ stormRecordsPerSec: 2000, stormSustainMs: 600, stormCalmMs: 1200 });
    await r.settle(100);
    const el = $('#storm');
    let stop = false;
    const pump = (): void => {
      if (stop) return;
      for (let i = 0; i < 200; i++) el.setAttribute('class', `c${String(i)}`);
      requestAnimationFrame(pump);
    };
    pump();
    await r.until(() => r?.p.getStats().degraded === true, 5000);
    stop = true;
    await r.until(() => r?.p.getStats().degraded === false, 5000);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['perception.storm.degraded', 'perception.storm.recovered']);
  });

  it('dispose 后零残留监听', async () => {
    fixture(`<div style="${CARD}">x</div>`);
    const guard = installLeakGuard();
    try {
      const local = rig();
      await local.settle(100);
      local.dispose();
    } finally {
      guard.restore();
    }
    expect(guard.outstanding()).toEqual({});
  });
});
