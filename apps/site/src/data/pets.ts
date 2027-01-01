/**
 * The pets on this site: who there is, and in which order, comes from the SDK's own list (`OFFICIAL_PET_NAMES`); what the
 * site says about one is in src/pets/<id>.ts, with its poster picture beside it. The pages are written for any number of
 * pets and name none of them, so a new pet is a new data file. One that has none stops the build.
 */
import type { ImageMetadata } from 'astro';
import { OFFICIAL_PET_CARDS, OFFICIAL_PET_NAMES, type OfficialPetName } from '@pawge/sdk/cards';
import type { Lang } from '../i18n/ui';

type Bi<T = string> = Readonly<Record<Lang, T>>;

/** The parts of a pet's sample page (components/Scene.astro) that a trick can be done on */
export type SceneSpot = 'title' | 'text' | 'card' | 'note';

/** src/pets/<id>.ts */
export interface PetPage {
  /** The pet package's words: its tricks are named there */
  readonly locales: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Its name as it breaks over the lines of its poster */
  readonly name: Bi<readonly string[]>;
  /** Who it gets on with, a sentence in pieces: a line may end after each. In English, no longer than the ones there are, or on a laptop the first word to press is under the window */
  readonly seeks: Bi<readonly string[]>;
  /** What it says about itself, a paragraph each; `[words](skill-id)` can be pressed, and it does that trick */
  readonly says: Bi<readonly string[]>;
  /** What each of those tricks is done on: a part of its sample page, or the visitor's pointer (on a touch screen those words can't be pressed) */
  readonly tricks: Readonly<Record<string, SceneSpot | 'pointer'>>;
  /** The words on its sample page. Only what its tricks need */
  readonly scene: { readonly title: Bi; readonly text: Bi; readonly card?: Bi<readonly [string, string]>; readonly note?: Bi };
  /** Its poster: two inks from its own palette (black text has to be readable on both) and how one runs into the other */
  readonly poster: { readonly top: string; readonly paper: string; readonly print: 'halftone' | 'dither' };
  /** The picture on its poster, src/pets/<id>.webp: how wide, in % of the poster; on the floor beside its name, or up on the letters */
  readonly portrait: { readonly share: number; readonly on: 'floor' | 'letters'; readonly alt: Bi };
  /** Pixel art: scaled up with square edges */
  readonly pixels?: boolean;
  /** Whom to thank for its looks */
  readonly credit?: Bi;
}

export interface SitePet extends PetPage {
  /** The pet package's id; also the anchor on the pets page */
  readonly id: OfficialPetName;
  readonly fullName: Bi;
  readonly picture: ImageMetadata;
}

const pages = import.meta.glob<PetPage>('../pets/*.ts', { eager: true, import: 'default' });
/** Taken from the real puppets by apps/studio/scripts/render-portraits.mjs */
const pictures = import.meta.glob<ImageMetadata>('../pets/*.webp', { eager: true, import: 'default' });

export const PETS: readonly SitePet[] = OFFICIAL_PET_NAMES.map((id) => {
  const page = pages[`../pets/${id}.ts`];
  const picture = pictures[`../pets/${id}.webp`];
  if (!page || !picture) throw new Error(`site: the pet "${id}" needs src/pets/${id}.ts and src/pets/${id}.webp (see src/data/pets.ts)`);
  return { id, fullName: OFFICIAL_PET_CARDS[id].name, picture, ...page };
});

/** So many live at once on a page, however many there are: more would be a crowd. The pets page calls in the one you are looking at (scripts/tricks.ts) */
export const LIVE_PETS = 2;
export const firstPets = (): string => OFFICIAL_PET_NAMES.slice(0, LIVE_PETS).join(',');
/** The home page has the widest window to stand on, and it is where people meet the pets: one more fits there */
export const homePets = (): string => OFFICIAL_PET_NAMES.slice(0, LIVE_PETS + 1).join(',');

export function trickName(pet: SitePet, skill: string, lang: Lang): string {
  const name = pet.locales[lang]?.[`skill.${skill}.name`];
  if (name === undefined || !(skill in pet.tricks)) throw new Error(`site: ${pet.id} has no trick called ${skill}`);
  return name;
}

/** How many characters wide a line of a name is: a Latin letter is about half a Chinese one */
function wide(line: string): number {
  const full = line.match(/[\u2e80-\uffff]/g)?.length ?? 0;
  return full + (line.length - full) * 0.52;
}
/** The size of the letters, in % of the poster's width, for a longest line of up to 1, 2, 3… characters */
const NAME_SIZES = [27, 27, 26, 21, 17, 14.5] as const;
export const MAX_NAME_WIDTH = NAME_SIZES.length;
export const nameWidth = (pet: PetPage, lang: Lang): number => Math.ceil(Math.max(...pet.name[lang].map(wide)));

/**
 * How the name and the picture share the top of the poster, whatever their proportions: beside each other if there is
 * room, or else the picture above the name (`letters`) or under it (`floor`), beside whom the pet is looking for (it hangs
 * `drop` over the coloured part), and the sheet grows. In % of its width.
 */
export function posterLayout(pet: SitePet, lang: Lang): { readonly size: number; readonly lines: number; readonly share: number; readonly tall: number; readonly up: number; readonly under: number; readonly drop: number } {
  const lines = pet.name[lang].length;
  const size = NAME_SIZES[nameWidth(pet, lang) - 1] ?? NAME_SIZES[MAX_NAME_WIDTH - 1] ?? 14.5;
  const letters = pet.portrait.on === 'letters';
  // The lines the picture stands next to: all of them on the floor, those above the last one when it stands on that
  const beside = Math.max(0, ...pet.name[lang].slice(0, letters ? -1 : undefined).map(wide)) * size + pet.portrait.share <= (letters ? 100 : 95);
  const share = beside || letters ? pet.portrait.share : Math.min(pet.portrait.share, 34);
  const tall = (share * pet.picture.height) / pet.picture.width;
  // A name that ends in a letter with a tail (Sheepdog) reaches lower, right where the picture hangs
  const tail = /[gjpqy]$/.test(pet.name[lang].at(-1) ?? '') ? 4 : 0;
  return { size, lines, share, tall, up: beside || !letters ? 0 : lines - 1, under: beside || letters ? 4 : Math.max(4, tall - 31) + tail, drop: beside || letters ? 11 : 24 };
}

export interface Phrase {
  readonly text: string;
  readonly skill?: string;
  /** The punctuation right behind a pressed word: it must not start the next line by itself */
  readonly after?: string;
}

/** A line with `[words](skill-id)` in it, taken apart */
export function phrases(line: string): Phrase[] {
  return line.split(/(\[[^\]]+\]\([\w-]+\)[，。：；！？、,.:;!?]?)/).flatMap((part): Phrase[] => {
    const [, text, skill, after] = /^\[([^\]]+)\]\(([\w-]+)\)(.?)$/.exec(part) ?? [];
    if (text !== undefined && skill !== undefined) return [{ text, skill, ...(after ? { after } : {}) }];
    return part === '' ? [] : [{ text: part }];
  });
}
