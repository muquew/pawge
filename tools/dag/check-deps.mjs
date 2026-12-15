// @ts-check
/**
 * 校验每个工作区包在 package.json 中声明的 @pawge/* 依赖符合 DAG（蓝图 1.3、9.1）。
 * 与 ESLint 边界规则共用 dag.mjs，两者任何一个漏掉都会被另一个抓到。
 * 生产依赖（dependencies / peerDependencies / optionalDependencies）只能指向 allow 列表；
 * devDependencies 额外允许 testkit（测试用一致性套件与替身）。
 */
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_EXTRA_ALLOW, elementForDir } from './dag.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GROUPS = ['packages', 'pets', 'apps', 'tools'];

/** @type {Map<string, { dir: string; pkg: any }>} */
const byName = new Map();
for (const group of GROUPS) {
  const abs = path.join(root, group);
  if (!existsSync(abs)) continue;
  for (const entry of await readdir(abs, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(abs, entry.name, 'package.json');
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(await readFile(file, 'utf8'));
    byName.set(pkg.name, { dir: `${group}/${entry.name}`, pkg });
  }
}

let failures = 0;
for (const [name, { dir, pkg }] of byName) {
  const self = elementForDir(dir);
  if (!self) {
    console.error(`✗ ${name}（${dir}）不属于 DAG 中的任何元素类型，请在 tools/dag/dag.mjs 中登记`);
    failures++;
    continue;
  }
  /** @param {Record<string, string> | undefined} deps @param {string[]} allow @param {string} field */
  const check = (deps, allow, field) => {
    for (const dep of Object.keys(deps ?? {})) {
      if (!dep.startsWith('@pawge/')) continue;
      const target = byName.get(dep);
      if (!target) {
        console.error(`✗ ${name} 的 ${field} 引用了不存在的工作区包 ${dep}`);
        failures++;
        continue;
      }
      const t = elementForDir(target.dir);
      const sameElementType = t?.type === self.type;
      if (t && !allow.includes(t.type) && !(sameElementType && dep === name)) {
        console.error(`✗ ${name}（${self.type}）的 ${field} 不得依赖 ${dep}（${t.type}）`);
        failures++;
      }
    }
  };
  check(pkg.dependencies, self.allow, 'dependencies');
  check(pkg.peerDependencies, self.allow, 'peerDependencies');
  check(pkg.optionalDependencies, self.allow, 'optionalDependencies');
  check(pkg.devDependencies, [...self.allow, ...TEST_EXTRA_ALLOW], 'devDependencies');
}
console.log(failures ? `依赖检查失败：${failures} 处` : `依赖检查通过（${byName.size} 个工作区包）`);
process.exitCode = failures ? 1 : 0;
