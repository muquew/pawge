import { describe, expect, it } from 'vitest';
import { BASE_MESSAGES, BaseI18n, LINE_VARIANT_SEPARATOR, localeChain, MISSING_TEXT_ICON, petLine } from '../src/index.js';

describe('底座词典与回退链（蓝图 7.5）', () => {
  it('回退链：选定语言 -> 主前缀 -> 宠物默认 -> en，去重', () => {
    expect(localeChain('zh-TW', 'ja')).toEqual(['zh-TW', 'zh', 'ja', 'en']);
    expect(localeChain('en-GB', 'en')).toEqual(['en-GB', 'en']);
  });

  it('中英词典键集合一致', () => {
    const en = Object.keys(BASE_MESSAGES['en'] ?? {}).sort();
    const zh = Object.keys(BASE_MESSAGES['zh'] ?? {}).sort();
    expect(zh).toEqual(en);
    expect(en.length).toBeGreaterThan(20);
  });

  it('按语言回退、站长覆盖优先、参数插值', () => {
    const t = new BaseI18n('zh-CN', { zh: { 'menu.hide': '先藏起来' } });
    expect(t.t('menu.hide')).toBe('先藏起来');
    expect(t.t('menu.pet')).toBe('摸摸');
    expect(t.t('menu.resummon', { name: '灰盒' })).toBe('重新召唤灰盒');
    t.locale = 'fr';
    expect(t.t('menu.pet')).toBe('Pet');
  });

  it('全部缺失时回退到情绪图标，绝不出现裸键', () => {
    const t = new BaseI18n('en', {});
    // @ts-expect-error -- 故意传入词典里不存在的键，验证运行时回退到图标
    expect(t.t('no.such.key')).toBe(MISSING_TEXT_ICON);
  });
});

describe('宠物台词变体（蓝图 2.5）', () => {
  const locales = {
    en: { 'line.a': 'A1', 'line.a#2': 'A2', 'line.a#3': 'A3', 'line.b': 'B' },
    zh: { 'line.a': '甲一', 'line.a#2': '甲二', 'line.a#3': '甲三', 'line.b': '乙' },
  };

  it('收集同一语言内的全部变体并按 pick 选择', () => {
    expect(petLine(locales, 'zh-CN', 'en', 'line.a', () => 0)).toBe('甲一');
    expect(petLine(locales, 'zh-CN', 'en', 'line.a', () => 2)).toBe('甲三');
    expect(petLine(locales, 'en', 'en', 'line.a', (n) => n - 1)).toBe('A3');
  });

  it('单条键与缺失键', () => {
    expect(petLine(locales, 'zh', 'en', 'line.b', () => 5)).toBe('乙');
    expect(petLine(locales, 'zh', 'en', 'line.none')).toBeNull();
    expect(petLine(undefined, 'zh', 'en', 'line.a')).toBeNull();
  });

  it('回退到默认语言时不混用两种语言的变体', () => {
    const partial = { en: { 'line.c': 'C1', 'line.c#2': 'C2' }, zh: {} };
    const seen = new Set<string>();
    for (let i = 0; i < 2; i++) seen.add(petLine(partial, 'zh', 'en', 'line.c', () => i) ?? '');
    expect([...seen].sort()).toEqual(['C1', 'C2']);
    expect(LINE_VARIANT_SEPARATOR).toBe('#');
  });
});
