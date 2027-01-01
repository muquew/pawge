// @ts-check
/**
 * 构建期对账入口（`pnpm i18n:check`，在 `pnpm build` 之后运行）：读取 core 与每只宠物的构建产物，
 * 收集底座词典、宠物 meta.locales 与技能名键，交给 reconcile.mjs 比对。任何问题都使命令失败。
 */
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { reconcile } from './reconcile.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** @param {string} rel */
const load = async (rel) => /** @type {Record<string, unknown>} */ (await import(pathToFileURL(path.join(root, rel)).href));

const coreDist = 'packages/core/dist/index.js';
if (!existsSync(path.join(root, coreDist))) {
  console.error('✗ 找不到 core 的构建产物，请先运行 pnpm build');
  process.exit(1);
}
const core = await load(coreDist);
const base = /** @type {import('./reconcile.mjs').Dictionaries} */ (core['BASE_MESSAGES']);

/** @type {import('./reconcile.mjs').PetLocales[]} */
const pets = [];
for (const entry of await readdir(path.join(root, 'pets'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dist = `pets/${entry.name}/dist/index.js`;
  if (!existsSync(path.join(root, dist))) {
    console.error(`✗ 找不到 ${dist}，请先运行 pnpm build`);
    process.exit(1);
  }
  const mod = await load(dist);
  let found = 0;
  // 约定：宠物包导出 <NAME>_CONFIG（ModularPetConfig），其 meta 带 locales、skills 带 nameKey。
  // 配置要等模型取来才有的（三维宠物），导出 create<Name>Config(model)：这里只读 meta 与 skills，给一个空模型就够
  const configs = Object.keys(mod).some((k) => k.endsWith('_CONFIG')) ? Object.values(mod) : Object.entries(mod).flatMap(([k, v]) => (/^create\w+Config$/.test(k) && typeof v === 'function' ? [/** @type {unknown} */ (v({}))] : []));
  for (const value of configs) {
    const cfg = /** @type {{ meta?: { id: string; defaultLocale: string; locales?: import('./reconcile.mjs').Dictionaries }; skills?: ReadonlyArray<{ meta: { nameKey: string } }> } | null} */ (value);
    if (!cfg || typeof cfg !== 'object' || !cfg.meta || typeof cfg.meta.id !== 'string') continue;
    found++;
    pets.push({ id: cfg.meta.id, defaultLocale: cfg.meta.defaultLocale, locales: cfg.meta.locales, skillNameKeys: (cfg.skills ?? []).map((s) => s.meta.nameKey) });
  }
  if (found === 0) {
    console.error(`✗ pets/${entry.name} 没有导出带 meta 的宠物配置，无法对账`);
    process.exit(1);
  }
}

const issues = reconcile(base, pets);
for (const i of issues) console.error(`✗ ${i}`);
if (issues.length > 0) {
  console.error(`多语言对账失败：${String(issues.length)} 处`);
  process.exit(1);
}
const langs = new Set([...Object.keys(base), ...pets.flatMap((p) => Object.keys(p.locales ?? {}))]);
console.log(`✓ 多语言对账通过：底座 + ${String(pets.length)} 只宠物（${pets.map((p) => p.id).join('、')}），语言 ${[...langs].join(' / ')}`);
