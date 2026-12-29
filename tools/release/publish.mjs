// @ts-check
/**
 * 把全部公开包发到 npm：打包 → 按依赖顺序一个一个发 → 等到每一个都能装上。
 * 已经在 npm 上的版本跳过，所以中途失败后原样重跑就行。
 *
 *   node tools/release/publish.mjs            发布（在 release.yml 里，经 npm Trusted Publisher，不用 token）
 *   node tools/release/publish.mjs --dry-run  只打包并让 npm 检查一遍，什么都不发
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterFailure, publishOrder, releaseVersion } from './plan.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REGISTRY = 'https://registry.npmjs.org';
const MINUTE = 60_000;
/** 出错后等多久再试 */
const RETRY = [20_000, MINUTE, 2 * MINUTE];
const RATE_LIMIT = [2 * MINUTE, 5 * MINUTE, 10 * MINUTE];
/** npm 收下一个新版本后还要检查几分钟才放出来 */
const VISIBLE_WITHIN = 30 * MINUTE;

const dryRun = process.argv.includes('--dry-run');

/** @param {string} cmd @param {string[]} args @param {string} cwd */
function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, stdout: r.stdout, output: `${r.stdout}${r.stderr}${r.error ? String(r.error) : ''}` };
}

/** @returns {Promise<import('./plan.mjs').Pkg[]>} */
async function publicPackages() {
  const ls = run('pnpm', ['ls', '--recursive', '--depth', '-1', '--json'], ROOT);
  if (!ls.ok) throw new Error(ls.output);
  /** @type {{ path: string; private?: boolean }[]} */
  const all = JSON.parse(ls.stdout);
  return Promise.all(
    all
      .filter((p) => p.private !== true)
      .map(async ({ path: dir }) => {
        const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
        return { name: pkg.name, version: pkg.version, dir, deps: Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies }) };
      }),
  );
}

/** @param {import('./plan.mjs').Pkg} p */
async function isLive(p) {
  const res = await fetch(`${REGISTRY}/${p.name.replace('/', '%2f')}/${p.version}`, { headers: { 'cache-control': 'no-cache' } });
  if (res.ok) return true;
  if (res.status === 404) return false;
  throw new Error(`查不到 ${p.name} 的情况：npm 返回 ${String(res.status)}`);
}

/** @param {import('./plan.mjs').Pkg} p @param {string} out */
async function pack(p, out) {
  const r = run('pnpm', ['pack', '--json', '--pack-destination', out], p.dir);
  if (!r.ok) throw new Error(`${p.name} 打包失败\n${r.output}`);
  /** @type {{ filename: string }} */
  const { filename } = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
  const file = basename(filename);
  const manifest = run('tar', ['-xzOf', file, 'package/package.json'], out);
  if (!manifest.ok || manifest.stdout.includes('"workspace:')) throw new Error(`${p.name} 打出来的包不对\n${manifest.output}`);
  return file;
}

/** @param {import('./plan.mjs').Pkg} p @param {string} file @param {string} out */
async function publish(p, file, out) {
  // 不带 ./ 时 npm 会把它当成 GitHub 仓库名；换身份凭证失败的真正原因，npm 只在 verbose 里说
  const args = ['publish', `./${file}`, '--access', 'public', ...(dryRun ? ['--dry-run'] : ['--provenance', '--loglevel=verbose'])];
  for (let attempt = 0; ; attempt++) {
    const r = run('npm', args, out);
    if (r.ok) return '已发布';
    const next = afterFailure(r.output);
    if (next === 'published') return '已经在 npm 上';
    const wait = next === 'fatal' ? undefined : (next === 'rate-limited' ? RATE_LIMIT : RETRY)[attempt];
    if (wait === undefined) throw new Error(`${p.name} 发布失败\n${r.output}`);
    console.log(`  ${p.name} 没发成（${next}），${String(wait / 1000)} 秒后再试\n${r.output}`);
    await sleep(wait);
  }
}

const pkgs = publishOrder(await publicPackages());
const version = releaseVersion(pkgs);
console.log(`${String(pkgs.length)} 个包，版本 ${version}${dryRun ? '（试跑，不会发布）' : ''}`);

// 先全部打包再开始发：有一个包打不出来，就一个都不发
const out = await mkdtemp(join(tmpdir(), 'pawge-release-'));
/** @type {Map<string, string>} */
const files = new Map();
for (const p of pkgs) files.set(p.name, await pack(p, out));

for (const p of pkgs) {
  const state = !dryRun && (await isLive(p).catch(() => false)) ? '已经在 npm 上' : await publish(p, /** @type {string} */ (files.get(p.name)), out);
  console.log(`${p.name}@${p.version}  ${dryRun ? '检查通过' : state}  (${relative(ROOT, p.dir)})`);
}

if (!dryRun) {
  const deadline = Date.now() + VISIBLE_WITHIN;
  let waiting = pkgs;
  for (;;) {
    const live = await Promise.all(waiting.map((p) => isLive(p).catch(() => false)));
    waiting = waiting.filter((_, i) => !live[i]);
    if (waiting.length === 0) break;
    if (Date.now() > deadline) throw new Error(`发出去了，但半小时后还装不上：${waiting.map((p) => p.name).join('、')}`);
    console.log(`等 npm 放出来：还差 ${String(waiting.length)} 个`);
    await sleep(MINUTE);
  }
  console.log(`${String(pkgs.length)} 个包都能装了`);
}
