/**
 * 书签精灵 · 程序化矢量方案：外形与五官直接取原设定的矢量图元（design.ts），
 * 动作不靠骨骼片段，而是按 kit-render-2d 的软团子姿态语法（softPoseParams / softPoseTiming）做参数化形变：
 * 纸签整体挤压拉伸、前倾，手臂绕肩点转动，腿按步态摆动，平躺时整只连腿一起绕脚底倒下。
 * 节奏与接触时机与灰盒一致，换外形不改任何技能。
 */
import { parsePath, SOFT_POSE_NAMES, softPoseParams, softPoseTiming, tracePath, type ChainSlot, type LocalBox, type PathCommand, type VectorBody, type VectorDrawState } from '@pawge/kit-render-2d';
import { ACTION_POSES, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_EXPRESSIONS } from '../character.js';
import { BOOKMARK_DESIGN, type DesignPart, type FaceSlot } from './design.js';

const D = BOOKMARK_DESIGN;
const A = D.anchors;
const REST_H = 72;
/** 手臂自然下垂时偏离竖直的角度（原设定斜向外下垂） */
const ARM_REST_OUT = Math.PI / 2 - Math.atan2(A.handR[1], A.handR[0]);
/** 软姿态语法的手臂角（0 下垂、π 举过头顶）映射到原设定手臂的实际转角 */
const ARM_RANGE = (Math.PI - ARM_REST_OUT - 0.3) / Math.PI;

const RIBBON: ChainSlot = {
  id: 'ribbon',
  spec: { segments: A.ribbon.segments * 2, segmentLengthPx: (A.ribbon.segmentLength * A.ribbon.segments) / (A.ribbon.segments * 2), restAngleRad: 0.1, stiffness: 0.09, damping: 0.89, gravityScale: 0.9, maxBendRad: 0.7 },
  width: [A.ribbon.widths[0] ?? 5, Math.max(...A.ribbon.widths) * 0.85],
  token: 'accent',
  layer: 'back',
};

interface Compiled {
  readonly cmds: PathCommand[];
  readonly part: DesignPart;
}

const cache = new Map<DesignPart, Compiled>();
function compiled(p: DesignPart): Compiled {
  let c = cache.get(p);
  if (!c) {
    c = { cmds: parsePath(p.d), part: p };
    cache.set(p, c);
  }
  return c;
}

/** 仿射 [a, b, c, d, e, f]，与 Canvas setTransform 同序 */
type M = readonly [number, number, number, number, number, number];

function mul(a: M, b: M): M {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}
function tr(x: number, y: number): M {
  return [1, 0, 0, 1, x, y];
}
function rot(r: number): M {
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}
function sc(x: number, y: number): M {
  return [x, 0, 0, y, 0, 0];
}
/** 绕点 (px, py) 施加 m */
function about(px: number, py: number, m: M): M {
  return mul(tr(px, py), mul(m, tr(-px, -py)));
}
function ap(m: M, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function smooth01(t: number): number {
  const v = Math.min(1, Math.max(0, t));
  return v * v * (3 - 2 * v);
}

const LYING = new Set(['lie', 'sleep']);

/** 本帧的全部变换（设计单位，脚底为原点；绘制时再乘 heightPx / 72） */
interface Rig {
  readonly u: number;
  /** 整体（含腿）：平躺、前倾、起跳 */
  readonly whole: M;
  /** 纸签与其上的一切（在 whole 之内）：挤压、坐下时下沉 */
  readonly body: M;
  readonly legL: M;
  readonly legR: M;
  readonly armF: M;
  readonly armB: M;
  readonly armFront: boolean;
}

function rigOf(s: VectorDrawState): Rig {
  const k = softPoseParams(s);
  const u = s.heightPx / REST_H;
  const lieT = smooth01(s.blend);
  const lie = (LYING.has(s.pose) ? 1 : 0) * lieT + (LYING.has(s.previousPose) ? 1 : 0) * (1 - lieT);
  const dizzy = s.pose === 'dizzy' ? Math.sin(s.poseTime * 7) * 0.12 : 0;
  // 平躺：整只顺时针倒下（头朝右），纸背贴地
  const lying = mul(tr(-36 * lie, -(A.halfWidth + 1) * lie), rot((Math.PI / 2) * lie));
  const lift = -(k.lift + k.bob) * REST_H * (1 - lie);
  const whole = mul(tr(0, lift), mul(lying, rot((k.lean + dizzy) * (1 - lie))));
  // 坐下：纸签下沉到地面附近（不压扁纸），其余高度变化按挤压处理
  const sit = k.pose.legs === 'sit' ? 1 : 0;
  const drop = sit * Math.min((1 - k.height) * REST_H, -A.legL[1] * 0.85);
  const sy = 1 + (k.height - 1 + (sit * drop) / REST_H) * (1 - lie);
  const sx = 1 + (k.width - 1) * (1 - lie) * 0.6;
  const body = mul(tr(0, drop), sc(sx, sy));
  const gait = k.pose.gait ? Math.sin(k.swingPhase * Math.PI * 2) * 0.45 : 0;
  const leg = (side: -1 | 1): M => {
    const [px, py] = side < 0 ? A.legL : A.legR;
    let r = side * gait;
    let dy = 0;
    if (k.pose.legs === 'sit') {
      r = -side * 0.95;
      dy = drop - 2;
    } else if (k.pose.legs === 'tuck') {
      r = -side * 0.55;
      dy = -4;
    } else if (k.pose.legs === 'dangle') r = Math.sin(s.poseTime * 6 + side) * 0.18;
    return mul(tr(0, dy), about(px, py, rot(r)));
  };
  const arm = (side: -1 | 1, a: number): M => {
    const [px, py] = side < 0 ? A.armL : A.armR;
    // 抬臂：前臂（右）逆时针向外上举，后臂（左）镜像
    return mul(body, about(px, py, rot(-side * a * ARM_RANGE)));
  };
  // 平躺时双臂收拢贴着纸面
  const armF = k.armF + (-0.35 - k.armF) * lie;
  const armB = k.armB + (-0.55 - k.armB) * lie;
  return { u, whole, body, legL: leg(-1), legR: leg(1), armF: arm(1, armF), armB: arm(-1, armB), armFront: armF > 1.05 };
}

function boxThrough(m: M, l: number, t: number, r: number, b: number, u: number): LocalBox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of [
    [l, t],
    [r, t],
    [l, b],
    [r, b],
  ] as const) {
    const [X, Y] = ap(m, x, y);
    x0 = Math.min(x0, X);
    x1 = Math.max(x1, X);
    y0 = Math.min(y0, Y);
    y1 = Math.max(y1, Y);
  }
  return { left: x0 * u, top: y0 * u, right: x1 * u, bottom: Math.max(0, y1) * u };
}

export function createBookmarkVectorBody(): VectorBody {
  const poses = SOFT_POSE_NAMES.filter((p) => (CORE_POSES as ReadonlyArray<string>).includes(p) || (ACTION_POSES as ReadonlyArray<string>).includes(p));
  const hw = A.halfWidth;
  return {
    poses,
    expressions: [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS],
    markers: CONTACT_MARKERS,
    timing: softPoseTiming,
    box(s) {
      const r = rigOf(s);
      // 碰撞框：纸签加腿（回形针是配饰，不计入）
      return boxThrough(mul(r.whole, r.body), -hw, A.topY, hw, 0, r.u);
    },
    paintBox(s) {
      const r = rigOf(s);
      const clipTop = A.clip[1] - 26;
      return boxThrough(r.whole, -hw - 22, clipTop, hw + 22, 2, r.u);
    },
    head(s) {
      const r = rigOf(s);
      const [x, y] = ap(mul(r.whole, r.body), A.face[0], A.face[1]);
      return { x: x * r.u, y: y * r.u };
    },
    key(s) {
      return s.expression.dominant;
    },
    chains: [RIBBON],
    chainAnchor(_id, s, out) {
      const r = rigOf(s);
      const m = mul(r.whole, r.body);
      const [x, y] = ap(m, A.ribbon.anchor[0], A.ribbon.anchor[1]);
      out.x = x * r.u;
      out.y = y * r.u;
      // 自丝带结斜向外下垂，随整体转动
      out.angle = Math.atan2(m[1], m[0]) + Math.PI * 0.27;
    },
    draw(ctx, s) {
      drawBookmark(ctx, s, rigOf(s));
    },
  };
}

function paint(ctx: CanvasRenderingContext2D, s: VectorDrawState, m: M, u: number, parts: ReadonlyArray<DesignPart | undefined>): void {
  ctx.save();
  ctx.scale(u, u);
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
  for (const p of parts) {
    if (!p) continue;
    const c = compiled(p);
    ctx.globalAlpha = p.opacity ?? 1;
    ctx.beginPath();
    tracePath(ctx, c.cmds);
    if (p.fill) {
      ctx.fillStyle = p.fill.startsWith('#') ? p.fill : s.palette.css(p.fill as 'base');
      ctx.fill();
    }
    if (p.stroke) {
      ctx.strokeStyle = p.stroke.startsWith('#') ? p.stroke : s.palette.css(p.stroke as 'base');
      ctx.lineWidth = p.lineWidth ?? 1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function faceParts(s: VectorDrawState): Array<DesignPart | undefined> {
  const expr = D.expressions[s.expression.dominant] ?? D.expressions['neutral'];
  const closed = s.expression.eyeOpen < 0.5 || s.pose === 'sleep' || s.pose === 'x-curlSleep' || s.pose === 'coverEyes';
  const out: Array<DesignPart | undefined> = [];
  for (const slot of D.faceSlots) {
    let id = expr?.[slot] ?? null;
    if (closed && slot in D.blink) id = D.blink[slot] ?? null;
    out.push(id === null ? undefined : D.face[id]);
  }
  return out;
}

const IRIS: ReadonlySet<FaceSlot> = new Set(['iris', 'irisArc', 'irisLight']);

function drawBookmark(ctx: CanvasRenderingContext2D, s: VectorDrawState, r: Rig): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const { u, whole } = r;
  const body = mul(whole, r.body);
  paint(ctx, s, body, u, D.clipBack);
  paint(ctx, s, mul(whole, r.legL), u, D.legL);
  paint(ctx, s, mul(whole, r.legR), u, D.legR);
  paint(ctx, s, mul(whole, r.armB), u, D.armL);
  if (!r.armFront) paint(ctx, s, mul(whole, r.armF), u, D.armR);
  paint(ctx, s, body, u, D.body);
  paint(ctx, s, body, u, D.knot);
  paint(ctx, s, body, u, D.clipFront);
  // 五官：瞳孔随视线平移
  const face = faceParts(s);
  const gaze = mul(body, tr(s.gaze.eyeX * 3 * A.scale, s.gaze.eyeY * 2.4 * A.scale));
  D.faceSlots.forEach((slot, i) => {
    paint(ctx, s, IRIS.has(slot) ? gaze : body, u, [face[i]]);
  });
  if (r.armFront) paint(ctx, s, mul(whole, r.armF), u, D.armR);
  ctx.restore();
}
