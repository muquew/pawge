import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createBookmarkSkills } from '@pawge/pet-bookmark';
import { createChameleonSkills } from '@pawge/pet-chameleon';
import { describe, expect, it } from 'vitest';
import { PETS } from '../src/data/pets';
import { DOCS_NAV, LANGS, NAV, UI_MESSAGES } from '../src/i18n/ui';
import { preferredLang } from '../src/scripts/lang-redirect';

const path = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));

describe('宠物页与宠物包一致（蓝图 9.5）', () => {
  const pkg = { bookmark: createBookmarkSkills(), chameleon: createChameleonSkills() };
  const sample = readFileSync(path('../src/components/SamplePage.astro'), 'utf8');
  it('它自己也会做的本事都列出来，一个不多、一个不少，两种语言都写了平时什么时候做', () => {
    for (const pet of PETS) {
      const both = pkg[pet.id].filter((d) => d.meta.trigger === 'both').map((d) => d.meta.id);
      expect(pet.tricks.map((s) => s.id)).toEqual(both);
      for (const s of pet.tricks) for (const lang of LANGS) expect(s.name[lang].length * s.when[lang].length, s.id).toBeGreaterThan(0);
    }
  });
  it('每个本事都对着样张上真有的东西做；没有目标的只能是自己不挑目标的', () => {
    for (const pet of PETS) {
      for (const s of pet.tricks) {
        if (s.target === null) expect(pkg[pet.id].find((d) => d.meta.id === s.id)?.verbs, s.id).toEqual([]);
        else expect(sample, s.id).toContain(`id="${s.target.slice(1)}"`);
      }
    }
  });
});

describe('文档与界面文案', () => {
  it('文档都有导航入口，两种语言的正文齐全、小节数一致', () => {
    expect(NAV.some((n) => n.path === DOCS_NAV[0].path)).toBe(true);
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

describe('首访语言（蓝图 9.5）', () => {
  it('按浏览器语言列表取第一个认识的语言，访客选过的优先', () => {
    expect(preferredLang(['zh-TW', 'en'], null)).toBe('zh');
    expect(preferredLang(['fr-FR', 'en-GB', 'zh'], null)).toBe('en');
    expect(preferredLang(['ja'], null)).toBe('en');
    expect(preferredLang(['en-US'], 'zh')).toBe('zh');
    expect(preferredLang(['zh-CN'], 'xx')).toBe('zh');
  });
});
