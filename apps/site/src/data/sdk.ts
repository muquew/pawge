/** Two facts about the SDK that the install page quotes. Tests compare them with the real thing: add a pet, and the second one grows */

/** More than this don't come to one page (`maxPets` in packages/sdk/src/options.ts; test/site-data.test.ts) */
export const MAX_PETS = 4;
/** What a visitor downloads for the one-line code, compressed, to the nearest 10 KB. Every pet is in it (e2e/site.spec.ts) */
export const SCRIPT_KB = 260;
