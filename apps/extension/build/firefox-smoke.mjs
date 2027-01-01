// @ts-check
/**
 * Firefox 冒烟（实施计划 P5.2）：用 Mozilla 官方的 web-ext lint 检查 dist/firefox。
 * 任何错误都失败；警告只允许一种已知项——按扩展地址动态加载扩展自己的文件（`import(runtime.getURL(...))`）：引导脚本加载运行时、
 * 运行时加载牧羊犬的模型（地址由浏览器给出而非网页可控，蓝图 7.7 第 2 条的按需加载正是靠它）。其余警告一律失败。
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED = ['content/bootstrap.js', 'runtime/runtime.js'].map((file) => ({ code: 'UNSAFE_VAR_ASSIGNMENT', file, message: /import/ }));

const r = spawnSync('pnpm', ['exec', 'web-ext', 'lint', '--source-dir', path.join(root, 'dist/firefox'), '--self-hosted', '--output', 'json'], { encoding: 'utf8', cwd: root });
/** @type {{ errors: Array<{ code: string; file?: string; message: string }>; warnings: Array<{ code: string; file?: string; message: string }> }} */
let report;
try {
  report = JSON.parse(r.stdout);
} catch {
  console.error(r.stdout, r.stderr);
  process.exit(1);
}
const unexpected = report.warnings.filter((w) => !ALLOWED.some((a) => a.code === w.code && a.file === w.file && a.message.test(w.message)));
for (const e of [...report.errors, ...unexpected]) console.error(`✗ ${e.code} ${e.file ?? ''} ${e.message}`);
if (report.errors.length > 0 || unexpected.length > 0) process.exit(1);
console.log(`✓ web-ext lint：0 错误，${String(report.warnings.length)} 条已知警告（按需动态加载扩展自己的文件）`);
