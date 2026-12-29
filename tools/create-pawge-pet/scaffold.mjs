// @ts-check
/**
 * 宠物脚手架的核心（蓝图 7.8 第 5 条）：把 template/ 复制到目标目录并替换占位符。
 * 模板是一只能跑的灰盒宠物：角色规格、灰盒躯体与管线（与 pets/dummy-box 同源，依赖检查逐字比对）、
 * kit-motion 运动、kit-brain 大脑、一个示例技能、testkit 一致性测试与 Studio 预览配置。
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 宠物 id：小写字母开头，字母数字与连字符，2–40 个字符（与内核对 meta.id 的要求一致） */
export const PET_ID_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;
/** 保留给内核的 id（蓝图 7.8 第 6 条） */
export const RESERVED_IDS = ['pawge'];
/** 模板里以 _ 开头的文件在生成时改名（避免模板本身被当成包或被 git 忽略规则吞掉） */
const RENAMES = /** @type {Record<string, string>} */ ({ '_package.json': 'package.json', '_gitignore': '.gitignore' });

/**
 * @param {string} id
 * @returns {{ id: string, pascal: string, constant: string, factory: string }}
 */
export function namesFor(id) {
  if (!PET_ID_PATTERN.test(id) || id.endsWith('-') || id.includes('--')) throw new Error(`"${id}" can't be a pet id. Use 2 to 40 lowercase letters, digits and single hyphens, starting with a letter`);
  if (RESERVED_IDS.includes(id)) throw new Error(`The pet id "${id}" is reserved for Pawge itself`);
  const parts = id.split('-');
  const pascal = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
  return { id, pascal, constant: parts.join('_').toUpperCase(), factory: `create${pascal}` };
}

/** @returns {Record<string, string>} */
function templateRanges() {
  const pkg = /** @type {{ templateRanges: Record<string, string> }} */ (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')));
  return pkg.templateRanges;
}

/**
 * @param {{ dir: string, id: string, name?: string, packageName?: string, ranges?: Partial<Record<string, string>> }} opts
 * @returns {Promise<string[]>} 生成的文件（相对目标目录）
 */
export async function scaffold(opts) {
  const names = namesFor(opts.id);
  if (existsSync(opts.dir) && (await readdir(opts.dir)).length > 0) throw new Error(`This directory isn't empty: ${opts.dir}`);
  const ranges = { ...templateRanges(), ...opts.ranges };
  /** @type {Record<string, string>} */
  const values = {
    __PACKAGE_NAME__: opts.packageName ?? `pawge-pet-${names.id}`,
    __PET_NAME__: opts.name ?? names.pascal,
    __PET_ID__: names.id,
    __PET_CONST__: names.constant,
    __PET_PASCAL__: names.pascal,
    __PET_FACTORY__: names.factory,
    __PAWGE_RANGE__: ranges['pawge'] ?? '^1.0.0',
    __TYPESCRIPT_RANGE__: ranges['typescript'] ?? 'latest',
    __VITEST_RANGE__: ranges['vitest'] ?? 'latest',
    __HAPPY_DOM_RANGE__: ranges['happy-dom'] ?? 'latest',
  };
  if (/["\\\n]/.test(values['__PET_NAME__'] ?? '')) throw new Error('The display name can\'t contain quotes, backslashes or line breaks');
  const pattern = new RegExp(Object.keys(values).join('|'), 'g');
  const root = fileURLToPath(new URL('./template/', import.meta.url));
  const written = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const rel = relative(root, join(entry.parentPath, entry.name));
    const base = RENAMES[entry.name] ?? entry.name;
    const out = join(opts.dir, dirname(rel), base);
    const text = (await readFile(join(root, rel), 'utf8')).replace(pattern, (m) => values[m] ?? m);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, text);
    written.push(relative(opts.dir, out).split('\\').join('/'));
  }
  return written.sort();
}
