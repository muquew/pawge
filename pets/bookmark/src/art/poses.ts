/**
 * Bookmark Sprite: the pose library. Each pose is a function of time that sets a rig (rig.ts): how the card leans,
 * bends and folds, where hands and feet are. Lengths are sheet pixels (it stands 612 tall), y up, angles in degrees.
 *
 * How it moves: it is a sheet of paper with small, soft limbs. The card bends before it steps and swings on after it
 * stops; hands and feet land on real spots; every move has a wind-up and a settle, and at rest it is quiet.
 */
import type { ContactMarker } from '@pawge/contracts';
import type { ClipTiming, VectorDrawState } from '@pawge/kit-render-2d';
import { ACTION_POSES, CORE_POSES } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_POSES } from '../character.js';
import { solve } from './figure.js';
import { SHEET } from './plane.js';
import { blendRig, clamp, D2R, front, keys, lerp, REST, side, sm, TAU, type Rig, type RigKey } from './rig.js';

/** Sheet pixels per character pixel */
const PX = 612 / 72;
/** Stand-in-card: how far the sprite sinks into the card it is slipped into (to the shoulders). */
const STAND_IN_CARD = 36 * PX;
/** Asleep in a card: slipped in deeper, only the top half and the clip show. */
const SLEEP_IN_CARD = 41 * PX;
/** Ducking behind the card's edge: this much further down */
const DUCK = 9 * PX;
/** Right down behind an edge, paper clip and all */
const OUT_OF_SIGHT = 97 * PX;
/** Nothing but its eyes over the edge, its mouth still behind it */
const EYES_ONLY = STAND_IN_CARD + 12 * PX;
/** Coming up behind an edge, having a look round and hopping out ('x-peekUp'), seconds; the hop begins this far in */
export const HOP_OUT = 2.84;
export const PEEK_UP_SEC = 3.3;
/** Ground covered in one gait cycle (two steps), kit-motion's 0.6 of its height: what keeps a planted foot planted */
const GAIT = 0.6 * 612;
/** How far in front of its ground point the wall it climbs stands */
const WALL = 80;

const wave = (p: number): number => Math.sin(p * TAU);
const wrap = (p: number): number => p - Math.floor(p);
/** 0 → 1 → 0 over a..b, eased */
const bump = (t: number, a: number, b: number): number => Math.sin(clamp((t - a) / (b - a), 0, 1) * Math.PI);
/** In by `a` seconds, out again from `b` to `c` */
const hold = (t: number, a: number, b: number, c: number): number => sm(t / a) * (1 - sm((t - b) / (c - b)));
/** A knock that rings out: 1 at t = 0 */
const ring = (t: number, decay: number, hz: number): number => (t < 0 ? 0 : Math.exp(-t * decay) * Math.cos(t * hz * TAU));

interface PoseCtx {
  /** Clip time in seconds. */
  readonly t: number;
  /** Loop phase 0..1 (gait phase for gait clips). */
  readonly ph: number;
  /** One-shot progress 0..1. */
  readonly u: number;
  /** Seconds since the pose began. */
  readonly age: number;
  /** How many long rests in this pose there have been before this one: each starts with the next small thing on the list */
  readonly turn: number;
  /** Which side of it the pointer is, the way it faces: -1 behind .. 1 in front */
  readonly toPointer: number;
}

interface PoseDef {
  readonly cycle: number;
  readonly loop: boolean;
  readonly gait?: boolean;
  readonly markers?: ReadonlyArray<{ readonly marker: ContactMarker; readonly at: number }>;
  readonly rig: (k: PoseCtx) => Rig;
}

/** How a pose sits with what is laid over it. */
export interface PoseTraits {
  /** Seconds to blend in. Shorter than usual means at once, whatever it was doing */
  readonly blend?: number;
  /** Seconds it takes to get up out of it again (into a pose that is in no hurry) */
  readonly leave?: number;
  /** Seconds it lets that take at the most: it is off already, or has to be */
  readonly wait?: number;
  /** It begins out of sight: nothing it did before leads into it */
  readonly unseen?: boolean;
  /** How much the head and eyes follow the gaze, 0..1 */
  readonly look?: number;
  /** How much of its drawn S the ribbon keeps, 0..1 */
  readonly ribbon?: number;
}

export const POSE_TRAITS: Readonly<Record<string, PoseTraits>> = {
  walk: { look: 0.45, wait: 0.3 },
  run: { look: 0.25, ribbon: 0.8, blend: 0.14 },
  jump: { look: 0.5, blend: 0.1, ribbon: 0.7 },
  fall: { look: 0.6, ribbon: 0.6, wait: 0 },
  land: { blend: 0.06 },
  climb: { look: 0.3, ribbon: 0.7, blend: 0.14 },
  sit: { blend: 0.34, leave: 0.36 },
  read: { look: 0.15, blend: 0.4, leave: 0.38 },
  lie: { look: 0.7, blend: 0.4, leave: 0.4, ribbon: 0.7 },
  sleep: { look: 0, blend: 0.4, leave: 0.4, ribbon: 0.3 },
  'x-curlSleep': { look: 0, blend: 0.4, leave: 0.4, ribbon: 0.3 },
  'x-sleepInCard': { look: 0, blend: 0.7, leave: 0.55 },
  'x-standInCard': { blend: 0.55, leave: 0.5 },
  dragged: { look: 0.5, blend: 0.14 },
  thrown: { look: 0, blend: 0.1, ribbon: 0.4 },
  'x-flat': { look: 0, blend: 0.07, leave: 0.45, ribbon: 0.3 },
  dizzy: { look: 0 },
  coverEyes: { look: 0.2, wait: 0 },
  turnAway: { blend: 0.3 },
  'x-pageTurn': { blend: 0.1 },
  interrupted: { blend: 0.05 },
  stretch: { look: 0 },
  'x-yawn': { look: 0 },
  'x-wake': { look: 0.3, blend: 0.08 },
  'x-peekUp': { look: 0.5, blend: 0.01, unseen: true },
  'x-plane': { look: 0.3 },
  'x-flip': { look: 0, blend: 0.06, ribbon: 0.5 },
  'x-adjustClip': { look: 0.2 },
  'x-lead': { look: 0.3 },
  'x-tug': { look: 0.2, blend: 0.14 },
  'x-smooth': { look: 0.1, blend: 0.14 },
  'x-scan': { look: 0.1 },
  'x-peer': { look: 0.1 },
  'x-leaf': { look: 0, blend: 0.1, ribbon: 0.6 },
  'x-poked': { look: 0.3, blend: 0.05 },
  stomp: { blend: 0.08, look: 0.4 },
  kick: { blend: 0.1, look: 0.4 },
  press: { blend: 0.1, look: 0.4 },
  push: { look: 0.3 },
  pull: { look: 0.3 },
  grab: { blend: 0.08, look: 0.4 },
  toss: { blend: 0.1, look: 0.4 },
  catch: { blend: 0.12, look: 0.6 },
  cheer: { look: 0.3 },
};

// ———————————————— feet on the ground ————————————————

interface Step {
  readonly x: number;
  readonly y: number;
  readonly pitch: number;
}

/** A walking foot `q` of the way through its cycle from touching down: planted (moving back as the ground does), then a low quick swing. */
function strideFoot(q0: number, planted: number, lift: number): Step {
  const q = wrap(q0);
  const reach = (GAIT * planted) / 2;
  if (q < planted) {
    const u = q / planted;
    const off = sm((u - 0.7) / 0.3);
    return { x: lerp(reach, -reach, u), y: 15 * off, pitch: lerp(14, 0, sm(u / 0.16)) - 30 * off };
  }
  const u = (q - planted) / (1 - planted);
  return { x: lerp(-reach, reach, sm(u)), y: 15 * (1 - sm(u / 0.45)) + lift * Math.sin(Math.PI * Math.min(1, u * 1.04)), pitch: lerp(-30, 14, sm(u * 1.12)) };
}

/** A running foot: a short push, a kick up behind, then the knee drives through. */
function runFoot(q0: number): Step {
  const q = wrap(q0);
  const planted = 0.34;
  const reach = (GAIT * planted) / 2;
  if (q < planted) return { x: lerp(reach, -reach, q / planted), y: 18 * sm((q / planted - 0.6) / 0.4), pitch: lerp(6, 0, sm(q / 0.08)) - 38 * sm((q / planted - 0.55) / 0.45) };
  return {
    x: keys(q, [[planted, -reach], [0.5, -158, 'out'], [0.74, 6], [0.9, 118], [1, reach, 'lin']]),
    y: keys(q, [[planted, 18], [0.52, 112], [0.74, 92], [0.9, 40], [1, 0]]),
    pitch: keys(q, [[planted, -38], [0.52, -84], [0.74, -24], [0.92, 16], [1, 6]]),
  };
}

// ———————————————— idle fidgets ————————————————

/** Stable pseudo-random 0..1 for the n-th fidget, so a sheet and a test see the same sequence. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type Fidget = 'smooth' | 'clip' | 'lookDown' | 'flick' | 'rock' | 'around' | 'feet' | 'duck' | 'chin';
interface Small {
  readonly kind: Fidget;
  readonly sec: number;
}
/** The small things it does while it stands about, in turn, and how long each takes */
const FIDGETS: ReadonlyArray<Small> = [
  { kind: 'lookDown', sec: 2.2 },
  { kind: 'clip', sec: 2 },
  { kind: 'around', sec: 2.6 },
  { kind: 'rock', sec: 1.9 },
  { kind: 'smooth', sec: 1.9 },
  { kind: 'flick', sec: 1.3 },
];
/** ... while it sits on an edge */
const SITTING: ReadonlyArray<Small> = [
  { kind: 'around', sec: 2.6 },
  { kind: 'feet', sec: 2.6 },
  { kind: 'clip', sec: 2 },
];
/** ... and slipped into a card, its hands on the edge */
const IN_CARD: ReadonlyArray<Small> = [
  { kind: 'around', sec: 2.6 },
  { kind: 'duck', sec: 2.8 },
  { kind: 'chin', sec: 3.2 },
];
/** It has rested this long before the first of them (seconds) */
export const FIDGET_FIRST = 9;

/**
 * Which of them is playing `age` seconds into a rest: the first after 9 s, then one every 16-26 s. Few rests last long
 * enough for a second one, so each rest starts one further down the list (`turn`): the reader sees them all by and by.
 */
export function fidgetAt(age: number, turn = 0, list: ReadonlyArray<Small> = FIDGETS): { readonly kind: Fidget; readonly t: number; readonly sec: number } | null {
  let t = FIDGET_FIRST;
  for (let n = 0; n < 400 && t <= age; n++) {
    const f = list[(n + turn) % list.length];
    if (!f) return null;
    if (age < t + f.sec) return { kind: f.kind, t: age - t, sec: f.sec };
    t += f.sec + 16 + 10 * hash(n + 0.5);
  }
  return null;
}

function fidget(b: Rig, kind: Fidget, t: number, sec: number): Rig {
  const w = hold(t, 0.34, sec - 0.4, sec);
  switch (kind) {
    case 'lookDown':
      // reads the words under its feet for a moment, hands behind its back
      return blendRig(b, { ...b, upper: 46, bend: 3, hip: 107, faceY: -26, gx: 0.35 * wave(t * 0.45), gy: 0.95, nA: -26, nB: 22, fA: 26, fB: -22, nTop: 0, fTop: 0, clip: 10 }, w);
    case 'rock': {
      // up on its toes, back on its heels
      const r = Math.sin((t / sec) * TAU * 1.5);
      const up = Math.max(0, r) * w;
      const back = Math.max(0, -r) * w;
      return { ...b, hip: b.hip + 15 * up - 3 * back, nFy: 13 * up, fFy: 13 * up, nPitch: -24 * up + 24 * back, fPitch: -24 * up + 24 * back, bend: b.bend + 2 * r * w, nA: b.nA - 12 * up, fA: b.fA + 12 * up, gy: -0.25 * w, sy: b.sy * (1 + 0.012 * up) };
    }
    case 'clip': {
      // straightens its paper clip: feels for it, two tugs, lets go
      const on = hold(t, 0.4, sec - 0.55, sec - 0.15);
      const tug = t > 0.55 && t < 1.3 ? Math.sin((t - 0.55) * TAU * 2.7) : 0;
      const at = b.nPut > 0.5 && b.nOn < 0.5 ? on : 1;
      return { ...b, nPut: Math.max(on, b.nPut), nHx: lerp(b.nHx, CLIP_HAND.x, at), nHy: lerp(b.nHy, CLIP_HAND.y, at), nOn: at > 0.02 ? lerp(b.nOn, 1, at) : b.nOn, nEl: 1, nTop: 0, nThumb: 1, nFist: on > 0.8 ? 1 : 0, nLen: Math.max(b.nLen, 1 + 2.1 * on), bend: b.bend - 8 * on, upper: Math.max(b.upper, 30 * on), gx: -0.5 * on, gy: -0.95 * on, faceY: 7 * on, clip: 11 * tug + 16 * (1 - sm(t / 0.5)) * w, hip: b.hip + 3 * on };
    }
    case 'around': {
      // a look to one side, then to the other
      const l = keys(t, [[0.1, 0], [0.42, -1, 'out'], [1.1, -1], [1.45, 1], [2.1, 1], [2.45, 0]]);
      return { ...b, face: 0.62 * l, gx: 0.8 * l, bend: b.bend + 3 * l, lean: b.lean - 0.8 * l, hip: b.hip - 3 * Math.abs(l), clip: -5 * l };
    }
    case 'smooth': {
      // runs both hands down its front to flatten a crease
      const down = keys(t, [[0.3, 0], [0.8, 1], [0.95, 0, 'out'], [1.45, 1]]);
      return { ...b, nPut: w, fPut: w, nHx: -56, fHx: 56, nHy: lerp(205, 120, down), fHy: lerp(205, 120, down), nTop: 1, fTop: 1, nEl: -1, fEl: 1, upper: 20 * w, faceY: -16 * w, gy: 0.9 * w, nThumb: -1, fThumb: 1 };
    }
    case 'feet':
      // looks down at its feet (they swing both together: 'sit')
      return { ...b, upper: b.upper + 30 * w, faceY: b.faceY - 20 * w, gy: 0.95 * w, clip: b.clip + 6 * w };
    case 'duck': {
      // ducks down till only its eyes are over the edge, looks one way and the other, and comes up again
      const l = keys(t, [[0.5, 0], [0.8, -0.9], [1.35, -0.9], [1.65, 0.9], [2.2, 0.9], [2.5, 0]]);
      return { ...b, hip: b.hip - DUCK * w, gx: l, gy: -0.15 * w, face: 0.18 * l, clip: b.clip - 6 * w };
    }
    case 'chin':
      // rests its chin on the edge and nearly nods off
      return { ...b, hip: b.hip - 5 * PX * w, lean: b.lean + 3 * w, shut: 0.42 * w, gy: 0.3 * w, clip: b.clip + 6 * w };
    default: {
      // a flick of the hips that whips the ribbon
      const k = Math.sin(clamp(t / 0.62, 0, 1) * TAU) * (1 - sm((t - 0.5) / 0.3));
      return { ...b, x: b.x + 26 * k, lean: b.lean - 9 * k, bend: b.bend + 11 * k, nA: b.nA - 16 * Math.abs(k), fA: b.fA + 16 * Math.abs(k), gx: -0.5 * w };
    }
  }
}

// ———————————————— expressions in the body ————————————————

/**
 * What each expression does to the body, on top of the pose. "full" poses (standing about) take all of it, "light"
 * ones (walking, sitting, reading) only the card and the clip; skill and action poses keep their own body.
 */
const MOOD_FULL: ReadonlySet<string> = new Set(['idle', 'look']);
const MOOD_LIGHT: ReadonlySet<string> = new Set(['walk', 'run', 'sit', 'read', 'x-standInCard', 'peek']);
const LIGHT: ReadonlySet<RigKey> = new Set(['bend', 'upper', 'clip', 'faceY', 'sy', 'blush']);
/** Set outright instead of added to what the pose has */
const REPLACES: ReadonlySet<RigKey> = new Set(['nA', 'nB', 'fA', 'fB', 'nPut', 'nHx', 'nHy', 'nOn', 'nEl', 'fPut', 'fHx', 'fHy', 'fOn', 'fEl', 'nTop', 'fTop', 'nThumb', 'fThumb', 'nFist', 'fFist', 'nToe', 'fToe']);

const MOODS: Readonly<Record<string, (t: number, since: number) => Partial<Rig>>> = {
  // bounces at the knees now and then
  happy: (t) => {
    const b = Math.abs(Math.sin(t * TAU * 0.8)) * (wrap(t / 3.2) < 0.4 ? 1 : 0.15);
    return { hip: -5 + 9 * b, bend: 2 * Math.sin(t * TAU * 0.8), nA: -44 - 10 * b, nB: -66 - 14 * b, fA: 44 + 10 * b, fB: 66 + 14 * b };
  },
  // both fists up beside it, shaking with it
  joy: (t, since) => {
    const j = Math.sin(t * TAU * 2.3);
    const b = Math.abs(j) * Math.min(1, since * 4);
    return { nA: -66 - 8 * b, nB: -156 - 10 * j, fA: 66 + 8 * b, fB: 156 - 10 * j, nFist: 1, fFist: 1, bend: -3 + 2.4 * j, hip: -4 + 9 * b, upper: 6 };
  },
  // tips its head, clip perked up
  curious: () => ({ lean: 3, bend: 9, clip: -14, face: 0.18, hip: 2, fA: 30, fB: 74 }),
  // leaning in at the crease
  focused: () => ({ upper: 24, faceY: -8, gy: 0.25, nA: -30, nB: -18, fA: 30, fB: 18 }),
  // pulled straight, arms out; the clip springs
  surprised: (_t, since) => ({ sy: 1.03 + 0.05 * Math.exp(-since * 5), hip: 9 * Math.exp(-since * 6), nA: -62, nB: -98, fA: 62, fB: 98, clip: 24 * ring(since, 4, 4.2) }),
  // hands together in front, toes turned in
  shy: (t) => ({ nPut: 1, nHx: -30 + 4 * wave(t * 0.7), nHy: 116 + 5 * wave(t * 0.7), nOn: 1, nEl: -1, nTop: 1, nThumb: 0, fPut: 1, fHx: 30 + 4 * wave(t * 0.7), fHy: 116 - 5 * wave(t * 0.7), fOn: 1, fEl: 1, fTop: 1, fThumb: 0, bend: 5 + 2.4 * wave(t * 0.35), upper: 16, nToe: 1, fToe: -1, nFx: -4, fFx: 4, clip: 8 }),
  // drooping forward, clip slid to one side
  sleepy: (t) => ({ upper: 26 + 9 * wave(t * 0.22), bend: 3, hip: -6, faceY: -9, clip: 15, nA: -20, nB: -12, fA: 20, fB: 12 }),
  // arms stiff and fists shut, chin down, tapping a foot
  annoyed: (t) => {
    const tap = wrap(t / 1.7) < 0.55 ? Math.max(0, Math.sin(t * TAU * 2.4)) : 0;
    return { nA: -58, nB: -24, fA: 58, fB: 24, nFist: 1, fFist: 1, upper: 10, lean: 1, bend: 3, hip: 3, clip: -6, fPitch: 17 * tap };
  },
  // the whole sheet goes soft
  sad: (t) => ({ sy: 0.965, upper: 30 + 2 * wave(t * 0.25), bend: 6, hip: -9, faceY: -10, nA: -15, nB: -5, fA: 15, fB: 5, clip: 19 }),
  dizzy: (t) => ({ lean: 6 * wave(t * 0.8), bend: -7 * wave(t * 0.8 - 0.1), clip: 9 * wave(t * 0.8 - 0.3), nA: -50, nB: -64, fA: 50, fB: 64 }),
  // hands behind its back, swaying from foot to foot
  love: (t) => ({ nA: -34, nB: 14, fA: 34, fB: -14, hip: 3 + 4 * Math.abs(wave(t * 0.42)), lean: 2.4 * wave(t * 0.42), bend: 3 * wave(t * 0.42 - 0.08), clip: 5 * wave(t * 0.42 - 0.2) }),
  // chest out, hands on its hips
  'x-proud': () => ({ nPut: 1, nHx: -120, nHy: 104, nOn: 1, nEl: -1, nTop: 0, fPut: 1, fHx: 120, fHy: 104, fOn: 1, fEl: 1, fTop: 0, sy: 1.03, bend: -3, upper: -8, faceY: 7, clip: -6 }),
  'x-squint': () => ({ upper: 26, bend: 6, lean: 2, faceY: -6, gy: 0.2 }),
  // getting over it: arms hanging again, still a bit slumped
  'x-glum': () => ({ upper: 13, bend: 4, hip: -3, faceY: -5, clip: 6, nA: -22, nB: -10, fA: 22, fB: 10 }),
};

/** Lays the expressions (weighted, as the face cross-fades) onto a pose's rig. */
export function moodRig(rig: Rig, pose: string, weights: ReadonlyMap<string, number>, t: number, since: number): Rig {
  const full = MOOD_FULL.has(pose);
  if (!full && !MOOD_LIGHT.has(pose)) return rig;
  const out = { ...rig };
  for (const [name, w] of weights) {
    const fn = MOODS[name];
    // reading is drawn leaning in already
    if (!fn || w < 0.02 || (pose === 'read' && name === 'focused')) continue;
    const m = fn(t, since);
    for (const k of Object.keys(m) as RigKey[]) {
      const v = m[k];
      if (v === undefined || (!full && !LIGHT.has(k))) continue;
      // a hand's target only matters once the hand goes there: take it whole, so the hand travels straight to it
      if (REPLACES.has(k)) out[k] = /H[xy]$|On$|El$|Top$|Fist$|Thumb$/.test(k) ? (w > 0.3 ? v : out[k]) : lerp(out[k], v, w);
      else if (k === 'sy') out.sy *= 1 + (v - 1) * w;
      else out[k] += v * w * (full ? 1 : 0.5);
    }
  }
  // bowed over by the pose and the mood together it would fold its face under
  out.upper = Math.min(out.upper, Math.max(48, rig.upper));
  return out;
}

// ———————————————— the poses ————————————————


const POSES: Readonly<Record<string, PoseDef>> = {
  idle: {
    cycle: 3.2,
    loop: true,
    // Weight a little on one foot, breathing, swaying so slowly it only just shows; now and then it does one small thing
    rig: ({ ph, age, turn }) => {
      const b = wave(ph);
      const sway = wave(age / 7.4);
      const late = wave(ph - 0.12);
      const base = front({ x: -3 + 7 * sway, lean: 1.5 * sway, bend: 1.2 + 1.6 * wave(age / 7.4 - 0.12) - 0.7 * late, hip: 109 + 2.2 * b, sy: 1 + 0.014 * b, nA: -35 - 3 * late, nB: -42 - 5 * late, fA: 35 + 3 * late, fB: 43 + 5 * late, clip: 2.6 * wave(age / 7.4 - 0.2) + 0.8 * late });
      const f = fidgetAt(age, turn);
      return f ? fidget(base, f.kind, f.t, f.sec) : base;
    },
  },
  walk: {
    cycle: 0.8,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.4 }],
    // Side-on, a real stride with bending knees: down on the heel, up over the planted foot, off the toe. The card
    // rolls with it a beat late, and the arms hang loose from the shoulder with the forearms trailing
    rig: ({ ph }) => {
      const n = strideFoot(ph, 0.54, 34);
      const f = strideFoot(ph + 0.5, 0.54, 34);
      const s = Math.cos(ph * TAU);
      const l = Math.cos((ph - 0.09) * TAU);
      const twice = (d: number): number => Math.cos((ph - d) * 2 * TAU);
      return side({
        yaw: 0.93 + 0.05 * s,
        x: 4,
        hip: 103 + 7 * twice(0.29),
        lean: 4 + 1.1 * twice(0.04),
        bend: 1.5 + 2.6 * twice(0.12),
        sy: 1 + 0.014 * twice(0.31),
        clip: -3 * twice(0.2),
        nFx: n.x - 15, nFy: n.y, nPitch: n.pitch,
        fFx: f.x + 16, fFy: f.y, fPitch: f.pitch,
        nA: -4 - 34 * s, nB: 8 - 36 * l,
        fA: 12 + 34 * s, fB: 32 + 34 * l,
      });
    },
  },
  run: {
    cycle: 0.5,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0 }, { marker: 'footDown', at: 0.25 }],
    // Pitched forward, elbows bent and pumping, both feet off the page between steps
    rig: ({ ph }) => {
      const n = runFoot(ph);
      const f = runFoot(ph + 0.5);
      const s = Math.cos(ph * TAU);
      const half = wrap(ph * 2);
      const air = half > 0.68 ? Math.sin(((half - 0.68) / 0.32) * Math.PI) : 0;
      return side({
        yaw: 0.98, x: 6, lift: 26 * air, hip: 122 - 10 * Math.cos((half - 0.3) * TAU), lean: 13, bend: 5 + 2 * Math.cos((half - 0.2) * TAU), upper: 2, lower: -3, sy: 1 + 0.03 * air,
        nFx: n.x - 14, nFy: n.y, nPitch: n.pitch, fFx: f.x + 12, fFy: f.y, fPitch: f.pitch,
        nA: -14 - 54 * s, nB: 36 - 44 * s, fA: 10 + 50 * s, fB: 58 + 40 * s, nLen: 1.08, fLen: 1.12, nFist: 1, fFist: 1, clip: -9, faceY: 4,
      });
    },
  },
  jump: {
    cycle: 0.6,
    loop: false,
    // Unfolds from a crouch, then hangs stretched out: one arm reaching for where it will land, one leg trailing
    rig: ({ t }) => {
      const go = sm(t / 0.14);
      const tuck = sm((t - 0.24) / 0.3);
      return side({
        yaw: 0.86, hip: lerp(84, 112, go), sy: lerp(0.94, 1.07 - 0.05 * tuck, go), lean: lerp(12, 7, go), bend: lerp(8, -7 + 9 * tuck, go), upper: lerp(10, -6, go), lower: 8,
        nFx: lerp(-20, -92 + 34 * tuck, go), nFy: lerp(0, 24 + 40 * tuck, go), nPitch: -62 * go,
        fFx: lerp(26, 62, go), fFy: lerp(0, 74, go), fPitch: -10 * go,
        nA: lerp(-50, -46 - 14 * tuck, go), nB: lerp(-30, -58, go), fA: lerp(30, 118, go), fB: lerp(50, 142 - 12 * tuck, go), faceY: 9, gy: -0.3, clip: -8 * go,
      });
    },
  },
  fall: {
    cycle: 0.9,
    loop: true,
    // Rocks down like a sheet of paper, arms out to slow itself, feet paddling
    rig: ({ ph }) => {
      const r = wave(ph);
      const p = wave(ph * 2);
      return front({ yaw: 0.16, x: 14 * r, hip: 116, lean: 9 * r, bend: -8 * wave(ph - 0.14), sy: 1.03, nA: -112 + 16 * r, nB: -136 + 22 * wave(ph - 0.1), fA: 112 + 16 * r, fB: 136 + 22 * wave(ph - 0.1), nFx: -72 + 16 * p, nFy: 26 + 12 * wave(ph * 2 + 0.25), nPitch: -30, fFx: 60 + 16 * p, fFy: 34 - 12 * wave(ph * 2 + 0.25), fPitch: -26, gy: 0.6, faceY: -6, clip: -10 * r });
    },
  },
  land: {
    cycle: 0.38,
    loop: false,
    markers: [{ marker: 'landImpact', at: 0 }],
    // Down into the knees, arms flung out by the stop, up past straight and still
    rig: ({ t }) => {
      const hip = keys(t, [[0, 70], [0.07, 52, 'out'], [0.23, 121], [0.33, 108], [0.38, 111]]);
      const k = keys(t, [[0, 0.7], [0.07, 1, 'out'], [0.24, -0.12], [0.36, 0]]);
      return front({ yaw: 0.2, hip, sy: 1 - 0.09 * k, lower: 26 * k, upper: 20 * k, lean: 3 * k, nA: -36 - 44 * k, nB: -42 - 62 * k, fA: 36 + 44 * k, fB: 42 + 62 * k, nFx: -66 - 12 * k, fFx: 66 + 12 * k, clip: 16 * k, gy: 0.5 * k, faceY: -9 * k });
    },
  },
  climb: {
    cycle: 0.8,
    loop: true,
    gait: true,
    markers: [{ marker: 'footDown', at: 0.5 }],
    // Hand over hand up the wall in front of it, at arm's length so the limbs show: a hand and the other side's foot
    // hold while the body passes them, then reach on together
    rig: ({ ph }) => {
      // a hold stays where it is on the wall: what it slides down the figure is what the body climbs meanwhile
      const held = 0.46;
      const run = held * GAIT;
      const grip = (q0: number, top: number): { y: number; off: number } => {
        const q = wrap(q0);
        if (q < held) return { y: top - (run * q) / held, off: 0 };
        const u = (q - held) / (1 - held);
        return { y: top - run * (1 - sm(u)), off: Math.sin(u * Math.PI) };
      };
      const nh = grip(ph, 404);
      const fh = grip(ph + 0.5, 600);
      const nf = grip(ph + 0.54, 186);
      const ff = grip(ph + 0.04, 200);
      const s = Math.cos(ph * TAU);
      // drawn up long by the hand that has just reached, gathered in as it pulls
      const pull = Math.cos((ph - 0.06) * 2 * TAU);
      return side({
        yaw: 1, x: -104, hip: 140 - 7 * pull, lean: -3 + 4 * s, bend: 4 - 5 * s, upper: -6, lower: 4, sy: 1 + 0.035 * pull, nLen: 1.8, fLen: 1.8,
        nPut: 1, nOn: 0, nHx: WALL - 18 - 12 * nh.off, nHy: nh.y, nEl: -1, nThumb: 1, nFist: nh.off > 0.3 ? 0 : 1,
        fPut: 1, fOn: 0, fHx: WALL - 18 - 16 * fh.off, fHy: fh.y, fEl: -1, fThumb: 1, fFist: fh.off > 0.3 ? 0 : 1,
        nFx: WALL - 7 - 38 * nf.off, nFy: nf.y - 6, nPitch: 74 - 40 * nf.off, nKnee: 1,
        fFx: WALL - 7 - 38 * ff.off, fFy: ff.y - 6, fPitch: 74 - 40 * ff.off, fKnee: 1,
        faceY: 12, gy: -0.7, clip: 6 + 4 * s,
      });
    },
  },
  hang: {
    cycle: 2.4,
    loop: true,
    // Clipped to the edge by its own paper clip: the sheet swings under it, limbs limp and a beat behind
    rig: ({ ph }) => hung([-14, 548], 2 + 9 * wave(ph), 13 * wave(ph - 0.2), { yaw: 0.14, sy: 1.06, bend: -7 * wave(ph - 0.12), faceY: -6 }),
  },
  sit: {
    cycle: 3.4,
    loop: true,
    // On the edge of the line with its feet over it, a hand on the edge either side; the feet swing in turn, barely
    rig: ({ ph, age, turn }) => {
      const b = wave(ph);
      const f = fidgetAt(age, turn, SITTING);
      // both feet out together, twice, while it watches them
      const both = f?.kind === 'feet' ? hold(f.t, 0.34, f.sec - 0.4, f.sec) : 0;
      const out = f && both > 0 ? 0.5 - 0.5 * Math.cos(clamp((f.t - 0.4) / (f.sec - 0.8), 0, 1) * 2 * TAU) : 0;
      const kick = (o: number): number => lerp((0.5 + 0.5 * wave(age / 1.7 + o)) * (0.16 + 0.84 * sm((wrap(age / 13.6) - 0.1) / 0.1) * (1 - sm((wrap(age / 13.6) - 0.5) / 0.1))), 1.15 * out, both);
      const base = seated(kick(0), kick(0.5), { bend: 1.4 + 0.7 * b, lean: -1, sy: 1 + 0.007 * b, ...ON_EDGE });
      return f ? fidget(base, f.kind, f.t, f.sec) : base;
    },
  },
  lie: {
    cycle: 3.6,
    loop: true,
    // On its front along the line, head up on its hands, the feet kicking behind it in turn
    rig: ({ ph, age }) => {
      const b = wave(ph);
      const kick = (o: number): number => 0.5 + 0.5 * wave(age / 1.5 + o);
      const n = kick(0);
      const f = kick(0.5);
      return side({
        yaw: 0.72, x: -205, hip: 96, lean: 88, bend: -64 + 1.5 * b, lower: 0, upper: -6, sy: 1 + 0.008 * b,
        nPut: 1, nOn: 0, nHx: 150, nHy: 18, nEl: -1, nLen: 1.3, nThumb: 1, nFist: 1, fPut: 1, fOn: 0, fHx: 206, fHy: 20, fEl: -1, fThumb: 1, fFist: 1,
        nFx: -330 + 60 * n, nFy: 40 + 120 * n, nPitch: -80 - 50 * n, nKnee: 1, fFx: -330 + 60 * f, fFy: 40 + 120 * f, fPitch: -80 - 50 * f, fKnee: 1,
        face: -0.2, faceY: 6, gy: -0.1, clip: 8,
      });
    },
  },
  sleep: {
    cycle: 4,
    loop: true,
    rig: ({ ph }) => dozing(ph, 0.8),
  },
  dragged: {
    cycle: 0.7,
    loop: true,
    // Picked up by its clip: a moment's fright, legs running on the spot, then it gives in and dangles, pulled long
    rig: ({ ph, age }) => {
      const fright = 1 - sm((age - 0.7) / 0.6);
      const p = wave(ph);
      const at = [-30, 640] as const;
      const limp = hung(at, 4 + 8 * wave(age / 1.7), 13 * wave(age / 1.7 - 0.2), { yaw: 0.2, sy: 1.09, bend: -7 * wave(age / 1.7 - 0.12), upper: -4, faceY: 2 });
      const run = hung(at, 8 + 7 * p, 0, { yaw: 0.2, sy: 1.09, bend: -8 * wave(ph - 0.12), upper: -8, faceY: 6 });
      const kick = wave(ph + 0.25);
      return blendRig(limp, { ...run, nA: -112 + 24 * p, nB: -142 + 40 * p, fA: 112 + 24 * p, fB: 142 + 40 * p, nFx: run.nFx - 36 + 50 * p, nFy: run.nFy + 40 + 36 * kick, fFx: run.fFx + 36 + 50 * p, fFy: run.fFy + 40 - 36 * kick, nPitch: -30, fPitch: -30, clip: run.clip + 8 * p }, fright);
    },
  },
  thrown: {
    cycle: 0.5,
    loop: true,
    // Tumbling head over heels, all arms and legs
    rig: ({ ph }) => {
      const p = wave(ph);
      const q = wave(ph + 0.25);
      return front({ yaw: 0.3, spin: 360 * ph, hip: 118, bend: 9 * q, lean: 3 * p, sy: 1, nA: -104 + 26 * p, nB: -136 + 44 * q, fA: 104 + 26 * p, fB: 136 + 44 * q, nLen: 1.08, fLen: 1.08, nFx: -118 + 40 * q, nFy: 26 + 26 * p, nPitch: -24, fFx: 118 + 40 * q, fFy: 26 - 26 * p, fPitch: -24, faceY: 4 });
    },
  },
  // Come down flat on its front: one bounce, arms and legs where they fell, the clip still ringing
  'x-flat': {
    cycle: 1,
    loop: false,
    rig: ({ t }) => {
      const up = keys(t, [[0, 26], [0.07, 0, 'out'], [0.17, 20], [0.28, 0, 'out'], [1, 0]]);
      const ring = Math.exp(-4 * t);
      return side({
        yaw: 0.72, x: -190, hip: 74 + up, lean: 90, bend: 3 * ring * wave(t * 5), lower: 0, upper: 0, sy: 1 - 0.05 * ring,
        nPut: 1, nOn: 0, nHx: 262, nHy: 12 + up * 0.6, nEl: -1, nLen: 1.3, fPut: 1, fOn: 0, fHx: 226, fHy: 16 + up * 0.4, fEl: -1, fLen: 1.2,
        nFx: -330, nFy: 16 + up, nPitch: -86, nKnee: 1, fFx: -318, fFy: 26 + up, fPitch: -86, fKnee: 1,
        face: -0.2, faceY: 4, clip: 26 * ring * wave(t * 6),
      });
    },
  },
  dizzy: {
    cycle: 1.1,
    loop: true,
    // Its top goes round in circles over feet that keep having to catch it
    rig: ({ ph }) => {
      const a = wave(ph);
      const b = wave(ph - 0.25);
      return front({ yaw: 0.12, x: 10 * a, hip: 104 + 4 * b, lean: 8 * a, bend: -6 * wave(ph - 0.12), upper: 10 + 9 * b, nA: -54 + 14 * b, nB: -70 + 26 * b, fA: 54 + 14 * b, fB: 70 + 26 * b, nFx: -64 - 10 * Math.max(0, -a), nFy: 12 * Math.max(0, b), fFx: 64 + 10 * Math.max(0, a), fFy: 12 * Math.max(0, -b), clip: 12 * wave(ph - 0.3) });
    },
  },
  peek: {
    cycle: 2.6,
    loop: true,
    // Leans round the edge on one foot, a hand on it, the other foot out behind for balance
    rig: ({ ph }) => {
      const b = wave(ph);
      return front({ yaw: 0.34, x: 8, hip: 112, lean: 9 + 1.2 * b, bend: 13 + 1.6 * b, face: 0.28, gx: 0.6, nA: -44, nB: -70 - 4 * b, fA: 74, fB: 118, nFx: -112, nFy: 30 + 3 * b, nPitch: -34, fFx: 40, clip: -8 });
    },
  },
  coverEyes: {
    cycle: 3.4,
    loop: true,
    // Both hands over its eyes, and they stay there: it is what it does while you type a password. Once a round it
    // squeezes them tighter
    rig: ({ ph }) => {
      const s = bump(ph, 0.5, 0.75);
      return front({ yaw: 0, hip: 104 - 4 * s, upper: 10 + 6 * s, bend: 2 * wave(ph), hands: 1.7, nPut: 1, nHx: -70 + 8 * s, nHy: 326, nEl: -1, nTop: 1, nThumb: 0, fPut: 1, fHx: 70 - 8 * s, fHy: 326, fEl: 1, fTop: 1, fThumb: 0, nLen: 1.4, fLen: 1.4, nFx: -56, fFx: 56, nToe: 0.4, fToe: -0.4, shut: 1, clip: 6 + 6 * s });
    },
  },
  turnAway: {
    cycle: 2.4,
    loop: true,
    // Its back to you, arms folded in front so only the elbows show, a foot tapping; every so often a huff
    rig: ({ ph, age }) => {
      const k = sm((age - 0.12) / 0.3);
      const tap = Math.max(0, Math.sin(age * TAU * 2.2)) * (wrap(age / 3.2) < 0.5 ? 1 : 0) * k;
      const huff = bump(wrap(age / 3.2), 0.62, 0.86);
      return front({ yaw: 2 * sm(age / 0.4), hip: 110 + 1.2 * wave(ph) + 5 * huff, sy: 1 + 0.025 * huff, lean: -1.5, bend: -2 - 3 * huff + 1.4 * wave(ph * 0.5), upper: -4, nA: lerp(-24, -58, k), nB: lerp(-14, 44, k), fA: lerp(24, 58, k), fB: lerp(14, -44, k), nLen: 1.2, fLen: 1.2, fPitch: 18 * tap, clip: 6 * huff });
    },
  },
  interrupted: {
    cycle: 0.45,
    loop: false,
    // Caught in the middle of something: a small hop, everything out, then still
    rig: ({ t }) => {
      const k = 1 - sm(t / 0.42);
      const hop = bump(t, 0, 0.2);
      return front({ yaw: 0.2, lift: 22 * hop, hip: 111 + 8 * k, sy: 1 + 0.05 * k, nA: -36 - 40 * k, nB: -42 - 78 * k, fA: 36 + 40 * k, fB: 42 + 78 * k, nPitch: -26 * hop, fPitch: -26 * hop, upper: -6 * k, clip: 20 * ring(t, 6, 4.5), faceY: 6 * k });
    },
  },
  wave: {
    cycle: 0.56,
    loop: true,
    // One arm up, waving from the elbow with the hand a beat behind; the card leans away from it, the other hand on its hip
    rig: ({ ph, age }) => waving(wave(ph), sm(age / 0.2), wave(ph - 0.1)),
  },
  cheer: {
    cycle: 0.62,
    loop: true,
    // Down, up with both arms, a star in the air, down softly
    rig: ({ ph }) => {
      const hop = Math.max(0, wave(ph));
      const down = Math.max(0, -wave(ph)) ** 0.8;
      const k = sm(hop * 1.5);
      return front({ yaw: 0.06, lift: 76 * hop, hip: 111 - 32 * down + 4 * k, sy: 1 + 0.045 * k - 0.05 * down, lower: 16 * down, upper: 12 * down - 8 * k, nA: lerp(-64, -146, k), nB: lerp(-104, -164, k), fA: lerp(64, 146, k), fB: lerp(104, 164, k), nLen: 1 + 0.6 * k, fLen: 1 + 0.6 * k, nFx: -66 - 36 * k, nFy: 18 * k, nPitch: -26 * k, fFx: 66 + 36 * k, fFy: 18 * k, fPitch: -26 * k, clip: 9 * wave(ph - 0.2), faceY: 8 * k });
    },
  },
  stretch: {
    cycle: 1.5,
    loop: false,
    // Arms right up past its top corners, up on its toes, long; then lets go all at once and shakes it out
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.16, -0.3], [0.52, 1], [0.95, 1.03], [1.16, 0, 'in']]);
      const second = keys(t, [[0.1, 0], [0.2, -0.3], [0.66, 1], [0.95, 1.03], [1.2, 0, 'in']]);
      const drop = ring(t - 1.12, 6, 3) * sm((t - 1.1) / 0.04);
      const tremble = k > 0.96 ? Math.sin(t * TAU * 11) * 0.5 : 0;
      return front({ yaw: 0.06, hip: 111 + 20 * k - 24 * drop, sy: 1 + 0.1 * k - 0.05 * drop, bend: -12 * k + tremble, upper: -14 * k, lean: 2 * k, ...upReach(k, second), nFy: 15 * Math.max(0, k), fFy: 15 * Math.max(0, k), nPitch: -29 * Math.max(0, k), fPitch: -29 * Math.max(0, k), shut: sm(k * 1.4), faceY: 14 * k, clip: 16 * drop, lower: 14 * Math.max(0, drop) });
    },
  },
  look: {
    cycle: 2.6,
    loop: true,
    // On the lookout, up on its toes: the eyes go first, then the head, then the whole card leans out after them
    rig: ({ ph }) => {
      const path = (p: number): number => keys(wrap(p), [[0, 1], [0.34, 1], [0.48, -1], [0.84, -1], [0.98, 1], [1, 1]]);
      const eyes = path(ph + 0.06);
      const l = path(ph);
      const body = path(ph - 0.05);
      const up = bump(ph, 0.02, 0.32) + bump(ph, 0.52, 0.82);
      return front({ yaw: 0.1, x: 14 * body, hip: 108 + 17 * up, nFy: 13 * up, fFy: 13 * up, nPitch: -24 * up, fPitch: -24 * up, lean: 5 * body, bend: 11 * body, sy: 1 + 0.035 * up, face: 0.4 * l, gx: eyes, gy: -0.15, faceY: 8 * up, nA: -40 - 16 * up + 8 * body, nB: -52 - 34 * up + 12 * body, fA: 40 + 16 * up + 8 * body, fB: 52 + 34 * up + 12 * body, clip: -9 * body });
    },
  },
  read: {
    cycle: 2.4,
    loop: true,
    // Sat on the edge of the line it reads, bowed over the words; a finger follows them along, hops back and starts the
    // next line. Two lines like that; in the third it stops at a word, leans in and taps it; in the fourth the finger
    // waits while it looks up and thinks about what it has read
    rig: ({ age }) => {
      const t = age % READ_SEC;
      const along = keys(t, [[0, -1], [2, 1, 'lin'], [2.3, -1], [4.4, 1, 'lin'], [4.7, -1], [5.9, 0.1, 'lin'], [7.1, 0.1], [8, 1, 'lin'], [8.3, -1], [8.9, -0.45, 'lin'], [10.7, -0.45], [12.1, 1, 'lin'], [12.4, -1]]);
      const hop = bump(t, 2, 2.3) + bump(t, 4.4, 4.7) + bump(t, 8, 8.3) + bump(t, 12.1, 12.4);
      const close = sm((t - 5.9) / 0.3) * (1 - sm((t - 6.95) / 0.3));
      const tap = bump(t, 6.2, 6.45) + bump(t, 6.55, 6.8);
      const think = sm((t - 8.95) / 0.35) * (1 - sm((t - 10.35) / 0.35));
      return seated(0, 0, {
        upper: 38 + 1.2 * wave(age / 3.4) + 5 * close - 18 * think, bend: 8 + 3 * along, lean: 2 + along + 5 * close, face: 0.14 + 0.14 * along + 0.1 * think, faceY: -34 + 20 * think, gx: 0.25 + 0.35 * along + 0.3 * think, gy: lerp(1.1, -0.8, think),
        ...ON_EDGE, fHx: 188 + 46 * along, fHy: -4 + 30 * hop + 18 * tap, fEl: 1, fTop: 1, fThumb: 1, fLen: 1.5, clip: 7 + 3 * think,
      });
    },
  },
  shrug: {
    cycle: 1.1,
    loop: false,
    // Everything up at once: heels, shoulders, palms; head tipped over; holds it a beat and drops
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.08, -0.15], [0.26, 1.1, 'out'], [0.38, 1], [0.8, 1], [1.02, -0.08], [1.1, 0]]);
      return front({ yaw: 0.06, hip: 111 + 14 * k, sy: 1 - 0.05 * k, sx: 1 + 0.02 * k, upper: 16 * k, lean: 3 * k, bend: 11 * k, nA: -36 - 42 * k, nB: -42 - 86 * k, fA: 36 + 42 * k, fB: 42 + 86 * k, nLen: 1 + 0.12 * k, fLen: 1 + 0.12 * k, nThumb: 1, fThumb: -1, nFy: 8 * k, fFy: 8 * k, nPitch: -18 * k, fPitch: -18 * k, face: 0.16 * k, faceY: -8 * k, gy: -0.35 * k, clip: 13 * k });
    },
  },
  windup: {
    cycle: 0.6,
    loop: false,
    // Sinks back onto the rear foot, one arm drawn back, eyes on where it is going
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.34, 1], [0.6, 1.06]]);
      return front({ yaw: 0.7, x: -20 * k, hip: 111 - 26 * k, lean: -7 * k, bend: -5 * k, lower: 14 * k, sy: 1 - 0.02 * k, nA: lerp(-20, -78, k), nB: lerp(-20, -62, k), nFist: 1, fA: lerp(26, 62, k), fB: lerp(36, 96, k), nFx: -50 - 12 * k, fFx: 48 + 12 * k, fPitch: 16 * k, nToe: 0.7, nKnee: 1, gx: 0.5, clip: 9 * k });
    },
  },
  stomp: {
    cycle: 0.95,
    loop: true,
    markers: [{ marker: 'footDown', at: 0.44 }],
    // Knee up high and held there, then the whole weight goes down through the foot; the paper shivers
    rig: ({ t }) => {
      const up = keys(t, [[0, 0], [0.26, 1, 'out'], [0.36, 1.04], [0.44, 0, 'in']]);
      const hit = t >= 0.44 ? ring(t - 0.44, 8, 3.2) : 0;
      return front({ yaw: 0.3, hip: 111 + 12 * up - 22 * hit, lean: -5 * up + 2 * hit, bend: -5 * up + 5 * hit, sy: 1 + 0.03 * up - 0.05 * hit, lower: 14 * Math.max(0, hit), fFx: 70 + 8 * up, fFy: 96 * up, fPitch: 14 * up, nA: -48 - 34 * up - 18 * hit, nB: -70 - 40 * up - 34 * hit, fA: 48 + 34 * up + 18 * hit, fB: 70 + 40 * up + 34 * hit, nFist: 1, fFist: 1, clip: 15 * hit - 5 * up, gy: 0.6 });
    },
  },
  press: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'handHit', at: 0.2 }],
    // Draws a hand back, then puts its weight behind it, flat; holds it down, lets up
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.12, -0.35], [0.2, 1, 'in'], [0.45, 1], [0.8, 0]]);
      const p = Math.max(0, k);
      const back = Math.max(0, -k) / 0.35;
      return side({ yaw: 0.82, hip: 108 - 10 * p, lean: 4 + 11 * k, bend: 4 + 8 * k, sy: 1 - 0.03 * p, nA: lerp(lerp(8, -34, back), 80, p), nB: lerp(lerp(70, 96, back), 74, p), nLen: 1 + 0.75 * p, nThumb: 1, fA: 14 - 34 * p, fB: 20 - 30 * p, nFx: -40, fFx: 34, nPitch: -20 * p, nFy: 10 * p, faceY: -6, gy: 0.4, gx: 0.5 });
    },
  },
  push: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'handHit', at: 0.2 }],
    // Both hands flat against it, head down, feet digging in turn
    rig: ({ ph }) => {
      const s = wave(ph);
      const n = Math.max(0, wave(ph + 0.5));
      const f = Math.max(0, s);
      return side({ yaw: 0.98, x: -66 + 5 * s, hip: 96, lean: 17 + 1.4 * s, bend: 3, upper: 2, fPut: 1, fOn: 0, fHx: 214, fHy: 262, fEl: -1, nPut: 1, nOn: 0, nHx: 206, nHy: 222, nEl: -1, nLen: 1.45, fLen: 1.3, nFx: -168 + 34 * n, nFy: 14 + 14 * n, nPitch: -28, fFx: -84 + 34 * f, fFy: 8 + 14 * f, fPitch: -14, faceY: -8, gx: 0.6, clip: 5 });
    },
  },
  pull: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    // Leaning right back on both arms, heels dug in, heaving
    rig: ({ ph }) => {
      const s = wave(ph);
      return side({ yaw: 0.92, x: -34 - 8 * s, hip: 88 - 4 * s, lean: -15 - 3 * s, bend: -4 - 3 * wave(ph - 0.1), lower: 14, fPut: 1, fOn: 0, fHx: 150, fHy: 312, fEl: -1, fFist: 1, nPut: 1, nOn: 0, nHx: 124, nHy: 296, nEl: -1, nFist: 1, nFx: 14, nPitch: 20, fFx: 78, fPitch: 24, clip: -6 - 5 * s, gx: 0.6 });
    },
  },
  grab: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    // Reaches out with both hands along its whole length, closes them, and leans back on what it has hold of
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.18, 1, 'out'], [0.26, 1], [0.44, 0.42, 'out'], [0.8, 0.5], [1, 0]]);
      const tug = keys(t, [[0.24, 0], [0.44, 1, 'out'], [0.54, 0.7], [0.66, 1], [0.8, 0.8], [1, 0]]);
      const fist = t >= 0.18 && t < 0.86 ? 1 : 0;
      return side({ yaw: 0.8, x: 22 * k - 26 * tug, hip: 111 - 8 * k - 14 * tug, lean: 3 + 15 * k - 15 * tug, bend: 8 * k - 6 * tug, nA: lerp(4, 88, Math.max(k, tug)), nB: lerp(30, 92, Math.max(k, tug)), nLen: 1 + 0.6 * k, fA: lerp(30, 98, Math.max(k, tug)), fB: lerp(50, 94, Math.max(k, tug)), fLen: 1 + 0.3 * k, nFist: fist, fFist: fist, nFx: -44, nFy: 12 * k * (1 - tug), nPitch: -24 * k * (1 - tug), fFx: 44, fPitch: 14 * tug, gx: 0.6 });
    },
  },
  carry: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    // Both hands up under it over its head, knees bent, the weight going from one foot to the other
    rig: ({ ph }) => {
      const s = wave(ph);
      const give = Math.abs(wave(ph + 0.25));
      return front({ yaw: 0.1, x: 18 * s, hip: 80 + 12 * give, lean: -4 * s, bend: 7 * s, sy: 0.93 + 0.03 * give, lower: 14, nA: -146 + 3 * s, nB: -172 + 3 * s, fA: 146 + 3 * s, fB: 172 + 3 * s, nLen: 1.95 - 0.08 * give, fLen: 1.95 - 0.08 * give, nFx: -88, fFx: 88, nFy: 9 * Math.max(0, s), fFy: 9 * Math.max(0, -s), nPitch: -12 * Math.max(0, s), fPitch: -12 * Math.max(0, -s), gy: -0.7, faceY: 8, clip: -5 * s });
    },
  },
  toss: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'release', at: 0.3 }],
    // Dips with it, then throws it up from the knees and follows it with its hands
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.16, -1], [0.3, 1, 'in'], [0.52, 1], [0.95, 0]]);
      const up = Math.max(0, k);
      const dip = Math.max(0, -k);
      return front({ yaw: 0.35, hip: 111 - 30 * dip + 12 * up, sy: 1 - 0.03 * dip + 0.04 * up, bend: 5 * dip - 5 * up, upper: 14 * dip - 8 * up, nA: lerp(-52, -148, up) + 26 * dip, nB: lerp(-60, -172, up) + 34 * dip, fA: lerp(52, 148, up) - 26 * dip, fB: lerp(60, 172, up) - 34 * dip, nLen: 1 + 0.12 * up, fLen: 1 + 0.12 * up, nFy: 11 * up, fFy: 11 * up, nPitch: -22 * up, fPitch: -22 * up, gy: 0.4 * dip - 0.8 * up, faceY: 9 * up - 8 * dip, clip: -8 * up });
    },
  },
  catch: {
    cycle: 1,
    loop: true,
    markers: [{ marker: 'grabClose', at: 0.2 }],
    // Reaches up for it, takes it, and goes down into the knees with it before it pushes back up
    rig: ({ t }) => {
      const up = keys(t, [[0, 0.45], [0.18, 1, 'out'], [0.34, 0.62], [0.62, 0.95], [1, 0.45]]);
      const give = keys(t, [[0.18, 0], [0.32, 1, 'out'], [0.62, -0.1], [0.8, 0]]);
      return front({ yaw: 0.2, hip: 108 + 14 * up - 44 * give, sy: 1 + 0.03 * up - 0.06 * give, lower: 22 * Math.max(0, give), upper: -6 + 14 * give, nA: lerp(-84, -140, up), nB: lerp(-112, -174, up), fA: lerp(84, 140, up), fB: lerp(112, 174, up), nLen: 1 + 0.4 * up, fLen: 1 + 0.4 * up, nFist: t > 0.2 && t < 0.7 ? 1 : 0, fFist: t > 0.2 && t < 0.7 ? 1 : 0, nFx: -80, fFx: 80, nFy: 8 * Math.max(0, up - 0.8) * 5, fFy: 8 * Math.max(0, up - 0.8) * 5, gy: -0.8 + 0.5 * Math.max(0, give), faceY: 9 - 10 * give, clip: 12 * give });
    },
  },
  kick: {
    cycle: 0.8,
    loop: true,
    markers: [{ marker: 'footDown', at: 0.25 }],
    // Leg back, then swung through from the hip, the card leaning away and the arms wide for balance
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.13, -1], [0.25, 1, 'in'], [0.36, 1.12, 'out'], [0.75, 0]]);
      const fwd = Math.max(0, k);
      const back = Math.max(0, -k);
      return side({ yaw: 0.8, hip: 109 - 4 * back, lean: 4 * back - 12 * fwd, bend: 5 * back - 4 * fwd, fFx: 30 - 100 * back + 116 * fwd, fFy: 36 * back + 66 * fwd, fPitch: -44 * back + 34 * fwd, nFx: -14, nA: lerp(-10, 58, fwd) - 20 * back, nB: lerp(-10, 86, fwd), fA: 14 + 30 * back - 64 * fwd, fB: 24 + 40 * back - 92 * fwd, gx: 0.5, gy: 0.4, clip: -8 * k });
    },
  },
  // —— private poses ——
  'x-curlSleep': {
    cycle: 4,
    loop: true,
    // No card nearby: sits down, and its top half sinks lower and lower over its lap until it sleeps
    rig: ({ ph, age }) => dozing(ph, sm((age - 0.3) / 2.2)),
  },
  'x-standInCard': {
    cycle: 3.4,
    loop: true,
    // Slipped into a card like a bookmark into a book, sunk to the shoulders, both hands over the card's edge as if on a windowsill
    rig: ({ ph, age, turn }) => {
      const b = wave(ph);
      const l = wave(age / 9);
      const base = slipped(STAND_IN_CARD, { yaw: 0.08, lean: 1.4 * l, bend: 2 * wave(age / 9 - 0.1), sy: 1 + 0.008 * b, ...PAWS, clip: 1.6 * l });
      const f = fidgetAt(age, turn, IN_CARD);
      return f ? fidget(base, f.kind, f.t, f.sec) : base;
    },
  },
  'x-adjustClip': {
    cycle: 2.4,
    loop: false,
    // Straightens its paper clip, a hand on its hip: bows its top to reach it, takes hold of the wire, two tugs; has a
    // look at it; one more small one, and a nod
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.32, 1], [1.12, 1], [1.32, 0.55], [1.5, 0.55], [1.68, 1], [1.95, 1], [2.16, 0]]);
      const tug = (t > 0.42 && t < 1.12 ? Math.sin((t - 0.42) * TAU * 2.85) : 0) + (t > 1.68 && t < 1.95 ? 0.6 * Math.sin((t - 1.68) * TAU * 3.7) : 0);
      const nod = bump(t, 2.08, 2.4);
      return front({ yaw: 0.05, hip: 111 - 6 * k + 4 * tug - 5 * nod, upper: 34 * k + 14 * nod, lean: 3 * k, bend: 5 * k + 2 * tug, nPut: sm(t / 0.22) * (1 - sm((t - 1.98) / 0.2)), nHx: CLIP_HAND.x + 6 * tug - 26 * (1 - k), nHy: CLIP_HAND.y + 10 * tug - 34 * (1 - k), nOn: 1, nEl: 1, nLen: 1 + 2.1 * k, nTop: 0, nFist: k > 0.8 ? 1 : 0, nThumb: 1, fPut: sm(t / 0.26) * (1 - sm((t - 2.1) / 0.26)), fHx: 120, fHy: 104, fOn: 1, fEl: 1, fTop: 0, gx: -0.4 * k, gy: -0.95 * Math.max(k, bump(t, 1.12, 1.68)) + 0.4 * nod, face: -0.08 * k, faceY: 2 * k - 8 * nod, clip: 13 * tug + 12 * (1 - sm((t - 0.4) / 0.7)) });
    },
  },
  'x-pageTurn': {
    cycle: 2.4,
    loop: true,
    // Turns over like a page: the top goes first and the rest follows, then it stands with its back to you, toes in,
    // swaying, too shy to turn round
    rig: ({ ph, age }) => {
      const swing = bump(age, 0, 0.5);
      const k = sm((age - 0.3) / 0.4);
      const s = wave(ph) * k;
      return front({ yaw: 2 * sm(age / 0.46), hip: 110 - 3 * k + 1.2 * wave(ph) - 6 * swing, x: 5 * s, lean: 3 * swing - 1.5 + 2.2 * s, bend: 13 * swing + 3 * wave(ph - 0.1) * k, upper: 16 * k, nToe: lerp(-1, 0.8, k), fToe: lerp(1, -0.8, k), nA: -24 - 26 * swing, nB: -14 - 40 * swing + 8 * s, fA: 24 + 26 * swing, fB: 14 + 40 * swing + 8 * s, clip: 10 * swing - 4 * s });
    },
  },
  'x-yawn': {
    cycle: 3.2,
    loop: false,
    // Breathes in, stops short, and then the yawn comes after all: rises on its toes, one hand on its chest, the other arm
    // stretching right up; sinks, and shakes its head at itself
    rig: ({ t }) => {
      const k = keys(t, [[0, 0], [0.35, -0.15], [1, 0.6], [1.6, 1.04], [2.15, 1], [2.7, 0]]);
      const y = keys(t, [[0.4, 0], [0.7, 0.4], [0.95, 0.28], [1.45, 1], [2.1, 1], [2.4, 0]]);
      const arm = upReach(Math.max(0, k));
      const hand = sm((t - 0.3) / 0.45) * (1 - sm((t - 2.3) / 0.45));
      const q = t > 2.6 ? Math.sin((t - 2.6) * TAU * 2.2) * (1 - sm((t - 2.9) / 0.25)) : 0;
      const up = Math.max(0, k);
      return front({ yaw: 0.08, hip: 111 + 22 * k, nFy: 13 * up, fFy: 13 * up, nPitch: -24 * up, fPitch: -24 * up, sy: 1 + 0.06 * k, bend: -12 * k + 2 * q, upper: -8 * k + 14 * bump(t, 2.35, 3.1), lean: -5 * k, yawn: y, shut: sm(y * 1.8), nA: lerp(-36, 74, hand), nB: lerp(-42, 122, hand), nTop: hand > 0.3 ? 1 : 0, nThumb: 1, fA: arm.fA, fB: arm.fB, fLen: arm.fLen, fTop: arm.fTop, fFist: k > 0.7 ? 1 : 0, face: 0.16 * q, faceY: 8 * k, clip: 13 * k + 5 * q });
    },
  },
  'x-sleepInCard': {
    cycle: 4.2,
    loop: true,
    // Asleep the way a bookmark sleeps: slipped into the card up to its face, chin on the edge between its hands. Once in a
    // while it shifts over to the other side
    rig: ({ ph, age }) => {
      const t = age % (2 * TURN_OVER_SEC);
      const over = sm((t - TURN_OVER_SEC + 2.5) / 2.5) - sm((t - 2 * TURN_OVER_SEC + 2.5) / 2.5);
      const b = wave(ph);
      return slipped(SLEEP_IN_CARD - 8 * b, { yaw: 0.05, lean: lerp(4, -3, over), bend: lerp(8, -4, over) + 1.5 * b, upper: 8, sy: 1 + 0.016 * b, shut: 1, clip: lerp(14, -8, over), ...PAWS, nHx: -84, fHx: 100 });
    },
  },
  'x-wake': {
    cycle: 3,
    loop: false,
    // Eyes half open it comes up over the edge, looks one way and the other, ducks; then pops right out of the slot wide
    // awake, stretches tall and shakes its paper flat
    rig: ({ t: T }) => {
      const t = T - 1.05;
      const peep = keys(T, [[0.1, 0], [0.4, 1], [0.95, 1], [1.08, 0]]);
      const glance = keys(T, [[0.3, -0.9], [0.6, -0.9], [0.74, 0.9], [0.95, 0.9]]);
      const out = keys(t, [[0, 0], [0.12, -0.12], [0.32, 1.14, 'out'], [0.48, 0.985], [0.56, 1]]);
      const reach = keys(t, [[0.5, 0], [0.85, 1], [1.3, 1.03], [1.46, 0, 'in']]);
      const shake = t > 1.41 ? ring(t - 1.41, 5.5, 5.5) * sm((t - 1.41) / 0.05) : 0;
      const wide = 20 * Math.abs(shake);
      const arms = upReach(reach);
      const lift = SLEEP_IN_CARD * (out - 1);
      const inside = t < 0.3 && out < 1 ? 1 : 0;
      const kick = 240 * Math.max(0, out - 1);
      return front({
        yaw: 0.08, tuck: inside, hip: 111 + lift + 18 * reach + 62 * peep * inside, sy: 1 + 0.07 * reach, bend: 6 * shake - 6 * reach + inside * (6 - 4 * peep), lean: 2 * shake - 2 * reach + inside * (4 - 3 * peep), upper: -12 * reach,
        ...arms, nA: arms.nA - wide, nB: arms.nB - 1.4 * wide, fA: arms.fA + wide, fB: arms.fB + 1.4 * wide, ...(t < 0.16 ? { ...PAWS, nHx: -84, fHx: 100 } : {}),
        nFy: lift + 14 * reach, fFy: lift + 14 * reach, nPitch: -26 * reach - kick, fPitch: -26 * reach - kick,
        shut: t < 0 ? 1 - 0.6 * peep : t < 0.2 ? 1 : Math.max(1 - sm((t - 0.2) / 0.1), sm(reach * 1.6)), gx: t < 0 ? glance * peep : 0, face: t < 0 ? 0.25 * glance * peep : 0, clip: 12 * (1 - sm(T / 0.4)) + 14 * shake + 6 * peep * glance, faceY: 12 * reach,
      });
    },
  },
  'x-peekUp': {
    cycle: PEEK_UP_SEC,
    loop: false,
    // How it turns up behind a page's edge, the way the Pawge logo does: two paws on the edge, the eyes after them, a look to
    // either side, then up to its shoulders, pleased with what it sees; and out it hops
    rig: ({ t: T }) => {
      const deep = keys(T, [[0.2, OUT_OF_SIGHT], [0.62, EYES_ONLY, 'out'], [1.4, EYES_ONLY], [1.64, STAND_IN_CARD - 3 * PX, 'out'], [1.84, STAND_IN_CARD], [HOP_OUT - 0.12, STAND_IN_CARD], [HOP_OUT, STAND_IN_CARD + 4 * PX]]);
      const glance = keys(T, [[0.62, 0], [0.76, -0.9], [1, -0.9], [1.16, 0.9], [1.38, 0.9], [1.6, 0]]);
      const t = T - HOP_OUT;
      if (t < 0) return slipped(deep, { yaw: 0.06, ...PAWS, paws: clamp((T - 0.04) / 0.34, 0.03, 1), gx: glance, face: 0.2 * glance, bend: 2 * glance, lean: 1.2 * wave((T - 1.84) / 2.7) * sm((T - 1.8) / 0.4), clip: -7 * glance + 9 * ring(T - 1.64, 5, 1.8) });
      const out = keys(t, [[0, 0], [0.2, 1.12, 'out'], [0.36, 0.985], [0.46, 1]]);
      const lift = (STAND_IN_CARD + 4 * PX) * (out - 1);
      const up = upReach(0.3 * Math.sin(clamp(t / 0.4, 0, 1) * Math.PI));
      const kick = 200 * Math.max(0, out - 1);
      return front({ yaw: 0.06, tuck: out < 1 && t < 0.2 ? 1 : 0, hip: 111 + lift, nFy: lift, fFy: lift, nPitch: -kick, fPitch: -kick, sy: 1 + 0.05 * bump(t, 0, 0.3) - 0.03 * bump(t, 0.24, 0.46), ...up, ...(t < 0.1 ? PAWS : {}), clip: 12 * ring(t, 4, 2.4) });
    },
  },
  'x-lead': {
    cycle: 3,
    loop: true,
    // Holds its ribbon up in its fist and leads it along (the skills draw where it goes): the hand stays put
    rig: ({ ph, age }) => leading(wave(ph) * sm(age - 0.4), sm(age / 0.22)),
  },
  'x-tug': {
    cycle: 1.6,
    loop: false,
    markers: [{ marker: 'grabClose', at: 0.42 }],
    // Down on its knees, both arms out to a corner in front of it: takes hold, brings it over, and presses the crease flat, twice
    rig: ({ age }) => {
      const grip = sm(age / 0.36);
      const over = sm((age - 0.5) / 0.44);
      const arc = bump(age, 0.5, 0.94);
      const press = bump(age, 0.94, 1.18) + 0.8 * bump(age, 1.2, 1.44);
      const fist = age > 0.38 && age < 0.92 ? 1 : 0;
      return side({
        yaw: 0.8, x: 40 * grip - 62 * over, hip: lerp(104, 60, grip) + 12 * arc - 7 * press, lean: 34 * grip - 14 * over - 10 * arc + 7 * press, bend: 18 * grip - 8 * arc + 6 * press, lower: 8 + 6 * press, upper: 6, sy: 0.96 - 0.02 * press,
        fPut: grip, fOn: 0, fHx: 292 - 120 * over, fHy: 16 + 84 * arc - 6 * press, fEl: -1, fFist: fist, fLen: 1 + 0.55 * grip * (1 - 0.6 * over), nPut: grip, nOn: 0, nHx: 262 - 120 * over, nHy: 10 + 76 * arc - 6 * press, nEl: -1, nFist: fist, nLen: 1 + 0.6 * grip * (1 - 0.6 * over),
        nFx: -60, fFx: 58, nPitch: -24 * grip, nFy: 10 * grip, gx: 0.6, gy: 0.9, faceY: -10 * grip, clip: -8 * arc + 8 * press,
      });
    },
  },
  'x-smooth': {
    cycle: 1.35,
    loop: false,
    // Down at the corner again: pushes it back up and over, and strokes it flat twice
    rig: ({ age }) => {
      const grip = sm(age / 0.3);
      const back = sm((age - 0.34) / 0.38);
      const arc = bump(age, 0.34, 0.72);
      const rub = age > 0.74 ? Math.sin((age - 0.74) * TAU * 1.7) * (1 - sm((age - 1.2) / 0.12)) : 0;
      return side({
        yaw: 0.8, x: -22 * grip + 62 * back + 10 * rub, hip: lerp(104, 62, grip) + 8 * arc, lean: 22 * grip + 12 * back - 6 * arc, bend: 12 * grip + 5 * back, lower: 8, upper: 6, sy: 0.96,
        fPut: grip, fOn: 0, fHx: 172 + 118 * back + 26 * rub, fHy: 12 + 70 * arc, fEl: -1, fLen: 1 + 0.55 * grip, nPut: grip, nOn: 0, nHx: 142 + 118 * back + 26 * rub, nHy: 8 + 64 * arc, nEl: -1, nLen: 1 + 0.6 * grip,
        nFx: -60, fFx: 58, nPitch: -24 * grip, nFy: 10 * grip, gx: 0.6, gy: 0.9, faceY: -8 * grip, clip: 6 * rub,
      });
    },
  },
  'x-scan': {
    cycle: 1.5,
    loop: true,
    // Reads a line above it: head back, a finger beside its face following the words along, then back to the start
    rig: ({ ph, age }) => {
      const along = ph < 0.8 ? lerp(-1, 1, sm(ph / 0.8)) : lerp(1, -1, sm((ph - 0.8) / 0.2));
      const up = sm(age / 0.24);
      return front({ yaw: 0.16, x: 6 * along, hip: 114, lean: -7 * up + 3 * along, bend: -8 * up + 4 * along, upper: -8 * up, face: 0.22 + 0.26 * along, faceY: 13 * up, gx: 0.2 + 0.6 * along, gy: -1, nA: -34, nB: 12, fA: lerp(46, 112 + 9 * along, up), fB: lerp(50, 158 + 12 * along, up), fLen: 1 + 0.35 * up, fThumb: -1, nFy: 7 * up, fFy: 7 * up, nPitch: -16 * up, fPitch: -16 * up, clip: -7 * up - 3 * along });
    },
  },
  'x-peer': {
    cycle: 2,
    loop: true,
    // Hands behind its back, bends down to have a good look at something at its front foot
    rig: ({ age }) => {
      const w = sm(age / 0.26);
      return front({ yaw: 0.2, x: 10 * w, upper: 44 * w, lean: 6 * w, bend: 9 * w, hip: 108, faceY: -14 * w, face: 0.3 * w, gx: 0.55 * w, gy: 0.95 * w, nA: -26, nB: 22, fA: 26, fB: -22, clip: 9 * w + 3 * Math.sin(age * 5) * w });
    },
  },
  'x-poked': {
    cycle: 1.5,
    loop: false,
    // A finger touched it: flinches away from it, a blink, then leans over to see what that was, and stands easy again
    rig: ({ t, toPointer: p }) => {
      const off = keys(t, [[0, 0], [0.09, 1, 'out'], [0.2, 0.9], [0.42, 0]]);
      const see = keys(t, [[0.22, 0], [0.5, 1], [1.05, 1], [1.45, 0]]);
      return front({ yaw: 0.06, x: -12 * p * off + 8 * p * see, hip: 110 + 13 * off - 4 * see, nFy: 8 * off, fFy: 8 * off, nPitch: -18 * off, fPitch: -18 * off, sy: 1 + 0.05 * off, lean: -7 * p * off + 6 * p * see, bend: -9 * p * off + 8 * p * see, upper: 14 * see, nA: -36 - 34 * off, nB: -42 - 58 * off, fA: 36 + 34 * off, fB: 42 + 58 * off, shut: bump(t, 0.02, 0.24), face: 0.34 * p * see, gx: 0.7 * p * see, gy: 0.1 * see, faceY: -8 * see, clip: -14 * p * off + 6 * p * see });
    },
  },
  'x-leaf': {
    cycle: 1.2,
    loop: false,
    // Turns itself over like a leaf in a book: the top goes first, its back shows, and over again
    rig: ({ t }) => {
      const y = keys(t, [[0.12, 0], [0.5, 2], [0.66, 2], [1.02, 0]]);
      const swing = bump(t, 0.1, 0.52) - bump(t, 0.66, 1.06);
      const up = bump(t, 0.08, 0.56) + bump(t, 0.62, 1.1);
      return front({ yaw: y, hip: 111 + 10 * up - 14 * bump(t, 0, 0.16) - 12 * bump(t, 1, 1.2), bend: 17 * swing, lean: -6 * swing, upper: 14 * swing, sy: 1 + 0.03 * up, nFy: 12 * up, fFy: 12 * up, nPitch: -22 * up, fPitch: -22 * up, nA: -36 - 40 * up, nB: -42 - 50 * up, fA: 36 + 40 * up, fB: 42 + 50 * up, clip: -12 * swing });
    },
  },
  'x-plane': {
    cycle: 0.6,
    loop: true,
    // A paper plane; how it folds into one is in plane.ts
    rig: ({ ph }) => ({ ...SHEET, plane: 1, gx: 0.4, gy: 0.05 * wave(ph) }),
  },
  'x-flip': {
    cycle: 1.15,
    loop: false,
    // Down deep with the arms swung back, springs, and rolls over backwards curled up small, feet together under it;
    // opens out for the ground and goes down into its knees again
    rig: ({ t }) => {
      const crouch = keys(t, [[0, 0], [0.17, 1, 'out'], [0.21, 1], [0.27, 0, 'in']]);
      const a = clamp((t - 0.24) / 0.58, 0, 1);
      const air = Math.sin(a * Math.PI);
      const tuck = sm((a - 0.04) / 0.22) * (1 - sm((a - 0.72) / 0.2));
      const off = sm((t - 0.22) / 0.06) * (1 - sm((t - 0.36) / 0.1));
      const land = keys(t, [[0.8, 0], [0.87, 1, 'out'], [1.0, -0.14], [1.12, 0]]);
      const low = Math.max(0, crouch, land);
      return front({
        yaw: 0.25, spin: -360 * sm(a), lift: 250 * air, hip: 111 - 52 * crouch - 50 * land + 8 * off + 34 * tuck,
        sy: 1 - 0.07 * crouch - 0.08 * land + 0.08 * off - 0.13 * tuck, lower: 26 * low + 34 * tuck, upper: 20 * low + 20 * tuck, bend: 6 * crouch + 20 * tuck, lean: 7 * crouch - 5 * off,
        nA: -36 - 34 * crouch - 60 * land - 100 * off + 8 * tuck, nB: -42 - 40 * crouch - 84 * land - 120 * off + 50 * tuck, fA: 36 - 78 * crouch + 60 * land + 100 * off - 8 * tuck, fB: 42 - 96 * crouch + 84 * land + 120 * off - 50 * tuck,
        nFx: -66 - 12 * land + 26 * tuck, nFy: 74 * tuck, nPitch: -36 * off, fFx: 66 + 12 * land - 26 * tuck, fFy: 74 * tuck, fPitch: -36 * off, clip: 16 * land - 12 * tuck, faceY: 6 * tuck - 8 * low, gy: 0.3 * low,
      });
    },
  },
};

/** Asleep it lies on one side this long (seconds) */
const TURN_OVER_SEC = 48;
/** Four lines of reading, the last two with a pause in them (seconds) */
const READ_SEC = 12.4;
/** Both hands over the edge it stands or sleeps in */
const PAWS: Partial<Rig> = { paws: 1, nPut: 1, nOn: 0, nHx: -112, nHy: 0, nEl: -1, fPut: 1, fOn: 0, fHx: 112, fHy: 0, fEl: 1 };
/** A hand on the edge it sits on, either side of it */
const ON_EDGE: Partial<Rig> = { nPut: 1, nOn: 0, nHx: -196, nHy: 24, nEl: -1, nTop: 0, nThumb: 1, fPut: 1, fOn: 0, fHx: 196, fHy: 24, fEl: 1, fTop: 0, fThumb: -1 };
/** Where a hand takes hold of the paper clip, from behind the card's top edge */
const CLIP_HAND = { x: -78, y: 590 } as const;

/** Arms from its sides (0) to right up past its top corners (1), stretching as they go; the near one may keep its own time. */
function upReach(k: number, n = k): Pick<Rig, 'nA' | 'nB' | 'fA' | 'fB' | 'nLen' | 'fLen' | 'nTop' | 'fTop'> {
  const long = (v: number): number => 1 + 0.95 * sm((v - 0.25) / 0.75);
  return { nA: lerp(-36, -147, n), nB: lerp(-42, -165, n), fA: lerp(36, 147, k), fB: lerp(42, 165, k), nLen: long(n), fLen: long(k), nTop: 0, fTop: 0 };
}

/** Slipped `deep` into a card, feet and all; everything under the card's edge is hidden. */
function slipped(deep: number, o: Partial<Rig>): Rig {
  return front({ tuck: 1, hip: 111 - deep, nFy: -deep, fFy: -deep, ...o });
}

/**
 * Hung by its paper clip from a point `at` above the ground point: tipped by `tip` as it swings, arms and legs hanging
 * straight down by their own weight, `lag` behind.
 */
function hung(at: readonly [number, number], tip: number, lag: number, o: Partial<Rig>): Rig {
  const sy = o.sy ?? 1;
  const a = tip * D2R;
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  // the clip's grip and the figure's turning point (320 up), before it is turned
  const dy = 111 + 492 * sy - 320;
  const x = at[0] + 50 * cs - dy * sn;
  const down = tip + lag;
  const foot = (hip: number, apart: number): { x: number; y: number } => ({ x: x + hip + 203 * Math.sin((down + apart) * D2R), y: 111 + 92 * sy - 203 * Math.cos((down + apart) * D2R) });
  const n = foot(-64, 5);
  const f = foot(64, -3);
  return front({
    x, spin: tip, lift: at[1] - 320 - 50 * sn - dy * cs,
    nA: down - 31, nB: down - 15 + 0.7 * lag, fA: down + 31, fB: down + 15 + 0.7 * lag,
    nFx: n.x, nFy: n.y, nPitch: -52 - down, nKnee: -0.2, fFx: f.x, fFy: f.y, fPitch: -52 + down, fKnee: 0.2,
    clip: 12 - tip, ...o,
  });
}

/** One arm up, `w` of the way (-1..1) through its swing, the card a beat `late`. */
export function waving(w: number, up: number, late = 0): Rig {
  return front({ yaw: 0.08, x: -6, lean: -3.4 + 0.5 * w, bend: -4 + 1.2 * late, hip: 110 + 2 * Math.abs(w), fA: lerp(60, 124 + 4 * w, up), fB: lerp(60, 172 + 21 * w, up), fLen: 1.08, fThumb: -1, nPut: 1, nHx: -120, nHy: 104, nOn: 1, nEl: -1, nTop: 0, face: 0.05, clip: -5 + 3 * w });
}

/** The arm up with its ribbon in the fist, `up` of the way: leading it to something, the card leaning after it and following with its eyes. */
export function leading(b: number, up: number): Rig {
  return front({ yaw: 0.22, x: 3, lean: 4 + 0.5 * b, bend: 7 + 0.8 * b, hip: 113 + 1.2 * b, fA: lerp(46, 122, up), fB: lerp(50, 158, up), fLen: 1 + 0.35 * up, fFist: 1, fThumb: -1, nA: -40, nB: -18, nFx: -74, nFy: 9 * up, nPitch: -20 * up, fFx: 62, gx: 0.5, gy: -0.5, faceY: 5, clip: -5 });
}

/** About to touch down after a throw: legs out for the ground, arms wide */
export const TOUCHING_DOWN: Rig = front({ yaw: 0.24, hip: 119, lower: 6, nA: -96, nB: -122, fA: 96, fB: 122, nLen: 1.05, fLen: 1.05, nFx: -78, nFy: 4, nPitch: -10, fFx: 78, fFy: 4, fPitch: -10, gy: 0.6, faceY: -4 });

/** Sat on the edge of a line facing the viewer, shins over it; `n` and `f` swing the feet out. */
function seated(n: number, f: number, o: Partial<Rig>): Rig {
  return front({
    yaw: 0.08, hip: 4, lower: 38, upper: -5, legTop: 1, seat: 1,
    nFx: -70 - 10 * n, nFy: -66 + 26 * n, nPitch: -30 + 34 * n, nLeg: 0.76 - 0.13 * n, nKnee: 0, fFx: 70 + 10 * f, fFy: -66 + 26 * f, fPitch: -30 + 34 * f, fLeg: 0.76 - 0.13 * f, fKnee: 0,
    ...o,
  });
}

/** How far its feet hang down below the edge it sits on, not swinging them (sheet pixels) */
export const SEAT_HANGS: number = (() => {
  const f = solve(seated(0, 0, {}));
  return -Math.min(...[...f.nearLeg.line, ...f.farLeg.line].map(([, y]) => y));
})();

/** Asleep sitting up: the seat stays put, the top of the card has sunk over to one side; `deep` 0 just nodding off, 1 fast asleep. */
function dozing(ph: number, deep: number): Rig {
  const b = wave(ph);
  return seated(0, 0, {
    yaw: 0.12, x: lerp(0, -10, deep), lean: lerp(0, -3, deep), bend: lerp(4, 30, deep) - 2 * b, sy: lerp(1, 0.98, deep) + 0.012 * b, upper: lerp(0, 22, deep) - 1.5 * b, shut: 1, faceY: -10 * deep, clip: 12 * deep + 1.5 * b,
    ...ON_EDGE, fPut: 1 - deep, fA: 12, fB: 2, fTop: 0,
  });
}

export const POSE_NAMES: ReadonlyArray<string> = Object.keys(POSES).filter(
  (p) => (CORE_POSES as ReadonlyArray<string>).includes(p) || (ACTION_POSES as ReadonlyArray<string>).includes(p) || (BOOKMARK_PRIVATE_POSES as ReadonlyArray<string>).includes(p),
);

export function timing(pose: string): ClipTiming {
  const p = POSES[pose] ?? POSES['idle'];
  if (!p) throw new Error('bookmark: missing idle pose');
  return { duration: p.cycle, loop: p.loop, drive: p.gait ? 'gait' : 'time', markers: p.markers ?? [] };
}

/** The pose's rig now. */
export function evalPose(pose: string, s: VectorDrawState, turn = 0): Rig {
  const p = POSES[pose] ?? POSES['idle'];
  if (!p) return REST;
  const ph = p.gait ? wrap(s.input.gaitPhase) : p.loop ? (s.time / p.cycle) % 1 : Math.min(1, s.time / p.cycle);
  return p.rig({ t: s.time, ph, u: Math.min(1, s.time / p.cycle), age: s.poseTime, turn, toPointer: clamp(s.gaze.eyeX * 3, -1, 1) });
}
