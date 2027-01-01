/** Facts about the SDK that the site quotes. Tests compare the numbers with the real thing: add a pet, and the second one grows */

/** More than this don't come to one page (`maxPets` in packages/sdk/src/options.ts; test/site-data.test.ts) */
export const MAX_PETS = 4;
/** What a visitor downloads for the one-line code, compressed, to the nearest 10 KB. Every pet is in it, all but the sheepdog's model (e2e/site.spec.ts) */
export const SCRIPT_KB = 320;
/** What the sheepdog's model adds to that, only on pages with a sheepdog */
export const SHEEPDOG_KB = 500;
