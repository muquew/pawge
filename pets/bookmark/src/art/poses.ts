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
/** Asleep in a card: slipped in deeper, only the top half and the clip show. */
const SLEEP_IN_CARD_DY = 45;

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
  /** Turned toward where it faces, 0 = as the gaze solver says, 1 = nearly edge-on (in profile against a wall). */
  side: number;
  /** Arms' drawn length, 1 = full; shorter when one points at the viewer (a forearm propping the chin). */
  nLen: number;
  fLen: number;
  /** Arms: shoulder angle from hanging (0) out and up (pi = overhead); elbow adds to it. Near = trailing side. */
  nA: number;
  nE: number;
  fA: number;
  fE: number;
  /** The far arm's root slides down the tag's edge from the shoulder toward the hip, 0..1: a forearm propping the
   *  chin with its elbow at the waist (a cut-out arm has no elbow of its own to bend). */
  fDrop: number;
  /** The same for the near arm: a hand reaching down to the line it sits on. */
  nDrop: number;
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
  /** The paper clip on its head tips over (radians, + toward the front): perks up when curious, droops when sad. */
  clip: number;
}

type RigKey = keyof Rig;
export const RIG_KEYS: ReadonlyArray<RigKey> = [
  'dx', 'dy', 'rot', 'sx', 'sy', 'fold', 'bow', 'bend', 'back', 'side', 'nLen', 'fLen',
  'nA', 'nE', 'fA', 'fE', 'fDrop', 'nDrop', 'nFx', 'nFy', 'fFx', 'fFy', 'curl', 'tuck', 'cover', 'look', 'hook', 'clip',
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
  side: 0,
  nLen: 1,
  fLen: 1,
  nA: 0.2,
  nE: 0.15,
  fA: 0.2,
  fE: 0.15,
  fDrop: 0,
  nDrop: 0,
  nFx: 0,
  nFy: 0,
  fFx: 0,
  fFy: 0,
  curl: 0,
  tuck: 0,
  cover: 0,
  look: 0,
  hook: 0,
  clip: 0,
};

const R = (o: Partial<Rig>): Rig => ({ ...REST, ...o });

/** The arm key that draws a straight arm this far out from hanging (cutout.ts armAngle, the other way round). */
const hanging = (out: number): number => (out - 0.45) / (1 - 0.45 / Math.PI);

/**
 * Lying on its side: turned a quarter about the feet, then slid back along its length and lifted by half its
 * width so it rests on the page; the feet follow the body.
 */
/**
 * How far the paper curls up from the feet when it sleeps with no card nearby. The lying figure is a side view with
 * real thickness, so past about a third of a curl the legs crumple instead of rolling: it lifts its end like a
 * sheet of paper and rocks on it, no further.
 */
const CURL_MAX = 0.34;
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

// ———————————————— idle fidgets ————————————————

/** A fidget's weight over its run: in quickly, hold, out softly. */
function envelope(u: number): number {
  return smooth(u / 0.22) * (1 - smooth((u - 0.78) / 0.22));
}

/** Stable pseudo-random 0..1 for the n-th fidget, so a sheet and a test see the same sequence. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type Fidget = 'smooth' | 'clip' | 'lookDown' | 'flick';
const FIDGET_ORDER: ReadonlyArray<Fidget> = ['smooth', 'clip', 'lookDown', 'flick'];
const FIDGET_SEC = 1.5;
const FIDGET_FIRST = 4.5;

/** Which fidget is playing `age` seconds into idle: the first after 4.5 s, then one every 6-10 s. */
export function fidgetAt(age: number): { readonly kind: Fidget; readonly u: number } | null {
  let t = FIDGET_FIRST;
  for (let n = 0; n < 400 && t <= age; n++) {
    if (age < t + FIDGET_SEC) return { kind: FIDGET_ORDER[Math.floor(hash(n) * 4) % 4] ?? 'smooth', u: (age - t) / FIDGET_SEC };
    t += FIDGET_SEC + 6 + 4 * hash(n + 0.5);
  }
  return null;
}

/** The fidgets, as full rigs the idle blends toward. */
const FIDGETS: Readonly<Record<Fidget, (u: number, base: Rig) => Rig>> = {
  // smooth the crease: both hands come to the waist and run down the fold, eyes on the job
  smooth: (u, b) => {
    const sweep = Math.sin(clamp((u - 0.15) / 0.7, 0, 1) * Math.PI * 2);
    return { ...b, bow: 0.16, look: 0.8, nA: -0.95 + 0.25 * sweep, nE: -0.55, fA: -0.85 - 0.25 * sweep, fE: -0.6, rot: -0.02, bend: 0.04, dx: 0 };
  },
  // straighten the clip: reach up, give it two tugs; the clip wobbles and settles
  clip: (u, b) => {
    const tug = u > 0.3 && u < 0.75 ? Math.sin((u - 0.3) * 4 * TAU) : 0;
    return { ...b, fA: 2.85, fE: 1.15 + 0.15 * tug, nA: 0.3, sy: 1.04, bow: -0.14, look: -0.6, clip: 0.28 * tug + 0.2 * (1 - smooth(u / 0.3)), rot: -0.07, dx: -0.6 };
  },
  // glance down at the words under its feet, hands clasped behind
  lookDown: (_u, b) => ({ ...b, bow: 0.34, look: 1, rot: 0.06, dx: 0.6, nA: 0.55, nE: -0.4, fA: 0.6, fE: -0.45, bend: 0.03 }),
  // flick the ribbon: a quick swing of the hips out and back that whips the tail
  flick: (u, b) => {
    const k = Math.sin(clamp(u / 0.55, 0, 1) * Math.PI * 2) * (1 - smooth((u - 0.55) / 0.3));
    return { ...b, dx: b.dx + 3.6 * k, rot: b.rot - 0.12 * k, bend: b.bend + 0.16 * k, fA: 0.7, fE: -1.6 };
  },
};

// ———————————————— expressions in the body ————————————————

/**
 * What each expression does to the body, on top of the pose. Arm values replace the pose's arms; offsets add;
 * sx / sy multiply. "full" poses (standing about) take all of it, "light" ones (walking, sitting, reading) only the
 * card's lean, clip and squash; skill and action poses keep their own body.
 */
const MOOD_FULL: ReadonlySet<string> = new Set(['idle', 'look']);
const MOOD_LIGHT: ReadonlySet<string> = new Set(['walk', 'run', 'sit', 'read', 'lie', 'peek']);
const ARMS: ReadonlyArray<RigKey> = ['nA', 'nE', 'fA', 'fE'];
const ADDS: ReadonlyArray<RigKey> = ['dx', 'dy', 'rot', 'bend', 'bow', 'clip', 'look', 'nFx', 'nFy', 'fFx', 'fFy'];
const LIGHT: ReadonlySet<RigKey> = new Set(['bow', 'clip', 'look', 'sx', 'sy']);

const MOODS: Readonly<Record<string, (t: number, since: number) => Partial<Rig>>> = {
  // a happy little bounce that keeps the ribbon swinging
  happy: (t) => ({ dy: -1.8 * Math.abs(Math.sin(t * TAU * 1.3)), bend: 0.05 * Math.sin(t * TAU * 1.3), clip: 0.08 * Math.sin(t * TAU * 1.3) }),
  // laughing behind a hand, the paper shaking
  joy: (t) => ({ nA: -2.2, nE: -0.85, fA: 0.85, fE: -1.9, bend: 0.035 * Math.sin(t * TAU * 7), bow: 0.1, dy: -0.8 * Math.abs(Math.sin(t * TAU * 3.5)) }),
  // head tilted, clip perked up
  curious: () => ({ rot: 0.08, bend: 0.12, bow: 0.05, clip: -0.32 }),
  // leaning in at the crease
  focused: () => ({ bow: 0.2, look: 0.3 }),
  // pulled straight, clip springs and wobbles
  surprised: (_t, since) => ({ sy: 1.06, sx: 0.96, nA: 0.75, fA: 0.8, nE: 0.5, fE: 0.5, dy: -1.2 * Math.exp(-since * 5), clip: 0.55 * Math.exp(-since * 3.5) * Math.cos(since * 26) }),
  // hands together low in front, edges turned in, toes pointing in
  shy: () => ({ nA: -0.35, nE: -0.25, fA: -0.3, fE: -0.3, bend: 0.08, bow: 0.12, rot: 0.04, nFx: 1.6, fFx: -1.4 }),
  // drooping forward at the fold, clip askew
  sleepy: (t) => ({ bow: 0.24, sy: 0.97, clip: 0.32, nA: 0.08, fA: 0.1, nE: 0.05, fE: 0.05, rot: 0.025 * Math.sin(t * TAU * 0.3) }),
  // arms folded, leaning back, tapping a foot
  annoyed: (t) => ({ nA: -0.75, nE: -0.6, fA: -0.7, fE: -0.65, bow: -0.08, rot: -0.03, fFy: -1.8 * Math.max(0, Math.sin(t * TAU * 2.4)) }),
  // the whole sheet goes soft
  sad: () => ({ sy: 0.94, sx: 1.03, bow: 0.18, nA: 0.04, fA: 0.04, nE: 0.02, fE: 0.02, clip: 0.3, rot: 0.02 }),
  dizzy: (t) => ({ rot: 0.09 * Math.sin(t * TAU * 0.9), bend: -0.07 * Math.sin(t * TAU * 0.9 + 0.6) }),
  // hugging itself, swaying
  love: (t) => ({ nA: -1.3, nE: -1.15, fA: -1.2, fE: -1.1, bend: 0.05 + 0.04 * Math.sin(t * TAU * 0.8), bow: 0.06 }),
  // chest out, arms swept back
  'x-proud': () => ({ nA: 0.75, nE: 0.1, fA: 0.7, fE: 0.1, bow: -0.18, sy: 1.04, rot: -0.03 }),
  'x-squint': () => ({ bow: 0.26, dx: 1.2, look: 0.4 }),
};

/** Lays the expressions (weighted, as the face cross-fades) onto a pose's rig. */
export function moodRig(rig: Rig, pose: string, weights: ReadonlyMap<string, number>, t: number, since: number): Rig {
  const full = MOOD_FULL.has(pose);
  if (!full && !MOOD_LIGHT.has(pose)) return rig;
  const out = { ...rig };
  for (const [name, w] of weights) {
    const fn = MOODS[name];
    if (!fn || w < 0.02) continue;
    const m = fn(t, since);
    for (const k of Object.keys(m) as RigKey[]) {
      const v = m[k];
      if (v === undefined || (!full && !LIGHT.has(k))) continue;
      if (k === 'sx' || k === 'sy') out[k] *= 1 + (v - 1) * w;
      else if (ARMS.includes(k)) out[k] = lerp(out[k], v, w);
      else if (ADDS.includes(k)) out[k] += v * w;
    }
  }
  return out;
}

const POSES: Readonly<Record<string, PoseDef>> = {
  idle: {
    cycle: 3.2,
    loop: true,
    // Contrapposto: weight on the near foot, hip pushed out, the top of the card leaning back the other way;
    // the free foot steps out on its toe. It breathes, and every 6-10 s does one small thing (see FIDGETS)
    rig: ({ ph, age }) => {
      const base = R({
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
      });
      const f = fidgetAt(age);
      return f ? blendRig(base, FIDGETS[f.kind](f.u, base), envelope(f.u)) : base;
    },
  },
  walk: {
    cycle: 0.8,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.4 }],
    rig: ({ ph }) => {
      // A real stride: the feet reach well apart (paper legs can't bend, so the step is in the spread), the card
      // leans into the step, rises over the passing foot and sways at the waist. The arms are cut-outs on the
      // card's edges, so a swing turns them out to the side: kept small and loose they read as a stroll, past
      // about 45° they stick out like a scarecrow's
      const g = gait(ph, 9, 6, 3, 0.42, 0.14);
      return { ...g, bow: 0.12, bend: 0.12 * Math.sin(ph * TAU), dx: 1.2 * Math.sin(ph * TAU), nE: 0.12, fE: 0.12 };
    },
  },
  run: {
    cycle: 0.5,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.25 }],
    rig: ({ ph }) => {
      // Flat out: a long bounding stride with both feet off the page at the top, the card pitched well forward,
      // the arms pumping short and quick close to the body (a wide swing would flap them up like wings)
      const g = gait(ph, 12.5, 10, 5, 0.42, 0.26);
      return { ...g, nA: g.nA - 0.1, fA: g.fA - 0.1, nE: 0.25, fE: 0.25, bow: 0.22, dy: g.dy - 2.5 * Math.abs(Math.sin(ph * TAU)), sy: 1 + 0.05 * Math.abs(Math.cos(ph * TAU)) };
    },
  },
  jump: {
    cycle: 0.6,
    loop: false,
    // Springs off its fold: still folded for a beat as it leaves the page, then stretched out, the leading arm
    // reaching up for where it will land and the other swung back for balance (both straight up reads as a cheer)
    rig: ({ u }) => {
      const spring = 1 - smooth(u / 0.22);
      return R({ sy: 1.06 - 0.04 * u - 0.12 * spring, sx: 0.95 + 0.08 * spring, fold: 0.3 * spring, nA: 0.45 - 0.2 * spring, fA: 2.15 - 1.3 * spring, nE: 0.15, fE: 0.2, rot: 0.06 * (1 - spring), nFx: -2, nFy: -7 + 4 * spring, fFx: 3, fFy: -9 + 5 * spring, bow: -0.08 + 0.12 * spring, dy: -2 });
    },
  },
  fall: {
    cycle: 0.9,
    loop: true,
    // Falls like a sheet of paper: rocks side to side on the way down, arms out for balance, feet paddling
    rig: ({ ph }) => {
      const rock = Math.sin(ph * TAU);
      return R({ sy: 1.04, sx: 0.96, rot: 0.2 * rock, dx: 2.2 * rock, bend: -0.08 * Math.sin(ph * TAU - 0.6), nA: 2.1 - 0.35 * rock, fA: 2.2 + 0.35 * rock, nE: 0.5, fE: 0.5, nFx: -2 + wave(ph * 2), nFy: -3 + 1.5 * wave(ph * 2 + 0.25), fFx: 3 - wave(ph * 2), fFy: -4 + 1.5 * wave(ph * 2 + 0.75), dy: -1 });
    },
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
      // Hand over hand up the wall it faces, seen side-on: the card turns nearly edge-on to the wall and both
      // hands are on the wall side, the far one out past its own edge and the near one crossed in front (under the
      // face while it pulls, up beside the top of the head while it reaches). Arms out on both sides of a card facing the viewer read as waving, so neither ever points away from
      // the wall. The hands trade every half cycle, one reaching up past the head while the other pulls down to
      // the chest; at each reach the opposite knee comes up to step. The body rises once a cycle: bobbing twice a
      // cycle pumps the ribbon (a pendulum swinging at about half that rate) until it flings out wide, so the turn,
      // lean and bob stay small. The turn never changes, so every frame faces the same way
      const a = Math.cos(ph * TAU);
      const reachN = (1 + a) / 2;
      // the reaching hand swings up past the face quickly and spends the reach beside the top of the head, on the
      // wall side, never across the eyes
      const lift = smooth((reachN - 0.5) / 0.35);
      const up = Math.max(0, a);
      const dn = Math.max(0, -a);
      return R({
        side: 0.85,
        rot: 0.16 + 0.01 * a,
        bow: 0.1,
        bend: 0.02 * a,
        dy: -3 * (1 - a) / 2,
        nA: -1.2 - 0.9 * reachN - 1.45 * lift,
        nE: 0,
        nLen: 1 + 0.25 * up,
        fA: 1.2 + 1.65 * (1 - reachN),
        fE: 0,
        nFx: 2 + 3 * dn,
        nFy: -1 - 13 * dn,
        fFx: 3 + 3 * up,
        fFy: -1 - 13 * up,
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
    cycle: 2.4,
    loop: true,
    // Reading the line it sits on (it has no book of its own): sat down on the words like on a step, bowed over
    // them, eyes down, chin propped on the ribbon-side hand. A cut-out arm has no elbow, so that arm comes out low on
    // the tag's edge (fDrop, the elbow at the waist) and rises steeply to just under the mouth; the head leans over
    // onto it (bend). Stood up, the other arm had nowhere to go but out into the air (a standing figure can't reach
    // the line under its feet): sitting, it rests by its side with the hand on the line, and slides a little along it
    // with each pass
    rig: ({ ph: pass }) => {
      const run = pass < 0.8 ? pass / 0.8 : 1 - smooth((pass - 0.8) / 0.2);
      // the fingertip stays on the line: the farther out it reaches, the longer the arm
      const out = 0.35 + 0.52 * run;
      const lift = pass < 0.8 ? 0 : Math.sin(((pass - 0.8) / 0.2) * Math.PI) * 0.14;
      return R({ dy: 15.4, fold: 0.22, bow: 0.55, look: 1.7, rot: 0.04, bend: 0.22, fA: -2.1, fE: 0, fLen: 0.52, fDrop: 1, nA: hanging(out), nE: 0, nLen: 0.86 / Math.cos(out) - lift, nDrop: 0.75, nFx: 17, nFy: -0.5, fFx: 21, fFy: -0.8 });
    },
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
    // No card nearby: lies down, then curls up from the feet like a sheet of paper and rocks twice on its curve
    // before it settles (cutout.ts bends the lying figure; curl is how far, rot the rock)
    rig: ({ ph, age }) => {
      const t2 = age - 1.7;
      const rock = t2 > 0 ? 0.2 * Math.exp(-t2 / 1.0) * Math.sin((t2 * TAU) / 1.25) : 0;
      return R({ ...LYING, curl: CURL_MAX * smooth(age / 1.7), rot: rock, sy: 1 + 0.018 * wave(ph), nA: -1.2, nE: -0.6, fA: -0.5, fE: -0.9 });
    },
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
  'x-yawn': {
    cycle: 1.9,
    loop: false,
    // A big yawn behind one hand: stretches up tall and leans back, the other arm reaching up, clip knocked askew
    rig: ({ u }) => {
      const k = Math.sin(clamp(u, 0, 1) * Math.PI);
      const hand = smooth(u / 0.2) * (1 - smooth((u - 0.82) / 0.18));
      return R({ sy: 1 + 0.08 * k, sx: 1 - 0.05 * k, bow: -0.18 * k, rot: -0.06 * k, dy: -1.2 * k, nA: lerp(0.2, -1.75, hand), nE: lerp(0.15, -1.3, hand), fA: 0.3 + 2.35 * k, fE: 0.25, clip: 0.3 * k, fFy: -1.5 * k, fFx: 1.5 * k });
    },
  },
  'x-sleepInCard': {
    cycle: 4.2,
    loop: true,
    // Asleep the way a bookmark sleeps: slipped into the card up to the face, leaning on the edge, breathing slowly
    rig: ({ ph }) => R({ tuck: 1, dy: SLEEP_IN_CARD_DY + 0.6 * wave(ph), rot: 0.06, bend: 0.05 + 0.015 * wave(ph), bow: 0.06, sy: 1 + 0.02 * wave(ph), clip: 0.22, nA: 0.2, fA: 0.2 }),
  },
  'x-wake': {
    cycle: 1.7,
    loop: false,
    // Waking up out of a card: pops up out of the slot, stretches tall, gives its paper a shake and the clip
    // springs back upright
    rig: ({ u }) => {
      const t = u * 1.7;
      const pop = 1 - backOut(clamp(t / 0.32, 0, 1));
      const reach = Math.sin(clamp((t - 0.3) / 0.75, 0, 1) * Math.PI);
      const shake = t > 1.0 && t < 1.45 ? Math.sin((t - 1.0) * 44) * (1 - (t - 1.0) / 0.45) : 0;
      const settle = t > 1.0 ? Math.exp(-(t - 1.0) * 6) * Math.cos((t - 1.0) * 22) : 1;
      return R({
        // still in the slot until it has popped clear of the card's edge
        tuck: t < 0.34 ? 1 : 0,
        dy: SLEEP_IN_CARD_DY * pop - 2 * reach,
        sy: 1 + 0.1 * reach,
        sx: 1 - 0.06 * reach + 0.03 * shake,
        bow: -0.16 * reach,
        rot: 0.05 * shake,
        bend: 0.06 * shake,
        nA: 0.3 + 2.7 * reach,
        fA: 0.3 + 2.75 * reach,
        nE: 0.1 + 0.4 * Math.abs(shake),
        fE: 0.1 + 0.4 * Math.abs(shake),
        clip: 0.3 * settle,
      });
    },
  },
  'x-plane': {
    cycle: 0.6,
    loop: true,
    // Folded into a paper plane (cutout.ts draws it from the body texture); the rig only carries the fold-in pop
    rig: ({ age }) => R({ sy: 0.35 + 0.65 * backOut(age / 0.28), sx: 1.25 - 0.25 * backOut(age / 0.28) }),
  },
  'x-flip': {
    cycle: 1.15,
    loop: false,
    // Turns over like a page: crouch, spring up and somersault backwards about its middle, showing the printed
    // back half way round, and land with a squash
    rig: ({ u }) => {
      const crouch = smooth(u / 0.14) * (1 - smooth((u - 0.14) / 0.06));
      const a = clamp((u - 0.16) / 0.58, 0, 1);
      const air = Math.sin(a * Math.PI);
      const land = u > 0.74 ? 1 - backOut((u - 0.74) / 0.26) : 0;
      const theta = -TAU * smooth(a);
      // rotate about the middle of the card, 36 units up, while the lift carries it
      const c: [number, number] = [0, -36];
      const lift: [number, number] = [0, -24 * air];
      const cs = Math.cos(-theta);
      const sn = Math.sin(-theta);
      const qx = c[0] + lift[0];
      const qy = c[1] + lift[1];
      const ox = qx * cs - qy * sn - c[0];
      const oy = qx * sn + qy * cs - c[1];
      return R({
        rot: theta,
        dx: ox,
        dy: oy + 3 * crouch + 3 * land,
        nFx: ox,
        fFx: ox,
        nFy: oy,
        fFy: oy,
        back: Math.sin(a * Math.PI) > 0.5 ? 1 : 0,
        fold: 0.3 * crouch + 0.25 * land,
        sy: 1 - 0.08 * crouch - 0.14 * land,
        sx: 1 + 0.06 * crouch + 0.1 * land,
        // arms flung wide and up over the head, clear of the ribbon and the card's lower corner
        nA: 0.2 + 2.95 * air,
        fA: 0.2 + 2.3 * air,
        nE: 0.3 - 0.2 * air,
        fE: 0.3,
      });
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
