import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, hostMatches, normalizeHost, ownRule, ruleFor, sanitizeSettings, sessionOffFor, siteVerdict, withRule, withSessionOff, withVisitorChange } from '../src/shared/settings.js';

const page = { host: 'docs.example.com', topFrame: true, metaOff: false, sessionOff: [] as string[] };

describe('扩展设置与按站点规则（蓝图 7.7 第 4、5 条）', () => {
  it('任意输入都重建成干净的设置；非法字段回到默认值，未知宠物与重复主机名被丢弃', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({
      pets: ['chameleon', 'wolf', 'chameleon', 'bookmark'],
      variants: { bookmark: 'paper', chameleon: '<script>', wolf: 'x' },
      muted: 'yes',
      skillFrequency: 'lively',
      domEffects: 'everything',
      siteRules: [{ host: 'HTTPS://www.Example.com/path', off: true }, { host: 'example.com', muted: true }, { host: 'not a host' }, 7],
    });
    expect(s.pets).toEqual(['chameleon', 'bookmark']);
    expect(s.variants).toEqual({ bookmark: 'paper' });
    expect(s.muted).toBe(true);
    expect(s.skillFrequency).toBe('lively');
    expect(s.domEffects).toBe('full');
    expect(s.siteRules).toEqual([{ host: 'example.com', off: false, reduced: false, muted: true, allowAppPages: false }]);
  });

  it('主机名规范化：去协议、路径、端口与 www.；匹配自身与子域名', () => {
    expect(normalizeHost(' https://WWW.GitHub.com:443/foo?x ')).toBe('github.com');
    expect(normalizeHost('localhost')).toBe('localhost');
    expect(normalizeHost('http://My_App.localhost:3000/')).toBe('my_app.localhost');
    expect(normalizeHost('http://[::1]:3000/')).toBe('[::1]');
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

  it('上一级域名关着时，在子域名上打开真的打得开：什么都没设的那条也要留着', () => {
    const parent = withRule(DEFAULT_SETTINGS, { ...ownRule(DEFAULT_SETTINGS, 'example.com'), off: true });
    expect(siteVerdict(parent, page).enabled).toBe(false);
    const s = withRule(parent, { ...ownRule(parent, 'docs.example.com'), off: false });
    expect(siteVerdict(s, page).enabled).toBe(true);
    expect(siteVerdict(s, { ...page, host: 'example.com' }).enabled).toBe(false);
  });

  it('“关到退出浏览器为止”连子域名一起算', () => {
    expect(sessionOffFor(['example.com'], 'docs.example.com')).toBe(true);
    expect(sessionOffFor(['docs.example.com'], 'example.com')).toBe(false);
  });

  it('上一级域名这次关着：在子域名上打开、再关上，都不动上一级的', () => {
    const on = withSessionOff(['example.com'], 'docs.example.com', false);
    expect(sessionOffFor(on, 'docs.example.com')).toBe(false);
    expect(sessionOffFor(on, 'a.docs.example.com')).toBe(false);
    expect(sessionOffFor(on, 'example.com')).toBe(true);
    expect(sessionOffFor(on, 'mail.example.com')).toBe(true);
    expect(withSessionOff(on, 'docs.example.com', true)).toEqual(['example.com']);
    // 平常的开和关：不留多余的记录
    expect(withSessionOff([], 'example.com', true)).toEqual(['example.com']);
    expect(withSessionOff(['example.com'], 'example.com', false)).toEqual([]);
    expect(withSessionOff([], 'example.com', false)).toEqual([]);
  });

  it('菜单或小窗里改设置：只动改过的几项；本站单独静音过的，说要出声就一起解开', () => {
    const s = withRule({ ...DEFAULT_SETTINGS, muted: true, skillFrequency: 'rare' }, { ...ownRule(DEFAULT_SETTINGS, 'example.com'), muted: true, reduced: true });
    expect(withVisitorChange(s, 'docs.example.com', { skillFrequency: 'lively' })).toEqual({ ...s, skillFrequency: 'lively' });
    const loud = withVisitorChange(s, 'docs.example.com', { muted: false });
    expect(siteVerdict(loud, page)).toMatchObject({ muted: false, domEffects: 'overlay-only' });
    expect(siteVerdict(loud, { ...page, host: 'example.com' }).muted).toBe(true);
    expect(withVisitorChange(s, null, { muted: false }).siteRules).toEqual(s.siteRules);
  });

  it('站点 meta、用户规则与仅本次关闭同时生效，取更保守者', () => {
    const s = withRule({ ...DEFAULT_SETTINGS, muted: false, domEffects: 'composite-only' }, { host: 'example.com', off: false, reduced: true, muted: true, allowAppPages: true });
    const v = siteVerdict(s, page);
    expect(v).toMatchObject({ enabled: true, muted: true, domEffects: 'overlay-only', effectsCap: 'overlay-only', appPages: 'normal' });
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
