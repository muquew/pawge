import type { PetCard } from '@pawge/contracts';

/** What a list of pets says about the sheepdog, without loading it (`@pawge/pet-sheepdog/card`) */
export const SHEEPDOG_CARD: PetCard = {
  id: 'sheepdog',
  name: { zh: '牧羊犬', en: 'Sheepdog' },
  line: { zh: '不吵不闹，趴着陪你', en: 'Quiet; lies down beside you' },
  schemaVersion: 1,
  variants: [{ id: 'shaggy', name: { zh: '牧羊犬', en: 'Sheepdog' } }],
  defaultVariant: 'shaggy',
};
