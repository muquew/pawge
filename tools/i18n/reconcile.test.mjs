// @ts-check
import { describe, expect, it } from 'vitest';
import { placeholders, reconcile } from './reconcile.mjs';

const base = { en: { 'menu.mute': 'Mute', 'skill.pluck': 'Pluck' }, zh: { 'menu.mute': '静音', 'skill.pluck': '抠字' } };

describe('多语言对账（蓝图 7.5）', () => {
  it('占位符按名去重排序', () => {
    expect(placeholders('{b} and {a} and {b}')).toEqual(['a', 'b']);
  });

  it('一致的底座与宠物词典通过', () => {
    const pet = { id: 'p', defaultLocale: 'zh', locales: { zh: { 'line.hi': '嗨 {name}', 'line.hi#2': '你好 {name}', 'skill.x': '舌头' }, en: { 'line.hi': 'Hi {name}', 'line.hi#2': 'Hello {name}', 'skill.x': 'Tongue' } }, skillNameKeys: ['skill.x', 'skill.pluck'] };
    expect(reconcile(base, [pet])).toEqual([]);
  });

  it('缺键、多键、占位符不一致、变体断号、与底座重名、技能名缺失都会报告', () => {
    const pet = {
      id: 'p',
      defaultLocale: 'zh',
      locales: {
        zh: { 'line.hi': '嗨 {name}', 'line.hi#3': '哟', 'menu.mute': '别吵', 'line.only': '只有中文' },
        en: { 'line.hi': 'Hi', 'line.hi#3': 'Yo', 'menu.mute': 'Hush', 'line.extra': 'extra' },
      },
      skillNameKeys: ['skill.nope'],
    };
    const issues = reconcile(base, [pet]);
    expect(issues.some((i) => i.includes('缺少键 line.only'))).toBe(true);
    expect(issues.some((i) => i.includes('多出键 line.extra'))).toBe(true);
    expect(issues.some((i) => i.includes('line.hi 的占位符不一致'))).toBe(true);
    expect(issues.some((i) => i.includes('line.hi#3 不连续'))).toBe(true);
    expect(issues.some((i) => i.includes('menu.mute 与底座词典重名'))).toBe(true);
    expect(issues.some((i) => i.includes('技能名 skill.nope'))).toBe(true);
  });

  it('底座词典本身不一致、宠物缺默认语言词典也会报告', () => {
    expect(reconcile({ en: { a: 'A' }, zh: {} }, [])).toEqual(['底座词典：语言 zh 缺少键 a']);
    expect(reconcile(base, [{ id: 'q', defaultLocale: 'fr', locales: { en: {} } }])).toEqual(['宠物 q：defaultLocale fr 没有词典']);
  });
});
