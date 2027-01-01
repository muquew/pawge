/** `@pawge/sdk/cards`: a card for every official pet, in the order they are shown. Light: no pet code or art comes with it */
import type { PetCard } from '@pawge/contracts';
import { BOOKMARK_CARD } from '@pawge/pet-bookmark/card';
import { CHAMELEON_CARD } from '@pawge/pet-chameleon/card';
import { SHEEPDOG_CARD } from '@pawge/pet-sheepdog/card';
import type { OfficialPetName } from './official.js';

export type { OfficialPetName };

export const OFFICIAL_PET_CARDS: Readonly<Record<OfficialPetName, PetCard>> = Object.freeze({
  bookmark: BOOKMARK_CARD,
  chameleon: CHAMELEON_CARD,
  sheepdog: SHEEPDOG_CARD,
});

export const OFFICIAL_PET_NAMES: ReadonlyArray<OfficialPetName> = Object.keys(OFFICIAL_PET_CARDS) as OfficialPetName[];
