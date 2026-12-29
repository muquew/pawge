import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * `pawge studio`（蓝图 7.8 第 4、5 条，实施计划 P5.4）：用脚手架生成一只宠物，
 * 在它的目录里运行 `pawge studio`，Studio 加载这只宠物并让它健康地活在试验场里。
 */
const STUDIO = fileURLToPath(new URL('..', import.meta.url));
const GENERATED = join(STUDIO, '.generated');
const PET_DIR = join(GENERATED, 'paper-crane');
const PORT = 4183;

let server: ChildProcess | null = null;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await rm(GENERATED, { recursive: true, force: true });
  const made = spawnSync(process.execPath, [join(STUDIO, '../../tools/create-pawge-pet/index.mjs'), PET_DIR, '--name', 'Paper Crane'], { encoding: 'utf8' });
  expect(made.status, made.stderr).toBe(0);
  // npm 装好后，命令是 node_modules/.bin 里的一个符号链接：照那样启动（Windows 上是 .cmd，直接指向原文件）
  let bin = join(STUDIO, 'bin/pawge.mjs');
  if (process.platform !== 'win32') {
    const link = join(GENERATED, 'pawge');
    await symlink(bin, link);
    bin = link;
  }
  server = spawn(process.execPath, [bin, 'studio', '--port', String(PORT)], { cwd: PET_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise<void>((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`pawge studio 没有启动：${out}`)), 60_000);
    const onData = (b: Buffer): void => {
      out += b.toString();
      if (out.includes('Pawge Studio: ')) {
        clearTimeout(timer);
        resolve();
      }
    };
    server?.stdout?.on('data', onData);
    server?.stderr?.on('data', onData);
    server?.on('exit', (code) => reject(new Error(`pawge studio 退出（${String(code)}）：${out}`)));
  });
});

test.afterAll(async () => {
  server?.kill('SIGTERM');
  await rm(GENERATED, { recursive: true, force: true });
});

test('在宠物仓库里运行 pawge studio：Studio 加载作者的宠物，宠物健康并能点播示例技能', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', '命令行与开发服务器与引擎无关，只在 Chromium 跑一遍');
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${String(PORT)}/?kind=user`);
  // 开发服务器冷启动时会预构建依赖，期间可能整页重载一次：等不到就再载一次
  const booted = (): Promise<unknown> => page.waitForFunction(() => window.__pawgeStudio !== undefined, undefined, { timeout: 45_000 });
  await booted().catch(async () => {
    await page.reload();
    await booted();
  });
  await page.evaluate(() => window.__pawgeStudio?.ready);
  await expect
    .poll(() => page.evaluate(() => window.__pawgeStudio?.pawge.getStatus().slots.map((s) => `${s.petId}:${String(s.healthy)}:${s.skills.map((k) => k.id).join(',')}`)))
    .toEqual(['paper-crane:true:hello-press']);
  await expect(page.locator('#studio-add-user')).toBeVisible();
  // 示例技能可点播并演完（宠物刚出场可能还在打招呼：给它几次机会接单）
  await expect
    .poll(() => page.evaluate(() => window.__pawgeStudio?.pawge.director.castSkill('hello-press') ?? false), { timeout: 20_000, intervals: [1000] })
    .toBe(true);
  await expect
    .poll(() => page.evaluate(() => window.__pawgeStudio?.skillLog.filter((e) => e.skillId === 'hello-press').map((e) => e.stage) ?? []), { timeout: 30_000 })
    .toEqual(expect.arrayContaining(['start']));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__pawgeStudio?.pawge.getStatus().slots.every((s) => s.healthy))).toBe(true);
  expect(errors).toEqual([]);
});
