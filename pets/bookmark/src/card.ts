import type { PetCard } from '@pawge/contracts';

/** What a list of pets says about the Bookmark Sprite, without loading it (`@pawge/pet-bookmark/card`) */
export const BOOKMARK_CARD: PetCard = {
  id: 'bookmark',
  name: { zh: '书签精灵', en: 'Bookmark Sprite' },
  line: { zh: '陪你读，记住读到哪', en: 'Reads along and keeps your place' },
  schemaVersion: 1,
  variants: [{ id: 'paper', name: { zh: '纸片', en: 'Paper' } }],
  defaultVariant: 'paper',
};
