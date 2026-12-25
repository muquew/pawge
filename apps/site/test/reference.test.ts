import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SITE_CSP } from '../src/data/csp';
import { DIAGNOSTICS, DIRECTOR, ERRORS, EVENTS, INSTANCE, LANDMARKS, OPTIONS, type RefRow } from '../src/data/reference';

/** 配置参考页逐项对账 @pawge/contracts 源码：契约增删字段而参考页没跟上时，这里失败 */

const path = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));
const SDK = readFileSync(path('../../../packages/contracts/src/sdk.ts'), 'utf8');

/** 取 `export interface Name { ... }` 的顶层成员名（属性与方法） */
function members(source: string, name: string): string[] {
  const start = source.indexOf(`export interface ${name} {`);
  if (start < 0) throw new Error(`契约里找不到 ${name}`);
  let i = source.indexOf('{', start);
  const bodyStart = i + 1;
  for (let depth = 0; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) break;
  }
  const out: string[] = [];
  let d = 0;
  for (const line of source.slice(bodyStart, i).split('\n')) {
    const code = line.replace(/\/\/.*$/, '').replace(/\/\*\*?.*?\*\//g, '');
    if (d === 0) {
      const m = /^\s*(?:readonly\s+)?([A-Za-z_]\w*)\??\s*[(:<]/.exec(code);
      if (m?.[1]) out.push(m[1]);
    }
    for (const ch of code) {
      if (ch === '{' || ch === '(') d++;
      else if (ch === '}' || ch === ')') d--;
    }
  }
  return [...new Set(out)].sort();
}

const names = (rows: ReadonlyArray<RefRow>): string[] => rows.map((r) => r.name).sort();

describe('配置参考与契约一致', () => {
  it('PawgeOptions 全部选项', () => {
    expect(names(OPTIONS)).toEqual(members(SDK, 'PawgeOptions'));
  });
  it('PawgeDirector 编排 API', () => {
    expect(names(DIRECTOR)).toEqual(members(SDK, 'PawgeDirector'));
  });
  it('实例方法', () => {
    expect(names(INSTANCE)).toEqual(members(SDK, 'PawgeInstance'));
  });
  it('事件表', () => {
    expect(names(EVENTS)).toEqual(members(SDK, 'PawgeEventMap'));
  });
  it('诊断字段', () => {
    expect(names(DIAGNOSTICS)).toEqual(members(SDK, 'PawgeDiagnostics'));
  });
  it('错误码', () => {
    const union = /export type PawgeErrorCode =([\s\S]*?);/.exec(SDK)?.[1] ?? '';
    const codes = [...union.matchAll(/'(ERR_[A-Z_]+)'/g)].map((m) => m[1] ?? '').sort();
    expect(codes.length).toBeGreaterThan(0);
    expect(names(ERRORS)).toEqual(codes);
  });
  it('data-pawge-* 地标与感知、DOM 沙箱实际读取的属性一致', () => {
    const used = new Set<string>();
    for (const pkg of ['perception', 'dom-sandbox']) {
      const dir = path(`../../../packages/${pkg}/src/`);
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
        for (const m of readFileSync(`${dir}${f}`, 'utf8').matchAll(/data-pawge-([a-z][a-z-]*[a-z])/g)) used.add(`data-pawge-${m[1] ?? ''}`);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    expect(names(LANDMARKS)).toEqual([...used].sort());
  });
  it('脚本标签的 data-* 属性表与 SDK 实际读取的属性一致', () => {
    const source = readFileSync(path('../../../packages/sdk/src/attributes.ts'), 'utf8');
    const read = [...source.matchAll(/get\('([a-z-]+)'\)/g)].map((m) => `data-${m[1] ?? ''}`).sort();
    expect(read.length).toBeGreaterThan(0);
    for (const lang of ['zh', 'en']) {
      const doc = readFileSync(path(`../src/content/${lang}/integration.md`), 'utf8');
      expect([...doc.matchAll(/^\| `(data-[a-z-]+)` \|/gm)].map((m) => m[1] ?? '').sort(), lang).toEqual(read);
    }
  });
  it('配置参考里写的 CSP 就是本站用的那一条', () => {
    for (const lang of ['zh', 'en']) {
      const doc = readFileSync(path(`../src/content/${lang}/integration.md`), 'utf8');
      const policy = /```text\n([\s\S]*?)```/.exec(doc)?.[1] ?? '';
      expect(policy.split(';').map((d) => d.trim()), lang).toEqual(SITE_CSP.split('; '));
    }
  });
  it('每一行都有中英文说明，说明里的反引号成对', () => {
    for (const r of [...OPTIONS, ...LANDMARKS, ...DIRECTOR, ...INSTANCE, ...EVENTS, ...DIAGNOSTICS, ...ERRORS]) {
      for (const lang of ['zh', 'en'] as const) {
        expect(r.text[lang].length, `${r.name} ${lang}`).toBeGreaterThan(1);
        expect(r.text[lang].split('`').length % 2, `${r.name} ${lang}`).toBe(1);
      }
    }
  });
});
