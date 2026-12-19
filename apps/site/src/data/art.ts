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
    portrait: img('bookmark.png', 382, 700, '书签精灵', 'Bookmark Sprite'),
    portraitK: 0.5,
    poses: [
      img('bookmark-walk.png', 312, 550, '散步', 'Strolling'),
      img('bookmark-read.png', 254, 524, '看书', 'Reading'),
      img('bookmark-cheer.png', 305, 552, '欢呼', 'Cheering'),
      img('bookmark-sleep.png', 387, 134, '卷起来睡', 'Rolled up asleep'),
      img('bookmark-clip.png', 307, 557, '理丝线', 'Tidying its thread'),
      img('bookmark-sit.png', 352, 460, '坐下歇会儿', 'Taking a seat'),
    ],
    stripK: 0.16,
    sheetK: 0.3,
  },
  chameleon: {
    pixel: true,
    portrait: img('chameleon.png', 102, 68, '像素变色龙', 'Pixel Chameleon'),
    portraitK: 3,
    poses: [
      img('chameleon-walk.png', 104, 68, '散步', 'Strolling'),
      img('chameleon-peek.png', 104, 70, '偷看', 'Peeking'),
      img('chameleon-camo.png', 100, 74, '伪装', 'In disguise'),
      img('chameleon-sleep.png', 100, 64, '睡觉', 'Asleep'),
      img('chameleon-hang.png', 72, 104, '卷尾倒挂', 'Hanging by its tail'),
      img('chameleon-stomp.png', 102, 68, '跺脚', 'Stomping'),
    ],
    stripK: 1,
    sheetK: 2,
  },
};

export function sized(im: PetImage, k: number): { src: string; width: number; height: number } {
  return { src: `/images/pets/${im.file}`, width: Math.round(im.w * k), height: Math.round(im.h * k) };
}
