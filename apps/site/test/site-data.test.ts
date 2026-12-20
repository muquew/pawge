import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createBookmarkSkills } from '@pawge/pet-bookmark';
import { createChameleonSkills } from '@pawge/pet-chameleon';
import { describe, expect, it } from 'vitest';
import { DOC_PAGES } from '../src/data/docs';
import { PET_ART } from '../src/data/art';
import { PETS, TRAITS, TRICK_TARGETS } from '../src/data/pets';
import { DOCS_NAV, LANGS, NAV, SECONDARY_NAV, UI_MESSAGES } from '../src/i18n/ui';
import { preferredLang } from '../src/scripts/lang-redirect';

const path = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));

describe('宠物图鉴与宠物包一致（蓝图 9.5）', () => {
  it('技能清单逐个对应，参数取自宠物包', () => {
    const pkg = { bookmark: createBookmarkSkills(), chameleon: createChameleonSkills() };
    for (const pet of PETS) {
      const defs = pkg[pet.id];
      expect(pet.skills.map((s) => s.id)).toEqual(defs.map((d) => d.meta.id));
      for (const s of pet.skills) {
        const d = defs.find((x) => x.meta.id === s.id);
        expect(s.trigger).toBe(d?.meta.trigger);
        expect(s.maxTier).toBe(d?.meta.maxTier);
        expect(s.verbs).toEqual(d?.verbs);
        expect(s.name.zh.length * s.name.en.length * s.desc.zh.length * s.desc.en.length).toBeGreaterThan(0);
      }
    }
  });
  it('性格五维齐全且在 0–1 之间；每只宠物一种画法', () => {
    for (const pet of PETS) for (const t of TRAITS) expect(pet.personality[t]).toBeGreaterThanOrEqual(0);
    for (const pet of PETS) for (const t of TRAITS) expect(pet.personality[t]).toBeLessThanOrEqual(1);
    expect(PETS.map((p) => p.variants.map((v) => v.id))).toEqual([['paper'], ['pixel']]);
  });
  it('首页每个可点播的技能都有演示目标', () => {
    for (const pet of PETS) {
      for (const s of pet.skills) {
        if (s.trigger === 'auto') continue;
        expect(Object.keys(TRICK_TARGETS), s.id).toContain(s.id);
        const target = TRICK_TARGETS[s.id] ?? null;
        // only a skill that picks no target of its own (no verbs) may be cast without one
        if (target === null) expect(s.verbs, s.id).toEqual([]);
        else expect(target, s.id).toMatch(/^#t-/);
      }
    }
  });
  it('单宠页每张技能卡都有它施展这个技能的画面', () => {
    for (const pet of PETS) {
      const castable = pet.skills.filter((s) => s.trigger !== 'auto').map((s) => s.id);
      expect(Object.keys(PET_ART[pet.id].skills).sort(), pet.id).toEqual([...castable].sort());
    }
  });
  it('站点用到的宠物图片都在，尺寸与文件一致', () => {
    for (const art of Object.values(PET_ART)) {
      for (const im of [art.portrait, ...art.poses, ...Object.values(art.skills).map((s) => s.image)]) {
        const buf = readFileSync(path(`../public/images/pets/${im.file}`));
        expect([buf.readUInt32BE(16), buf.readUInt32BE(20)], im.file).toEqual([im.w, im.h]);
      }
    }
  });
});

describe('文档与界面文案', () => {
  it('每篇文档两种语言都有，且导航里都有入口', () => {
    for (const [slug, page] of Object.entries(DOC_PAGES)) {
      for (const lang of LANGS) expect(existsSync(path(`../src/content/${lang}/${slug}.md`)), `${lang}/${slug}.md`).toBe(true);
      expect([...NAV, ...DOCS_NAV, ...SECONDARY_NAV].some((n) => n.path === page.path), page.path).toBe(true);
    }
  });
  it('中英文界面文案键完全一致', () => {
    expect(Object.keys(UI_MESSAGES.en).sort()).toEqual(Object.keys(UI_MESSAGES.zh).sort());
  });
  it('两种语言的文档小节数一致', () => {
    for (const slug of Object.keys(DOC_PAGES)) {
      const count = (lang: string): number => (readFileSync(path(`../src/content/${lang}/${slug}.md`), 'utf8').match(/^## /gm) ?? []).length;
      expect(count('en'), slug).toBe(count('zh'));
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
