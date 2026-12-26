import type { PetCard } from '@pawge/contracts';

/** What a list of pets says about the Pixel Chameleon, without loading it (`@pawge/pet-chameleon/card`) */
export const CHAMELEON_CARD: PetCard = {
  id: 'chameleon',
  name: { zh: '像素变色龙', en: 'Pixel Chameleon' },
  line: { zh: '怕生，会融进背景', en: 'Shy; blends into the background' },
  schemaVersion: 1,
  variants: [{ id: 'pixel', name: { zh: '像素变色龙', en: 'Pixel Chameleon' } }],
  defaultVariant: 'pixel',
};
