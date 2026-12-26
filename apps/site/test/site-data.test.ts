import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createBookmarkSkills } from '@pawge/pet-bookmark';
import { createChameleonSkills } from '@pawge/pet-chameleon';
import { describe, expect, it } from 'vitest';
import { TRICKS, trickName, type TrickId } from '../src/data/pets';
import { PRIVACY_LIST } from '../src/data/privacy';
import { LANGS, UI_MESSAGES } from '../src/i18n/ui';
import { preferredLang } from '../src/scripts/lang-redirect';

const path = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));

describe('“它们俩”那一页与宠物包一致（蓝图 9.5）', () => {
  const pkg = { bookmark: createBookmarkSkills(), chameleon: createChameleonSkills() };
  const sample = readFileSync(path('../src/components/SamplePage.astro'), 'utf8');
  const page = readFileSync(path('../src/pages/[lang]/pets/index.astro'), 'utf8');
  it('能点的本事都是那只宠物平时自己也会做的，也对着样张上真有的东西做', () => {
    for (const [id, { pet, target }] of Object.entries(TRICKS)) {
      const def = pkg[pet].find((d) => d.meta.id === id);
      expect(def?.meta.trigger, id).toBe('both');
      if (target === null) expect(def?.verbs, id).toEqual([]);
      else expect(sample, id).toContain(`id="${target.slice(1)}"`);
    }
  });
  it('每个本事在中英文里各点一次，名字两种语言都有', () => {
    for (const id of Object.keys(TRICKS) as TrickId[]) {
      expect(page.split(`id="${id}"`).length - 1, id).toBe(LANGS.length);
      for (const lang of LANGS) expect(trickName(id, lang).length, id).toBeGreaterThan(0);
    }
  });
});

describe('文档与界面文案', () => {
  it('两种语言的正文齐全、小节数一致', () => {
    const files = (lang: string): string[] => readdirSync(path(`../src/content/${lang}/`)).sort();
    expect(files('en')).toEqual(files('zh'));
    for (const file of files('zh')) {
      const count = (lang: string): number => (readFileSync(path(`../src/content/${lang}/${file}`), 'utf8').match(/^## /gm) ?? []).length;
      expect(count('en'), file).toBe(count('zh'));
    }
  });
  it('中英文界面文案键完全一致', () => {
    expect(Object.keys(UI_MESSAGES.en).sort()).toEqual(Object.keys(UI_MESSAGES.zh).sort());
  });
});

describe('隐私清单和扩展一致', () => {
  it('扩展要的每一样权限都写在清单里', () => {
    const manifest = readFileSync(path('../../extension/build/manifest.mjs'), 'utf8');
    const permissions = [...(/ PERMISSIONS = .*?\(\[(.*?)\]\)/.exec(manifest)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1] ?? '');
    expect(permissions.length).toBeGreaterThan(0);
    for (const lang of LANGS) {
      const list = PRIVACY_LIST.flatMap((g) => g.items.map((i) => i[lang])).join('\n');
      for (const permission of permissions) expect(list, lang).toContain(permission);
    }
  });
});

describe('首访语言（蓝图 9.5）', () => {
  it('按浏览器语言列表取第一个认识的语言，访客选过的优先', () => {
    expect(preferredLang(['zh-TW', 'en'], null)).toBe('zh');
    expect(preferredLang(['fr-FR', 'en-GB', 'zh'], null)).toBe('en');
    expect(preferredLang(['ja'], null)).toBe('en');
    expect(preferredLang(['en-US'], 'zh')).toBe('zh');
    expect(preferredLang(['zh-CN'], 'xx')).toBe('zh');
  });
});
