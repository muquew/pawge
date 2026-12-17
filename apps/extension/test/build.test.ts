import { describe, expect, it } from 'vitest';
import { FORBIDDEN_PERMISSIONS, LOCALE_MESSAGES, manifestFor, PERMISSIONS, TARGETS } from '../build/manifest.mjs';
import { webOrigins } from '../src/background/registration.js';
import { PET_CATALOG } from '../src/shared/catalog.js';
import { POPUP_MESSAGES } from '../src/shared/i18n.js';
import { OFFICIAL_PET_NAMES } from '../src/shared/settings.js';
import { createBookmark, BOOKMARK_LOCALES } from '@pawge/pet-bookmark';
import { createChameleon, CHAMELEON_LOCALES } from '@pawge/pet-chameleon';

describe('三目标清单：权限最小化（蓝图 7.7 第 1、3 条）', () => {
  it.each(TARGETS)('%s：只有 storage / scripting / activeTab，主机权限按需，不声明内容脚本', (target) => {
    const m = manifestFor(target, { version: '1.2.3' });
    expect(m['manifest_version']).toBe(3);
    expect(m['permissions']).toEqual([...PERMISSIONS]);
    for (const p of FORBIDDEN_PERMISSIONS) expect(m['permissions']).not.toContain(p);
    expect(m['optional_host_permissions']).toEqual(['<all_urls>']);
    expect(m).not.toHaveProperty('host_permissions');
    expect(m).not.toHaveProperty('content_scripts');
    expect(JSON.stringify(m)).not.toMatch(/https?:\/\/(?!\*)/); // 不含任何远程地址
    const war = (m['web_accessible_resources'] as Array<Record<string, unknown>>)[0];
    expect(war?.['resources']).toEqual(['runtime/runtime.js']);
    expect(war?.['use_dynamic_url']).toBe(target === 'chromium' ? true : undefined);
  });

  it('后台：Chromium 与 Safari 为 Service Worker，Firefox 为事件页并带 gecko 标识', () => {
    expect(manifestFor('chromium', { version: '1' })['background']).toEqual({ service_worker: 'background/main.js' });
    expect(manifestFor('safari', { version: '1' })['background']).toEqual({ service_worker: 'background/main.js' });
    const ff = manifestFor('firefox', { version: '1' });
    expect(ff['background']).toEqual({ scripts: ['background/main.js'] });
    expect(ff['browser_specific_settings']).toMatchObject({ gecko: { id: expect.stringMatching(/@/) as unknown } });
  });

  it('测试构建才预授予本机主机权限', () => {
    expect(manifestFor('chromium', { version: '1', e2eHosts: ['http://127.0.0.1/*'] })['host_permissions']).toEqual(['http://127.0.0.1/*']);
  });

  it('扩展名与描述两种语言键集合一致', () => {
    expect(Object.keys(LOCALE_MESSAGES.zh_CN).sort()).toEqual(Object.keys(LOCALE_MESSAGES.en).sort());
  });

  it('引导脚本只匹配网页来源', () => {
    expect(webOrigins(['<all_urls>', 'chrome-extension://x/*', 'http://localhost/*', 'https://*/*', 'file:///*'])).toEqual(['<all_urls>', 'http://localhost/*', 'https://*/*']);
  });
});

describe('Popup 目录与文案', () => {
  const pets = { bookmark: createBookmark(), chameleon: createChameleon() };
  const locales = { bookmark: BOOKMARK_LOCALES, chameleon: CHAMELEON_LOCALES };

  it.each(OFFICIAL_PET_NAMES)('%s：方案、默认方案与记忆版本和宠物包一致；显示名取宠物词典', (name) => {
    const pet = pets[name];
    expect(PET_CATALOG[name].variants).toEqual((pet.variants ?? []).map((v) => v.id));
    expect(PET_CATALOG[name].defaultVariant).toBe(pet.activeVariant);
    expect(PET_CATALOG[name].schemaVersion).toBe(pet.meta.schemaVersion);
    const dict = locales[name];
    expect(POPUP_MESSAGES.zh[`pet.${name}`]).toBe(dict['zh']?.['pet.name']);
    expect(POPUP_MESSAGES.en[`pet.${name}`]).toBe(dict['en']?.['pet.name']);
  });

  it('Popup 中英文案键集合一致，美术方案都有名字', () => {
    expect(Object.keys(POPUP_MESSAGES.zh).sort()).toEqual(Object.keys(POPUP_MESSAGES.en).sort());
    for (const entry of Object.values(PET_CATALOG)) for (const v of entry.variants) expect(Object.keys(POPUP_MESSAGES.zh)).toContain(`variant.${v}`);
  });
});

describe('引导脚本注册跟随已授予的主机权限', () => {
  it('授予后注册、撤销后注销；匹配列表不变时不重复注册', async () => {
    const { syncBootRegistration, BOOT_SCRIPT_ID } = await import('../src/background/registration.js');
    let origins: string[] = [];
    let registered: Array<{ id: string; matches?: readonly string[] }> = [];
    let registerCalls = 0;
    const api = {
      permissions: { getAll: () => Promise.resolve({ origins }) },
      scripting: {
        getRegisteredContentScripts: () => Promise.resolve(registered),
        registerContentScripts: (s: ReadonlyArray<{ id: string; matches?: readonly string[] }>) => {
          registerCalls++;
          registered = [...s];
          return Promise.resolve();
        },
        unregisterContentScripts: () => {
          registered = [];
          return Promise.resolve();
        },
      },
    } as unknown as Parameters<typeof syncBootRegistration>[0];
    expect(await syncBootRegistration(api)).toEqual([]);
    origins = ['<all_urls>'];
    await syncBootRegistration(api);
    expect(registered.map((r) => r.id)).toEqual([BOOT_SCRIPT_ID]);
    await syncBootRegistration(api);
    expect(registerCalls).toBe(1);
    origins = [];
    await syncBootRegistration(api);
    expect(registered).toEqual([]);
  });
});
