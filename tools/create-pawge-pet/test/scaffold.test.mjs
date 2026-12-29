// @ts-check
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { namesFor, scaffold } from '../scaffold.mjs';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(HERE, '..', '..');
const require = createRequire(join(REPO, 'package.json'));

describe('命名', () => {
  it('由 id 推出常量名、类型名与工厂名', () => {
    expect(namesFor('paper-crane')).toEqual({ id: 'paper-crane', pascal: 'PaperCrane', constant: 'PAPER_CRANE', factory: 'createPaperCrane' });
    expect(namesFor('mo2')).toMatchObject({ constant: 'MO2', factory: 'createMo2' });
  });
  it('拒绝不合法的 id 与保留名', () => {
    for (const bad of ['Paper', '1cat', 'a', 'cat-', 'cat--dog', 'cat_dog', 'pawge', '']) expect(() => namesFor(bad), bad).toThrow();
  });
});

describe('生成', () => {
  it('写出完整的包，占位符全部替换，Studio 预览配置指向工厂', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pawge-pet-'));
    try {
      const files = await scaffold({ dir: join(dir, 'paper-crane'), id: 'paper-crane', name: '纸鹤' });
      expect(files).toEqual(expect.arrayContaining(['package.json', '.gitignore', 'src/index.ts', 'src/pet.ts', 'src/gray/puppet.ts', 'test/conformance.test.ts', 'README.md']));
      for (const f of files) expect(await readFile(join(dir, 'paper-crane', f), 'utf8'), f).not.toMatch(/__[A-Z_]+__/);
      const pkg = JSON.parse(await readFile(join(dir, 'paper-crane', 'package.json'), 'utf8'));
      expect(pkg).toMatchObject({ name: 'pawge-pet-paper-crane', pawge: { studio: { pet: './src/index.ts', export: 'createPaperCrane' } }, scripts: { studio: 'pawge studio' } });
      const { templateRanges } = JSON.parse(await readFile(join(HERE, 'package.json'), 'utf8'));
      expect(pkg.dependencies['@pawge/kit-skills']).toBe(templateRanges.pawge);
      expect(await readFile(join(dir, 'paper-crane', 'src/locales.ts'), 'utf8')).toContain("'pet.name': '纸鹤'");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('目标目录非空时拒绝覆盖', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pawge-pet-'));
    try {
      await scaffold({ dir, id: 'one-cat' });
      await expect(scaffold({ dir, id: 'two-cat' })).rejects.toThrow(/isn't empty/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('生成的宠物开箱可用（实施计划 P5.4 准出）', () => {
  it('通过 @pawge/testkit 全部一致性套件，并通过严格类型检查', async () => {
    const root = join(HERE, '.generated', 'paper-crane');
    await rm(root, { recursive: true, force: true });
    await scaffold({ dir: root, id: 'paper-crane', name: 'Paper Crane' });
    try {
      const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
      const run = spawnSync(process.execPath, [vitest, 'run', '--config', join(HERE, 'test', 'generated.vitest.config.mjs'), '--reporter', 'dot'], {
        cwd: root,
        // CI 会设 FORCE_COLOR：关掉颜色，汇总行才是纯文本
        env: { ...process.env, PAWGE_GENERATED_ROOT: root, FORCE_COLOR: '0', NO_COLOR: '1' },
        encoding: 'utf8',
      });
      expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
      const plain = stripVTControlCharacters(`${run.stdout}${run.stderr}`);
      const passed = Number(/Tests\s+(\d+) passed/.exec(plain)?.[1] ?? 0);
      // 宠物模块、躯体、运动、大脑、管线与示例技能六组套件，每组都有多条断言
      expect(passed).toBeGreaterThan(30);

      const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
      const check = spawnSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.json'), '--customConditions', '@pawge/source', '--types', 'node'], { cwd: root, encoding: 'utf8' });
      expect(check.status, `${check.stdout}\n${check.stderr}`).toBe(0);
      expect((await readdir(join(root, 'src'))).sort()).toEqual(['character.ts', 'gray', 'index.ts', 'locales.ts', 'pet.ts', 'skills.ts']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
