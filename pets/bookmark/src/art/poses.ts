/**
 * Bookmark Sprite: the pose library. Each pose is a function of time that sets a handful of rig parameters
 * (where the card leans, how it folds and bows, where the arms and feet go); cutout.ts turns a rig into the
 * cut-out puppet on screen. Lengths are design units: the standing height is 72, origin at the feet, y down.
 */
import type { ContactMarker } from '@pawge/contracts';
import type { ClipTiming, VectorDrawState } from '@pawge/kit-render-2d';
import { ACTION_POSES, CORE_POSES } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_POSES } from '../character.js';

/** Stand-in-card: how far the sprite sinks into the card it is slipped into (to the shoulders). */
const STAND_IN_CARD_DY = 36;

export const TAU: number = Math.PI * 2;
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const v = clamp(t, 0, 1);
  return v * v * (3 - 2 * v);
};
/** Ease out with a little overshoot, for snappy settles. */
const backOut = (t: number): number => {
  const v = clamp(t, 0, 1) - 1;
  return 1 + 2.2 * v * v * v + 1.2 * v * v;
};
const wave = (p: number): number => Math.sin(p * TAU);

// ———————————————— pose rig ————————————————

/** Everything a pose controls. All fields blend linearly between poses. */
export interface Rig {
  /** Body offset from the rest position (whole card, arms and hips; feet stay put unless set). */
  dx: number;
  dy: number;
  /** Whole-figure rotation about the feet (lean, lying down, tumbling). */
  rot: number;
  /** Card squash and stretch. */
  sx: number;
  sy: number;
  /** Lower panel folds toward the viewer/front at the crease (sitting). Radians. */
  fold: number;
  /** Upper panel bows forward at the crease (reading, peeking). Radians. */
  bow: number;
  /** Upper panel bends sideways in its own plane (a waist wiggle). Radians, + toward the front. */
  bend: number;
  /** Extra page-turn, 0 = as the gaze solver says, 1 = turned fully to show the back. */
  back: number;
  /** Arms: shoulder angle from hanging (0) out and up (pi = overhead); elbow adds to it. Near = trailing side. */
  nA: number;
  nE: number;
  fA: number;
  fE: number;
  /** Feet targets (design units, relative to the rest feet) and lift. */
  nFx: number;
  nFy: number;
  fFx: number;
  fFy: number;
  /** Rolled up for curl-sleep, 0..1. */
  curl: number;
  /** Tucked into a card edge, 0..1 (stand-in-card). */
  tuck: number;
  /** Hands in front of the face (cover eyes). */
  cover: number;
  /** Eyes look down (reading) / up. */
  look: number;
  /** Hanging from a hook by its own silk thread, 0..1. */
  hook: number;
}

type RigKey = keyof Rig;
export const RIG_KEYS: ReadonlyArray<RigKey> = [
  'dx', 'dy', 'rot', 'sx', 'sy', 'fold', 'bow', 'bend', 'back',
  'nA', 'nE', 'fA', 'fE', 'nFx', 'nFy', 'fFx', 'fFy', 'curl', 'tuck', 'cover', 'look', 'hook',
];

export const REST: Rig = {
  dx: 0,
  dy: 0,
  rot: 0,
  sx: 1,
  sy: 1,
  fold: 0,
  bow: 0,
  bend: 0,
  back: 0,
  nA: 0.2,
  nE: 0.15,
  fA: 0.2,
  fE: 0.15,
  nFx: 0,
  nFy: 0,
  fFx: 0,
  fFy: 0,
  curl: 0,
  tuck: 0,
  cover: 0,
  look: 0,
  hook: 0,
};

const R = (o: Partial<Rig>): Rig => ({ ...REST, ...o });

/**
 * Lying on its side: turned a quarter about the feet, then slid back along its length and lifted by half its
 * width so it rests on the page; the feet follow the body.
 */
const LYING = { rot: Math.PI / 2, dx: -20.4, dy: 36, nFx: -20.4, fFx: -20.4, nFy: 36, fFy: 36 } as const;

interface PoseCtx {
  /** Clip time in seconds. */
  readonly t: number;
  /** Loop phase 0..1 (gait phase for gait clips). */
  readonly ph: number;
  /** One-shot progress 0..1. */
  readonly u: number;
  /** Seconds since the pose began. */
  readonly age: number;
}

interface PoseDef {
  readonly cycle: number;
  readonly loop: boolean;
  readonly gait?: boolean;
  readonly markers?: ReadonlyArray<{ readonly marker: ContactMarker; readonly at: number }>;
  readonly rig: (k: PoseCtx) => Rig;
}

/** Biped gait: stride, lift, bob and counter-swinging arms. */
function gait(ph: number, stride: number, lift: number, bob: number, arm: number, lean: number): Rig {
  const a = Math.cos(ph * TAU);
  const s = Math.sin(ph * TAU);
  const b = Math.cos(ph * TAU + Math.PI);
  const s2 = Math.sin(ph * TAU + Math.PI);
  return R({
    dy: -bob * Math.abs(s) + bob * 0.3,
    rot: lean,
    bend: 0.05 * s,
    bow: lean * 0.6,
    sy: 1 + 0.02 * Math.abs(s),
    sx: 1 - 0.015 * Math.abs(s),
    nFx: stride * a,
    nFy: -lift * Math.max(0, -s),
    fFx: stride * b,
    fFy: -lift * Math.max(0, -s2),
    nA: 0.25 + arm * a,
    nE: 0.25 + 0.2 * Math.max(0, a),
    fA: 0.25 - arm * a,
    fE: 0.25 + 0.2 * Math.max(0, -a),
  });
}

const POSES: Readonly<Record<string, PoseDef>> = {
  idle: {
    cycle: 3.2,
    loop: true,
    // Contrapposto: weight on the near foot, hip pushed out, the top of the card leaning back the other way;
    // the free foot steps out on its toe. Only the breathing moves
    rig: ({ ph }) => R({
      dx: -1.1,
      rot: -0.045,
      bend: 0.11 + 0.012 * wave(ph * 0.5),
      bow: 0.03 * wave(ph + 0.15),
      sy: 1 + 0.014 * wave(ph),
      sx: 1 - 0.008 * wave(ph),
      nA: 0.16 + 0.04 * wave(ph),
      nE: 0.1,
      fA: 0.42 + 0.04 * wave(ph + 0.5),
      fE: 0.55,
      nFx: -0.6,
      fFx: 2.6,
      fFy: -1.4,
    }),
  },
  walk: {
    cycle: 0.8,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.4 }],
    rig: ({ ph }) => {
      // A real stride: the feet reach well apart (paper legs can't bend, so the step is in the spread), the card
      // leans into the step, rises over the passing foot and sways at the waist; the arms swing against the legs
      const g = gait(ph, 9, 6, 3, 1.0, 0.14);
      return { ...g, bow: 0.12, bend: 0.12 * Math.sin(ph * TAU), dx: 1.2 * Math.sin(ph * TAU), nE: g.nE + 0.2, fE: g.fE + 0.2 };
    },
  },
  run: {
    cycle: 0.5,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.25 }],
    rig: ({ ph }) => {
      // Flat out: a long bounding stride with both feet off the page at the top, the card pitched well forward,
      // elbows bent and pumping
      const g = gait(ph, 12.5, 10, 5, 1.35, 0.26);
      return { ...g, nE: g.nE + 1.2, fE: g.fE + 1.2, bow: 0.22, dy: g.dy - 2.5 * Math.abs(Math.sin(ph * TAU)), sy: 1 + 0.05 * Math.abs(Math.cos(ph * TAU)) };
    },
  },
  jump: {
    cycle: 0.6,
    loop: false,
    rig: ({ u }) => R({ sy: 1.06 - 0.04 * u, sx: 0.95, nA: 2.4, fA: 2.6, nE: 0.3, fE: 0.3, nFx: -2, nFy: -7, fFx: 3, fFy: -9, bow: -0.08, dy: -2 }),
  },
  fall: {
    cycle: 0.45,
    loop: true,
    rig: ({ ph }) => R({ sy: 1.04, sx: 0.96, nA: 2.7 + 0.25 * wave(ph), fA: 2.8 - 0.25 * wave(ph), nE: 0.5, fE: 0.5, nFx: -2 + wave(ph), nFy: -3 + 1.5 * wave(ph + 0.25), fFx: 3 - wave(ph), fFy: -4 + 1.5 * wave(ph + 0.75), dy: -1 }),
  },
  land: {
    cycle: 0.38,
    loop: false,
    markers: [{ marker: 'landImpact', at: 0 }],
    rig: ({ u }) => {
      const k = 1 - backOut(u);
      return R({ sy: 1 - 0.2 * k, sx: 1 + 0.16 * k, fold: 0.35 * k, dy: 4 * k, nA: 0.2 + 1.1 * k, fA: 0.2 + 1.2 * k, nFx: -2.5 * k, fFx: 2.5 * k });
    },
  },
  climb: {
    cycle: 0.8,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0.5 }],
    rig: ({ ph }) => {
      // Hand over hand: one arm reaches high while the opposite knee comes up; the paper leans into the wall
      const a = Math.cos(ph * TAU);
      const up = Math.max(0, a);
      const dn = Math.max(0, -a);
      return R({
        rot: 0.2,
        bow: 0.14,
        bend: 0.05 * a,
        dy: -1.2 * Math.abs(Math.sin(ph * TAU)),
        nA: 2.5 + 0.55 * a,
        nE: 0.1 + 0.5 * dn,
        fA: 2.5 - 0.55 * a,
        fE: 0.1 + 0.5 * up,
        nFx: 1 + 2 * dn,
        nFy: -1 - 6 * dn,
        fFx: 3 + 2 * up,
        fFy: -1 - 6 * up,
      });
    },
  },
  hang: {
    cycle: 2.4,
    loop: true,
    rig: ({ ph }) => {
      // A bookmark hangs the way bookmarks do: from its own silk loop. Arms and legs go limp and swing a beat
      // behind the card
      const sw = wave(ph);
      const lag = wave(ph - 0.14);
      return R({ hook: 1, dy: -4, rot: 0.08 * sw, bend: -0.05 * lag, sy: 1.02, nA: 0.32 + 0.12 * lag, fA: 0.4 - 0.12 * lag, nE: 0.3, fE: 0.3, nFx: 0.8 - 2.5 * lag, nFy: -2.6, fFx: 1.8 - 2.5 * lag, fFy: -2.2 });
    },
  },
  sit: {
    cycle: 3.4,
    loop: true,
    rig: ({ ph }) => R({ dy: 15.4, fold: 0.22, rot: -0.05, bow: -0.06 + 0.03 * wave(ph), nA: 0.15, fA: 0.25, nE: 0.4, fE: 0.4, nFx: 17, nFy: -0.5 + 0.8 * Math.max(0, wave(ph)), fFx: 21, fFy: -0.8 + 0.8 * Math.max(0, wave(ph + 0.5)) }),
  },
  lie: {
    cycle: 3.6,
    loop: true,
    // awake and resting: the top hand on its tummy, the other arm along its side, one foot crossed over
    rig: ({ ph }) => R({ ...LYING, sy: 1 + 0.01 * wave(ph), nA: -0.2, nE: -1.0, fA: -1.2, fE: -0.15, nFx: LYING.nFx + 1, fFx: LYING.fFx - 1, fFy: LYING.fFy - 4 }),
  },
  sleep: {
    cycle: 4,
    loop: true,
    // Lying on its side like a bookmark left on the desk: the legs lie straight and side by side, so the
    // swallow-tail just carries on from the card; the top arm drapes over the tummy, the other is tucked under
    rig: ({ ph }) => R({ ...LYING, bend: 0.04, sy: 1 + 0.018 * wave(ph), sx: 1 - 0.012 * wave(ph), nA: -0.45, nE: -0.95, fA: -1.4, fE: -0.2, nFx: LYING.nFx - 0.4, fFx: LYING.fFx - 0.6 }),
  },
  dragged: {
    cycle: 0.7,
    loop: true,
    // Lifted off the page by its clip: the card swings well over and stretches, both arms thrown up in alarm, the
    // legs dangle wide apart and pedal
    rig: ({ ph }) => R({
      sy: 1.14,
      sx: 0.9,
      rot: 0.34 + 0.1 * wave(ph),
      bend: -0.16 * wave(ph - 0.15),
      bow: -0.14,
      nA: 2.75 + 0.3 * wave(ph),
      nE: 0.7,
      fA: 2.55 - 0.3 * wave(ph),
      fE: 0.6,
      nFx: -7.5 + 2.6 * wave(ph),
      nFy: 4 + 2.2 * wave(ph + 0.25),
      fFx: 6.5 - 2.6 * wave(ph),
      fFy: 2.5 + 2.2 * wave(ph + 0.75),
      dy: 1,
    }),
  },
  thrown: {
    cycle: 0.32,
    loop: true,
    rig: ({ ph }) => R({ rot: ph * TAU, sy: 0.96, sx: 1.03, nA: 2.2, fA: 1.6, nE: 1.4, fE: 1.4, nFx: 1, nFy: -8, fFx: 3, fFy: -9, fold: 0.4 }),
  },
  dizzy: {
    cycle: 1.1,
    loop: true,
    rig: ({ ph }) => R({ rot: 0.11 * wave(ph), bend: -0.09 * wave(ph + 0.2), bow: 0.05, nA: 0.9 + 0.3 * wave(ph), fA: 0.9 - 0.3 * wave(ph), nE: 0.5, fE: 0.5, nFx: -1.5 * wave(ph), fFx: 1.5 * wave(ph) }),
  },
  peek: {
    cycle: 2.6,
    loop: true,
    rig: ({ ph }) => R({ bow: 0.26, bend: 0.2 + 0.03 * wave(ph), rot: 0.04, fA: 1.9, fE: 1.2, nA: 0.25, nFx: -1, fFx: 1 }),
  },
  coverEyes: {
    cycle: 2.2,
    loop: true,
    rig: ({ ph }) => R({ cover: 1, sy: 0.96, bow: 0.06 + 0.02 * wave(ph), nA: -2.45 + 0.04 * wave(ph), nE: -0.35, fA: -2.5 - 0.04 * wave(ph), fE: -0.35, nFx: -0.5, fFx: 0.5 }),
  },
  turnAway: {
    cycle: 2.4,
    loop: true,
    rig: ({ ph }) => R({ back: 1, bow: -0.04, nA: 0.15 + 0.04 * wave(ph), fA: 0.15, bend: 0.02 * wave(ph) }),
  },
  interrupted: {
    cycle: 0.45,
    loop: false,
    rig: ({ u }) => {
      const k = 1 - smooth(u);
      return R({ sy: 1 + 0.08 * k, sx: 1 - 0.06 * k, dy: -2.5 * k, nA: 0.3 + 1.6 * k, fA: 0.3 + 1.8 * k, nE: 0.4, fE: 0.4, bow: -0.12 * k });
    },
  },
  wave: {
    cycle: 0.56,
    loop: true,
    // One arm high, waving from the elbow; the other hand on the hip; the whole card leans away from the wave,
    // weight back on the near foot, the far foot up on its toe
    rig: ({ ph }) => R({ fA: 2.6, fE: -0.25 + 0.7 * wave(ph), nA: 0.8, nE: -2.0, bend: -0.24 + 0.04 * wave(ph), rot: -0.13, dx: 1.4, bow: -0.08, nFx: -2.4, fFx: 2.8, fFy: -2.4 }),
  },
  cheer: {
    cycle: 0.62,
    loop: true,
    rig: ({ ph }) => {
      // Jump for joy: crouch, spring up with the arms in a wide V and the legs tucked, land and squash
      const hop = Math.max(0, Math.sin(ph * TAU));
      const squat = Math.max(0, -Math.sin(ph * TAU));
      return R({
        dy: -9 * hop + 2.6 * squat,
        rot: -0.12 * hop,
        bend: 0.1 * hop,
        sy: 1 + 0.08 * hop - 0.09 * squat,
        sx: 1 - 0.05 * hop + 0.07 * squat,
        fold: 0.2 * squat,
        bow: -0.2 * hop,
        nA: 1.9 + 0.55 * hop,
        fA: 2.1 + 0.6 * hop,
        nE: 0.15,
        fE: 0.15,
        // a star jump: paper legs cannot bend, so they fan out, one kicked higher than the other
        nFx: -7.5 * hop,
        nFy: -7.5 * hop,
        fFx: 5 * hop,
        fFy: -3 * hop,
      });
    },
  },
  stretch: {
    cycle: 1.5,
    loop: false,
    rig: ({ u }) => {
      const k = Math.sin(clamp(u, 0, 1) * Math.PI);
      return R({ sy: 1 + 0.1 * k, sx: 1 - 0.06 * k, bow: -0.18 * k, nA: 0.3 + 2.75 * k, fA: 0.3 + 2.8 * k, nE: 0.1, fE: 0.1, dy: -1.5 * k });
    },
  },
  look: {
    cycle: 2.6,
    loop: true,
    rig: ({ ph }) => R({ bow: 0.1, bend: 0.12 + 0.03 * wave(ph), fA: 2.25, fE: 1.95, nA: 0.2, rot: 0.03 }),
  },
  read: {
    cycle: 3.2,
    loop: true,
    // Nose in a book: the top of the card bowed right over, eyes down, both hands up in front holding the page
    // open, one foot crossed behind the other and the weight back on the heels
    rig: ({ ph }) => R({ bow: 0.46 + 0.05 * Math.max(0, wave(ph)), look: 1, rot: -0.06, dx: -0.8, bend: 0.06, nA: -0.7, nE: -1.05, fA: -0.62, fE: -1.15, sy: 0.98, nFx: 2.8, fFx: -2.4, fFy: -0.8 }),
  },
  shrug: {
    cycle: 1.1,
    loop: false,
    rig: ({ u }) => {
      const k = Math.sin(clamp(u, 0, 1) * Math.PI);
      return R({ dy: -1.5 * k, sy: 1 + 0.03 * k, nA: 0.2 + 1.05 * k, fA: 0.2 + 1.1 * k, nE: 0.2 + 1.4 * k, fE: 0.2 + 1.4 * k, bend: 0.06 * k });
    },
  },
  windup: {
    cycle: 0.6,
    loop: false,
    rig: ({ u }) => {
      const k = smooth(u / 0.7);
      return R({ fold: 0.3 * k, bow: -0.22 * k, rot: -0.1 * k, dy: 3.5 * k, sy: 1 - 0.07 * k, sx: 1 + 0.05 * k, nA: 0.2 + 1.2 * k, fA: 0.2 - 0.9 * k, nE: 0.5 * k, fE: 0.4, fFx: -1 * k, nFx: -1.5 * k });
    },
  },
  stomp: {
    cycle: 0.6,
    loop: true,
    markers: [{ marker: 'footDown', at: 0.18 }],
    rig: ({ t }) => {
      const up = smooth(t / 0.13) * (1 - smooth((t - 0.13) / 0.05));
      const hit = t > 0.18 ? 1 - backOut((t - 0.18) / 0.36) : 0;
      return R({ dy: -3 * up + 3.2 * hit, fFy: -8 * up, fFx: 2 * up, sy: 1 + 0.05 * up - 0.12 * hit, sx: 1 + 0.1 * hit, fold: 0.15 * hit, nA: 0.4 + 0.9 * up + 0.6 * hit, fA: 0.4 + 1.1 * up + 0.4 * hit, nE: 0.4, fE: 0.4 });
    },
  },
  press: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'handHit', at: 0.2 }],
    rig: ({ t }) => {
      const k = t < 0.2 ? smooth(t / 0.2) : 1 - smooth((t - 0.2) / 0.5) * 0.6;
      return R({ bow: 0.3 * k, rot: 0.1 * k, fA: 1.1 + 0.2 * k, fE: -0.5 * k, nA: 0.9, nE: -0.4, dy: 1.5 * k });
    },
  },
  push: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'handHit', at: 0.2 }],
    rig: ({ ph }) => R({ rot: 0.2 + 0.03 * wave(ph), bow: 0.12, fA: 1.6, fE: -0.1, nA: -1.35, nE: 0.2, nFx: -4.5, fFx: 1.5 + 0.8 * wave(ph), fFy: -1.2 * Math.max(0, wave(ph)) }),
  },
  pull: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    rig: ({ ph }) => R({ rot: -0.2 - 0.04 * wave(ph), bow: -0.1, fA: 1.55, fE: 0.15, nA: -1.45, nE: -0.1, fFx: 3.5, nFx: -2, dy: 1 }),
  },
  grab: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    rig: ({ t }) => {
      const k = smooth(t / 0.2);
      return R({ bow: 0.2 * k, rot: 0.08 * k, fA: 1.15 + 0.35 * k, fE: 0.2, nA: 0.5, nE: 0.4, dy: 1.2 * k });
    },
  },
  carry: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    rig: ({ ph }) => R({ sy: 0.97 + 0.01 * wave(ph), nA: 2.75, fA: 2.75, nE: 0.25, fE: 0.25, dy: 0.5 * Math.abs(wave(ph)) }),
  },
  toss: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'release', at: 0.3 }],
    rig: ({ t }) => {
      const k = t < 0.3 ? smooth(t / 0.3) : 1 - smooth((t - 0.45) / 0.5);
      return R({ rot: -0.12 + 0.18 * k, sy: 1 + 0.06 * k, nA: 1.2 + 1.6 * k, fA: 1.4 + 1.6 * k, nE: 0.4, fE: 0.4, dy: -2.5 * k, bow: -0.08 + 0.12 * k });
    },
  },
  catch: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    rig: ({ ph }) => R({ nA: 2.3, fA: 2.35, nE: 0.7, fE: 0.7, sy: 1.02, bow: -0.06, dy: -0.5 * Math.abs(wave(ph)) }),
  },
  kick: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'footDown', at: 0.25 }],
    rig: ({ t }) => {
      const k = t < 0.2 ? smooth(t / 0.2) : 1 - smooth((t - 0.3) / 0.4);
      return R({ rot: -0.12 * k, fFx: 8 * k, fFy: -7 * k, nA: 0.9 * k, fA: 0.6, bow: -0.06 * k });
    },
  },
  // —— private poses ——
  'x-curlSleep': {
    cycle: 4,
    loop: true,
    rig: ({ ph }) => R({ ...LYING, curl: 1, sy: 1 + 0.02 * wave(ph), nA: -1.2, nE: -0.6, fA: -0.5, fE: -0.9, nFy: LYING.nFy - 12, fFy: LYING.fFy - 10, nFx: LYING.nFx - 9, fFx: LYING.fFx - 7 }),
  },
  'x-standInCard': {
    cycle: 3.4,
    loop: true,
    // Slipped into a card like a bookmark into a book, sunk to the shoulders, with both hands resting on
    // the card's top edge as if on a windowsill; the card leans a hair and breathes
    rig: ({ ph }) => R({ tuck: 1, dy: STAND_IN_CARD_DY, rot: -0.03, bend: 0.03 * wave(ph * 0.5), nA: 0.32, nE: 1.0, fA: 0.3, fE: 1.05, sy: 1 + 0.012 * wave(ph) }),
  },
  'x-adjustClip': {
    cycle: 1.6,
    loop: false,
    rig: ({ u }) => {
      // Reach up to the tassel cord, hold it and give it a few tugs (the pose stays up until the skill moves on)
      const k = smooth(clamp(u / 0.25, 0, 1));
      const tug = u > 0.3 && u < 0.9 ? 0.18 * wave((u - 0.3) * 6) : 0;
      // Up on tiptoe, arched back to look at the cord, one heel off the page
      return R({ fA: 0.3 + 2.65 * k, fE: 1.2 * k + tug, nA: 0.25 + 2.35 * k, nE: 0.5 * k - tug, sy: 1 + 0.08 * k, bow: -0.28 * k, bend: -0.12 * k, rot: -0.16 * k, dx: -1.2 * k, dy: -1.6 * k, nFx: -1.2 * k, fFx: 2.4 * k, fFy: -2.6 * k, look: -0.6 * k });
    },
  },
  'x-pageTurn': {
    cycle: 2.4,
    loop: true,
    // Turns round like a page: the card swings to show its printed back, curving as it goes, one hand on the edge
    rig: ({ ph, age }) => {
      const k = smooth(age / 0.45);
      const swing = Math.sin(clamp(age / 0.45, 0, 1) * Math.PI);
      return R({ back: k, bow: 0.1 * k + 0.18 * swing, bend: 0.07 * k + 0.02 * wave(ph), rot: -0.05 * k, dx: 0.8 * k, nA: 0.2, nE: 0.2, fA: 0.85, fE: 0.9, fFx: 1.6 * k, fFy: -1.2 * k });
    },
  },
};

export const POSE_NAMES: ReadonlyArray<string> = Object.keys(POSES).filter(
  (p) => (CORE_POSES as ReadonlyArray<string>).includes(p) || (ACTION_POSES as ReadonlyArray<string>).includes(p) || (BOOKMARK_PRIVATE_POSES as ReadonlyArray<string>).includes(p),
);

export function timing(pose: string): ClipTiming {
  const p = POSES[pose] ?? POSES['idle'];
  if (!p) throw new Error('bookmark: missing idle pose');
  return { duration: p.cycle, loop: p.loop, drive: p.gait ? 'gait' : 'time', markers: p.markers ?? [] };
}

export function evalPose(pose: string, s: VectorDrawState, age: number): Rig {
  const p = POSES[pose] ?? POSES['idle'];
  if (!p) return REST;
  const ph = p.gait ? s.input.gaitPhase : p.loop ? (s.time / p.cycle) % 1 : Math.min(1, s.time / p.cycle);
  return p.rig({ t: s.time, ph, u: Math.min(1, s.time / p.cycle), age });
}

export function blendRig(a: Rig, b: Rig, t: number): Rig {
  if (t >= 1) return b;
  const out = { ...b };
  for (const k of RIG_KEYS) out[k] = lerp(a[k], b[k], t);
  return out;
}
