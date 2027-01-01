import type { OfficialPetName } from '@pawge/sdk/cards';

/** Facts about the SDK that the site quotes. Tests compare the numbers with the real thing: a new pet needs a number here */

/** More than this don't come to one page (`maxPets` in packages/sdk/src/options.ts; test/site-data.test.ts) */
export const MAX_PETS = 4;
/** What a visitor downloads for the one-line code, compressed, to the nearest 10 KB: what all pets share (e2e/site.spec.ts) */
export const SCRIPT_KB = 210;
/** And each pet on the page, a file of its own: a pet that isn't written in the code isn't downloaded */
export const PET_KB: Readonly<Record<OfficialPetName, number>> = { bookmark: 50, chameleon: 30, sheepdog: 530 };
