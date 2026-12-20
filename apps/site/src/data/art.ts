/**
 * Pet pictures on the site. Every PNG is rendered from the real puppets by apps/studio/scripts/render-portraits.mjs;
 * the sizes here are the files' own pixel sizes (re-run the script and update them together). `k` factors scale them
 * for display: bookmark PNGs are rendered at 2x, the chameleon's at 2 image pixels per art pixel, scaled by whole numbers.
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
    portrait: img('bookmark.png', 760, 855, '书签精灵', 'Bookmark Sprite'),
    portraitK: 0.42,
    poses: [
      img('bookmark-walk.png', 490, 669, '散步', 'Strolling'),
      img('bookmark-read.png', 408, 628, '看书', 'Reading'),
      img('bookmark-cheer.png', 515, 635, '欢呼', 'Cheering'),
      img('bookmark-sleep.png', 652, 352, '睡觉', 'Asleep'),
      img('bookmark-clip.png', 541, 679, '扶正回形针', 'Straightening its clip'),
      img('bookmark-sit.png', 579, 594, '坐下歇会儿', 'Taking a seat'),
    ],
    stripK: 0.13,
    sheetK: 0.26,
  },
  chameleon: {
    pixel: true,
    portrait: img('chameleon.png', 70, 68, '像素变色龙', 'Pixel Chameleon'),
    portraitK: 3,
    poses: [
      img('chameleon-walk.png', 70, 72, '散步', 'Strolling'),
      img('chameleon-peek.png', 70, 60, '偷看', 'Peeking'),
      img('chameleon-camo.png', 70, 60, '伪装', 'In disguise'),
      img('chameleon-sleep.png', 70, 58, '睡觉', 'Asleep'),
      img('chameleon-hang.png', 66, 92, '卷尾倒挂', 'Hanging by its tail'),
      img('chameleon-stomp.png', 70, 64, '跺脚', 'Stomping'),
    ],
    stripK: 1,
    sheetK: 2,
  },
};

export function sized(im: PetImage, k: number): { src: string; width: number; height: number } {
  return { src: `/images/pets/${im.file}`, width: Math.round(im.w * k), height: Math.round(im.h * k) };
}
