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

/** 一帧帧看 ms 毫秒：快照里的上沿和真的差过多少（最大），这段时间里它真的挪过多少 */
async function trail(sels: readonly string[], ms: number): Promise<{ off: number; moved: number; gone: number }> {
  const start = sels.map((sel) => rectOf($(sel)));
  let [off, moved, gone] = [0, 0, 0];
  for (const t0 = performance.now(); performance.now() - t0 < ms;) {
    await frame();
    r?.p.beginFrame(performance.now());
    for (const [i, sel] of sels.entries()) {
      const [real, was] = [rectOf($(sel)), start[i] ?? rectOf($(sel))];
      const q = found(sel);
      if (!q || q.walkableSegments.length === 0) {
        gone++;
        continue;
      }
      off = Math.max(off, Math.abs(q.rect.y - real.y), Math.abs(q.rect.x - real.x));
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

  it('一屏卡片一起动：每一帧最多多量几回；动的是淡入淡出、换颜色，或者里面没有能站的，一回也不多量', async () => {
    fixture(`<style>.row > div { transition: transform .5s, opacity .5s, background-color .5s } .row.go > div { transform: translateY(6px) } .row.dim > div { opacity: .6; background-color: #eee } #plain { transition: transform .5s } #plain.go { transform: translateY(20px) }</style>
      <div class="row" style="display:flex;flex-wrap:wrap;gap:24px;padding:40px">${Array.from({ length: 30 }, () => '<div style="width:60px;height:40px;background:#cbd5e1"></div>').join('')}</div><p id="plain">Some words</p>`);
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
});
