import type { PageSnapshot } from '@pawge/contracts';
import { privacyViolations } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_LEDGES } from '../src/constants.js';
import { $, cleanup, fixture, rectOf, rig, type Rig } from './helpers.js';

let r: Rig | null = null;
afterEach(() => {
  r?.dispose();
  r = null;
  cleanup();
});

type Ledge = PageSnapshot['platforms'][number];

const drawing = (draw: (g: CanvasRenderingContext2D) => void, type: string): string => {
  const c = document.createElement('canvas');
  c.width = 120;
  c.height = 80;
  const g = c.getContext('2d');
  if (!g) throw new Error('no 2d');
  draw(g);
  return c.toDataURL(type);
};
/** 一张照片：满幅，四边都有颜色 */
const PHOTO = drawing((g) => {
  for (let i = 0; i < 12; i++) {
    g.fillStyle = `hsl(${String(i * 30)} 60% 50%)`;
    g.fillRect(i * 10, 0, 10, 80);
  }
}, 'image/jpeg');
/** 一张插图：当中一块颜色，四周透明 */
const LOGO = drawing((g) => {
  g.fillStyle = '#c2410c';
  g.fillRect(40, 25, 40, 30);
}, 'image/png');

const CARD = 'width:200px;height:80px;background:#fff;border:1px solid #ccc;border-radius:8px';
const ledge = (id: string, foot = false): Ledge | undefined => {
  const of = r?.idOf($(`#${id}`));
  return of === undefined ? undefined : r?.p.getSnapshot().ledges?.find((q) => q.id === (foot ? `${of}:foot` : of));
};
const platform = (id: string): Ledge | undefined => r?.platformOf($(`#${id}`));
const width = (q: Ledge | undefined): number => (q?.walkableSegments ?? []).reduce((n, [a, b]) => n + b - a, 0);
/** 一样样排在白页面上，隔开一点 */
const shelf = (items: Record<string, string>): HTMLElement => fixture(`<div style="display:flex;flex-wrap:wrap;gap:22px;padding:20px;align-items:flex-start">${Object.values(items).map((html) => `<div>${html}</div>`).join('')}</div>`);

/** 都没有任何标记；自己不会去站（不在 platforms 里，或者一截能站的都没有），访客放得上去 */
const HOLDS: Record<string, string> = {
  text: '<input id="text" style="width:150px;height:34px">',
  search: '<input id="search" type="search" style="width:150px;height:36px;border:0;border-radius:18px;background:#eceef1">',
  area: '<textarea id="area" style="width:150px;height:50px;border:1px solid #c8ccd1"></textarea>',
  select: '<select id="select" style="width:110px;height:34px"><option>All</option></select>',
  comment: '<div id="comment" contenteditable="true" style="width:150px;height:40px;border:1px solid #c8ccd1"></div>',
  mini: '<button id="mini" style="width:44px;height:28px;border:0;background:#1f6feb;color:#fff">Go</button>',
  icon: '<button id="icon" style="width:44px;height:44px;border:0;border-radius:50%;background:#1f6feb"><svg width="18" height="18"><circle cx="9" cy="9" r="7" stroke="#fff"/></svg></button>',
  badge: '<span id="badge" style="display:inline-block;width:40px;height:20px;border-radius:10px;background:#cf222e;color:#fff;font-size:12px">New</span>',
  dot: '<span id="dot" style="display:inline-block;width:24px;height:16px;border-radius:8px;background:#cf222e;color:#fff;font-size:11px">3</span>',
  chip: '<span id="chip" style="padding:4px 14px;border-radius:14px;background:#d7dbe0;font-size:14px">Design</span>',
  face: `<img id="face" src="${PHOTO}" style="display:block;width:40px;height:40px;border-radius:50%;object-fit:cover">`,
  photo: `<img id="photo" src="${PHOTO}" style="display:block;width:120px;height:60px">`,
  round: `<img id="round" src="${PHOTO}" style="display:block;width:80px;height:80px;border-radius:50%;object-fit:cover">`,
  cover: `<div id="cover" style="width:120px;height:60px;background:url(${PHOTO}) center / cover"></div>`,
  pale: '<div id="pale" style="width:120px;height:60px;border-radius:8px;background:#f6f8fa"></div>',
  paler: '<div id="paler" style="width:120px;height:60px;border-radius:8px;background:#f8f9fa"></div>',
  poster: `<video id="poster" poster="${PHOTO}" style="display:block;width:150px;height:84px"></video>`,
  player: '<video id="player" controls style="display:block;width:150px;height:84px;background:#000"></video>',
  frame: '<iframe id="frame" title="Map" srcdoc="<body>map" style="display:block;width:150px;height:84px;border:0"></iframe>',
  bar: '<div id="bar" style="width:150px;height:8px;border-radius:4px;background:#d5d9de"><div style="width:40px;height:8px"></div></div>',
  toast: '<div id="toast" style="position:fixed;left:16px;bottom:16px;width:150px;height:48px;border-radius:8px;background:#24292f;color:#fff">Saved</div>',
  chat: '<button id="chat" style="position:fixed;right:16px;bottom:16px;width:56px;height:56px;border:0;border-radius:50%;background:#1f6feb">?</button>',
};
const CONTROLS = new Set(['text', 'search', 'area', 'select', 'comment', 'mini', 'icon', 'chat']);
const MEDIA = new Set(['face', 'photo', 'round', 'cover', 'poster', 'player', 'frame']);

describe('只有访客放才站的上沿（PageSnapshot.ledges）', () => {
  it('输入框、迷你按钮、小标签、照片、视频、嵌进来的页面、很浅的卡片、浮在角上的提示：都给，形状和台面一样，谁也不能拿它们表演', async () => {
    shelf(HOLDS);
    r = rig();
    const ids = Object.keys(HOLDS);
    const s = await r.until(() => ids.every((id) => (ledge(id)?.walkableSegments.length ?? 0) > 0), 8000).catch((err: unknown) => {
      throw new Error(`没给：${ids.filter((id) => !ledge(id)).join('、')}`, { cause: err });
    });
    for (const id of ids) {
      const q = ledge(id);
      const box = rectOf($(`#${id}`));
      expect(q, id).toMatchObject({ climbLeft: false, climbRight: false, framed: true, perch: 'normal', effectOffset: null, hostCue: null, isFixed: id === 'toast' || id === 'chat', domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null } });
      if (CONTROLS.has(id)) expect(q, id).toMatchObject({ semantic: 'control', material: 'control' });
      if (MEDIA.has(id)) expect(q, id).toMatchObject({ semantic: 'media', material: 'media' });
      for (const k of ['x', 'y', 'width', 'height'] as const) expect(q?.rect[k], `${id}.${k}`).toBeCloseTo(box[k], 0);
      for (const [a, b] of q?.walkableSegments ?? []) {
        expect(b - a, id).toBeGreaterThanOrEqual(12);
        expect(a, id).toBeGreaterThanOrEqual(box.x - 0.5);
        expect(b, id).toBeLessThanOrEqual(box.x + box.width + 0.5);
      }
      // 上沿大半都给：圆的只有当中平的一截
      expect(width(q), id).toBeGreaterThan(box.width * ($(`#${id}`).style.borderRadius === '50%' ? 0.3 : 0.6));
      // 自己照旧不去站
      expect(platform(id)?.walkableSegments ?? [], id).toEqual([]);
    }
    // 原来该让开的照样让开
    const reason = (id: string): string | undefined => s.avoidZones.find((z) => z.id === r?.idOf($(`#${id}`)))?.reason;
    for (const id of ['text', 'search', 'area', 'select', 'comment']) expect(reason(id), id).toBe('input');
    for (const id of ['toast', 'chat']) expect(reason(id), id).toBe('floatingWidget');
    expect(privacyViolations(s)).toEqual([]);
  });

  it('只有字的、透明的、看不见的、敏感区里不是输入框的、作者不让站的都不给；外框已经能站的，里面贴着上沿的输入框不重复给', async () => {
    const not: Record<string, string> = {
      para: '<p id="para" style="margin:0;width:150px">Some words</p>',
      title: '<h2 id="title" style="margin:0;font-size:22px">Title</h2>',
      link: '<a id="link" href="#x">A link</a>',
      cancel: '<button id="cancel" style="width:90px;height:36px;border:0;background:none">Cancel</button>',
      logo: `<img id="logo" src="${LOGO}" style="display:block;width:120px;height:80px">`,
      bare: '<input id="bare" style="width:120px;height:30px;border:0;outline:0;background:none">',
      secret: '<div id="secret" data-pawge-sensitive style="width:140px;height:60px;background:#ddd"><b id="balance" style="display:block;width:60px;height:24px;background:#bbf7d0">1</b></div>',
      never: `<div id="never" data-pawge-perch="never" style="width:44px;height:30px;background:#ccc"></div>`,
      gone: '<div id="gone" style="width:44px;height:30px;background:#ccc;opacity:0"></div>',
      hidden: '<div id="hidden" style="width:44px;height:30px;background:#ccc;visibility:hidden"></div>',
      same: '<div id="same" style="width:120px;height:50px;background:#fff"></div>',
      faint: '<div id="faint" style="width:120px;height:50px;background:#fcfcfc"></div>',
      small: '<div id="small" style="width:18px;height:18px;background:#ccc"></div>',
      check: '<input id="check" type="checkbox">',
      empty: '<video id="empty" style="display:block;width:120px;height:60px"></video>',
      pixel: '<iframe id="pixel" title="stat" style="width:1px;height:1px;border:0"></iframe>',
      boxed: '<div id="shell" style="width:200px;height:40px;border:1px solid #c8ccd1;border-radius:20px;padding:0 20px"><input id="boxed" style="width:150px;height:38px;border:0;background:#eceef1"></div>',
      clear: '<iframe id="clear" title="Chat" style="position:fixed;right:0;bottom:0;width:200px;height:200px;border:0"></iframe>',
      control: '<span id="control" style="padding:4px 14px;background:#d7dbe0">ok</span>',
    };
    shelf(not);
    r = rig();
    await r.until(() => ledge('control') !== undefined && platform('shell')?.walkableSegments.length === 1, 8000);
    await r.settle(800);
    for (const id of Object.keys(not)) if (id !== 'control') expect(ledge(id), id).toBeUndefined();
    const ids = r.p.getSnapshot().ledges?.map((q) => q.id) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('密码、银行卡、验证码、敏感区里的输入框：上沿和别的输入框一样给，只有几何；照旧是敏感回避区，从不读里面的内容', async () => {
    const fields: Record<string, string> = {
      mail: '<input id="mail" type="email" style="width:160px;height:34px" value="a">',
      password: '<input id="password" type="password" style="width:160px;height:34px" value="hunter2">',
      cc: '<input id="cc" autocomplete="cc-number" style="width:160px;height:34px" value="4111">',
      otp: '<form><input id="otp" inputmode="numeric" name="otp-code" style="width:160px;height:34px" value="123456"></form>',
      inner: '<form data-pawge-sensitive><input id="inner" style="width:160px;height:34px" value="b"></form>',
    };
    shelf(fields);
    const real = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (!real) throw new Error('no value');
    let reads = 0;
    Object.defineProperty(HTMLInputElement.prototype, 'value', { ...real, get: () => (reads++, '') });
    try {
      r = rig();
      const ids = Object.keys(fields);
      const s = await r.until(() => ids.every((id) => width(ledge(id)) > 140), 6000).catch((err: unknown) => {
        throw new Error(`没给：${ids.filter((id) => !ledge(id)).join('、')}`, { cause: err });
      });
      const plain = ledge('mail');
      for (const id of ids) {
        // 除了位置和 id，和普通输入框分不出来
        expect({ ...ledge(id), id: 0, rect: 0, walkableSegments: 0 }, id).toEqual({ ...plain, id: 0, rect: 0, walkableSegments: 0 });
        expect(ledge(id), id).toMatchObject({ semantic: 'control', hostCue: null, effectOffset: null, domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null } });
        expect(platform(id), id).toBeUndefined();
        expect(s.avoidZones.find((z) => z.id === r?.idOf($(`#${id}`)))?.reason, id).toBe(id === 'mail' ? 'input' : 'sensitiveInput');
      }
      expect(reads).toBe(0);
      expect(privacyViolations(s)).toEqual([]);
    } finally {
      Object.defineProperty(HTMLInputElement.prototype, 'value', real);
    }
  });

  it('留白区 [data-pawge-avoid] 和里面的按钮、海报、标签：访客放得上去；它自己照旧不去，里面的字、别的都不另外记', async () => {
    const inside = (n: string): string => `
      <h2 style="margin:0">Big title</h2><p style="margin:0 0 30px">Some words</p>
      <a class="go" href="#x" style="display:inline-block;width:220px;height:48px;margin:0 30px 30px 0;border-radius:24px;background:#111;color:#fff">Download ${n}</a>
      <button class="mini" style="width:40px;height:40px;border:1px solid #888;border-radius:50%;background:#fff">›</button>
      <img class="art" src="${PHOTO}" style="display:block;width:160px;height:100px">
      <div class="card" style="${CARD};margin-top:30px"><input class="field" style="margin:20px;width:120px;height:30px"></div>`;
    fixture(`<section id="keep" data-pawge-avoid style="margin:20px;width:340px;padding:10px;background:#eef2f7">${inside('a')}</section>`);
    r = rig();
    const names = ['go', 'mini', 'art', 'card', 'field'];
    const of = (sel: string): Ledge | undefined => r?.p.getSnapshot().ledges?.find((q) => q.id === r?.idOf($(sel)));
    const s = await r.until(() => width(ledge('keep')) > 300 && names.every((n) => width(of(`.${n}`)) > 20), 6000).catch((err: unknown) => {
      throw new Error(`没给：${names.filter((n) => !of(`.${n}`)).join('、')}`, { cause: err });
    });
    await r.settle(300);
    const known = new Set([...document.querySelectorAll('#keep, #keep *')].map((el) => r?.idOf(el)).filter((id) => id !== undefined));
    const on = (ids: ReadonlyArray<{ readonly id: unknown }>): number => ids.filter((q) => known.has(q.id as Ledge['id'])).length;
    const now = r.p.getSnapshot();
    expect(on(now.platforms)).toBe(0);
    expect(on(now.occluders)).toBe(0);
    expect(now.walls.filter((w) => w.platformId !== undefined && known.has(w.platformId))).toEqual([]);
    expect(now.bareText).toEqual([]);
    // 回避区还是那一整块；里面的输入框另外记着，焦点进去时宠物照样让开
    expect(s.avoidZones.map((z) => [z.id, z.reason])).toEqual([[r.idOf($('#keep')), 'keepClear'], [r.idOf($('.field')), 'input']]);
    // 里面后来添的、改过的也认
    $('.mini').remove();
    $('.go').insertAdjacentHTML('afterend', '<button class="late" style="width:90px;height:40px;border:0;background:#0a7">New</button>');
    await r.until(() => width(of('.late')) > 60);
    // 去掉标记，里面的就是平常的台面了
    $('#keep').removeAttribute('data-pawge-avoid');
    await r.until(() => (r?.platformOf($('.go'))?.walkableSegments.length ?? 0) === 1 && of('.go') === undefined, 6000);
  });

  it('留白区写在吸顶的工具条上、写在没有大小的外壳上：里面的按钮照样放得上去，也照样不当台面', async () => {
    fixture(`
      <div id="bar" data-pawge-avoid style="position:sticky;top:0;height:120px;padding:50px 20px 0"><button id="act" style="width:120px;height:40px;border:0;background:#111;color:#fff">Save</button></div>
      <div data-pawge-avoid style="display:contents"><button id="bare" style="margin:70px 20px;width:120px;height:40px;border:0;background:#111;color:#fff">Go</button></div>
      <div style="height:2000px"></div>`);
    r = rig();
    await r.until(() => width(ledge('act')) > 90 && width(ledge('bare')) > 90);
    expect(platform('act')).toBeUndefined();
    expect(platform('bare')).toBeUndefined();
    window.scrollTo(0, 60);
    await r.settle(600);
    expect(width(ledge('act'))).toBeGreaterThan(90);
    expect(ledge('act')?.rect.y).toBeCloseTo(rectOf($('#act')).y, 0);
  });

  it('外面刚写上 [data-pawge-avoid]：访客放得上去的那几样一帧都不丢，台面撤掉', async () => {
    fixture(`<section id="keep" style="margin:20px;width:340px;padding:10px"><button id="mini" style="width:44px;height:28px;border:0;background:#1f6feb">+</button><div id="card" style="${CARD};margin-top:40px"></div></section>`);
    r = rig();
    await r.until(() => width(ledge('mini')) > 0 && platform('card')?.walkableSegments.length === 1);
    $('#keep').setAttribute('data-pawge-avoid', '');
    let lost = 0;
    for (let i = 0; i < 50; i++) {
      await r.settle(16);
      if (width(ledge('mini')) === 0) lost++;
    }
    expect(lost).toBe(0);
    expect(platform('card')).toBeUndefined();
    expect(width(ledge('card'))).toBeGreaterThan(150);
  });

  it('浏览器自己画的进度条、刻度条、音频条：样式里看不出框，按种类认；自己不去站', async () => {
    shelf({
      prog: '<progress id="prog" value="60" max="100" style="display:block;width:200px"></progress>',
      busy: '<progress id="busy" style="display:block;width:120px"></progress>',
      // Firefox 的样式里读着就是这样
      framed: '<progress id="framed" value="60" max="100" style="display:block;width:200px;height:16px;border:2px solid #767676;background-color:#e6e6e6"></progress>',
      gauge: '<meter id="gauge" value="0.6" style="display:block;width:120px"></meter>',
      sound: '<audio id="sound" controls style="display:block;width:240px"></audio>',
      silent: '<audio id="silent" style="display:block;width:240px;height:54px"></audio>',
      over: '<div style="position:relative"><progress id="over" value="1" style="display:block;width:120px"></progress><div style="position:absolute;inset:-20px 0;background:#fff"></div></div>',
      ctrl: '<input id="ctrl" style="width:120px;height:30px">',
    });
    r = rig();
    const ids = ['prog', 'busy', 'framed', 'gauge', 'sound', 'ctrl'];
    await r.until(() => ids.every((id) => width(ledge(id)) > 60), 6000).catch((err: unknown) => {
      throw new Error(`没给：${ids.filter((id) => !ledge(id)).join('、')}`, { cause: err });
    });
    await r.settle(400);
    for (const id of ids) {
      expect(ledge(id)?.semantic, id).toBe('control');
      expect(platform(id)?.walkableSegments ?? [], id).toEqual([]);
      expect(ledge(id)?.rect.y, id).toBeCloseTo(rectOf($(`#${id}`)).y, 0);
    }
    expect(width(ledge('prog'))).toBeGreaterThan(180);
    for (const id of ['silent', 'over']) expect(ledge(id), id).toBeUndefined();
  });

  it('链接的照片画在 ::before 上：和画在自己身上一样放得上去', async () => {
    fixture(`<style>.tile { display: block; width: 220px; height: 140px; margin: 20px } #before { position: relative } #before::before { content: ""; position: absolute; inset: 0; background: url(${PHOTO}) center/cover } #own { background: url(${PHOTO}) center/cover }</style><a href="#a" class="tile" id="before"></a><a href="#b" class="tile" id="own"></a>`);
    r = rig();
    await r.until(() => width(ledge('own')) > 200 && width(ledge('before')) > 200, 6000);
  });

  it('访客放着宠物的小按钮让弹出来的菜单整个盖住：还在，说得出是盖住了、盖着它的是哪一块；收起来马上接上', async () => {
    fixture(`<input id="field" style="position:absolute;left:40px;top:200px;width:100px;height:36px">
      <div id="menu" style="display:none;position:fixed;left:20px;top:120px;width:140px;height:300px;background:#fff;border:1px solid #ccc;z-index:3">menu</div>`);
    r = rig();
    await r.until(() => width(ledge('field')) > 90);
    const x = 90;
    const has = (list: ReadonlyArray<readonly [number, number]> | undefined): boolean => list?.some(([a, b]) => a <= x && x <= b) === true;
    let gap = 0;
    const watch = async (until: () => boolean): Promise<void> => {
      for (let i = 0; i < 200 && !until(); i++) {
        await r?.settle(16);
        const q = ledge('field');
        if (!has(q?.walkableSegments) && !has(q?.covered?.map((c) => [c.x0, c.x1]))) gap++;
      }
      expect(until()).toBe(true);
    };
    $('#menu').style.display = 'block';
    await watch(() => ledge('field')?.walkableSegments.length === 0);
    expect(ledge('field')?.covered?.[0]?.by).toMatchObject({ x: 20, y: 120, width: 142, height: 302 });
    $('#menu').style.display = 'none';
    await watch(() => width(ledge('field')) > 90);
    expect(ledge('field')?.covered).toBeUndefined();
    expect(gap).toBe(0);
  });

  it('占了大半个窗口的编辑器不给；一行高的评论框给', async () => {
    fixture(`<div id="editor" contenteditable="true" style="margin:20px;height:${String(window.innerHeight * 0.7)}px;border:1px solid #999"></div><input id="field" style="margin:20px;width:200px;height:36px">`);
    r = rig();
    await r.until(() => ledge('field') !== undefined);
    await r.settle(300);
    expect(ledge('editor')).toBeUndefined();
  });

  it('同一张照片：白底上台面那一份一截能站的都没有，ledges 里是同一个 id；米黄底上台面自己能站，就不再给', async () => {
    fixture(`<img id="white" src="${PHOTO}" style="display:block;margin:20px;width:200px;height:120px"><div style="background:#f3ead7;padding:20px"><img id="cream" src="${PHOTO}" style="display:block;width:200px;height:120px"></div>`);
    r = rig();
    await r.until(() => ledge('white') !== undefined && platform('cream')?.walkableSegments.length === 1);
    expect(platform('white')).toMatchObject({ id: ledge('white')?.id, walkableSegments: [], perch: 'normal' });
    expect(ledge('cream')).toBeUndefined();
    const solid = new Set(r.p.getSnapshot().platforms.filter((p) => p.walkableSegments.length > 0).map((p) => p.id));
    for (const q of r.p.getSnapshot().ledges ?? []) expect(solid.has(q.id)).toBe(false);
  });

  it('卡片里的小按钮、输入框：离卡片上沿有一点距离的照给，访客放得准', async () => {
    fixture(`<div id="card" style="${CARD};margin:40px;padding:12px;box-sizing:border-box"><input id="field" style="width:100px;height:30px"> <button id="mini" style="width:40px;height:30px;border:0;background:#1f6feb;color:#fff">+</button></div>`);
    r = rig();
    await r.until(() => platform('card')?.walkableSegments.length === 1 && ledge('field') !== undefined && ledge('mini') !== undefined);
    expect(ledge('mini')?.rect.y).toBeCloseTo(rectOf($('#mini')).y, 0);
  });

  it('没有变化的帧里还是同一份数组；页面一滚就跟着挪，不多量一次布局', async () => {
    fixture(`<input id="field" style="display:block;margin:200px 40px 0;width:200px;height:36px"><button id="mini" style="display:block;margin:40px;width:44px;height:30px;border:0;background:#1f6feb"></button><div style="height:2000px"></div>`);
    r = rig();
    await r.until(() => ledge('field') !== undefined && ledge('mini') !== undefined);
    await r.settle(2500); // 等空闲扫描歇下来
    const a = r.p.beginFrame(performance.now());
    const b = r.p.beginFrame(performance.now());
    expect(b.platforms).toBe(a.platforms);
    expect(b.ledges).toBe(a.ledges);
    window.scrollTo(0, 120);
    window.dispatchEvent(new Event('scroll'));
    let read = 0;
    const real = Element.prototype.getBoundingClientRect; // eslint-disable-line @typescript-eslint/unbound-method
    Element.prototype.getBoundingClientRect = function (this: Element) {
      read++;
      return real.call(this);
    };
    let c: PageSnapshot;
    try {
      c = r.p.beginFrame(performance.now());
    } finally {
      Element.prototype.getBoundingClientRect = real;
    }
    expect(read).toBe(0);
    expect(c.ledges).not.toBe(a.ledges);
    for (const id of ['field', 'mini']) expect(c.ledges?.find((q) => q.id === r?.idOf($(`#${id}`)))?.rect.y, id).toBeCloseTo(rectOf($(`#${id}`)).y, 0);
  });

  it('弹出来的菜单盖住上沿就一截能站的都没有，盖住一半只给露着的一半；收起来又给', async () => {
    fixture(`
      <input id="field" style="position:absolute;left:40px;top:100px;width:200px;height:36px">
      <iframe id="frame" title="Map" srcdoc="<body>map" style="position:absolute;left:40px;top:300px;width:200px;height:120px;border:0"></iframe>
      <div id="menu" style="display:none;position:absolute;left:20px;top:60px;width:300px;height:300px;background:#fff;border:1px solid #ccc;z-index:3">menu</div>
      <a href="#x" style="position:absolute;left:40px;top:300px;width:200px;height:120px;z-index:2" aria-label="map"></a>`);
    r = rig();
    const both = (): boolean => width(ledge('field')) > 190 && width(ledge('frame')) > 190;
    await r.until(both);
    $('#menu').style.display = 'block';
    await r.until(() => width(ledge('field')) === 0 && width(ledge('frame')) === 0);
    $('#menu').style.width = '120px';
    await r.until(() => Math.abs(width(ledge('field')) - 98) < 8 && Math.abs(width(ledge('frame')) - 98) < 8);
    expect(ledge('field')?.walkableSegments[0]?.[0]).toBeGreaterThan(136);
    $('#menu').style.display = 'none';
    await r.until(both);
  });

  it('滑到吸顶页头后面：还在，只是一截能站的都没有；页头里的输入框、按钮不给（宠物画在页头后面，身子会被切掉）', async () => {
    fixture(`
      <header id="head" style="position:sticky;top:0;height:60px;background:#fff;border-bottom:1px solid #ccc;z-index:5"><input id="find" style="margin:12px;width:120px;height:30px"><button id="menu" style="width:36px;height:30px">M</button></header>
      <input id="field" style="display:block;margin:300px 40px 0;width:200px;height:36px"><div style="height:2000px"></div>`);
    r = rig();
    await r.until(() => (ledge('field')?.walkableSegments.length ?? 0) === 1);
    window.scrollTo(0, rectOf($('#field')).y - 30);
    await r.until(() => ledge('field')?.walkableSegments.length === 0);
    await r.settle(1500);
    expect(ledge('field')).toMatchObject({ walkableSegments: [] });
    expect(ledge('field')?.rect.y).toBeCloseTo(30, 0);
    expect(ledge('find')).toBeUndefined();
    expect(ledge('menu')).toBeUndefined();
    window.scrollTo(0, 0);
    await r.until(() => ledge('field')?.walkableSegments.length === 1);
  });

  it('页头的下沿：钉在窗口顶上的、吸顶的、不够高的通栏条都给一道线；和页面分不开的、不是条的不给；吸顶的跟着窗口走，底下经过同色的一块也不丢', async () => {
    const page = (header: string): void => {
      r?.dispose();
      fixture(`${header}<div style="height:300px"></div><section id="dark" style="height:500px;background:#24292f"></section><div style="height:2000px"></div>`);
      r = rig();
    };
    const line = (y: number, fixed: boolean): void => {
      const q = ledge('head', true);
      expect(q).toMatchObject({ isFixed: fixed, climbLeft: false, climbRight: false, framed: true, drawn: { sides: false, bottom: false } });
      expect(q?.rect.y).toBeCloseTo(y, 0);
      expect(q?.rect.height).toBeLessThanOrEqual(2);
      expect(width(q)).toBeGreaterThan(window.innerWidth * 0.9);
    };
    const there = async (): Promise<unknown> => r?.until(() => width(ledge('head', true)) > 0);

    page('<header id="head" style="position:fixed;left:0;right:0;top:0;height:64px;box-sizing:border-box;background:#fff;border-bottom:1px solid #d0d7de">Site</header>');
    await there();
    line(64, true);
    window.scrollTo(0, 500);
    await r?.settle(900);
    line(64, true);

    // 深色页头：滚到一整段一样深的底色上，那道边和背景分不开了，页头还在那儿
    page('<header id="head" style="position:sticky;top:0;height:56px;background:#24292f;color:#fff">Site</header>');
    await there();
    line(56, false);
    window.scrollTo(0, 420);
    await r?.settle(900);
    expect(rectOf($('#head')).y).toBe(0);
    line(56, false);

    page('<header id="head" style="height:64px;background:#24292f;color:#fff">Site</header>');
    await there();
    line(64, false);
    expect(platform('head')).toBeDefined();
    window.scrollTo(0, 30);
    await r?.until(() => Math.abs((ledge('head', true)?.rect.y ?? 0) - 34) < 1);

    // 自己画了下边线的静止页头本来就登记成台面
    page('<header id="head" style="height:64px;border-bottom:1px solid #d0d7de">Site</header>');
    await r?.until((s) => s.platforms.some((p) => p.id === `${String(r?.idOf($('#head')))}:foot` && p.walkableSegments.length > 0));
    await r?.settle(300);
    expect(ledge('head', true)).toBeUndefined();

    page('<header id="head" style="position:sticky;top:0;height:64px;background:#fff">Site</header>');
    await r?.settle(900);
    expect(ledge('head', true)).toBeUndefined();

    page(`<div style="height:120px"></div><div id="head" style="${CARD};margin:0 40px;width:auto"></div>`);
    await r?.until(() => platform('head')?.walkableSegments.length === 1);
    await r?.settle(300);
    expect(ledge('head', true)).toBeUndefined();
  });

  it('照片载好以前不知道画没画满：载好了，框的大小没变也认得出', async () => {
    fixture(`<img id="late" style="display:block;margin:40px;width:200px;height:120px;object-fit:cover"><input id="field" style="width:200px;height:36px">`);
    r = rig();
    await r.until(() => ledge('field') !== undefined);
    await r.settle(300);
    expect(ledge('late')).toBeUndefined();
    ($('#late') as HTMLImageElement).src = PHOTO;
    await r.until(() => width(ledge('late')) > 190);
  });

  it('卡片换成很浅的底色、去掉描边：不再当台面，访客还放得上去；整个去掉底色就都没有了', async () => {
    fixture(`<div id="card" style="${CARD};margin:40px">card</div><div style="${CARD}"></div>`);
    r = rig();
    await r.until(() => platform('card')?.walkableSegments.length === 1);
    expect(ledge('card')).toBeUndefined();
    const id = platform('card')?.id;
    Object.assign($('#card').style, { border: '0', background: '#f6f8fa' });
    await r.until(() => ledge('card') !== undefined && platform('card') === undefined, 6000);
    expect(ledge('card')?.id).toBe(id);
    $('#card').style.background = 'none';
    await r.until(() => ledge('card') === undefined, 6000);
  });

  it('密密麻麻几百个小标签：画面里的一个不少，画面外的最多给 MAX_LEDGES 处；机器慢也核对得完', async () => {
    fixture(`<div style="display:flex;flex-wrap:wrap;gap:12px;padding:12px">${Array.from({ length: 700 }, () => '<b class="tag" style="width:44px;height:22px;background:#cbd5e1"></b>').join('')}</div>`);
    r = rig(undefined, 3);
    const on = (): Element[] => [...document.querySelectorAll('.tag')].filter((el) => rectOf(el).y >= 2 && rectOf(el).y < window.innerHeight - 2);
    const missing = (): number => {
      const have = new Set(r?.p.getSnapshot().ledges?.filter((q) => q.walkableSegments.length > 0).map((q) => q.id));
      return on().filter((el) => !have.has(r?.idOf(el) ?? ('' as Ledge['id']))).length;
    };
    expect(on().length).toBeGreaterThan(MAX_LEDGES * 1.5);
    await r.until(() => missing() === 0, 15000);
    // 滑下去一截，刚才看过的有十二排滑出了画面（滑动的这一帧就看：测试页在 iframe 里，浏览器下一帧就说画面外的不在附近了）
    const seen = on();
    window.scrollTo(0, 420);
    window.dispatchEvent(new Event('scroll'));
    const now = r.p.beginFrame(performance.now()).ledges ?? [];
    const away = now.filter((q) => q.rect.y + q.rect.height <= 0);
    expect(seen.filter((el) => rectOf(el).y + rectOf(el).height <= 0).length).toBeGreaterThan(MAX_LEDGES);
    expect(away.length).toBe(MAX_LEDGES);
    expect(now.length - away.length).toBe(seen.filter((el) => rectOf(el).y + rectOf(el).height > 0).length);
    expect(Math.min(...away.map((q) => -q.rect.y))).toBeLessThan(40); // 离得近的留着
    await r.until(() => missing() === 0, 15000);
  }, 40000);

  it('网页每帧都在 <html> 上写样式（跟着指针走的光晕、滚动进度），机器又慢：反复重扫，按钮一个也不丢', async () => {
    fixture(`<div style="display:flex;flex-wrap:wrap;gap:22px;padding:20px">${Array.from({ length: 40 }, () => '<button class="mini" style="width:44px;height:28px;border:0;background:#1f6feb"></button>').join('')}</div>${'<p style="margin:4px 20px">some <b>words</b> in a <a href="#x">line</a></p>'.repeat(200)}`);
    r = rig(undefined, 4);
    const count = (): number => r?.p.getSnapshot().ledges?.length ?? 0;
    await r.until(() => count() === 40, 8000);
    let least = 40;
    try {
      for (let i = 0; i < 200; i++) {
        document.documentElement.style.setProperty('--glow', `${String(i)}px`);
        await r.settle(16);
        least = Math.min(least, count());
      }
    } finally {
      document.documentElement.style.removeProperty('--glow');
    }
    expect(least).toBe(40);
    await r.settle(600);
    expect(count()).toBe(40);
  }, 30000);

  it.each([1, 4])('框架把表单、工具条、页头原地重画：还是同一个 id，一帧都不会没法站（机器慢 %i 倍）', async (slow) => {
    const draw = (n: number): string => `
      <header id="head" style="position:fixed;left:0;right:0;top:0;height:56px;background:#24292f;color:#fff">${String(n)}</header>
      <input id="field" style="display:block;margin:100px 20px 20px;width:200px;height:36px">
      <button id="mini" style="display:block;margin:20px;width:44px;height:30px;border:0;background:#1f6feb;color:#fff;overflow:hidden;white-space:nowrap"><span>Go ${String(n)}</span></button>
      <span id="chip" style="display:block;margin:20px;width:40px;height:20px;border-radius:10px;background:#cf222e;color:#fff;font-size:12px">New</span>
      <img id="photo" src="${PHOTO}" style="display:block;margin:20px;width:120px;height:60px">`;
    const names = ['field', 'mini', 'chip', 'photo'];
    fixture(`<div id="form">${draw(0)}</div>`);
    r = rig(undefined, slow);
    await r.until(() => names.every((id) => width(ledge(id)) > 0) && width(ledge('head', true)) > 0, 8000);
    const ids = [...names.map((id) => ledge(id)?.id), ledge('head', true)?.id];
    const lost = new Set<string>();
    for (let n = 1; n <= 3; n++) {
      $('#form').innerHTML = draw(n);
      for (let i = 0; i < 40; i++) {
        const s = await r.settle(16);
        for (const [k, id] of ids.entries()) if ((s.ledges?.find((q) => q.id === id)?.walkableSegments.length ?? 0) === 0) lost.add(`${String(n)}:${names[k] ?? 'head'}`);
      }
    }
    expect([...lost]).toEqual([]);
    expect([...names.map((id) => ledge(id)?.id), ledge('head', true)?.id]).toEqual(ids);
    // 同一个元素只有一个 id：回避区、裁剪容器里的也是它
    const s = r.p.getSnapshot();
    expect(s.avoidZones.filter((z) => z.reason === 'input').map((z) => z.id)).toEqual([r.idOf($('#field'))]);
    for (const c of s.scrollContainers) expect(r.ids.get(c.id)?.isConnected, c.id).toBe(true);
    // 真拿走了就没有了
    $('#form').innerHTML = '';
    await r.until((x) => x.ledges === undefined);
  }, 30000);

  it('一排小标签一起滑到吸顶页头后面：每一个都还在，只是没有能站的一截', async () => {
    fixture(`
      <header style="position:sticky;top:0;height:60px;background:#fff;border-bottom:1px solid #ccc;z-index:5">Site</header>
      <div style="display:flex;gap:20px;margin:300px 20px 0">${['a', 'b', 'c'].map((id) => `<b id="${id}" style="width:44px;height:22px;background:#cbd5e1"></b>`).join('')}</div><div style="height:2000px"></div>`);
    r = rig();
    const all = (n: number): boolean => ['a', 'b', 'c'].every((id) => ledge(id)?.walkableSegments.length === n);
    await r.until(() => all(1));
    window.scrollTo(0, rectOf($('#a')).y - 30);
    await r.until(() => all(0));
    await r.settle(800);
    expect(all(0)).toBe(true);
  });
});
