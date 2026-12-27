/**
 * 滑翔时先在空中兜一圈（glideTo 的 airSec）：从起飞点爬升，翻一个竖圈（上面空得下时），绕着页面水平转一两圈，
 * 再对着目标滑下来，快到台面时放平。水平的圈从侧面看是一个扁椭圆：横向速度到两头减为零、再反过来，躯体据此画出转身。
 *
 * 全程位置和速度都连续。航线停在台面上方几像素，最后那一点交还给定位器，落地判定和别的跳跃一样。
 */
export interface AirTourSpec {
  readonly x: number;
  readonly y: number;
  readonly goalX: number;
  /** 目标台面顶边 */
  readonly goalY: number;
  /** 身高（视口像素） */
  readonly h: number;
  /** 飞在这个框里：可见区 */
  readonly within: { readonly left: number; readonly right: number; readonly top: number };
  /** 巡航速度（px/s） */
  readonly speed: number;
  /** 想在空中待多久（秒），尽量接近 */
  readonly sec: number;
}

export interface AirTourPoint {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly facing: -1 | 1;
}

export interface AirTour {
  /** 从起飞到几乎挨着台面多长（秒） */
  readonly sec: number;
  at(t: number): AirTourPoint;
}

/** 离身子边多远才不碰窗口侧边（× 身高）：纸飞机比站着的身子宽 */
const SIDE_ROOM = 0.95;
/** 头顶要空出多少（× 身高） */
const TOP_ROOM = 0.95;
/** 兜圈比台面高多少（× 身高）：高的好看；窗口窄的时候低一些，起飞、落下要的跑道才短 */
const CRUISE_OVER = [1.5, 1.05] as const;
/** 至少高这么多（× 身高），不然没有往下滑的余地 */
const CRUISE_OVER_MIN = 0.75;
/** 水平圈看上去有多扁；目标台面上面空得不多时压得更扁，照样兜得开 */
const FLATNESS = 0.16;
const RADIUS_MIN = 1.2;
const RADIUS_MAX = 5;
/** 转得最快多少（弧度/秒）：圈小就飞慢些，不打转 */
const TURN_MAX = 2.3;
/** 竖圈的半径（× 身高） */
const LOOP_RADIUS = 0.75;
/** 往下滑到这个份上就算挨着台面了（全程的比例） */
const TOUCH = 0.94;

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const smooth = (u: number): number => u * u * (3 - 2 * u);
const smoothRate = (u: number): number => 6 * u * (1 - u);

interface Route {
  readonly dir: -1 | 1;
  /** 水平转几圈（半圈的倍数） */
  readonly turns: number;
  readonly loop: boolean;
  /** 入圈点（也是椭圆的中线） */
  readonly cx: number;
  readonly joinY: number;
  readonly leaveY: number;
  readonly rx: number;
  readonly ry: number;
  readonly v: number;
  readonly climbSec: number;
  readonly loopSec: number;
  readonly turnSec: number;
  readonly glideSec: number;
}

/** 排一条航线；空不出来（卡片贴着顶、窗口太窄）时返回 null，直接滑过去就好 */
export function planAirTour(o: AirTourSpec): AirTour | null {
  const { h } = o;
  const left = o.within.left + SIDE_ROOM * h;
  const right = o.within.right - SIDE_ROOM * h;
  const roof = o.within.top + TOP_ROOM * h;
  const toward = o.goalX < o.x ? -1 : 1;
  let best: Route | null = null;
  let bestCost = Infinity;
  for (const dir of [toward, -toward] as const) {
    for (const turns of [0.5, 1, 1.5, 2]) {
      for (const loop of [true, false]) {
        for (const reach of [1, 1.35, 1.8, 2.4]) {
          for (const cruise of CRUISE_OVER) {
            const r = route(o, { dir: dir as -1 | 1, turns, loop, reach, cruise, left, right, roof });
            if (!r) continue;
            const sec = r.climbSec + r.loopSec + r.turnSec + r.glideSec;
            const cost = Math.abs(sec - o.sec) + (loop ? 0 : 0.7) + (dir === toward ? 0 : 0.5) + 0.2 * turns + 0.15 * reach + (cruise === CRUISE_OVER[0] ? 0 : 0.3) + Math.max(0, 2.4 - r.rx / h) * 0.4;
            if (cost < bestCost) {
              best = r;
              bestCost = cost;
            }
          }
        }
      }
    }
  }
  return best ? fly(o, best) : null;
}

function route(
  o: AirTourSpec,
  c: { readonly dir: -1 | 1; readonly turns: number; readonly loop: boolean; readonly reach: number; readonly cruise: number; readonly left: number; readonly right: number; readonly roof: number },
): Route | null {
  const { h } = o;
  // 半圈收尾时已经掉了头，落点在身后那一边
  const back = c.turns % 1 !== 0;
  const ahead = c.dir * (o.goalX - o.x);
  /** 台面上面这么高的地方够兜圈用 */
  const headroom = o.goalY - CRUISE_OVER_MIN * h - c.roof;
  if (headroom < 0) return null;
  let rx = 2.4 * h;
  let v = o.speed;
  let out: Route | null = null;
  // 半径、速度、落差互相牵着：来回几遍就稳了
  for (let i = 0; i < 4; i++) {
    const ry = Math.min(rx * FLATNESS, headroom / 2);
    const over = Math.max(c.loop ? 2 * LOOP_RADIUS * h : 0, 2 * ry);
    const leaveY = Math.max(o.goalY - c.cruise * h, c.roof + 2 * ry);
    const joinY = Math.max(Math.min(o.y - 0.8 * c.cruise * h, leaveY), c.roof + over);
    if (joinY > leaveY + 1) return null;
    const fall = o.goalY - leaveY + (back ? 2 * ry : 0);
    const runMin = Math.max(1.4 * h, 1.1 * Math.abs(joinY - o.y));
    const glideMin = Math.max(2 * h, 1.5 * fall);
    const glide = back ? Math.max(glideMin * c.reach, runMin - ahead) : glideMin * c.reach;
    const cx = back ? o.goalX + c.dir * glide : o.goalX - c.dir * glide;
    const run = c.dir * (cx - o.x);
    if (run < runMin - 0.5) return null;
    const room = Math.min(cx - c.left, c.right - cx, RADIUS_MAX * h);
    if (room < RADIUS_MIN * h) return null;
    const climbSec = Math.max(0.45, (1.05 * Math.hypot(run, joinY - o.y)) / v);
    const loopSec = c.loop ? (TAU * LOOP_RADIUS * h) / v : 0;
    const spare = o.sec - climbSec - loopSec - glide / v;
    rx = clamp((spare * v) / (TAU * c.turns), RADIUS_MIN * h, room);
    v = Math.min(o.speed, TURN_MAX * rx);
    out = { dir: c.dir, turns: c.turns, loop: c.loop, cx, joinY, leaveY, rx, ry: Math.min(rx * FLATNESS, ry), v, climbSec, loopSec, turnSec: (TAU * c.turns * rx) / v, glideSec: glide / v };
  }
  return out;
}

function fly(o: AirTourSpec, r: Route): AirTour {
  const { ry } = r;
  const rl = LOOP_RADIUS * o.h;
  const start = { vx: 0.8 * r.dir * r.v, vy: -r.v * clamp((o.y - r.joinY) / Math.max(1, Math.abs(r.cx - o.x)), 0.25, 0.75) };
  const home: -1 | 1 = r.turns % 1 === 0 ? r.dir : r.dir === 1 ? -1 : 1;
  // 半圈收尾时在椭圆的另一边
  const leaveY = r.leaveY - (home === r.dir ? 0 : 2 * ry);
  const sec = r.climbSec + r.loopSec + r.turnSec + TOUCH * r.glideSec;
  return {
    sec,
    at(time) {
      let t = clamp(time, 0, sec);
      if (t < r.climbSec) {
        const T = r.climbSec;
        const u = t / T;
        const hermite = (p0: number, v0: number, p1: number, v1: number): readonly [number, number] => {
          const u2 = u * u;
          const u3 = u2 * u;
          const p = (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * T * v0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * T * v1;
          const v = ((6 * u2 - 6 * u) * (p0 - p1)) / T + (3 * u2 - 4 * u + 1) * v0 + (3 * u2 - 2 * u) * v1;
          return [p, v];
        };
        const [x, vx] = hermite(o.x, start.vx, r.cx, r.dir * r.v);
        const [y, vy] = hermite(o.y, start.vy, r.joinY, 0);
        return { x, y, vx, vy, facing: r.dir };
      }
      t -= r.climbSec;
      if (t < r.loopSec) {
        const w = r.v / rl;
        const a = w * t;
        return { x: r.cx + r.dir * rl * Math.sin(a), y: r.joinY - rl * (1 - Math.cos(a)), vx: r.dir * r.v * Math.cos(a), vy: -r.v * Math.sin(a), facing: r.dir };
      }
      t -= r.loopSec;
      if (t >= r.turnSec) {
        t -= r.turnSec;
        const u = t / r.glideSec;
        return { x: r.cx + home * r.v * t, y: leaveY + (o.goalY - leaveY) * smooth(u), vx: home * r.v, vy: ((o.goalY - leaveY) * smoothRate(u)) / r.glideSec, facing: home };
      }
      const w = r.v / r.rx;
      const a = w * t;
      const u = t / r.turnSec;
      const vx = r.dir * r.v * Math.cos(a);
      return {
        x: r.cx + r.dir * r.rx * Math.sin(a),
        y: r.joinY + (r.leaveY - r.joinY) * smooth(u) - ry * (1 - Math.cos(a)),
        vx,
        vy: ((r.leaveY - r.joinY) * smoothRate(u)) / r.turnSec - ry * w * Math.sin(a),
        facing: vx < 0 ? -1 : 1,
      };
    },
  };
}
