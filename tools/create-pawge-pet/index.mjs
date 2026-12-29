#!/usr/bin/env node
// @ts-check
/**
 * pnpm create @pawge/pet <目录> [--id <宠物 id>] [--name <显示名>]
 * 宠物 id 缺省取目录名；显示名缺省取 id 的驼峰形式。
 */
import { basename, resolve } from 'node:path';
import { scaffold } from './scaffold.mjs';

const HELP = 'Usage: pnpm create @pawge/pet <directory> [--id <pet-id>] [--name <display name>]\n';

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
      if (v === undefined) throw new Error(`${a} needs a value`);
      flags[a.slice(2)] = v;
    } else if (dir === null) dir = a;
    else throw new Error(`Unexpected argument: ${a}`);
  }
  if (dir === null) throw new Error('Which directory should the pet go in?');
  const target = resolve(process.cwd(), dir);
  const id = flags['id'] ?? basename(target);
  const files = await scaffold({ dir: target, id, ...(flags['name'] !== undefined ? { name: flags['name'] } : {}) });
  process.stdout.write(`Created ${id} in ${target} (${String(files.length)} files)\n\nNext:\n  cd ${dir}\n  npm install\n  npm test        # check it with the conformance suites\n  npm run studio  # see it in Pet Studio\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n\n${HELP}`);
  process.exit(1);
});
