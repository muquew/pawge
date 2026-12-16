import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import type { RigClip, RigKey1, RigKey2, RigPackV1 } from '../puppets/rig/rig-pack.js';
import { PLACEHOLDER_GAIT_POSES, PLACEHOLDER_ONESHOT_POSES, markersFor, posesFor, type PlaceholderOptions } from './common.js';

const UP = -Math.PI / 2;
const DOWN = Math.PI / 2;

/** 站立高度 72 单位：脚 0、髋 -20、躯干 -22 ~ -52、头顶 -72 */
const BONES: RigPackV1['bones'] = [
  { id: 'root', parent: null, x: 0, y: 0, rotation: 0, length: 0 },
  { id: 'hip', parent: 'root', x: 0, y: -20, rotation: UP, length: 2 },
  { id: 'body', parent: 'hip', x: 2, y: 0, rotation: 0, length: 30 },
  { id: 'head', parent: 'body', x: 30, y: 0, rotation: 0, length: 20 },
  { id: 'eyes', parent: 'head', x: 11, y: 3, rotation: 0, length: 0 },
  { id: 'armU', parent: 'body', x: 24, y: 4, rotation: Math.PI, length: 10 },
  { id: 'armL', parent: 'armU', x: 10, y: 0, rotation: 0, length: 10 },
  { id: 'legL', parent: 'root', x: -6, y: -20, rotation: DOWN, length: 20 },
  { id: 'legR', parent: 'root', x: 6, y: -20, rotation: DOWN, length: 20 },
];

// 躯干蒙皮：下半跟髋、上半跟躯干，中段两者混合（静止姿态的角色空间）
const BODY_D = 'M -14 -22 C -17 -34 -16 -46 -8 -53 L 8 -53 C 16 -46 17 -34 14 -22 Z';
const BODY_W: Array<Array<readonly [string, number]>> = [
  [['hip', 1]], // M
  [['hip', 0.6], ['body', 0.4]], // C
  [['body', 1]],
  [['body', 1]],
  [['body', 1]], // L
  [['body', 1]], // C
  [['hip', 0.6], ['body', 0.4]],
  [['hip', 1]],
];

const ATTACHMENTS: RigPackV1['attachments'] = {
  leg: { type: 'path', d: 'M 0 0 L 20 0', stroke: 'shade', lineWidth: 6 },
  body: { type: 'skinnedPath', d: BODY_D, weights: BODY_W, fill: 'base', stroke: 'outline', lineWidth: 2 },
  head: { type: 'ellipse', cx: 10, cy: 0, rx: 10, ry: 13, fill: 'base', stroke: 'outline', lineWidth: 2 },
  headSide: { type: 'ellipse', cx: 10, cy: 1, rx: 10, ry: 11, fill: 'base', stroke: 'outline', lineWidth: 2 },
  // 头骨局部 x 轴朝上、y 轴朝前：眼睛是两道竖线
  eyesOpen: { type: 'path', d: 'M -2 -4.5 L 2 -4.5 M -2 4.5 L 2 4.5', stroke: 'outline', lineWidth: 2.5 },
  eyesHappy: { type: 'path', d: 'M -1.5 -7 Q 1.5 -4.5 -1.5 -2 M -1.5 2 Q 1.5 4.5 -1.5 7', stroke: 'outline', lineWidth: 1.5 },
  eyesClosed: { type: 'path', d: 'M 0 -7 L 0 -2 M 0 2 L 0 7', stroke: 'outline', lineWidth: 1.5 },
  eyeSide: { type: 'path', d: 'M -2 6 L 2 6', stroke: 'outline', lineWidth: 2.5 },
  arm: { type: 'path', d: 'M 0 0 L 10 0', stroke: 'base', lineWidth: 5 },
  tongue: { type: 'path', d: 'M 0 8 L 0 26', stroke: 'accent', lineWidth: 3 },
};

const SLOTS: RigPackV1['slots'] = [
  { id: 'legL', bone: 'legL', attachment: 'leg' },
  { id: 'legR', bone: 'legR', attachment: 'leg' },
  { id: 'body', bone: 'body', attachment: 'body' },
  { id: 'head', bone: 'head', attachment: 'head', views: { side: 'headSide' } },
  { id: 'eyes', bone: 'eyes', attachment: 'eyesOpen', views: { side: 'eyeSide' } },
  { id: 'tongue', bone: 'head', attachment: null },
  { id: 'armU', bone: 'armU', attachment: 'arm' },
  { id: 'armL', bone: 'armL', attachment: 'arm' },
];

interface PoseSpec {
  readonly dur: number;
  readonly hip?: number; // 髋下沉（单位）
  readonly lean?: number;
  readonly arm?: number; // 上臂相对下垂的抬起角
  readonly armSwing?: number;
  readonly leg?: number; // 双腿外摆
  readonly legSwing?: number;
}

const POSES: Readonly<Partial<Record<string, PoseSpec>>> = {
  idle: { dur: 2 },
  walk: { dur: 0.8, legSwing: 0.45, armSwing: 0.4 },
  run: { dur: 0.5, legSwing: 0.7, armSwing: 0.8, lean: 0.2 },
  jump: { dur: 0.4, arm: 2.4, leg: 0.3 },
  fall: { dur: 0.4, arm: 2.8, armSwing: 0.2 },
  land: { dur: 0.3, hip: 5, arm: 0.8 },
  climb: { dur: 0.7, arm: 2.6, armSwing: 0.4, legSwing: 0.3 },
  hang: { dur: 2, arm: 3 },
  sit: { dur: 3, hip: 12, leg: 1.2 },
  lie: { dur: 3, hip: 18, lean: 1.2, leg: 1.4 },
  sleep: { dur: 3, hip: 18, lean: 1.2, leg: 1.4 },
  dragged: { dur: 0.6, arm: 2.8, armSwing: 0.3, legSwing: 0.2 },
  thrown: { dur: 0.3, arm: 2, leg: 0.4 },
  dizzy: { dur: 0.9, lean: 0.15, armSwing: 0.4 },
  peek: { dur: 2, lean: 0.3, arm: 1.6 },
  coverEyes: { dur: 2, arm: 2.6 },
  turnAway: { dur: 2, lean: -0.1 },
  interrupted: { dur: 0.4, arm: 1.2 },
  wave: { dur: 0.5, arm: 2.6, armSwing: 0.5 },
  stomp: { dur: 0.6, hip: 3, leg: 0.4 },
  press: { dur: 0.8, lean: 0.2, arm: 1.4 },
  grab: { dur: 1, lean: 0.15, arm: 1.6 },
  toss: { dur: 1, arm: 2.8, armSwing: 0.6 },
  lick: { dur: 0.8, lean: 0.12 },
  cheer: { dur: 0.6, arm: 2.9, armSwing: 0.3, hip: 2 },
  stretch: { dur: 2, arm: 3, lean: -0.1 },
  look: { dur: 2, lean: 0.25, arm: 0.4 },
  read: { dur: 2.5, hip: 12, leg: 1.2, arm: 1.2, lean: 0.15 },
  shrug: { dur: 1, arm: 1.1, armSwing: 0.2 },
  windup: { dur: 0.8, lean: -0.25, arm: 2.2 },
  push: { dur: 0.8, lean: 0.3, arm: 1.5 },
  pull: { dur: 0.8, lean: -0.3, arm: 1.5 },
  carry: { dur: 0.8, arm: 1.6, legSwing: 0.3 },
  catch: { dur: 0.8, arm: 2.4 },
  kick: { dur: 0.6, lean: -0.1, leg: 0.9 },
};

const IDLE: PoseSpec = { dur: 2 };

function swing(dur: number, amp: number, phase = 0): RigKey1[] {
  return [0, 0.25, 0.5, 0.75, 1].map((u): RigKey1 => [u * dur, Math.sin((u + phase) * Math.PI * 2) * amp, 'smooth']);
}

function clipFor(name: string, s: PoseSpec, table: Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>>): RigClip {
  const gait = PLACEHOLDER_GAIT_POSES.has(name);
  const bones: Record<string, { rotate?: RigKey1[]; translate?: RigKey2[] }> = {};
  if (s.hip) bones['hip'] = { translate: [[0, 0, s.hip]] };
  if (s.lean) bones['hip'] = { ...bones['hip'], rotate: [[0, s.lean]] };
  // 上臂静止朝下；抬向前方（+x）在该骨骼链上是负角
  if (s.arm || s.armSwing) bones['armU'] = { rotate: s.armSwing ? swing(s.dur, s.armSwing).map((k): RigKey1 => [k[0], -(k[1] + (s.arm ?? 0)), 'smooth']) : [[0, -(s.arm ?? 0)]] };
  if (s.legSwing) {
    bones['legL'] = { rotate: swing(s.dur, s.legSwing) };
    bones['legR'] = { rotate: swing(s.dur, s.legSwing, 0.5) };
  } else if (s.leg) {
    bones['legL'] = { rotate: [[0, s.leg]] };
    bones['legR'] = { rotate: [[0, -s.leg * 0.5]] };
  }
  if (name === 'idle') bones['body'] = { rotate: swing(s.dur, 0.03) };
  const markers: Record<string, number[]> = {};
  for (const [m, u] of table[name] ?? []) (markers[m] ??= []).push(u * s.dur);
  const clip: RigClip = {
    duration: s.dur,
    loop: !PLACEHOLDER_ONESHOT_POSES.has(name),
    drive: gait ? 'gait' : 'time',
    bones,
    markers,
    ...(name === 'lick' ? { slots: { tongue: [[0, null], [0.2, 'tongue'], [0.4, null]] as Array<readonly [number, string | null]> } } : {}),
    // 按压与捂眼用两骨 IK 把手送到目标点（角色空间）
    ...(name === 'press' ? { ik: [{ bones: ['armU', 'armL'] as const, target: [[0, 18, -38], [0.2, 19, -36, 'smooth'], [0.8, 18, -38]] as RigKey2[], bend: 1 as const }] } : {}),
    ...(name === 'coverEyes' ? { ik: [{ bones: ['armU', 'armL'] as const, target: [[0, 12, -62]] as RigKey2[], bend: -1 as const }] } : {}),
  };
  return clip;
}

/**
 * 占位骨骼包：九根骨骼的小人，覆盖全部核心与动作姿态（私有姿态按 idle 生成），带眨眼、视线、开心表情与一条丝带链。
 * 颜色全部是色板令牌，由木偶按角色色板上色。
 */
export function buildPlaceholderRigPack(character: CharacterSpec, opts: PlaceholderOptions = {}): RigPackV1 {
  const table = markersFor(opts);
  const clips: Record<string, RigClip> = {};
  for (const p of posesFor(character, opts)) clips[p] = clipFor(p, POSES[p] ?? IDLE, table);
  return {
    format: 'pawge-rig',
    version: 1,
    heightUnits: 72,
    bones: BONES,
    slots: SLOTS,
    attachments: ATTACHMENTS,
    clips,
    expressions: { happy: { eyes: 'eyesHappy' }, joy: { eyes: 'eyesHappy' }, sleepy: { eyes: 'eyesClosed' } },
    blink: { eyes: 'eyesClosed' },
    gaze: { bone: 'eyes', rangeX: 1.5, rangeY: 1 },
    chains: [
      { id: 'ribbon', bone: 'head', x: 16, y: -8, angle: Math.PI, segments: 4, segmentLength: 5, restAngle: 0.15, stiffness: 0.3, damping: 0.9, gravityScale: 0.6, maxBend: 0.8, width: [4, 1.5], token: 'accent', layer: 'back' },
    ],
  };
}
