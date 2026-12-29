/**
 * Bookmark Sprite: its outlines, taken off the character's original design sheets (pets/bookmark/design on `legacy`)
 * and kept as lines instead of pixels, so they bend with the figure and stay sharp at any size.
 *
 * Units are sheet pixels: the figure stands 612 of them tall (ground to the top of the card). Every outline runs down
 * the middle of the sheet's ink line; the ink is stroked along it (INK_W wide). All shapes face right.
 */

export type Pt = readonly [number, number];

/** Ground to the top edge of the card, standing */
export const STAND = 612;
/** Width of the ink line around the card and the limbs, on the ribbon, and in the face */
export const INK_W = 15;
export const RIBBON_W = 9.4;
export const FACE_W = 8.2;

export const COLORS = {
  ink: '#323130',
  paper: '#FFF0E9',
  /** The printed back, and the paper in the shadow of the card (tops of the legs) */
  shade: '#EBDBD0',
  coral: '#F26B61',
  coralShade: '#CE564F',
  wire: '#BBBBBC',
  wireEdge: '#494A47',
  wireShine: '#EFEFF0',
  blush: '#FBB4B1',
} as const;

// ———————————————— the card ————————————————

/** Height of the card, of its printed fold, and half its width at the fold */
export const CARD_H = 501;
export const FOLD_Y = 218;
export const CARD_HW = 161;
/** How wide the card still looks when it stands side-on (the sheet's own side views) */
export const SIDE_WIDTH = 0.71;

/** The card's outline: x across from its middle (+ the way it faces), y up from its bottom edge. Clockwise from the knot corner. */
export const CARD: ReadonlyArray<Pt> = [
  [-160, 492.5], [-60, 492], [40, 491.8], [104, 492], [118, 490.5], [131, 486], [141, 477], [147, 464], [149.5, 446],
  [152, 384], [155, 304], [158, 244], [159, 218], [158, 184], [156.5, 124], [154, 84], [152.5, 44], [151.5, 7.5],
  [49.6, 7.5], [18.5, 46], [5, 60.5], [-5, 60.5], [-18.5, 46], [-49.6, 7.5],
  [-153, 7.5], [-152, 124], [-151, 184], [-149.5, 218], [-150, 244], [-155, 334], [-158.5, 420],
];

/** The printed fold: a line that tapers away to the leading side, with the little creases at its ends. Filled. */
export const FOLD_LINES: ReadonlyArray<ReadonlyArray<Pt>> = [
  [[-151, 225.5], [-60, 221.5], [40, 219.5], [152, 217.6], [152, 216.4], [40, 216.6], [-60, 216.6], [-151, 217]],
  [[-152, 219], [-138, 213], [-124, 203], [-139, 208.5], [-152, 210.5]],
  [[156, 217], [142, 212], [126, 203], [141, 208], [156, 209.5]],
];

/** The part of the card the face may be drawn on (inside its ink line) */
export const FACE_AREA: ReadonlyArray<Pt> = [[-152, 484], [104, 484], [122, 480], [134, 470], [141, 446], [150, 230], [-142, 230]];

// ———————————————— limbs ————————————————

/** Shoulder to fingertips and hip to sole, along the limb's middle; where the ankle turns, and how far down the leg is in shadow */
export const ARM_LEN = 158;
export const LEG_LEN = 206.5;
export const ANKLE = 176;
export const LEG_SHADE = 100;

/** Outlines [distance along the limb, offset toward the thumb / the toes], open at the root. */
export const ARM: ReadonlyArray<Pt> = [
  [0, 30], [34, 30], [68, 29.8], [96, 29.6], [104, 32], [110, 40], [116, 46.4], [122.5, 47.6], [128.5, 44], [131, 37.5], [134, 33],
  [142, 32.4], [151, 28.8], [156, 22], [157.6, 13], [156, 0], [149, -12.6], [137, -19.6], [121, -23], [95, -25.5], [68, -27.2], [34, -28.6], [0, -29.2],
];
/** The same arm with its hand closed: a mitten curled round something, thumb over the top */
export const FIST: ReadonlyArray<Pt> = [
  [0, 30], [34, 30], [68, 29.8], [92, 29.6], [99, 32], [105, 38], [112, 42.5], [120, 43.5], [128, 41.5], [136, 37], [143, 30],
  [148.5, 20], [150.5, 8], [149, -4], [144, -15], [135, -22.5], [122, -26.5], [108, -27], [95, -26.4], [68, -27.4], [34, -28.6], [12, -29], [0, -29.2],
];
/** The curled fingers drawn on the fist, and the two creases between its fingers when only its back shows */
export const KNUCKLES: ReadonlyArray<ReadonlyArray<Pt>> = [[[113, 30], [120, 20], [130, 21], [134, 12]]];
export const FINGERS: ReadonlyArray<ReadonlyArray<Pt>> = [[[133, -9], [148, -10]], [[132, 9], [147, 10]]];
export const LEG: ReadonlyArray<Pt> = [
  [0, 36], [36, 35.4], [72, 34.4], [108, 33], [136, 31.6], [147, 31.8], [155, 36], [162, 47], [169, 55.4], [177, 60.2], [185, 61.4], [192, 59.4], [197, 54.6], [199.2, 47],
  [199.4, 20], [199.4, -8], [195.6, -19], [187, -26.6], [174, -29.4], [140, -32], [100, -34.8], [60, -37.6], [28, -39.6], [0, -41],
];

// ———————————————— ribbon ————————————————

/** How long the ribbon hangs, along its middle, and the points of its outline [along, across (+ away from the body)] */
export const RIBBON_LEN = 632;
export const RIBBON: ReadonlyArray<Pt> = [
  [-4, 19], [40, 22], [90, 22.4], [140, 26.6], [195, 30.4], [219, 29.8], [251, 25], [296, 29], [341, 33], [377, 32.4], [414, 30.6], [448, 32], [476, 34], [507, 39], [538, 42], [566, 38.4],
  [591, 29], [608, 18.4], [622, 7], [632, -7.4], [614, -7], [599, -7.4], [588, -10], [583, -15.6], [590, -23.6], [599.5, -33], [608.6, -45.6], [613.8, -62.5], [612.8, -66.2],
  [595, -56], [569, -47.4], [549, -43.6], [503, -37.8], [457, -33.2], [425, -31], [395, -30.2], [368, -32], [342, -33.8], [307, -30], [272, -26], [245, -28], [218, -30], [172, -29.4], [130, -25.2], [87, -23.4], [60, -20.6], [30, -14], [-4, -6],
];
/** Paper in shadow: under the knot, and where the ribbon twists over */
export const RIBBON_SHADES: ReadonlyArray<ReadonlyArray<Pt>> = [
  [[4, 14], [36, 17], [72, 16.4], [96, 17], [90, 9.6], [70, 5.4], [48, 3], [22, 1.6], [4, -1]],
  [[270, 22], [300, 25.6], [340, 29.4], [376, 28.8], [412, 27], [421, 23], [404, 12.4], [390, 3], [385.8, -4.6], [387.6, -11], [393.4, -17], [395, -26.8], [368, -28.4], [357, -27.2], [345, -20], [333, -14.6], [321, -5.4], [298, 5]],
];
/** The edge of the twist: a wedge of ink. Filled. */
export const RIBBON_TWIST: ReadonlyArray<Pt> = [[246, 26], [262, 14.6], [296, -0.4], [331, -13.4], [322, -5], [300, 5], [279, 14.6], [268, 25]];
/** Which way the drawn ribbon swings on its way down, in degrees from hanging straight, + away from the body, every 1/15 of its length */
export const RIBBON_SWAY: ReadonlyArray<number> = [40, 21, 2, -8, 1, 31, 54, 50, 28, -8, -32, -39, -28, -5, 19, 32];

// ———————————————— paper clip ————————————————

/** The clip's wire, drawn in two strokes: the outer loop goes behind the inner one. x across, y up from where it grips the card's top edge. */
export const CLIP_OUTER: ReadonlyArray<Pt> = [[-58, 20], [-66, 58], [-74, 94], [-81, 126], [-81, 142], [-73, 156], [-58, 166], [-40, 168.5], [-22, 164], [-8, 153], [1, 138], [7, 116], [12, 96]];
export const CLIP_INNER: ReadonlyArray<Pt> = [
  [-32, 32], [-38, 60], [-43, 84], [-44, 98], [-38, 110], [-26, 117], [-12, 117], [2, 111], [11, 100], [15, 86], [25, 42], [35, 0], [43.5, -34], [44, -46], [38, -57], [27, -65], [13, -68], [-1, -65], [-12, -56], [-18, -42], [-25, -8],
];
export const WIRE_W = 16;
/** Where the clip grips the card */
export const CLIP_AT: Pt = [-50, 492];
/** How far its top stands above that, wire and all */
export const CLIP_TALL = 177;
