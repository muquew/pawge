/**
 * 像素变色龙的像素画（2026-12 从零重新设计，设定见 pets/chameleon/design/）。
 *
 * 头、身体、尾巴、腿是逐像素手绘的部件（下面的字符网格），每一帧按姿态参数把部件整像素平移、
 * 换腿形后拼起来；抬起的前腿按肩到手的位置现画一段带描边的粗线。
 * 剪影的三处记号：高高的圆顶头冠、凸出的炮塔大眼、一圈半的螺旋尾；侧身一道亮黄纵纹、背上三枚暗斑。
 * 光从左上来：每个部件左上沿一档亮色，右下沿一档暗色，描边一像素。
 *
 * 结果由 pixel.ts 打包成 PixelPack：躯体帧不含眼珠与表情嘴，眼珠、闭眼、表情与嘴型各是一张叠加帧，
 * 视线、眨眼与表情在运行时独立组合，拟态时所有令牌色一起换色（蓝图 2.4 第 5 条）。
 */

export const FRAME_W = 72;
export const FRAME_H = 72;
/** 脚底中心 */
export const ANCHOR = { x: 35, y: 67 } as const;

/** 调色板索引（0 透明）；顺序与 pixel.ts 的 CHAMELEON_PIXEL_PALETTE 一一对应 */
export const C = {
  outline: 1,
  hi: 2,
  base: 3,
  shade: 4,
  deep: 5,
  stripe: 6,
  spot: 7,
  turret: 8,
  mouth: 9,
  tongue: 10,
  iris: 11,
  pupil: 12,
  glint: 13,
  blush: 14,
} as const;

/** 网格字符 → 调色板索引 */
const INK: Readonly<Record<string, number>> = {
  O: C.outline,
  h: C.hi,
  b: C.base,
  s: C.shade,
  d: C.deep,
  y: C.stripe,
  p: C.spot,
  t: C.turret,
};
/** 远侧的腿整体压暗一档 */
const FAR: Readonly<Record<string, string>> = { h: 'b', b: 's', s: 'd', t: 'd' };

/** 索引色画布（资产像素） */
export class Raster {
  readonly px: Uint8Array;
  readonly w: number;
  readonly h: number;

  constructor(w: number = FRAME_W, h: number = FRAME_H) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h);
  }

  set(x: number, y: number, c: number): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi >= 0 && yi >= 0 && xi < this.w && yi < this.h) this.px[yi * this.w + xi] = c;
  }

  get(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? (this.px[y * this.w + x] ?? 0) : 0;
  }

  /** 把 src 中的非透明像素盖上来（dx, dy 为资产像素偏移） */
  blit(src: Raster, dx: number = 0, dy: number = 0): void {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c !== 0) this.set(x + dx, y + dy, c);
      }
  }

  /** 画一张字符网格：shear(row) 给出每行的水平错位（腿迈步用），from 起跳过前几行（坐下时腿藏进身体） */
  sprite(g: readonly string[], ox: number, oy: number, opts: { far?: boolean; shear?: (row: number) => number; from?: number } = {}): void {
    for (let j = opts.from ?? 0; j < g.length; j++) {
      const row = g[j] ?? '';
      const dx = opts.shear ? Math.round(opts.shear(j)) : 0;
      for (let i = 0; i < row.length; i++) {
        let ch = row[i] ?? '.';
        if (ch === '.') continue;
        if (opts.far === true) ch = FAR[ch] ?? ch;
        const c = INK[ch];
        if (c !== undefined) this.set(ox + i + dx, oy + j, c);
      }
    }
  }
}

// —— 部件（逐像素手绘，光从左上来） ——

/** 头：后上方的圆顶头冠、中前部的炮塔大眼（眼珠是叠加层，这里只画眼眶与环纹）、长长的一道笑嘴 */
const HEAD = [
  '....OOOO...............',
  '...OhhhhO..............',
  '..OhhsbbbO.............',
  '..OhbsbbbO.............',
  '.OhbbsbbbbO............',
  '.OhbbbsbbbOOOOO........',
  'OhbbbbbbbOhhhhtO.......',
  'OhbbbbbbOhhbbbstO......',
  'ObbbbbbbOhbbbbbsO......',
  'ObbbbbbbOhbbbbbsO......',
  'ObbbbbbbOtbbbbbsOOO....',
  'ObbbbbbbOtsbbbssObhO...',
  'ObbbbbbbbOtsssObbbbsO..',
  '.ObbbbbbbbOOOOObbbbbsO.',
  '.ObbbbbbbObbbbbbbbsssO.',
  '..OsbbbbbbOOOOOOOOOOO..',
  '...OOsbbbbbbssssOOO....',
  '.....OOssssssOOO.......',
  '.......OOOOOO..........',
] as const;

/** 身体：拱起的背、侧身一道亮黄纵纹、背上三枚暗斑 */
const BODY = [
  '........OOOOOOO.........',
  '.....OOOhhhhhhhOOO......',
  '...OOhhhhbbbbbbbhhOO....',
  '..OhhhbbbbbbbbbbbbbhO...',
  '.OhhbbppbbbppbbbppbbbO..',
  '.OhbbbppbbbppbbbppbbbbO.',
  'OhbbbbbbbbbbbbbbbbbbbbO.',
  'OhbbbbbbbbbbbbbbbbbbbbbO',
  'ObbbyyyyyyyyyyyyyyyybbbO',
  'ObyybbyyyyyyyyyyyybbyyyO',
  'ObbbbbbbbbbbbbbbbbbbbssO',
  '.ObbbbbbbbbbbbbbbbbbssO.',
  '.OOsbbbbbbbbbbbbbssssO..',
  '...OOsssssssssssssOOO...',
  '.....OOOOOOOOOOOOO......',
] as const;

/** 伪装定格：纵纹与暗斑散成三团斑块 */
const BODY_CAMO = [
  '........OOOOOOO.........',
  '.....OOOhhhhhhhOOO......',
  '...OOhhhhbbbbbbbhhOO....',
  '..OhhhbyybbbbbbbbbbhO...',
  '.OhhbyyyybbbbbbbyybbbO..',
  '.OhbbyyyybbbbbbyyyybbbO.',
  'OhbbbbyybbbbbbbyyyybbbO.',
  'OhbbbbbbbbyyybbbyybbbbbO',
  'ObbbbbbbbyyyyybbbbbbbbbO',
  'ObbbbbbbbyyyyybbbbbbbbbO',
  'ObbbbbbbbbyyybbbbbbbbssO',
  '.ObbbbbbbbbbbbbbbbbbssO.',
  '.OOsbbbbbbbbbbbbbssssO..',
  '...OOsssssssssssssOOO...',
  '.....OOOOOOOOOOOOO......',
] as const;

/** 螺旋尾（卷紧，待机）与松开的尾巴（跳跃、伸懒腰）；尾根在右上，接进身体后部 */
const TAIL = [
  '.....OOOOOOOOOOOO',
  '...OOhhhhhhhhhhhh',
  '..OhhbbbbbbbbbbbO',
  '.OhbbsOOOOOOOOOO.',
  '.ObbsO...........',
  'OhbsO..OOOO......',
  'ObbO..OhhbbO.....',
  'ObbO.OhbOObsO....',
  'ObbO.ObO.ObsO....',
  'ObbsO.OO.ObsO....',
  '.ObbsOOOOOssO....',
  '..OsssssssssO....',
  '...OOOOOOOOO.....',
] as const;
const TAIL_LOOSE = [
  '..........OOOOOOO',
  '.......OOOhhhhhhh',
  '.....OOhhhbbbbbbO',
  '....OhhbbsOOOOOO.',
  '...OhbbsOO.......',
  '..OhbsOO.........',
  '..ObbO...........',
  '.ObbO....OOO.....',
  '.ObbO...ObhbO....',
  '.ObbsO..OOsbO....',
  '..ObbsOOOssO.....',
  '...OOssssOO......',
  '.....OOOO........',
] as const;

/** 腿：前腿肘向后、后腿膝向前，脚是两趾的钳形 */
const LEG_FRONT = ['.OOO..', 'OhbbO.', 'ObbsO.', '.ObbO.', '..ObO.', '..ObO.', '.OObOO', '.ObbsO', '.OO.OO'] as const;
const LEG_HIND = ['..OOO.', '.OhbbO', '.ObbsO', '.ObbO.', '.ObO..', '.ObO..', 'OObOO.', 'ObbsO.', 'OO.OO.'] as const;
const LEG_ROWS = LEG_FRONT.length;

/** 喉囊：鼓起、吞咽、竖起炫耀时挂在下巴下面 */
const DEWLAP = ['.OOOOO.', 'OhbbbsO', 'ObbbssO', '.OsssO.', '..OOO..'] as const;

/** 远侧小眼的眼丘：从额顶探出，下半截被头挡住 */
const FAR_TURRET = ['.OOO.', 'OhbbO', 'ObbsO', 'ObssO', '.OOO.'] as const;

/** 部件在待机帧里的位置（左上角，资产像素） */
const AT = {
  head: [38, 36],
  body: [22, 48],
  tail: [8, 51],
  legFrontNear: [39, 58],
  legHindNear: [25, 58],
  legFrontFar: [36, 58],
  legHindFar: [21, 58],
  dewlap: [43, 51],
} as const;

/** 炮塔大眼（近侧）与远侧小眼（从额顶探出半个眼丘）的眼心（资产像素，待机）；r 是眼眶半径 */
export const EYE_A: { readonly x: number; readonly y: number; readonly r: number } = { x: AT.head[0] + 12, y: AT.head[1] + 9, r: 4 };
export const EYE_B: { readonly x: number; readonly y: number; readonly r: number } = { x: AT.head[0] + 13, y: AT.head[1] + 3, r: 1.5 };
/** 吻尖那一格（嘴线在它左下一行向后延伸 MOUTH_LEN 格） */
const MOUTH_TIP = { x: AT.head[0] + 21, y: AT.head[1] + 14 } as const;
const MOUTH_LEN = 11;

// —— 姿态 ——

export type MouthShape = 'neutral' | 'smile' | 'sad' | 'wavy' | 'o' | 'flat' | 'smug' | 'yawn' | 'blep' | 'open' | 'wide' | 'shot' | 'hold';
export type ArmMode = 'stretch' | 'scratch' | 'wave' | 'cover' | 'up' | 'reach';

/** 一帧躯体的姿态参数（缺省为站立待机）；位移单位是资产像素 */
export interface BodyPose {
  /** 尾巴余波的时间（毫秒） */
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
  /** 喉囊竖起炫耀 */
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

/** 一帧里身体与头的整像素位移 */
interface Rig {
  readonly bodyY: number;
  readonly headX: number;
  readonly headY: number;
  /** 腿藏进身体的行数（坐、趴、睡） */
  readonly tuck: number;
}

function rigOf(p: BodyPose): Rig {
  const tuck = Math.round(p.sit * 2 + p.sleep * 3 + p.landK);
  const bodyY = Math.round(p.bob) + tuck;
  return {
    bodyY,
    tuck,
    headX: Math.round(p.rock * 0.6 + p.headX - p.sleep + p.startle * 0.6),
    headY: bodyY + Math.round(p.headY + p.aimDip * 1.2 + p.sleep * 2 - p.startle * 1.5),
  };
}

/** 头部关键点（资产像素）：大眼 A、小眼 B 的眼心与吻尖 */
export interface HeadPoints {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly mx: number;
  readonly my: number;
}

export function headPoints(p: BodyPose): HeadPoints {
  const g = rigOf(p);
  return { ax: EYE_A.x + g.headX, ay: EYE_A.y + g.headY, bx: EYE_B.x + g.headX, by: EYE_B.y + g.headY, mx: MOUTH_TIP.x + g.headX, my: MOUTH_TIP.y + g.headY };
}

/** 资产像素下的五官偏移（相对待机），供片段 face 使用 */
export function faceOffset(p: BodyPose): readonly [number, number] {
  const a = headPoints(p);
  const b = headPoints(IDLE_POSE);
  return [a.ax - b.ax, a.ay - b.ay];
}

// —— 步态 ——

const DUTY = 0.62;
const REACH = 2;

function gaitStep(u0: number): { rel: number; lift: number } {
  const u = ((u0 % 1) + 1) % 1;
  if (u < DUTY) return { rel: REACH * (1 - (2 * u) / DUTY), lift: 0 };
  const v = (u - DUTY) / (1 - DUTY);
  const e = v * v * (3 - 2 * v);
  return { rel: -REACH + 2 * REACH * e, lift: Math.sin(Math.PI * v) * 2 };
}

/** 一条腿：脚的水平错位（迈步、悬空乱蹬）按行线性分配，抬脚整体上移 */
function drawLeg(r: Raster, P: BodyPose, g: Rig, front: boolean, far: boolean, phase: number, lift0 = 0): void {
  const [ox, oy] = front ? (far ? AT.legFrontFar : AT.legFrontNear) : far ? AT.legHindFar : AT.legHindNear;
  const step = gaitStep(P.gait + phase);
  const blend = P.gaitBlend;
  const swing = P.hang || P.dangle ? Math.sin(P.t / 300 + phase * 6.28) * 1.4 : 0;
  // 脚相对髋的水平错位（资产像素）
  let foot = step.rel * blend + swing + (front ? 1 : -1) * (P.air * 2 + P.landK) + (P.climb ? (far ? -1 : 1) : 0);
  if (P.sit > 0.5) foot += front ? 1 : -1;
  let lift = step.lift * blend + lift0 * 4;
  // 悬空（拖拽、倒挂、跳跃）：脚离地垂着
  const airborne = P.dangle || P.hang || P.air > 0.5;
  if (airborne) lift = Math.max(lift, 1 + Math.abs(Math.cos(P.t / 300 + phase * 6.28)));
  const tuck = airborne ? 0 : g.tuck;
  r.sprite(front ? LEG_FRONT : LEG_HIND, ox, oy - Math.round(lift) + (airborne ? g.bodyY : 0), { far, from: tuck, shear: (row) => (foot * row) / (LEG_ROWS - 1) });
}

/** 抬起的前腿：肩到手现画一段带描边的粗线，手是一团钳形 */
function drawArm(r: Raster, P: BodyPose, g: Rig): void {
  const k = P.armK;
  const sx = AT.body[0] + 19;
  const sy = AT.body[1] + 9 + g.bodyY;
  const hp = headPoints(P);
  let tx: number;
  let ty: number;
  switch (P.armMode) {
    case 'scratch':
      tx = hp.ax - 7 + Math.sin(P.armPhase * Math.PI * 2);
      ty = hp.ay - 6 + Math.cos(P.armPhase * Math.PI * 2);
      break;
    case 'stretch':
      tx = sx + 9;
      ty = AT.legFrontNear[1] + LEG_ROWS - 2;
      break;
    case 'wave':
      // 变色龙腿短：前脚抬到吻部下方左右摆，不举过头
      tx = sx + 12 + Math.sin(P.armPhase * Math.PI * 2);
      ty = sy - 1 - Math.abs(Math.cos(P.armPhase * Math.PI * 2)) * 2;
      break;
    case 'cover':
      tx = hp.ax;
      ty = hp.ay + 1;
      break;
    case 'up':
      tx = sx + 11;
      ty = sy - 4;
      break;
    case 'reach':
      tx = sx + 13;
      ty = sy;
      break;
  }
  const hx = sx + (tx - sx) * k;
  const hy = sy + (ty - sy) * k;
  limb(r, [
    [sx, sy],
    [(sx + hx) / 2 + 2 * k, (sy + hy) / 2 + 2],
    [hx, hy],
  ]);
}

/** 带描边的粗线（半径约 1.6 像素）＋ 末端的小手 */
function limb(r: Raster, pts: ReadonlyArray<readonly [number, number]>): void {
  const R = 1.6;
  const hand = pts[pts.length - 1] ?? [0, 0];
  const inside = (x: number, y: number): boolean => {
    if (Math.hypot(x - hand[0], y - hand[1]) <= R + 0.9) return true;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] ?? [0, 0];
      const b = pts[i] ?? [0, 0];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const l2 = ex * ex + ey * ey || 1;
      const k = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / l2));
      if (Math.hypot(x - a[0] - ex * k, y - a[1] - ey * k) <= R) return true;
    }
    return false;
  };
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - 4));
  const x1 = Math.min(r.w - 1, Math.ceil(Math.max(...xs) + 4));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - 4));
  const y1 = Math.min(r.h - 1, Math.ceil(Math.max(...ys) + 4));
  const m = (x: number, y: number): boolean => inside(x, y);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (!m(x, y)) continue;
      const edge = !m(x - 1, y) || !m(x + 1, y) || !m(x, y - 1) || !m(x, y + 1);
      r.set(x, y, edge ? C.outline : !m(x - 1, y - 2) ? C.hi : C.base);
    }
}

/** 一帧躯体（不含眼珠与表情嘴，除非 pose 要求画进来） */
export function drawBody(r: Raster, P: BodyPose): void {
  const g = rigOf(P);
  const wag = Math.round(Math.sin(P.t / 780) * 0.6);
  // 1. 尾巴（最后面）
  r.sprite(P.tailCurl < 0.5 ? TAIL_LOOSE : TAIL, AT.tail[0] + Math.round(P.tailSway * 0.6), AT.tail[1] + g.bodyY + wag);
  // 2. 远侧两条腿
  drawLeg(r, P, g, true, true, 0.5);
  drawLeg(r, P, g, false, true, 0.1);
  // 3. 身体
  r.sprite(P.pattern > 0.5 ? BODY_CAMO : BODY, AT.body[0], AT.body[1] + g.bodyY);
  // 4. 头（喉囊挂在下巴下面）
  if (P.flash || P.puff > 0.2 || P.gulp > 0.2) r.sprite(DEWLAP, AT.dewlap[0] + g.headX, AT.dewlap[1] + g.headY + Math.round(P.puff + P.gulp + (P.flash ? 1 : 0)));
  const hp = headPoints(P);
  r.sprite(FAR_TURRET, hp.bx - 2, hp.by - 2);
  r.sprite(HEAD, AT.head[0] + g.headX, AT.head[1] + g.headY);
  // 5. 近侧两条腿（前腿可抬起）
  drawLeg(r, P, g, false, false, 0.6);
  if (P.armUp) drawArm(r, P, g);
  else drawLeg(r, P, g, true, false, 0, P.stomp);
  if (P.mouth) mouth(r, hp.mx, hp.my, P.mouth);
  if (P.bakeEyes) {
    pupil(r, hp.bx, hp.by, EYE_B.r, true, P.bakeEyes.lid, 1, 'none', P.bakeEyes.lookB);
    pupil(r, hp.ax, hp.ay, EYE_A.r, false, P.bakeEyes.lid, 1, 'none', P.bakeEyes.lookA);
  }
}

// —— 五官（叠加层与躯体帧共用） ——

export type EyeStyle = 'none' | 'happy' | 'focused' | 'angry' | 'sad' | 'dizzy';

/**
 * 眼珠：炮塔眼的开口（琥珀色虹膜 + 黑瞳 + 一点高光），lid 0 睁开 → 1 闭上（眼皮从上往下盖）；
 * 画在 (ex, ey) 为眼心、视线为 0 的位置，运行时由木偶按视线整像素平移。
 */
export function pupil(r: Raster, ex: number, ey: number, _rad: number, far: boolean, lid: number, pupilK: number, style: EyeStyle, look: readonly [number, number] = [0, 0]): void {
  const ax = Math.round(ex + look[0]);
  const ay = Math.round(ey + look[1]);
  if (far) {
    // 远侧小眼只露出眼丘上半：一格瞳孔、一格虹膜，闭眼时是一道线
    if (lid > 0.6) {
      r.set(ax - 1, ay, C.outline);
      r.set(ax, ay, C.outline);
      r.set(ax + 1, ay, C.outline);
      return;
    }
    r.set(ax, ay, C.pupil);
    r.set(ax - 1, ay, C.iris);
    r.set(ax + 1, ay, C.iris);
    return;
  }
  if (style === 'happy') {
    // 笑眼：眼丘合上，一道 ∩ 形的弯
    skin(r, ax, ay);
    for (const [x, y] of [
      [-2, 1],
      [-2, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
      [2, 0],
      [2, 1],
    ] as const)
      r.set(ax + x, ay + y, C.outline);
    return;
  }
  if (lid > 0.8) {
    // 闭眼：眼丘合上，一道下弯的缝
    skin(r, ax, ay);
    for (const [x, y] of [
      [-2, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
      [2, 0],
    ] as const) {
      r.set(ax + x, ay + y, C.outline);
      if (Math.abs(x) < 2) r.set(ax + x, ay + y - 1, C.shade);
    }
    return;
  }
  // 虹膜 5×5（去角）；瞳孔：收缩 1 格、平常 2×2、放大 3×3 去一角
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (Math.abs(x) + Math.abs(y) <= 3) r.set(ax + x, ay + y, C.iris);
  if (style === 'dizzy') {
    for (const [x, y] of [
      [-1, -1],
      [0, 0],
      [1, 1],
      [1, -1],
      [-1, 1],
    ] as const)
      r.set(ax + x, ay + y, C.pupil);
    return;
  }
  const size = pupilK < 0.9 ? 1 : pupilK > 1.12 ? 3 : 2;
  const o = size === 1 ? 0 : -1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!(size === 3 && x === 2 && y === 2)) r.set(ax + o + x, ay + o + y, C.pupil);
  r.set(ax + o, ay + o, C.glint);
  // 眼皮：从上往下盖住虹膜，边上一道深线
  if (lid > 0.08) {
    const rows = Math.max(1, Math.round(lid * 5));
    for (let y = -2; y < -2 + rows; y++) for (let x = -2; x <= 2; x++) if (Math.abs(x) + Math.abs(y) <= 3) r.set(ax + x, ay + y, C.base);
    for (let x = -2; x <= 2; x++) if (Math.abs(x) + Math.abs(-2 + rows) <= 3) r.set(ax + x, ay - 2 + rows, C.outline);
  }
}

/** 眼眶开口铺回眼丘的皮肤：上亮下暗，像合上的圆眼皮 */
function skin(r: Raster, ax: number, ay: number): void {
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (Math.abs(x) + Math.abs(y) <= 3) r.set(ax + x, ay + y, (y === -2 && x <= 0) || (y === -1 && x === -2) ? C.hi : y === 2 ? C.shade : C.base);
}

/** 眉线（钉在眼眶上方，不随眼珠移动）：专注 / 生气压低，难过上挑 */
export function brow(r: Raster, ex: number, ey: number, rad: number, style: EyeStyle): void {
  const top = Math.round(ey - rad - 2);
  if (style === 'focused' || style === 'angry') {
    const drop = style === 'angry' ? 2 : 1;
    for (let i = -2; i <= 2; i++) r.set(ex + i, top + Math.round(((i + 2) / 4) * drop), C.outline);
  } else if (style === 'sad') {
    for (let i = -2; i <= 2; i++) r.set(ex + i, top + Math.round(((2 - i) / 4) * 1.5), C.outline);
  }
}

/** 腮红：吻部上、嘴线上方三格 */
export function blush(r: Raster, h: HeadPoints): void {
  for (const x of [-5, -4, -3]) r.set(h.mx + x, h.my - 1, C.blush);
}

/** 嘴（(mx, my) 为吻尖）：头部已画好一道带上翘嘴角的笑线，这里只在线下加东西或改嘴角 */
export function mouth(r: Raster, mx: number, my: number, shape: MouthShape): void {
  const back = mx - MOUTH_LEN - 1;
  const lineY = my + 1;
  switch (shape) {
    case 'neutral':
      return;
    case 'sad':
      // 嘴角改成下撇
      r.set(back, my, C.base);
      r.set(back, lineY + 1, C.outline);
      return;
    case 'flat':
      r.set(back, my, C.base);
      r.set(back, lineY, C.outline);
      return;
    case 'wavy':
      for (const x of [3, 6, 9]) {
        r.set(mx - x, lineY, C.base);
        r.set(mx - x, lineY - 1, C.outline);
      }
      return;
    case 'smug':
      r.set(back, my - 1, C.outline);
      r.set(back - 1, my - 1, C.outline);
      return;
    case 'smile':
      // 笑开：嘴线后半段张开一条缝，露一点舌头
      for (let i = 5; i <= 9; i++) r.set(mx - i, lineY + 1, i === 7 ? C.tongue : C.mouth);
      for (let i = 5; i <= 9; i++) r.set(mx - i, lineY + 2, C.outline);
      return;
    case 'open':
    case 'wide': {
      const h = shape === 'wide' ? 3 : 2;
      for (let y = 1; y <= h; y++) for (let i = 1; i <= 8; i++) r.set(mx - i, lineY + y, y === h && i > 3 && i < 6 ? C.tongue : C.mouth);
      for (let i = 1; i <= 8; i++) r.set(mx - i, lineY + h + 1, C.outline);
      return;
    }
    case 'shot':
      // 弹射的一瞬：嘴张到最大，舌根顶出吻尖（长舌头本身由技能画在覆盖层）
      for (let y = 1; y <= 3; y++) for (let i = 0; i <= 8; i++) r.set(mx - i, lineY + y, C.mouth);
      for (let i = -3; i <= 6; i++) r.set(mx - i, lineY + 2, C.tongue);
      for (let i = 0; i <= 8; i++) r.set(mx - i, lineY + 4, C.outline);
      return;
    case 'o':
      for (const [x, y] of [
        [-3, 1],
        [-4, 1],
        [-3, 2],
        [-4, 2],
      ] as const)
        r.set(mx + x, lineY + y, C.mouth);
      for (const [x, y] of [
        [-2, 1],
        [-5, 1],
        [-2, 2],
        [-5, 2],
        [-3, 3],
        [-4, 3],
      ] as const)
        r.set(mx + x, lineY + y, C.outline);
      return;
    case 'yawn':
      for (let y = 1; y <= 3; y++) for (let i = 2; i <= 6; i++) r.set(mx - i, lineY + y, y === 3 && i > 2 && i < 6 ? C.tongue : C.mouth);
      for (let i = 2; i <= 6; i++) r.set(mx - i, lineY + 4, C.outline);
      return;
    case 'blep':
      // 舌尖露在嘴外：吻尖下面垂下一小截粉色
      r.set(mx - 1, lineY + 1, C.tongue);
      r.set(mx - 2, lineY + 1, C.tongue);
      r.set(mx - 1, lineY + 2, C.tongue);
      r.set(mx - 2, lineY + 2, C.outline);
      return;
    case 'hold':
      // 叼着东西：嘴角鼓起
      r.set(mx - 3, lineY + 1, C.outline);
      r.set(mx - 4, lineY + 1, C.outline);
      return;
  }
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

/** 嘴（吻尖）在资产像素中的待机位置：长舌头从这里射出 */
export const MOUTH_ASSET: { readonly x: number; readonly y: number } = { x: MOUTH_TIP.x, y: MOUTH_TIP.y + 1 };
