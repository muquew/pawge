import type { PawgeOptions, PetInput } from '@pawge/contracts';
import { readDeclarativeConfig, type AttributeReader } from './attributes.js';
import { officialPets } from './official.js';

/** 把声明式属性（宠物名 + 选项）与代码传入的选项合并：代码里显式给出的 pets 优先于名字 */
export function declarativeOptions(get: AttributeReader, base: PawgeOptions = {}): { readonly options: PawgeOptions; readonly unknownPets: ReadonlyArray<string> } {
  const { petNames, options } = readDeclarativeConfig(get);
  const { pets, unknown } = officialPets(petNames);
  const own: PetInput[] = [...(base.pet ? [base.pet] : []), ...(base.pets ?? [])];
  return { options: { ...options, ...base, pet: undefined, pets: own.length > 0 ? own : pets }, unknownPets: unknown };
}

/** 框架封装的 `pets` 属性（官方宠物名，数组或逗号分隔）合进选项；options 里已有 pet / pets 时以代码为准 */
export function withPetNames(base: PawgeOptions | undefined, names: ReadonlyArray<string> | string | undefined): PawgeOptions {
  const opts = base ?? {};
  if ((opts.pets?.length ?? 0) > 0 || opts.pet !== undefined) return opts;
  const list = typeof names === 'string' ? names.split(',') : (names ?? []);
  return { ...opts, pets: officialPets(list.map((n) => n.trim().toLowerCase()).filter((n) => n !== '')).pets };
}
