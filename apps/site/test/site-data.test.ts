import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OFFICIAL_PET_NAMES } from '@pawge/sdk/cards';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';
import { describe, expect, it } from 'vitest';
import { MOMENTS } from '../src/data/moments';
import { MAX_NAME_WIDTH, nameWidth, PETS, phrases, trickName } from '../src/data/pets';
import { PRIVACY_LIST } from '../src/data/privacy';
import { MAX_PETS } from '../src/data/sdk';
import { LANGS, UI_MESSAGES } from '../src/i18n/ui';
import { preferredLang } from '../src/scripts/lang-redirect';

const path = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));

/** WCAG 的对比度 */
function contrast(a: string, b: string): number {
  const light = (hex: string): number =>
    [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const v = Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0.05);
  const [x, y] = [light(a), light(b)];
  return Math.max(x, y) / Math.min(x, y);
}

// 从源码转译整只宠物，忙的机器上要好几秒：先载好，不算在用例的时限里
const SKILLS = new Map(await Promise.all(PETS.map(async ({ id }) => [id, (await OFFICIAL_PETS[id]()).getSkills?.() ?? []] as const)));

describe('宠物页上说的，和宠物包一致（蓝图 9.5）', () => {
  it('能领回家的每一只都有告示，次序也一样', () => {
    expect(PETS.map((p) => p.id)).toEqual(OFFICIAL_PET_NAMES);
  });
  for (const pet of PETS) {
    it(`${pet.id}：能点的本事都是它平时自己也会做的，样张上也真有它要的东西`, () => {
      const skills = SKILLS.get(pet.id) ?? [];
      for (const [skill, spot] of Object.entries(pet.tricks)) {
        const def = skills.find((d) => d.id === skill);
        expect(def?.trigger, skill).toBe('both');
        expect(def?.needsPointer ?? false, skill).toBe(spot === 'pointer');
        if (spot !== 'pointer') expect(pet.scene[spot], skill).toBeDefined();
      }
    });
    it(`${pet.id}：每个本事在中英文里各点一次，名字两种语言都有；一个本事也没有的，告示上才可以没有能点的字`, () => {
      expect(Object.keys(pet.tricks).length > 0).toBe((SKILLS.get(pet.id) ?? []).length > 0);
      for (const lang of LANGS) {
        const pressed = pet.says[lang].flatMap((line) => phrases(line).flatMap((p) => p.skill ?? []));
        expect(pressed.sort(), lang).toEqual(Object.keys(pet.tricks).sort());
        for (const skill of pressed) expect(trickName(pet, skill, lang).length, skill).toBeGreaterThan(0);
      }
    });
    it(`${pet.id}：海报上的字看得清，名字一行放得下`, () => {
      for (const ink of [pet.poster.top, pet.poster.paper]) expect(contrast(ink, '#16130f'), ink).toBeGreaterThan(5);
      for (const lang of LANGS) expect(nameWidth(pet, lang), pet.name[lang].join(' / ')).toBeLessThanOrEqual(MAX_NAME_WIDTH);
    });
  }
  it('首页那两段小短片，两种语言的片子和定格都在', () => {
    expect(MOMENTS).toHaveLength(2);
    for (const { id } of MOMENTS) for (const lang of LANGS) for (const kind of ['mp4', 'webm', 'webp']) expect(existsSync(path(`../public/images/moments/${id}-${lang}.${kind}`)), `${id}-${lang}.${kind}`).toBe(true);
  });
});

describe('文档与界面文案', () => {
  it('安装页说的“一页最多几只”，和 SDK 的默认值一样', () => {
    expect(readFileSync(path('../../../packages/sdk/src/options.ts'), 'utf8')).toContain(`maxPets: ${String(MAX_PETS)},`);
  });
  it('两种语言的正文齐全、小节数一致', () => {
    const files = (lang: string): string[] => readdirSync(path(`../src/content/${lang}/`)).sort();
    expect(files('en')).toEqual(files('zh'));
    for (const file of files('zh')) {
      const count = (lang: string): number => (readFileSync(path(`../src/content/${lang}/${file}`), 'utf8').match(/^## /gm) ?? []).length;
      expect(count('en'), file).toBe(count('zh'));
    }
  });
  it('每一小节都写明了 id，两种语言一样：换了语言还找得到正在看的那一节', () => {
    const ids = (lang: string, file: string): string[] =>
      [...readFileSync(path(`../src/content/${lang}/${file}`), 'utf8').matchAll(/^## (.+)$/gm)].map(([, title = '']) => /\{#([a-z][a-z-]*)\}$/.exec(title)?.[1] ?? `没写 id：${title}`);
    for (const file of readdirSync(path('../src/content/zh/'))) {
      expect(ids('zh', file).filter((id) => id.startsWith('没写')), file).toEqual([]);
      expect(ids('en', file), file).toEqual(ids('zh', file));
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
