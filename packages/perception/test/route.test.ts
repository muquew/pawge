import { privacyViolations } from '@pawge/testkit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { $, cleanup, fixture, rig, type Rig } from './helpers.js';

let r: Rig | null = null;
let home = '';
beforeEach(() => {
  home = window.location.href;
});
afterEach(() => {
  r?.dispose();
  r = null;
  cleanup();
  window.history.replaceState(null, '', home);
});

const CARD = 'width:300px;height:60px;margin:10px;background:#fff;border:1px solid #ccc';
const cards = (n: number): HTMLElement[] => Array.from({ length: n }, () => Object.assign(document.createElement('div'), { style: CARD }));
const epoch = (): number => r?.p.getSnapshot().routeEpoch ?? NaN;
const swap = (): void => {
  $('#main').replaceChildren(...cards(5));
};
/** 做一件事，等事件都派发完，看切页代数加了几 */
async function counts(act: () => unknown, ms = 150): Promise<number> {
  const was = epoch();
  await act();
  await r?.settle(ms);
  return epoch() - was;
}
async function open(): Promise<void> {
  fixture(`<a id="jump" href="#s4">Section 4</a><main id="main">${cards(4).map((c) => c.outerHTML).join('')}</main><h2 id="s4" style="margin-top:1500px">Section 4</h2><div style="height:1500px"></div>`);
  r = rig();
  await r.until((s) => s.platforms.length >= 4);
}
const back = (): Promise<void> => new Promise((res) => {
  window.addEventListener('popstate', () => {
    res();
  }, { once: true });
  window.history.back();
});

/** 没有 Navigation API 的浏览器 */
async function without(run: () => Promise<void>): Promise<void> {
  const own = Object.getOwnPropertyDescriptor(window, 'navigation');
  Object.defineProperty(window, 'navigation', { value: undefined, configurable: true });
  try {
    await run();
  } finally {
    if (own) Object.defineProperty(window, 'navigation', own);
    else Reflect.deleteProperty(window, 'navigation');
  }
}
const known = (window as Partial<Pick<Window, 'navigation'>>).navigation !== undefined;

describe('换页看内容，不看地址里的零碎', () => {
  it('点页内链接、边滚边把章节或筛选条件写进地址：还是这一页', async () => {
    await open();
    expect(await counts(() => {
      $('#jump').click();
    })).toBe(0);
    expect(window.location.hash).toBe('#s4');
    expect(await counts(() => {
      for (let i = 0; i < 6; i++) window.history.replaceState(null, '', `#part-${String(i)}`);
      window.history.replaceState(null, '', '?at=3');
    })).toBe(0);
    expect(await counts(back)).toBe(0); // 从 #s4 退回来
    expect(r?.p.getSnapshot().signals.routeJustChanged).toBe(false);
  });

  it.runIf(known)('推入新路径、换了查询、退回去：各算一次；点的是眼前这一页、改写路径而内容没换，不算', async () => {
    await open();
    expect(await counts(() => {
      window.history.pushState(null, '', '/pawge-a');
    })).toBe(1);
    expect(r?.p.getSnapshot().signals.routeJustChanged).toBe(true);
    expect(await counts(() => {
      window.history.pushState(null, '', '/pawge-a?page=2');
    })).toBe(1);
    expect(await counts(back)).toBe(1);
    expect(await counts(back)).toBe(1);
    expect(await counts(() => {
      window.history.pushState({ again: true }, '', window.location.href);
    })).toBe(0);
    expect(await counts(() => {
      window.history.replaceState(null, '', '/pawge-next-article');
    })).toBe(0);
    // 跳到这篇的另一处再退回来，中间地址又改写过：始终是同一页
    expect(await counts(async () => {
      window.history.pushState(null, '', '#notes');
      window.history.replaceState(null, '', '/pawge-third-article?read=1');
      await back();
    })).toBe(0);
    if (r) expect(privacyViolations(r.p.getSnapshot())).toEqual([]);
    expect(JSON.stringify(r?.p.getSnapshot())).not.toContain('pawge-');
  });

  it.runIf(known)('# 后面写着路径的单页应用（#/…、#!…）：换路径、换查询算，同一路径里再写不算', async () => {
    await open();
    const push = (hash: string): Promise<number> => counts(() => {
      window.history.pushState(null, '', hash);
    });
    expect(await push('#/inbox')).toBe(1);
    expect(await push('#/inbox/7')).toBe(1);
    expect(await push('#/inbox/7?tab=files')).toBe(1);
    expect(await push('#/inbox/7?tab=files#end')).toBe(0);
    expect(await push('#!about')).toBe(1);
  });

  it.runIf(known)('地址和内容先后变，是同一次；一前一后换了两次路径，算两次', async () => {
    await open();
    expect(await counts(async () => {
      window.history.pushState(null, '', '/pawge-a');
      await r?.settle(300);
      swap();
    })).toBe(1);
    await r?.settle(1700);
    expect(await counts(async () => {
      swap();
      await r?.settle(200);
      window.history.pushState(null, '', '/pawge-b');
    })).toBe(1);
    await r?.settle(1700);
    expect(await counts(async () => {
      swap();
      await r?.settle(60);
      window.history.pushState(null, '', '/pawge-c');
      await r?.settle(200);
      swap();
      await r?.settle(60);
      window.history.pushState(null, '', '/pawge-d');
    })).toBe(2);
    await r?.settle(1700);
    // 登录后原地换到另一页（replace）：内容换了就是换了一页，只算一次
    expect(await counts(async () => {
      window.history.replaceState(null, '', '/pawge-e');
      await r?.settle(60);
      swap();
    })).toBe(1);
  }, 20000);

  it.runIf(known)('网慢：内容过两秒才换上来，还是那一次；紧接着的下一次跳转、退回去照样算', async () => {
    await open();
    expect(await counts(async () => {
      window.history.pushState(null, '', '/pawge-a');
      await r?.settle(1800);
      swap();
    })).toBe(1);
    expect(await counts(async () => {
      window.history.pushState(null, '', '/pawge-b');
      await r?.settle(60);
      swap(); // 先摆个占位的骨架
      await r?.settle(1800);
      swap(); // 数据到了
    })).toBe(1);
    expect(await counts(back)).toBe(1);
  }, 20000);

  it.runIf(known)('重定向：跳过去以后路径紧接着又改写一回，内容再晚些才来，只算一次', async () => {
    await open();
    expect(await counts(async () => {
      window.history.pushState(null, '', '/pawge-a');
      await r?.settle(60);
      window.history.replaceState(null, '', '/pawge-a/overview');
      await r?.settle(1800);
      swap();
    })).toBe(1);
  }, 20000);

  it.runIf(known).each([
    ['主内容连着外壳一起换', 'main'],
    ['没写 main', 'section'],
  ])('应用装在一层外壳里，登录后原地换到另一页（replace），%s：算一次；马上又点开一页，也算', async (_, tag) => {
    const shell = (): string => `<div class="shell"><${tag}>${cards(5).map((c) => c.outerHTML).join('')}</${tag}></div>`;
    fixture(`<div id="root">${shell()}</div>`);
    r = rig();
    await r.until((s) => s.platforms.length >= 4);
    expect(await counts(async () => {
      window.history.replaceState(null, '', '/pawge-home');
      await r?.settle(60);
      $('#root').innerHTML = shell();
    })).toBe(1);
    expect(await counts(() => {
      window.history.pushState(null, '', '/pawge-next');
    })).toBe(1);
  });

  it('关掉一个自己也写着 main 的预览窗：页面原来的主内容还在，不是换页', async () => {
    await open();
    $('#fixture').insertAdjacentHTML('beforeend', `<div id="preview"><div><main><div style="${CARD}">letter</div></main></div></div>`);
    await r?.settle(200);
    expect(await counts(() => {
      $('#preview').remove();
    })).toBe(0);
  });

  it('没有 Navigation API 的浏览器：页内跳转一次也不算，退回另一个路径只算一次；网页悄悄推入、改写过地址也不误报', async () => {
    await without(async () => {
      await open();
      window.history.pushState(null, '', '/pawge-a?x=1');
      expect(await counts(() => undefined)).toBe(0);
      window.history.replaceState(null, '', '/pawge-a?x=2');
      await r?.settle(60);
      expect(await counts(() => {
        $('#jump').click();
      })).toBe(0);
      expect(await counts(back)).toBe(0);
      expect(await counts(back)).toBe(1);
      expect(await counts(() => {
        window.location.hash = '#/inbox';
      })).toBe(1);
      expect(await counts(back)).toBe(1);
      // 刚退回来就点开另一页：推入没有事件，靠换上来的内容认
      await r?.settle(1600);
      expect(await counts(() => {
        window.history.pushState(null, '', '/pawge-b');
        swap();
      })).toBe(1);
    });
  }, 20000);
});
