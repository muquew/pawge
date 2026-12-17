#!/usr/bin/env node
// @ts-check
/**
 * pnpm create pawge-pet <目录> [--id <宠物 id>] [--name <显示名>]
 * 宠物 id 缺省取目录名；显示名缺省取 id 的驼峰形式。
 */
import { basename, resolve } from 'node:path';
import { scaffold } from './scaffold.mjs';

const HELP = '用法：pnpm create pawge-pet <目录> [--id <宠物 id>] [--name <显示名>]\n';

async function main() {
  const args = process.argv.slice(2);
  /** @type {string | null} */
  let dir = null;
  /** @type {Record<string, string>} */
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--help' || a === '-h') {
      process.stdout.write(HELP);
      return;
    }
    if (a.startsWith('--')) {
      const v = args[++i];
      if (v === undefined) throw new Error(`${a} 需要一个值`);
      flags[a.slice(2)] = v;
    } else if (dir === null) dir = a;
    else throw new Error(`多余的参数：${a}`);
  }
  if (dir === null) throw new Error('请给出目录名');
  const target = resolve(process.cwd(), dir);
  const id = flags['id'] ?? basename(target);
  const files = await scaffold({ dir: target, id, ...(flags['name'] !== undefined ? { name: flags['name'] } : {}) });
  process.stdout.write(`已生成宠物 ${id}（${String(files.length)} 个文件）：${target}\n\n下一步：\n  cd ${dir}\n  npm install\n  npm test        # 一致性套件\n  npm run studio  # 在 Pet Studio 里看它\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n\n${HELP}`);
  process.exit(1);
});
