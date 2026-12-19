// @ts-check
/**
 * 标题字体（docs/SITE_DESIGN.md 第 7 节）：中文标题用思源宋体 Heavy（Noto Serif SC 900）。
 * 整套字体有 2 万多字、几十 MB，网页只需要站上真正出现的那几百个字，所以构建前按需裁一份子集：
 *
 * 1. 收集站点源码与宠物包源码里出现的全部中日韩字符与全角标点（标题、宠物名、技能名都在其中）；
 * 2. 核对它们都在仓库里那份“源字体”（fonts/NotoSerifSC-Black.src.woff2，GB 2312 全部 6763 字 + 站上用到的字）里；
 *    缺字时构建失败并说明怎么补，绝不让某个字悄悄落回系统字体；
 * 3. 用 HarfBuzz 裁出子集，写到 public/fonts/display-zh.woff2（生成物，不入库）。
 *
 * 拉丁字母不在这里：英文标题用 Source Serif 4 Display（public/fonts/source-serif-display-black-latin.woff2，已入库）。
 * 源字体的生成方法见 fonts/README.md。
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const here = fileURLToPath(new URL('.', import.meta.url));
const site = resolve(here, '..');
const repo = resolve(site, '../..');
const SOURCES = [join(site, 'src'), join(repo, 'pets')];
const SRC_FONT = join(site, 'fonts/NotoSerifSC-Black.src.woff2');
const SRC_CHARS = join(site, 'fonts/NotoSerifSC-Black.src.chars.txt');
const OUT = join(site, 'public/fonts/display-zh.woff2');

/** 需要宋体的字符：中日韩统一表意文字、CJK 标点、全角符号与几个中文排版常用的标点 */
const WANTED = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff01-\uff5e\u2014\u2018\u2019\u201c\u201d\u2026\u00b7]/u;

/** @param {string} dir @returns {AsyncGenerator<string>} */
async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(astro|ts|md|mdx|json)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) yield p;
  }
}

const used = new Set();
for (const root of SOURCES) {
  for await (const file of walk(root)) {
    for (const ch of await readFile(file, 'utf8')) if (WANTED.test(ch)) used.add(ch);
  }
}

const available = new Set(await readFile(SRC_CHARS, 'utf8'));
const missing = [...used].filter((c) => !available.has(c));
if (missing.length > 0) {
  console.error(`标题字体缺字：${missing.join('')}\n按 apps/site/fonts/README.md 把这些字加进源字体后重新生成。`);
  process.exit(1);
}

const text = [...used].sort().join('');
const src = await readFile(SRC_FONT);
const out = await subsetFont(src, text, { targetFormat: 'woff2' });
await writeFile(OUT, out);
console.log(`display-zh.woff2  ${String(used.size)} 字, ${String(Math.round(out.length / 1024))} KB`);
