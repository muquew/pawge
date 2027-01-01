import { STUDIO_PET_KINDS, type StudioPetKind } from './studio-pet.js';

const asKind = (v: string | null): StudioPetKind => STUDIO_PET_KINDS.find((k) => k === v) ?? 'gray';

/** `?kinds=bookmark,chameleon,sheepdog` 按顺序各加一只（异构同屏）；否则 `?pets=N&kind=K` 加 N 只同种 */
export function petsFromQuery(params: URLSearchParams): StudioPetKind[] {
  const kinds = params.get('kinds');
  if (kinds !== null) return kinds.split(',').filter((k) => k !== '').map((k) => asKind(k));
  const n = Number(params.get('pets') ?? '1');
  return Array.from({ length: Number.isFinite(n) ? Math.max(0, n) : 1 }, () => asKind(params.get('kind')));
}
