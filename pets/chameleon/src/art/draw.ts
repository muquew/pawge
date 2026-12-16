/**
 * 像素变色龙的程序化像素画（原设定沿用旧 main 分支 packages/puppet/src/pixel-canvas.js 的 drawPixelChameleon）：
 * 绿色身体与侧纹、背脊锯齿、头冠、喉扇、螺旋尾、一大一小两只炮塔眼。
 * 这里把原画法从“直接填 CSS 颜色”改为“写调色板索引”，并按角色规格的 64px 站高整体缩放（K），
 * 结果由 pixel.ts 打包成 PixelPack：躯体帧不含眼珠与嘴，眼珠、闭眼、表情与嘴型各是一张叠加帧，
 * 因此视线、眨眼与表情在运行时独立组合，拟态时所有令牌色一起换色（蓝图 2.4 第 5 条）。
 */

/** 原画坐标（88 × 56 网格）到资产像素的缩放：原画站高约 42 格，× 0.76 ≈ 32 行，pixelScale 2 时恰为 64px */
export const K = 0.76;
/** 资产帧画布（逻辑像素）与原画坐标的偏移 */
export const FRAME_W = 72;
export const FRAME_H = 72;
export const OX = 4;
export const OY = 24;
/** 脚底中心（原画 x ≈ 41；螺旋尾的下沿与脚底齐平，约在原画 y ≈ 56） */
export const ANCHOR = { x: 35, y: 67 } as const;

/** 调色板索引（0 透明）；顺序与 pixel.ts 的 PALETTE 一一对应 */
export const C = {
  outline: 1,
  t0: 2,
  t1: 3,
  t2: 4,
  t3: 5,
  t4: 6,
  t5: 7,
  belly: 8,
  bellyShade: 9,
  bar: 10,
  barDeep: 11,
  stripe: 12,
  spot: 13,
  crest: 14,
  mouth: 15,
  tongue: 16,
  iris: 17,
  pupil: 18,
  glint: 19,
  blush: 20,
} as const;

const TONES = [C.t0, C.t1, C.t2, C.t3, C.t4, C.t5] as const;

function tone(ti: number): number {
  return TONES[Math.max(0, Math.min(5, Math.round(ti)))] ?? C.t2;
}

/** 索引色画布：坐标按原画网格给出，写入时缩放并取整 */
export class Raster {
  readonly px: Uint8Array;
  readonly w: number;
  readonly h: number;

  constructor(w: number = FRAME_W, h: number = FRAME_H) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h);
  }

  /** 直接写资产像素 */
  set(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }

  get(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? (this.px[y * this.w + x] ?? 0) : 0;
  }

  /** 原画坐标的矩形（与原画 px() 一致：位置与尺寸各自取整，至少 1 格） */
  rect(x: number, y: number, w: number, h: number, c: number): void {
    const x0 = Math.round(x * K + OX);
    const y0 = Math.round(y * K + OY);
    const ww = Math.max(1, Math.round(w * K));
    const hh = Math.max(1, Math.round(h * K));
    for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) this.set(x0 + i, y0 + j, c);
  }

  disc(cx: number, cy: number, r: number, c: number): void {
    for (let y = -Math.ceil(r); y <= r; y++) {
      const w = Math.sqrt(Math.max(0, r * r - y * y));
      this.rect(cx - w, cy + y, w * 2 + 1, 1, c);
    }
  }

  seg(x1: number, y1: number, x2: number, y2: number, w: number, c: number): void {
    const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1)));
    for (let i = 0; i <= n; i++) this.rect(x1 + ((x2 - x1) * i) / n - w / 2, y1 + ((y2 - y1) * i) / n - w / 2, w, w, c);
  }

  /** 把 src 中的非透明像素盖上来（dx, dy 为资产像素偏移） */
  blit(src: Raster, dx: number = 0, dy: number = 0): void {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c !== 0) this.set(x + dx, y + dy, c);
      }
  }
}

/** 原画坐标 → 资产像素（取整），用于把眼心对齐到整像素 */
function snapX(x: number): number {
  return (Math.round(x * K + OX) - OX) / K;
}
function snapY(y: number): number {
  return (Math.round(y * K + OY) - OY) / K;
}

const hash2 = (x: number, y: number): number => {
  let n = (x * 73856093) ^ (y * 19349663);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) % 100;
};

const STRIDE = 36;
const DUTY = 0.62;
const REACH = (STRIDE * DUTY) / 2 / 2;

function gaitStep(u0: number): { rel: number; lift: number; planted: boolean } {
  const u = ((u0 % 1) + 1) % 1;
  if (u < DUTY) return { rel: REACH * (1 - (2 * u) / DUTY), lift: 0, planted: true };
  const v = (u - DUTY) / (1 - DUTY);
  const e = v * v * (3 - 2 * v);
  const lift = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.06)), 0.72) * 3.4;
  return { rel: -REACH + 2 * REACH * e, lift, planted: false };
}

export type MouthShape = 'neutral' | 'smile' | 'sad' | 'wavy' | 'o' | 'flat' | 'smug' | 'yawn' | 'blep' | 'open' | 'wide' | 'shot' | 'hold';
export type ArmMode = 'stretch' | 'scratch' | 'wave' | 'cover' | 'up' | 'reach';

/** 一帧躯体的姿态参数（与原画 poseFrame 同义；缺省为站立待机） */
export interface BodyPose {
  readonly t: number;
  readonly bob: number;
  readonly rock: number;
  readonly sit: number;
  readonly sleep: number;
  readonly startle: number;
  readonly air: number;
  readonly landK: number;
  readonly puff: number;
  readonly gulp: number;
  readonly aimDip: number;
  readonly headX: number;
  readonly headY: number;
  readonly tailCurl: number;
  readonly tailSway: number;
  readonly gait: number;
  readonly gaitBlend: number;
  readonly climb: boolean;
  readonly dangle: boolean;
  readonly hang: boolean;
  readonly armUp: boolean;
  readonly armK: number;
  readonly armMode: ArmMode;
  readonly armPhase: number;
  /** 前脚抬起（跺脚） */
  readonly stomp: number;
  /** 1 = 伪装斑点纹（伪装定格） */
  readonly pattern: number;
  /** 背脊与喉扇竖起 */
  readonly flash: boolean;
  /** 嘴型画进躯体帧（张嘴、吐舌、叼着东西）；null = 嘴由表情叠加层画 */
  readonly mouth: MouthShape | null;
  /** 眼睛画进躯体帧（被手挡住或倒挂时）；null = 眼珠由叠加层画 */
  readonly bakeEyes: { readonly lid: number; readonly lookA: readonly [number, number]; readonly lookB: readonly [number, number] } | null;
}

export const IDLE_POSE: BodyPose = {
  t: 0,
  bob: 0,
  rock: 0,
  sit: 0,
  sleep: 0,
  startle: 0,
  air: 0,
  landK: 0,
  puff: 0,
  gulp: 0,
  aimDip: 0,
  headX: 0,
  headY: 0,
  tailCurl: 0.75,
  tailSway: 0,
  gait: 0,
  gaitBlend: 0,
  climb: false,
  dangle: false,
  hang: false,
  armUp: false,
  armK: 1,
  armMode: 'stretch',
  armPhase: 0,
  stomp: 0,
  pattern: 0,
  flash: false,
  mouth: null,
  bakeEyes: null,
};

const DROP = 6;

/** 头部关键点（原画坐标）：大眼 A、小眼 B 的眼心与嘴角；叠加层的五官偏移由它们推出 */
export interface HeadPoints {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly mx: number;
  readonly my: number;
}

export function headPoints(p: BodyPose): HeadPoints {
  const by = p.bob + DROP;
  const lean = p.rock * 0.5 + p.headX;
  const sitDrop = p.sit * 2.6;
  return {
    ax: snapX(67 + lean + p.headX),
    ay: snapY(18.2 + by + sitDrop + p.headY + p.aimDip * 0.6),
    bx: snapX(54.6 + lean * 0.6 + p.headX * 0.8),
    by: snapY(11.6 + by + sitDrop + p.headY * 0.9),
    mx: 79.6 + lean + p.headX,
    my: 24.8 + by + sitDrop + p.headY + p.aimDip,
  };
}

/** 资产像素下的五官偏移（相对待机），供片段 face 使用 */
export function faceOffset(p: BodyPose): readonly [number, number] {
  const a = headPoints(p);
  const b = headPoints(IDLE_POSE);
  return [Math.round((a.ax - b.ax) * K), Math.round((a.ay - b.ay) * K)];
}

/** 眼眶（不含眼珠）：深色描边圆、分层明暗与转塔纹 */
function socket(r: Raster, ex: number, ey: number, rad: number, far: boolean): void {
  const base = far ? 4 : 3;
  const lit = far ? 2 : 1;
  const hi = far ? 1 : 0;
  const deep = far ? 5 : 4;
  r.disc(ex, ey + 0.9, rad + 1.1, C.outline);
  r.disc(ex, ey, rad + 0.7, tone(base));
  r.disc(ex - rad * 0.18, ey - rad * 0.3, rad * 0.74, tone(lit));
  r.disc(ex - rad * 0.34, ey - rad * 0.46, rad * 0.4, tone(hi));
  for (let gy = -rad; gy <= rad; gy += 1.7)
    for (let gx = -rad; gx <= rad; gx += 1.7) {
      const d = Math.hypot(gx, gy);
      if (d > rad - 0.4 || d < rad * 0.34) continue;
      const h = hash2(Math.round(ex + gx) * 3, Math.round(ey + gy) * 5);
      if (h < 34) r.rect(ex + gx, ey + gy, 1.5, 1.5, tone(d > rad * 0.72 ? deep : base));
      else if (h > 88) r.rect(ex + gx, ey + gy, 1.4, 1.4, tone(lit));
    }
  for (let a = 0; a < Math.PI * 2; a += 0.26) r.rect(ex + Math.cos(a) * (rad - 0.2), ey + Math.sin(a) * (rad - 0.2), 1.6, 1.6, ((a * 3) | 0) % 2 ? tone(base) : tone(deep));
}

export type EyeStyle = 'none' | 'happy' | 'focused' | 'angry' | 'sad' | 'dizzy';

/**
 * 眼珠（含转塔环、瞳孔、高光与随眼珠移动的眼睑）：lid 0 睁开 → 1 闭上；
 * 画在 (ex, ey) 为眼心、视线为 0 的位置，运行时由木偶按视线整像素平移。
 */
export function pupil(r: Raster, ex: number, ey: number, rad: number, far: boolean, lid: number, pupilK: number, style: EyeStyle, look: readonly [number, number] = [0, 0]): void {
  const base = far ? 4 : 3;
  const lit = far ? 2 : 1;
  const deep = far ? 5 : 4;
  const ax = ex + look[0] * rad * 0.36;
  const ay = ey + look[1] * rad * 0.36;
  if (lid > 0.8) {
    for (let a = Math.PI * 0.1; a <= Math.PI * 0.9; a += 0.14) r.rect(ax + Math.cos(a) * rad * 0.44, ay + Math.sin(a) * rad * 0.3 - rad * 0.05, 1.8, 1.8, C.outline);
    r.rect(ax - rad * 0.42, ay - rad * 0.3, rad * 0.84, 1.3, tone(base));
    return;
  }
  for (const rr of [0.58, 0.82])
    for (let a = 0; a < Math.PI * 2; a += 0.3) {
      const rx = ax + Math.cos(a) * rad * rr;
      const ry = ay + Math.sin(a) * rad * rr;
      if (Math.hypot(rx - ex, ry - ey) > rad - 0.3) continue;
      if (hash2(Math.round(rx * 2), Math.round(ry * 2)) < 62) r.rect(rx, ry, 1.4, 1.4, tone(Math.sin(a) > 0.25 ? deep : base));
    }
  const open = Math.max(0.12, 1 - lid * 0.88);
  const ringR = Math.max(far ? 1.05 : 1.5, rad * (far ? 0.33 : 0.4) * Math.min(1.18, pupilK) * (0.55 + 0.45 * open));
  for (let a = 0; a < Math.PI * 2; a += 0.24) r.rect(ax + Math.cos(a) * ringR, ay + Math.sin(a) * ringR * (0.45 + 0.55 * open), 1.7, 1.7, ((a * 4) | 0) % 2 ? tone(deep) : tone(base));
  const apR = Math.max(far ? 0.5 : 0.9, rad * (far ? 0.17 : 0.26) * pupilK * open);
  r.disc(ax, ay, apR + (far ? 0.35 : 0.7), C.outline);
  if (!far) r.disc(ax, ay, apR, C.iris);
  if (!far && style === 'dizzy') {
    r.rect(ax - 1.2, ay - 0.5, 2.4, 1.0, C.glint);
    r.rect(ax - 0.5, ay - 1.2, 1.0, 2.4, C.glint);
  } else {
    r.disc(ax, ay, Math.max(0.55, apR * 0.68), far ? C.outline : C.pupil);
    if (!far) r.rect(ax - apR * 0.55, ay - apR * 0.7, 1.1, 1.1, C.glint);
  }
  if (lid > 0.08) {
    const droopH = lid * ringR * 1.15;
    for (let gx = -ringR; gx <= ringR; gx += 1.5) {
      const edge = Math.sqrt(Math.max(0, ringR * ringR - gx * gx));
      r.rect(ax + gx, ay - edge - 0.6, 1.6, Math.min(droopH, edge + droopH * 0.4), tone(base));
    }
  }
  if (!far && (style === 'happy')) {
    for (let a = Math.PI * 1.08; a <= Math.PI * 1.92; a += 0.13) r.rect(ax + Math.cos(a) * ringR * 1.25, ay + Math.sin(a) * ringR * 0.72 + ringR * 0.85, 1.6, 1.6, C.outline);
    r.rect(ax - ringR * 1.1, ay + ringR * 0.95, ringR * 2.2, rad * 0.3, tone(lit));
  }
}

/** 眉线（钉在眼眶上，不随眼珠移动）：专注 / 生气压低，难过上挑 */
export function brow(r: Raster, ex: number, ey: number, rad: number, style: EyeStyle): void {
  if (style === 'focused' || style === 'angry') {
    const slope = style === 'angry' ? 0.48 : 0.3;
    for (let i = -rad; i <= rad; i += 1.4) {
      const edgeY = ey - rad * 0.98 + ((i + rad) / (2 * rad)) * rad * slope;
      r.rect(ex + i, ey - rad - 0.6, 1.7, Math.max(1, edgeY - (ey - rad - 0.6)), tone(3));
      r.rect(ex + i, edgeY, 1.7, 1.2, C.outline);
    }
  } else if (style === 'sad') {
    for (let i = -rad; i <= rad; i += 1.4) r.rect(ex + i, ey - rad * 0.72 - ((i + rad) / (2 * rad)) * rad * 0.28, 1.6, 1.2, C.outline);
  }
}

export function blush(r: Raster, h: HeadPoints): void {
  const dx = h.ax - 67;
  const dy = h.ay - 18.2 - DROP;
  for (let x = 61; x <= 67; x++) for (let y = 26; y <= 28; y++) if (hash2(x * 3, y * 7) < 55) r.rect(x + dx, y + DROP + dy, 1.5, 1.3, C.blush);
}

/** 嘴（原画坐标，(mx, my) 为嘴角）：中性嘴线也在这里，躯体帧只画下颌线 */
export function mouth(r: Raster, mx: number, my: number, shape: MouthShape): void {
  const line = (f: (i: number) => number): void => {
    for (let i = 0; i < 10; i++) r.rect(mx - i, my + f(i), 1.2, 1.2, C.outline);
  };
  switch (shape) {
    case 'sad':
      line((i) => Math.sin((i / 10) * Math.PI) * 1.4);
      return;
    case 'wavy':
      line((i) => Math.sin(i * 1.15) * 1.1);
      return;
    case 'flat':
      r.rect(mx - 9.5, my + 0.3, 9.5, 1.4, C.outline);
      return;
    default:
      line((i) => -Math.sin((i / 10) * Math.PI) * 1.1);
  }
  switch (shape) {
    case 'open':
    case 'wide': {
      const w = shape === 'wide' ? 1.5 : 1;
      r.rect(mx - 7.2, my + 1, 7.4, 3.4 * w, C.mouth);
      r.rect(mx - 2.0, my + 2.4, 2.6, 2.0 * w, C.tongue);
      r.rect(mx - 7.2, my + 1 + 3.4 * w - 0.5, 7.4, 1, C.outline);
      return;
    }
    case 'shot':
      // 弹射的一瞬：嘴张到最大，舌根粗粗地顶出嘴外（长舌头本身由技能画在覆盖层）
      r.rect(mx - 7.2, my + 1, 7.4, 5.1, C.mouth);
      r.rect(mx - 7.2, my + 5.6, 7.4, 1, C.outline);
      r.rect(mx - 3.0, my + 2.0, 9.5, 3.4, C.outline);
      r.rect(mx - 2.6, my + 2.5, 9.0, 2.4, C.tongue);
      return;
    case 'smile':
      r.rect(mx - 6.4, my + 0.9, 6.2, 2.2, C.mouth);
      r.rect(mx - 4.6, my + 2.2, 3.4, 1.4, C.tongue);
      r.rect(mx - 6.4, my + 3.0, 6.2, 1, C.outline);
      r.rect(mx - 10.6, my - 1.9, 1.7, 1.7, C.outline);
      r.rect(mx - 9.6, my - 1.0, 1.5, 1.5, C.outline);
      return;
    case 'smug':
      r.rect(mx - 10.6, my - 2.1, 1.7, 1.7, C.outline);
      r.rect(mx - 9.4, my - 1.1, 1.5, 1.5, C.outline);
      return;
    case 'o':
      r.disc(mx - 3.4, my + 1.7, 2.1, C.outline);
      r.disc(mx - 3.4, my + 1.7, 1.45, C.mouth);
      r.rect(mx - 4.1, my + 2.2, 1.6, 1.2, C.tongue);
      return;
    case 'yawn':
      r.disc(mx - 4.4, my + 2.4, 3.2, C.outline);
      r.disc(mx - 4.4, my + 2.4, 2.5, C.mouth);
      r.rect(mx - 6.2, my + 3.8, 3.8, 1.7, C.tongue);
      r.rect(mx - 7.2, my + 5.6, 6.4, 1.1, C.outline);
      return;
    case 'blep':
      // 舌尖露在嘴外：一小截粉色从嘴角垂下来
      r.rect(mx - 1.6, my + 0.6, 2.6, 2.4, C.tongue);
      r.rect(mx - 1.6, my + 2.8, 2.6, 0.9, C.outline);
      return;
    case 'hold':
      // 嘴里叼着东西：嘴角鼓起
      r.rect(mx - 3.4, my + 0.2, 3.2, 2.2, C.outline);
      return;
    default:
  }
}

/** 一帧躯体（不含眼珠与嘴，除非 pose 要求画进来） */
export function drawBody(r: Raster, P: BodyPose): void {
  const by = P.bob + DROP;
  const tailBy = P.bob + 1.5;
  const lean = P.rock * 0.5 + P.headX;
  const sitK = P.sit;
  const sleepK = P.sleep;
  const startleK = P.startle;
  const airK = P.air;
  const landK = P.landK;
  const patK = P.pattern;

  // —— 螺旋尾 ——
  {
    const curl = P.tailCurl;
    const sway = P.tailSway;
    const pts: Array<readonly [number, number]> = [];
    for (let i = 0; i <= 22; i++) {
      const k = i / 22;
      const e = k * k * (3 - 2 * k);
      const lag = Math.sin(P.t / 780 - k * 2.6) * 0.9 * k + sway * k * k;
      pts.push([21.5 - e * 13.5 + lag * 0.4, 33.8 + tailBy + Math.sin(k * Math.PI * 0.62) * 5.2 + k * 1.6 + lag * 0.55]);
    }
    const tcx = 11.6 + sway * 0.35;
    const tcy = 45.4 + tailBy;
    const turns = 0.85 + curl * 0.85;
    const r0 = 8.6 - curl * 1.1;
    for (let i = 1; i <= 64; i++) {
      const k = i / 64;
      const a = -Math.PI * 0.78 - k * turns * Math.PI * 2;
      const rr = r0 * (1 - k * 0.74);
      const lag = Math.sin(P.t / 780 - 2.6 - k * 3.4) * (0.5 + k * 1.1) + sway * (0.5 + k * 0.8);
      pts.push([tcx + Math.cos(a) * rr + lag * 0.45, tcy + Math.sin(a) * rr * 0.92 + lag * 0.4]);
    }
    const tailW = (i: number): number => 1.15 + 5.3 * Math.pow(1 - i / (pts.length - 1), 0.78);
    pts.forEach((pt, i) => {
      const w = tailW(i) + 1.5;
      r.rect(pt[0] - w / 2, pt[1] - w / 2 + 0.55, w, w, C.outline);
    });
    pts.forEach((pt, i) => {
      const w = tailW(i);
      const band = i % 9 === 4 || i % 9 === 5;
      r.rect(pt[0] - w / 2, pt[1] - w / 2, w, w, band ? C.bar : tone(2));
      if (w > 2.6) {
        r.rect(pt[0] - w / 2, pt[1] - w / 2, w, Math.max(1, w * 0.3), tone(1));
        r.rect(pt[0] - w / 2, pt[1] + w / 2 - Math.max(1, w * 0.28), w, Math.max(1, w * 0.28), tone(4));
      }
      if (i % 6 === 3 && w > 1.9) {
        const q = pts[Math.min(pts.length - 1, i + 1)] ?? pt;
        const dx = q[0] - pt[0];
        const dy = q[1] - pt[1];
        const m = Math.hypot(dx, dy) || 1;
        r.seg(pt[0] - (dy / m) * w * 0.42, pt[1] + (dx / m) * w * 0.42, pt[0] + (dy / m) * w * 0.42, pt[1] - (dx / m) * w * 0.42, 1.15, band ? C.barDeep : tone(5));
      }
      if (i % 5 === 2 && w > 3.2) r.rect(pt[0] - 0.6, pt[1] - 0.6, 1.3, 1.3, band ? C.barDeep : tone(3));
    });
  }

  // —— 腿（远侧先画） ——
  const blend = P.gaitBlend;
  const foot = (hipX: number, hipY: number, phaseOff: number, far: boolean, front: boolean, lift0 = 0): void => {
    const step = gaitStep(P.gait + phaseOff);
    const idleStep = !P.dangle && sitK < 0.5 && !P.hang && sleepK < 0.5 ? Math.pow(Math.max(0, Math.sin(P.t / 1050 + phaseOff * 6.1 + (far ? 1.7 : 0))), 10) : 0;
    const hangSway = P.hang ? Math.sin(P.t / 340 + phaseOff * 6.28) * 3.2 : 0;
    const rel = step.rel * (P.climb ? 0.92 : 1);
    const lift = step.lift * (P.climb ? 0.8 : 1);
    const gaitFx = hipX + rel + (far ? -1.6 : 0.8);
    const gaitFy = (far ? 51.1 : 52.4) - lift;
    const idleFx =
      hipX + idleStep * 1.8 + hangSway + (P.climb ? (far ? -2.4 : 2.4) : 0) + sitK * 2.5 + (front ? 1 : -1) * (landK * 2.4 + startleK * 1.7 + airK * 2.6) - sleepK * (front ? 2.4 : -1.2) + lift0 * 2.2;
    const idleFy = 52.4 - idleStep * 2.6 + (P.dangle || P.hang ? 2.6 + Math.sin(P.t / 300 + phaseOff * 6.28) * 1.9 : 0) - sitK * 1.2 - airK * 3.4 - sleepK * 2.5 - lift0 * 7;
    const fx = idleFx + (gaitFx - idleFx) * blend;
    const fy = idleFy + (gaitFy - idleFy) * blend;
    const hy = hipY + by + sitK * 2.4 + sleepK * 3.4;
    const bow = (2.7 + lift * blend * 0.7 + lift0 * 1.5) * (front ? 1 : -1);
    const kx = (hipX + fx) / 2 + bow;
    const ky = hy + (fy - hy) * 0.44 - lift * blend * 0.42;
    const ti = far ? 4 : 2;
    const tiD = far ? 5 : 4;
    r.seg(hipX, hy + 0.8, kx, ky + 0.8, 6.0, C.outline);
    r.seg(kx, ky + 0.8, fx, fy - 0.2, 4.3, C.outline);
    r.seg(hipX, hy, kx, ky, 4.6, tone(ti));
    r.disc(hipX, hy + 0.4, 2.5, tone(ti));
    r.seg(hipX - 0.6, hy - 1.7, kx - 0.6, ky - 1.7, 2.0, tone(ti - 1));
    r.seg(hipX + 0.8, hy + 2.2, kx + 0.8, ky + 2.2, 1.8, tone(tiD));
    for (let i = 1; i <= 3; i++) r.rect(hipX + ((kx - hipX) * i) / 4 - 0.5, hy + ((ky - hy) * i) / 4 - 0.5, 1.1, 1.1, tone(tiD));
    r.seg(kx, ky, fx, fy, 3.3, tone(ti));
    r.seg(kx - 0.4, ky - 1.0, fx - 0.4, fy - 1.0, 1.4, tone(ti - 1));
    r.disc(kx, ky, 2.0, tone(ti));
    const curlToe = !step.planted && blend > 0.3 ? 1.5 : 0;
    const toeD = far ? 5 : 4;
    const toeL = far ? 3 : 2;
    r.rect(fx - 4.3, fy - 1.5 - curlToe * 0.3, 4.0, 2.6, C.outline);
    r.rect(fx - 3.9, fy - 1.2 - curlToe * 0.3, 3.3, 2.0, tone(toeD));
    r.rect(fx - 3.5, fy - 1.2 - curlToe * 0.3, 1.7, 1.0, tone(toeL));
    r.rect(fx + 0.2, fy - 1.5 - curlToe * 0.3, 4.0, 2.6, C.outline);
    r.rect(fx + 0.6, fy - 1.2 - curlToe * 0.3, 3.3, 2.0, tone(toeD));
    r.rect(fx + 1.0, fy - 1.2 - curlToe * 0.3, 1.7, 1.0, tone(toeL));
    r.rect(fx - 1.2, fy - 2.3, 2.4, 1.8, tone(ti));
  };

  if (!P.armUp) foot(57, 34, 0.5, true, true);
  foot(28, 34, 0.1, true, false);

  // —— 身体轮廓（扫描线填充） ——
  const puff = P.puff;
  const gulp = P.gulp;
  const aimDip = P.aimDip;
  const headDx = P.headX;
  const headDy = P.headY;
  const sitDrop = sitK * 2.6;
  const outline = (
    [
      [16, 33], [15, 29], [16.5, 24],
      [22, 18.8], [30, 15.8], [39, 14.5], [46, 15.0],
      [50, 16.4], [54, 19],
      [55, 13.5], [57.5, 8], [61, 5.8],
      [64.5, 7.8], [66.5, 12],
      [70, 15.5], [74, 18],
      [77.5, 20], [80, 22], [79.6, 24.8],
      [76.5, 27], [71.5, 28],
      [68, 32], [62, 36],
      [53, 38.6], [43, 39.4],
      [34, 38.4], [24, 36.8],
    ] as const
  ).map(([x, y]): readonly [number, number] => {
    const headK = x > 54 ? 1 : x > 44 ? 0.5 : 0.2;
    const fanK = x > 58 && x < 76 && y > 24 ? 1 : 0;
    const puffY = puff * (y > 25 ? 2.6 : -1.5) * (x > 26 && x < 72 ? 1 : 0.3) + puff * fanK * 2.2;
    const gulpY = gulp * fanK * 2.4;
    const curlX = -sleepK * (x > 54 ? 2.6 : x > 40 ? 0.8 : 0) + startleK * (x > 54 ? 0.9 : 0);
    const curlY = sleepK * (x > 54 ? 3.4 : x > 40 ? 1.4 : -0.8) - startleK * (x > 54 ? 1.7 : 0.4);
    const headY = x > 54 ? headDy : x > 44 ? headDy * 0.4 : 0;
    return [x + lean * headK + puff * fanK * 1.2 + curlX, y + by + sitDrop + puffY + gulpY + curlY + headY + (x > 68 ? aimDip : 0)];
  });

  const rowSpan = (y: number): readonly [number, number] | null => {
    let lo = 1e9;
    let hi = -1e9;
    for (let i = 0; i < outline.length; i++) {
      const p1 = outline[i] ?? [0, 0];
      const p2 = outline[(i + 1) % outline.length] ?? [0, 0];
      if ((p1[1] <= y && p2[1] > y) || (p2[1] <= y && p1[1] > y)) {
        const x = p1[0] + ((y - p1[1]) / (p2[1] - p1[1])) * (p2[0] - p1[0]);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
    return hi > lo ? [lo, hi] : null;
  };

  const spans: Array<readonly [number, number] | null> = [];
  const colTop = new Map<number, number>();
  const colBot = new Map<number, number>();
  for (let y = 1; y <= 56; y++) {
    const s = rowSpan(y + 0.5);
    spans[y] = s;
    if (s)
      for (let x = Math.ceil(s[0]); x <= s[1]; x++) {
        if (!colTop.has(x)) colTop.set(x, y);
        colBot.set(x, y);
      }
  }

  const bars = [25, 35, 45];
  for (let y = 1; y <= 56; y++) {
    const span = spans[y];
    if (!span) continue;
    const [x0, x1] = span;
    for (let x = Math.floor(x0); x <= x1; x++) {
      const top = colTop.get(x) ?? y;
      const bot = colBot.get(x) ?? y;
      const yy = y - DROP - headDy * (x > 54 ? 1 : 0);
      if (x <= x0 + 0.7 || x >= x1 - 1.3 || y <= top + 0.4 || y >= bot - 0.4) {
        r.rect(x, y, 1, 1, C.outline);
        continue;
      }
      const depth = Math.max(1, bot - top);
      const t = (y - top) / depth;
      let ti = Math.round(t * 4.4 + ((x + y) % 2 ? 0.2 : -0.2));
      if (y === top + 1 && x < 55) ti = Math.min(ti, 1);
      if (y >= bot - 2) ti = Math.max(ti, 4);
      if (x >= 55 && yy <= 16) ti += x < 62 - (yy - 6) * 0.3 ? 1 : -1;
      if (x >= 70 && yy <= 21 && y < top + 4) ti -= 1;
      if (x >= 63 && x < 74 && yy >= 24) ti += 1;
      if (yy >= 17 && yy <= 37 && x < 56) {
        const row = (yy / 3.5) | 0;
        const u = (x + (row % 2) * 2.2) % 4.4;
        const v = yy % 3.5;
        if (v > 2.4 && u > 0.3 && u < 4.1) ti += 1;
        else if (v < 0.6 && u > 1.4 && u < 3.0 && hash2(x, Math.round(yy)) < 60) ti -= 1;
      }
      if (x >= 55 && yy <= 17 && (x + Math.round(yy) * 2) % 6 === 0) ti += 1;
      if (x >= 55 && yy <= 12 && hash2(x, Math.round(yy)) < 24) ti -= 1;
      const hs = hash2(x * 3, y * 3);
      if (hs < 3) ti -= 1;
      else if (hs > 97) ti += 1;
      let c = tone(ti);
      if (yy >= 18 && yy <= 37 && x < 56)
        for (const bx of bars) {
          const slant = (yy - 27) * 0.15;
          const half = 1.9 - Math.abs(yy - 27) * 0.04;
          const d = Math.abs(x - (bx + slant));
          if (patK > 0.5) {
            // 伪装斑点纹：竖条变成两团斑块
            const sd = ((x - bx) / 3.3) ** 2 + ((yy - 23) / 3.1) ** 2;
            const sd2 = ((x - bx - 2) / 2.5) ** 2 + ((yy - 31) / 2.5) ** 2;
            if (sd < 1 || sd2 < 1) c = C.bar;
          } else if (d < half && hash2(bx | 0, Math.round(yy)) > 14) c = d > half - 1.0 ? C.barDeep : C.bar;
          const sd = ((x - bx - slant) / 1.7) ** 2 + ((yy - 27) / 2.7) ** 2;
          if (sd < 1) c = C.spot;
        }
      if (x >= 18 && x <= 54) {
        const sy = 28 + Math.round(Math.sin(((x - 18) / 36) * Math.PI) * 1.5);
        if (Math.round(yy) === sy && x % 10 !== 9) c = C.stripe;
        if (Math.round(yy) === sy + 2 && x % 6 === 2) c = C.stripe;
      }
      if (x < 58 && y >= bot - 5 && yy > 32 && !(y === bot - 5 && x % 2 === 0)) {
        c = Math.round(yy) % 3 === 0 || x % 5 === 0 ? C.bellyShade : C.belly;
        if (y >= bot - 2) c = C.bellyShade;
      }
      if (x >= 60 && x <= 71 && yy >= 28 && yy <= 36 && (x - Math.round(yy)) % 4 === 0) c = C.bar;
      r.rect(x, y, 1, 1, c);
    }
  }

  // —— 背脊锯齿 ——
  for (let i = 0; i < 11; i++) {
    const x = 18.5 + i * 3.35;
    const topY = colTop.get(Math.round(x)) ?? 17;
    const hgt = (2.2 + Math.sin((i / 10) * Math.PI) * 1.8 + (P.flash ? 1.2 : 0) + Math.sin(P.t / 720 + i * 0.9) * 0.25) * (1 - sleepK * 0.45) + startleK * 1.7;
    for (let rr = 0; rr < hgt; rr++) {
      const w = Math.max(1.0, 3.4 - rr * 1.05);
      r.rect(x + (3.4 - w) / 2 - rr * 0.45, topY - 1 - rr, w, 1, rr > hgt - 1.4 ? C.outline : C.crest);
    }
    r.rect(x + 0.3, topY - 1, 1, Math.max(1, hgt - 1.2), tone(1));
  }

  const hp = headPoints(P);
  const hx = lean + headDx;
  const hy = by + sitDrop + headDy;

  // —— 头冠脊 ——
  for (let i = 0; i <= 8; i++) {
    const k = i / 8;
    r.rect(61.5 + k * 9 + hx, 7.2 + k * k * 9.5 + hy, 1.6, 1.3, tone(0));
    r.rect(60.6 - k * 4.6 + lean * 0.8 + headDx, 7.6 + k * 7.5 + hy, 1.4, 1.3, C.outline);
  }

  // —— 喉扇 ——
  if (puff > 0.12)
    for (let x = 59; x <= 72; x++) {
      const botY = colBot.get(Math.round(x + hx)) ?? 35 + by + sitDrop;
      const depth = puff * Math.max(0, 6.2 - Math.abs(x - 65.5) * 0.62);
      if (depth < 0.8) continue;
      r.rect(x + hx, botY - 0.5, 1.7, depth, x % 3 === 0 ? C.barDeep : tone(1));
      r.rect(x + hx, botY + depth - 1.2, 1.7, 1.2, C.outline);
    }
  const fan = (P.flash ? 4.8 : 3.0) + puff * 2.4;
  for (let i = 0; i < 8; i++) {
    const x = 59.5 + i * 1.75 + hx;
    const botY = colBot.get(Math.round(x)) ?? 35;
    const h = fan - Math.abs(i - 3.5) * 0.5;
    r.rect(x, botY, 1.5, h, C.crest);
    r.rect(x, botY + h - 1, 1.5, 1, C.outline);
  }

  // —— 下颌线、鼻孔、眼脊与颊纹（嘴线本身由表情层或 pose.mouth 画） ——
  const mx = hp.mx;
  const my = hp.my;
  r.rect(mx - 9.5, my + 1.7, 8.5, 1, tone(4));
  if (P.mouth) mouth(r, mx, my, P.mouth);
  r.rect(mx - 2.4, my - 3.6, 1.6, 1.6, C.outline);
  for (let i = 0; i < 6; i++) r.rect(mx - 3 - i * 1.5, my - 5.2 - i * 0.9, 1.5, 1.2, tone(0));
  for (let i = 0; i < 12; i++) r.rect(54.6 + Math.sin((i / 11) * Math.PI) * 1.5 + lean * 0.5 + headDx * 0.5, 18 + i * 1.4 + by + sitDrop + headDy * 0.6, 1.3, 1.5, tone(5));
  for (let i = 0; i < 8; i++) r.rect(63 + i * 1.5 + hx, 25.8 - Math.sin((i / 7) * Math.PI) * 1.2 + hy + aimDip * 0.5, 1.5, 1.2, tone(4));

  // —— 炮塔眼眶（眼珠是叠加层；被挡住或倒挂时画进来） ——
  socket(r, hp.bx, hp.by, 2.5, true);
  socket(r, hp.ax, hp.ay, 6.6, false);
  for (let i = 0; i < 7; i++) r.rect(62 + i * 1.6 + hx, 12 - Math.sin((i / 6) * Math.PI) * 1.3 + hy, 1.7, 1.3, tone(0));
  if (P.bakeEyes) {
    pupil(r, hp.bx, hp.by, 2.5, true, P.bakeEyes.lid, 1, 'none', P.bakeEyes.lookB);
    pupil(r, hp.ax, hp.ay, 6.6, false, P.bakeEyes.lid, 1, 'none', P.bakeEyes.lookA);
  }

  // —— 前臂：抬起（伸懒腰 / 挠头 / 挥手 / 捂眼 / 欢呼）或着地 ——
  if (P.armUp) {
    const k = P.armK;
    const sx = 55 + lean;
    const sy = 35 + by + sitDrop;
    let tx = 64 + lean;
    let ty = 17 + by;
    switch (P.armMode) {
      case 'scratch':
        tx = 58.5 + lean + Math.sin(P.armPhase * Math.PI * 2) * 1.7;
        ty = 10.5 + by + sitDrop + Math.cos(P.armPhase * Math.PI * 2) * 1.3;
        break;
      case 'stretch':
        tx = 75 + lean;
        ty = 49.5;
        break;
      case 'wave':
        // 前脚抬到下巴前面左右摆（变色龙的腿短，举过头顶反而别扭）
        tx = 71 + lean + Math.sin(P.armPhase * Math.PI * 2) * 2.6;
        ty = 25 + by + sitDrop - Math.abs(Math.cos(P.armPhase * Math.PI * 2)) * 2;
        break;
      case 'cover':
        tx = hp.ax - 1;
        ty = hp.ay - 0.5;
        break;
      case 'up':
        tx = 68 + lean;
        ty = 19 + by + sitDrop;
        break;
      case 'reach':
        tx = 76 + lean;
        ty = 30 + by + sitDrop;
        break;
    }
    const hx2 = sx + (tx - sx) * k;
    const hy2 = sy + (ty - sy) * k;
    const ex2 = (sx + hx2) / 2 + 4.5 * k;
    const ey2 = (sy + hy2) / 2 + 2;
    r.seg(sx, sy + 0.8, ex2, ey2 + 0.8, 6.2, C.outline);
    r.seg(ex2, ey2 + 0.8, hx2, hy2 + 0.8, 4.6, C.outline);
    r.seg(sx, sy, ex2, ey2, 4.8, tone(2));
    r.seg(ex2, ey2, hx2, hy2, 3.5, tone(2));
    r.seg(sx - 1, sy - 1, ex2 - 1, ey2 - 1, 1.7, tone(1));
    r.rect(hx2 - 3.6, hy2 - 1.8, 3.6, 2.8, tone(4));
    r.rect(hx2 + 0.8, hy2 - 1.8, 3.6, 2.8, tone(4));
    r.rect(hx2 - 0.9, hy2 - 3.2, 2.2, 1.9, tone(3));
  } else foot(57 - 2, 36, 0, false, true, P.stomp);
  foot(26, 35.5, 0.6, false, false);
}

/** 把整帧顺时针转 90°（头朝下、尾朝上：用尾巴倒挂），底边落在锚点行、水平居中于锚点 */
export function rotateHanging(src: Raster): Raster {
  let x0 = src.w;
  let y0 = src.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++)
      if (src.get(x, y) !== 0) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  const out = new Raster(src.w, src.h);
  if (x1 < 0) return out;
  const w = y1 - y0 + 1;
  const h = x1 - x0 + 1;
  const ox = ANCHOR.x - Math.floor(w / 2);
  const oy = ANCHOR.y - h;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = src.get(x, y);
      if (c !== 0) out.set(ox + (y1 - y), oy + (x - x0), c);
    }
  return out;
}
