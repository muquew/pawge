import type { PetInput, PetModule } from '@pawge/contracts';

/** Names of the official pets, which are also their pet ids. A new one goes here, in OFFICIAL_PETS below and in cards.ts; whatever lists pets follows */
export type OfficialPetName = 'bookmark' | 'chameleon' | 'sheepdog';

/**
 * Official pets (blueprint 7.8 item 1): shipped with the SDK and loaded on demand, so a site only downloads the
 * pets it uses. Keys are pet ids, as used by `<script data-pets>`, `<pawge-companion pets>` and the framework
 * wrappers' `pets` prop.
 */
export const OFFICIAL_PETS: Readonly<Record<OfficialPetName, () => Promise<PetModule>>> = Object.freeze({
  bookmark: async () => (await import('@pawge/pet-bookmark')).createBookmark(),
  chameleon: async () => (await import('@pawge/pet-chameleon')).createChameleon(),
  sheepdog: async () => (await import('@pawge/pet-sheepdog')).createSheepdog(),
});

export interface ResolvedPets {
  readonly pets: ReadonlyArray<PetInput>;
  /** 不认识的名字（原样返回，交给调用方写诊断，不抛错） */
  readonly unknown: ReadonlyArray<string>;
}

export function isOfficialPetName(name: string): name is OfficialPetName {
  return Object.hasOwn(OFFICIAL_PETS, name);
}

export function officialPets(names: ReadonlyArray<string>): ResolvedPets {
  const pets: PetInput[] = [];
  const unknown: string[] = [];
  for (const n of names) {
    if (isOfficialPetName(n)) pets.push(OFFICIAL_PETS[n]);
    else unknown.push(n);
  }
  return { pets, unknown };
}
