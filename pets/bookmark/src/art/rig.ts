/**
 * 书签精灵 · 2D 骨骼方案（P4.1 候选）：纸签躯干是一条蒙皮路径（髋 → 躯干 → 头三段平滑弯折、零接缝），
 * 折角、回形针、顶孔、小字与五官是挂在骨骼上的刚性矢量附件，顶孔垂一条 Verlet 丝带流苏。
 * 骨骼与全部姿态片段沿用 kit-render-2d 的占位骨骼包（同一套骨骼 id），这里替换外形并调整骨骼比例；
 * 片段的细化（私有姿态、技能动作）在 P4.2 完成。所有附件都在角色空间书写，再按静止姿态换算到骨骼局部空间。
 */
import type { CharacterSpec } from '@pawge/contracts';
import { buildPlaceholderRigPack, parsePath, type RigAttachment, type RigBone, type RigClip, type RigPackV1, type RigSlot } from '@pawge/kit-render-2d';
import { ACTION_POSES, CORE_POSES } from '@pawge/vocab';

type M = readonly [number, number, number, number, number, number];

const UP = -Math.PI / 2;
const DOWN = Math.PI / 2;

/** 站立高度 72：脚 0、髋 -20、躯干 -22 ~ -42、头 -42 ~ -72（纸签上半） */
const BONES: ReadonlyArray<RigBone> = [
  { id: 'root', parent: null, x: 0, y: 0, rotation: 0, length: 0 },
  { id: 'hip', parent: 'root', x: 0, y: -20, rotation: UP, length: 2 },
  { id: 'body', parent: 'hip', x: 2, y: 0, rotation: 0, length: 20 },
  { id: 'head', parent: 'body', x: 20, y: 0, rotation: 0, length: 30 },
  { id: 'eyes', parent: 'head', x: 13, y: 1.5, rotation: 0, length: 0 },
  { id: 'armU', parent: 'body', x: 16, y: 13, rotation: Math.PI, length: 9 },
  { id: 'armL', parent: 'armU', x: 9, y: 0, rotation: 0, length: 9 },
  { id: 'legL', parent: 'root', x: -6, y: -20, rotation: DOWN, length: 18 },
  { id: 'legR', parent: 'root', x: 6, y: -20, rotation: DOWN, length: 18 },
];

function mul(a: M, b: M): M {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}

function inv(m: M): M {
  const det = m[0] * m[3] - m[1] * m[2];
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

function restWorld(): Map<string, M> {
  const out = new Map<string, M>();
  for (const b of BONES) {
    const c = Math.cos(b.rotation);
    const s = Math.sin(b.rotation);
    const local: M = [c, s, -s, c, b.x, b.y];
    const parent = b.parent === null ? undefined : out.get(b.parent);
    out.set(b.id, parent ? mul(parent, local) : local);
  }
  return out;
}

const WORLD = restWorld();

/** 把角色空间的路径改写到骨骼局部空间（只含 M / L / Q / C / Z 与数字） */
function onBone(bone: string, d: string): string {
  const m = WORLD.get(bone);
  if (!m) throw new Error(`unknown bone ${bone}`);
  const k = inv(m);
  const tokens = d.trim().split(/[\s,]+/);
  const out: string[] = [];
  let pending: number | null = null;
  for (const t of tokens) {
    if (/^[MLQCZ]$/i.test(t)) {
      out.push(t);
      continue;
    }
    const v = Number(t);
    if (pending === null) {
      pending = v;
      continue;
    }
    const x = k[0] * pending + k[2] * v + k[4];
    const y = k[1] * pending + k[3] * v + k[5];
    out.push(fmt(x), fmt(y));
    pending = null;
  }
  return out.join(' ');
}

function fmt(v: number): string {
  const r = Math.round(v * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
}

function ellipseOn(bone: string, cx: number, cy: number, rx: number, ry: number): string {
  const kx = rx * 0.5523;
  const ky = ry * 0.5523;
  return onBone(
    bone,
    `M ${String(cx + rx)} ${String(cy)} C ${String(cx + rx)} ${String(cy + ky)} ${String(cx + kx)} ${String(cy + ry)} ${String(cx)} ${String(cy + ry)} ` +
      `C ${String(cx - kx)} ${String(cy + ry)} ${String(cx - rx)} ${String(cy + ky)} ${String(cx - rx)} ${String(cy)} ` +
      `C ${String(cx - rx)} ${String(cy - ky)} ${String(cx - kx)} ${String(cy - ry)} ${String(cx)} ${String(cy - ry)} ` +
      `C ${String(cx + kx)} ${String(cy - ry)} ${String(cx + rx)} ${String(cy - ky)} ${String(cx + rx)} ${String(cy)} Z`,
  );
}

// —— 纸签躯干：角色空间，蒙皮权重按高度在 髋 / 躯干 / 头 之间平滑过渡 ——
const PAPER_D = 'M -15 -20 L -15 -40 L -15 -64 Q -15 -72 -7 -72 L 5 -72 L 15 -62 L 15 -40 L 15 -20 Z';

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function paperWeights(): Array<Array<readonly [string, number]>> {
  const out: Array<Array<readonly [string, number]>> = [];
  for (const cmd of parsePath(PAPER_D)) {
    for (let j = 0; j + 1 < cmd.pts.length; j += 2) {
      const up = -(cmd.pts[j + 1] ?? 0); // 离地高度
      const head = smooth(38, 48, up);
      const hip = 1 - smooth(20, 30, up);
      const body = Math.max(0, 1 - head - hip);
      const w: Array<readonly [string, number]> = [];
      if (hip > 0.001) w.push(['hip', round3(hip)]);
      if (body > 0.001) w.push(['body', round3(body)]);
      if (head > 0.001) w.push(['head', round3(head)]);
      const sum = w.reduce((s, x) => s + x[1], 0);
      out.push(w.map(([b, v]) => [b, round3(v / sum)] as const));
    }
  }
  return out;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function attachments(): Record<string, RigAttachment> {
  return {
    paper: { type: 'skinnedPath', d: PAPER_D, weights: paperWeights(), fill: 'base', stroke: 'outline', lineWidth: 2.2 },
    fold: { type: 'path', d: onBone('head', 'M 5 -72 L 5 -62 L 15 -62 Z'), fill: 'shade', stroke: 'outline', lineWidth: 1.8 },
    hole: { type: 'path', d: ellipseOn('head', -5, -67.5, 1.4, 1.4), fill: null, stroke: 'outline', lineWidth: 1.2 },
    clip: { type: 'path', d: onBone('head', 'M -9 -66 L -9 -75 Q -9 -78 -6.5 -78 Q -4 -78 -4 -75 L -4 -67 Q -4 -65.5 -5.3 -65.5 Q -6.6 -65.5 -6.6 -67 L -6.6 -74'), fill: null, stroke: 'outline', lineWidth: 1.4 },
    text: { type: 'path', d: onBone('body', 'M -9 -38 L 9 -38 M -9 -33.5 L 9 -33.5 M -9 -29 L 2 -29'), fill: null, stroke: 'shade', lineWidth: 1.6 },
    leg: { type: 'path', d: 'M 0 0 L 17 0', stroke: 'outline', lineWidth: 2.2 },
    foot: { type: 'ellipse', cx: 17.5, cy: 1.8, rx: 1.8, ry: 3.6, fill: 'outline' },
    arm: { type: 'path', d: 'M 0 0 L 9 0', stroke: 'outline', lineWidth: 2.2 },
    hand: { type: 'ellipse', cx: 9.5, cy: 0, rx: 2.6, ry: 2.6, fill: 'base', stroke: 'outline', lineWidth: 1.5 },
    // 眼睛挂在 eyes 骨上（随视线平移）；形状在角色空间书写后换算
    eyesOpen: { type: 'path', d: `${ellipseOn('eyes', -4.5, -55, 1.6, 2.2)} ${ellipseOn('eyes', 6.5, -55, 1.6, 2.2)}`, fill: 'outline' },
    eyesWide: { type: 'path', d: `${ellipseOn('eyes', -4.5, -55, 2, 2.8)} ${ellipseOn('eyes', 6.5, -55, 2, 2.8)}`, fill: 'outline' },
    eyesCurious: { type: 'path', d: `${ellipseOn('eyes', -4.5, -55, 1.6, 2.2)} ${ellipseOn('eyes', 6.5, -55.3, 1.9, 2.6)}`, fill: 'outline' },
    eyesHappy: { type: 'path', d: onBone('eyes', 'M -6.8 -54 Q -4.5 -57.5 -2.2 -54 M 4.2 -54 Q 6.5 -57.5 8.8 -54'), fill: null, stroke: 'outline', lineWidth: 1.6 },
    eyesClosed: { type: 'path', d: onBone('eyes', 'M -6.8 -55 Q -4.5 -53 -2.2 -55 M 4.2 -55 Q 6.5 -53 8.8 -55'), fill: null, stroke: 'outline', lineWidth: 1.6 },
    eyesSquint: { type: 'path', d: `${onBone('eyes', 'M -7 -58.2 L -2 -57.6 M 4 -57.6 L 9 -58.2')} ${ellipseOn('eyes', -4.5, -54.8, 1.7, 0.9)} ${ellipseOn('eyes', 6.5, -54.8, 1.7, 0.9)}`, fill: 'outline', stroke: 'outline', lineWidth: 1.4 },
    eyesAnnoyed: { type: 'path', d: `${onBone('eyes', 'M -7 -58.8 L -2 -57.2 M 4 -57.2 L 9 -58.8')} ${ellipseOn('eyes', -4.5, -54.6, 1.6, 1.4)} ${ellipseOn('eyes', 6.5, -54.6, 1.6, 1.4)}`, fill: 'outline', stroke: 'outline', lineWidth: 1.4 },
    eyesSad: { type: 'path', d: `${onBone('eyes', 'M -7 -58 L -2 -59.2 M 4 -59.2 L 9 -58')} ${ellipseOn('eyes', -4.5, -55, 1.5, 2)} ${ellipseOn('eyes', 6.5, -55, 1.5, 2)}`, fill: 'outline', stroke: 'outline', lineWidth: 1.4 },
    eyesDizzy: { type: 'path', d: onBone('eyes', 'M -6.5 -56.5 L -2.5 -53.5 M -6.5 -53.5 L -2.5 -56.5 M 4.5 -56.5 L 8.5 -53.5 M 4.5 -53.5 L 8.5 -56.5'), fill: null, stroke: 'outline', lineWidth: 1.5 },
    eyesLove: { type: 'path', d: onBone('eyes', 'M -4.5 -52.5 C -8 -55 -6.5 -58.5 -4.5 -56.5 C -2.5 -58.5 -1 -55 -4.5 -52.5 Z M 6.5 -52.5 C 3 -55 4.5 -58.5 6.5 -56.5 C 8.5 -58.5 10 -55 6.5 -52.5 Z'), fill: 'accent', stroke: 'outline', lineWidth: 1 },
    mouth: { type: 'path', d: onBone('head', 'M -0.2 -50 Q 1 -49 2.2 -50'), fill: null, stroke: 'outline', lineWidth: 1.4 },
    mouthSmile: { type: 'path', d: onBone('head', 'M -1 -50.3 Q 1 -48 3 -50.3'), fill: null, stroke: 'outline', lineWidth: 1.4 },
    mouthOpen: { type: 'path', d: ellipseOn('head', 1, -49.6, 1.6, 1.8), fill: 'outline' },
    mouthFrown: { type: 'path', d: onBone('head', 'M -1 -49 Q 1 -51 3 -49'), fill: null, stroke: 'outline', lineWidth: 1.4 },
    mouthProud: { type: 'path', d: onBone('head', 'M -1 -50 Q 1.5 -48.6 3.6 -51.4'), fill: null, stroke: 'outline', lineWidth: 1.4 },
    cheeks: { type: 'path', d: `${ellipseOn('head', -8.5, -51.5, 2.4, 1.3)} ${ellipseOn('head', 10.5, -51.5, 2.4, 1.3)}`, fill: 'accent', opacity: 0.45 },
  };
}

const SLOTS: ReadonlyArray<RigSlot> = [
  { id: 'legL', bone: 'legL', attachment: 'leg' },
  { id: 'legR', bone: 'legR', attachment: 'leg' },
  { id: 'footL', bone: 'legL', attachment: 'foot' },
  { id: 'footR', bone: 'legR', attachment: 'foot' },
  { id: 'paper', bone: 'body', attachment: 'paper' },
  { id: 'fold', bone: 'head', attachment: 'fold' },
  { id: 'hole', bone: 'head', attachment: 'hole' },
  { id: 'text', bone: 'body', attachment: 'text' },
  { id: 'cheeks', bone: 'head', attachment: null },
  { id: 'eyes', bone: 'eyes', attachment: 'eyesOpen' },
  { id: 'mouth', bone: 'head', attachment: 'mouth' },
  { id: 'clip', bone: 'head', attachment: 'clip' },
  { id: 'armU', bone: 'armU', attachment: 'arm' },
  { id: 'armL', bone: 'armL', attachment: 'arm' },
  { id: 'hand', bone: 'armL', attachment: 'hand' },
];

const EXPRESSIONS: NonNullable<RigPackV1['expressions']> = {
  neutral: {},
  happy: { eyes: 'eyesHappy', mouth: 'mouthSmile', cheeks: 'cheeks' },
  joy: { eyes: 'eyesHappy', mouth: 'mouthOpen', cheeks: 'cheeks' },
  curious: { eyes: 'eyesCurious', mouth: 'mouthOpen' },
  focused: { eyes: 'eyesSquint' },
  surprised: { eyes: 'eyesWide', mouth: 'mouthOpen' },
  shy: { eyes: 'eyesClosed', mouth: 'mouthSmile', cheeks: 'cheeks' },
  sleepy: { eyes: 'eyesClosed' },
  annoyed: { eyes: 'eyesAnnoyed', mouth: 'mouthFrown' },
  sad: { eyes: 'eyesSad', mouth: 'mouthFrown' },
  dizzy: { eyes: 'eyesDizzy', mouth: 'mouthOpen' },
  love: { eyes: 'eyesLove', mouth: 'mouthSmile', cheeks: 'cheeks' },
  'x-proud': { eyes: 'eyesHappy', mouth: 'mouthProud', cheeks: 'cheeks' },
  'x-squint': { eyes: 'eyesSquint', mouth: 'mouth' },
};

/** 书签精灵的 RigPack：全部必备与动作姿态（`lick` 沿 fallback 回退到 grab），私有姿态在 P4.2 补齐前沿 fallback 回退 */
export function buildBookmarkRigPack(character: CharacterSpec): RigPackV1 {
  const poses = [...CORE_POSES, ...ACTION_POSES].filter((p) => p !== 'lick');
  const base = buildPlaceholderRigPack(character, { poses });
  // 躺下与睡觉：纸签整张平躺（绕髋前倒 90°，髋后移让整张纸落在脚底附近），双脚翘起
  const flat = (dur: number): RigClip => ({
    duration: dur,
    loop: true,
    bones: {
      hip: { translate: [[0, -24, 5]], rotate: [[0, Math.PI / 2]] },
      body: { rotate: [[0, 0, 'smooth'], [dur / 2, 0.025, 'smooth'], [dur, 0, 'smooth']] },
      legL: { rotate: [[0, -1.1]] },
      legR: { rotate: [[0, -1.3]] },
    },
  });
  const clips: Record<string, RigClip> = { ...base.clips, lie: flat(3), sleep: flat(3.6) };
  return {
    ...base,
    clips,
    bones: BONES,
    slots: SLOTS,
    attachments: attachments(),
    expressions: EXPRESSIONS,
    blink: { eyes: 'eyesClosed' },
    gaze: { bone: 'eyes', rangeX: 1.2, rangeY: 0.8 },
    chains: [
      { id: 'tassel', bone: 'head', x: 27, y: -13.5, angle: Math.PI + 0.3, segments: 6, segmentLength: 4.5, restAngle: 0.06, stiffness: 0.1, damping: 0.9, gravityScale: 0.9, maxBend: 0.9, width: [3, 1.2], token: 'accent', layer: 'back' },
    ],
  };
}
