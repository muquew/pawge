import { describe, expect, it } from 'vitest';
import type { VisitorSettings } from '@pawge/contracts';
import { SharedVisitorSettings } from '../src/runtime/visitor-settings.js';
import { DEFAULT_SETTINGS, ownRule, sanitizeSettings, SETTINGS_KEY, siteVerdict, withRule, type ExtensionSettings } from '../src/shared/settings.js';
import { fakeStorageArea } from './fakes.js';

const verdictOf = (s: ExtensionSettings): ReturnType<typeof siteVerdict> => siteVerdict(s, { host: 'example.com', topFrame: true, metaOff: false, sessionOff: [] });

describe('宠物菜单和小窗改的是同一份设置', () => {
  it('菜单里接连改几项：都写进扩展设置，别的设置不动', async () => {
    const area = fakeStorageArea();
    const settings = withRule({ ...DEFAULT_SETTINGS, pets: ['chameleon'] }, { ...ownRule(DEFAULT_SETTINGS, 'example.com'), muted: true });
    await area.set({ [SETTINGS_KEY]: settings });
    const shared = new SharedVisitorSettings(area, 'example.com', settings, verdictOf(settings));
    expect(await shared.load()).toEqual({ muted: true, skillFrequency: 'normal', domEffects: 'full', skillNameBubble: false });
    await Promise.all([shared.save({ muted: false }), shared.save({ skillFrequency: 'lively' }), shared.save({ skillNameBubble: true })]);
    const stored = sanitizeSettings(area.data.get(SETTINGS_KEY));
    expect(stored).toMatchObject({ pets: ['chameleon'], muted: false, skillFrequency: 'lively', skillNameBubble: true, siteRules: [] });
    expect(verdictOf(stored).muted).toBe(false);
  });

  it('小窗里改了：告诉内核完整的一份；退订以后不再说', () => {
    const shared = new SharedVisitorSettings(fakeStorageArea(), 'example.com', DEFAULT_SETTINGS, verdictOf(DEFAULT_SETTINGS));
    const heard: VisitorSettings[] = [];
    const off = shared.subscribe((s) => heard.push(s));
    const next: ExtensionSettings = { ...DEFAULT_SETTINGS, muted: false, skillFrequency: 'off', domEffects: 'overlay-only' };
    shared.update(next, verdictOf(next));
    off();
    shared.update(DEFAULT_SETTINGS, verdictOf(DEFAULT_SETTINGS));
    expect(heard).toEqual([{ muted: false, skillFrequency: 'off', domEffects: 'overlay-only', skillNameBubble: false }]);
  });

  it('写入失败要说出来，后面的照样写', async () => {
    const area = fakeStorageArea();
    const set = area.set.bind(area);
    let fail = true;
    area.set = (items) => (fail ? Promise.reject(new Error('context invalidated')) : set(items));
    const shared = new SharedVisitorSettings(area, 'example.com', DEFAULT_SETTINGS, verdictOf(DEFAULT_SETTINGS));
    await expect(shared.save({ muted: false })).rejects.toThrow('context invalidated');
    fail = false;
    await shared.save({ skillFrequency: 'rare' });
    expect(sanitizeSettings(area.data.get(SETTINGS_KEY)).skillFrequency).toBe('rare');
  });
});
