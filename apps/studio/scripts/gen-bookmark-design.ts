/**
 * 从原设定 design/petpack.json（旧 main 分支的书签精灵标准宠物包）生成 src/art/design.ts。
 *
 * 原设定坐标系：身体框架（bodyPivot 原点），y 向下，地面在 y = 33.8（腿底），纸签顶 y = -118.5。
 * 生成结果在角色空间：脚底为原点，站立高度（地面到纸签顶）缩放到 heightPx = 72。
 * 五官、眼皮、眉毛、嘴型按旧渲染器（packages/puppet/src/renderer-svg.js）的几何与表情参数预先展开成静态路径。
 *
 * 用法：node --experimental-strip-types apps/studio/scripts/gen-bookmark-design.ts
 * 只在设定变更时运行；生成文件随仓库提交，宠物包本身不依赖本脚本（脚本放在 Studio 下，复用其 SVG 导入器）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// 开发期脚本：复用 Studio 导入器的 SVG 路径规范化（含弧线转三次贝塞尔）
import { ellipsePath, multiply, normalizePath, type Affine } from '../src/art/svg-path.ts';

const here = dirname(fileURLToPath(import.meta.url));
const PET = join(here, '../../../pets/bookmark');
const pack = JSON.parse(readFileSync(join(PET, 'design/petpack.json'), 'utf8')) as PetPack;

interface Shape {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string | number>>;
}
interface PetPack {
  readonly palette: Readonly<Record<string, string | number>>;
  readonly rig: Readonly<Record<string, number | { x: number; y: number }>>;
  readonly chains: { readonly ribbon: { readonly segments: number; readonly segmentLength: number; readonly anchorX: number; readonly anchorY: number; readonly widths: readonly number[] } };
  readonly parts: Readonly<Record<string, readonly Shape[]>>;
}

const GROUND = 33.8;
const TOP = -118.5;
const HEIGHT_PX = 72;
const K = HEIGHT_PX / (GROUND - TOP);
/** 身体框架 → 角色空间 */
const CHAR: Affine = [K, 0, 0, K, 0, -GROUND * K];

const pal = pack.palette;
const SW = Number(pal['strokeWidth']);

function translate(x: number, y: number): Affine {
  return [1, 0, 0, 1, x, y];
}
function rotate(deg: number): Affine {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
}
function scale(sx: number, sy = sx): Affine {
  return [sx, 0, 0, sy, 0, 0];
}
function chain(...ms: Affine[]): Affine {
  return ms.reduce((a, b) => multiply(a, b));
}
function r3(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}
function pt(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** 颜色：原设定变量 → 色板令牌；其余保留为 #rrggbb 固定色 */
function color(v: string | number | undefined): string | null {
  if (v === undefined || v === 'none') return null;
  const s = String(v);
  if (s === '$body' || s === '$bodyFlat') return 'base';
  if (s === '$bodyShade') return 'shade';
  if (s === '$stroke') return 'outline';
  if (s === '$accent') return 'accent';
  if (s === '$foldShade') return '#DFC4B2'; // 原设定为 #DFC4B2 由 0.52 透明度纵向淡出的渐变，这里取平均不透明度
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
  throw new Error(`未知颜色 ${s}`);
}

interface Part {
  d: string;
  fill?: string;
  stroke?: string;
  lineWidth?: number;
  opacity?: number;
}

/** 原设定的一个 SVG 图元 → 角色空间部件；m 为该部件组在身体框架中的变换 */
function part(shape: Shape, m: Affine): Part {
  const a = shape.attrs;
  let local: Affine = [1, 0, 0, 1, 0, 0];
  let lwScale = 1;
  if (typeof a['transform'] === 'string') {
    const rot = /rotate\(([-\d.]+)\)/.exec(a['transform']);
    const sc = /scale\(([-\d.]+)\)/.exec(a['transform']);
    if (rot) local = multiply(local, rotate(Number(rot[1])));
    if (sc) {
      local = multiply(local, scale(Number(sc[1])));
      lwScale = Number(sc[1]);
    }
  }
  const full = chain(CHAR, m, local);
  const d = shape.tag === 'ellipse' ? ellipsePath(Number(a['cx']), Number(a['cy']), Number(a['rx']), Number(a['ry']), full) : normalizePath(String(a['d']), full);
  const out: Part = { d };
  const fill = color(a['fill']);
  const stroke = color(a['stroke']);
  if (fill) out.fill = fill;
  if (stroke) {
    out.stroke = stroke;
    const w = a['stroke-width'] === '$sw' ? SW : Number(a['stroke-width'] ?? 1);
    out.lineWidth = r3(w * lwScale * K);
  }
  if (a['opacity'] !== undefined) out.opacity = Number(a['opacity']);
  if (fill === '#DFC4B2') out.opacity = 0.3;
  return out;
}

const P = pack.parts;
const rig = pack.rig as Record<string, { x: number; y: number }> & Record<string, number>;
const I: Affine = [1, 0, 0, 1, 0, 0];
const at = (p: { x: number; y: number }): Affine => translate(p.x, p.y);
const parts = (name: string, m: Affine): Part[] => (P[name] ?? []).map((s) => part(s, m));

// —— 身体部件 ——
const body = parts('body', I);
const knot = parts('ribbonKnot', I);
const clipM = at(rig['clipPivot'] as { x: number; y: number });
const clipBack = parts('clipBack', clipM);
const clipFront = parts('clipFront', clipM);
const armL = parts('armL', at(rig['armLPivot'] as { x: number; y: number }));
const armR = parts('armR', at(rig['armRPivot'] as { x: number; y: number }));
const legL = parts('legL', at(rig['legLPivot'] as { x: number; y: number }));
const legR = parts('legR', at(rig['legRPivot'] as { x: number; y: number }));

// —— 五官（旧渲染器 _buildFace 的几何）——
const face = rig['facePivot'] as { x: number; y: number };
const eyeSpan = Number(rig['eyeSpan']);
const mouthY = Number(rig['mouthY']);
const EYE_R = 12.3;
const stroke = (w: number): number => r3(w * K);
const eyeAt = (side: -1 | 1, eScale = 1): Affine => chain(translate(face.x + side * eyeSpan, face.y), scale(eScale));
const both = (f: (side: -1 | 1) => string): string => `${f(-1)} ${f(1)}`;

interface Expr {
  readonly eyeStyle: 'open' | 'closed_sleepy' | 'closed_happy' | 'dizzy';
  readonly upperLid?: number;
  readonly lowerLid?: number;
  readonly lidFlat?: boolean;
  readonly eyeScale?: number;
  readonly pupilScale?: number;
  readonly pupilOffsetX?: number;
  readonly pupilOffsetY?: number;
  readonly blush: number;
  readonly mouth: string;
  readonly mouthScale?: number;
  readonly showBrow?: boolean;
  readonly browY?: number;
  readonly browRot?: number;
  readonly asymBrow?: boolean;
}

const OLD = new Map<string, Expr>((pack as unknown as { expressions: Array<Expr & { name: string }> }).expressions.map((e) => [e.name, e]));
const old = (n: string): Expr => {
  const e = OLD.get(n);
  if (!e) throw new Error(n);
  return e;
};

/** 蓝图表情词表 → 原设定表情（原设定没有的按同一参数语法补齐） */
const EXPRESSIONS: Readonly<Record<string, Expr>> = {
  neutral: old('neutral'),
  happy: old('happy'),
  joy: { eyeStyle: 'closed_happy', blush: 0.6, mouth: 'happy' },
  curious: { eyeStyle: 'open', eyeScale: 1.08, pupilScale: 0.92, pupilOffsetY: -2.2, blush: 0, mouth: 'surprised', mouthScale: 0.75, showBrow: true, browY: -2.4, browRot: 0 },
  focused: old('thinking'),
  surprised: old('surprised'),
  shy: old('shy'),
  sleepy: old('sleepy'),
  annoyed: old('angry'),
  sad: old('sad'),
  dizzy: old('dizzy'),
  love: old('content'),
  'x-proud': old('smug'),
  'x-squint': { eyeStyle: 'open', upperLid: 0.4, lowerLid: 0.3, lidFlat: true, eyeScale: 0.98, pupilScale: 0.9, blush: 0, mouth: 'smile', showBrow: false },
};

/** 凸多边形裁剪（Sutherland–Hodgman）：subject 被 clip 裁剪，clip 须逆时针或顺时针一致 */
function clipPoly(subject: Array<[number, number]>, clip: Array<[number, number]>): Array<[number, number]> {
  let out = subject;
  const area = clip.reduce((s, p, i) => {
    const q = clip[(i + 1) % clip.length] as [number, number];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0);
  const sign = Math.sign(area);
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i] as [number, number];
    const b = clip[(i + 1) % clip.length] as [number, number];
    const inside = (p: [number, number]): boolean => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) >= 0;
    const cross = (p: [number, number], q: [number, number]): [number, number] => {
      const x1 = p[0], y1 = p[1], x2 = q[0], y2 = q[1];
      const x3 = a[0], y3 = a[1], x4 = b[0], y4 = b[1];
      const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
      return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
    };
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j] as [number, number];
      const q = input[(j + 1) % input.length] as [number, number];
      if (inside(q)) {
        if (!inside(p)) out.push(cross(p, q));
        out.push(q);
      } else if (inside(p)) out.push(cross(p, q));
    }
    if (out.length === 0) break;
  }
  return out;
}

function quad(p0: [number, number], c: [number, number], p1: [number, number], n: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  return out;
}

const CIRCLE: Array<[number, number]> = Array.from({ length: 72 }, (_, i) => [Math.cos((i / 72) * Math.PI * 2) * EYE_R, Math.sin((i / 72) * Math.PI * 2) * EYE_R]);

function polyPath(pts: Array<[number, number]>, m: Affine, closed: boolean): string {
  if (pts.length < 2) return '';
  const q = pts.map(([x, y]) => pt(chain(CHAR, m), x, y));
  return `M ${q.map(([x, y]) => `${String(r3(x))} ${String(r3(y))}`).join(' L ')}${closed ? ' Z' : ''}`;
}

/** 一只眼的上 / 下眼皮：纸色遮罩（裁在眼白圆内）与下沿描线 */
function lids(e: Expr, side: -1 | 1): { mask: string; line: string } {
  const m = eyeAt(side, e.eyeScale ?? 1);
  const masks: string[] = [];
  const lines: string[] = [];
  const up = e.upperLid ?? 0;
  const low = e.lowerLid ?? 0;
  if (up > 0.01) {
    const tilt = e.lidFlat ? 0 : -(e.browRot ?? 0) * side * 0.72;
    const tm = chain(translate(0, up * 14), rotate(tilt));
    const curve = quad([-20, -13.2], [0, -11.4], [20, -13.2], 24).map(([x, y]) => pt(tm, x, y));
    const poly: Array<[number, number]> = [pt(tm, -20, -32), pt(tm, 20, -32), ...curve.reverse()];
    masks.push(polyPath(clipPoly(poly, CIRCLE), m, true));
    const line = quad([-15, -13.2], [0, -11.4], [15, -13.2], 24).map(([x, y]) => pt(tm, x, y)).filter(([x, y]) => Math.hypot(x, y) < EYE_R - 0.4);
    lines.push(polyPath(line, m, false));
  }
  if (low > 0.01) {
    const tm = translate(0, -low * 14);
    const curve = quad([-20, 14], [0, 11.2], [20, 14], 24).map(([x, y]) => pt(tm, x, y));
    const poly: Array<[number, number]> = [...curve, pt(tm, 20, 28), pt(tm, -20, 28)];
    masks.push(polyPath(clipPoly(poly, CIRCLE), m, true));
    const line = quad([-15, 14], [0, 11.2], [15, 14], 24).map(([x, y]) => pt(tm, x, y)).filter(([x, y]) => Math.hypot(x, y) < EYE_R - 0.4);
    lines.push(polyPath(line, m, false));
  }
  return { mask: masks.filter(Boolean).join(' '), line: lines.filter(Boolean).join(' ') };
}

const attachments: Record<string, Part> = {};
const keyOf = new Map<string, string>();
/** 去重登记附件：同样的几何与样式只登记一次 */
function reg(prefix: string, p: Part | null): string | null {
  if (!p || !p.d.trim()) return null;
  const sig = JSON.stringify(p);
  const hit = keyOf.get(sig);
  if (hit) return hit;
  let n = 0;
  let id = prefix;
  while (attachments[id]) id = `${prefix}${String(++n)}`;
  attachments[id] = p;
  keyOf.set(sig, id);
  return id;
}

const iris = (e: Expr): Part[] => {
  const ps = e.pupilScale ?? 1;
  const pm = (side: -1 | 1): Affine => chain(eyeAt(side, e.eyeScale ?? 1), translate(e.pupilOffsetX ?? 0, e.pupilOffsetY ?? 0), scale(ps));
  return [
    { d: both((s) => ellipsePath(0, 0.6, 9, 9, chain(CHAR, pm(s)))), fill: '#3A302C' },
    { d: both((s) => normalizePath('M -4.6 5.4 Q 0 8.6 4.6 5.4', chain(CHAR, pm(s)))), stroke: '#8A6F60', lineWidth: stroke(1.6 * ps), opacity: 0.65 },
    { d: both((s) => `${ellipsePath(-2.8, -2.7, 3, 3, chain(CHAR, pm(s)))} ${ellipsePath(3, 2.9, 1.15, 1.15, chain(CHAR, pm(s)))}`), fill: '#FFFFFF' },
  ];
};

const MOUTHS: Readonly<Record<string, ReadonlyArray<Part & { readonly src: string; readonly ell?: readonly number[] }>>> = {
  smile: [{ src: 'M -7.0 -1.4 Q 0 6.0 7.0 -1.4', d: '', stroke: 'outline', lineWidth: 3 }],
  happy: [
    { src: 'M -8.4 -2.0 Q 0 -0.2 8.4 -2.0 C 8.0 8.2 -8.0 8.2 -8.4 -2.0 Z', d: '', fill: '#E56D60', stroke: 'outline', lineWidth: 2.8 },
    { src: 'M -4.8 3.4 Q 0 1.0 4.8 3.4 C 3.4 7.0 -3.4 7.0 -4.8 3.4 Z', d: '', fill: '#F8A99F' },
  ],
  sad: [{ src: 'M -6.8 4.2 Q 0 -2.8 6.8 4.2', d: '', stroke: 'outline', lineWidth: 3 }],
  surprised: [{ src: '', ell: [0, 1.6, 3.6, 4.6], d: '', fill: '#E56D60', stroke: 'outline', lineWidth: 2.7 }],
  angry: [{ src: 'M -6.4 3.4 Q 0 -2.6 6.4 3.4', d: '', stroke: 'outline', lineWidth: 3 }],
  cat: [{ src: 'M -7.2 0 Q -3.6 4.8 0 0.6 Q 3.6 4.8 7.2 0', d: '', stroke: 'outline', lineWidth: 2.9 }],
  wavy: [{ src: 'M -7.6 1 Q -3.8 -2.6 0 1 Q 3.8 4.6 7.6 1', d: '', stroke: 'outline', lineWidth: 2.9 }],
  smug: [{ src: 'M -6.8 1.4 Q 1.0 4.6 7.6 -2.0', d: '', stroke: 'outline', lineWidth: 3 }],
  thinking: [{ src: 'M -4.5 2.0 Q -0.5 0.5 3.5 2.2 Q 5.8 2.8 7.0 0.8', d: '', stroke: 'outline', lineWidth: 2.8 }],
};

function mouth(e: Expr): Part[] {
  const s = e.mouthScale ?? 1;
  const m = chain(CHAR, translate(face.x, face.y + mouthY), scale(s));
  return (MOUTHS[e.mouth] ?? []).map(({ src, ell, ...p }) => {
    const out: Part = { ...p, d: ell ? ellipsePath(ell[0] ?? 0, ell[1] ?? 0, ell[2] ?? 0, ell[3] ?? 0, m) : normalizePath(src, m) };
    if (p.lineWidth) out.lineWidth = stroke(p.lineWidth * s);
    return out;
  });
}

function brows(e: Expr): Part | null {
  if (!e.showBrow) return null;
  const d = both((side) => {
    const asymY = e.asymBrow ? (side === 1 ? -4 : 1.2) : 0;
    const asymRot = e.asymBrow ? (side === 1 ? -18 : 6) : 0;
    const by = -13.4 + (e.browY ?? 0) + asymY;
    const rot = -(e.browRot ?? 0) * side + asymRot;
    return normalizePath('M -6.4 0 Q 0 -1.8 6.4 0', chain(CHAR, eyeAt(side), translate(0, by), rotate(rot)));
  });
  return { d, stroke: 'outline', lineWidth: stroke(2.8) };
}

function closedEyes(e: Expr): Part[] {
  const m = (side: -1 | 1): Affine => chain(CHAR, eyeAt(side));
  if (e.eyeStyle === 'closed_sleepy')
    return [
      { d: both((s) => normalizePath('M -8.0 -0.8 Q 0 6.2 8.0 -0.8', m(s))), stroke: 'outline', lineWidth: stroke(2.8) },
      { d: both((s) => normalizePath(s < 0 ? 'M -8.0 -0.8 L -11.2 -3.2 M -5.2 2.0 L -7.8 4.8' : 'M 8.0 -0.8 L 11.2 -3.2 M 5.2 2.0 L 7.8 4.8', m(s))), stroke: 'outline', lineWidth: stroke(2.1) },
    ];
  if (e.eyeStyle === 'closed_happy') return [{ d: both((s) => normalizePath('M -7.6 1.8 Q 0 -6.2 7.6 1.8', m(s))), stroke: 'outline', lineWidth: stroke(3.1) }];
  if (e.eyeStyle === 'dizzy')
    return [
      {
        d: `${normalizePath('M 0 0 C 0 -2.8 3.5 -2.8 3.5 0 C 3.5 4.4 -4.4 4.4 -4.4 0 C -4.4 -6.0 6.4 -6.0 6.4 0 C 6.4 7.4 -7.4 7.4 -7.4 0.8', m(-1))} ${normalizePath('M -6.4 -6.4 L 6.4 6.4 M 6.4 -6.4 L -6.4 6.4', m(1))}`,
        stroke: 'outline',
        lineWidth: stroke(2.9),
      },
    ];
  return [];
}

function blush(v: number): [Part | null, Part | null] {
  if (v <= 0.01) return [null, null];
  const at2 = (s: -1 | 1, rx: number, ry: number): string => ellipsePath(s * (eyeSpan + 7.5) + face.x, face.y + 13.5, rx, ry, CHAR);
  const o = Math.min(0.85, 0.25 + v * 0.6);
  return [
    { d: `${at2(-1, 11.5, 6.2)} ${at2(1, 11.5, 6.2)}`, fill: String(pal['blush']).toUpperCase(), opacity: r3(o * 0.45) },
    { d: `${at2(-1, 7, 3.8)} ${at2(1, 7, 3.8)}`, fill: String(pal['blush']).toUpperCase(), opacity: r3(o * 0.6) },
  ];
}

/** 每个表情 → 各脸部槽位的附件 id（null 表示隐藏） */
const FACE_SLOTS = ['blush', 'blushCore', 'eyeWhite', 'iris', 'irisArc', 'irisLight', 'lidMask', 'lidLine', 'eyeRing', 'eyesClosed', 'eyesClosedLash', 'brow', 'mouth', 'mouthInner'] as const;
type FaceSlot = (typeof FACE_SLOTS)[number];
const expressionSlots: Record<string, Record<FaceSlot, string | null>> = {};

for (const [name, e] of Object.entries(EXPRESSIONS)) {
  const open = e.eyeStyle === 'open';
  const es = e.eyeScale ?? 1;
  const [b1, b2] = blush(e.blush);
  const [ir, arc, light] = open ? iris(e) : [null, null, null];
  const lid = open ? { mask: both((s) => lids(e, s).mask), line: both((s) => lids(e, s).line) } : { mask: '', line: '' };
  const closed = closedEyes(e);
  const [m1, m2] = mouth(e);
  expressionSlots[name] = {
    blush: reg('blush', b1),
    blushCore: reg('blushCore', b2),
    eyeWhite: open ? reg('eyeWhite', { d: both((s) => ellipsePath(0, 0, EYE_R, EYE_R, chain(CHAR, eyeAt(s, es)))), fill: '#FFFFFF' }) : null,
    iris: reg('iris', ir ?? null),
    irisArc: reg('irisArc', arc ?? null),
    irisLight: reg('irisLight', light ?? null),
    lidMask: lid.mask.trim() ? reg('lidMask', { d: lid.mask.trim(), fill: 'base' }) : null,
    lidLine: lid.line.trim() ? reg('lidLine', { d: lid.line.trim(), stroke: 'outline', lineWidth: stroke(2.4) }) : null,
    eyeRing: open ? reg('eyeRing', { d: both((s) => ellipsePath(0, 0, EYE_R, EYE_R, chain(CHAR, eyeAt(s, es)))), stroke: 'outline', lineWidth: stroke(3.5 * es) }) : null,
    eyesClosed: reg('eyesClosed', closed[0] ?? null),
    eyesClosedLash: reg('eyesClosedLash', closed[1] ?? null),
    brow: reg('brow', brows(e)),
    mouth: reg('mouth', m1 ?? null),
    mouthInner: reg('mouthInner', m2 ?? null),
  };
}
// 眨眼：沿用困倦闭眼的弯月线（不带睫毛）
const blink: Record<string, string | null> = { eyeWhite: null, iris: null, irisArc: null, irisLight: null, lidMask: null, lidLine: null, eyeRing: null, eyesClosedLash: null, eyesClosed: reg('eyesClosed', closedEyes(old('sleepy'))[0] ?? null) };

// —— 锚点（角色空间）——
const cp = (p: { x: number; y: number }): [number, number] => {
  const [x, y] = pt(CHAR, p.x, p.y);
  return [r3(x), r3(y)];
};
const ribbon = pack.chains.ribbon;
const anchors = {
  scale: r3(K),
  paperBottomY: cp({ x: 0, y: 3 })[1],
  foldY: cp({ x: 0, y: -52 })[1],
  topY: cp({ x: 0, y: TOP })[1],
  halfWidth: r3(Number(rig['bodyHalfWidth']) * K),
  face: cp(face),
  eyeSpan: r3(eyeSpan * K),
  armL: cp(rig['armLPivot'] as { x: number; y: number }),
  armR: cp(rig['armRPivot'] as { x: number; y: number }),
  legL: cp(rig['legLPivot'] as { x: number; y: number }),
  legR: cp(rig['legRPivot'] as { x: number; y: number }),
  clip: cp(rig['clipPivot'] as { x: number; y: number }),
  ribbon: { anchor: cp({ x: ribbon.anchorX, y: ribbon.anchorY }), segments: ribbon.segments, segmentLength: r3(ribbon.segmentLength * K), widths: ribbon.widths.map((w) => r3(w * K)) },
  /** 原设定手部中心（相对手臂枢轴，身体框架单位），用于确定手臂骨方向与长度 */
  handR: [r3(19 * K), r3(31 * K)] as [number, number],
};

const palette = { base: String(pal['body']), shade: String(pal['bodyShade']), outline: String(pal['stroke']), accent: String(pal['accent']), accentDark: String(pal['accentDark']), blush: String(pal['blush']) };

const out = `// 由 apps/studio/scripts/gen-bookmark-design.ts 从 design/petpack.json（原设定）生成，请勿手改。
import type { RigColor } from '@pawge/kit-render-2d';

/** 原设定的一个矢量图元（角色空间：脚底为原点，站立高度 72） */
export interface DesignPart {
  readonly d: string;
  readonly fill?: RigColor;
  readonly stroke?: RigColor;
  readonly lineWidth?: number;
  readonly opacity?: number;
}

export type FaceSlot = ${FACE_SLOTS.map((s) => `'${s}'`).join(' | ')};

export interface BookmarkDesign {
  readonly palette: { readonly base: string; readonly shade: string; readonly outline: string; readonly accent: string; readonly accentDark: string; readonly blush: string };
  readonly anchors: {
    readonly scale: number;
    readonly paperBottomY: number;
    readonly foldY: number;
    readonly topY: number;
    readonly halfWidth: number;
    readonly face: readonly [number, number];
    readonly eyeSpan: number;
    readonly armL: readonly [number, number];
    readonly armR: readonly [number, number];
    readonly legL: readonly [number, number];
    readonly legR: readonly [number, number];
    readonly clip: readonly [number, number];
    readonly ribbon: { readonly anchor: readonly [number, number]; readonly segments: number; readonly segmentLength: number; readonly widths: readonly number[] };
    readonly handR: readonly [number, number];
  };
  readonly body: readonly DesignPart[];
  readonly knot: readonly DesignPart[];
  readonly clipBack: readonly DesignPart[];
  readonly clipFront: readonly DesignPart[];
  readonly armL: readonly DesignPart[];
  readonly armR: readonly DesignPart[];
  readonly legL: readonly DesignPart[];
  readonly legR: readonly DesignPart[];
  readonly face: Readonly<Record<string, DesignPart>>;
  readonly faceSlots: readonly FaceSlot[];
  readonly expressions: Readonly<Record<string, Readonly<Record<FaceSlot, string | null>>>>;
  readonly blink: Readonly<Record<string, string | null>>;
}

export const BOOKMARK_DESIGN: BookmarkDesign = ${JSON.stringify(
  { palette, anchors, body, knot, clipBack, clipFront, armL, armR, legL, legR, face: attachments, faceSlots: FACE_SLOTS, expressions: expressionSlots, blink },
  null,
  2,
)};
`;
writeFileSync(join(PET, 'src/art/design.ts'), out);
console.log(`design.ts：${String(Object.keys(attachments).length)} 个脸部附件，${String(Object.keys(expressionSlots).length)} 个表情，K = ${String(r3(K))}`);
