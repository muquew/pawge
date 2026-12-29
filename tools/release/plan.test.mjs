// @ts-check
import { describe, expect, it } from 'vitest';
import { afterFailure, notesFor, publishOrder, releaseVersion } from './plan.mjs';

/** @param {string} name @param {string[]} [deps] @param {string} [version] */
const pkg = (name, deps = [], version = '1.0.0') => ({ name, version, dir: `/${name}`, deps });

describe('发布顺序', () => {
  it('被依赖的先发，工作区以外的依赖不管', () => {
    expect(publishOrder([pkg('sdk', ['core', 'contracts', 'left-pad']), pkg('core', ['contracts']), pkg('contracts')]).map((p) => p.name)).toEqual(['contracts', 'core', 'sdk']);
  });
  it('成环时报错，不会一直转', () => {
    expect(() => publishOrder([pkg('a', ['b']), pkg('b', ['a'])])).toThrow(/成环/);
  });
});

describe('版本号', () => {
  it('全部一致才发', () => {
    expect(releaseVersion([pkg('a'), pkg('b')])).toBe('1.0.0');
    expect(() => releaseVersion([pkg('a'), pkg('b', [], '1.0.1')])).toThrow(/一致/);
    expect(() => releaseVersion([pkg('a', [], '0.0.0')])).toThrow(/定版/);
  });
});

describe('npm publish 失败之后', () => {
  it.each([
    ['npm error code E403\nnpm error 403 You cannot publish over the previously published versions: 1.0.0.', 'published'],
    ['npm error code EPUBLISHCONFLICT', 'published'],
    ['npm error code E429\nnpm error 429 Too Many Requests', 'rate-limited'],
    ['npm error code E503', 'retry'],
    ['npm error code TLOG_CREATE_ENTRY_ERROR', 'retry'],
    ['npm error code E404\nnpm error 404 Not Found - PUT https://registry.npmjs.org/@pawge%2fsdk', 'fatal'],
    ['npm error code ENEEDAUTH', 'retry'],
    ['npm error code CA_CREATE_SIGNING_CERTIFICATE_ERROR', 'retry'],
  ])('%s → %s', (output, next) => {
    expect(afterFailure(output)).toBe(next);
  });
});

describe('发布说明', () => {
  const log = '# Changelog\n\n## 1.0.10\n\nten\n\n## 1.0.1 (2027-01-02)\n\none\n\n### Fixed\n\n- x\n\n## 1.0.0\n';
  it('只取这个版本的那一段', () => {
    expect(notesFor(log, '1.0.1')).toBe('one\n\n### Fixed\n\n- x\n');
    expect(notesFor(log, '1.0.10')).toBe('ten\n');
  });
  it('没有或是空的就报错', () => {
    expect(() => notesFor(log, '2.0.0')).toThrow(/没有/);
    expect(() => notesFor(log, '1.0.0')).toThrow(/空/);
  });
});
