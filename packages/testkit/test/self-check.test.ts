import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** 实施计划 P0.3 验收：每个一致性套件对故意违规的实现至少报出一条失败 */
describe('一致性套件能抓错', () => {
  const dir = path.join(import.meta.dirname, 'bad');
  const files = readdirSync(dir).filter((f) => f.endsWith('.bad.ts'));

  it('每个故意违规的实现都有失败用例', { timeout: 120_000 }, () => {
    const vitestBin = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs');
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'pawge-selfcheck-')), 'report.json');
    try {
      execFileSync(process.execPath, [vitestBin, 'run', '--config', path.join(dir, 'vitest.config.mjs'), '--reporter=json', `--outputFile=${out}`], { stdio: 'ignore' });
    } catch {
      // 预期失败：违规实现必然让套件报错
    }
    const report = JSON.parse(readFileSync(out, 'utf8')) as { testResults: Array<{ name: string; assertionResults: Array<{ status: string; title: string }> }> };
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const f of files) {
      const r = report.testResults.find((t) => t.name.endsWith(f));
      expect(r, `${f} 未运行`).toBeDefined();
      const failed = r?.assertionResults.filter((a) => a.status === 'failed').map((a) => a.title) ?? [];
      expect(failed.length, `${f} 应至少有一条失败`).toBeGreaterThan(0);
    }
  });
});
