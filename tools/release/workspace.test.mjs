// @ts-check
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { releaseVersion } from './plan.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** @param {string} rel */
const json = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

const all = ['packages', 'pets', 'apps', 'tools'].flatMap((group) =>
  readdirSync(join(ROOT, group))
    .map((name) => `${group}/${name}`)
    .filter((dir) => existsSync(join(ROOT, dir, 'package.json')))
    .map((dir) => ({ dir, pkg: json(`${dir}/package.json`) })),
);
const open = all.filter(({ pkg }) => pkg.private !== true);
const version = releaseVersion(open.map(({ dir, pkg }) => ({ name: pkg.name, version: pkg.version, dir, deps: [] })));

describe('能不能发布', () => {
  it('公开的包和扩展一起定版，一个不漏', () => {
    const [fixed] = json('.changeset/config.json').fixed;
    expect([...fixed].sort()).toEqual([...open.map(({ pkg }) => pkg.name), '@pawge/extension'].sort());
    expect(json('apps/extension/package.json').version).toBe(version);
  });

  it.each(open.map(({ dir, pkg }) => [pkg.name, dir, pkg]))('%s 的仓库地址、许可证与说明齐全', (_, dir, pkg) => {
    // npm 按 repository 核对 Trusted Publisher，写错就发不出去
    expect(pkg.repository).toEqual({ type: 'git', url: 'git+https://github.com/muquew/pawge.git', directory: dir });
    expect(pkg.homepage).toBe(`https://github.com/muquew/pawge/tree/main/${dir}#readme`);
    // 代码都是 Apache-2.0；牧羊犬的模型是别人的作品，带着它的包要一并写明（SDK 里是 dist/pawge-sheepdog.js）
    expect(pkg.license).toBe(['@pawge/pet-sheepdog', '@pawge/sdk'].includes(pkg.name) ? 'Apache-2.0 AND CC-BY-4.0' : 'Apache-2.0');
    expect(existsSync(join(ROOT, dir, 'README.md'))).toBe(true);
  });

  it.each(open.filter(({ dir }) => dir.startsWith('pets/')).map(({ dir }) => dir))('%s 报的版本号就是包的版本号', (dir) => {
    expect(readFileSync(join(ROOT, dir, 'src/character.ts'), 'utf8')).toContain(`version: '${version}'`);
  });

  it('装好的 Studio 带着开发服务器要打开的每一张页面', () => {
    const config = readFileSync(join(ROOT, 'apps/studio/vite.config.mjs'), 'utf8');
    const pages = [...config.matchAll(/'([\w-]+\.html)'/g)].map(([, f]) => f);
    expect(pages.length).toBeGreaterThan(0);
    for (const f of pages) expect(existsSync(join(ROOT, 'apps/studio', f ?? '')), f).toBe(true);
    // 少一张，依赖扫描就停在那里，每一页都是空白
    expect(json('apps/studio/package.json').files).toContain('*.html');
  });

  it('脚手架给新宠物写的 pawge 版本跟得上', () => {
    expect(json('tools/create-pawge-pet/package.json').templateRanges.pawge).toBe(`^${version.split('.')[0] ?? ''}.0.0`);
  });

  it('更新日志写了这个版本', () => {
    expect(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')).toMatch(new RegExp(`^## ${version.replaceAll('.', '\\.')}( |$)`, 'm'));
  });
});
