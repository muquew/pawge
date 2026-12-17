import { expect, test, type Page } from '@playwright/test';

/**
 * 阶段 4 准出（实施计划 P4.4，蓝图 2.3、7.1、8.3、11.4）：两只旗舰宠物异构同屏。
 * 夹具是 strict.html：一页普通内容，叠加 `img-src 'none'; connect-src 'none'; require-trusted-types-for 'script'` 等超严苛 CSP。
 */

interface Probe {
  readonly x: number;
  readonly y: number;
  readonly anchor: string | null;
  readonly stance: string | null;
  readonly intent: string | null;
}

/** 无 GPU 的无头浏览器可能拿不到 WebGL2：此时 3D 方案切换必须明确失败并留在原方案，而不是黑屏 */
function hasWebGL2(page: Page): Promise<boolean> {
  return page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
}

async function open(page: Page, query = ''): Promise<{ consoleErrors: string[]; requests: string[] }> {
  const consoleErrors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('console', (m) => {
    // WebGL 上下文泄漏时浏览器会警告“too many active WebGL contexts”：警告也算
    // Firefox 会按 img-src 'none' 拦下浏览器自己发起的 /favicon.ico 请求并报错：那是浏览器界面行为，不是页面或 Pawge 的资源
    if (/favicon\.ico/.test(m.text())) return;
    if (m.type() === 'error' || (m.type() === 'warning' && /too many active webgl contexts|context lost/i.test(m.text()))) consoleErrors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('request', (r) => {
    if (!r.url().endsWith('/favicon.ico')) requests.push(r.url());
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __hostErrors: string[] };
    w.__hostErrors = [];
    window.addEventListener('error', (e) => w.__hostErrors.push(`error:${e.message}`));
    window.addEventListener('unhandledrejection', (e) => w.__hostErrors.push(`rejection:${String(e.reason)}`));
  });
  await page.goto(`/strict.html${query}`);
  await page.waitForFunction(() => window.__pawgeStudio !== undefined);
  await page.evaluate(() => window.__pawgeStudio?.ready);
  return { consoleErrors, requests };
}

function hostErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __hostErrors: string[] }).__hostErrors);
}

function probe(page: Page, slotId: string): Promise<Probe | null> {
  return page.evaluate((id) => {
    const pet = window.__pawgeStudio?.pets.get(id);
    const st = pet?.getInspectState?.();
    const r = document.getElementById('strict-card')?.getBoundingClientRect();
    if (!st || !r) return null;
    // 站在卡片上：脚底（position）贴着卡片顶边，且落在卡片宽度以内
    const onCard = Math.abs(st.position.y - r.y) < 4 && st.position.x >= r.x && st.position.x <= r.x + r.width;
    return { x: st.position.x, y: st.position.y, anchor: onCard ? 'card' : null, stance: st.stance, intent: st.intent ?? null };
  }, slotId);
}

/** 把宠物从卡片顶边上方某个横坐标处松手（模拟拎起再放下） */
async function dropOnCard(page: Page, slotId: string, fx: number): Promise<void> {
  await page.evaluate(
    ({ id, f }) => {
      const r = document.getElementById('strict-card')?.getBoundingClientRect();
      const pet = window.__pawgeStudio?.pets.get(id);
      if (r && pet) pet.dropAt(r.x + r.width * f, r.y - 24); // 从卡片上方松手：脚底若已越过顶边，会落到卡片里面的标题上
    },
    { id: slotId, f: fx },
  );
}

test.describe('异构共存与热切换（P4.4）', () => {
  test('超严苛 CSP：书签精灵与像素变色龙同屏零违规、零外部资源，2D 方案都画出像素，3D 方案健康（无 WebGL2 时明确失败并留在原方案）', async ({ page }) => {
    const { consoleErrors, requests } = await open(page);
    await page.waitForTimeout(2500);
    const inkOf = (id: string): Promise<number | null> => page.evaluate((s) => window.__pawgeStudio?.bodyInk(s) ?? null, id);
    expect(await inkOf('slot-1')).toBeGreaterThan(200); // 书签精灵 2D 骨骼
    expect(await inkOf('slot-2')).toBeGreaterThan(200); // 像素变色龙
    const webgl2 = await hasWebGL2(page);
    for (const variant of ['vector', 'toon3d', 'rig']) {
      expect(await page.evaluate((v) => window.__pawgeStudio?.setVariant('slot-1', v), variant), variant).toBe(variant !== 'toon3d' || webgl2);
      await page.waitForTimeout(800);
      if (variant !== 'toon3d') expect(await inkOf('slot-1'), variant).toBeGreaterThan(200);
    }
    const result = await page.evaluate(() => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      const host = document.querySelector('pawge-stage-host');
      const shadow = host?.shadowRoot ?? null;
      return {
        csp: s.cspViolations.filter((v) => !v.endsWith('/favicon.ico')),
        slots: s.pawge.getStatus().slots.map((x) => ({ petId: x.petId, healthy: x.healthy })),
        imgs: (shadow?.querySelectorAll('img, image, picture, video').length ?? -1) + document.querySelectorAll('img').length,
        inlineStyles: shadow?.querySelectorAll('style').length ?? -1,
        resources: performance.getEntriesByType('resource').map((e) => e.name),
      };
    });
    expect(result.csp).toEqual([]);
    expect(result.slots).toEqual([
      { petId: 'bookmark', healthy: true },
      { petId: 'chameleon', healthy: true },
    ]);
    expect(result.imgs).toBe(0);
    expect(result.inlineStyles).toBe(0);
    // 只有页面自身的脚本与样式表：没有 data: / blob: / 图片 / 字体 / 网络请求
    const origin = new URL(page.url()).origin;
    for (const url of [...requests, ...result.resources]) expect(url.startsWith(`${origin}/`), url).toBe(true);
    for (const url of requests) expect(url, url).toMatch(/\.(html|js|css)(\?|$)/);
    expect(consoleErrors).toEqual([]);
    expect(await hostErrors(page)).toEqual([]);
  });

  test('并坐与社交：两只放到同一张宽卡片的同一点，软排斥错开 ≥ 64px，并互相打招呼', async ({ page }) => {
    test.setTimeout(120_000);
    // 打招呼可能在两只一出生、离得够近时就发生（之后 90s 冷却）：从页面一开始就在页面里逐 50ms 记录意图
    await page.addInitScript(() => {
      const w = window as unknown as { __greeted: boolean };
      w.__greeted = false;
      setInterval(() => {
        for (const pet of window.__pawgeStudio?.pets.values() ?? []) if (pet.getInspectState?.().intent === 'greetPeer') w.__greeted = true;
      }, 50);
    });
    await open(page);
    await page.waitForTimeout(1500);
    await dropOnCard(page, 'slot-1', 0.5);
    await dropOnCard(page, 'slot-2', 0.5);
    let sawSideBySide = false;
    let greeted = false;
    const log: string[] = [];
    const deadline = Date.now() + 80_000;
    while (Date.now() < deadline && !(sawSideBySide && greeted)) {
      const [a, b] = await Promise.all([probe(page, 'slot-1'), probe(page, 'slot-2')]);
      log.push(JSON.stringify([a, b]));
      if (a && b) {
        if (a.anchor === 'card' && b.anchor === 'card' && a.stance === 'grounded' && b.stance === 'grounded' && Math.abs(a.x - b.x) >= 64) sawSideBySide = true;
        greeted = await page.evaluate(() => (window as unknown as { __greeted: boolean }).__greeted);
        // 被心智带走了就再放回来：断言的是“同台时会错开”，不是“永远待在卡片上”
        if (!sawSideBySide && (a.anchor !== 'card' || b.anchor !== 'card') && a.stance === 'grounded' && b.stance === 'grounded') {
          await dropOnCard(page, 'slot-1', 0.5);
          await dropOnCard(page, 'slot-2', 0.5);
        }
      }
      await page.waitForTimeout(150);
    }
    expect(sawSideBySide, log.slice(-40).join('\n')).toBe(true);
    expect(greeted).toBe(true);
    expect(await page.evaluate(() => window.__pawgeStudio?.pawge.getStatus().slots.every((s) => s.healthy))).toBe(true);
    expect(await hostErrors(page)).toEqual([]);
  });

  test('热切换 30 轮：旁边的宠物零串扰，资源零增长（leakGuard 归零到基线）', async ({ page }) => {
    test.setTimeout(240_000);
    const { consoleErrors } = await open(page, '?leak=1');
    await page.waitForTimeout(1000);
    // 一轮：换成书签精灵 -> 三套美术方案依次切换（含 canvas2d <-> webgl2 换上下文）-> 换回像素变色龙，共 2 次 6 步事务 + 3 次简化事务
    // 拿不到 WebGL2 的引擎上只轮换两套 2D 方案（3D 方案的失败回退由第一条用例覆盖）
    const variants = (await hasWebGL2(page)) ? ['toon3d', 'vector', 'rig'] : ['vector', 'rig'];
    const ok = Array.from({ length: variants.length + 2 }, () => true);
    const cycle = (): Promise<boolean[]> =>
      page.evaluate(async (vs) => {
        const s = window.__pawgeStudio;
        if (!s) throw new Error('studio missing');
        const out: boolean[] = [];
        out.push(await s.swapPet('slot-2', 'bookmark'));
        for (const v of vs) out.push(await s.setVariant('slot-2', v));
        out.push(await s.swapPet('slot-2', 'chameleon'));
        return out;
      }, variants);
    const census = (): Promise<{ leak: Record<string, number>; canvases: number; slots: string[]; neighbour: unknown }> =>
      page.evaluate(() => {
        const s = window.__pawgeStudio;
        const leak = window.__pawgeLeak;
        if (!s || !leak) throw new Error('studio or leak guard missing');
        const shadow = document.querySelector('pawge-stage-host')?.shadowRoot;
        const n = s.pets.get('slot-1');
        return {
          leak: leak.outstanding(),
          canvases: shadow?.querySelectorAll('canvas').length ?? -1,
          slots: s.pawge.getStatus().slots.map((x) => `${x.slotId}:${x.petId}:${String(x.healthy)}`),
          neighbour: n ? { petId: n.meta.id, variant: n.activeVariant ?? null, skills: n.getSkills?.().length ?? 0 } : null,
        };
      });

    expect(await cycle()).toEqual(ok);
    await page.waitForTimeout(1500);
    const base = await census();
    for (let i = 0; i < 30; i++) expect(await cycle(), `第 ${String(i + 1)} 轮`).toEqual(ok);
    // 等过渡动画、气泡、粒子与空闲回收都走完，再与基线对比
    await page.waitForTimeout(3000);
    const after = await census();
    expect(after.slots).toEqual(['slot-1:bookmark:true', 'slot-2:chameleon:true']);
    expect(after.neighbour).toEqual(base.neighbour);
    // 画布不随轮数累积：每个槽位至多 body + 一张正在用的效果层（采样那一刻宠物可能正自主施放技能）
    expect(after.canvases).toBeLessThanOrEqual(after.slots.length * 2);
    for (const [kind, n] of Object.entries(after.leak)) expect(n, `${kind}（基线 ${String(base.leak[kind] ?? 0)}）`).toBeLessThanOrEqual(base.leak[kind] ?? 0);
    // 旁边那只的宠物实例、方案、技能表从头到尾没变，30 轮里一直在原槽位生活
    expect(await page.evaluate(() => window.__pawgeStudio?.pets.get('slot-1')?.getInspectState?.().stance ?? null)).not.toBeNull();
    const diag = await page.evaluate(() => window.__pawgeStudio?.pawge.getDiagnostics().recentEvents.filter((e) => e.level === 'fault').map((e) => `${e.code} ${e.detail}`) ?? []);
    expect(diag).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(await hostErrors(page)).toEqual([]);
  });
});
