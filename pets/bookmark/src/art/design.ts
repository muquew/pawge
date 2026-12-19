/**
 * 书签精灵的设定（2026-12 重新设计，设定图见 pets/bookmark/design/）。三套方案（2D 骨骼、程序化矢量、3D 平面化）共用这一份几何。
 *
 * 角色空间：脚底中点为原点，y 向下为正，站立高 72（地面到纸签顶）。设计取舍按 character-design 的三读法：
 * - 剪影：修长的纸签（宽 30、高 53），左上角折一个书角，顶边夹一枚黄铜回形针，右上角系一条朱红丝带；
 *   四肢是一笔墨线，手是纸色小圆，脚是墨色小鞋。缩到 32px 仍读得出“一张会走路的书签”。
 * - 色块：暖白纸、墨色线、一处朱红（丝带与印章），黄铜只在回形针上。
 * - 细节：纸签右沿一道厚度阴影、折线处一道浅痕、右下角一方朱红小印；豆豆眼，表情靠眼睑、眉与嘴的组合。
 */
import type { RigColor } from '@pawge/kit-render-2d';

/** 一个矢量图元（角色空间） */
export interface DesignPart {
  readonly d: string;
  readonly fill?: RigColor;
  readonly stroke?: RigColor;
  readonly lineWidth?: number;
  readonly opacity?: number;
  /** 图元在纸签上的角色（3D 方案按它把图元做成厚片或贴花） */
  readonly role?: 'fill' | 'edge' | 'seal' | 'sealMark' | 'crease' | 'outline' | 'dogEar';
}

export type FaceSlot = 'blush' | 'blushCore' | 'eyeWhite' | 'iris' | 'irisArc' | 'irisLight' | 'lidMask' | 'lidLine' | 'eyeRing' | 'eyesClosed' | 'eyesClosedLash' | 'brow' | 'mouth' | 'mouthInner';

export interface BookmarkDesign {
  readonly palette: {
    readonly base: string;
    readonly shade: string;
    readonly outline: string;
    readonly accent: string;
    readonly accentDark: string;
    readonly blush: string;
    readonly brass: string;
    readonly brassLight: string;
    readonly mouth: string;
    readonly tongue: string;
  };
  readonly anchors: {
    readonly paperBottomY: number;
    readonly notchY: number;
    readonly foldY: number;
    readonly topY: number;
    readonly halfWidth: number;
    readonly face: readonly [number, number];
    readonly eyeSpan: number;
    /** 视线最大偏移（设计单位） */
    readonly gaze: readonly [number, number];
    readonly armL: readonly [number, number];
    readonly armR: readonly [number, number];
    /** 右手手心相对右肩枢轴 */
    readonly handR: readonly [number, number];
    readonly handRadius: number;
    readonly legL: readonly [number, number];
    readonly legR: readonly [number, number];
    readonly clip: readonly [number, number];
    readonly ribbon: {
      readonly anchor: readonly [number, number];
      readonly segments: number;
      readonly segmentLength: number;
      readonly widths: readonly number[];
      /** 静止形状（相对丝带结），3D 方案的骨骼位置 */
      readonly rest: ReadonlyArray<readonly [number, number]>;
    };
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

// —— 尺寸 ——
const X0 = -15;
const X1 = 15;
const TOP = -70;
const BOTTOM = -17;
const NOTCH = -22.5;
const DOG = 7;
const CORNER = 3;
const FOLD = -43;
const FACE: readonly [number, number] = [0, -55.2];
const EYE_SPAN = 6.2;
const EYE_Y = -55.6;
const MOUTH_Y = -51.2;

const PALETTE = {
  base: '#FBF6EE',
  shade: '#E8DAC4',
  outline: '#2A2420',
  accent: '#DF4A2F',
  accentDark: '#A93320',
  blush: '#F2A08A',
  brass: '#C89A46',
  brassLight: '#F4E0A6',
  mouth: '#B73A2A',
  tongue: '#F08C78',
} as const;

// —— 路径工具 ——
const n = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
};

/** 椭圆（四段三次曲线） */
function ell(cx: number, cy: number, rx: number, ry: number): string {
  const k = 0.5523;
  return [
    `M ${n(cx + rx)} ${n(cy)}`,
    `C ${n(cx + rx)} ${n(cy + ry * k)} ${n(cx + rx * k)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)}`,
    `C ${n(cx - rx * k)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + ry * k)} ${n(cx - rx)} ${n(cy)}`,
    `C ${n(cx - rx)} ${n(cy - ry * k)} ${n(cx - rx * k)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)}`,
    `C ${n(cx + rx * k)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - ry * k)} ${n(cx + rx)} ${n(cy)} Z`,
  ].join(' ');
}

/** 用 f(镜像系数 s, 眼心 x) 生成左右两只眼的路径；s = -1 为左眼（屏幕左） */
function eyes(f: (s: -1 | 1, cx: number) => string): string {
  return `${f(-1, -EYE_SPAN)} ${f(1, EYE_SPAN)}`;
}

/** 折线路径（M 起点 L 后续点） */
function poly(pts: ReadonlyArray<readonly [number, number]>, close = false): string {
  return pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${n(x)} ${n(y)}`).join(' ') + (close ? ' Z' : '');
}

// —— 纸签 ——
/** 外轮廓：左上折角的斜边、右上圆角、底部燕尾缺口 */
const PAPER = [
  `M ${n(X0)} ${n(TOP + DOG)}`,
  `L ${n(X0 + DOG)} ${n(TOP)}`,
  `L ${n(X1 - CORNER)} ${n(TOP)}`,
  `Q ${n(X1)} ${n(TOP)} ${n(X1)} ${n(TOP + CORNER)}`,
  `L ${n(X1)} ${n(BOTTOM)}`,
  `L 0 ${n(NOTCH)}`,
  `L ${n(X0)} ${n(BOTTOM)} Z`,
].join(' ');

/** 右沿的纸厚阴影：沿右边一道窄条，下端随燕尾斜边收口 */
const EDGE_W = 2.6;
const edgeBottom = BOTTOM + ((NOTCH - BOTTOM) * EDGE_W) / X1;
const EDGE = [
  `M ${n(X1 - EDGE_W)} ${n(TOP)}`,
  `L ${n(X1 - CORNER)} ${n(TOP)}`,
  `Q ${n(X1)} ${n(TOP)} ${n(X1)} ${n(TOP + CORNER)}`,
  `L ${n(X1)} ${n(BOTTOM)}`,
  `L ${n(X1 - EDGE_W)} ${n(edgeBottom)} Z`,
].join(' ');

/** 书角：折下来的三角露出纸背 */
const DOG_EAR = poly(
  [
    [X0, TOP + DOG],
    [X0 + DOG, TOP],
    [X0 + DOG - 0.4, TOP + DOG - 0.4],
  ],
  true,
);
const DOG_EAR_SHADOW = poly(
  [
    [X0 + DOG - 0.4, TOP + DOG - 0.4],
    [X0 + 1.2, TOP + DOG + 1.4],
    [X0, TOP + DOG],
  ],
  true,
);

/** 右下角的朱红小印：方印 + 一圈留白边 + 两笔“书”字意象 */
const SEAL_X = 6.4;
const SEAL_Y = -31.4;
const SEAL_S = 5;
const SEAL = `M ${n(SEAL_X + 0.7)} ${n(SEAL_Y)} L ${n(SEAL_X + SEAL_S - 0.7)} ${n(SEAL_Y)} Q ${n(SEAL_X + SEAL_S)} ${n(SEAL_Y)} ${n(SEAL_X + SEAL_S)} ${n(SEAL_Y + 0.7)} L ${n(SEAL_X + SEAL_S)} ${n(SEAL_Y + SEAL_S - 0.7)} Q ${n(SEAL_X + SEAL_S)} ${n(SEAL_Y + SEAL_S)} ${n(SEAL_X + SEAL_S - 0.7)} ${n(SEAL_Y + SEAL_S)} L ${n(SEAL_X + 0.7)} ${n(SEAL_Y + SEAL_S)} Q ${n(SEAL_X)} ${n(SEAL_Y + SEAL_S)} ${n(SEAL_X)} ${n(SEAL_Y + SEAL_S - 0.7)} L ${n(SEAL_X)} ${n(SEAL_Y + 0.7)} Q ${n(SEAL_X)} ${n(SEAL_Y)} ${n(SEAL_X + 0.7)} ${n(SEAL_Y)} Z`;
const SEAL_MARK = [
  poly([
    [SEAL_X + 1.3, SEAL_Y + 1.5],
    [SEAL_X + SEAL_S - 1.3, SEAL_Y + 1.5],
  ]),
  poly([
    [SEAL_X + 1.1, SEAL_Y + 2.9],
    [SEAL_X + SEAL_S - 1.1, SEAL_Y + 2.9],
  ]),
  poly([
    [SEAL_X + SEAL_S / 2, SEAL_Y + 1.1],
    [SEAL_X + SEAL_S / 2, SEAL_Y + SEAL_S - 1.0],
  ]),
  poly([
    [SEAL_X + 1.4, SEAL_Y + SEAL_S - 1.2],
    [SEAL_X + SEAL_S - 1.4, SEAL_Y + SEAL_S - 1.2],
  ]),
].join(' ');

const CREASE = poly([
  [X0 + 0.8, FOLD],
  [X1 - EDGE_W - 0.4, FOLD],
]);

const BODY: readonly DesignPart[] = [
  { d: PAPER, fill: 'base', role: 'fill' },
  { d: EDGE, fill: 'shade', opacity: 0.85, role: 'edge' },
  { d: SEAL, fill: 'accent', role: 'seal' },
  { d: SEAL_MARK, stroke: 'base', lineWidth: 0.5, role: 'sealMark' },
  { d: CREASE, stroke: 'outline', lineWidth: 0.6, opacity: 0.22, role: 'crease' },
  { d: PAPER, stroke: 'outline', lineWidth: 1.6, role: 'outline' },
  { d: DOG_EAR_SHADOW, fill: 'outline', opacity: 0.1, role: 'dogEar' },
  { d: DOG_EAR, fill: 'shade', stroke: 'outline', lineWidth: 1.2, role: 'dogEar' },
];

// —— 回形针（黄铜，竖夹在顶边中线偏右）——
/** 整根钢丝：内腿 → 内顶弯 → 右内腿 → 底弯 → 外左腿 → 外顶弯 → 外右腿（纸背） */
const CL = 1.9;
const CR = 7.5;
const CI0 = 3.2;
const CI1 = 6.2;
const C_TOP = -82.2;
const C_IN_TOP = -79.2;
const C_BOT = -61.8;
const WIRE = [
  `M ${n(CI0)} -66.6`,
  `L ${n(CI0)} ${n(C_IN_TOP + 1.5)}`,
  `Q ${n(CI0)} ${n(C_IN_TOP)} ${n((CI0 + CI1) / 2)} ${n(C_IN_TOP)}`,
  `Q ${n(CI1)} ${n(C_IN_TOP)} ${n(CI1)} ${n(C_IN_TOP + 1.5)}`,
  `L ${n(CI1)} ${n(C_BOT - 2.2)}`,
  `Q ${n(CI1)} ${n(C_BOT)} ${n((CL + CI1) / 2)} ${n(C_BOT)}`,
  `Q ${n(CL)} ${n(C_BOT)} ${n(CL)} ${n(C_BOT - 2.2)}`,
  `L ${n(CL)} ${n(C_TOP + 2.8)}`,
  `Q ${n(CL)} ${n(C_TOP)} ${n((CL + CR) / 2)} ${n(C_TOP)}`,
  `Q ${n(CR)} ${n(C_TOP)} ${n(CR)} ${n(C_TOP + 2.8)}`,
  `L ${n(CR)} -65.4`,
].join(' ');
/** 纸前可见的一段：内腿下端与底弯 */
const WIRE_FRONT = [
  `M ${n(CI0)} ${n(TOP + 0.6)} L ${n(CI0)} -66.6`,
  `M ${n(CI1)} ${n(TOP + 0.6)} L ${n(CI1)} ${n(C_BOT - 2.2)} Q ${n(CI1)} ${n(C_BOT)} ${n((CL + CI1) / 2)} ${n(C_BOT)} Q ${n(CL)} ${n(C_BOT)} ${n(CL)} ${n(C_BOT - 2.2)} L ${n(CL)} ${n(TOP + 0.6)}`,
].join(' ');
const WIRE_SHINE = `M ${n(CL)} -73.6 L ${n(CL)} ${n(C_TOP + 2.8)} Q ${n(CL)} ${n(C_TOP)} ${n((CL + CR) / 2)} ${n(C_TOP)}`;

const CLIP_BACK: readonly DesignPart[] = [
  { d: WIRE, stroke: 'outline', lineWidth: 2.1 },
  { d: WIRE, stroke: PALETTE.brass, lineWidth: 1.0 },
  { d: WIRE_SHINE, stroke: PALETTE.brassLight, lineWidth: 0.45, opacity: 0.9 },
];
const CLIP_FRONT: readonly DesignPart[] = [
  { d: WIRE_FRONT, stroke: 'outline', lineWidth: 2.1 },
  { d: WIRE_FRONT, stroke: PALETTE.brass, lineWidth: 1.0 },
  { d: `M ${n(CL)} ${n(C_BOT - 1.4)} L ${n(CL)} ${n(TOP + 0.6)}`, stroke: PALETTE.brassLight, lineWidth: 0.45, opacity: 0.8 },
];

// —— 丝带结：系在右上圆角 ——
const KNOT_C: readonly [number, number] = [X1 - 1.4, TOP + 0.9];
const KNOT: readonly DesignPart[] = [
  { d: ell(KNOT_C[0], KNOT_C[1], 2.0, 1.7), fill: 'accent', stroke: 'outline', lineWidth: 1.1 },
  { d: `M ${n(KNOT_C[0] - 1.1)} ${n(KNOT_C[1] - 0.5)} Q ${n(KNOT_C[0] - 0.2)} ${n(KNOT_C[1] - 1.2)} ${n(KNOT_C[0] + 0.9)} ${n(KNOT_C[1] - 0.8)}`, stroke: '#F7B3A2', lineWidth: 0.5, opacity: 0.9 },
];

// —— 四肢：一笔墨线 + 纸色小手 / 墨色小鞋 ——
const LIMB_W = 1.9;
const SHOULDER: readonly [number, number] = [14.4, -40];
const HAND: readonly [number, number] = [21.4, -25.8];
const HAND_R = 2.3;
function arm(s: -1 | 1): DesignPart[] {
  const [sx, sy] = [SHOULDER[0] * s, SHOULDER[1]];
  const [hx, hy] = [HAND[0] * s, HAND[1]];
  return [
    { d: `M ${n(sx)} ${n(sy)} Q ${n(19.8 * s)} ${n(-34.4)} ${n(hx - 0.35 * s)} ${n(hy - HAND_R + 0.2)}`, stroke: 'outline', lineWidth: LIMB_W },
    { d: ell(hx, hy, HAND_R, HAND_R), fill: 'base', stroke: 'outline', lineWidth: 1.3 },
  ];
}

const HIP: readonly [number, number] = [8.4, -19.6];
function leg(s: -1 | 1): DesignPart[] {
  const x = HIP[0] * s;
  const fx = 9.2 * s;
  // 鞋尖朝外：内侧圆、外侧略尖
  const shoe = [
    `M ${n(fx - 2.4 * s)} 0`,
    `Q ${n(fx - 2.9 * s)} -3.5 ${n(fx + 0.4 * s)} -3.5`,
    `Q ${n(fx + 3.6 * s)} -3.4 ${n(fx + 4.0 * s)} -0.9`,
    `Q ${n(fx + 4.1 * s)} 0 ${n(fx + 3.2 * s)} 0 Z`,
  ].join(' ');
  return [
    { d: `M ${n(x)} ${n(HIP[1])} L ${n(fx)} -2.8`, stroke: 'outline', lineWidth: LIMB_W },
    { d: shoe, fill: 'outline' },
  ];
}

// —— 五官 ——
const BEAD_RX = 2.05;
const BEAD_RY = 2.7;
const bead = (rx = BEAD_RX, ry = BEAD_RY, dy = 0): string => eyes((_s, cx) => ell(cx, EYE_Y + dy, rx, ry));
const glint = (r = 0.68, dy = 0): string => eyes((_s, cx) => ell(cx - 0.65, EYE_Y - 1.0 + dy, r, r));
/** 遮罩：纸色块盖住眼珠的一部分（比眼珠宽出一圈，视线移动时眼珠不会从边上漏出来） */
const maskBelow = (lift: number): string => eyes((_s, cx) => `M ${n(cx - 3.4)} ${n(EYE_Y + lift)} Q ${n(cx)} ${n(EYE_Y + lift - 2)} ${n(cx + 3.4)} ${n(EYE_Y + lift)} L ${n(cx + 3.4)} ${n(EYE_Y + 4.4)} L ${n(cx - 3.4)} ${n(EYE_Y + 4.4)} Z`);
/** 上眼睑：从内眼角到外眼角的直线；inner / outer 为两端相对眼心的高度 */
const lid = (inner: number, outer: number): { mask: string; line: string } => ({
  mask: eyes((s, cx) => {
    const xo = cx + 3.4 * s;
    const xi = cx - 3.4 * s;
    const yo = EYE_Y + outer + (outer - inner) * 0.2;
    const yi = EYE_Y + inner - (outer - inner) * 0.2;
    return `M ${n(xi)} ${n(yi)} L ${n(xo)} ${n(yo)} L ${n(xo)} ${n(EYE_Y - 4.6)} L ${n(xi)} ${n(EYE_Y - 4.6)} Z`;
  }),
  line: eyes((s, cx) => {
    const k = 0.72;
    return `M ${n(cx - 2.6 * s)} ${n(EYE_Y + inner + (outer - inner) * 0.5 * (1 - k))} L ${n(cx + 2.6 * s)} ${n(EYE_Y + outer - (outer - inner) * 0.5 * (1 - k))}`;
  }),
});
const brows = (inner: number, outer: number, lift = 0): string =>
  eyes((s, cx) => `M ${n(cx - 2.3 * s)} ${n(EYE_Y - 4.3 + inner - lift)} Q ${n(cx)} ${n(EYE_Y - 5 + (inner + outer) / 2 - lift)} ${n(cx + 2.3 * s)} ${n(EYE_Y - 4.3 + outer - lift)}`);
const arcsUp = eyes((_s, cx) => `M ${n(cx - 2.3)} ${n(EYE_Y + 0.9)} Q ${n(cx)} ${n(EYE_Y - 2.2)} ${n(cx + 2.3)} ${n(EYE_Y + 0.9)}`);
const arcsDown = eyes((_s, cx) => `M ${n(cx - 2.3)} ${n(EYE_Y - 0.4)} Q ${n(cx)} ${n(EYE_Y + 2.2)} ${n(cx + 2.3)} ${n(EYE_Y - 0.4)}`);
const flatShut = eyes((_s, cx) => `M ${n(cx - 2.2)} ${n(EYE_Y + 0.3)} Q ${n(cx)} ${n(EYE_Y + 1.1)} ${n(cx + 2.2)} ${n(EYE_Y + 0.3)}`);
const lashes = eyes((s, cx) => `M ${n(cx + 2.2 * s)} ${n(EYE_Y + 0.3)} L ${n(cx + 3.1 * s)} ${n(EYE_Y - 0.5)}`);
const spirals = eyes((s, cx) => {
  const pts: Array<readonly [number, number]> = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const a = t * Math.PI * 3.6 * s;
    const r = 0.3 + t * 2.3;
    pts.push([cx + Math.cos(a) * r, EYE_Y + Math.sin(a) * r]);
  }
  return poly(pts);
});
const hearts = eyes((_s, cx) => {
  const y = EYE_Y - 0.6;
  return `M ${n(cx)} ${n(y + 3)} C ${n(cx - 1.2)} ${n(y + 2)} ${n(cx - 2.9)} ${n(y + 0.7)} ${n(cx - 2.9)} ${n(y - 0.8)} C ${n(cx - 2.9)} ${n(y - 2.3)} ${n(cx - 0.9)} ${n(y - 2.7)} ${n(cx)} ${n(y - 1.2)} C ${n(cx + 0.9)} ${n(y - 2.7)} ${n(cx + 2.9)} ${n(y - 2.3)} ${n(cx + 2.9)} ${n(y - 0.8)} C ${n(cx + 2.9)} ${n(y + 0.7)} ${n(cx + 1.2)} ${n(y + 2)} ${n(cx)} ${n(y + 3)} Z`;
});
const BLUSH_Y = -51.4;
const blushOval = eyes((s) => ell(9.3 * s, BLUSH_Y, 2.7, 1.4));
const blushHatch = eyes((s) => [0, 1, 2].map((i) => `M ${n(9.3 * s - 1.6 + i * 1.3)} ${n(BLUSH_Y + 0.8)} L ${n(9.3 * s - 0.9 + i * 1.3)} ${n(BLUSH_Y - 0.8)}`).join(' '));

const MOUTH = {
  smile: `M -1.7 ${n(MOUTH_Y)} Q 0 ${n(MOUTH_Y + 1.5)} 1.7 ${n(MOUTH_Y)}`,
  open: `M -2.3 ${n(MOUTH_Y - 0.3)} Q 0 ${n(MOUTH_Y + 0.1)} 2.3 ${n(MOUTH_Y - 0.3)} Q 2.1 ${n(MOUTH_Y + 3)} 0 ${n(MOUTH_Y + 3.1)} Q -2.1 ${n(MOUTH_Y + 3)} -2.3 ${n(MOUTH_Y - 0.3)} Z`,
  tongue: `M -1.2 ${n(MOUTH_Y + 2.5)} Q 0 ${n(MOUTH_Y + 1.3)} 1.2 ${n(MOUTH_Y + 2.5)} Q 0 ${n(MOUTH_Y + 3.15)} -1.2 ${n(MOUTH_Y + 2.5)} Z`,
  o: ell(0, MOUTH_Y + 0.7, 0.9, 1.05),
  O: ell(0, MOUTH_Y + 0.9, 1.45, 1.85),
  flat: `M -1.4 ${n(MOUTH_Y + 0.4)} L 1.4 ${n(MOUTH_Y + 0.4)}`,
  wavy: `M -2 ${n(MOUTH_Y + 0.5)} Q -1 ${n(MOUTH_Y - 0.3)} 0 ${n(MOUTH_Y + 0.5)} Q 1 ${n(MOUTH_Y + 1.3)} 2 ${n(MOUTH_Y + 0.5)}`,
  frown: `M -1.6 ${n(MOUTH_Y + 1.1)} Q 0 ${n(MOUTH_Y - 0.4)} 1.6 ${n(MOUTH_Y + 1.1)}`,
  crooked: `M -1.8 ${n(MOUTH_Y + 0.6)} Q -0.4 ${n(MOUTH_Y + 0.1)} 1.8 ${n(MOUTH_Y + 0.9)}`,
  smirk: `M -1.8 ${n(MOUTH_Y + 0.3)} Q 0.3 ${n(MOUTH_Y + 1.3)} 2.0 ${n(MOUTH_Y - 0.6)}`,
  yawn: ell(0.2, MOUTH_Y + 0.8, 0.75, 0.9),
} as const;

const INK = 'outline' as const;
const FACE_PARTS: Record<string, DesignPart> = {
  bead: { d: bead(), fill: INK },
  beadBig: { d: bead(2.35, 3.05, -0.1), fill: INK },
  glint: { d: glint(), fill: '#FFFFFF' },
  glintBig: { d: glint(0.75, -0.2), fill: '#FFFFFF' },
  dot: { d: bead(1.2, 1.3), fill: INK },
  dotGlint: { d: eyes((_s, cx) => ell(cx - 0.4, EYE_Y - 0.5, 0.38, 0.38)), fill: '#FFFFFF' },
  white: { d: eyes((_s, cx) => ell(cx, EYE_Y - 0.1, 3.0, 3.25)), fill: '#FFFFFF' },
  ring: { d: eyes((_s, cx) => ell(cx, EYE_Y - 0.1, 3.0, 3.25)), stroke: INK, lineWidth: 1.0 },
  heart: { d: hearts, fill: 'accent', stroke: INK, lineWidth: 0.7 },
  heartGlint: { d: eyes((_s, cx) => ell(cx - 1.2, EYE_Y - 1.9, 0.55, 0.45)), fill: '#FFFFFF' },
  smileMask: { d: maskBelow(0.9), fill: 'base' },
  arcsUp: { d: arcsUp, stroke: INK, lineWidth: 1.15 },
  arcsDown: { d: arcsDown, stroke: INK, lineWidth: 1.1 },
  flatShut: { d: flatShut, stroke: INK, lineWidth: 1.05 },
  lashes: { d: lashes, stroke: INK, lineWidth: 0.8 },
  spirals: { d: spirals, stroke: INK, lineWidth: 0.85 },
  blushSoft: { d: blushOval, fill: PALETTE.blush, opacity: 0.32 },
  blush: { d: blushOval, fill: PALETTE.blush, opacity: 0.55 },
  blushStrong: { d: blushOval, fill: PALETTE.blush, opacity: 0.8 },
  hatch: { d: blushHatch, stroke: '#E07A64', lineWidth: 0.5, opacity: 0.85 },
  mouthSmile: { d: MOUTH.smile, stroke: INK, lineWidth: 0.95 },
  mouthOpen: { d: MOUTH.open, fill: PALETTE.mouth, stroke: INK, lineWidth: 0.9 },
  tongue: { d: MOUTH.tongue, fill: PALETTE.tongue },
  mouthO: { d: MOUTH.O, fill: PALETTE.mouth, stroke: INK, lineWidth: 0.9 },
  moutho: { d: MOUTH.o, fill: PALETTE.mouth, stroke: INK, lineWidth: 0.8 },
  mouthFlat: { d: MOUTH.flat, stroke: INK, lineWidth: 0.95 },
  mouthWavy: { d: MOUTH.wavy, stroke: INK, lineWidth: 0.9 },
  mouthFrown: { d: MOUTH.frown, stroke: INK, lineWidth: 0.95 },
  mouthCrooked: { d: MOUTH.crooked, stroke: INK, lineWidth: 0.95 },
  mouthSmirk: { d: MOUTH.smirk, stroke: INK, lineWidth: 0.95 },
  mouthYawn: { d: MOUTH.yawn, fill: PALETTE.mouth, stroke: INK, lineWidth: 0.75 },
};

const LIDS = {
  focused: lid(-0.5, -0.5),
  annoyed: lid(0.1, -0.5),
  sad: lid(-1.9, -0.3),
};
FACE_PARTS['lidFocused'] = { d: LIDS.focused.mask, fill: 'base' };
FACE_PARTS['lidFocusedLine'] = { d: LIDS.focused.line, stroke: INK, lineWidth: 0.95 };
FACE_PARTS['lidAnnoyed'] = { d: LIDS.annoyed.mask, fill: 'base' };
FACE_PARTS['lidAnnoyedLine'] = { d: LIDS.annoyed.line, stroke: INK, lineWidth: 1.0 };
FACE_PARTS['lidSad'] = { d: LIDS.sad.mask, fill: 'base' };
FACE_PARTS['lidSadLine'] = { d: LIDS.sad.line, stroke: INK, lineWidth: 0.9 };
/** 单侧眉：s = -1 左眉、1 右眉 */
const brow1 = (s: -1 | 1, inner: number, outer: number, lift: number, arch = 0.7): string => {
  const cx = EYE_SPAN * s;
  return `M ${n(cx - 2.3 * s)} ${n(EYE_Y - 4.3 + inner - lift)} Q ${n(cx)} ${n(EYE_Y - 4.3 - arch + (inner + outer) / 2 - lift)} ${n(cx + 2.3 * s)} ${n(EYE_Y - 4.3 + outer - lift)}`;
};
// 好奇：一边眉毛挑得更高
FACE_PARTS['browCurious'] = { d: `${brow1(-1, 0, 0, 0.9)} ${brow1(1, 0.3, -0.5, 2.0, 1.1)}`, stroke: INK, lineWidth: 0.85 };
FACE_PARTS['browFocused'] = { d: brows(0.6, -0.2), stroke: INK, lineWidth: 0.9 };
FACE_PARTS['browAnnoyed'] = { d: brows(1.3, -0.5), stroke: INK, lineWidth: 0.95 };
FACE_PARTS['browSad'] = { d: brows(-1.1, 0.5), stroke: INK, lineWidth: 0.85 };
FACE_PARTS['browUp'] = { d: brows(-0.2, 0.2, 1.4), stroke: INK, lineWidth: 0.85 };
FACE_PARTS['browProud'] = { d: brows(-0.6, 0.2, 1.0), stroke: INK, lineWidth: 0.85 };
// 凑近看小字：左眼挤成“>”，右眼眯成一条缝
FACE_PARTS['squintShut'] = { d: `M ${n(-EYE_SPAN - 2.1)} ${n(EYE_Y - 1.5)} L ${n(-EYE_SPAN + 1.7)} ${n(EYE_Y + 0.1)} L ${n(-EYE_SPAN - 2.1)} ${n(EYE_Y + 1.6)}`, stroke: INK, lineWidth: 1.05 };
FACE_PARTS['squintBead'] = { d: ell(EYE_SPAN, EYE_Y, BEAD_RX, BEAD_RY), fill: INK };
FACE_PARTS['squintGlint'] = { d: ell(EYE_SPAN - 0.6, EYE_Y - 0.4, 0.5, 0.5), fill: '#FFFFFF' };
FACE_PARTS['squintMask'] = {
  d: `M ${n(EYE_SPAN - 3.4)} ${n(EYE_Y - 0.9)} L ${n(EYE_SPAN + 3.4)} ${n(EYE_Y - 0.9)} L ${n(EYE_SPAN + 3.4)} ${n(EYE_Y - 4.6)} L ${n(EYE_SPAN - 3.4)} ${n(EYE_Y - 4.6)} Z M ${n(EYE_SPAN - 3.4)} ${n(EYE_Y + 0.9)} L ${n(EYE_SPAN + 3.4)} ${n(EYE_Y + 0.9)} L ${n(EYE_SPAN + 3.4)} ${n(EYE_Y + 4.4)} L ${n(EYE_SPAN - 3.4)} ${n(EYE_Y + 4.4)} Z`,
  fill: 'base',
};
FACE_PARTS['squintLine'] = { d: `M ${n(EYE_SPAN - 2.5)} ${n(EYE_Y - 0.9)} L ${n(EYE_SPAN + 2.5)} ${n(EYE_Y - 0.9)}`, stroke: INK, lineWidth: 0.95 };
FACE_PARTS['squintBrow'] = { d: `M ${n(-EYE_SPAN - 2.3)} ${n(EYE_Y - 3.6)} Q ${n(-EYE_SPAN)} ${n(EYE_Y - 3.9)} ${n(-EYE_SPAN + 2.3)} ${n(EYE_Y - 3.0)}`, stroke: INK, lineWidth: 0.9 };

const FACE_SLOTS: readonly FaceSlot[] = ['blush', 'blushCore', 'eyeWhite', 'iris', 'irisArc', 'irisLight', 'lidMask', 'lidLine', 'eyeRing', 'eyesClosed', 'eyesClosedLash', 'brow', 'mouth', 'mouthInner'];

type Expr = Partial<Record<FaceSlot, string>>;
function expr(e: Expr): Record<FaceSlot, string | null> {
  const out = {} as Record<FaceSlot, string | null>;
  for (const s of FACE_SLOTS) out[s] = e[s] ?? null;
  return out;
}
const OPEN: Expr = { iris: 'bead', irisLight: 'glint' };

const EXPRESSIONS: Record<string, Record<FaceSlot, string | null>> = {
  neutral: expr({ ...OPEN, blush: 'blushSoft', mouth: 'mouthSmile' }),
  happy: expr({ ...OPEN, blush: 'blush', mouth: 'mouthOpen', mouthInner: 'tongue' }),
  joy: expr({ eyesClosed: 'arcsUp', blush: 'blushStrong', mouth: 'mouthOpen', mouthInner: 'tongue', brow: 'browUp' }),
  curious: expr({ iris: 'beadBig', irisLight: 'glintBig', brow: 'browCurious', mouth: 'moutho', blush: 'blushSoft' }),
  focused: expr({ ...OPEN, lidMask: 'lidFocused', lidLine: 'lidFocusedLine', brow: 'browFocused', mouth: 'mouthFlat' }),
  surprised: expr({ eyeWhite: 'white', eyeRing: 'ring', iris: 'dot', irisLight: 'dotGlint', brow: 'browUp', mouth: 'mouthO' }),
  shy: expr({ eyesClosed: 'arcsDown', blush: 'blushStrong', blushCore: 'hatch', mouth: 'mouthWavy' }),
  sleepy: expr({ eyesClosed: 'flatShut', eyesClosedLash: 'lashes', blush: 'blushSoft', mouth: 'mouthYawn' }),
  annoyed: expr({ ...OPEN, lidMask: 'lidAnnoyed', lidLine: 'lidAnnoyedLine', brow: 'browAnnoyed', mouth: 'mouthCrooked' }),
  sad: expr({ ...OPEN, lidMask: 'lidSad', lidLine: 'lidSadLine', brow: 'browSad', mouth: 'mouthFrown' }),
  dizzy: expr({ eyesClosed: 'spirals', blush: 'blushSoft', mouth: 'mouthWavy' }),
  love: expr({ iris: 'heart', irisLight: 'heartGlint', blush: 'blushStrong', blushCore: 'hatch', mouth: 'mouthOpen', mouthInner: 'tongue' }),
  'x-proud': expr({ eyesClosed: 'arcsDown', brow: 'browProud', blush: 'blush', mouth: 'mouthSmirk' }),
  'x-squint': expr({ iris: 'squintBead', irisLight: 'squintGlint', lidMask: 'squintMask', lidLine: 'squintLine', eyesClosed: 'squintShut', brow: 'squintBrow', mouth: 'mouthCrooked' }),
};

/** 眨眼：豆豆眼合成一道弧 */
FACE_PARTS['blinkLine'] = { d: flatShut, stroke: INK, lineWidth: 1.05 };
const BLINK: Record<string, string | null> = {
  eyeWhite: null,
  iris: null,
  irisArc: null,
  irisLight: null,
  lidMask: null,
  lidLine: null,
  eyeRing: null,
  eyesClosedLash: null,
  eyesClosed: 'blinkLine',
};

export const BOOKMARK_DESIGN: BookmarkDesign = {
  palette: PALETTE,
  anchors: {
    paperBottomY: BOTTOM,
    notchY: NOTCH,
    foldY: FOLD,
    topY: TOP,
    halfWidth: X1,
    face: FACE,
    eyeSpan: EYE_SPAN,
    gaze: [1.1, 0.75],
    armL: [-SHOULDER[0], SHOULDER[1]],
    armR: SHOULDER,
    handR: [HAND[0] - SHOULDER[0], HAND[1] - SHOULDER[1]],
    handRadius: HAND_R,
    legL: [-HIP[0], HIP[1]],
    legR: HIP,
    clip: [(CL + CR) / 2, TOP],
    ribbon: {
      anchor: [KNOT_C[0] + 0.3, KNOT_C[1] + 0.5],
      segments: 4,
      segmentLength: 10,
      widths: [2.4, 3.9, 4.4, 4.6, 4.0],
      rest: [
        [0, 0],
        [2.6, 9.6],
        [4.2, 19.4],
        [5.4, 29.2],
        [6.2, 39],
      ],
    },
  },
  body: BODY,
  knot: KNOT,
  clipBack: CLIP_BACK,
  clipFront: CLIP_FRONT,
  armL: arm(-1),
  armR: arm(1),
  legL: leg(-1),
  legR: leg(1),
  face: FACE_PARTS,
  faceSlots: FACE_SLOTS,
  expressions: EXPRESSIONS,
  blink: BLINK,
};
