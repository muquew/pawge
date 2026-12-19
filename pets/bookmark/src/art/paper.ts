/**
 * Bookmark Sprite: the paper body.
 *
 * The sprite is a real piece of card, drawn in code every frame. It is two flat panels joined at a crease
 * (the "fold line" it is ticklish about): the upper panel carries the face, the lower panel ends in a
 * swallow-tail. Both panels are projected in 2.5D, so the card can turn like a page, bow forward to read,
 * and fold at the waist to sit. A silk tassel threads through the punched hole and swings on a physics chain.
 * Thin ink limbs give it gesture.
 *
 * Everything is in design units where the standing height is 72 (ground to the top edge of the card),
 * local origin at the feet, facing right, y down. The puppet scales by heightPx / 72.
 */
import type { ContactMarker } from '@pawge/contracts';
import { mix, toCss, type ChainSlot, type ClipTiming, type LocalBox, type Rgb, type VectorBody, type VectorDrawState } from '@pawge/kit-render-2d';
import { ACTION_POSES, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_EXPRESSIONS, BOOKMARK_PRIVATE_POSES } from '../character.js';

// ———————————————— geometry (design units) ————————————————

const H0 = 72;
/** Half the card's width. */
const HW = 15;
/** Body panel: crease (waist) up to the apex of the arched top; the arch's own height. */
const BODY = 50;
const ARCH = 15;
/** Each swallow-tail leg: length from the waist, half-width at the hip and at the foot, depth of the swallow cut. */
const TAIL = 22;
const TAIL_HW = 6.3;
const TAIL_FOOT_HW = 5.2;
const NOTCH = 4;
/** Punched hole near the apex. */
const HOLE_Y = -BODY + 4.6;
const HOLE_R = 1.6;
/** Shoulders on the body edges, above the waist. */
const SHOULDER_Y = -21;
const ARM_A = 8;
const ARM_B = 7;
const ARM_W = 4.1;
/** Mitten at the end of each arm. */
const HAND_R = 2.3;
/** Elbow fillet radius: a touch over half the outlined strip, so the inside of the bend never pinches. */
const ELBOW_R = 4.2;
/** Length of the silk loop when the sprite hangs from a hook. */
const HOOK_LEN = 13;
/** Hips: centre of each leg's top edge. */
const HIP_X = 6.9;
/** Rest height of the waist above the feet. */
const CREASE_Y = -TAIL;

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => {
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
interface Rig {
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
const RIG_KEYS = [
  'dx', 'dy', 'rot', 'sx', 'sy', 'fold', 'bow', 'bend', 'back',
  'nA', 'nE', 'fA', 'fE', 'nFx', 'nFy', 'fFx', 'fFy', 'curl', 'tuck', 'cover', 'look', 'hook',
] as const satisfies ReadonlyArray<RigKey>;

const REST: Rig = {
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
      // A purposeful stroll: the card leans into the step and sways at the waist over the planted foot
      const g = gait(ph, 5.4, 4.4, 2.2, 0.62, 0.1);
      return { ...g, bow: 0.1, bend: 0.09 * Math.sin(ph * TAU), dx: 0.9 * Math.sin(ph * TAU) };
    },
  },
  run: {
    cycle: 0.5,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.25 }],
    rig: ({ ph }) => {
      const g = gait(ph, 6.8, 6, 3, 0.95, 0.16);
      return { ...g, nE: g.nE + 0.9, fE: g.fE + 0.9, bow: 0.18 };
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
    rig: ({ ph }) => R({ fold: 1.28, dy: 15.5, bow: -0.06 + 0.03 * wave(ph), nA: 0.35, fA: 0.45, nE: 0.4, fE: 0.4, nFx: 13, nFy: -0.5 + 0.8 * Math.max(0, wave(ph)), fFx: 16, fFy: -0.8 + 0.8 * Math.max(0, wave(ph + 0.5)) }),
  },
  lie: {
    cycle: 3.6,
    loop: true,
    rig: ({ ph }) => R({ rot: Math.PI / 2, dx: 0, dy: 0, sy: 1 + 0.01 * wave(ph), nA: 1.5, fA: 0.3, nE: 0.6, fE: 0.2, nFx: 2, fFx: 3, nFy: -2, fFy: -2 }),
  },
  sleep: {
    cycle: 4,
    loop: true,
    // Lying on its side like a bookmark left on the desk: the legs lie straight and side by side, so the
    // swallow-tail just carries on from the card; the top arm drapes over the tummy, the other is tucked under
    rig: ({ ph }) => R({ rot: Math.PI / 2, bend: 0.04, sy: 1 + 0.018 * wave(ph), sx: 1 - 0.012 * wave(ph), nA: -0.45, nE: -0.95, fA: -1.4, fE: -0.2, nFx: -0.4, fFx: -0.6, nFy: 0, fFy: 0 }),
  },
  dragged: {
    cycle: 0.7,
    loop: true,
    // Lifted off the page: the card tips over and stretches, arms flail up, the legs dangle apart and kick
    rig: ({ ph }) => R({
      sy: 1.1,
      sx: 0.93,
      rot: 0.2 + 0.08 * wave(ph),
      bend: -0.14 * wave(ph - 0.15),
      bow: -0.1,
      nA: 2.9 + 0.25 * wave(ph),
      nE: 0.5,
      fA: 1.5 - 0.35 * wave(ph),
      fE: -0.7,
      nFx: -4.2 + 2.4 * wave(ph),
      nFy: 2.4 + 1.6 * wave(ph + 0.25),
      fFx: 4.6 - 2.4 * wave(ph),
      fFy: 0.6 + 1.6 * wave(ph + 0.75),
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
    rig: ({ ph }) => R({ bow: 0.32 + 0.05 * Math.max(0, wave(ph)), look: 1, nA: -0.6, nE: -0.8, fA: -0.5, fE: -0.9, sy: 0.99 }),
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
    rig: ({ ph }) => R({ curl: 1, sy: 1 + 0.02 * wave(ph) }),
  },
  'x-standInCard': {
    cycle: 3.4,
    loop: true,
    // Slipped into a card like a bookmark into a book, sunk to the shoulders, with both hands resting on
    // the card's top edge as if on a windowsill; the card leans a hair and breathes
    rig: ({ ph }) => R({ tuck: 1, dy: TAIL + 7, rot: -0.03, bend: 0.03 * wave(ph * 0.5), nA: 0.32, nE: 1.0, fA: 0.3, fE: 1.05, sy: 1 + 0.012 * wave(ph) }),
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

const POSE_NAMES = Object.keys(POSES).filter(
  (p) => (CORE_POSES as ReadonlyArray<string>).includes(p) || (ACTION_POSES as ReadonlyArray<string>).includes(p) || (BOOKMARK_PRIVATE_POSES as ReadonlyArray<string>).includes(p),
);

function timing(pose: string): ClipTiming {
  const p = POSES[pose] ?? POSES['idle'];
  if (!p) throw new Error('bookmark: missing idle pose');
  return { duration: p.cycle, loop: p.loop, drive: p.gait ? 'gait' : 'time', markers: p.markers ?? [] };
}

function evalPose(pose: string, s: VectorDrawState, age: number): Rig {
  const p = POSES[pose] ?? POSES['idle'];
  if (!p) return REST;
  const ph = p.gait ? s.input.gaitPhase : p.loop ? (s.time / p.cycle) % 1 : Math.min(1, s.time / p.cycle);
  return p.rig({ t: s.time, ph, u: Math.min(1, s.time / p.cycle), age });
}

function blendRig(a: Rig, b: Rig, t: number): Rig {
  if (t >= 1) return b;
  const out = { ...b };
  for (const k of RIG_KEYS) out[k] = lerp(a[k], b[k], t);
  return out;
}

// ———————————————— expressions ————————————————

/** Blendable face parameters. */
interface Face {
  /** Eye height scale (0 closed, 1 normal, >1 wide). */
  open: number;
  /** Eye size. */
  size: number;
  /** Upper-lid cover per eye, 0..1 (near / far). */
  lidN: number;
  lidF: number;
  /** Lid slope: + angry (inner corner down), - worried. */
  lidTilt: number;
  /** Morph to a happy closed arc. */
  arc: number;
  /** Mouth: curve (-1 frown .. 1 smile), open 0..1, width. */
  smile: number;
  mouthOpen: number;
  mouthW: number;
  /** Lopsided mouth (smug). */
  smirk: number;
  blush: number;
  /** Brows: visibility and tilt (+ angry / focused, - sad / worried), lift. */
  brow: number;
  browTilt: number;
  browLift: number;
  /** Eyes drift down / up. */
  gazeY: number;
}

const F = (o: Partial<Face>): Face => ({
  open: 1,
  size: 1,
  lidN: 0,
  lidF: 0,
  lidTilt: 0,
  arc: 0,
  smile: 0.35,
  mouthOpen: 0,
  mouthW: 1,
  smirk: 0,
  blush: 0.45,
  brow: 0,
  browTilt: 0,
  browLift: 0,
  gazeY: 0,
  ...o,
});

const FACE_KEYS = ['open', 'size', 'lidN', 'lidF', 'lidTilt', 'arc', 'smile', 'mouthOpen', 'mouthW', 'smirk', 'blush', 'brow', 'browTilt', 'browLift', 'gazeY'] as const satisfies ReadonlyArray<keyof Face>;

const FACES: Readonly<Record<string, Face>> = {
  neutral: F({}),
  happy: F({ smile: 0.9, mouthW: 1.1, blush: 0.65, open: 1.02 }),
  joy: F({ arc: 1, smile: 1, mouthOpen: 0.75, mouthW: 1.2, blush: 0.85 }),
  curious: F({ size: 1.12, open: 1.12, smile: 0.1, mouthW: 0.7, mouthOpen: 0.25, brow: 0.9, browTilt: -0.25, browLift: 1.3 }),
  focused: F({ lidN: 0.36, lidF: 0.36, lidTilt: 0.35, smile: -0.05, mouthW: 0.75, brow: 1, browTilt: 0.55, blush: 0.3 }),
  surprised: F({ size: 1.22, open: 1.25, smile: 0, mouthOpen: 0.9, mouthW: 0.65, brow: 1, browTilt: -0.35, browLift: 2, blush: 0.4 }),
  shy: F({ open: 0.9, gazeY: 0.8, smile: 0.4, mouthW: 0.7, blush: 1.15, brow: 0.8, browTilt: -0.6, lidN: 0.12, lidF: 0.12 }),
  sleepy: F({ lidN: 0.7, lidF: 0.75, lidTilt: -0.2, smile: 0.15, mouthW: 0.8, blush: 0.4 }),
  annoyed: F({ lidN: 0.42, lidF: 0.42, lidTilt: 0.6, smile: -0.55, mouthW: 0.85, smirk: -0.2, brow: 1, browTilt: 0.9, blush: 0.25 }),
  sad: F({ open: 0.95, gazeY: 0.5, lidTilt: -0.55, lidN: 0.18, lidF: 0.18, smile: -0.7, mouthW: 0.85, brow: 1, browTilt: -0.9, blush: 0.3 }),
  dizzy: F({ smile: -0.15, mouthOpen: 0.45, mouthW: 0.9, blush: 0.35 }),
  love: F({ smile: 0.95, mouthW: 1.05, blush: 1.1 }),
  'x-proud': F({ arc: 1, smile: 0.7, smirk: 0.7, mouthW: 1.05, blush: 0.6, brow: 0.8, browTilt: -0.15, browLift: 0.8 }),
  'x-squint': F({ lidN: 0.62, lidF: 0, size: 1.08, lidTilt: 0.25, smile: -0.1, mouthW: 0.7, smirk: 0.5, brow: 1, browTilt: 0.5, blush: 0.3 }),
};

/** Expressions drawn with their own glyph instead of oval eyes. */
const GLYPH: Readonly<Record<string, 'spiral' | 'heart'>> = { dizzy: 'spiral', love: 'heart' };

function blendFace(weights: ReadonlyMap<string, number>): Face {
  const out = F({});
  for (const k of FACE_KEYS) out[k] = 0;
  let total = 0;
  for (const [name, w] of weights) {
    const f = FACES[name] ?? FACES['neutral'];
    if (!f || w <= 0) continue;
    total += w;
    for (const k of FACE_KEYS) out[k] += f[k] * w;
  }
  if (total <= 0) return F({});
  for (const k of FACE_KEYS) out[k] /= total;
  return out;
}

// ———————————————— 2.5D projection ————————————————

/** Canvas affine [a, b, c, d, e, f]. */
type M = [number, number, number, number, number, number];
type P = [number, number];

function ap(m: M, x: number, y: number): P {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

interface Leg {
  /** Leg frame: x across the strip, y along it from the hip (0) to the foot (TAIL). */
  readonly m: M;
  readonly hip: P;
  readonly foot: P;
  /** -1 near (trailing), 1 far (leading), in the card's own left/right. */
  readonly side: -1 | 1;
}

interface Frame {
  readonly rig: Rig;
  readonly face: Face;
  /** Yaw of the card (0 = facing the viewer, pi = showing its back). */
  readonly yaw: number;
  readonly showBack: boolean;
  /** Body panel frame: x across, y up negative from the waist. */
  readonly body: M;
  readonly rot: number;
  readonly legN: Leg;
  readonly legF: Leg;
  readonly shoulderN: P;
  readonly shoulderF: P;
  /** Which screen side is "outward" for the near arm (flips when the back shows). */
  readonly flip: -1 | 1;
}

/** How far the gaze solver's turn rotates the card (radians at turn = 1). */
const YAW_PER_TURN = 0.78;

function legFrame(hip: P, foot: P, acrossX: number, side: -1 | 1): Leg {
  const ax = foot[0] - hip[0];
  const ay = foot[1] - hip[1];
  const len = Math.hypot(ax, ay) || 1;
  // the strip's axis points at the foot; its width keeps the card's turn (acrossX = cos yaw)
  const dx = ax / len;
  const dy = ay / len;
  const k = Math.min(1.04, len / TAIL);
  return { m: [dy * acrossX, -dx * acrossX, dx * k, dy * k, hip[0], hip[1]], hip, foot, side };
}

function frameOf(s: VectorDrawState, rig: Rig, face: Face): Frame {
  const turn = Math.abs(s.gaze.turn);
  const yaw = lerp(turn * YAW_PER_TURN, Math.PI - 0.35, rig.back);
  const cy = Math.cos(yaw);
  const sny = Math.sin(yaw);
  const C: P = [rig.dx, CREASE_Y + rig.dy];

  // body: in-plane bend, then bow toward the card's normal (which projects to +x by sin(yaw))
  const cb = Math.cos(rig.bend);
  const sb = Math.sin(rig.bend);
  const cp = Math.cos(rig.bow);
  const sp = Math.sin(rig.bow);
  const across: P = [cb * cy * rig.sx, sb * rig.sx];
  const up: P = [(sb * cy * cp + sp * sny) * rig.sy, -cb * cp * rig.sy];
  const body: M = [across[0], across[1], -up[0], -up[1], C[0], C[1]];

  // legs hang from the waist; the swallow-tail splits into two paper legs
  const spread = Math.sign(cy || 1) * Math.max(0.5, Math.abs(cy));
  const hipN: P = [C[0] - HIP_X * cy * rig.sx, C[1]];
  const hipF: P = [C[0] + HIP_X * cy * rig.sx, C[1]];
  const footN: P = [-HIP_X * spread * 0.92 + rig.nFx, -1.2 + rig.nFy];
  const footF: P = [HIP_X * spread * 0.92 + 1 + rig.fFx, -1.8 + rig.fFy];
  const legN = legFrame(hipN, [footN[0] + 0, footN[1]], cy * rig.sx, -1);
  const legF = legFrame(hipF, footF, cy * rig.sx, 1);

  const shoulderN = ap(body, -HW + 0.8, SHOULDER_Y);
  const shoulderF = ap(body, HW - 1.4, SHOULDER_Y);
  return { rig, face, yaw, showBack: cy < 0, body, rot: rig.rot, legN, legF, shoulderN, shoulderF, flip: cy < 0 ? -1 : 1 };
}

// ———————————————— colours ————————————————

const WHITE: Rgb = [255, 255, 255];
const BRASS: Rgb = [201, 152, 70];
const BRASS_DARK: Rgb = [138, 96, 40];

interface Inks {
  readonly paperHi: string;
  readonly paper: string;
  readonly paperLo: string;
  readonly paperFar: string;
  readonly back: string;
  readonly backLo: string;
  readonly edge: string;
  readonly line: string;
  readonly lineSoft: string;
  readonly ink: string;
  readonly inkFar: string;
  readonly frame: string;
  readonly crease: string;
  readonly creaseHi: string;
  readonly silk: string;
  readonly silkHi: string;
  readonly silkLo: string;
  readonly blush: string;
  readonly brass: string;
  readonly brassHi: string;
  readonly brassLo: string;
}

function inks(s: VectorDrawState): Inks {
  const p = s.palette;
  const base = p.rgb('base');
  const shade = p.rgb('shade');
  const line = p.rgb('outline');
  const accent = p.rgb('accent');
  return {
    paperHi: toCss(mix(base, WHITE, 0.6)),
    paper: toCss(base),
    paperLo: toCss(mix(base, shade, 0.32)),
    paperFar: toCss(mix(base, shade, 0.5)),
    back: toCss(mix(base, shade, 0.35)),
    backLo: toCss(mix(base, shade, 0.75)),
    edge: toCss(mix(shade, line, 0.22)),
    line: toCss(line),
    lineSoft: toCss(line, 0.5),
    ink: toCss(mix(line, [0, 0, 0], 0.15)),
    inkFar: toCss(mix(line, base, 0.16)),
    frame: toCss(mix(accent, base, 0.35), 0.55),
    crease: toCss(mix(shade, line, 0.12), 0.4),
    creaseHi: toCss(WHITE, 0.7),
    silk: toCss(accent),
    silkHi: toCss(mix(accent, WHITE, 0.38)),
    silkLo: toCss(mix(accent, line, 0.35)),
    blush: toCss(mix(accent, [255, 160, 150], 0.45)),
    brass: toCss(BRASS),
    brassHi: toCss(mix(BRASS, WHITE, 0.55)),
    brassLo: toCss(BRASS_DARK),
  };
}

// ———————————————— the body ————————————————

const TASSEL: ChainSlot = {
  id: 'tassel',
  spec: { segments: 5, segmentLengthPx: 2.5, restAngleRad: 0.36, stiffness: 0.18, damping: 0.86, gravityScale: 0.3, maxBendRad: 0.8, wave: { ampRad: 0.05, freqHz: 0.8, phasePerSeg: 0.6 } },
  width: [1.4, 1.4],
  token: 'accent',
  layer: 'back',
};

/** Blend into a new pose over this many seconds (parameters, not pixels). */
const POSE_BLEND_SEC = 0.2;

export function createBookmarkPaperBody(): VectorBody {
  let current = '';
  let from: Rig = REST;
  let last: Rig = REST;
  let lastKey = '';
  let lastFrame: Frame | null = null;

  const compute = (s: VectorDrawState): Frame => {
    const key = `${s.pose}|${String(s.poseTime)}|${String(s.time)}|${String(s.input.gaitPhase)}|${String(s.gaze.turn)}`;
    if (key === lastKey && lastFrame) return { ...lastFrame, face: blendFace(s.expression.weights) };
    if (s.pose !== current) {
      from = last;
      current = s.pose;
    }
    const target = evalPose(s.pose, s, s.poseTime);
    const rig = blendRig(from, target, smooth(s.poseTime / POSE_BLEND_SEC));
    last = rig;
    lastFrame = frameOf(s, rig, blendFace(s.expression.weights));
    lastKey = key;
    return lastFrame;
  };

  const u = (s: VectorDrawState): number => s.heightPx / H0;

  return {
    poses: POSE_NAMES,
    expressions: [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS],
    // A paper sprite has no tongue: every other contact marker is emitted by some pose
    markers: CONTACT_MARKERS.filter((m) => m !== 'tongueReach' && m !== 'tongueRetract'),
    timing,
    box(s) {
      return scaleBox(figureBox(compute(s), false), u(s));
    },
    paintBox(s) {
      return scaleBox(figureBox(compute(s), true), u(s));
    },
    head(s) {
      const f = compute(s);
      const [x, y] = rotate(ap(f.body, 0, -BODY * 0.62), f.rot);
      return { x: x * u(s), y: y * u(s) };
    },
    key(s) {
      return `${s.expression.dominant}|${String(Math.round(Math.abs(s.gaze.turn) * 6))}`;
    },
    chains: [TASSEL],
    chainAnchor(_id, s, out) {
      const f = compute(s);
      // the cord leaves the hole, runs over the apex and flops toward the trailing side
      const top = rotate(ap(f.body, 0, -BODY - 0.4), f.rot);
      const k = u(s);
      out.x = top[0] * k;
      out.y = top[1] * k;
      out.angle = Math.atan2(f.body[3], f.body[2]) + Math.PI + f.rot - 0.35 * f.flip;
      out.curl = f.flip < 0 ? 1 : -1;
    },
    drawChain(ctx, _slot, nodes, scale, s) {
      drawTassel(ctx, nodes, scale, inks(s), compute(s));
    },
    draw(ctx, s) {
      const f = compute(s);
      ctx.save();
      const k = u(s);
      ctx.scale(k, k);
      drawFigure(ctx, s, f);
      ctx.restore();
    },
  };
}

function rotate(p: P, r: number): P {
  if (r === 0) return p;
  const c = Math.cos(r);
  const sn = Math.sin(r);
  return [p[0] * c - p[1] * sn, p[0] * sn + p[1] * c];
}

function scaleBox(b: LocalBox, k: number): LocalBox {
  return { left: b.left * k, top: b.top * k, right: b.right * k, bottom: b.bottom * k };
}

function figureBox(f: Frame, paint: boolean): LocalBox {
  const pts: P[] = [];
  if (f.rig.curl > 0.5) {
    pts.push([-26, -16], [24, -16], [-26, 0], [24, 0]);
  } else {
    pts.push(ap(f.body, -HW, -BODY), ap(f.body, HW, -BODY), ap(f.body, -HW, 0), ap(f.body, HW, 0));
    if (f.rig.tuck < 0.5) for (const l of [f.legN, f.legF]) pts.push(ap(l.m, -TAIL_HW, TAIL), ap(l.m, TAIL_HW, TAIL), l.foot);
    if (paint && f.rig.hook > 0.5) pts.push(ap(f.body, -5, HOLE_Y - HOOK_LEN - 3), ap(f.body, 5, HOLE_Y - HOOK_LEN - 3));
    if (paint) {
      for (const [sh, side] of [[f.shoulderN, -1], [f.shoulderF, 1]] as const) {
        const r = ARM_A + ARM_B + ARM_W;
        pts.push([sh[0] + side * r, sh[1] - r], [sh[0] + side * r, sh[1] + r]);
      }
    }
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    const [x, y] = rotate(p, f.rot);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const pad = paint ? 2.5 : 0;
  return { left: x0 - pad, top: y0 - pad, right: x1 + pad, bottom: Math.max(paint ? 2 : 0, y1 + pad) };
}

// ———————————————— drawing ————————————————

function setM(ctx: CanvasRenderingContext2D, m: M): void {
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

/** Mean axis length of an affine (keeps line widths constant inside foreshortened panels). */
function avgScale(m: M): number {
  const a = Math.hypot(m[0], m[1]);
  const b = Math.hypot(m[2], m[3]);
  return Math.max(0.35, Math.sqrt(Math.max(1e-4, a * b)));
}

/** Body outline: straight sides from the waist, then an elliptical arch to the apex. */
function bodyPath(ctx: CanvasRenderingContext2D, inset = 0): void {
  const w = HW - inset;
  const top = -BODY + inset;
  const shoulder = -BODY + ARCH;
  ctx.moveTo(-w, -inset * 0.5);
  ctx.lineTo(-w, shoulder);
  ctx.bezierCurveTo(-w, shoulder - (ARCH - inset) * 0.56, -w * 0.56, top, 0, top);
  ctx.bezierCurveTo(w * 0.56, top, w, shoulder - (ARCH - inset) * 0.56, w, shoulder);
  ctx.lineTo(w, -inset * 0.5);
  ctx.closePath();
}

/** One swallow-tail leg in its own frame: hip at (0, 0), foot at (0, TAIL); the outer corner reaches the ground. */
function legPath(ctx: CanvasRenderingContext2D, outer: -1 | 1): void {
  const hw = TAIL_HW;
  const fw = TAIL_FOOT_HW;
  ctx.moveTo(-hw, 0);
  ctx.lineTo(hw, 0);
  if (outer > 0) {
    ctx.lineTo(fw, TAIL - 1.1);
    ctx.quadraticCurveTo(fw, TAIL, fw - 1.2, TAIL);
    ctx.lineTo(-fw, TAIL - NOTCH);
    ctx.lineTo(-hw + 0.3, TAIL - NOTCH - 1.5);
  } else {
    ctx.lineTo(hw - 0.3, TAIL - NOTCH - 1.5);
    ctx.lineTo(fw, TAIL - NOTCH);
    ctx.lineTo(-fw + 1.2, TAIL);
    ctx.quadraticCurveTo(-fw, TAIL, -fw, TAIL - 1.1);
  }
  ctx.closePath();
}

function drawFigure(ctx: CanvasRenderingContext2D, s: VectorDrawState, f: Frame): void {
  weight = lineWeight(ctx);
  fw = Math.sqrt(weight);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.save();
  if (f.rot !== 0) ctx.rotate(f.rot);
  if (f.rig.curl > 0.01) {
    drawCurl(ctx, s, f);
    ctx.restore();
    return;
  }
  // tucked into a card edge: everything below the platform line is hidden
  if (f.rig.tuck > 0.01) {
    ctx.beginPath();
    ctx.rect(-80, -140, 160, 140 - 0.5 * f.rig.tuck);
    ctx.clip();
  }
  const ink = inks(s);
  const back = f.showBack;
  // far side first: far arm, far leg; then near leg, body, near arm
  const far = back ? f.legN : f.legF;
  const near = back ? f.legF : f.legN;
  // An arm folded all the way across behind the card is hidden anyway; skipping it keeps its shoulder end
  // from poking out of the card's edge (the sleeping pose tucks it under)
  if (!f.rig.cover && f.rig.fA > -1.2) drawArm(ctx, f.shoulderF, f.rig.fA, f.rig.fE, (f.flip * 1) as -1 | 1, ink, true);
  if (f.rig.tuck < 0.5) {
    drawLeg(ctx, far, ink, true, back);
    drawLeg(ctx, near, ink, false, back);
  }
  drawBody(ctx, s, f, ink);
  drawArm(ctx, f.shoulderN, f.rig.nA, f.rig.nE, (-1 * f.flip) as -1 | 1, ink, false);
  if (f.rig.cover) drawArm(ctx, f.shoulderF, f.rig.fA, f.rig.fE, f.flip, ink, false);
  if (f.rig.hook > 0.5) drawHook(ctx, f, ink);
  ctx.restore();
}

const OUTLINE = 1.1;
/** Line weight in design units: constant at pet size, lighter when the figure is drawn large (hero art). */
let weight = 1;
/** Face lines thin out more gently. */
let fw = 1;
function lineWeight(ctx: CanvasRenderingContext2D): number {
  const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const d = m ? Math.hypot(m.a, m.b) : 2;
  // Thinner ink as the sprite grows, but never too thin: a paper-white body on a white page
  // is only as readable as its outline (~2.8 device px minimum)
  return Math.max(clamp((d / 2.4) ** -0.38, 0.42, 1), 2.8 / (OUTLINE * d));
}

function drawLeg(ctx: CanvasRenderingContext2D, leg: Leg, ink: Inks, far: boolean, back: boolean): void {
  ctx.save();
  setM(ctx, leg.m);
  const k = avgScale(leg.m);
  ctx.beginPath();
  legPath(ctx, (leg.side * (back ? -1 : 1)) as -1 | 1);
  const g = ctx.createLinearGradient(0, 0, 0, TAIL);
  g.addColorStop(0, far ? ink.paperFar : ink.paperLo);
  g.addColorStop(0.35, far ? ink.paperFar : ink.paper);
  g.addColorStop(1, far ? ink.paperFar : ink.paper);
  ctx.fillStyle = g;
  ctx.fill();
  paperGrain(ctx, () => {
    legPath(ctx, (leg.side * (back ? -1 : 1)) as -1 | 1);
  });
  // the body's shadow on the top of the leg
  const ao = ctx.createLinearGradient(0, 0, 0, TAIL * 0.4);
  ao.addColorStop(0, 'rgba(80,55,30,0.2)');
  ao.addColorStop(1, 'rgba(80,55,30,0)');
  ctx.fillStyle = ao;
  ctx.beginPath();
  legPath(ctx, (leg.side * (back ? -1 : 1)) as -1 | 1);
  ctx.fill();
  ctx.lineWidth = (OUTLINE * weight) / k;
  ctx.strokeStyle = ink.line;
  ctx.stroke();
  // printed hairline down the leg, continuing the body's frame
  ctx.beginPath();
  const x = leg.side * (back ? -1 : 1) * (TAIL_HW - 2.4);
  ctx.moveTo(x, 1.2);
  ctx.lineTo(x * 0.92, TAIL - (x > 0 ? 3.2 : NOTCH + 2.4));
  ctx.lineWidth = 0.5 / k;
  ctx.strokeStyle = ink.frame;
  ctx.stroke();
  ctx.restore();
}

function drawBody(ctx: CanvasRenderingContext2D, s: VectorDrawState, f: Frame, ink: Inks): void {
  ctx.save();
  setM(ctx, f.body);
  const k = avgScale(f.body);
  const back = f.showBack;
  // card with the punched hole cut out (evenodd), so the page shows through
  ctx.beginPath();
  bodyPath(ctx);
  ctx.moveTo(HOLE_R, HOLE_Y);
  ctx.arc(0, HOLE_Y, HOLE_R, 0, TAU, true);
  const g = ctx.createLinearGradient(-HW * 0.8, -BODY, HW * 0.7, 0);
  g.addColorStop(0, back ? ink.back : ink.paperHi);
  g.addColorStop(0.5, back ? ink.back : ink.paper);
  g.addColorStop(1, back ? ink.backLo : ink.paperLo);
  ctx.fillStyle = g;
  ctx.fill('evenodd');
  // a soft bow across the card: edges fall off a touch, like real card stock
  const bow = ctx.createLinearGradient(-HW, 0, HW, 0);
  bow.addColorStop(0, 'rgba(120,90,50,0.10)');
  bow.addColorStop(0.18, 'rgba(120,90,50,0)');
  bow.addColorStop(0.82, 'rgba(120,90,50,0)');
  bow.addColorStop(1, 'rgba(120,90,50,0.12)');
  ctx.fillStyle = bow;
  ctx.fill('evenodd');
  paperGrain(ctx, () => {
    bodyPath(ctx);
    ctx.moveTo(HOLE_R, HOLE_Y);
    ctx.arc(0, HOLE_Y, HOLE_R, 0, TAU, true);
  });
  paperEdge(ctx, f, ink);
  if (!back) printedFrame(ctx, ink, k);
  ctx.beginPath();
  bodyPath(ctx);
  ctx.lineWidth = (OUTLINE * weight) / k;
  ctx.strokeStyle = ink.line;
  ctx.stroke();
  // the waist crease: a soft groove with a lit lip above it
  ctx.beginPath();
  ctx.moveTo(-HW + 0.9, -0.8);
  ctx.lineTo(HW - 0.9, -0.8);
  ctx.lineWidth = (0.7 * fw) / k;
  ctx.strokeStyle = ink.creaseHi;
  ctx.stroke();
  // the punched hole: a thin bevel
  ctx.beginPath();
  ctx.arc(0, HOLE_Y, HOLE_R, 0, TAU);
  ctx.lineWidth = (0.7 * fw) / k;
  ctx.strokeStyle = ink.lineSoft;
  ctx.stroke();
  drawCordFront(ctx, ink, k);
  if (back) drawBackPrint(ctx, ink, k);
  else drawFace(ctx, s, f, ink, k);
  ctx.restore();
}

/** The card's thickness: a thin band on the trailing edge when the card is turned. */
function paperEdge(ctx: CanvasRenderingContext2D, f: Frame, ink: Inks): void {
  const t = Math.abs(Math.sin(f.yaw));
  if (t < 0.05) return;
  const w = (1.5 * t) / Math.max(0.4, Math.abs(Math.cos(f.yaw)) * 0.7 + 0.3);
  const side = f.showBack ? 1 : -1;
  ctx.save();
  ctx.beginPath();
  bodyPath(ctx);
  ctx.clip();
  ctx.fillStyle = ink.edge;
  ctx.beginPath();
  ctx.rect(side < 0 ? -HW - 1 : HW - w, -BODY + ARCH * 0.8, w + 1, BODY);
  ctx.fill();
  ctx.restore();
}

/** Paper grain: a tiny tile of seeded noise, multiplied over the card. Built once, lazily; skipped without canvas. */
let grainTile: CanvasImageSource | null | undefined;
function grain(): CanvasImageSource | null {
  if (grainTile !== undefined) return grainTile;
  grainTile = null;
  try {
    const size = 64;
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : null;
    const g = c?.getContext('2d');
    if (!c || !g) return null;
    const img = g.createImageData(size, size);
    let seed = 1337;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < size * size; i++) {
      // mostly fine speckle, with the odd longer fibre
      const v = 200 + rnd() * 55;
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v - 4;
      img.data[i * 4 + 2] = v - 12;
      img.data[i * 4 + 3] = 255;
    }
    for (let f = 0; f < 40; f++) {
      let x = rnd() * size;
      let y = rnd() * size;
      const a = rnd() * Math.PI;
      for (let k = 0; k < 6; k++) {
        const i = (Math.floor(y + size) % size) * size + (Math.floor(x + size) % size);
        img.data[i * 4] = 182;
        img.data[i * 4 + 1] = 172;
        img.data[i * 4 + 2] = 156;
        x += Math.cos(a);
        y += Math.sin(a);
      }
    }
    g.putImageData(img, 0, 0);
    grainTile = c;
  } catch {
    grainTile = null;
  }
  return grainTile;
}

function paperGrain(ctx: CanvasRenderingContext2D, path: () => void): void {
  const tile = grain();
  if (!tile) return;
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return;
  if (typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') pat.setTransform(new DOMMatrix([0.3, 0, 0, 0.3, 0, 0]));
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = pat;
  ctx.beginPath();
  path();
  ctx.fill('evenodd');
  ctx.restore();
}

/** A hairline frame printed on the card, like a letterpress bookmark. */
function printedFrame(ctx: CanvasRenderingContext2D, ink: Inks, k: number): void {
  ctx.save();
  ctx.beginPath();
  bodyPath(ctx, 2.5);
  ctx.strokeStyle = ink.frame;
  ctx.lineWidth = (0.5 * fw) / k;
  ctx.stroke();
  ctx.restore();
}

/** The short piece of cord on the front, from the hole up over the apex. */
function drawCordFront(ctx: CanvasRenderingContext2D, ink: Inks, k: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, HOLE_Y + 0.3);
  ctx.quadraticCurveTo(0.8, HOLE_Y - 2.4, 0.2, -BODY - 0.6);
  ctx.lineWidth = 1.75 / k;
  ctx.strokeStyle = ink.silkLo;
  ctx.stroke();
  ctx.lineWidth = 1.1 / k;
  ctx.strokeStyle = ink.silk;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0.2, HOLE_Y - 0.8);
  ctx.quadraticCurveTo(0.6, HOLE_Y - 2.4, 0.3, -BODY + 0.4);
  ctx.lineWidth = (0.4 * fw) / k;
  ctx.strokeStyle = ink.silkHi;
  ctx.stroke();
  ctx.restore();
}

/** The back of the card: a quiet printed motif (two rules and a small seal). */
function drawBackPrint(ctx: CanvasRenderingContext2D, ink: Inks, k: number): void {
  ctx.save();
  ctx.beginPath();
  bodyPath(ctx, 2.5);
  ctx.strokeStyle = ink.frame;
  ctx.lineWidth = (0.5 * fw) / k;
  ctx.stroke();
  // The back is printed like the reverse of a real bookmark: a few lines of verse and the maker's seal,
  // a vermilion square with a white paw cut into it
  ctx.lineCap = 'round';
  ctx.lineWidth = (0.75 * fw) / k;
  ctx.globalAlpha = 0.55;
  for (const [y, x1] of [[-34, 8.5], [-30.5, 9], [-27, 7.5], [-23.5, 3.5]] as const) {
    ctx.beginPath();
    ctx.moveTo(-8.5, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = ink.silk;
  ctx.beginPath();
  ctx.roundRect(-4, -18, 8, 8, 1.4);
  ctx.fill();
  ctx.fillStyle = ink.paperHi;
  ctx.beginPath();
  ctx.ellipse(0, -12.4, 2, 1.55, 0, 0, TAU);
  for (const [x, y] of [[-2.05, -15.2], [0, -16.1], [2.05, -15.2]] as const) {
    ctx.moveTo(x + 0.8, y);
    ctx.arc(x, y, 0.8, 0, TAU);
  }
  ctx.fill();
  ctx.restore();
}
function drawFace(ctx: CanvasRenderingContext2D, s: VectorDrawState, f: Frame, ink: Inks, k: number): void {
  const face = f.face;
  const turn = Math.abs(s.gaze.turn);
  // features drift toward the facing side as the card turns, as if the face wraps a little
  const shift = 2.6 * turn;
  const gx = s.gaze.eyeX * 1.1;
  const gy = (s.gaze.eyeY * 0.9 + face.gazeY + f.rig.look) * 1.1;
  const eyeY = -29 + gy * 0.6;
  const sep = 5.8;
  const nearX = -sep + shift + gx;
  const farX = sep + shift * 1.15 + gx;
  const sleeping = s.pose === 'sleep' || s.pose === 'lie' && s.expression.dominant === 'sleepy';
  const blink = s.expression.eyeOpen;
  const covered = f.rig.cover > 0.5;

  // blush (soft, never a hard disc)
  if (face.blush > 0.02) {
    for (const x of [nearX - 3.6, farX + 3.4]) {
      const g = ctx.createRadialGradient(x, eyeY + 4.6, 0, x, eyeY + 4.6, 3.4);
      g.addColorStop(0, ink.blush);
      g.addColorStop(1, 'rgba(255,170,160,0)');
      ctx.save();
      ctx.globalAlpha = clamp(face.blush * 0.55, 0, 0.75);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, eyeY + 4.6, 3.4, 2.3, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  if (!covered) {
    const glyph = GLYPH[s.expression.dominant];
    const closed = sleeping || s.pose === 'sleep';
    for (const [x, lid, side] of [[nearX, face.lidN, -1], [farX, face.lidF, 1]] as const) {
      const sz = face.size * (side > 0 ? 1 - 0.08 * turn : 1);
      if (glyph && !closed) drawGlyphEye(ctx, glyph, x, eyeY, sz, ink, k, s.poseTime);
      else drawEye(ctx, x, eyeY, sz, closed ? 0 : face.open * blink, closed ? 1 : face.arc, lid, face.lidTilt * side, ink, k);
    }
    // brows
    if (face.brow > 0.05) {
      ctx.save();
      ctx.globalAlpha = clamp(face.brow, 0, 1);
      ctx.strokeStyle = ink.ink;
      ctx.lineWidth = (OUTLINE * weight) / k;
      for (const [x, side] of [[nearX, -1], [farX, 1]] as const) {
        const y = eyeY - 4.6 - face.browLift;
        const tilt = face.browTilt * 1.1 * -side;
        ctx.beginPath();
        ctx.moveTo(x - 1.7, y - tilt);
        ctx.quadraticCurveTo(x, y - 0.5, x + 1.7, y + tilt);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  drawMouth(ctx, (nearX + farX) / 2 + 0.3, eyeY + 5.4, face, ink, k);
}

function drawEye(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, open: number, arc: number, lid: number, tilt: number, ink: Inks, k: number): void {
  const rx = 1.95 * size;
  const ry = 2.75 * size;
  const o = clamp(open, 0, 1.4);
  ctx.save();
  if (arc > 0.5 || o < 0.18) {
    // closed: happy arc (^) or a soft resting line
    ctx.strokeStyle = ink.ink;
    ctx.lineWidth = (OUTLINE * weight) / k;
    ctx.beginPath();
    if (arc > 0.5) {
      ctx.moveTo(x - rx * 1.1, y + 0.6);
      ctx.quadraticCurveTo(x, y - ry * 1.1, x + rx * 1.1, y + 0.6);
    } else {
      ctx.moveTo(x - rx * 1.05, y + 0.2);
      ctx.quadraticCurveTo(x, y + ry * 0.75, x + rx * 1.05, y + 0.2);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  const h = ry * o;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, h, 0, 0, TAU);
  ctx.clip();
  ctx.fillStyle = ink.ink;
  ctx.fillRect(x - rx - 1, y - h - 1, rx * 2 + 2, h * 2 + 2);
  // glints: one bright, one faint, so the eye reads as wet and round
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.ellipse(x - rx * 0.32, y - h * 0.42, rx * 0.36, rx * 0.4, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(x + rx * 0.35, y + h * 0.45, rx * 0.17, 0, TAU);
  ctx.fill();
  // upper lid: cuts the top of the eye in paper colour along a tilted line
  if (lid > 0.02) {
    const ly = y - h + 2 * h * lid;
    ctx.fillStyle = ink.paper;
    ctx.beginPath();
    ctx.moveTo(x - rx - 1, ly + tilt * 1.2 - 4);
    ctx.lineTo(x - rx - 1, ly + tilt * 1.2);
    ctx.lineTo(x + rx + 1, ly - tilt * 1.2);
    ctx.lineTo(x + rx + 1, ly - tilt * 1.2 - 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = ink.ink;
    ctx.lineWidth = (OUTLINE * weight) / k;
    ctx.beginPath();
    ctx.moveTo(x - rx - 0.3, ly + tilt * 1.2 * ((rx + 0.3) / (rx + 1)));
    ctx.lineTo(x + rx + 0.3, ly - tilt * 1.2 * ((rx + 0.3) / (rx + 1)));
    ctx.stroke();
  }
  ctx.restore();
}

function drawGlyphEye(ctx: CanvasRenderingContext2D, glyph: 'spiral' | 'heart', x: number, y: number, size: number, ink: Inks, k: number, t: number): void {
  ctx.save();
  if (glyph === 'heart') {
    const r = 1.55 * size;
    ctx.fillStyle = ink.silk;
    ctx.beginPath();
    ctx.moveTo(x, y + r * 1.25);
    ctx.bezierCurveTo(x - r * 2.1, y - r * 0.1, x - r * 0.9, y - r * 1.6, x, y - r * 0.55);
    ctx.bezierCurveTo(x + r * 0.9, y - r * 1.6, x + r * 2.1, y - r * 0.1, x, y + r * 1.25);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.arc(x - r * 0.65, y - r * 0.45, r * 0.28, 0, TAU);
    ctx.fill();
  } else {
    ctx.strokeStyle = ink.ink;
    ctx.lineWidth = (OUTLINE * weight) / k;
    ctx.beginPath();
    const turns = 2.2;
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * turns * TAU + t * 9;
      const r = (i / 28) * 2.3 * size;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawMouth(ctx: CanvasRenderingContext2D, x: number, y: number, face: Face, ink: Inks, k: number): void {
  const w = 1.9 * face.mouthW;
  const curve = face.smile * 1.5;
  const sm = face.smirk * 0.9;
  ctx.save();
  ctx.strokeStyle = ink.ink;
  ctx.fillStyle = ink.ink;
  ctx.lineWidth = (OUTLINE * weight) / k;
  if (face.mouthOpen > 0.15) {
    const h = 0.6 + face.mouthOpen * 2.1;
    ctx.beginPath();
    ctx.moveTo(x - w, y - sm * 0.3);
    ctx.quadraticCurveTo(x, y + curve * 0.4 - 0.2, x + w, y + sm * 0.3);
    ctx.quadraticCurveTo(x + w * 0.2, y + h + Math.max(0, curve) * 0.5, x - w * 0.2, y + h * 0.9);
    ctx.closePath();
    ctx.fill();
    // tongue
    ctx.fillStyle = ink.blush;
    ctx.beginPath();
    ctx.ellipse(x + 0.1, y + h * 0.72, w * 0.5, h * 0.28, 0, 0, TAU);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(x - w, y - curve * 0.35 - sm * 0.6);
    ctx.quadraticCurveTo(x, y + curve * 0.9, x + w, y - curve * 0.35 + sm * 0.6);
    ctx.stroke();
  }
  ctx.restore();
}

/** Hanging from a hook: the silk thread runs from the punched hole straight up (screen up) to a brass knot. */
function drawHook(ctx: CanvasRenderingContext2D, f: Frame, ink: Inks): void {
  const hole = ap(f.body, 0, HOLE_Y);
  const up: P = [-Math.sin(f.rot), -Math.cos(f.rot)];
  const k: P = [hole[0] + up[0] * HOOK_LEN, hole[1] + up[1] * HOOK_LEN];
  ctx.save();
  ctx.lineCap = 'round';
  for (const [dx, w, color] of [[-0.9, 1.8, ink.silkLo], [-0.9, 1.15, ink.silk], [0.9, 1.8, ink.silkLo], [0.9, 1.15, ink.silk]] as const) {
    ctx.beginPath();
    ctx.moveTo(hole[0] + dx, hole[1]);
    ctx.quadraticCurveTo(hole[0] + dx * 1.6 + up[0] * HOOK_LEN * 0.5, hole[1] + up[1] * HOOK_LEN * 0.5, k[0], k[1]);
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  // the brass knot where the loop is tied
  ctx.beginPath();
  ctx.arc(k[0], k[1], 1.7, 0, TAU);
  ctx.fillStyle = ink.brass;
  ctx.fill();
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = ink.brassLo;
  ctx.stroke();
  ctx.restore();
}

/** A paper-strip arm: one constant-width strip with a rounded elbow and a rounded end. */
function drawArm(ctx: CanvasRenderingContext2D, sh: P, angle: number, elbow: number, side: -1 | 1, ink: Inks, far: boolean): void {
  // side: outward direction on screen (-1 left, 1 right)
  const dir = (a: number): P => [side * Math.sin(a), Math.cos(a)];
  const d1 = dir(angle);
  const e: P = [sh[0] + d1[0] * ARM_A, sh[1] + d1[1] * ARM_A];
  const d2 = dir(angle + elbow);
  const w: P = [e[0] + d2[0] * ARM_B, e[1] + d2[1] * ARM_B];
  // The elbow is a fillet, never tighter than the strip itself: every pose gets the same strip width,
  // with no pinch on the inside of a sharp bend and no bulge on the outside
  const turn = Math.min(Math.abs(elbow), 2.6);
  const tan = Math.tan(turn / 2);
  const radius = tan > 1e-3 ? Math.min(ELBOW_R, (Math.min(ARM_A, ARM_B) * 0.85) / tan) : 0;
  const strip = (width: number, color: string, hand: number): void => {
    ctx.beginPath();
    ctx.moveTo(sh[0], sh[1]);
    if (radius > 0.05) ctx.arcTo(e[0], e[1], w[0], w[1], radius);
    else ctx.lineTo(e[0], e[1]);
    ctx.lineTo(w[0], w[1]);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w[0], w[1], hand, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = OUTLINE * weight;
  strip(ARM_W + line * 2, ink.line, HAND_R + line);
  strip(ARM_W, far ? ink.paperFar : ink.paper, HAND_R);
  ctx.restore();
}

function drawTassel(ctx: CanvasRenderingContext2D, nodes: ReadonlyArray<{ readonly x: number; readonly y: number }>, scale: number, ink: Inks, f: Frame): void {
  if (nodes.length < 3 || f.rig.curl > 0.5 || f.rig.hook > 0.5) return;
  const s = scale;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // cord: smooth curve through the nodes, two tones
  const trace = (): void => {
    ctx.beginPath();
    const n0 = nodes[0];
    if (!n0) return;
    ctx.moveTo(n0.x, n0.y);
    for (let i = 1; i < nodes.length - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      if (!a || !b) continue;
      ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
    const last = nodes[nodes.length - 1];
    if (last) ctx.lineTo(last.x, last.y);
  };
  trace();
  ctx.lineWidth = 1.8 * s;
  ctx.strokeStyle = ink.silkLo;
  ctx.stroke();
  trace();
  ctx.lineWidth = 1.15 * s;
  ctx.strokeStyle = ink.silk;
  ctx.stroke();

  const end = nodes[nodes.length - 1];
  const prev = nodes[nodes.length - 2];
  if (!end || !prev) {
    ctx.restore();
    return;
  }
  const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
  // fringe: a fan of silk threads hanging from a brass cap
  const len = 8.5 * s;
  for (let i = -4; i <= 4; i++) {
    const a = ang + i * 0.055;
    const l = len * (1 - Math.abs(i) * 0.035);
    ctx.beginPath();
    ctx.moveTo(end.x + Math.cos(ang) * 1.5 * s, end.y + Math.sin(ang) * 1.5 * s);
    ctx.quadraticCurveTo(end.x + Math.cos(ang) * l * 0.6 + Math.cos(a) * 0.4 * s, end.y + Math.sin(ang) * l * 0.6, end.x + Math.cos(a) * l, end.y + Math.sin(a) * l);
    ctx.lineWidth = (Math.abs(i) % 2 === 0 ? 0.75 : 0.6) * s;
    ctx.strokeStyle = Math.abs(i) === 4 ? ink.silkLo : i % 3 === 0 ? ink.silkHi : ink.silk;
    ctx.stroke();
  }
  // brass cap and bead
  ctx.save();
  ctx.translate(end.x, end.y);
  ctx.rotate(ang);
  const g = ctx.createLinearGradient(0, -1.4 * s, 0, 1.4 * s);
  g.addColorStop(0, ink.brassHi);
  g.addColorStop(0.5, ink.brass);
  g.addColorStop(1, ink.brassLo);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(-0.4 * s, 0, 1.55 * s, 1.35 * s, 0, 0, TAU);
  ctx.fill();
  ctx.fillRect(0.6 * s, -1.2 * s, 1.6 * s, 2.4 * s);
  ctx.restore();
  ctx.restore();
}

/** Curl-sleep: rolled up like a scroll, face peeking from the outer turn. */
function drawCurl(ctx: CanvasRenderingContext2D, s: VectorDrawState, f: Frame): void {
  const ink = inks(s);
  const breath = f.rig.sy;
  const r = 7.2 * breath;
  const len = 30;
  const cy = -r;
  ctx.save();
  // the roll: a cylinder seen from the side, with a spiral end
  const g = ctx.createLinearGradient(0, cy - r, 0, cy + r);
  g.addColorStop(0, ink.paperHi);
  g.addColorStop(0.6, ink.paper);
  g.addColorStop(1, ink.paperLo);
  ctx.fillStyle = g;
  ctx.strokeStyle = ink.line;
  ctx.lineWidth = OUTLINE * weight;
  ctx.beginPath();
  ctx.moveTo(-len / 2, cy - r);
  ctx.lineTo(len / 2, cy - r);
  ctx.arc(len / 2, cy, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-len / 2, cy + r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // the loose end lying on the floor, swallow-tail out
  ctx.fillStyle = ink.paperLo;
  ctx.beginPath();
  ctx.moveTo(-len / 2, -0.6);
  ctx.lineTo(-len / 2 - 9, -0.6);
  ctx.lineTo(-len / 2 - 6.5, -2.2);
  ctx.lineTo(-len / 2 - 9, -3.6);
  ctx.lineTo(-len / 2, -3.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // spiral end cap
  ctx.fillStyle = ink.back;
  ctx.beginPath();
  ctx.ellipse(-len / 2, cy, r * 0.42, r, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 0.7 * fw;
  ctx.strokeStyle = ink.lineSoft;
  ctx.beginPath();
  for (let i = 0; i <= 30; i++) {
    const a = (i / 30) * TAU * 2.2;
    const rr = (1 - i / 30) * 0.85;
    const px = -len / 2 + Math.cos(a) * r * 0.42 * rr;
    const py = cy + Math.sin(a) * r * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // sleeping face on the roll
  ctx.strokeStyle = ink.ink;
  ctx.lineWidth = fw;
  const fx = 5;
  for (const x of [fx - 3.4, fx + 3.4]) {
    ctx.beginPath();
    ctx.moveTo(x - 1.7, cy - 0.4);
    ctx.quadraticCurveTo(x, cy + 1.3, x + 1.7, cy - 0.4);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.5;
  const bg = ctx.createRadialGradient(fx + 7, cy + 2.6, 0, fx + 7, cy + 2.6, 3);
  bg.addColorStop(0, ink.blush);
  bg.addColorStop(1, 'rgba(255,170,160,0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(fx + 7, cy + 2.6, 3, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  // tassel peeking from the end of the roll
  ctx.strokeStyle = ink.silk;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(len / 2 + r - 1, cy - 2);
  ctx.quadraticCurveTo(len / 2 + r + 5, cy - 1, len / 2 + r + 6, -1.2);
  ctx.stroke();
  ctx.restore();
}
