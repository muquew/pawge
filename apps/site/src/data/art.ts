/**
 * Pet pictures on the site. Every PNG is rendered from the real puppets by apps/studio/scripts/render-portraits.mjs;
 * the sizes here are the files' own pixel sizes (re-run the script and update them together). `k` factors scale them
 * for display. Bookmark PNGs are rendered at 2x and scaled freely (the skill-card pictures at a smaller size, so one k fits them all). The chameleon's PNGs hold 2 image pixels per art pixel and
 * go into the page at their natural size (k = 1): site.css scales them with CSS zoom by whole art pixels per breakpoint, so
 * the pixel art stays crisp at every width instead of being squeezed by max-width.
 */
import type { Lang } from '../i18n/ui';

export interface PetImage {
  readonly file: string;
  readonly w: number;
  readonly h: number;
  readonly caption: Readonly<Record<Lang, string>>;
  /** Tucked into the top edge of a card: the page draws the card (site.css .pose-card puts its edge on the pet's ground line) */
  readonly inCard?: boolean;
}

/** A skill card's picture: the pet mid-skill, plus (for the chameleon's badge heist) the badge it holds in its mouth */
export interface SkillArt {
  readonly image: PetImage;
  /** Something it carries, drawn by the page (site.css .carried puts it at the mouth the portrait script reports) */
  readonly carries?: 'badge';
}

export interface PetArt {
  readonly pixel: boolean;
  readonly portrait: PetImage;
  /** Portrait scale on the residents stage and the pet page */
  readonly portraitK: number;
  /** The first four poses make the residents strip; all of them make the pet page's pose sheet */
  readonly poses: ReadonlyArray<PetImage>;
  /** One picture per castable skill, for its card on the pet page */
  readonly skills: Readonly<Record<string, SkillArt>>;
  /** Display scale of the skill pictures */
  readonly skillK: number;
  readonly stripK: number;
  readonly sheetK: number;
}

const img = (file: string, w: number, h: number, zh: string, en: string, inCard = false): PetImage => ({ file, w, h, caption: { zh, en }, ...(inCard ? { inCard } : {}) });

const CHAMELEON_CAMO = img('chameleon-camo.png', 70, 64, '伪装', 'In disguise');
const CHAMELEON_HANG = img('chameleon-hang.png', 60, 86, '尾巴倒挂', 'Hanging by its tail');
const CHAMELEON_CATCH = img('chameleon-catch.png', 124, 64, '抓光标', 'Catching the cursor');
const CHAMELEON_PULL = img('chameleon-pull.png', 106, 68, '拽按钮', 'Tugging a button');

export const PET_ART: Readonly<Record<'bookmark' | 'chameleon', PetArt>> = {
  bookmark: {
    pixel: false,
    portrait: img('bookmark.png', 783, 876, '书签精灵', 'Bookmark Sprite'),
    portraitK: 0.46,
    poses: [
      img('bookmark-read.png', 397, 599, '陪你读', 'Reading along'),
      img('bookmark-plane.png', 1139, 468, '纸飞机', 'Paper plane'),
      img('bookmark-flip.png', 728, 658, '翻页', 'Page turn'),
      img('bookmark-curl.png', 657, 387, '卷成纸卷睡', 'Asleep, rolled up'),
      img('bookmark-walk.png', 509, 681, '散步', 'Strolling'),
      img('bookmark-cheer.png', 767, 612, '欢呼', 'Cheering'),
      img('bookmark-yawn.png', 499, 676, '打哈欠', 'Yawning'),
      img('bookmark-sleep-card.png', 495, 637, '插进卡片睡', 'Asleep in a card', true),
    ],
    stripK: 0.13,
    sheetK: 0.32,
    skills: {
      'stamp': { image: img('skill-stamp.png', 338, 422, '盖章', 'Stamping') },
      'fold-corner': { image: img('skill-fold-corner.png', 287, 424, '折角', 'Folding a corner') },
      'magnifier': { image: img('skill-magnifier.png', 317, 407, '细看', 'Peering') },
      'paper-plane': { image: img('skill-paper-plane.png', 704, 305, '纸飞机', 'Paper plane') },
      'page-flip': { image: img('skill-page-flip.png', 464, 423, '翻页', 'Page turn') },
    },
    skillK: 0.32,
  },
  chameleon: {
    pixel: true,
    portrait: img('chameleon.png', 70, 64, '像素变色龙', 'Pixel Chameleon'),
    portraitK: 1,
    poses: [
      CHAMELEON_CAMO,
      img('chameleon-shy.png', 70, 66, '害羞变粉', 'Blushing pink'),
      CHAMELEON_HANG,
      CHAMELEON_CATCH,
      img('chameleon-walk.png', 70, 72, '散步', 'Strolling'),
      CHAMELEON_PULL,
      img('chameleon-dragged.png', 62, 90, '被拎起来', 'Picked up'),
      img('chameleon-sleep.png', 80, 56, '睡觉', 'Asleep'),
    ],
    stripK: 1,
    sheetK: 1,
    skills: {
      'camouflage': { image: CHAMELEON_CAMO },
      'cursor-catch': { image: CHAMELEON_CATCH },
      'tongue-pull': { image: CHAMELEON_PULL },
      'tongue-glyph': { image: img('chameleon-glyph.png', 118, 64, '卷字', 'Snatching a letter') },
      'badge-carry': { image: img('chameleon-carry.png', 70, 70, '叼徽章', 'Carrying a badge'), carries: 'badge' },
      'tail-hang': { image: CHAMELEON_HANG },
    },
    skillK: 1,
  },
};

export function sized(im: PetImage, k: number): { src: string; width: number; height: number } {
  return { src: `/images/pets/${im.file}`, width: Math.round(im.w * k), height: Math.round(im.h * k) };
}
