/**
 * 书签精灵 · 2D 骨骼方案：几何全部来自原设定（design/petpack.json → design.ts），这里只负责装配骨骼。
 *
 * - 纸签躯干与它的折线、阴影、高光是蒙皮路径（髋 → 躯干 → 头三段，在原设定的折线处弯折），
 *   因此弯腰、坐下时纸签沿折线折起，而不是整张硬转；
 * - 回形针前后片、丝带结挂在头骨上，五官挂在头骨上、瞳孔挂在视线骨上；
 * - 前臂（armU → armL 两段蒙皮，可做 IK）与后臂（armB）默认在纸后，挥手、捂眼等前伸动作切到纸前；
 * - 丝带是一条 Verlet 物理链，锚在右上角的丝带结。
 *
 * 姿态片段沿用 kit-render-2d 占位骨骼包的同名骨骼与节奏，补上后臂镜像、前后层切换与平躺；
 * 四个私有姿态与技能用到的动作姿态手调于 clips.ts；转身视角用 viewTransform 压窄纸身、移动五官。
 */
import type { CharacterSpec } from '@pawge/contracts';
import { buildPlaceholderRigPack, parsePath, type RigAttachment, type RigBone, type RigClip, type RigKey1, type RigPackV1, type RigSlot } from '@pawge/kit-render-2d';
import { ACTION_POSES, CORE_POSES } from '@pawge/vocab';
import { bookmarkClips } from './clips.js';
import { BOOKMARK_DESIGN, type DesignPart } from './design.js';

type M = readonly [number, number, number, number, number, number];

const D = BOOKMARK_DESIGN;
const A = D.anchors;
const UP = -Math.PI / 2;
const DOWN = Math.PI / 2;

const HIP_Y = A.legL[1];
const BODY_LEN = HIP_Y - A.foldY;
const HEAD_LEN = A.foldY - A.topY;
const SHOULDER_X = HIP_Y - A.armR[1];
/** 原设定手臂自枢轴斜向外下垂；骨骼方向取枢轴 → 手心 */
const ARM_ANGLE = Math.atan2(A.handR[1], A.handR[0]);
const ARM_LEN = Math.hypot(A.handR[0], A.handR[1]) * 1.12;

const BONES: ReadonlyArray<RigBone> = [
  { id: 'root', parent: null, x: 0, y: 0, rotation: 0, length: 0 },
  { id: 'hip', parent: 'root', x: 0, y: HIP_Y, rotation: UP, length: 0.5 },
  { id: 'body', parent: 'hip', x: 0, y: 0, rotation: 0, length: BODY_LEN },
  { id: 'head', parent: 'body', x: BODY_LEN, y: 0, rotation: 0, length: HEAD_LEN },
  { id: 'eyes', parent: 'head', x: A.foldY - A.face[1], y: A.face[0], rotation: 0, length: 0 },
  // 骨骼局部 y 轴指向角色右侧（躯干朝上）：前臂在右、后臂在左
  { id: 'armU', parent: 'body', x: SHOULDER_X, y: A.armR[0], rotation: ARM_ANGLE + Math.PI / 2, length: ARM_LEN / 2 },
  { id: 'armL', parent: 'armU', x: ARM_LEN / 2, y: 0, rotation: 0, length: ARM_LEN / 2 },
  { id: 'armB', parent: 'body', x: SHOULDER_X, y: A.armL[0], rotation: Math.PI - ARM_ANGLE + Math.PI / 2, length: ARM_LEN },
  { id: 'legL', parent: 'root', x: A.legL[0], y: HIP_Y, rotation: DOWN, length: -HIP_Y },
  { id: 'legR', parent: 'root', x: A.legR[0], y: HIP_Y, rotation: DOWN, length: -HIP_Y },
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

function fmt(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}

/** 把角色空间的路径改写到骨骼局部空间（只含 M / L / Q / C / Z 与数字） */
function onBone(bone: string, d: string): string {
  const m = WORLD.get(bone);
  if (!m) throw new Error(`unknown bone ${bone}`);
  const k = inv(m);
  return mapPath(d, (x, y) => [k[0] * x + k[2] * y + k[4], k[1] * x + k[3] * y + k[5]]);
}

function mapPath(d: string, f: (x: number, y: number) => readonly [number, number]): string {
  const out: string[] = [];
  let pending: number | null = null;
  for (const t of d.trim().split(/[\s,]+/)) {
    if (/^[MLQCZ]$/i.test(t)) {
      out.push(t);
      continue;
    }
    const v = Number(t);
    if (pending === null) {
      pending = v;
      continue;
    }
    const [x, y] = f(pending, v);
    out.push(fmt(x), fmt(y));
    pending = null;
  }
  return out.join(' ');
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

type Weights = Array<Array<readonly [string, number]>>;

/** 逐控制点计算蒙皮权重并归一 */
function weigh(d: string, f: (x: number, y: number) => ReadonlyArray<readonly [string, number]>): Weights {
  const out: Weights = [];
  for (const cmd of parsePath(d)) {
    for (let j = 0; j + 1 < cmd.pts.length; j += 2) {
      const w = f(cmd.pts[j] ?? 0, cmd.pts[j + 1] ?? 0).filter((x) => x[1] > 0.001);
      const sum = w.reduce((s, x) => s + x[1], 0);
      const norm = w.map(([b, v]) => [b, round3(v / sum)] as const);
      // 修正舍入误差，保证权重和精确为 1
      const drift = round3(1 - norm.reduce((s, x) => s + x[1], 0));
      const last = norm[norm.length - 1];
      if (last && drift !== 0) norm[norm.length - 1] = [last[0], round3(last[1] + drift)];
      out.push(norm);
    }
  }
  return out;
}

/** 纸签：折线以上归头骨，髋以下归髋骨，中间归躯干骨；折线处 ±1.2 单位内平滑过渡 */
function paperWeight(_x: number, y: number): ReadonlyArray<readonly [string, number]> {
  const up = -y;
  const head = smooth(-A.foldY - 1.2, -A.foldY + 1.2, up);
  const hip = 1 - smooth(-HIP_Y - 1, -HIP_Y + 3, up);
  return [
    ['hip', hip],
    ['body', Math.max(0, 1 - head - hip)],
    ['head', head],
  ];
}

/** 前臂：沿手臂方向的投影决定上臂 / 前臂权重（肘在中点） */
function armWeight(x: number, y: number): ReadonlyArray<readonly [string, number]> {
  const dx = x - A.armR[0];
  const dy = y - A.armR[1];
  const t = (dx * Math.cos(ARM_ANGLE) + dy * Math.sin(ARM_ANGLE)) / (ARM_LEN / 1.12);
  const lower = smooth(0.38, 0.62, t);
  return [
    ['armU', 1 - lower],
    ['armL', lower],
  ];
}

/**
 * 轮廓线收细：原设定的外轮廓约 2.5 单位（站高 72 的 1/28），放到页面上的 100–200px 显得笨重廉价。
 * 设定图 01 的线宽约为站高的 1/40，这里把粗于 2 单位的墨线乘 0.74，细节线保持不变。
 */
const OUTLINE_SCALE = 0.74;

function style(p: DesignPart): Omit<RigAttachment, 'type' | 'd'> {
  const lw = p.lineWidth !== undefined && p.stroke === 'outline' && p.lineWidth >= 2 ? round3(p.lineWidth * OUTLINE_SCALE) : p.lineWidth;
  return {
    fill: p.fill ?? null,
    stroke: p.stroke ?? null,
    ...(lw === undefined ? {} : { lineWidth: lw }),
    ...(p.opacity === undefined ? {} : { opacity: p.opacity }),
  };
}

/**
 * 手臂收细：原设定的手臂是一整块胖桨形，放大后像贴上去的面团。沿手臂轴线把横向厚度收到 0.72，
 * 长度与手的位置不变，更接近设定图 01 的细臂小手。
 */
function slimArm(p: DesignPart, pivot: readonly [number, number], hand: readonly [number, number]): DesignPart {
  const ax = hand[0];
  const ay = hand[1];
  const len = Math.hypot(ax, ay) || 1;
  const ux = ax / len;
  const uy = ay / len;
  const d = mapPath(p.d, (x, y) => {
    const dx = x - pivot[0];
    const dy = y - pivot[1];
    const along = dx * ux + dy * uy;
    const across = (-dx * uy + dy * ux) * 0.72;
    return [pivot[0] + along * ux - across * uy, pivot[1] + along * uy + across * ux];
  });
  return { ...p, d };
}
const ARM_R: readonly DesignPart[] = D.armR.map((p) => slimArm(p, A.armR, A.handR));
const ARM_L: readonly DesignPart[] = D.armL.map((p) => slimArm(p, A.armL, [-A.handR[0], A.handR[1]]));

const rigid = (bone: string, p: DesignPart): RigAttachment => ({ type: 'path', d: onBone(bone, p.d), ...style(p) });
const skinned = (p: DesignPart, f: (x: number, y: number) => ReadonlyArray<readonly [string, number]>): RigAttachment => ({ type: 'skinnedPath', d: p.d, weights: weigh(p.d, f), ...style(p) });

interface Built {
  readonly attachments: Record<string, RigAttachment>;
  readonly slots: RigSlot[];
}

/** 装配：附件 + 槽位（槽位顺序即绘制顺序，从后到前） */
function assemble(): Built {
  const attachments: Record<string, RigAttachment> = {};
  const slots: RigSlot[] = [];
  const group = (prefix: string, bone: string, parts: readonly DesignPart[], make: (p: DesignPart) => RigAttachment, visible = true): string[] => {
    const ids: string[] = [];
    parts.forEach((p, i) => {
      const id = `${prefix}${String(i)}`;
      attachments[id] = make(p);
      ids.push(id);
    });
    // 回形针是细长配饰：只计入绘制包围盒，碰撞框与站立高度只算纸签与四肢
    const accessory = prefix.startsWith('clip');
    return ids.map((id) => {
      slots.push({ id, bone, attachment: visible ? id : null, ...(accessory ? { accessory } : {}) });
      return id;
    });
  };
  group('clipBack', 'head', D.clipBack, (p) => rigid('head', p));
  group('legL', 'legL', D.legL, (p) => rigid('legL', p));
  group('legR', 'legR', D.legR, (p) => rigid('legR', p));
  group('armB', 'armB', ARM_L, (p) => rigid('armB', p));
  // 前臂两套槽位：纸后（默认）与纸前（前伸动作），共用同一组附件
  const armIds = ARM_R.map((p, i) => {
    const id = `armU${String(i)}`;
    attachments[id] = skinned(p, armWeight);
    return id;
  });
  for (const id of armIds) slots.push({ id: `${id}Back`, bone: 'armU', attachment: id });
  group('paper', 'body', D.body, (p) => skinned(p, paperWeight));
  group('knot', 'head', D.knot, (p) => rigid('head', p));
  group('clipFront', 'head', D.clipFront, (p) => rigid('head', p));
  // 五官：附件按 design.ts 的去重 id 登记；瞳孔三件挂视线骨，其余挂头骨
  for (const [id, p] of Object.entries(D.face)) attachments[id] = rigid(/^iris/.test(id) ? 'eyes' : 'head', p);
  const neutral = D.expressions['neutral'];
  for (const s of D.faceSlots) slots.push({ id: s, bone: /^iris/.test(s) ? 'eyes' : 'head', attachment: neutral?.[s] ?? null });
  for (const id of armIds) slots.push({ id: `${id}Front`, bone: 'armU', attachment: null });
  return { attachments, slots };
}

/** 前臂需要压在纸前的姿态（挥手、捂眼、按压、抓取、举起等） */
const ARM_FRONT = new Set(['wave', 'coverEyes', 'press', 'grab', 'toss', 'catch', 'carry', 'read', 'peek', 'push', 'pull', 'cheer', 'climb', 'hang']);
/** 坐姿（髋下沉到地面附近） */
const SEATED = new Set(['sit', 'read']);
/** 后臂镜像前臂动作的姿态（双臂对称或交替摆动） */
const ARM_MIRROR = new Set(['walk', 'run', 'jump', 'fall', 'land', 'climb', 'hang', 'dragged', 'thrown', 'dizzy', 'cheer', 'stretch', 'shrug', 'carry', 'catch', 'windup']);

function decorate(name: string, clip: RigClip, armIds: readonly string[]): RigClip {
  const bones: Record<string, NonNullable<RigClip['bones']>[string]> = { ...clip.bones };
  const armU = bones['armU'];
  if (ARM_MIRROR.has(name) && armU?.rotate) bones['armB'] = { rotate: armU.rotate.map((k): RigKey1 => [k[0], -k[1], k[2] ?? 'linear']) };
  let slots = clip.slots;
  if (ARM_FRONT.has(name)) {
    const swap: Record<string, ReadonlyArray<readonly [number, string | null]>> = { ...slots };
    for (const id of armIds) {
      swap[`${id}Back`] = [[0, null]];
      swap[`${id}Front`] = [[0, id]];
    }
    slots = swap;
  }
  // 坐姿：双腿随髋下沉，从纸签底边向两侧伸出
  if (SEATED.has(name)) {
    const sink = clip.bones?.['hip']?.translate?.[0]?.[2] ?? 0;
    bones['legL'] = { translate: [[0, -1, sink - 2]], rotate: [[0, 0.95]] };
    bones['legR'] = { translate: [[0, 1, sink - 2]], rotate: [[0, -0.95]] };
  }
  let ik = clip.ik;
  // 捂眼：手心落在近侧（右）眼上
  if (name === 'coverEyes') ik = [{ bones: ['armU', 'armL'], target: [[0, A.face[0] + A.eyeSpan * 0.7, A.face[1] + 1]], bend: -1 }];
  return { ...clip, bones, ...(slots ? { slots } : {}), ...(ik ? { ik } : {}) };
}

/** 平躺 / 睡觉：纸签绕髋顺时针倒下，头朝右、纸背贴地；双腿从纸签底边向左伸出 */
function flat(dur: number): RigClip {
  const lieHipX = -24;
  const lieHipY = -A.halfWidth;
  const legX = lieHipX - (A.paperBottomY - HIP_Y) - 1;
  return {
    duration: dur,
    loop: true,
    bones: {
      hip: { translate: [[0, lieHipX, lieHipY - HIP_Y]], rotate: [[0, Math.PI / 2]] },
      body: { rotate: [[0, 0, 'smooth'], [dur / 2, 0.02, 'smooth'], [dur, 0, 'smooth']] },
      // 双臂收拢贴着纸面
      armU: { rotate: [[0, 0.35]] },
      armB: { rotate: [[0, -0.55]] },
      legL: { translate: [[0, legX - A.legL[0], lieHipY + A.legL[0] * 0.55 - HIP_Y]], rotate: [[0, 1.75]] },
      legR: { translate: [[0, legX - A.legR[0] + 2, lieHipY + A.legR[0] * 0.55 - HIP_Y]], rotate: [[0, 1.45]] },
    },
  };
}

/**
 * 转身视角（设定图 01-body-turn：正面 / 四分之三侧 / 正侧）。约定朝 +x 转身（朝左时由木偶整体镜像）：
 * 纸身沿水平压窄；五官整体移向近侧（+x）并压扁，正侧面只留近侧一只眼与半个嘴；后臂在正侧面被纸身挡住。
 */
const PAPER_SX = { threeQuarter: 0.78, side: 0.5 } as const;
const FACE_SET: ReadonlySet<string> = new Set(D.faceSlots);

function viewTransformFor(slotId: string): RigSlot['viewTransform'] {
  if (FACE_SET.has(slotId)) return { threeQuarter: { sx: 0.86, dx: 4.5 }, side: { sx: 0.55, dx: 3.2, clipLeft: 3.2 } };
  // 四肢是圆柱：转身只移位、不压扁（设定图 01 的四分之三侧与正侧，手脚粗细与正面相同）
  if (slotId.startsWith('armB')) return { threeQuarter: { sx: 0.92, dx: 3 }, side: { hidden: true } };
  if (slotId.startsWith('armU')) return { threeQuarter: { dx: -1 }, side: { sx: 0.9, dx: -7 } };
  if (slotId.startsWith('legL')) return { threeQuarter: { sx: 0.95, dx: 2.5 }, side: { sx: 0.9, dx: 5 } };
  if (slotId.startsWith('legR')) return { threeQuarter: { sx: 0.95, dx: 0.5 }, side: { sx: 0.9, dx: -4 } };
  if (slotId.startsWith('knot')) return { threeQuarter: { sx: 0.6, dx: -26 }, side: { sx: 0.1, dx: -12 } };
  return { threeQuarter: { sx: PAPER_SX.threeQuarter }, side: { sx: PAPER_SX.side } };
}

/** 书签精灵的 RigPack：全部必备与动作姿态（`lick` 沿 fallback 回退到 grab）、四个私有姿态（clips.ts），带四分之三侧与正侧视角 */
export function buildBookmarkRigPack(character: CharacterSpec): RigPackV1 {
  const poses = [...CORE_POSES, ...ACTION_POSES].filter((p) => p !== 'lick');
  const base = buildPlaceholderRigPack(character, { poses });
  const { attachments, slots } = assemble();
  const armIds = D.armR.map((_p, i) => `armU${String(i)}`);
  const clips: Record<string, RigClip> = {};
  for (const [name, clip] of Object.entries(base.clips)) clips[name] = decorate(name, clip, armIds);
  clips['lie'] = flat(3);
  clips['sleep'] = flat(3.6);
  Object.assign(clips, bookmarkClips(armIds));
  const ribbon = A.ribbon;
  const head = WORLD.get('head');
  if (!head) throw new Error('head');
  const k = inv(head);
  const [ax, ay] = ribbon.anchor;
  const segs = ribbon.segments * 2;
  return {
    ...base,
    clips,
    bones: BONES,
    slots: slots.map((sl) => ({ ...sl, viewTransform: viewTransformFor(sl.id) })),
    attachments,
    expressions: D.expressions,
    blink: D.blink,
    gaze: { bone: 'eyes', rangeX: 3 * A.scale, rangeY: 2.4 * A.scale },
    chains: [
      {
        id: 'ribbon',
        bone: 'head',
        x: round3(k[0] * ax + k[2] * ay + k[4]),
        y: round3(k[1] * ax + k[3] * ay + k[5]),
        // 头骨朝上，局部角 π 即世界向下：丝带自结处垂下
        angle: 2.3,
        segments: segs,
        segmentLength: round3((ribbon.segmentLength * ribbon.segments) / segs),
        restAngle: 0.06,
        stiffness: 0.09,
        damping: 0.89,
        gravityScale: 0.9,
        maxBend: 0.7,
        width: [ribbon.widths[0] ?? 5, Math.max(...ribbon.widths) * 0.72],
        token: 'accent',
        layer: 'back',
        // 设定图 01：正面丝带自结处向外侧甩出再垂落；四分之三侧与正侧时结在纸背，丝带朝身后飘
        viewAngle: { threeQuarter: 3.7, side: 3.6 },
        // 原设定 chains.ribbon 的 waveFreq 2.0；幅度按弧度折算，沿链向尾端传播成 S 形
        wave: { ampRad: 0.13, freqHz: 0.55, phasePerSeg: 0.9 },
        // 设定图 02：扁平布条、墨线描边、翻面露出深色背面、末端燕尾剪口
        ribbon: { outlineWidth: 1.35, underside: 0.2, twist: 1.3, bendTwist: 0.8, fork: 0.6, minWidth: 0.72, sheen: 0.8 },
        // 转身时丝带结随纸身转到背后（设定图 01：四分之三侧在远侧边沿，正侧面在纸背）
        viewTransform: { threeQuarter: { sx: 0.6, dx: -26 }, side: { sx: 0.1, dx: -12 } },
      },
    ],
  };
}
