import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, hostMatches, normalizeHost, ruleFor, sanitizeSettings, siteVerdict, withRule } from '../src/shared/settings.js';

const page = { host: 'docs.example.com', topFrame: true, metaOff: false, sessionOff: [] as string[] };

describe('扩展设置与按站点规则（蓝图 7.7 第 4、5 条）', () => {
  it('任意输入都重建成干净的设置；非法字段回到默认值，未知宠物与重复主机名被丢弃', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({
      pets: ['chameleon', 'wolf', 'chameleon', 'bookmark'],
      variants: { bookmark: 'toon3d', chameleon: '<script>', wolf: 'x' },
      muted: 'yes',
      skillFrequency: 'lively',
      domEffects: 'everything',
      siteRules: [{ host: 'HTTPS://www.Example.com/path', off: true }, { host: 'example.com', muted: true }, { host: 'not a host' }, 7],
    });
    expect(s.pets).toEqual(['chameleon', 'bookmark']);
    expect(s.variants).toEqual({ bookmark: 'toon3d' });
    expect(s.muted).toBe(true);
    expect(s.skillFrequency).toBe('lively');
    expect(s.domEffects).toBe('full');
    expect(s.siteRules).toEqual([{ host: 'example.com', off: false, reduced: false, muted: true, allowAppPages: false }]);
  });

  it('主机名规范化：去协议、路径、端口与 www.；匹配自身与子域名', () => {
    expect(normalizeHost(' https://WWW.GitHub.com:443/foo?x ')).toBe('github.com');
    expect(normalizeHost('localhost')).toBe('localhost');
    expect(normalizeHost('a b')).toBeNull();
    expect(normalizeHost('')).toBeNull();
    expect(hostMatches('gist.github.com', 'github.com')).toBe(true);
    expect(hostMatches('notgithub.com', 'github.com')).toBe(false);
  });

  it('最具体的规则生效；空规则被移除', () => {
    let s = withRule(DEFAULT_SETTINGS, { host: 'example.com', off: false, reduced: true, muted: false, allowAppPages: false });
    s = withRule(s, { host: 'docs.example.com', off: false, reduced: false, muted: true, allowAppPages: false });
    expect(ruleFor(s, 'docs.example.com')?.host).toBe('docs.example.com');
    expect(ruleFor(s, 'www.example.com')?.host).toBe('example.com');
    s = withRule(s, { host: 'example.com', off: false, reduced: false, muted: false, allowAppPages: false });
    expect(s.siteRules.map((r) => r.host)).toEqual(['docs.example.com']);
  });

  it('站点 meta、用户规则与仅本次关闭同时生效，取更保守者', () => {
    const s = withRule({ ...DEFAULT_SETTINGS, muted: false, domEffects: 'composite-only' }, { host: 'example.com', off: false, reduced: true, muted: true, allowAppPages: true });
    const v = siteVerdict(s, page);
    expect(v).toMatchObject({ enabled: true, muted: true, domEffects: 'overlay-only', appPages: 'normal' });
    // 全局更严格时不放宽
    expect(siteVerdict({ ...s, domEffects: 'off' }, page).domEffects).toBe('off');
    expect(siteVerdict(s, { ...page, metaOff: true })).toMatchObject({ enabled: false, reason: 'meta-off' });
    expect(siteVerdict(s, { ...page, sessionOff: ['example.com'] })).toMatchObject({ enabled: false, reason: 'session-off' });
    expect(siteVerdict(withRule(s, { host: 'example.com', off: true, reduced: false, muted: false, allowAppPages: false }), page)).toMatchObject({ enabled: false, reason: 'site-rule' });
    expect(siteVerdict(s, { ...page, topFrame: false })).toMatchObject({ enabled: false, reason: 'frame' });
    // 扩展默认在应用型页面上不出现（第 4.4 节）
    expect(siteVerdict(DEFAULT_SETTINGS, page).appPages).toBe('hide');
  });
});
