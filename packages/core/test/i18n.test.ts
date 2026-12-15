import { describe, expect, it } from 'vitest';
import { BASE_MESSAGES, BaseI18n, localeChain, MISSING_TEXT_ICON } from '../src/index.js';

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
