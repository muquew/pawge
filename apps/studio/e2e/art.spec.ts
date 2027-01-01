import { expect, test, type Page } from '@playwright/test';

/**
 * 留档截图：按区域截整页，而不是截元素。元素截图要等元素“静止”，预览格里的宠物一直在动，
 * CI 负载高时会等到超时；截图只是给人看的产物，不该成为失败点。
 */
async function snapshot(page: Page, selector: string, name: string): Promise<void> {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'start' });
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, window.innerHeight - r.y) };
  }, selector);
  if (!box || box.width <= 0 || box.height <= 0) return;
  // WebGL 格子在 CI 的软件渲染下偶尔迟迟交不出帧，截图会一直等：限时 10s，截不到只记一条注解
  await page.screenshot({ path: test.info().outputPath(name), clip: box, caret: 'initial', animations: 'allow', timeout: 10_000 }).catch((err: unknown) => {
    test.info().annotations.push({ type: 'screenshot-skipped', description: `${name}: ${String(err).split('\n')[0] ?? ''}` });
  });
}

/**
 * 美术与后端对比台（蓝图 9.2 第 3 条、实施计划 P3.8 验收）：四种 2D 后端并排展示 dummy-box 化身；
 * 全部姿态与全部表情矩阵都能画出来；页面在严苛 CSP 下零报错。
 */

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto('/art.html');
  await page.waitForFunction(() => window.__pawgeArt !== undefined);
  return errors;
}

function report(page: Page): Promise<Array<{ key: string; backend: string; size: number; painted: boolean; unsupported: boolean }>> {
  return page.evaluate(() => window.__pawgeArt?.engine.report() ?? []);
}

test.describe('Studio 美术与后端对比台（P3.8）', () => {
  test('验收：四种 2D 后端并排展示 dummy-box（80 / 120px × 亮暗背景），每格都画出了躯体', async ({ page }) => {
    const errors = await open(page);
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:')).length).toBe(16);
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:') && !c.painted).map((c) => c.key), { timeout: 5000 }).toEqual([]);
    expect(new Set((await report(page)).map((c) => c.backend))).toEqual(new Set(['vector', 'rig', 'pixel', 'atlas']));
    // 换姿态、加 240px、开剪影仍然全部画出
    await page.locator('#art-pose').selectOption('wave');
    await page.getByLabel('240px').check();
    await page.locator('#art-silhouette').check();
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:')).length).toBe(24);
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:') && !c.painted).length, { timeout: 5000 }).toBe(0);
    // 先断言零报错再截图：Playwright 截图会注入隐藏光标的样式，WebKit 在严苛 CSP 下会为它记一条拒绝日志
    expect(errors).toEqual([]);
    await snapshot(page, '#art-compare', 'compare.png');
  });

  test('单一后端矩阵：全部姿态、全部表情都能画出', async ({ page }) => {
    const errors = await open(page);
    for (const backend of ['rig', 'pixel']) {
      await page.locator('#art-mode').selectOption('poses');
      await page.locator('#art-backend').selectOption(backend);
      await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('mx:dummy-box:poses') && c.backend === backend && c.painted).length, { timeout: 8000 }).toBe(35);
    }
    await page.locator('#art-mode').selectOption('expressions');
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('mx:dummy-box:expressions') && c.painted).length, { timeout: 8000 }).toBe(12);
    expect(errors).toEqual([]);
  });

  test('书签精灵：纸片躯体在每种尺寸、亮暗背景下都画出了躯体', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = await open(page);
    await page.locator('#art-subject').selectOption('bookmark');
    await page.getByLabel('240px').check();
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:bookmark:')).length).toBe(6);
    const pending = async (): Promise<string[]> => (await report(page)).filter((c) => c.key.startsWith('cmp:bookmark:') && !c.painted).map((c) => c.key);
    await expect.poll(pending, { timeout: 8000 }).toEqual([]);
    expect(new Set((await report(page)).filter((c) => c.key.startsWith('cmp:bookmark:')).map((c) => c.backend))).toEqual(new Set(['vector']));
    for (const pose of ['walk', 'wave', 'sleep', 'x-pageTurn']) {
      await page.locator('#art-pose').selectOption(pose);
      await expect.poll(async () => (await pending()).length, { timeout: 8000 }).toBe(0);
    }
    await page.locator('#art-pose').selectOption('idle');
    // 先断言零报错再截图：WebKit 下截图注入的光标样式会在严格 CSP 下留日志
    expect(errors).toEqual([]);
    await snapshot(page, '#art-compare', 'bookmark.png');
  });

  test('P4.3 像素变色龙：位打包像素方案的全部姿态与全部表情都能画出', async ({ page }) => {
    const errors = await open(page);
    await page.locator('#art-subject').selectOption('chameleon');
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:chameleon:') && c.painted).length, { timeout: 8000 }).toBe(4);
    expect(new Set((await report(page)).filter((c) => c.key.startsWith('cmp:chameleon:')).map((c) => c.backend))).toEqual(new Set(['pixel']));
    await page.locator('#art-mode').selectOption('poses');
    await page.locator('#art-backend').selectOption('pixel');
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('mx:chameleon:poses') && c.painted).length, { timeout: 8000 }).toBe(40);
    await page.locator('#art-mode').selectOption('expressions');
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('mx:chameleon:expressions') && c.painted).length, { timeout: 8000 }).toBe(14);
    expect(errors).toEqual([]);
    await snapshot(page, '#art-matrix', 'chameleon-expressions.png');
  });

  test('牧羊犬：三维身子的全部姿态与全部表情都能画出', async ({ page }) => {
    const errors = await open(page);
    // 无头的 Firefox 没有 WebGL2，三维的画不出来
    test.skip(!(await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null)), '这个浏览器没有 WebGL2');
    await page.locator('#art-subject').selectOption('sheepdog');
    await page.locator('#art-mode').selectOption('poses');
    const unpainted = async (of: string): Promise<string[] | null> => {
      const cells = (await report(page)).filter((c) => c.key.startsWith(`mx:sheepdog:${of}`));
      return cells.length === 0 ? null : cells.filter((c) => !c.painted || c.backend !== 'toon3d').map((c) => c.key);
    };
    await expect.poll(() => unpainted('poses'), { timeout: 20_000 }).toEqual([]);
    await page.locator('#art-mode').selectOption('expressions');
    await expect.poll(() => unpainted('expressions'), { timeout: 20_000 }).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('导入 SVG 部件：类样式与 style 属性改写为演示属性、按骨骼落位、颜色映射到色板；未知骨骼给出提示', async ({ page }) => {
    const errors = await open(page);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <style>.c1 { fill: #ff0000; stroke: none }</style>
      <g transform="translate(50 30)"><circle id="badge@head" class="c1" cx="0" cy="0" r="6"/></g>
      <rect id="belt@body" x="40" y="60" width="20" height="4" style="fill:#222;stroke:none" onclick="alert(1)"/>
      <path id="ghost@nope" d="M0 0 L10 10"/>
      <script>window.__bad = 1</script>
    </svg>`;
    await page.locator('#art-import-svg').setInputFiles({ name: 'parts.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
    const entry = page.locator('#art-import-log > li').first();
    await expect(entry).toHaveAttribute('data-ok', 'true');
    await expect(entry).toContainText('SVG 部件 · parts.svg');
    await expect(entry).toContainText('骨骼 nope 不存在');
    const rig = await page.evaluate(() => {
      const r = window.__pawgeArt?.engine.assets.rig;
      return { badge: r?.attachments['badge'], belt: r?.attachments['belt'], slots: r?.slots.map((x) => `${x.id}:${x.bone}`) };
    });
    expect(rig.badge).toMatchObject({ type: 'path' });
    expect(rig.belt).toMatchObject({ type: 'path' });
    expect(rig.slots).toEqual(expect.arrayContaining(['badge:head', 'belt:body']));
    expect(await page.evaluate(() => (window as unknown as { __bad?: number }).__bad)).toBeUndefined();
    await expect.poll(async () => (await report(page)).filter((c) => c.backend === 'rig' && !c.painted).length, { timeout: 5000 }).toBe(0);
    expect(errors).toEqual([]);
  });

  test('导入 Aseprite（JSON + PNG）为图集包并替换图集后端；导入不合格的资产包时保留原资产并列出问题', async ({ page }) => {
    const errors = await open(page);
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 60;
      const ctx = c.getContext('2d');
      if (!ctx) return '';
      ['#d9a066', '#c08a55', '#d9a066', '#a8743f'].forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.fillRect(i * 40 + 8, 10, 24, 50);
      });
      return c.toDataURL('image/png').split(',')[1] ?? '';
    });
    const frames = Object.fromEntries([0, 1, 2, 3].map((i) => [`dummy ${String(i)}.ase`, { frame: { x: i * 40, y: 0, w: 40, h: 60 }, sourceSize: { w: 40, h: 60 }, duration: 120 }]));
    const json = {
      frames,
      meta: { size: { w: 160, h: 60 }, frameTags: [{ name: 'idle', from: 0, to: 1, direction: 'forward' }, { name: 'walk', from: 2, to: 3, direction: 'pingpong', data: 'footDown:0,1' }] },
    };
    await page.locator('#art-import-ase').setInputFiles([
      { name: 'dummy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(json)) },
      { name: 'dummy.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
    ]);
    const entry = page.locator('#art-import-log > li').first();
    await expect(entry).toContainText('Aseprite · dummy.json');
    await expect(entry).toHaveAttribute('data-ok', 'true');
    const atlas = await page.evaluate(() => {
      const a = window.__pawgeArt?.engine.assets.atlas;
      return { frames: a?.frames.length, clips: Object.keys(a?.clips ?? {}), w: a?.image.width };
    });
    expect(atlas).toEqual({ frames: 4, clips: ['idle', 'walk'], w: 160 });
    await expect.poll(async () => (await report(page)).filter((c) => c.backend === 'atlas' && !c.painted).length, { timeout: 5000 }).toBe(0);

    const bad = { format: 'pawge-rig', version: 1, heightUnits: 10, bones: [{ id: 'a', parent: 'ghost', x: 0, y: 0, rotation: 0, length: 1 }], slots: [], attachments: {}, clips: {} };
    await page.locator('#art-import-pack').setInputFiles({ name: 'bad.rig.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
    const badEntry = page.locator('#art-import-log > li').first();
    await expect(badEntry).toHaveAttribute('data-ok', 'false');
    await expect(badEntry).toContainText('父骨骼 ghost 不存在');
    expect(await page.evaluate(() => window.__pawgeArt?.engine.assets.rig.bones.length)).toBeGreaterThan(1);
    expect(errors).toEqual([]);
  });

  test('glTF 结构检查：占位模型通过并可原样导出；损坏文件列出问题', async ({ page }) => {
    const errors = await open(page);
    const bytes = await page.evaluate(() => window.__pawgeArt?.placeholderGlb() ?? []);
    await page.locator('#art-import-glb').setInputFiles({ name: 'dummy.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(bytes) });
    await expect(page.locator('#art-import-log > li').first()).toHaveAttribute('data-ok', 'true');
    await expect(page.locator('#art-export-glb')).toBeEnabled();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#art-export-glb').click()]);
    expect(dl.suggestedFilename()).toBe('dummy.glb');
    const path = await dl.path();
    const { readFile } = await import('node:fs/promises');
    expect([...(await readFile(path))]).toEqual(bytes);
    await page.locator('#art-import-glb').setInputFiles({ name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('not a glb at all') });
    await expect(page.locator('#art-import-log > li').first()).toHaveAttribute('data-ok', 'false');
    expect(errors).toEqual([]);
  });

  test('骨骼与关键帧编辑：改骨骼数值、拖时间轴、增删关键帧都实时校验并更新预览；导出的 RigPack 带着修改', async ({ page }) => {
    const errors = await open(page);
    await page.locator('#rig-tree').getByRole('button', { name: 'head', exact: true }).click();
    await expect(page.locator('#rig-bone-name')).toHaveText('head');
    await page.locator('#rig-bone-rotation').fill('20');
    await expect(page.locator('#rig-problems')).toHaveAttribute('data-count', '0');
    expect(await page.evaluate(() => window.__pawgeArt?.engine.assets.rig.bones.find((b) => b.id === 'head')?.rotation)).toBeCloseTo((20 * Math.PI) / 180, 5);

    await page.locator('#rig-clip').selectOption('idle');
    await page.locator('#rig-time').fill('0.5');
    await expect(page.locator('#rig-time-value')).toHaveText('0.50s');
    expect(await page.evaluate(() => window.__pawgeArt?.engine.playing)).toBe(false);
    expect(await page.evaluate(() => window.__pawgeArt?.engine.time)).toBeCloseTo(0.5, 5);
    const before = await page.locator('#rig-key-list > li').count();
    await page.locator('#rig-key-value').fill('15');
    await page.locator('#rig-key-add').click();
    await expect(page.locator('#rig-key-list > li')).toHaveCount(before + 1);
    await expect(page.locator('#rig-key-list')).toContainText('0.50s');
    await expect(page.locator('#rig-problems')).toHaveAttribute('data-count', '0');

    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#art-export-rig').click()]);
    const { readFile } = await import('node:fs/promises');
    const pack = JSON.parse(await readFile(await dl.path(), 'utf8')) as { format: string; bones: Array<{ id: string; rotation: number }>; clips: Record<string, { bones?: Record<string, { rotate?: number[][] }> }> };
    expect(pack.format).toBe('pawge-rig');
    expect(pack.bones.find((b) => b.id === 'head')?.rotation).toBeCloseTo((20 * Math.PI) / 180, 5);
    expect(pack.clips['idle']?.bones?.['head']?.rotate?.some((k) => k[0] === 0.5 && Math.abs((k[1] ?? 0) - (15 * Math.PI) / 180) < 1e-6)).toBe(true);

    await page.locator('#rig-key-list > li').filter({ hasText: '0.50s' }).getByRole('button', { name: /删除/ }).click();
    await expect(page.locator('#rig-key-list > li')).toHaveCount(before);
    await expect(page.locator('#rig-problems')).toHaveAttribute('data-count', '0');

    const [atlasDl] = await Promise.all([page.waitForEvent('download'), page.locator('#art-export-atlas').click()]);
    const atlas = JSON.parse(await readFile(await atlasDl.path(), 'utf8')) as { image: { data: unknown } };
    expect(typeof atlas.image.data).toBe('string');
    expect(errors).toEqual([]);
  });
});
