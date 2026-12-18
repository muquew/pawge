import { expect, test, type Page } from '@playwright/test';

/**
 * Chaos & Soak（蓝图第 10 章阶段 5 准出、11.1、11.2；实施计划 P5.5）。
 *
 * - 浸泡：两只旗舰宠物同屏，混沌注入器一轮接一轮地跑（React 高频重渲染、随机点击、复制校验、拎起打断、
 *   偶发帧异常），每轮之后采样：两只都健康、零 fault 诊断、复制零差异、沙箱零问题；结束后资源计数
 *   回到基线以内，Chromium 上强制回收后的 JS 堆不持续增长。时长默认 2 分钟，`PAWGE_SOAK_MINUTES` 可调长。
 * - 循环挂载卸载：整套 Pawge `unmount()` / `mount()` 反复 20 轮，每次卸载后宿主 DOM 与开始前逐项恒等、
 *   舞台不在页面上、资源计数回到第一次卸载后的水平（蓝图 11.1“循环挂载卸载零内存增长”）。
 */

const SOAK_MS = Number(process.env['PAWGE_SOAK_MINUTES'] ?? '2') * 60_000;

async function open(page: Page, query: string): Promise<{ pageErrors: string[] }> {
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(`console: ${m.text()}`);
  });
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__pawgeStudio !== undefined);
  await page.evaluate(() => window.__pawgeStudio?.ready);
  return { pageErrors };
}

interface Census {
  readonly leak: Record<string, number>;
  readonly canvases: number;
  readonly stages: number;
  readonly healthy: boolean[];
  readonly faults: string[];
}

const census = (page: Page): Promise<Census> =>
  page.evaluate(() => {
    const s = window.__pawgeStudio;
    const leak = window.__pawgeLeak;
    if (!s || !leak) throw new Error('studio or leak guard missing');
    const host = document.querySelector('pawge-stage-host');
    return {
      leak: leak.outstanding(),
      canvases: host?.shadowRoot?.querySelectorAll('canvas').length ?? 0,
      stages: document.querySelectorAll('pawge-stage-host').length,
      healthy: s.pawge.getStatus().slots.map((x) => x.healthy),
      faults: s.pawge
        .getDiagnostics()
        .recentEvents.filter((e) => e.level === 'fault' && !e.detail.includes('studio injected fault'))
        .map((e) => `${e.code} ${e.detail}`),
    };
    // 混沌注入器故意注入的帧异常不算：它们由熔断器当帧回滚，正是要验的路径
  });

/** Chromium：强制垃圾回收后读 JS 堆占用；其他引擎没有对应接口，返回 null */
async function heapAfterGc(page: Page, browserName: string): Promise<number | null> {
  if (browserName !== 'chromium') return null;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('Performance.enable');
  const { metrics } = await cdp.send('Performance.getMetrics');
  await cdp.detach();
  return metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? null;
}

/**
 * 在几秒内多次采样余量。宠物活着时手上挂着一帧回调、一个计时器或一个排队中的空闲回调是正常的在途工作
 * （CI 的软件渲染下动画占满主线程，空闲回调可能整段排着），片刻后就还回去。
 * 所以基线取窗口内的最大值（稳态在途上限），结束时取最小值：真泄漏只增不减，结束时任一次采样都超出基线
 */
async function sampledLeak(page: Page, pick: 'min' | 'max', samples = 6, gapMs = 500): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (let i = 0; i < samples; i++) {
    if (i > 0) await page.waitForTimeout(gapMs);
    const { leak } = await census(page);
    for (const [kind, n] of Object.entries(leak)) out[kind] = out[kind] === undefined ? n : Math[pick](out[kind], n);
  }
  return out;
}
const settledLeak = (page: Page): Promise<Record<string, number>> => sampledLeak(page, 'min');

/**
 * 结构上恒为常数的在途句柄：感知层每页只有一个 IdleRunner，它任何时刻至多挂一个空闲回调（带 500ms 超时，必定按时执行）。
 * 页面仍在变化（宠物还在走、混沌区刚停）时它会一片接一片地排，采样窗口里始终看得到这 1 个；超过 1 才说明有泄漏
 */
const IN_FLIGHT_CAP: Readonly<Record<string, number>> = { idleCallback: 1 };

function expectWithinBaseline(after: Record<string, number>, base: Record<string, number>, label: string): void {
  for (const [kind, n] of Object.entries(after)) {
    const allowed = Math.max(base[kind] ?? 0, IN_FLIGHT_CAP[kind] ?? 0);
    expect(n, `${label}：${kind}（基线 ${String(base[kind] ?? 0)}，上限 ${String(allowed)}）`).toBeLessThanOrEqual(allowed);
  }
}

/**
 * 多出来的监听明细（按出现次数比较）。Studio 控制面板是 React 写的：宠物列表变化时它重建下拉框，
 * React 会给每个表单控件单独挂 `invalid` 监听，这是宿主界面自己的，不算 Pawge 的残留
 */
function listenerDelta(now: string[], base: string[]): string[] {
  const parse = (list: string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const l of list) {
      const [, key = l, n = '1'] = /^(.*?)(?: ×(\d+))?$/.exec(l) ?? [];
      if (/^HTML(Select|Input|TextArea)Element:invalid$/.test(key)) continue;
      m.set(key, (m.get(key) ?? 0) + Number(n));
    }
    return m;
  };
  const b0 = parse(base);
  return [...parse(now)].filter(([k, n]) => n > (b0.get(k) ?? 0)).map(([k, n]) => `${k} ${String(b0.get(k) ?? 0)} -> ${String(n)}`);
}

test.describe('Chaos & Soak（阶段 5 准出）', () => {
  test(`浸泡：两只旗舰宠物 + 混沌注入连续 ${String(SOAK_MS / 60_000)} 分钟，全程健康、零 fault，资源与堆不增长`, { tag: '@slow' }, async ({ page, browserName }) => {
    test.setTimeout(SOAK_MS + 240_000);
    const { pageErrors } = await open(page, '?kinds=bookmark,chameleon&leak=1');
    // 混沌区滚到视口中央：感知只登记视口附近的目标
    await page.evaluate(() => {
      document.querySelector('#pg-chaos')?.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(3000);
    const base = await census(page);
    const baseLeak = await sampledLeak(page, 'max');
    const heap0 = await heapAfterGc(page, browserName);
    expect(base.healthy).toEqual([true, true]);

    const started = Date.now();
    let rounds = 0;
    let skills = 0;
    while (Date.now() - started < SOAK_MS) {
      // 两只轮流：书签精灵的抠字与变色龙的舌卷字都是最深一档（代理字块）的技能，打在混沌区被高频重渲染的标题上
      const [slotId, skillId] = rounds % 2 === 0 ? ['slot-1', 'pluck-glyph'] : ['slot-2', 'tongue-glyph'];
      const stats = await page.evaluate(
        ([id, skill]) => {
          const s = window.__pawgeStudio;
          if (!s) throw new Error('studio missing');
          return s.chaos({ runs: 6, slotId: id, skillId: skill, faultEvery: 3 });
        },
        [slotId, skillId] as const,
      );
      rounds++;
      skills += stats.started;
      const where = await page.evaluate((id) => {
        const s = window.__pawgeStudio;
        const st = s?.pets.get(id)?.getInspectState?.();
        return `${String(st?.stance)} ${String(st?.action)} ${JSON.stringify(s?.pets.get(id)?.getBounds?.() ?? null)}`;
      }, slotId);
      test.info().annotations.push({ type: 'soak-round', description: `${slotId} ${skillId}: started ${String(stats.started)}/${String(stats.runs)}, timeouts ${String(stats.timeouts)}, copies ${String(stats.copies)}, faults ${String(stats.faults)} | ${where}` });
      expect(stats.frameworkErrors, `第 ${String(rounds)} 轮`).toEqual([]);
      expect(stats.copyMismatches, `第 ${String(rounds)} 轮`).toBe(0);
      expect(stats.sandboxIssues, `第 ${String(rounds)} 轮`).toEqual([]);
      const now = await census(page);
      expect(now.healthy, `第 ${String(rounds)} 轮后两只都健康`).toEqual([true, true]);
      expect(now.stages).toBe(1);
      expect(now.faults, `第 ${String(rounds)} 轮`).toEqual([]);
    }
    expect(skills).toBeGreaterThan(rounds * 3);

    // 等过渡动画、气泡、粒子与空闲回收都走完，再与基线对比；
    // Studio 等技能结局的守候计时器最长 8s（点播被拒重试时每次一个），也等它们到点
    await page.waitForTimeout(9000);
    const end = await census(page);
    expectWithinBaseline(await settledLeak(page), baseLeak, '浸泡结束');
    // 每个槽位至多 body + 一张正在用的效果层（宠物此刻可能正自主施放技能）；严禁越积越多
    expect(end.canvases).toBeLessThanOrEqual(end.healthy.length * 2);
    const heap1 = await heapAfterGc(page, browserName);
    if (heap0 !== null && heap1 !== null) {
      test.info().annotations.push({ type: 'soak-heap', description: `${(heap0 / 1e6).toFixed(1)}MB -> ${(heap1 / 1e6).toFixed(1)}MB over ${String(rounds)} rounds / ${String(skills)} skills` });
      // 容许缓存与 JIT 的一次性增长，不容许随时长线性增长
      expect(heap1, `JS 堆 ${(heap0 / 1e6).toFixed(1)}MB -> ${(heap1 / 1e6).toFixed(1)}MB`).toBeLessThan(heap0 * 1.3 + 4e6);
    }
    expect(pageErrors).toEqual([]);
  });

  test('循环挂载卸载 20 轮：每次卸载后宿主 DOM 恒等、舞台离场、资源计数回到首次卸载水平', async ({ page, browserName }) => {
    test.setTimeout(240_000);
    const { pageErrors } = await open(page, '?kinds=bookmark,chameleon&leak=1');
    await page.waitForTimeout(1500);
    const before = await page.evaluate(() => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      return s.domSnapshot();
    });
    const cycle = (): Promise<{ diff: string[]; stages: number; leak: Record<string, number>; listeners: string[] }> =>
      page.evaluate(async (snap) => {
        const s = window.__pawgeStudio;
        const leak = window.__pawgeLeak;
        if (!s || !leak) throw new Error('studio or leak guard missing');
        await s.pawge.unmount();
        s.pets.clear();
        // 卸载后留给已排队的空闲回调与收尾计时器一拍
        await new Promise((r) => setTimeout(r, 200));
        const out = { diff: s.domDiff(snap), stages: document.querySelectorAll('pawge-stage-host').length, leak: leak.outstanding() as Record<string, number>, listeners: leak.listeners() };
        await s.pawge.mount();
        await s.addDummy('bookmark');
        await s.addDummy('chameleon');
        await new Promise((r) => setTimeout(r, 400));
        return out;
      }, before);

    const first = await cycle();
    expect(first.diff).toEqual([]);
    expect(first.stages).toBe(0);
    const heap0 = await heapAfterGc(page, browserName);
    for (let i = 0; i < 19; i++) {
      const r = await cycle();
      expect(r.diff, `第 ${String(i + 2)} 轮`).toEqual([]);
      expect(r.stages, `第 ${String(i + 2)} 轮`).toBe(0);
      const extra = listenerDelta(r.listeners, first.listeners);
      expect(extra, `第 ${String(i + 2)} 轮卸载后多出的监听`).toEqual([]);
      const { listener: _l, ...others } = r.leak;
      expectWithinBaseline(others, first.leak, `第 ${String(i + 2)} 轮卸载后`);
    }
    const status = await page.evaluate(() => window.__pawgeStudio?.pawge.getStatus().slots.map((x) => `${x.petId}:${String(x.healthy)}`) ?? []);
    expect(status).toEqual(['bookmark:true', 'chameleon:true']);
    const heap1 = await heapAfterGc(page, browserName);
    if (heap0 !== null && heap1 !== null) {
      test.info().annotations.push({ type: 'cycle-heap', description: `${(heap0 / 1e6).toFixed(1)}MB -> ${(heap1 / 1e6).toFixed(1)}MB` });
      expect(heap1, `JS 堆 ${(heap0 / 1e6).toFixed(1)}MB -> ${(heap1 / 1e6).toFixed(1)}MB`).toBeLessThan(heap0 * 1.3 + 4e6);
    }
    expect(pageErrors).toEqual([]);
  });
});
