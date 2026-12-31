import type { PageSnapshot } from '@pawge/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { $, cleanup, fixture, rectOf, rig, type Rig } from './helpers.js';

let r: Rig | null = null;
afterEach(() => {
  r?.dispose();
  r = null;
  cleanup();
});

const CARD = 'width:300px;height:120px;background:#fff;border:1px solid #ccc;border-radius:8px';
const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
const found = (sel: string): PageSnapshot['platforms'][number] | undefined => {
  const id = r?.idOf($(sel));
  const s = r?.p.getSnapshot();
  return s?.platforms.find((p) => p.id === id && p.walkableSegments.length > 0) ?? s?.ledges?.find((p) => p.id === id);
};
const stands = (...sels: readonly string[]): boolean => sels.every((sel) => (found(sel)?.walkableSegments.length ?? 0) > 0);

/** 差出 [a, b] 这一段多少 */
const beyond = (v: number, a: number, b: number): number => Math.max(0, Math.min(a, b) - v, v - Math.max(a, b));

/**
 * 一帧帧看 ms 毫秒：快照里的上沿和真的差过多少（最大），这段时间里它真的挪过多少。
 * 真的位置在拼快照的前后各量一回，快照落在两回中间就算准：WebKit 里正在动的东西，同一段脚本里先后量两回，
 * 隔着几毫秒就差几毫秒的路
 */
async function trail(sels: readonly string[], ms: number): Promise<{ off: number; moved: number; gone: number }> {
  const start = sels.map((sel) => rectOf($(sel)));
  let [off, moved, gone] = [0, 0, 0];
  for (const t0 = performance.now(); performance.now() - t0 < ms;) {
    await frame();
    const before = sels.map((sel) => rectOf($(sel)));
    r?.p.beginFrame(performance.now());
    for (const [i, sel] of sels.entries()) {
      const real = rectOf($(sel));
      const [prev, was] = [before[i] ?? real, start[i] ?? real];
      const q = found(sel);
      if (!q || q.walkableSegments.length === 0) {
        gone++;
        continue;
      }
      off = Math.max(off, beyond(q.rect.y, prev.y, real.y), beyond(q.rect.x, prev.x, real.x));
      moved = Math.max(moved, Math.abs(real.y - was.y), Math.abs(real.x - was.x));
    }
  }
  return { off, moved, gone };
}

/** 一帧里拼快照量了几回位置 */
function counting(): { readonly reads: () => number; readonly stop: () => void } {
  let n = 0;
  const real = Element.prototype.getBoundingClientRect; // eslint-disable-line @typescript-eslint/unbound-method
  Element.prototype.getBoundingClientRect = function (this: Element) {
    n++;
    return real.call(this);
  };
  return {
    reads: () => n,
    stop: () => {
      Element.prototype.getBoundingClientRect = real;
    },
  };
}

describe('台面正在动（悬停浮起、按下沉、滑进滑出）：快照一帧帧跟着它，不等动完才一下跳过去', () => {
  it('过渡：卡片浮起 10px 再落回，连同里面的按钮、下沿；中途掉头也跟得上', async () => {
    fixture(`<style>#lift { transition: transform .3s, box-shadow .3s } #lift.up { transform: translateY(-10px); box-shadow: 0 14px 28px #0003 }</style>
      <div id="lift" style="${CARD};margin:120px 40px;padding:20px"><button id="in" style="width:44px;height:28px;border:0;background:#1f6feb">+</button></div>`);
    r = rig();
    await r.until(() => stands('#lift', '#in'));
    await r.settle(300);
    $('#lift').classList.add('up');
    const up = await trail(['#lift', '#in'], 450);
    expect(up.moved).toBeGreaterThan(9);
    expect(up.gone).toBe(0);
    expect(up.off).toBeLessThanOrEqual(0.5);
    $('#lift').classList.remove('up');
    await trail(['#lift'], 120);
    $('#lift').classList.add('up');
    expect((await trail(['#lift', '#in'], 400)).off).toBeLessThanOrEqual(0.5);
    await r.settle(300);
    expect(Math.abs((found('#in')?.rect.y ?? 0) - rectOf($('#in')).y)).toBeLessThan(0.5);
  });

  it('过渡：动的是外层（整块面板横着滑开、抽屉边距收放），里面是藏住溢出的卡片：卡片、输入框都跟着，页面同时在滚也一样', async () => {
    fixture(`<style>#panel { transition: transform .4s } #panel.out { transform: translateX(36px) } #body { transition: margin-top .4s } #body.low { margin-top: 40px }</style>
      <div id="panel" style="margin-top:160px"><div id="body"><div id="clip" style="${CARD};overflow:hidden;margin:0 20px"><input id="field" style="margin:30px 20px;width:120px;height:30px"></div></div></div><div style="height:2000px"></div>`);
    r = rig();
    await r.until(() => stands('#clip', '#field'));
    await r.settle(300);
    $('#panel').classList.add('out');
    const slid = await trail(['#clip', '#field'], 550);
    expect(slid.moved).toBeGreaterThan(30);
    expect(slid).toMatchObject({ gone: 0 });
    expect(slid.off).toBeLessThanOrEqual(0.5);
    $('#body').classList.add('low');
    let y = 0;
    const roll = setInterval(() => {
      window.scrollTo(0, (y += 4));
    }, 30);
    const both = await trail(['#clip', '#field'], 500).finally(() => clearInterval(roll));
    expect(y).toBeGreaterThan(20);
    expect(both.gone).toBe(0);
    expect(both.off).toBeLessThanOrEqual(0.5);
  });

  it('整块面板快快地滑进来，里面几十张卡片刚好重扫、又添了几张：照样贴着，不差出扫描用掉的那几毫秒', async () => {
    const card = (id: string): string => `<div id="${id}" style="width:120px;height:60px;background:#fff;border:1px solid #999"></div>`;
    const slide = async (): Promise<number> => {
      fixture(`<style>#wide { transition: transform .5s linear } #wide.in { transform: translateX(600px) }</style>
        <div id="wide" style="width:560px;margin:120px 0 0 -580px;display:flex;flex-wrap:wrap;gap:20px;padding:20px;background:#eef">${Array.from({ length: 24 }, (_, i) => card(`c${i}`)).join('')}</div>`);
      r = rig();
      await r.until(() => (r?.idOf($('#c3')) ?? null) !== null);
      await r.settle(300);
      $('#wide').classList.add('in');
      let [off, seen] = [0, 0];
      for (let i = 0; i < 26; i++) {
        await frame();
        if (i === 4 || i === 12) $('#wide').insertAdjacentHTML('beforeend', card(`new${i}`));
        const all = [...document.querySelectorAll('#wide > div')];
        const before = all.map(rectOf);
        r.p.beginFrame(performance.now());
        const after = all.map(rectOf);
        for (const [n, el] of all.entries()) {
          const id = r.idOf(el);
          const q = r.p.getSnapshot().platforms.find((p) => p.id === id);
          const [a, b] = [before[n], after[n]];
          if (!q || !a || !b || b.x < 0) continue;
          seen++;
          off = Math.max(off, beyond(q.rect.x, a.x, b.x));
        }
      }
      expect(seen).toBeGreaterThan(100);
      r.dispose();
      cleanup();
      return off;
    };
    // WebKit 的动画钟 1 毫秒一格，这里一格走 1.2px：挨着量的两回之间偶尔翻过一格，差的就是这一格，看不出来。
    // 拿扫描时量的去配后来的外层，是回回都差：滑三回，看最准的那回
    expect(Math.min(await slide(), await slide(), await slide())).toBeLessThanOrEqual(1);
  });

  it('关键帧动画：播一回的一直跟到完；无限循环的不追，停下的也不多量', async () => {
    fixture(`<style>@keyframes pawge-test-hop { 50% { transform: translateY(-24px) } } .hop { animation: pawge-test-hop .5s } .bob { animation: pawge-test-hop 1s infinite }</style>
      <div id="card" style="${CARD};margin:120px 40px"></div>`);
    r = rig();
    await r.until(() => stands('#card'));
    await r.settle(300);
    $('#card').classList.add('hop');
    const once = await trail(['#card'], 650);
    expect(once.moved).toBeGreaterThan(20);
    expect(once.off).toBeLessThanOrEqual(0.5);
    await r.settle(1200);
    const busy = async (): Promise<number> => {
      const count = counting();
      let most = 0;
      try {
        for (let i = 0; i < 20; i++) {
          await frame();
          const n = count.reads();
          r?.p.beginFrame(performance.now());
          most += count.reads() - n;
        }
      } finally {
        count.stop();
      }
      return most;
    };
    expect(await busy()).toBe(0);
    $('#card').classList.replace('hop', 'bob');
    await r.settle(500);
    expect(await busy()).toBe(0);
  });

  it('没写过渡、按下去就沉 5px 的按钮：按住、松手都在下一帧到位', async () => {
    fixture(`<button id="press" style="display:block;margin:140px 40px;width:160px;height:48px;border:0;background:#22c55e">Buy</button>`);
    r = rig();
    await r.until(() => stands('#press'));
    await r.settle(300);
    const el = $('#press');
    const sheet = new CSSStyleSheet(); // :active 没法在测试里装出来；样式表自己变了，和 :active 一样没有任何变更记录
    document.adoptedStyleSheets = [sheet];
    try {
      for (const [type, css] of [['pointerdown', '#press { transform: translateY(5px) }'], ['pointerup', '']] as const) {
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true }));
        sheet.replaceSync(css);
        await frame();
        r.p.beginFrame(performance.now());
        expect(found('#press')?.rect.y, type).toBeCloseTo(rectOf(el).y, 1);
        await r.settle(200);
      }
    } finally {
      document.adoptedStyleSheets = [];
    }
  });

  const CHIP = '<div style="width:60px;height:40px;background:#cbd5e1"></div>';
  it.each([['动的是卡片自己', CHIP], ['卡片外面各套一层，动的是那一层', `<div>${CHIP}</div>`]])('一屏卡片一起动（%s）：每一帧最多多量几回；动的是淡入淡出、换颜色，或者里面没有能站的，一回也不多量', async (_, chip) => {
    fixture(`<style>.row > div { transition: transform .5s, opacity .5s, background-color .5s } .row.go > div { transform: translateY(6px) } .row.dim > div { opacity: .6; background-color: #eee } #plain { transition: transform .5s } #plain.go { transform: translateY(20px) }</style>
      <div class="row" style="display:flex;flex-wrap:wrap;gap:24px;padding:40px">${chip.repeat(30)}</div><p id="plain">Some words</p>`);
    r = rig();
    await r.until((s) => s.platforms.filter((p) => p.walkableSegments.length > 0).length >= 30);
    await r.settle(1500);
    const most = async (): Promise<number> => {
      const count = counting();
      let n = 0;
      try {
        for (let i = 0; i < 24; i++) {
          await frame();
          const was = count.reads();
          r?.p.beginFrame(performance.now());
          n = Math.max(n, count.reads() - was);
        }
      } finally {
        count.stop();
      }
      return n;
    };
    $('.row').classList.add('go');
    const all = await most();
    expect(all).toBeGreaterThan(0);
    expect(all).toBeLessThanOrEqual(8);
    await r.settle(800);
    $('.row').classList.add('dim');
    $('#plain').classList.add('go');
    expect(await most()).toBe(0);
  });

  it('没完没了上下浮着的卡片、走马灯：鼠标划过也不去追，记着的位置不一跳一跳', async () => {
    fixture(`<style>@keyframes pawge-test-float { 50% { transform: translateY(-20px) } } #float { animation: pawge-test-float 3s ease-in-out infinite }</style>
      <div id="float" style="${CARD};margin:120px 40px"><p id="p">words</p><b id="b">more</b></div>`);
    r = rig();
    await r.until(() => stands('#float'));
    await r.settle(300);
    const jumps: number[] = [];
    let last = found('#float')?.rect.y ?? 0;
    for (let i = 0; i < 6; i++) {
      const [from, to] = i % 2 ? [$('#p'), $('#b')] : [$('#b'), $('#p')];
      to.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true, relatedTarget: from }));
      for (const t0 = performance.now(); performance.now() - t0 < 350;) {
        await frame();
        r.p.beginFrame(performance.now());
        const y = found('#float')?.rect.y ?? last;
        if (Math.abs(y - last) > 1) jumps.push(y - last);
        last = y;
      }
    }
    expect(jumps).toEqual([]);
  });

  it('宠物正借这张卡片做动作，鼠标碰到里面的按钮：不把动作里的位置记成它的，做完还在原处', async () => {
    fixture(`<div id="card" style="${CARD};margin:120px 40px;padding:10px"><button id="in" style="width:140px;height:40px;border:0;background:#1f6feb">x</button></div>`);
    r = rig();
    await r.until(() => stands('#card', '#in'));
    await r.settle(300);
    const y = rectOf($('#in')).y;
    const id = r.idOf($('#card')) ?? expect.fail('no id');
    r.frozen.add(id);
    const act = $('#card').animate([{ transform: 'translateY(-14px)' }, { transform: 'translateY(-14px)' }], { duration: 5000, composite: 'add' });
    await r.settle(100);
    $('#in').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true, relatedTarget: document.body }));
    await r.settle(300);
    expect(found('#in')?.rect.y).toBeCloseTo(y, 0);
    act.cancel();
    r.frozen.delete(id);
    await r.settle(300);
    expect(found('#in')?.rect.y).toBeCloseTo(y, 0);
  });

  it('宠物正借第一张卡片做动作，外面那层滑开：别的卡片不跟着动作里的偏移走', async () => {
    const card = (id: string): string => `<div id="${id}" style="width:120px;height:60px;background:#fff;border:1px solid #999"></div>`;
    fixture(`<style>#wrap { transition: transform .4s linear } #wrap.out { transform: translateX(120px) }</style>
      <div id="wrap" style="margin:140px 40px 0;display:flex;gap:24px">${['a', 'b', 'c'].map(card).join('')}</div>`);
    r = rig();
    await r.until(() => stands('#a', '#b', '#c'));
    await r.settle(300);
    r.frozen.add(r.idOf($('#a')) ?? expect.fail('a'));
    const act = $('#a').animate([{ transform: 'translateY(-14px)' }, { transform: 'translateY(-14px)' }], { duration: 5000, composite: 'add' });
    $('#wrap').classList.add('out');
    const seen = await trail(['#b', '#c'], 300);
    act.cancel();
    expect(seen.moved).toBeGreaterThan(40);
    expect(seen.off).toBeLessThanOrEqual(0.5);
  });

  it('在网页组件（open shadow root）里面动的也跟', async () => {
    fixture('<div id="host" style="position:absolute;left:0;top:100px;width:400px;height:300px"></div>');
    const root = $('#host').attachShadow({ mode: 'open' });
    root.innerHTML = `<style>#card { transition: transform .4s }</style><div id="card" style="${CARD};margin:60px 20px"></div><button id="press" style="margin:0 20px;width:120px;height:40px;border:0;background:#1f6feb">x</button>`;
    const [card, press] = ['#card', '#press'].map((sel) => root.querySelector<HTMLElement>(sel) ?? expect.fail(sel)) as [HTMLElement, HTMLElement];
    r = rig();
    const at = (el: Element): number => r?.platformOf(el)?.rect.y ?? Number.NaN;
    await r.until(() => (r?.platformOf(card)?.walkableSegments.length ?? 0) > 0 && (r?.platformOf(press)?.walkableSegments.length ?? 0) > 0);
    await r.settle(300);
    const sheet = new CSSStyleSheet();
    root.adoptedStyleSheets = [sheet];
    press.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    sheet.replaceSync('#press { transform: translateY(5px) }');
    await r.settle(60);
    expect(at(press)).toBeCloseTo(rectOf(press).y, 0);
    sheet.replaceSync('#card { transform: translateY(-20px) }');
    let [off, moved] = [0, 0];
    const start = rectOf(card).y;
    for (const t0 = performance.now(); performance.now() - t0 < 600;) {
      await frame();
      const before = rectOf(card).y;
      r.p.beginFrame(performance.now());
      off = Math.max(off, beyond(at(card), before, rectOf(card).y));
      moved = Math.max(moved, Math.abs(rectOf(card).y - start));
    }
    expect(moved).toBeGreaterThan(15);
    expect(off).toBeLessThanOrEqual(0.5);
  });

  it('几百样东西同一帧开始动（骨架屏、一个字一个字淡入的标题）：不挨个去问，能站的照样跟', async () => {
    fixture(`<style>@keyframes pawge-test-rise { from { transform: translateY(12px) } } .rise i, .rise .card { animation: pawge-test-rise .5s } i { display: inline-block; width: 6px; height: 6px }</style>
      <div id="all"><div class="card" id="card" style="${CARD};margin:100px 40px 20px"></div>${Array.from({ length: 5 }, () => `<div class="card" style="display:inline-block;margin:6px;width:60px;height:40px;background:#cbd5e1"></div>`).join('')}<p>${'<i></i>'.repeat(230)}</p></div>`);
    r = rig();
    await r.until(() => stands('#card'));
    await r.settle(600);
    let asked = 0;
    const real = Element.prototype.getAnimations; // eslint-disable-line @typescript-eslint/unbound-method
    Element.prototype.getAnimations = function (this: Element, ...args) {
      asked++;
      return real.apply(this, args);
    };
    try {
      // 浏览器自己有时晚一帧才说动画开始了：从它说的那一帧看起
      const begun = new Promise((done) => $('#card').addEventListener('animationstart', done, { once: true }));
      $('#all').classList.add('rise');
      await begun;
      const seen = await trail(['#card'], 700);
      expect(seen.moved).toBeGreaterThan(8);
      expect(seen.off).toBeLessThanOrEqual(0.5);
      expect(asked).toBeLessThan(60);
    } finally {
      Element.prototype.getAnimations = real;
    }
  });
});
