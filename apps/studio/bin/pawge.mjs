#!/usr/bin/env node
// @ts-check
/**
 * `pawge` 命令行（蓝图 7.8 第 4 条）。目前只有一个子命令：
 *
 *   pawge studio [--pet <入口文件>] [--export <工厂函数名>] [--port <端口>] [--host <地址>]
 *
 * 在宠物作者自己的仓库里启动 Pet Studio：复杂拓扑试验场、后端对比台、技能检视台与混沌注入器，
 * 并把作者的宠物加进去。入口与工厂名缺省读 package.json 的 "pawge": { "studio": { "pet", "export" } }。
 * Studio 在两个相邻端口各起一个开发服务器：第二个只用来提供跨源 iframe（端口不同即不同源）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const STUDIO_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HELP = `用法：pawge studio [--pet <入口文件>] [--export <工厂函数名>] [--port <端口>] [--host <地址>]

  --pet     宠物入口（默认取 package.json 的 pawge.studio.pet）
  --export  入口里返回 PetModule 的工厂函数名（默认取 pawge.studio.export，再缺省为 default）
  --port    端口，默认 4173；跨源 iframe 用下一个端口
  --host    监听地址，默认 127.0.0.1
`;

/**
 * @param {ReadonlyArray<string>} argv
 * @param {string} cwd
 * @returns {{ command: string | null, pet: string | null, exportName: string, port: number, host: string, root: string }}
 */
export function parseArgs(argv, cwd) {
  const [command = null, ...rest] = argv;
  /** @type {Record<string, string>} */
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? '';
    if (!a.startsWith('--')) throw new Error(`无法识别的参数：${a}`);
    const eq = a.indexOf('=');
    if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
    else {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} 需要一个值`);
      flags[a.slice(2)] = v;
      i++;
    }
  }
  for (const k of Object.keys(flags)) if (!['pet', 'export', 'port', 'host'].includes(k)) throw new Error(`未知选项：--${k}`);
  /** @type {{ pet?: unknown, export?: unknown }} */
  let fromPkg = {};
  const pkgPath = resolve(cwd, 'package.json');
  if (existsSync(pkgPath)) {
    const pkg = /** @type {{ pawge?: { studio?: { pet?: unknown, export?: unknown } } }} */ (JSON.parse(readFileSync(pkgPath, 'utf8')));
    fromPkg = pkg.pawge?.studio ?? {};
  }
  const petRaw = flags['pet'] ?? (typeof fromPkg.pet === 'string' ? fromPkg.pet : null);
  const exportName = flags['export'] ?? (typeof fromPkg.export === 'string' ? fromPkg.export : 'default');
  const port = Number(flags['port'] ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65534) throw new Error(`端口不正确：${String(flags['port'])}`);
  const pet = petRaw === null ? null : isAbsolute(petRaw) ? petRaw : resolve(cwd, petRaw);
  if (pet !== null && !existsSync(pet)) throw new Error(`找不到宠物入口：${pet}`);
  return { command, pet, exportName, port, host: flags['host'] ?? '127.0.0.1', root: cwd };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), process.cwd());
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n\n${HELP}`);
    process.exit(2);
  }
  if (args.command !== 'studio') {
    process.stdout.write(HELP);
    process.exit(args.command === null || args.command === 'help' || args.command === '--help' ? 0 : 2);
  }
  if (args.pet !== null) {
    process.env['PAWGE_STUDIO_PET'] = args.pet;
    process.env['PAWGE_STUDIO_EXPORT'] = args.exportName;
    process.env['PAWGE_STUDIO_ROOT'] = args.root;
  }
  const { createServer } = await import('vite');
  const configFile = resolve(STUDIO_DIR, 'vite.config.mjs');
  const main = await createServer({ configFile, root: STUDIO_DIR, server: { port: args.port, strictPort: true, host: args.host } });
  const frame = await createServer({ configFile, root: STUDIO_DIR, server: { port: args.port + 1, strictPort: true, host: args.host, hmr: false } });
  await main.listen();
  await frame.listen();
  const url = `http://${args.host}:${String(args.port)}/${args.pet !== null ? '?kind=user' : ''}`;
  process.stdout.write(`Pawge Studio：${url}\n${args.pet !== null ? `你的宠物：${args.pet}\n` : '没有指定宠物，只有灰盒与官方宠物。\n'}`);
  const stop = () => {
    void Promise.all([main.close(), frame.close()]).then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
