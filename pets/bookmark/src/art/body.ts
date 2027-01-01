/**
 * Bookmark Sprite: the body the 2D puppet host drives. Each frame a pose (poses.ts) gives a rig, moods and the gaze
 * are laid over it, what starts and stops makes the card and its clip swing after it, and figure.ts and ribbon.ts draw
 * the result: vector outlines taken from the character's design sheets, so it is sharp at any size and needs no images.
 *
 * Units here are character pixels (standing height 72, origin at the feet, facing right, y down) unless a name says
 * sheet pixels (shapes.ts, y up).
 */
import type { PuppetAdapter } from '@pawge/contracts';
import type { LocalBox, VectorBody, VectorDrawState } from '@pawge/kit-render-2d';
import { MOTION_PARAMS } from '@pawge/kit-motion';
import { CONTACT_MARKERS, CORE_EXPRESSIONS } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_EXPRESSIONS } from '../character.js';
import { YAWN, type FaceState } from './face.js';
import { cardAngle, corners, drawFigure, drawPaws, isTucked, onCard, PAW_OVER, placed, solve, trace, type Brush, type Figure, type XY } from './figure.js';
import { along, carried, drawClip, drawFolded, foldedCorners, isFolded, isPaperPlane, knotAt, PLANE, SHEET, TUCKED, type Flying } from './plane.js';
import { evalPose, FIDGET_FIRST, HOP_OUT, leading, moodRig, POSE_NAMES, POSE_TRAITS, SEAT_HANGS, timing, TOUCHING_DOWN } from './poses.js';
import { besideBody, K, laidOut, RIBBON_LINK, RIBBON_CHAIN, drawRibbon, ribbonPath, smoothChain } from './ribbon.js';
import { addRig, blendRig, clamp, D2R, lerp, mirrored, REST, sm, type Rig } from './rig.js';
import { CARD_H, CARD_HW, CLIP_AT, CLIP_TALL, COLORS, FACE_W, INK_W, LEG_LEN, RIBBON_W } from './shapes.js';
import { handUp, pulledOut, throughEdge } from './slot.js';
import { rollOut, secToLand, tumbleOn, type Tumble } from './tumble.js';

const H0 = 72;
const EXPRESSIONS = [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS];

/** Blend into a new pose over this many seconds (parameters, not pixels). */
const POSE_BLEND_SEC = 0.22;
/** Sat on the ground its shins point at the viewer: drawn this much shorter (sheet pixels) */
const SHINS_IN = 30;
/** A hand still up at its paper clip comes down first: this much longer on its way into a card (seconds) */
const HAND_DOWN_SEC = 0.2;
/** Folding itself into a paper plane, and back out of one, fold by fold (seconds) */
export const FOLD_SEC = 1.3;
export const UNFOLD_SEC = 0.75;
/** Folded and still on the ground it lifts its nose to be off, this many radians, over this many seconds */
const AIM = 0.24;
const AIM_SEC = 0.25;
/** A plane's ribbon streams out behind it instead of hanging in its S */
const STREAMS = 0.35;
/** Thinnest the ink gets, device pixels: around the figure, in its face, along the ribbon */
const INK_MIN_PX = 1.9;
const FACE_MIN_PX = 1.35;
/** Width of the paper-coloured rim on dark pages, device pixels: like a die-cut sticker, well past 3:1 against the page */
const RIM_DARK_PX = 2.2;
const RIM_DARK_GROW = 0.5;
const INK_LUM = 0.2126 * 0x32 + 0.7152 * 0x31 + 0.0722 * 0x30;

/** The ribbon's knot: its middle from the card's corner (sheet pixels, + away from the card), and where the ribbon leaves it */
const KNOT_ACROSS = 150;
const KNOT_UP = CARD_H - 32;
const KNOT_OUT = 14;
const LEAVES_OUT = 7;
const LEAVES_DOWN = 3;

/** Its eyes on what it is working with: as far round as they go at this distance (card heights); this quick to turn to it, and to follow it; and back to their own ways once nobody has said where it is for this long (seconds) */
const EYES_FULL = 0.55;
const EYES_TURN_SEC = 0.28;
const EYES_SEC = 0.09;
const EYES_KEEP_SEC = 0.12;
/**
 * ... and the head with them: the face up and down the card, and across it (hardly any further forward than the pose has
 * it: the eye on that side would go round the edge), and the card's top tipped back towards what is behind it, or over
 * what is at its feet (degrees)
 */
const HEAD_UP = 11;
const HEAD_FORE = 0.05;
const HEAD_ROUND = 0.4;
const HEAD_BACK = 9;
const HEAD_OVER = 3;

/** On its feet and free to give at the knees: what a start, a stop or a turn does to the whole body shows in these */
const ON_FEET: ReadonlySet<string> = new Set(['idle', 'look', 'walk', 'run', 'wave', 'shrug', 'peek', 'cheer', 'windup', 'x-lead', 'x-adjustClip', 'x-scan', 'x-peer']);
/** How fast falling gets faster, character pixels a second each second: when it will be down */
const GRAVITY = MOTION_PARAMS.gravityPx;
/** Let go of it starts going round at this many degrees a second */
const START = 360;
/** Thrown, it gets its feet under it this long before it is down (seconds) */
const FEET_OUT_SEC = 0.16;
/** In the air, on a wall or in someone's hand. In any other pose it is on the ground, and the wrong way up it rolls over that on its corners */
const OFF_GROUND: ReadonlySet<string> = new Set(['thrown', 'dragged', 'jump', 'fall', 'climb', 'x-plane']);
/** Turning round it hops: up for this long, then down into its knees (seconds) */
const TURN_UP_SEC = 0.2;
const TURN_SEC = 0.46;

/** Whether the outline is the light one drawn on dark pages */
function onDark(s: VectorDrawState): boolean {
  const o = s.palette.rgb('outline');
  return 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2] > INK_LUM + 12;
}

/** What swings after the body: springs, kept from frame to frame. */
interface Swing {
  clip: number;
  clipV: number;
  sway: number;
  swayV: number;
  /** Which side of the body the ribbon and the clip are on, in the world (-1 left .. 1 right), easing across when it turns */
  side: number;
  mirror: number;
  /** Knees giving when it starts or stops, sheet pixels */
  dip: number;
  dipV: number;
  /** Seconds since it last turned round */
  turned: number;
  /** Its ribbon pulled over to the raised hand, 0..1 */
  held: number;
  /** Its eyes on the tool it works with, 0..1, and which way that is: + ahead of it, + down (-1..1) */
  eyes: number;
  ahead: number;
  down: number;
  speed: number;
  vx: number;
  topX: number;
  started: boolean;
  /** The paper plane in the air: the fastest it has lately gone across (character pixels a second), and how it lies */
  cruise: number;
  fore: number;
  pitch: number;
  /** 0 on the ground, 1 off it */
  air: number;
}

interface XYPoint {
  readonly x: number;
  readonly y: number;
}

interface Frame {
  readonly fig: Figure;
  readonly face: FaceState;
  /** Side of the ribbon and clip in the figure's own coordinates, -1 trailing .. 1 leading */
  readonly side: number;
  readonly fly: Flying;
}

export interface BookmarkBody extends VectorBody {
  /** Where the tool in its ribbon or its hand is just now (world pixels): its eyes and its head go after it. Said again every frame, for as long as it is at it. */
  watch(at: XYPoint): void;
}

const bodies = new WeakMap<PuppetAdapter, BookmarkBody>();

/** The puppet this body is in, for the skills to reach it by (`watch`) */
export function embody(puppet: PuppetAdapter, body: BookmarkBody): PuppetAdapter {
  bodies.set(puppet, body);
  return puppet;
}

/** See BookmarkBody.watch; a puppet with another body in it does not mind. */
export function watch(puppet: PuppetAdapter, at: XYPoint): void {
  bodies.get(puppet)?.watch(at);
}

export function createBookmarkBody(): BookmarkBody {
  let current = '';
  let from: Rig = REST;
  let last: Rig = REST;
  let lastKey = '';
  let lastFrame: Frame | null = null;
  let ticks = 0;
  // when the dominant expression last changed (pose time), for moods that start with a jolt
  let mood = '';
  let moodAt = 0;
  // how long it has been in this pose, and how many rests in each were long enough for one of its small things
  let age = 0;
  const turns = new Map<string, number>();
  // how long it takes from the last pose into this one, and the share of that before the body moves
  let over = POSE_BLEND_SEC;
  let wait = 0;
  // where its feet were in the last frame, and where they were when it was picked up (world pixels), and world pixels to a character pixel
  let feetY = 0;
  let heldAt = 0;
  let zoom = 1;
  // thrown: how far round it is and how fast it goes round, and what is left to turn once that is over
  const tumble: Tumble = { angle: 0, rate: 0 };
  let toLand: number | null = null;
  let roll: { from: number; sec: number } = { from: 0, sec: 0 };
  let rolled = 0;
  const rolling = (): number => (rolled < roll.sec ? roll.from * (1 - rolled / roll.sec) ** 1.4 : 0);
  let tool: XYPoint | null = null;
  let toolAge = 0;
  const swing: Swing = { clip: 0, clipV: 0, sway: 0, swayV: 0, side: -1, mirror: 1, dip: 0, dipV: 0, turned: TURN_SEC, held: 0, eyes: 0, ahead: 0, down: 0, speed: 0, vx: 0, topX: 0, started: false, cruise: 0, fore: 1, pitch: 0, air: 0 };

  /** The rig for this frame, before the swing is added. */
  const pose = (s: VectorDrawState): Rig => {
    // what it is first seen in, it is in already: it does not come from standing there
    if (current === '' || (s.pose !== current && POSE_TRAITS[s.pose]?.unseen === true)) last = evalPose(s.pose, s);
    if (s.pose !== current) {
      // whole turns are the same picture: a somersault that ended at -360° must not spin back through them
      const spin = last.spin - rolling();
      from = { ...last, spin: spin - 360 * Math.round(spin / 360) };
      if (current === 'thrown') {
        // what is left of the tumble it does in its own time, into whatever it is to be now
        roll = rollOut(tumble.angle, tumble.rate);
        rolled = 0;
        from.spin = 0;
      } else if (s.pose === 'thrown') roll.sec = 0;
      if (age > FIDGET_FIRST) turns.set(current, (turns.get(current) ?? 0) + 1);
      over = blendSec(current, s.pose, clamp(age / over, 0, 1));
      wait = 0;
      current = s.pose;
      heldAt = feetY;
      if (s.pose === 'dragged' && isTucked(from)) from = pulledOut(from);
      else if (evalPose(s.pose, s).tuck > from.tuck + 0.5 && handUp(from)) {
        over += HAND_DOWN_SEC;
        wait = HAND_DOWN_SEC / over;
      }
      moodAt = 0;
    }
    age = s.poseTime;
    if (s.expression.dominant !== mood) {
      mood = s.expression.dominant;
      moodAt = s.poseTime;
    }
    const posed = evalPose(s.pose, s, turns.get(s.pose));
    // feet out for the ground when it is near, and when it isn't going round (a short way to fall, the little hop after a hard landing)
    const ready = toLand === null ? 0 : Math.max(sm(1.25 - toLand / FEET_OUT_SEC), sm(1.25 - Math.abs(tumble.rate) / START));
    const target = moodRig(s.pose === 'thrown' ? { ...blendRig(posed, TOUCHING_DOWN, ready), spin: tumble.angle } : posed, s.pose, s.expression.weights, s.poseTime, Math.max(0, s.poseTime - moodAt));
    if (target.plane > 0) last = folding(from, target, s.poseTime);
    // out of the paper plane it has to unfold, whatever comes next
    else if (isFolded(from) && s.poseTime < UNFOLD_SEC * from.plane) last = unfolding(from.plane - s.poseTime / UNFOLD_SEC, target);
    else if (isFolded(from)) last = target;
    // picked up, it goes from where it was on the page to hanging from the hand: the ground point under it jumps to the
    // hand's and would take it down first
    else if (s.pose === 'dragged' && s.poseTime < over) last = blendRig({ ...from, lift: from.lift + (s.input.y - heldAt) / (K * zoom) }, target, sm(s.poseTime / over));
    else if (Math.abs(target.tuck - from.tuck) > 0.02) last = throughEdge(from, target, clamp(s.poseTime / over, 0, 1), wait);
    else last = blendRig(from, target, sm(s.poseTime / over));
    if (s.pose === 'thrown') last.spin = tumble.angle;
    else if (rolled < roll.sec) {
      last.spin += rolling();
      if (!OFF_GROUND.has(s.pose)) last.lift -= Math.min(...corners(solve(last), false).map(([, y]) => y)) * sm(rolled / 0.05);
    }
    return last;
  };

  const compute = (s: VectorDrawState): Frame => {
    const key = `${s.pose}|${String(s.poseTime)}|${String(s.time)}|${String(s.input.gaitPhase)}|${String(s.gaze.turn)}|${String(s.gaze.flip)}|${String(s.gaze.eyeX)}|${s.expression.dominant}|${String(ticks)}`;
    if (key === lastKey && lastFrame) return lastFrame;
    let r = pose(s);
    const look = POSE_TRAITS[s.pose]?.look ?? 1;
    // turning round, it comes back to facing the viewer on the way: at the moment the host mirrors it, it is the same
    // seen either way, so nothing jumps. Lying down there is no such pose to pass through
    const turned = sm(Math.abs(s.gaze.turn) / 0.5);
    if (turned < 1 && Math.abs(r.spin) < 45) r = blendRig(r, mirrored(r), (1 - turned) / 2);
    // a sheet being folded is held flat
    const flat = sm(r.plane / TUCKED);
    const still = Math.max(r.tuck, r.shut, flat);
    // the host may have mirrored it since the last step: what swings stays where it is in the world
    const over = s.gaze.flip === swing.mirror ? 1 : -1;
    const sway = over * swing.sway * (1 - 0.7 * still) * (1 - flat);
    if (ON_FEET.has(s.pose)) {
      // round on the spot is a hop: down first, over the top at the moment it is mirrored, and into the knees again
      const t = over < 0 ? 0 : swing.turned;
      const before = 1 - turned;
      const up = Math.sin(clamp(t / TURN_UP_SEC, 0, 1) * Math.PI);
      const give = t >= TURN_SEC ? before : clamp(1 - t / 0.07, 0, 1) + 1.2 * Math.sin(clamp((t - TURN_UP_SEC * 0.85) / (TURN_SEC - TURN_UP_SEC * 0.85), 0, 1) * Math.PI);
      const out = 30 * up + 14 * give;
      r = addRig(r, { lift: 34 * up, hip: 6 * up - 17 * give - swing.dip, nPitch: -26 * up, fPitch: -26 * up, nA: -out + 1.6 * sway, nB: -1.5 * out + 2.6 * sway, fA: out + 1.6 * sway, fB: 1.5 * out + 2.6 * sway });
    }
    r = addRig(r, {
      // the head goes a little way with the eyes
      face: clamp(s.gaze.eyeX, -1, 1) * 0.3 * look * (r.yaw > 1 ? 0 : 1) * (1 - flat),
      faceY: -clamp(s.gaze.eyeY, -1, 1) * 7 * look * (1 - flat),
      bend: sway,
      clip: over * swing.clip * (1 - flat),
    });
    // at work it looks at that, not at the reader
    const { down } = swing;
    const eyes = sm(swing.eyes);
    const ahead = over * swing.ahead;
    if (eyes > 0) {
      const tip = HEAD_BACK * Math.min(0, ahead) + HEAD_OVER * Math.max(0, ahead) * Math.max(0, down);
      r = { ...r, face: lerp(r.face, ahead * (ahead > 0 ? HEAD_FORE : HEAD_ROUND), eyes), faceY: lerp(r.faceY, -down * HEAD_UP, eyes), bend: r.bend + eyes * tip };
    }
    r = aboveFloor(r, (s.roomBelowPx ?? Infinity) / K);
    const fig = solve(r);
    const face: FaceState = {
      moods: [...s.expression.weights],
      open: s.expression.eyeOpen * (1 - clamp(r.shut, 0, 1)),
      gx: clamp(lerp(s.gaze.eyeX * look + r.gx, ahead, eyes), -1, 1),
      gy: clamp(lerp(s.gaze.eyeY * look + r.gy, down, eyes), -1, 1),
      blush: r.blush,
      mouth: r.yawn > 0.01 ? YAWN : undefined,
      mouthBy: r.yawn,
    };
    lastFrame = { fig, face, side: swing.side * s.gaze.flip, fly: { fore: swing.fore, pitch: swing.pitch - AIM * (1 - swing.air) * (s.pose === 'x-plane' ? sm((s.poseTime - FOLD_SEC) / AIM_SEC) : 0), air: swing.air } };
    lastKey = key;
    return lastFrame;
  };

  const u = (s: VectorDrawState): number => s.heightPx / H0;

  /** The knot's middle and the card's heading there (radians, + forward), sheet pixels, before the figure is placed. Changing sides it goes over the top edge, in sight all the way. */
  const knot = (f: Frame): { at: XY; angle: number } => {
    const at = onCard(f.fig.card, (KNOT_ACROSS + KNOT_OUT) * f.side, KNOT_UP + 46 * (1 - f.side * f.side));
    const angle = cardAngle(f.fig.card, KNOT_UP);
    const q = f.fig.rig.plane;
    // folded into a plane it is at the tail
    return isFolded(f.fig.rig) ? { at: knotAt(at, q, f.fly), angle: lerp(angle, f.fly.pitch, along(q)) } : { at, angle };
  };

  return {
    poses: POSE_NAMES,
    expressions: EXPRESSIONS,
    // A paper sprite has no tongue: every other contact marker is emitted by some pose
    markers: CONTACT_MARKERS.filter((m) => m !== 'tongueReach' && m !== 'tongueRetract'),
    timing,
    watch(at) {
      tool = at;
      toolAge = 0;
    },
    step(dt, s, scale) {
      ticks++;
      zoom = scale;
      rolled += dt;
      const m = s.gaze.flip;
      if (m !== swing.mirror) {
        tumble.angle = -tumble.angle;
        tumble.rate = -tumble.rate;
        roll.from = -roll.from;
      }
      if (s.pose === 'thrown') {
        const off = current !== 'thrown';
        if (off) tumble.angle = last.spin;
        // from what throws it, or else from what is under it just now: nothing there, and the window's bottom edge will catch it
        const below = s.input.groundDistancePx > 0 ? s.input.groundDistancePx / scale : (s.roomBelowPx ?? 0);
        toLand = s.input.landsInSec ?? (below > 0 ? secToLand(below, s.input.vy / scale, GRAVITY) : null);
        // over the way it flies, whichever way it is still turned; hardly at all with next to no way to fall
        if (off) tumble.rate = (m * s.input.vx < 0 ? -START : START) * clamp((toLand ?? 1) / 0.35, 0, 1);
        tumbleOn(tumble, dt, toLand);
      }
      const f = compute(s);
      const top = placed(f.fig.rig, onCard(f.fig.card, 0, CARD_H))[0] * K;
      // how fast the top of the card moves the way it faces, character pixels a second
      const fresh = !swing.started || m !== swing.mirror || dt <= 0;
      const speed = clamp((m * s.input.vx) / scale + (fresh ? 0 : (top - swing.topX) / dt), -500, 500);
      const push = fresh ? 0 : clamp((speed - swing.speed) / dt, -2600, 2600);
      if (m !== swing.mirror) {
        swing.clip = -swing.clip;
        swing.clipV = -swing.clipV;
        swing.sway = -swing.sway;
        swing.swayV = -swing.swayV;
        swing.ahead = -swing.ahead;
      }
      feetY = s.input.y;
      swing.mirror = m;
      swing.speed = speed;
      swing.topX = top;
      const vx = s.input.vx / scale;
      const jolt = swing.started && dt > 0 ? clamp(Math.abs(vx - swing.vx) / dt, 0, 2600) : 0;
      swing.vx = vx;
      swing.turned = swing.started && fresh && dt > 0 ? 0 : swing.turned + dt;
      swing.held += ((s.pose === 'x-lead' ? 1 : 0) - swing.held) * (1 - Math.exp(-dt / 0.07));
      toolAge += dt;
      if (tool && toolAge <= EYES_KEEP_SEC) {
        // from between its eyes to the tool, sheet pixels
        const eye = placed(f.fig.rig, onCard(f.fig.card, 0, 340));
        const x = (m * (tool.x - s.input.x)) / (K * scale) - eye[0];
        const y = (tool.y - s.input.y) / (K * scale) + eye[1];
        const far = Math.max(Math.hypot(x, y), EYES_FULL * CARD_H);
        const follow = swing.eyes === 0 ? 1 : 1 - Math.exp(-dt / EYES_SEC);
        swing.ahead += (x / far - swing.ahead) * follow;
        swing.down += (y / far - swing.down) * follow;
      } else tool = null;
      swing.eyes = clamp(swing.eyes + (tool ? dt : -dt) / EYES_TURN_SEC, 0, 1);
      const h = Math.min(dt, 1 / 30);
      const N = 4;
      for (let i = 0; i < N; i++) {
        // the clip is a stiff little pendulum, the card a softer one
        swing.clipV += (-520 * swing.clip - 7.5 * swing.clipV - push * 1.5) * (h / N);
        swing.clip = clamp(swing.clip + swing.clipV * (h / N), -32, 32);
        swing.swayV += (-150 * swing.sway - 6.4 * swing.swayV - push * 1.35) * (h / N);
        swing.sway = clamp(swing.sway + swing.swayV * (h / N), -15, 15);
        swing.dipV += (-300 * swing.dip - 15 * swing.dipV + jolt * 4.2) * (h / N);
        swing.dip = clamp(swing.dip + swing.dipV * (h / N), -8, 30);
      }
      // the plane points the way it flies, right round in a loop; flying in a circle it is seen shorter and shorter
      // towards the ends, and is mirrored where there is next to nothing of it to see
      const fast = Math.hypot(s.input.vx, s.input.vy) / scale;
      swing.cruise = s.pose === 'x-plane' ? Math.max(swing.cruise * Math.exp(-dt / 2), Math.abs(vx)) : 0;
      const gliding = swing.cruise > GLIDES && fast > 20;
      const fore = gliding ? clamp(fast / (0.85 * swing.cruise), FORE_MIN, 1) : 1;
      const heading = gliding ? Math.atan2(s.input.vy, s.input.vx * s.input.facing) * sm((fore - FORE_MIN) / 0.5) : 0;
      // (with nothing under it at all the ground is not given: then it is flying if it is moving; down on the card and
      // unfolding, it is only skidding to a stop)
      swing.air += ((s.input.groundDistancePx > 0 ? clamp(s.input.groundDistancePx / (10 * scale), 0, 1) : fast > 30 && s.pose === 'x-plane' ? 1 : 0) - swing.air) * (1 - Math.exp(-dt / 0.05));
      swing.fore += (fore - swing.fore) * (1 - Math.exp(-dt / 0.03));
      swing.pitch += Math.atan2(Math.sin(heading - swing.pitch), Math.cos(heading - swing.pitch)) * (1 - Math.exp(-dt / 0.06));
      const want = f.fig.card.back ? m : -m;
      swing.side = swing.started ? swing.side + (want - swing.side) * (1 - Math.exp(-dt / 0.06)) : want;
      swing.started = true;
    },
    box(s) {
      return boxOf(compute(s), false, u(s));
    },
    paintBox(s) {
      return boxOf(compute(s), true, u(s));
    },
    head(s) {
      const f = compute(s);
      const k = u(s) * K;
      const up = placed(f.fig.rig, onCard(f.fig.card, 0, 340));
      const at = isFolded(f.fig.rig) ? carried(up, PLANE.face, f.fig.rig.plane, f.fly) : up;
      return { x: at[0] * k, y: -at[1] * k };
    },
    crown(s) {
      // what it says goes over the paper clip, not across it
      const f = compute(s);
      const top = isFolded(f.fig.rig) ? 0 : placed(f.fig.rig, onCard(f.fig.card, CLIP_AT[0], CLIP_AT[1] + CLIP_TALL))[1];
      return -top * u(s) * K;
    },
    hidesFeet: (s) => s.pose === 'x-peekUp' && s.poseTime < HOP_OUT,
    key(s) {
      return `${s.expression.dominant}|${String(Math.round(Math.abs(s.gaze.turn) * 6))}`;
    },
    chains: [RIBBON_CHAIN],
    chainAnchor(_id, s, out) {
      const f = compute(s);
      const r = f.fig.rig;
      const k = u(s) * K;
      out.curl = 1;
      const { at, angle } = knot(f);
      if (isFolded(r)) {
        // a paper plane trails its ribbon from the tail
        out.x = at[0] * k;
        out.y = -at[1] * k;
        out.angle = lerp(Math.PI / 2, Math.PI + 0.12 + Math.atan2(PLANE.n[1] - PLANE.r[1], PLANE.n[0] - PLANE.r[0]) + f.fly.pitch, along(r.plane));
        return;
      }
      const sn = Math.sin(angle);
      const cs = Math.cos(angle);
      const o = LEAVES_OUT * f.side;
      const p = placed(r, [at[0] + cs * o - sn * LEAVES_DOWN, at[1] - sn * o - cs * LEAVES_DOWN]);
      out.x = p[0] * k;
      out.y = -p[1] * k;
      // it leaves the knot down along the card's edge
      const a = angle + r.spin * D2R;
      out.angle = Math.atan2(Math.cos(a), -Math.sin(a));
    },
    chainPath(_slot, nodes, scale, s) {
      const f = compute(s);
      const r = f.fig.rig;
      // the S it is drawn with, away from the body; tucked into a card it just goes in, by and by with the rest of it
      const inside = isTucked(r) ? clamp(r.tuck, 0, 1) : 0;
      const beside = (): ReadonlyArray<XYPoint> => besideBody(nodes, backEdges(f.fig, s, scale), swing.side, scale);
      if (inside >= 1) return smoothChain(beside());
      const streams = isFolded(r) ? along(r.plane) : 0;
      const sway = swing.side * lerp(POSE_TRAITS[s.pose]?.ribbon ?? 1, STREAMS, streams);
      const loose = Math.abs(r.spin - 360 * Math.round(r.spin / 360)) > 45 || streams >= 1;
      const pad = onDark(s) ? RIM_DARK_PX : 0;
      // folding itself up it is standing on something
      const where = s.pose === 'x-plane' && swing.air < 0.5 ? { ...s.input, pose: 'idle' } : s.input;
      // the folds take the ribbon off the body's edge by and by; from then on it only trails, over the ground if there is any
      const run = (pts: ReadonlyArray<XYPoint>, away: boolean): XYPoint[] => ribbonPath(pts, scale, where, pad, sway, away);
      const between = (p: XYPoint[], q: XYPoint[], w: number): XYPoint[] => p.map((at, i) => ({ x: lerp(at.x, q[i]?.x ?? at.x, w), y: lerp(at.y, q[i]?.y ?? at.y, w) }));
      let path: XYPoint[];
      if (loose) path = run(nodes, r.plane > 0);
      else {
        const laid = laidOut(beside(), RIBBON_LINK * scale);
        path = run(laid, false);
        if (r.plane > 0) path = between(path, run(laid, true), sm(r.plane / TUCKED));
        if (streams > 0) path = between(path, run(nodes, true), streams);
      }
      if (inside > 0) path = between(path, smoothChain(beside()), inside);
      if (swing.held < 0.01) return path;
      // taken in the raised hand
      const hand = placed(f.fig.rig, f.fig.farHand);
      const k = K * scale;
      const m = s.gaze.flip;
      const end = { x: s.input.x + m * hand[0] * k, y: s.input.y - hand[1] * k };
      const from = path[0] ?? end;
      const last = path.length - 1;
      const back = from.x + swing.side * 17 * scale;
      const low = from.y + 58 * scale;
      return path.map((p, i) => {
        const v = i / last;
        const w = 1 - v;
        // down in a loop beside its back, behind it, and up into the fist
        const a = w * w * w;
        const b = 3 * w * w * v;
        const c = 3 * w * v * v;
        const d = v * v * v;
        const to = { x: a * from.x + b * back + c * end.x + d * end.x, y: a * from.y + b * low + c * (end.y + 26 * scale) + d * end.y };
        return { x: lerp(p.x, to.x, swing.held), y: lerp(p.y, to.y, swing.held) };
      });
    },
    drawChain(ctx, _slot, nodes, scale, s) {
      const f = compute(s);
      ctx.save();
      const px = deviceScale(ctx);
      const ink = Math.max(RIBBON_W * K * scale, FACE_MIN_PX / px);
      if (isTucked(f.fig.rig)) {
        // it goes into the card with the rest, cut off at the card's edge: draped down the front it hid what the card says
        ctx.beginPath();
        ctx.rect(-1e5, -1e5, 2e5, 1e5 + s.input.y);
        ctx.clip();
      }
      if (onDark(s)) drawRibbon(ctx, nodes, scale, swing.side, { ink, rim: { width: Math.max(RIM_DARK_PX / px, RIM_DARK_GROW * scale), color: COLORS.shade } });
      drawRibbon(ctx, nodes, scale, swing.side, { ink, rim: null });
      ctx.restore();
    },
    draw(ctx, s) {
      const f = compute(s);
      const r = f.fig.rig;
      ctx.save();
      const k = u(s) * K;
      ctx.scale(k, -k);
      const px = deviceScale(ctx);
      const ink = Math.max(INK_W, INK_MIN_PX / px);
      const face = Math.max(FACE_W, FACE_MIN_PX / px);
      const rim = onDark(s) ? { width: Math.max(RIM_DARK_PX / px, RIM_DARK_GROW / K), color: COLORS.shade } : null;
      if (isTucked(r)) {
        ctx.beginPath();
        ctx.rect(-1e4, 0, 2e4, 2e4);
        ctx.clip();
      }
      const passes: Brush[] = rim ? [{ ink, face, rim }, { ink, face, rim: null }] : [{ ink, face, rim: null }];
      if (isFolded(r)) {
        // tied to the corner behind the sheet; once that is a plane, round the end of its tail
        const over = isPaperPlane(r.plane);
        for (const b of passes) {
          if (!over) drawKnot(ctx, knot(f), f, b);
          drawFolded(ctx, r.plane, f.fly, f.face, b);
          if (over) drawKnot(ctx, knot(f), f, b);
          drawClip(ctx, r.plane, f.fly, b);
        }
        ctx.restore();
        return;
      }
      ctx.translate(0, r.lift);
      if (r.spin !== 0) {
        ctx.translate(r.x, 320);
        ctx.rotate(-r.spin * D2R);
        ctx.translate(-r.x, -320);
      }
      for (const b of passes) {
        drawKnot(ctx, knot(f), f, b);
        drawFigure(ctx, f.fig, f.face, b, f.side);
      }
      ctx.restore();
      if (isTucked(r)) {
        ctx.save();
        ctx.scale(k, -k);
        for (const b of passes) drawPaws(ctx, f.fig, b);
        ctx.restore();
      }
    },
  };
}

/** The card's two long edges in the world, top to bottom, each a knot's width outside the card: what the ribbon lies against */
function backEdges(f: Figure, s: VectorDrawState, scale: number): { left: XYPoint[]; right: XYPoint[] } {
  const k = K * scale;
  const m = s.gaze.flip;
  const line = (across: number): XYPoint[] =>
    [CARD_H, 375, 250, 125, 0].map((up) => {
      const p = placed(f.rig, onCard(f.card, across, up));
      return { x: s.input.x + m * p[0] * k, y: s.input.y - p[1] * k };
    });
  const trailing = line(-CARD_HW - 24);
  const leading = line(CARD_HW + 24);
  return m > 0 ? { left: trailing, right: leading } : { left: leading, right: trailing };
}

/** Device pixels per unit of the current transform */
function deviceScale(ctx: CanvasRenderingContext2D): number {
  const m = ctx.getTransform();
  return Math.max(1e-3, Math.hypot(m.a, m.b));
}

/**
 * With the window's bottom edge under it there is nowhere for its legs to hang, nor its fingers: it sits on the ground
 * instead, legs towards the viewer and the soles on that edge, and holds on just above it. `room`: what there is of the window under its feet, sheet pixels.
 */
function aboveFloor(r: Rig, room: number): Rig {
  if (r.seat > 0 && room < SEAT_HANGS) {
    const k = r.seat * (1 - room / SEAT_HANGS);
    return addRig(r, { lift: (SEAT_HANGS - SHINS_IN) * k, nFy: SHINS_IN * k, fFy: SHINS_IN * k, nLeg: -SHINS_IN * k / LEG_LEN, fLeg: -SHINS_IN * k / LEG_LEN });
  }
  const over = r.paws > 0 ? Math.max(0, PAW_OVER + INK_W - room) : 0;
  return over > 0 ? addRig(r, { nHy: over, fHy: over }) : r;
}

/** Seconds from one pose into the next: as long as the new one takes to come in, or the old one to be left (`left`: how far into that one it had got) */
function blendSec(from: string, to: string, left: number): number {
  const { blend, wait = blend !== undefined && blend < POSE_BLEND_SEC ? 0 : Infinity } = POSE_TRAITS[to] ?? {};
  return Math.max(blend ?? POSE_BLEND_SEC, Math.min(wait, (POSE_TRAITS[from]?.leave ?? 0) * left));
}

// ———————————————— the knot ————————————————

/** The knot's outline round its middle, + across is away from the card; the card's corner covers the rest */
const KNOT: ReadonlyArray<XY> = [[-22, 25], [-8, 32], [8, 28], [20, 16], [25, 0], [21, -17], [9, -28], [-8, -30], [-24, -24]];
const KNOT_SHADE: ReadonlyArray<XY> = [[-20, -14], [0, -11], [22, -8], [18, -20], [8, -28], [-8, -30], [-22, -24]];

function drawKnot(ctx: CanvasRenderingContext2D, k: { at: XY; angle: number }, f: Frame, b: Brush): void {
  const cs = Math.cos(k.angle);
  const sn = Math.sin(k.angle);
  const w = f.side < 0 ? Math.min(f.side, -0.3) : Math.max(f.side, 0.3);
  const put = ([x, y]: XY): XY => [k.at[0] + cs * x * w + sn * y, k.at[1] - sn * x * w + cs * y];
  const ink = b.ink * (RIBBON_W / INK_W) * 1.25;
  trace(ctx, KNOT.map(put), true);
  if (b.rim) {
    ctx.fillStyle = b.rim.color;
    ctx.strokeStyle = b.rim.color;
    ctx.lineWidth = ink + 2 * b.rim.width;
    ctx.fill();
    ctx.stroke();
    return;
  }
  ctx.fillStyle = COLORS.coral;
  ctx.fill();
  trace(ctx, KNOT_SHADE.map(put), true);
  ctx.fillStyle = COLORS.coralShade;
  ctx.fill();
  trace(ctx, KNOT.map(put), true);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = ink;
  ctx.stroke();
}

// ———————————————— the paper plane ————————————————

/** Going at least this fast across (character pixels a second) it is flying somewhere, not hopping on the spot */
const GLIDES = 120;
/** Never quite edge on: a paper plane from the front is still a sliver of paper */
const FORE_MIN = 0.17;

/** On the way to being a plane: arms and legs in first, whatever it was doing, and then the folds. A half unfolded one goes on from there. */
function folding(from: Rig, plane: Rig, t: number): Rig {
  const q = Math.min(1, from.plane + t / FOLD_SEC);
  if (q >= TUCKED) return { ...plane, plane: q };
  return { ...blendRig(from, SHEET, sm((q - from.plane) / (TUCKED - from.plane))), plane: q };
}

/** On the way out of one: the folds backwards, and arms and legs out into whatever it does next */
function unfolding(q: number, next: Rig): Rig {
  return q > TUCKED ? { ...SHEET, plane: q } : { ...blendRig(next, SHEET, sm(q / TUCKED)), plane: q };
}

/** Where the hand that leads its ribbon is (the 'x-lead' pose): ahead of its feet and above them, in standing heights. And the card it holds it in front of. */
export const RAISED_HAND: { readonly x: number; readonly y: number } = (() => {
  const r = leading(0, 1);
  const p = placed(r, solve(r).farHand);
  return { x: p[0] / 612, y: p[1] / 612 };
})();
export const LEADING_CARD: ReadonlyArray<{ readonly x: number; readonly y: number }> = (() => {
  const r = leading(0, 1);
  const f = solve(r);
  const ups = [0, 100, 200, 300, 400, CARD_H];
  return [...ups.map((up) => [-CARD_HW, up] as const), ...[...ups].reverse().map((up) => [CARD_HW, up] as const)].map(([x, up]) => {
    const p = placed(r, onCard(f.card, x, up));
    return { x: p[0] / 612, y: p[1] / 612 };
  });
})();

// ———————————————— bounds ————————————————

function boxOf(f: Frame, paint: boolean, unit: number): LocalBox {
  const r = f.fig.rig;
  const pad = paint ? (isTucked(r) ? 2.4 + PAW_OVER * K : 2.4) : 0;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number): void => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  };
  if (isFolded(r)) for (const p of foldedCorners(r.plane, f.fly)) add(p[0] * K, -p[1] * K);
  else {
    for (const p of corners(f.fig, paint)) add(p[0] * K, -p[1] * K);
    if (isTucked(r)) y1 = Math.min(y1, 0);
  }
  return { left: (x0 - pad) * unit, top: (y0 - pad) * unit, right: (x1 + pad) * unit, bottom: Math.max(paint ? 2 : 0, y1 + pad) * unit };
}
