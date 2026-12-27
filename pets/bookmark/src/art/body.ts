/**
 * Bookmark Sprite: the body the 2D puppet host drives. Each frame a pose (poses.ts) gives a rig, moods and the gaze
 * are laid over it, what starts and stops makes the card and its clip swing after it, and figure.ts and ribbon.ts draw
 * the result: vector outlines taken from the character's design sheets, so it is sharp at any size and needs no images.
 *
 * Units here are character pixels (standing height 72, origin at the feet, facing right, y down) unless a name says
 * sheet pixels (shapes.ts, y up).
 */
import type { LocalBox, VectorBody, VectorDrawState } from '@pawge/kit-render-2d';
import { CONTACT_MARKERS, CORE_EXPRESSIONS } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_EXPRESSIONS } from '../character.js';
import { drawFace, YAWN, type FaceState } from './face.js';
import { cardAngle, corners, drawFigure, drawPaws, drawWire, onCard, PAW_OVER, placed, polygon, solve, trace, type Brush, type Figure, type XY } from './figure.js';
import { evalPose, leading, moodRig, POSE_NAMES, POSE_TRAITS, timing } from './poses.js';
import { besideBody, K, laidOut, RIBBON_LINK, RIBBON_CHAIN, drawRibbon, ribbonPath, smoothChain } from './ribbon.js';
import { addRig, blendRig, clamp, D2R, lerp, mirrored, REST, sm, type Rig } from './rig.js';
import { CARD_H, CARD_HW, COLORS, FACE_W, INK_W, RIBBON_W } from './shapes.js';

const H0 = 72;
const EXPRESSIONS = [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS];

/** Blend into a new pose over this many seconds (parameters, not pixels). */
const POSE_BLEND_SEC = 0.22;
const UNFOLD_SEC = 0.32;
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

/** On its feet and free to give at the knees: what a start, a stop or a turn does to the whole body shows in these */
const ON_FEET: ReadonlySet<string> = new Set(['idle', 'look', 'walk', 'run', 'wave', 'shrug', 'peek', 'cheer', 'windup', 'x-lead', 'x-adjustClip']);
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
  speed: number;
  vx: number;
  topX: number;
  started: boolean;
  /** The paper plane in the air: the fastest it has lately gone across (character pixels a second), and how it lies */
  cruise: number;
  fore: number;
  pitch: number;
}

/** How the paper plane lies in the air */
interface Flying {
  /** Share of its length to be seen: 1 side on, next to nothing where it turns towards you or away */
  readonly fore: number;
  /** Nose down, radians (all the way round in a loop) */
  readonly pitch: number;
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

export function createBookmarkBody(): VectorBody {
  let current = '';
  let from: Rig = REST;
  let last: Rig = REST;
  let lastKey = '';
  let lastFrame: Frame | null = null;
  let ticks = 0;
  // when the dominant expression last changed (pose time), for moods that start with a jolt
  let mood = '';
  let moodAt = 0;
  const swing: Swing = { clip: 0, clipV: 0, sway: 0, swayV: 0, side: -1, mirror: 1, dip: 0, dipV: 0, turned: TURN_SEC, held: 0, speed: 0, vx: 0, topX: 0, started: false, cruise: 0, fore: 1, pitch: 0 };

  /** The rig for this frame, before the swing is added. */
  const pose = (s: VectorDrawState): Rig => {
    if (s.pose !== current) {
      // whole turns are the same picture: a somersault that ended at -360° must not spin back through them
      from = { ...last, spin: last.spin - 360 * Math.round(last.spin / 360) };
      current = s.pose;
      moodAt = 0;
    }
    if (s.expression.dominant !== mood) {
      mood = s.expression.dominant;
      moodAt = s.poseTime;
    }
    const target = moodRig(evalPose(s.pose, s), s.pose, s.expression.weights, s.poseTime, Math.max(0, s.poseTime - moodAt));
    // out of the paper plane it has to unfold, whatever comes next
    const sec = from.plane > 0.5 && target.plane < 0.5 ? UNFOLD_SEC : (POSE_TRAITS[s.pose]?.blend ?? POSE_BLEND_SEC);
    last = blendRig(from, target, sm(s.poseTime / sec));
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
    const still = Math.max(r.tuck, r.shut);
    // the host may have mirrored it since the last step: what swings stays where it is in the world
    const over = s.gaze.flip === swing.mirror ? 1 : -1;
    const sway = over * swing.sway * (1 - 0.7 * still);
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
      face: clamp(s.gaze.eyeX, -1, 1) * 0.3 * look * (r.yaw > 1 ? 0 : 1),
      faceY: -clamp(s.gaze.eyeY, -1, 1) * 7 * look,
      bend: sway,
      clip: over * swing.clip,
    });
    const fig = solve(r);
    const face: FaceState = {
      moods: [...s.expression.weights],
      open: s.expression.eyeOpen * (1 - clamp(r.shut, 0, 1)),
      gx: clamp(s.gaze.eyeX * look + r.gx, -1, 1),
      gy: clamp(s.gaze.eyeY * look + r.gy, -1, 1),
      blush: r.blush,
      mouth: r.yawn > 0.01 ? YAWN : undefined,
      mouthBy: r.yawn,
    };
    lastFrame = { fig, face, side: swing.side * s.gaze.flip, fly: { fore: swing.fore, pitch: swing.pitch } };
    lastKey = key;
    return lastFrame;
  };

  const u = (s: VectorDrawState): number => s.heightPx / H0;

  /** The knot's middle and the card's heading there (radians, + forward), sheet pixels, before the figure is placed. Changing sides it goes over the top edge, in sight all the way. */
  const knot = (f: Frame): { at: XY; angle: number } => ({ at: onCard(f.fig.card, (KNOT_ACROSS + KNOT_OUT) * f.side, KNOT_UP + 46 * (1 - f.side * f.side)), angle: cardAngle(f.fig.card, KNOT_UP) });

  return {
    poses: POSE_NAMES,
    expressions: EXPRESSIONS,
    // A paper sprite has no tongue: every other contact marker is emitted by some pose
    markers: CONTACT_MARKERS.filter((m) => m !== 'tongueReach' && m !== 'tongueRetract'),
    timing,
    step(dt, s, scale) {
      ticks++;
      const m = s.gaze.flip;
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
      }
      swing.mirror = m;
      swing.speed = speed;
      swing.topX = top;
      const vx = s.input.vx / scale;
      const jolt = swing.started && dt > 0 ? clamp(Math.abs(vx - swing.vx) / dt, 0, 2600) : 0;
      swing.vx = vx;
      swing.turned = swing.started && fresh && dt > 0 ? 0 : swing.turned + dt;
      swing.held += ((s.pose === 'x-lead' ? 1 : 0) - swing.held) * (1 - Math.exp(-dt / 0.07));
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
      if (f.fig.rig.plane > 0.5) {
        const at = lying(PLANE.face, f.fly);
        return { x: at[0] * u(s), y: at[1] * u(s) };
      }
      const at = placed(f.fig.rig, onCard(f.fig.card, 0, 340));
      return { x: at[0] * k, y: -at[1] * k };
    },
    key(s) {
      return `${s.expression.dominant}|${String(Math.round(Math.abs(s.gaze.turn) * 6))}`;
    },
    chains: [RIBBON_CHAIN],
    chainAnchor(_id, s, out) {
      const f = compute(s);
      const r = f.fig.rig;
      const k = u(s) * K;
      out.curl = 1;
      if (r.plane > 0.5) {
        // a paper plane trails its ribbon from the tail
        const at = lying([lerp(PLANE.r[0], PLANE.t[0], 0.35), lerp(PLANE.r[1], PLANE.t[1], 0.35)], f.fly);
        out.x = at[0] * u(s);
        out.y = at[1] * u(s);
        out.angle = Math.PI + 0.12 + Math.atan2(PLANE.n[1] - PLANE.r[1], PLANE.n[0] - PLANE.r[0]) + f.fly.pitch;
        return;
      }
      const { at, angle } = knot(f);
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
      // the S it is drawn with, away from the body; tucked into a card it just goes in
      if (f.fig.rig.tuck > 0.5) return smoothChain(nodes);
      const sway = swing.side * (POSE_TRAITS[s.pose]?.ribbon ?? 1);
      const r = f.fig.rig;
      const loose = Math.abs(r.spin - 360 * Math.round(r.spin / 360)) > 45 || r.plane > 0.5;
      const path = ribbonPath(loose ? nodes : laidOut(besideBody(nodes, backEdges(f.fig, s, scale), swing.side, scale), RIBBON_LINK * scale), scale, s.input, onDark(s) ? RIM_DARK_PX : 0, sway);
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
      if (f.fig.rig.tuck > 0.5) {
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
      if (r.tuck > 0.5) {
        ctx.beginPath();
        ctx.rect(-1e4, 0, 2e4, 2e4);
        ctx.clip();
      }
      const passes: Brush[] = rim ? [{ ink, face, rim }, { ink, face, rim: null }] : [{ ink, face, rim: null }];
      if (r.plane > 0.5) {
        for (const b of passes) drawPlane(ctx, f, b, sm((r.plane - 0.5) * 2));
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
      if (r.tuck > 0.5) {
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

/** Folded out of its own card, and no bigger than that makes it: nose, tail, root of the tail and keel, character pixels, y down. */
const PLANE: { readonly n: XY; readonly t: XY; readonly r: XY; readonly k: XY; readonly face: XY } = { n: [49, -31], t: [-38, -61], r: [-38, -36], k: [-24, -12], face: [-12, -45.5] };

/** What it turns about in the air, character pixels, y down */
const PLANE_MIDDLE: XY = [2, -40];
/** Going at least this fast across (character pixels a second) it is flying somewhere, not hopping on the spot */
const GLIDES = 120;
/** Never quite edge on: a paper plane from the front is still a sliver of paper */
const FORE_MIN = 0.17;

/** Where a point of the plane is with the plane lying like that */
function lying([x, y]: XY, { fore, pitch }: Flying): XY {
  const dx = (x - PLANE_MIDDLE[0]) * fore;
  const dy = y - PLANE_MIDDLE[1];
  const cs = Math.cos(pitch);
  const sn = Math.sin(pitch);
  return [PLANE_MIDDLE[0] + cs * dx - sn * dy, PLANE_MIDDLE[1] + sn * dx + cs * dy];
}

function drawPlane(ctx: CanvasRenderingContext2D, f: Frame, b: Brush, open: number): void {
  const P = ([x, y]: XY): XY => [x / K, -y / K];
  const pop = 1 + 2.2 * (open - 1) ** 3 + 1.2 * (open - 1) ** 2;
  ctx.save();
  const mid = P(PLANE_MIDDLE);
  ctx.translate(mid[0], mid[1]);
  ctx.rotate(-f.fly.pitch);
  ctx.scale(f.fly.fore, 1);
  ctx.translate(-mid[0], -mid[1]);
  // it snaps open from a folded slip of paper
  ctx.translate(0, 280);
  ctx.scale(lerp(1.2, 1, pop), Math.max(0.05, pop));
  ctx.translate(0, -280);
  const wing = [PLANE.n, PLANE.t, PLANE.r].map(P);
  const keel = [PLANE.n, PLANE.r, PLANE.k].map(P);
  if (b.rim) {
    ctx.fillStyle = b.rim.color;
    ctx.strokeStyle = b.rim.color;
    ctx.lineWidth = b.ink + 2 * b.rim.width;
    for (const p of [wing, keel]) {
      polygon(ctx, p);
      ctx.fill();
      ctx.stroke();
    }
    planeTrim(ctx, f, b);
    ctx.restore();
    return;
  }
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = b.ink;
  ctx.lineJoin = 'round';
  polygon(ctx, keel);
  ctx.fillStyle = COLORS.shade;
  ctx.fill();
  ctx.stroke();
  polygon(ctx, wing);
  ctx.fillStyle = COLORS.paper;
  ctx.fill();
  ctx.save();
  polygon(ctx, wing);
  ctx.clip();
  // its face, printed on the wing
  const at = P(PLANE.face);
  ctx.translate(at[0], at[1]);
  ctx.rotate(-4 * D2R);
  ctx.scale(0.76, 0.63);
  ctx.translate(0, -(111 + 325));
  drawFace(ctx, PLANE_FIGURE, f.face, b.face);
  ctx.restore();
  polygon(ctx, wing);
  ctx.stroke();
  planeTrim(ctx, f, b);
  ctx.restore();
}

/** What it keeps of itself as a plane: the ribbon's knot at the tail, and the paper clip along the top of the wing. */
function planeTrim(ctx: CanvasRenderingContext2D, f: Frame, b: Brush): void {
  drawKnot(ctx, { at: [lerp(PLANE.r[0], PLANE.t[0], 0.35) / K, -lerp(PLANE.r[1], PLANE.t[1], 0.35) / K], angle: 0 }, f, b);
  // it lies back along the edge from tail to nose
  const edge = Math.atan2(PLANE.t[1] - PLANE.n[1], PLANE.n[0] - PLANE.t[0]);
  const cs = Math.cos(edge + 62 * D2R);
  const sn = Math.sin(edge + 62 * D2R);
  const at: XY = [lerp(PLANE.t[0], PLANE.n[0], 0.14) / K, -lerp(PLANE.t[1], PLANE.n[1], 0.14) / K];
  drawWire(ctx, ([x, y]) => [at[0] + 0.72 * (cs * x - sn * y), at[1] + 0.72 * (sn * x + cs * y)], b);
}

const PLANE_FIGURE: Figure = solve({ ...REST, yaw: 0 });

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
  const pad = paint ? (r.tuck > 0.5 ? 2.4 + PAW_OVER * K : 2.4) : 0;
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
  if (r.plane > 0.5) {
    for (const p of [PLANE.n, PLANE.t, PLANE.r, PLANE.k]) {
      const at = lying(p, f.fly);
      add(at[0], at[1]);
    }
  }
  else {
    for (const p of corners(f.fig, paint)) add(p[0] * K, -p[1] * K);
    if (r.tuck > 0.5) y1 = Math.min(y1, 0);
  }
  return { left: (x0 - pad) * unit, top: (y0 - pad) * unit, right: (x1 + pad) * unit, bottom: Math.max(paint ? 2 : 0, y1 + pad) * unit };
}
