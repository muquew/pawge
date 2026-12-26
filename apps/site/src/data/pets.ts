/**
 * “它们俩”那一页文字里能点的本事：点哪几个字，哪只宠物就对着样张（components/SamplePage.astro）上的谁演。
 * 名字取自宠物包，只念给读屏软件；和宠物包、样张对不对得上，由单元测试核对。
 */
import { BOOKMARK_LOCALES } from '@pawge/pet-bookmark';
import { CHAMELEON_LOCALES } from '@pawge/pet-chameleon';
import type { Lang } from '../i18n/ui';

export type PetId = 'bookmark' | 'chameleon';

export interface TrickInfo {
  readonly pet: PetId;
  /** 样张里的元素；null：这个本事不需要目标 */
  readonly target: string | null;
}

export const TRICKS = {
  'stamp': { pet: 'bookmark', target: '#t-para' },
  'fold-corner': { pet: 'bookmark', target: '#t-card' },
  'paper-plane': { pet: 'bookmark', target: '#t-card' },
  'camouflage': { pet: 'chameleon', target: '#t-note' },
  'cursor-catch': { pet: 'chameleon', target: null },
  'tongue-glyph': { pet: 'chameleon', target: '#t-title' },
} as const satisfies Readonly<Record<string, TrickInfo>>;

export type TrickId = keyof typeof TRICKS;

const LOCALES = { bookmark: BOOKMARK_LOCALES, chameleon: CHAMELEON_LOCALES };

export function trickName(id: TrickId, lang: Lang): string {
  const name = LOCALES[TRICKS[id].pet][lang]?.[`skill.${id}.name`];
  if (name === undefined) throw new Error(`site: no name for skill ${id}`);
  return name;
}
