// @ts-check
/**
 * 断言每条 Lint 禁令确实生效（反例必报、正例零误报）。
 * 每个夹具首行写 `// expect: <ruleId>[, <ruleId>]` 或 `// expect: none`，
 * 夹具报出的 pawge/ 与 boundaries/ 规则集合必须与声明完全一致（其他通用规则不计）。
 */
import { ESLint } from 'eslint';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const eslint = new ESLint({ cwd: root, ignore: false });
const results = await eslint.lintFiles([path.join(here, 'cases/**/*.ts')]);

let failures = 0;
for (const r of results) {
  const src = await readFile(r.filePath, 'utf8');
  const m = /^\/\/ expect: (.+)$/m.exec(src);
  const rel = path.relative(root, r.filePath);
  if (!m?.[1]) {
    console.error(`✗ ${rel}: 缺少 // expect: 声明`);
    failures++;
    continue;
  }
  const expected = new Set(m[1] === 'none' ? [] : m[1].split(',').map((s) => s.trim()));
  const actual = new Set(r.messages.map((x) => x.ruleId ?? `fatal: ${x.message}`).filter((id) => /^(pawge|boundaries)\/|^no-restricted-imports$|^fatal/.test(id)));
  const missing = [...expected].filter((x) => !actual.has(x));
  const extra = [...actual].filter((x) => !expected.has(x));
  if (missing.length || extra.length) {
    failures++;
    console.error(`✗ ${rel}\n  缺少: ${missing.join(', ') || '-'}\n  多出: ${extra.join(', ') || '-'}`);
    for (const x of r.messages) console.error(`    ${x.line}:${x.column} ${x.ruleId} ${x.message}`);
  } else {
    console.log(`✓ ${rel}`);
  }
}
if (results.length === 0) {
  console.error('未找到夹具');
  failures++;
}
process.exitCode = failures ? 1 : 0;
