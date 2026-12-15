// @ts-check
import { describe, expect, it } from 'vitest';
import { DOMAIN_PACKAGES, ELEMENTS, KIT_PACKAGES, elementForDir } from './dag.mjs';

const byType = new Map(ELEMENTS.map((e) => [e.type, e]));

describe('DAG（蓝图 1.3）', () => {
  it('allow 只引用已登记的元素类型', () => {
    for (const e of ELEMENTS) for (const t of e.allow) expect(byType.has(t), `${e.type} -> ${t}`).toBe(true);
  });

  it('无环', () => {
    /** @type {Map<string, number>} 0 未访问 1 访问中 2 完成 */
    const state = new Map();
    /** @param {string} t @param {string[]} trail */
    const visit = (t, trail) => {
      if (state.get(t) === 1) throw new Error(`环：${[...trail, t].join(' -> ')}`);
      if (state.get(t) === 2) return;
      state.set(t, 1);
      for (const next of byType.get(t)?.allow ?? []) visit(next, [...trail, t]);
      state.set(t, 2);
    };
    for (const e of ELEMENTS) visit(e.type, []);
  });

  it('禁令 1：底座子域之间、core 与底座子域之间互不 import', () => {
    expect(byType.get('domain')?.allow).not.toContain('domain');
    expect(byType.get('core')?.allow).toEqual(['contracts', 'vocab']);
  });

  it('禁令 2：工具包之间互不 import', () => {
    expect(byType.get('kit')?.allow).not.toContain('kit');
  });

  it('禁令 4：工具包与宠物包不依赖任何底座运行时', () => {
    for (const t of ['kit', 'pet']) {
      for (const forbidden of ['domain', 'core', 'sdk']) expect(byType.get(t)?.allow).not.toContain(forbidden);
    }
  });

  it('只有 sdk 与 extension 两个组装根能同时依赖 core 与底座子域（Studio 作为调试工作台例外）', () => {
    const roots = ELEMENTS.filter((e) => e.allow.includes('core') && e.allow.includes('domain')).map((e) => e.type);
    expect(roots.sort()).toEqual(['extension', 'sdk', 'studio']);
  });

  it('contracts 不依赖任何包', () => {
    expect(byType.get('contracts')?.allow).toEqual([]);
  });

  it('目录映射', () => {
    for (const n of DOMAIN_PACKAGES) expect(elementForDir(`packages/${n}`)?.type).toBe('domain');
    for (const n of KIT_PACKAGES) expect(elementForDir(`packages/${n}`)?.type).toBe('kit');
    expect(elementForDir('packages/core')?.type).toBe('core');
    expect(elementForDir('pets/bookmark')?.type).toBe('pet');
    expect(elementForDir('apps/extension')?.type).toBe('extension');
    expect(elementForDir('packages/unknown')).toBeUndefined();
  });
});
