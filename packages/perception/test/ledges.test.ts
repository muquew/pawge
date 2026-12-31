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

  describe('上沿不在元素框的上边：歪着放的卡片、贴纸，底色画在字后面的标签', () => {
    /** 它的那条上沿；没有另外给出一条线的是 undefined */
    const slant = (sel: string): Ledge | undefined => {
      const of = r?.idOf($(sel));
      return r?.p.getSnapshot().ledges?.find((q) => q.id === of && q.topLine !== undefined);
    };
    const holds = (sel: string): boolean => width(slant(sel)) > 0;
    /** 照快照里那条线，站在 x 处有多高 */
    const standAt = (q: Ledge | undefined, x: number): number => {
      const t = q?.topLine ?? expect.fail('no line');
      return Math.max(q?.rect.y ?? 0, t.y0 + ((t.y1 - t.y0) * (x - t.x0)) / (t.x1 - t.x0));
    };
    const slope = (sel: string): number => {
      const t = slant(sel)?.topLine ?? expect.fail('no line');
      return (t.y1 - t.y0) / (t.x1 - t.x0);
    };
    /** 真的上沿在 x 处有多高：从上往下一像素一像素问浏览器，头一个碰到它的地方 */
    const topAt = (sel: string, x: number): number => {
      const [el, box] = [$(sel), rectOf($(sel))];
      for (let y = box.y - 30; y < box.y + box.height; y += 0.5) if (document.elementsFromPoint(x, y).includes(el)) return y;
      return Number.NaN;
    };
    /** 能站的那几段上，从左到右每隔几像素比一比：和真的上沿最多差多少 */
    const off = (sel: string): number => {
      const q = slant(sel);
      const xs = (q?.walkableSegments ?? []).flatMap(([a, b]) => Array.from({ length: 9 }, (_, i) => a + 1 + ((b - a - 2) * i) / 8));
      return xs.length === 0 ? Number.NaN : Math.max(...xs.map((x) => Math.abs(standAt(q, x) - topAt(sel, x))));
    };

    it.each([
      ['转过 2 度的卡片', 'transform:rotate(2deg)', 2],
      ['往另一边转、单独写的 rotate', 'rotate:-3deg', -3],
      ['又转又放大', 'transform:rotate(1.5deg) scale(1.1)', 1.5],
    ])('%s：还是一样东西，一整条上沿，处处踩在真的上沿上', async (_, turn, deg) => {
      fixture(`<div style="background:#e8e5dc;padding:80px"><div id="card" style="width:240px;height:120px;background:#ff6b5e;${turn}">Lost cat</div></div>`);
      r = rig();
      await r.until(() => holds('#card'));
      await r.settle(300);
      expect(off('#card')).toBeLessThanOrEqual(1.5);
      expect(slope('#card')).toBeCloseTo(Math.tan((deg * Math.PI) / 180), 2);
      expect(slant('#card')?.walkableSegments.length).toBe(1);
      expect(width(slant('#card'))).toBeGreaterThan(230);
    });

    it('歪着的白卡片只有投影、只有描边，歪着的照片，转过的外层里面的按钮：都认得出', async () => {
      fixture(`<div style="padding:40px;display:flex;flex-wrap:wrap;gap:40px">
        <div id="shade" style="width:160px;height:100px;background:#fff;box-shadow:0 2px 12px #0006;transform:rotate(3deg)"></div>
        <div id="line" style="width:160px;height:100px;background:#fff;border:2px solid #333;transform:rotate(-2deg)"></div>
        <img id="pic" src="${PHOTO}" style="width:160px;height:100px;transform:rotate(4deg)">
        <div style="transform:rotate(-4deg);padding:30px"><button id="in" style="width:120px;height:36px;border:0;background:#1f6feb;color:#fff">Call me</button></div></div>`);
      r = rig();
      await r.until(() => ['#shade', '#line', '#pic', '#in'].every(holds));
      await r.settle(300);
      for (const sel of ['#shade', '#line', '#pic', '#in']) expect(off(sel), sel).toBeLessThanOrEqual(1.5);
    });

    it('标题里斜着涂出来的一块底色、丝带样的小标题（画在 ::before / ::after 上）：站在那一块的上沿，不在字的框上', async () => {
      fixture(`<style>
        .hl { position: relative; z-index: 0 } .hl::before { content: ""; position: absolute; z-index: -1; inset: .1em -.05em .02em -.03em; border-radius: .1em; background: #fff; transform: skewX(-9deg) rotate(-1.3deg); transform-origin: left }
        .ribbon { position: relative; z-index: 0; display: inline-block; padding: 4px 20px } .ribbon::after { content: ""; position: absolute; z-index: -1; inset: 6px 0 0; background: #1d4ed8 }</style>
        <div style="background:#ffe14a;padding:80px"><h1 style="font-size:100px;line-height:1.2;margin:0">Keep a <span id="hl" class="hl">pet</span></h1><h2 id="ribbon" class="ribbon">News</h2></div>`);
      r = rig();
      await r.until(() => holds('#hl') && holds('#ribbon'));
      await r.settle(300);
      const box = rectOf($('#hl'));
      for (const at of [0.1, 0.5, 0.9]) {
        const y = standAt(slant('#hl'), box.x + box.width * at) - box.y;
        expect(y).toBeGreaterThan(4);
        expect(y).toBeLessThan(20);
      }
      // 往右上翘
      expect(slope('#hl')).toBeLessThan(-0.01);
      expect(width(slant('#hl'))).toBeGreaterThan(box.width * 0.8);
      expect(slope('#ribbon')).toBe(0);
      expect(slant('#ribbon')?.rect.y).toBeCloseTo(rectOf($('#ribbon')).y + 6, 0);
    });

    it.each([44, 58, 70, 84])('%ipx 见方、歪了 10 度的小贴纸：两头都站得住', async (size) => {
      fixture(`<div style="background:#e8e5dc;padding:80px"><div id="tile" style="width:${String(size)}px;height:${String(size)}px;background:#1d4ed8;transform:rotate(10deg)"></div></div>`);
      r = rig();
      await r.until(() => holds('#tile'));
      await r.settle(300);
      expect(off('#tile')).toBeLessThanOrEqual(1.5);
      expect(width(slant('#tile'))).toBeGreaterThan(size * 0.9);
    });

    it('斜着横穿整个窗口的一条、网页放大过的（zoom）：都认得出', async () => {
      fixture(`<div style="background:#e8e5dc;padding:120px 0;overflow:hidden"><div id="band" style="width:900px;height:90px;margin-left:-60px;background:#1d4ed8;transform:rotate(-5deg)"></div>
        <div style="zoom:1.25;padding:60px"><div id="zoomed" style="width:180px;height:90px;background:#ff6b5e;transform:rotate(2.5deg)"></div></div></div>`);
      r = rig();
      await r.until(() => holds('#band') && holds('#zoomed'));
      await r.settle(300);
      expect(off('#band')).toBeLessThanOrEqual(1.5);
      expect(off('#zoomed')).toBeLessThanOrEqual(1.5);
      expect(width(slant('#zoomed'))).toBeGreaterThan(215);
    });

    it('底色画在伪元素上的，各种写法都按看得见的那一块算：药丸、圆的、单独写的 rotate、外层或自己歪着、两层错开的影子、不接鼠标的、按钮', async () => {
      fixture(`<style>.t { position: relative; display: inline-block; padding: 12px 26px; font-size: 30px; margin: 14px } .t::before { content: ""; position: absolute; z-index: -1; inset: 0; background: #1d4ed8 }
        #pill::before { border-radius: 999px } #blob { padding: 60px 50px } #blob::before { border-radius: 50% } #own::before { rotate: -2deg } #turned { transform: rotate(-2deg) }
        #two::before { inset: 8px -8px -8px 8px; background: #222 } #two::after { content: ""; position: absolute; z-index: -1; inset: 0; background: #fff }
        #ghost::before { inset: -6px -8px; pointer-events: none; transform: rotate(-1.5deg) } #btn { border: 0; background: none; width: 240px } #btn::before { transform: rotate(-2.5deg) }</style>
        <div style="background:#ffe14a;padding:60px 20px 200px;position:relative;z-index:0"><span id="pill" class="t">pill</span><span id="own" class="t">rotate</span><span id="turned" class="t">turned</span><span id="two" class="t">two</span><br>
        <span id="ghost" class="t">ghosted</span><button id="btn" class="t">Go</button><h2 style="transform:rotate(-2deg);width:220px;margin:0"><span id="inner" class="t">inner</span></h2><span id="blob" class="t">blob</span></div>`);
      r = rig();
      const all = ['#pill', '#blob', '#own', '#turned', '#two', '#ghost', '#btn', '#inner'];
      await r.until(() => all.every(holds));
      await r.settle(300);
      const seen = (sel: string): number => width(slant(sel)) / rectOf($(sel)).width;
      expect(seen('#pill')).toBeGreaterThan(0.5);
      // 圆的只有顶上那一小段站得住，两头弧线低下去的不算
      expect(seen('#blob')).toBeGreaterThan(0.1);
      expect(seen('#blob')).toBeLessThan(0.5);
      for (const [sel, deg] of [['#own', -2], ['#turned', -2], ['#inner', -2], ['#ghost', -1.5], ['#btn', -2.5]] as const) {
        expect(seen(sel), sel).toBeGreaterThan(0.85);
        expect(Math.abs(slope(sel) - Math.tan((deg * Math.PI) / 180)), sel).toBeLessThan(0.005);
      }
      // 前面那块白的，不是后面错开的影子
      expect(slope('#two')).toBe(0);
      expect(slant('#two')?.rect.y).toBeCloseTo(rectOf($('#two')).y, 0);
    });

    const PLAIN = 'position:absolute;box-sizing:border-box;box-shadow:0 2px 12px #0006';
    it.each([
      ['卡片里面另有一块颜色', `<div id="card" style="${PLAIN};left:20px;top:60px;width:360px;padding:16px;background:#fff;transform:rotate(4deg)"><div style="height:120px;background:#2f7d6b"></div></div>`],
      ['后面叠着一张往另一边歪的', `<div style="${PLAIN};left:50px;top:80px;width:300px;height:160px;background:#a5502f;transform:rotate(-4deg)"></div><div id="card" style="${PLAIN};left:50px;top:80px;width:300px;height:160px;background:#2f5fa5;transform:rotate(4deg)"></div>`],
      ['后面叠着一张一样歪、上沿只低 2px 的', `<div style="position:absolute;left:20px;top:80px;width:400px;height:200px;transform:rotate(3deg)"><div style="${PLAIN};left:0;top:0;width:260px;height:160px;background:#a5502f"></div><div id="card" style="${PLAIN};left:130px;top:-2px;width:260px;height:160px;background:#2f5fa5"></div></div>`],
      ['封面铺满上半截，圆角把它裁掉一点', `<div id="card" style="${PLAIN};left:40px;top:80px;width:320px;border-radius:12px;overflow:hidden;background:#fff;transform:rotate(3deg)"><img src="${PHOTO}" style="display:block;width:100%;height:120px;object-fit:cover"><p>Card</p></div>`],
      ['封面铺满上半截，方角的', `<div id="card" style="${PLAIN};left:40px;top:80px;width:320px;background:#fff;transform:rotate(-3deg)"><div style="height:120px;background:#c8553d"></div><p>Card</p></div>`],
      ['嵌进来的视频铺满整个圆角框', `<div id="card" style="${PLAIN};left:40px;top:80px;width:320px;height:180px;border-radius:16px;overflow:hidden;background:#000;transform:rotate(-3deg)"><iframe title="Video" srcdoc="<body style='background:#1d3557'>" style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>`],
      ['横着压在一整段底色的上边上', `<div style="position:absolute;left:0;right:0;top:92px;height:300px;background:#1d4ed8"></div><div id="card" style="${PLAIN};left:40px;top:80px;width:320px;height:160px;background:#fff;transform:rotate(4deg)"></div>`],
    ])('%s：整条上沿都站得住，中间不缺一截', async (_, html) => {
      fixture(`<div style="position:relative;background:#e8e5dc;height:500px">${html}</div>`);
      r = rig();
      await r.until(() => holds('#card'));
      await r.settle(500);
      const q = slant('#card');
      const line = q?.topLine ?? expect.fail('no line');
      expect(q?.walkableSegments.length).toBe(1);
      expect(width(q)).toBeGreaterThan((line.x1 - line.x0) * 0.97);
    });

    it('斜着的一整段底色，低的那半边上横着压了几张小卡片：卡片盖住的几截不算它的上沿', async () => {
      const at = [0.4, 0.6, 0.8];
      fixture(`<div style="position:relative;background:#f3efe6;height:600px"><div id="band" style="position:absolute;left:0;right:0;top:200px;height:200px;background:#3a2f5b;transform:skewY(8deg)"></div>
        ${at.map((f, i) => `<div id="over${String(i)}" style="position:absolute;box-sizing:border-box;left:calc(${String(f * 100)}% - 26px);top:${String(200 + (f - 0.5) * innerWidth * Math.tan((8 * Math.PI) / 180) - 10)}px;width:52px;height:52px;border:3px solid #fff;background:#e59a2f"></div>`).join('')}</div>`);
      r = rig();
      await r.until(() => holds('#band'));
      await r.settle(500);
      for (const [i] of at.entries()) {
        const box = rectOf($(`#over${String(i)}`));
        for (const x of [box.x + 6, box.x + 26, box.x + 46]) expect(slant('#band')?.walkableSegments.some(([a, b]) => x > a && x < b), `${String(i)} ${String(x)}`).toBe(false);
      }
      expect(slant('#band')?.walkableSegments.length).toBe(at.length + 1);
    });

    it('平行四边形的按钮、链接（底色画在 ::before 上，只往旁边斜）：上边是平的，和画在自己身上的一样当台面', async () => {
      fixture(`<style>.btn { position: relative; z-index: 0; display: inline-block; width: 200px; height: 56px; margin: 30px; border: 0; background: none; color: #fff } .btn::before { content: ""; position: absolute; z-index: -1; inset: 0; background: #d00; transform: skewX(-14deg) }</style>
        <button id="go" class="btn">Join the race</button><br><a id="link" class="btn" href="#x">Buy tickets</a>`);
      r = rig();
      await r.until(() => width(platform('go')) > 0 && width(platform('link')) > 0);
      for (const id of ['go', 'link']) {
        expect(platform(id)?.framed, id).toBe(true);
        expect(width(platform(id)), id).toBeGreaterThan(190);
        expect(ledge(id), id).toBeUndefined();
      }
    });

    it('平行四边形斜得太多，上边整个错到按钮外面去了：站在看得见的那条边上，不在按钮的框上', async () => {
      fixture(`<style>#go { position: relative; z-index: 0; display: block; width: 200px; height: 90px; margin: 60px; border: 0; background: none; color: #fff } #go::before { content: ""; position: absolute; z-index: -1; inset: 0; background: #d00; transform: skewX(20deg); transform-origin: 100% 100% }</style><button id="go">Join the race</button>`);
      r = rig();
      await r.until(() => holds('#go'));
      await r.settle(300);
      const box = rectOf($('#go'));
      expect(width(platform('go'))).toBe(0);
      expect((slant('#go')?.topLine?.x0 ?? 0) - box.x).toBeCloseTo(-90 * Math.tan((20 * Math.PI) / 180), 0);
    });

    it.each([1, 1.25])('歪着的滚动区（网页放大 %f 倍）里面滚一截：卡片的上沿跟到真的那儿，斜着走的也不差', async (zoom) => {
      fixture(`<div style="background:#e9ecef;padding:60px 20px;zoom:${String(zoom)}"><div id="box" style="width:240px;height:460px;overflow-y:auto;scrollbar-width:none;border:8px solid #222;background:#fff;transform:rotate(4deg)">
        ${Array.from({ length: 10 }, (_, i) => `<div id="c${String(i)}" style="height:80px;margin:50px 16px 0;background:#c8553d"></div>`).join('')}</div></div>`);
      r = rig();
      await r.until(() => holds('#c2'));
      await r.settle(300);
      for (const by of [90, 40, -60]) {
        $('#box').scrollTop += by;
        await r.settle(400);
        expect(off('#c2'), String(by)).toBeLessThanOrEqual(1.5);
        expect(Math.abs((slant('#c2')?.topLine?.x0 ?? 0) - rectOf($('#c2')).x), String(by)).toBeLessThan(8 * zoom);
        expect(width(slant('#c2')), String(by)).toBeGreaterThan(200 * zoom);
      }
    });

    it('歪着的照片按比例缩在框里：上边空着的不给，两头空着的只给画着的那一截；自己铺了底的看得见整个框，照给', async () => {
      const fit = (id: string, size: string): string => `<img id="${id}" src="${PHOTO}" style="${size};object-fit:contain;transform:rotate(3deg)">`;
      fixture(`<div style="background:#e8e5dc;padding:40px;display:grid;gap:40px;justify-items:start">${fit('tall', 'width:180px;height:180px')}${fit('wide', 'width:300px;height:100px')}${fit('mat', 'width:180px;height:180px;background:#fff')}</div>`);
      r = rig();
      await r.until(() => holds('#wide') && holds('#mat'));
      await r.settle(500);
      expect(holds('#tall')).toBe(false);
      const [a, b] = slant('#wide')?.walkableSegments[0] ?? expect.fail('no edge');
      const box = rectOf($('#wide'));
      expect(Math.abs(b - a - 150)).toBeLessThan(6);
      expect(Math.abs((a + b) / 2 - box.x - box.width / 2)).toBeLessThan(6);
      expect(width(slant('#mat'))).toBeGreaterThan(170);
    });

    it('歪着的嵌进来的页面、浏览器自己画的进度条，都没画框：和正着的一样放得上去', async () => {
      fixture(`<div style="background:#e8e5dc;padding:40px"><iframe id="map" title="Map" srcdoc="<body style='background:#112'>map" style="display:block;width:260px;height:150px;border:0;transform:rotate(3deg)"></iframe>
        <progress id="done" value="60" max="100" style="display:block;width:220px;height:24px;margin-top:50px;transform:rotate(-3deg)"></progress></div>`);
      r = rig();
      await r.until(() => holds('#map') && holds('#done'));
      await r.settle(300);
      expect(off('#map')).toBeLessThanOrEqual(1.5);
      expect(width(slant('#map'))).toBeGreaterThan(250);
      expect(width(slant('#done'))).toBeGreaterThan(200);
    });

    it.each([
      ['差不多转正', 'rotate(4deg)', 'rotate(.2deg)'],
      ['翻转出平面（3D）', 'rotate(4deg)', 'perspective(600px) rotateY(12deg)'],
      ['原来就正着，翻转出平面（3D）', 'none', 'perspective(600px) rotateY(-12deg)'],
      ['照旧歪着，往前挪（3D）', 'rotate(4deg)', 'rotate(4deg) translateZ(20px)'],
      ['翻转出平面，透视写在外面那层（3D）', 'none', 'rotateX(8deg) rotateY(9deg)', 'perspective:700px'],
      ['翻转出平面，透视写在外面那层，它自己占着别的地方（3D）', 'rotateY(-10deg)', 'none', 'perspective:700px;perspective-origin:20% 80%;position:relative;left:10px;border:6px solid #ccc'],
    ])('鼠标放上去一下子就%s，没有过渡：脚下马上跟到那儿，停着也不差', async (_, from, to, stage = '') => {
      fixture(`<div style="background:#e9ecef;padding:120px 40px;${stage}"><div id="card" style="width:300px;height:180px;background:#4a6b2f"></div></div>`);
      const sheet = new CSSStyleSheet(); // 和 :hover 一样，没有任何变更记录
      sheet.replaceSync(`#card { transform: ${from} }`);
      document.adoptedStyleSheets = [sheet];
      try {
        r = rig();
        const under = (): Ledge | undefined => slant('#card') ?? platform('card');
        await r.until(() => width(under()) > 280);
        await r.settle(300);
        sheet.replaceSync(`#card { transform: ${to} }`);
        $('#card').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }));
        for (const ms of [50, 900]) {
          await r.settle(ms);
          expect(width(under()), String(ms)).toBeGreaterThan(280);
          const box = rectOf($('#card'));
          for (const f of [0.1, 0.5, 0.9]) {
            const x = box.x + box.width * f;
            expect(Math.abs((under()?.topLine ? standAt(under(), x) : under()?.rect.y ?? 0) - topAt('#card', x)), `${String(ms)} ${String(f)}`).toBeLessThanOrEqual(1.5);
          }
        }
      } finally {
        document.adoptedStyleSheets = [];
      }
    });

    /** 样式一下子换掉，和 :hover 一样，没有任何变更记录 */
    const hovering = async (from: string, to: string, then: () => void): Promise<void> => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(from);
      document.adoptedStyleSheets = [sheet];
      try {
        r = rig();
        await r.until(() => Math.max(width(ledge('card')), width(platform('card'))) > 240);
        await r.settle(300);
        sheet.replaceSync(to);
        $('#card').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }));
        // 过渡的每一步也都踩得到
        let least = Infinity;
        for (let i = 0; i < 45; i++) {
          await r.settle(20);
          least = Math.min(least, Math.max(width(slant('#card')), width(platform('card')), width(ledge('card'))));
        }
        expect(least).toBeGreaterThan(200);
        then();
      } finally {
        document.adoptedStyleSheets = [];
      }
    };
    /** 整条上沿处处踩得到，和看得见的差不过这么多 */
    const whole = (sel: string, wide: number): void => {
      expect(width(slant(sel))).toBeGreaterThan(wide);
      expect(off(sel)).toBeLessThanOrEqual(1.5);
    };

    it.each([
      ['外面一层管转、里面一层画底色', '<div id="spin" style="width:300px"><div id="card" style="width:300px;height:220px;background:#4a6b2f"></div></div>'],
      ['隔着几层、外面那层有边框和内边距', '<div id="spin" style="width:340px;padding:14px;border:6px solid transparent;box-sizing:border-box"><div style="position:relative;padding:5px"><div><div id="card" style="width:290px;height:220px;background:#4a6b2f"></div></div></div></div>'],
      ['翻转的卡片里面的照片', `<div id="spin" style="width:320px;height:260px;background:#ddd;padding:10px;box-sizing:border-box"><img id="card" src="${PHOTO}" style="display:block;width:300px;height:180px"></div>`],
    ])('跟着鼠标翻转的卡片（3D）：%s，也跟得到', async (_, html) => {
      fixture(`<div style="background:#e9ecef;padding:120px 40px">${html}</div>`);
      await hovering('#spin { transform: none }', '#spin { transform: perspective(1000px) rotateX(4deg) rotateY(9deg) }', () => {
        whole('#card', 260);
      });
    });

    it('横着滚的一排卡片，透视写在这一排上：滚过去以后，卡片翻转起来还是跟得到', async () => {
      fixture(`<div id="strip" style="background:#e9ecef;padding:120px 0 40px;display:flex;gap:20px;overflow-x:auto;perspective:1000px">${Array.from({ length: 8 }, (_, i) => `<div ${i === 3 ? 'id="card"' : ''} style="flex:none;width:260px;height:200px;background:#4a6b2f"></div>`).join('')}</div>`);
      $('#strip').scrollLeft = 800;
      await hovering('#card { transform: none }', '#card { transform: rotateY(16deg) }', () => {
        whole('#card', 230);
      });
    });

    it.each([
      ['一直歪着，只有照片放大', 'rotate(-2deg)', 'rotate(-2deg)', '100%', 'scale(1.05)'],
      ['跟着歪过去，照片也放大', 'none', 'rotate(3deg)', '100%', 'scale(1.05)'],
      ['照片比卡片高，多出来的裁掉了', 'rotate(-2deg)', 'rotate(-2deg)', '420px', 'none'],
    ])('照片铺满的卡片（overflow:hidden）：%s，上沿还是卡片的，照片不抢', async (_, from, to, tall, zoom) => {
      fixture(`<div style="padding:120px 40px"><div id="card" style="width:300px;height:200px;overflow:hidden;border-radius:10px;background:#fff;box-shadow:0 6px 18px #0004;transition:transform .3s"><img id="pic" src="${PHOTO}" style="display:block;width:100%;height:${tall};object-fit:cover;transition:transform .4s"></div></div>`);
      await hovering(`#card { transform: ${from} }`, `#card { transform: ${to} } #pic { transform: ${zoom} }`, () => {
        expect(width(slant('#card'))).toBeGreaterThan(270);
        expect(width(platform('pic')), '照片不另算一块').toBe(0);
      });
    });

    it('一头伸到窗口下边、上边外面去的：露着的那一截就放得上去；滚进来的再照看得见的算', async () => {
      const page = `<div style="position:relative;background:#f3efe6;height:4000px"><div id="band" style="position:absolute;left:0;right:0;top:1500px;height:400px;background:#3a2f5b;transform:skewY(8deg)"></div>
        <div id="over" style="position:absolute;left:78%;top:1500px;width:50px;height:60px;border:3px solid #fff;background:#e59a2f"></div></div>`;
      const at = (f: number): boolean => slant('#band')?.walkableSegments.some(([a, b]) => innerWidth * f > a && innerWidth * f < b) === true;
      for (const [y, seen] of [[1500 - innerHeight, [0.05, 0.3]], [1500, [0.6, 0.7]]] as const) {
        fixture(page);
        window.scrollTo(0, y);
        r = rig();
        await r.until(() => holds('#band'));
        await r.settle(300);
        for (const f of seen) {
          expect(at(f), `${String(y)} ${String(f)}`).toBe(true);
          expect(Math.abs(standAt(slant('#band'), innerWidth * f) - topAt('#band', innerWidth * f)), `${String(y)} ${String(f)}`).toBeLessThanOrEqual(1.5);
        }
        window.scrollTo(0, 1200);
        await r.settle(1500);
        expect(at(0.3) && at(0.6)).toBe(true);
        expect(at(0.85)).toBe(false);
        r.dispose();
      }
    });

    it('转得太斜、站不住了：脚下还照刚才那条算，不一下弹到外框的最上面', async () => {
      fixture(`<style>#card { transition: transform .5s linear } #card.steep { transform: rotate(16deg) }</style><div style="background:#e8e5dc;padding:160px 80px"><div id="card" style="width:300px;height:140px;background:#ff6b5e"></div></div>`);
      r = rig();
      await r.until(() => width(platform('card')) > 0);
      await r.settle(300);
      const x = rectOf($('#card')).x + 150;
      $('#card').classList.add('steep');
      for (let i = 0; i < 24; i++) {
        await new Promise((done) => requestAnimationFrame(done));
        r.p.beginFrame(performance.now());
        const q = slant('#card');
        if (q?.walkableSegments.some(([a, b]) => x >= a && x <= b)) expect(Math.abs(standAt(q, x) - topAt('#card', x)), String(i)).toBeLessThan(9);
      }
    });

    it('看不出一块底色的不给：只涂字的下半截、下划线、角上的装饰、和底下一个颜色、垫到外层底色后面去的、斜得站不住的', async () => {
      fixture(`<style>span[id] { position: relative; font-size: 40px } span[id]::before { content: ""; position: absolute; z-index: -1; background: #fff }
        #half::before { inset: 55% 0 0 } #under::before { inset: auto 0 0; height: 4px } #corner::before { left: -12px; top: -12px; width: 30px; height: 30px } #same::before { inset: 4px 0; background: #ffe14a } #buried::before { inset: 4px 0 }
        #steep { display: inline-block; width: 160px; height: 60px; background: #fff; transform: rotate(30deg) }</style>
        <div style="background:#ffe14a;padding:80px;line-height:3;position:relative;z-index:0"><span id="half">half</span> <span id="under">under</span> <span id="corner">corner</span> <span id="same">same</span><br>
        <b style="background:#ffd000;display:block;padding:20px"><span id="buried">buried</span></b> <i id="steep"></i> <button id="go" style="width:80px;height:30px">Go</button></div>`);
      r = rig();
      await r.until(() => width(ledge('go')) > 0 || width(platform('go')) > 0);
      await r.settle(500);
      for (const sel of ['#half', '#under', '#corner', '#same', '#buried', '#steep']) expect(holds(sel), sel).toBe(false);
    });

    it.each([['宠物自己也会站的卡片', ''], ['让宠物自己别去的（data-pawge-avoid）', 'data-pawge-avoid']])('%s：页面滚动、整块滑开时一帧帧跟着；鼠标放上去转正、移开歪回来，脚下一帧也不空', async (_, attr) => {
      fixture(`<style>#card { transform: rotate(2deg); transition: transform .3s } #card.flat { transform: none } #wrap { transition: transform .4s } #wrap.out { transform: translateX(80px) }</style>
        <div style="background:#e8e5dc;padding:120px 60px 2000px"><div id="wrap"><div id="card" style="width:240px;height:120px;background:#ff6b5e" ${attr}>Lost cat</div></div></div>`);
      r = rig();
      await r.until(() => holds('#card'));
      await r.settle(300);
      window.scrollTo(0, 37);
      await new Promise((done) => requestAnimationFrame(done));
      r.p.beginFrame(performance.now());
      expect(off('#card')).toBeLessThanOrEqual(1);
      $('#wrap').classList.add('out');
      for (let i = 0; i < 20; i++) {
        await new Promise((done) => requestAnimationFrame(done));
        r.p.beginFrame(performance.now());
        expect(holds('#card')).toBe(true);
        expect(Math.abs((slant('#card')?.rect.x ?? 0) - rectOf($('#card')).x)).toBeLessThan(8);
      }
      await r.settle(300);
      // 转的那零点几秒里，两头（离角上几像素）和中间的脚下都一直托得住，跟着真的上沿走
      const turning = async (flat: boolean): Promise<void> => {
        $('#card').classList.toggle('flat', flat);
        for (let i = 0; i < 24; i++) {
          await new Promise((done) => requestAnimationFrame(done));
          r?.p.beginFrame(performance.now());
          const box = rectOf($('#card'));
          const q = slant('#card') ?? (attr === '' ? platform('card') : ledge('card'));
          for (const x of [box.x + 12, box.x + 200, box.x + box.width - 12]) {
            const at = `${String(flat)} ${String(i)} ${String(Math.round(x - box.x))}`;
            expect(q?.walkableSegments.some(([a, b]) => x >= a - 1 && x <= b + 1), at).toBe(true);
            expect(Math.abs((q?.topLine ? standAt(q, x) : q?.rect.y ?? 0) - topAt('#card', x)), at).toBeLessThanOrEqual(3);
          }
        }
      };
      await turning(true);
      await r.settle(900);
      expect(slant('#card')).toBeUndefined();
      const whole = attr === '' ? platform('card') : ledge('card');
      expect(whole?.rect.y).toBeCloseTo(rectOf($('#card')).y, 0);
      expect(width(whole)).toBeGreaterThan(200);
      await turning(false);
      await r.settle(900);
      expect(width(slant('#card'))).toBeGreaterThan(230);
      expect(off('#card')).toBeLessThanOrEqual(1);
    });
  });
});
