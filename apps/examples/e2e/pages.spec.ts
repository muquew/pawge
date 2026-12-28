import { expect, test } from '@playwright/test';

/**
 * 真网页上的站位：单标签接入，两只官方宠物，页面怎么被看懂也算在里面。
 * （行为规则表 describeBehaviourConformance 用的是手写的快照，感知把网页看错了它发现不了。）
 */

const BAR = '<div style="height:44px;background:#1a73e8"><button>文件</button><button>编辑</button><button>插入</button></div>';
const CANVAS = '<canvas style="display:block;flex:1;width:100%;min-width:0;min-height:0;background:#eef"></canvas>';
const SIDE = '<div style="width:48px;background:#f3f4f6"></div>';

for (const [name, body] of [
  ['上面一条工具栏', `${BAR}${CANVAS}`],
  ['上面、左边各一条工具栏', `${BAR}<div style="flex:1;display:flex;min-height:0">${SIDE}${CANVAS}</div>`],
  ['上面工具栏、底下状态栏', `${BAR}${CANVAS}<div style="height:24px;background:#f3f4f6"></div>`],
  ['左右两块画布', `${BAR}<div style="flex:1;display:flex;min-height:0">${CANVAS}${CANVAS}</div>`],
  ['画布一秒后才变大', `${BAR}<canvas id="late" width="300" height="150" style="display:block;background:#eef"></canvas><script>setTimeout(() => { const c = document.getElementById('late'); c.width = innerWidth; c.height = innerHeight - 44; }, 1000)</script>`],
] as const) {
  test(`整块画布的应用，${name}：两只宠物一直在窗口里，不掉到下沿外面等着`, async ({ page }) => {
    await page.route('**/canvas-app.html', (r) =>
      r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html lang="zh"><meta charset="utf-8"><title>画布应用</title><style>html,body{margin:0;height:100%;overflow:hidden}</style><body><div style="height:100vh;display:flex;flex-direction:column">${body}</div><script src="/pawge.iife.js" data-pets="bookmark,chameleon" defer></script></body></html>`,
      }),
    );
    // 正式版的舞台是关着的：量位置要在它建起来以前改成打开的
    await page.addInitScript(() => {
      const attach: (this: Element, init: ShadowRootInit) => ShadowRoot = Reflect.get(Element.prototype, 'attachShadow');
      Element.prototype.attachShadow = function (init) {
        return attach.call(this, { ...init, mode: 'open' });
      };
    });
    await page.goto('/canvas-app.html');
    /** 每只宠物的画布有没有露在窗口里 */
    const shown = (): Promise<boolean[]> =>
      page.evaluate(() =>
        [...(document.querySelector('pawge-stage-host')?.shadowRoot?.querySelectorAll('.pawge-slot') ?? [])].map((slot) => {
          const r = slot.querySelector('canvas')?.getBoundingClientRect();
          return r !== undefined && r.width > 0 && r.top < window.innerHeight - 8 && r.bottom > 8 && r.left < window.innerWidth - 8 && r.right > 8;
        }),
      );
    await expect.poll(shown, { timeout: 15_000 }).toEqual([true, true]);
    const seen: boolean[][] = [];
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(200);
      seen.push(await shown());
    }
    for (const pet of [0, 1]) {
      const row = seen.map((s) => s[pet] === true);
      expect(row.filter((x) => !x).length, row.map((x) => (x ? '在' : '无')).join('')).toBeLessThan(5);
    }
  });
}
