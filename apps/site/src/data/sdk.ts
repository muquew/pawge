/** Facts about the SDK that the site quotes. Tests compare the numbers with the real thing: add a pet, and the second one grows */

/** Until @pawge/sdk is on npm, the install page and the reference say that the code can't be used yet. Then: `true` */
export const SDK_PUBLISHED: boolean = false;

/** More than this don't come to one page (`maxPets` in packages/sdk/src/options.ts; test/site-data.test.ts) */
export const MAX_PETS = 4;
/** What a visitor downloads for the one-line code, compressed, to the nearest 10 KB. Every pet is in it (e2e/site.spec.ts) */
export const SCRIPT_KB = 260;
