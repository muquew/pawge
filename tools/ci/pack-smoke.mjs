// 包清单冒烟：五包 npm pack --dry-run 断言关键文件在清单内，WordPress zip 存在。
// 发包少文件是最贵的错，这道门禁在 CI 里挡。
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const expectations = [
  ['packages/pawge', ['dist/index.mjs', 'dist/index.cjs', 'dist/pawge.min.js', 'dist/packs/bookmark.petpack.json', 'dist/packs/chameleon.petpack.json', 'dist/pets/chameleon.mjs', 'types/index.d.ts', 'types/chameleon.d.ts', 'LICENSE', 'README.md']],
  ['packages/adapters/react', ['dist/index.mjs', 'dist/index.cjs']],
  ['packages/adapters/vue', ['dist/index.mjs', 'dist/index.cjs']],
  ['packages/adapters/svelte', ['dist/index.mjs', 'dist/index.cjs']],
  ['packages/adapters/angular', ['dist/index.mjs', 'dist/index.cjs']],
];

let failed = false;
for (const [dir, required] of expectations) {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: join(root, dir), encoding: 'utf8',
  });
  // npm 版本间 pack --json 形状不同（数组或对象），且可能带通知前缀：容错解析。
  const jsonStart = Math.min(...['[', '{'].map((c) => { const i = out.indexOf(c); return i === -1 ? Infinity : i; }));
  const parsed = JSON.parse(out.slice(jsonStart));
  const entry = Array.isArray(parsed) ? parsed[0] : (parsed.files ? parsed : Object.values(parsed)[0]);
  const files = (entry.files || []).map((f) => f.path);
  const missing = required.filter((r) => !files.includes(r));
  if (missing.length) {
    failed = true;
    console.error(`[FAIL] ${dir}: missing ${missing.join(', ')} (has: ${files.join(', ')})`);
  } else {
    console.log(`[OK] ${dir}: ${files.length} files, key files present`);
  }
}

const zip = join(root, 'packages/adapters/wordpress/dist/pawge.zip');
if (!existsSync(zip)) {
  failed = true;
  console.error('[FAIL] wordpress: dist/pawge.zip missing (run npm run build first)');
} else {
  console.log('[OK] wordpress: dist/pawge.zip present');
}

process.exit(failed ? 1 : 0);
