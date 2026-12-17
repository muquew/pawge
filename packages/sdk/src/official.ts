import type { PetInput, PetModule } from '@pawge/contracts';

/**
 * 官方宠物（蓝图 7.8 第 1 条）：随 SDK 一同发布，按需动态加载，站长只用到哪只就只下载哪只。
 * 名字即宠物 id，供 `<script data-pets>`、`<pawge-companion pets>` 与框架封装的 `pets` 属性使用。
 */
export const OFFICIAL_PETS: Readonly<Record<string, () => Promise<PetModule>>> = Object.freeze({
  bookmark: async () => (await import('@pawge/pet-bookmark')).createBookmark(),
  chameleon: async () => (await import('@pawge/pet-chameleon')).createChameleon(),
});

export interface ResolvedPets {
  readonly pets: ReadonlyArray<PetInput>;
  /** 不认识的名字（原样返回，交给调用方写诊断，不抛错） */
  readonly unknown: ReadonlyArray<string>;
}

export function officialPets(names: ReadonlyArray<string>): ResolvedPets {
  const pets: PetInput[] = [];
  const unknown: string[] = [];
  for (const n of names) {
    const load = Object.hasOwn(OFFICIAL_PETS, n) ? OFFICIAL_PETS[n] : undefined;
    if (load) pets.push(load);
    else unknown.push(n);
  }
  return { pets, unknown };
}
