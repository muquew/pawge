/**
 * Pet pictures on the site. Every PNG is rendered from the real puppets by apps/studio/scripts/render-portraits.mjs;
 * the sizes here are the files' own pixel sizes (re-run the script and update them together). `k` factors scale them
 * for display. Bookmark PNGs are rendered at 2x and scaled freely. The chameleon's PNGs hold 2 image pixels per art pixel and
 * go into the page at their natural size (k = 1): site.css scales them with CSS zoom by whole art pixels per breakpoint, so
 * the pixel art stays crisp at every width instead of being squeezed by max-width.
 */
import type { Lang } from '../i18n/ui';

export interface PetImage {
  readonly file: string;
  readonly w: number;
  readonly h: number;
  readonly caption: Readonly<Record<Lang, string>>;
}

export interface PetArt {
  readonly pixel: boolean;
  readonly portrait: PetImage;
  /** Portrait scale on the residents stage and the pet page */
  readonly portraitK: number;
  /** The first four poses make the residents strip; all of them make the pet page's pose sheet */
  readonly poses: ReadonlyArray<PetImage>;
  readonly stripK: number;
  readonly sheetK: number;
}

const img = (file: string, w: number, h: number, zh: string, en: string): PetImage => ({ file, w, h, caption: { zh, en } });

export const PET_ART: Readonly<Record<'bookmark' | 'chameleon', PetArt>> = {
  bookmark: {
    pixel: false,
    portrait: img('bookmark.png', 783, 876, '书签精灵', 'Bookmark Sprite'),
    portraitK: 0.46,
    poses: [
      img('bookmark-walk.png', 509, 681, '散步', 'Strolling'),
      img('bookmark-read.png', 397, 599, '陪你读', 'Reading along'),
      img('bookmark-yawn.png', 499, 676, '打哈欠', 'Yawning'),
      img('bookmark-plane.png', 1139, 468, '纸飞机', 'Paper plane'),
      img('bookmark-flip.png', 728, 658, '翻页', 'Page turn'),
      img('bookmark-clip.png', 550, 679, '扶正回形针', 'Straightening its clip'),
    ],
    stripK: 0.13,
    sheetK: 0.32,
  },
  chameleon: {
    pixel: true,
    portrait: img('chameleon.png', 70, 64, '像素变色龙', 'Pixel Chameleon'),
    portraitK: 1,
    poses: [
      img('chameleon-walk.png', 70, 72, '散步', 'Strolling'),
      img('chameleon-camo.png', 70, 64, '伪装', 'In disguise'),
      img('chameleon-shy.png', 70, 66, '害羞变粉', 'Blushing pink'),
      img('chameleon-hang.png', 60, 86, '尾巴倒挂', 'Hanging by its tail'),
      img('chameleon-catch.png', 132, 64, '抓光标', 'Catching the cursor'),
      img('chameleon-sleep.png', 80, 56, '睡觉', 'Asleep'),
    ],
    stripK: 1,
    sheetK: 1,
  },
};

export function sized(im: PetImage, k: number): { src: string; width: number; height: number } {
  return { src: `/images/pets/${im.file}`, width: Math.round(im.w * k), height: Math.round(im.h * k) };
}
