/**
 * 刷新率步长一致性对比（蓝图 9.2 第 2 条、8.3）：同一只 kit-motion 躯体、同一随机种子，
 * 分别以 15 / 30 / 60 / 144fps 跑同一段剧本，把各帧率的轨迹插值到同一组时刻上，与 144fps 逐点比较。
 * 纯计算，不碰页面；工作台把结果画成轨迹图，端到端用例断言最大偏差。
 */
import type { LocomotionSnapshot, PageSnapshot, PetWorld } from '@pawge/contracts';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createSnapshot, entityId, platform, seededRandom, TEST_VIEWPORT } from '@pawge/testkit';

export const COMPARE_FPS = [15, 30, 60, 144] as const;
export type CompareFps = (typeof COMPARE_FPS)[number];

export interface TrackPoint {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

export interface CompareScenario {
  readonly id: 'throw' | 'climb';
  readonly label: string;
  readonly seconds: number;
}

export const COMPARE_SCENARIOS: ReadonlyArray<CompareScenario> = [
  { id: 'throw', label: '抛出：斜向上甩出，撞墙反弹后落地', seconds: 3 },
  { id: 'climb', label: '导航：走到卡片侧壁，攀爬翻上台面', seconds: 8 },
];

export interface CompareResult {
  readonly scenario: CompareScenario['id'];
  readonly tracks: Readonly<Record<CompareFps, ReadonlyArray<TrackPoint>>>;
  /** 各帧率相对 144fps 的最大位置偏差（像素） */
  readonly maxDeviationPx: Readonly<Record<CompareFps, number>>;
  readonly world: { readonly width: number; readonly height: number };
}

const WIDTH = 1280;
const HEIGHT = 800;
/** 比较时刻：每 1/3 秒。15、30、60、144 都能整除 3，四种帧率在这些时刻都恰好有一帧，不引入插值误差 */
const SAMPLE_HZ = 3;

function world(): { snap: PageSnapshot; vp: PetWorld['viewport'] } {
  const ground = platform('ground', { x: 0, y: HEIGHT, width: WIDTH, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
  const card = platform('card', { x: 640, y: 520, width: 320, height: 280 });
  const snap = createSnapshot({ platforms: [ground, card] });
  const vp: PetWorld['viewport'] = { ...TEST_VIEWPORT, width: WIDTH, height: HEIGHT, visible: { x: 0, y: 0, width: WIDTH, height: HEIGHT } };
  return { snap, vp };
}

function run(scenario: CompareScenario, fps: number): TrackPoint[] {
  const { snap, vp } = world();
  const loco = createMotionLocomotion({ heightPx: 72, random: seededRandom(7) });
  loco.spawn(snap, [], vp);
  const dt = 1 / fps;
  let s: LocomotionSnapshot = loco.getState();
  // 先站稳（各帧率同样跑满 2s，起点一致）
  for (let i = 0; i < 2 * fps; i++) s = loco.step(dt, snap, [], vp);
  if (scenario.id === 'throw') {
    loco.beginDrag(s.x, s.y - 36);
    loco.moveDrag(200, 500, 200 - s.x, 500 - (s.y - 36));
    loco.releaseDrag(900, -900);
  } else {
    loco.moveToPoint(200);
    for (let i = 0; i < 4 * fps; i++) loco.step(dt, snap, [], vp);
    loco.navigateToPlatform(entityId('card'));
  }
  const out: TrackPoint[] = [{ t: 0, x: loco.getState().x, y: loco.getState().y }];
  const frames = Math.round(scenario.seconds * fps);
  for (let i = 1; i <= frames; i++) {
    s = loco.step(dt, snap, [], vp);
    out.push({ t: i * dt, x: s.x, y: s.y });
  }
  return out;
}

/** 在轨迹上按时间线性插值 */
export function sampleAt(track: ReadonlyArray<TrackPoint>, t: number): { x: number; y: number } {
  let lo = 0;
  let hi = track.length - 1;
  const first = track[0];
  const last = track[hi];
  if (!first || !last) return { x: 0, y: 0 };
  if (t <= first.t) return first;
  if (t >= last.t) return last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const m = track[mid];
    if (m && m.t <= t) lo = mid;
    else hi = mid;
  }
  const a = track[lo] ?? first;
  const b = track[hi] ?? last;
  const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

export function compareFrameRates(scenario: CompareScenario): CompareResult {
  const tracks = {} as Record<CompareFps, TrackPoint[]>;
  for (const fps of COMPARE_FPS) tracks[fps] = run(scenario, fps);
  const ref = tracks[144];
  const maxDeviationPx = {} as Record<CompareFps, number>;
  const samples = Math.floor(scenario.seconds * SAMPLE_HZ);
  for (const fps of COMPARE_FPS) {
    let worst = 0;
    for (let k = 0; k <= samples; k++) {
      const t = k / SAMPLE_HZ;
      const a = sampleAt(tracks[fps], t); // 恰好落在帧上，插值退化为取值
      const b = sampleAt(ref, t);
      worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y));
    }
    maxDeviationPx[fps] = worst;
  }
  return { scenario: scenario.id, tracks, maxDeviationPx, world: { width: WIDTH, height: HEIGHT } };
}
