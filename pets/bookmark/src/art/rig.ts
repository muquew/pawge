/**
 * Bookmark Sprite: what a pose controls. A pose is a handful of numbers; figure.ts turns them into the bent card,
 * the jointed limbs and the face. poses.ts holds the poses.
 *
 * Lengths are sheet pixels (the figure stands 612 tall, the card is 322 wide), angles are degrees. x runs the way it
 * faces, y runs up from the ground, and the origin is the ground point under it.
 */

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Smooth 0..1 step */
export const sm = (t: number): number => {
  const v = clamp(t, 0, 1);
  return v * v * (3 - 2 * v);
};
export const TAU: number = Math.PI * 2;
export const D2R: number = Math.PI / 180;

/**
 * Limb names: N is the near side (the trailing one, toward the viewer once it turns), F the far side (the leading one).
 * Limb angles are as seen on screen: 0 hangs straight down, + swings toward where it faces, 90 is level forward, 180 up.
 */
export interface Rig {
  /** The whole figure off the ground, feet and all, and its hips' shift along the ground (feet stay). */
  lift: number;
  x: number;
  /** Height of the card's bottom edge above the ground: 111 standing, about 0 sitting on it. */
  hip: number;
  /** The whole figure turned about its middle (tumbling), + forward. */
  spin: number;
  /** Turned: 0 facing the viewer, 1 side-on, 2 showing its back. */
  yaw: number;
  /** The card leans as a whole, and bends smoothly along its length (+ forward). */
  lean: number;
  bend: number;
  /** The two halves of the card tip at the printed fold, + tops forward: seen side-on as an angle, front-on as foreshortening. */
  upper: number;
  lower: number;
  /** Stretch along the card (its width gives the other way by itself), and extra width. */
  sy: number;
  sx: number;
  /** The face slides round the card without the card turning (-1..1, + forward) and up/down it (+ up). */
  face: number;
  faceY: number;
  /** Where the eyes look, on top of the gaze (-1..1, + forward / + down). */
  gx: number;
  gy: number;
  /** Upper arm and forearm. */
  nA: number;
  nB: number;
  fA: number;
  fB: number;
  /**
   * Hand put on a spot instead (0..1 how much): (Hx, Hy) on the card (across from its middle, up from its bottom edge)
   * when On is 1, or from the ground point when On is 0. El: which way the elbow points (+1 / -1).
   */
  nPut: number;
  nHx: number;
  nHy: number;
  nOn: number;
  nEl: number;
  fPut: number;
  fHx: number;
  fHy: number;
  fOn: number;
  fEl: number;
  /** Arm drawn in front of the card (1) or behind it (0). Side-on the near arm is always in front. */
  nTop: number;
  fTop: number;
  /** Arm length (put on a spot: how far it may stretch to get there), hand closed (0 open, 1 fist), thumb side (+1 forward side, -1 the other). */
  nLen: number;
  fLen: number;
  nFist: number;
  fFist: number;
  nThumb: number;
  fThumb: number;
  /** Hands drawn this much bigger (held flat over its eyes). */
  hands: number;
  /** Feet: sole position, toes up (+) or down, which way the toes and the knee point (+1 forward, -1 back). */
  nFx: number;
  nFy: number;
  nPitch: number;
  nToe: number;
  nKnee: number;
  fFx: number;
  fFy: number;
  fPitch: number;
  fToe: number;
  fKnee: number;
  /** Legs drawn shorter (pointing at the viewer), 1 = full. */
  nLeg: number;
  fLeg: number;
  /** Legs drawn in front of the card (sitting on its front edge, feet kicked up). */
  legTop: number;
  /** Sat on an edge with its legs hanging over it, 0..1: where there is nothing below that edge it is raised by their length. */
  seat: number;
  /** The paper clip tipped, + forward. */
  clip: number;
  /** Slipped into a card: everything below the ground line is hidden, 0..1. */
  tuck: number;
  /** Its hands hooked over that card's edge, in front of it, 0..1: from the first of it on the arms are in there too and not drawn. */
  paws: number;
  /** How closed the eyes are held (0 as the expression says, 1 shut), and blush added. */
  shut: number;
  blush: number;
  /** How wide it yawns, 0..1. */
  yawn: number;
  /** Folded into a paper plane, 0..1. */
  plane: number;
}

export type RigKey = keyof Rig;

/** Standing at ease, facing the viewer. */
export const REST: Rig = {
  lift: 0, x: 0, hip: 111, spin: 0, yaw: 0.12, lean: 0, bend: 0, upper: 0, lower: 0, sy: 1, sx: 1,
  face: 0, faceY: 0, gx: 0, gy: 0,
  nA: -36, nB: -42, fA: 36, fB: 42,
  nPut: 0, nHx: -60, nHy: 200, nOn: 1, nEl: -1, fPut: 0, fHx: 60, fHy: 200, fOn: 1, fEl: 1,
  nTop: 0, fTop: 0, nLen: 1, fLen: 1, nFist: 0, fFist: 0, nThumb: 1, fThumb: -1, hands: 1,
  nFx: -66, nFy: 0, nPitch: 0, nToe: -1, nKnee: -1, fFx: 66, fFy: 0, fPitch: 0, fToe: 1, fKnee: 1,
  nLeg: 1, fLeg: 1, legTop: 0, seat: 0,
  clip: 0, tuck: 0, paws: 0, shut: 0, blush: 0, yawn: 0, plane: 0,
};

/** Standing side-on, toes forward: the base for everything it does facing along the page. */
export const SIDE: Rig = {
  ...REST, yaw: 0.95, upper: -4, lower: 6,
  nA: 4, nB: -6, fA: 16, fB: 26, fThumb: 1,
  nFx: -20, fFx: 26, nToe: 1, fToe: 1, nKnee: 1, fKnee: 1,
};

export const RIG_KEYS: ReadonlyArray<RigKey> = Object.keys(REST) as RigKey[];

/** Front of the viewer with changes. */
export const front = (o: Partial<Rig> = {}): Rig => ({ ...REST, ...o });
/** Side-on with changes. */
export const side = (o: Partial<Rig> = {}): Rig => ({ ...SIDE, ...o });

export function blendRig(a: Rig, b: Rig, t: number): Rig {
  if (t >= 1) return b;
  const out = { ...b };
  for (const k of RIG_KEYS) out[k] = lerp(a[k], b[k], t);
  return out;
}

const armKeys = (side: 'n' | 'f'): ReadonlyArray<RigKey> => (['A', 'B', 'Put', 'Hx', 'Hy', 'On', 'El', 'Top', 'Len', 'Fist', 'Thumb'] as const).map((k): RigKey => `${side}${k}`);
export const NEAR_ARM: ReadonlyArray<RigKey> = armKeys('n');
export const FAR_ARM: ReadonlyArray<RigKey> = armKeys('f');

/** Adds offsets to a rig, weighted. */
export function addRig(a: Rig, o: Partial<Rig>, w = 1): Rig {
  const out = { ...a };
  for (const k of Object.keys(o) as RigKey[]) out[k] += (o[k] ?? 0) * w;
  return out;
}

/** The same rig seen in a mirror: near and far limbs trade places, everything sideways changes sign. */
export function mirrored(r: Rig): Rig {
  return {
    ...r,
    x: -r.x, yaw: -r.yaw, lean: -r.lean, bend: -r.bend, spin: -r.spin, face: -r.face, gx: -r.gx, clip: -r.clip,
    nA: -r.fA, nB: -r.fB, fA: -r.nA, fB: -r.nB,
    nPut: r.fPut, nHx: -r.fHx, nHy: r.fHy, nOn: r.fOn, nEl: -r.fEl, fPut: r.nPut, fHx: -r.nHx, fHy: r.nHy, fOn: r.nOn, fEl: -r.nEl,
    nTop: r.fTop, fTop: r.nTop, nLen: r.fLen, fLen: r.nLen, nFist: r.fFist, fFist: r.nFist, nThumb: -r.fThumb, fThumb: -r.nThumb,
    nFx: -r.fFx, nFy: r.fFy, nPitch: r.fPitch, nToe: -r.fToe, nKnee: -r.fKnee, fFx: -r.nFx, fFy: r.nFy, fPitch: r.nPitch, fToe: -r.nToe, fKnee: -r.nKnee,
    nLeg: r.fLeg, fLeg: r.nLeg,
  };
}

type Key = readonly [time: number, value: number, ease?: Ease];
export type Ease = 'io' | 'in' | 'out' | 'back' | 'lin' | 'hold';

const EASE: Readonly<Record<Ease, (t: number) => number>> = {
  io: sm,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  back: (t) => 1 + 2.9 * (t - 1) ** 3 + 1.9 * (t - 1) ** 2,
  lin: (t) => t,
  hold: (t) => (t < 1 ? 0 : 1),
};

/** A value over time from keys [time, value, how it gets there]. */
export function keys(t: number, ks: ReadonlyArray<Key>): number {
  const first = ks[0];
  if (!first) return 0;
  if (t <= first[0]) return first[1];
  for (let i = 1; i < ks.length; i++) {
    const a = ks[i - 1] as Key;
    const b = ks[i] as Key;
    if (t < b[0]) return a[1] + (b[1] - a[1]) * EASE[b[2] ?? 'io']((t - a[0]) / (b[0] - a[0]));
  }
  return (ks[ks.length - 1] as Key)[1];
}
