import { describe, expect, it } from 'vitest';
import { OFFICIAL_PET_CARDS, OFFICIAL_PET_NAMES } from '../src/cards.js';
import { OFFICIAL_PETS } from '../src/pets.js';

// 从源码转译整只宠物，忙的机器上要好几秒：先载好，不算在用例的时限里
const PETS = await Promise.all(OFFICIAL_PET_NAMES.map(async (name) => ({ name, pet: await OFFICIAL_PETS[name]() })));

describe('官方宠物的名片', () => {
  it('每只官方宠物一张，次序相同', () => {
    expect(OFFICIAL_PET_NAMES).toEqual(Object.keys(OFFICIAL_PETS));
  });

  it.each(PETS)('$name：名字、方案和记忆版本与宠物本体一致', ({ name, pet }) => {
    const card = OFFICIAL_PET_CARDS[name];
    expect(card.id).toBe(name);
    expect(pet.meta.id).toBe(name);
    expect(card.schemaVersion).toBe(pet.meta.schemaVersion);
    expect(card.defaultVariant).toBe(pet.activeVariant);
    expect(card.variants.map((v) => v.id)).toEqual((pet.variants ?? []).map((v) => v.id));
    for (const lang of ['zh', 'en'] as const) {
      const words = pet.meta.locales?.[lang] ?? {};
      expect(card.name[lang], lang).toBe(words['pet.name']);
      expect(card.line[lang].length, lang).toBeGreaterThan(0);
      for (const v of card.variants) expect(v.name[lang], v.id).toBe(words[`variant.${v.id}`]);
    }
  });
});
