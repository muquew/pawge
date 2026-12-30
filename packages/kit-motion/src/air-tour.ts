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
  /** 只朝这一边起飞；不给就两边都试，朝着目标的优先 */
  readonly dir?: -1 | 1 | undefined;
  /** 朝 home 那边落下来时，离落点多远先挨着台面，剩下的贴着台面滑过去（定位器管）；不给就落在落点上 */
  readonly skid?: ((home: -1 | 1) => number) | undefined;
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

/** 起飞、转圈、下滑各要多大地方（× 身高） */
interface Room {
  /** 离身子边多远才不碰窗口侧边：纸飞机比站着的身子宽 */
  readonly side: number;
  /** 头顶要空出多少 */
  readonly top: number;
  /** 兜圈比台面至少高这么多，不然没有往下滑的余地 */
  readonly over: number;
  /** 爬升时横着至少飞这么远 */
  readonly run: number;
  /** 水平圈的半径最小多少，先按多大排 */
  readonly radius: number;
  readonly firstRadius: number;
  /** 下滑时横着至少飞这么远 */
  readonly glide: number;
  /** 起飞那一程爬不到该有的高度时，剩下的转圈时接着爬（盘旋着上去）：横着的速度至少是往上爬的这么多倍 */
  readonly spiral?: number;
}
const ROOMY: Room = { side: 0.95, top: 0.95, over: 0.75, run: 1.4, radius: 1.2, firstRadius: 2.4, glide: 2 };
/**
 * 上面那样排不出、目标横着又不到这么多个身高远时（手机那么窄的窗口）：圈小一点，跑道短一点，转到两头时贴得离窗口边近一点（那会儿飞机正对着人，看上去很窄）；
 * 目标几乎就在头顶上，也是绕着圈上去，不像坐电梯
 */
const TIGHT_FAR = 6;
const TIGHT: Room = { side: 0.6, top: 0.86, over: 0.45, run: 1.1, radius: 0.9, firstRadius: 1.2, glide: 1.5, spiral: 2 };
/** 兜圈比台面高多少（× 身高）：高的好看；窗口窄的时候低一些，起飞、落下要的跑道才短 */
const CRUISE_OVER = [1.5, 1.05] as const;
/** 水平圈看上去有多扁；目标台面上面空得不多时压得更扁，照样兜得开 */
const FLATNESS = 0.16;
const RADIUS_MAX = 5;
/** 转得最快多少（弧度/秒）：圈小就飞慢些，不打转 */
const TURN_MAX = 2.3;
/** 竖圈的半径（× 身高） */
const LOOP_RADIUS = 0.75;
/** 离台面、离落点剩这么一点就交还给定位器：下滑那一程的比例，且横着不超过 LEFT_OVER 个身高（滑得长的时候 6% 也是一大截，会落在窄卡片外面） */
const TOUCH_LEFT = 0.06;
const LEFT_OVER = 0.2;
/** 页面太宽、想待的时间里飞不到：飞快些 */
const PACES = [1, 1.3, 1.7, 2.2] as const;
/** 飞得比这还快就不翻竖圈：圈就那么大，转起来像陀螺 */
const LOOP_PACE_MAX = 1.3;
/** 爬升时横着至少飞落差的多少倍：先挑缓的，目标高高在上又离得不远时才陡着上去 */
const CLIMB_RUNS = [1.1, 0.5] as const;
/** 不兜了、直接去落下的那一程最快能到巡航的多少倍 */
const LANDING_RUSH = 1.5;
/** 比想待的久这么多倍还飞不到，就不兜圈了 */
const SEC_MAX = 1.5;

/** 起飞的方向和瞄准的方向相反，要多扣多少分：只有朝前那边实在排不开，才掉头往后飞 */
const AWAY_COST = 4;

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
  /** 下滑那一程飞到哪儿就交还给定位器（0–1） */
  readonly touch: number;
}

/** 排一条航线；空不出来（卡片贴着顶、窗口太窄）时返回 null，直接滑过去就好 */
export function planAirTour(o: AirTourSpec): AirTour | null {
  // 离得远的，直接滑过去就很好看，不为了兜圈去挤
  const best = bestRoute(o, ROOMY) ?? (Math.abs(o.goalX - o.x) < TIGHT_FAR * o.h ? bestRoute(o, TIGHT) : null);
  return best ? fly(o, best) : null;
}

function bestRoute(o: AirTourSpec, room: Room): Route | null {
  const { h } = o;
  const left = o.within.left + room.side * h;
  const right = o.within.right - room.side * h;
  const roof = o.within.top + room.top * h;
  const toward = o.goalX < o.x ? -1 : 1;
  let best: Route | null = null;
  let bestCost = Infinity;
  for (const dir of [toward, -toward] as const) {
    if (o.dir !== undefined && dir !== o.dir) continue;
    for (const turns of [0.5, 1, 1.5, 2]) {
      for (const loop of [true, false]) {
        for (const reach of [1, 1.35, 1.8, 2.4]) {
          for (const cruise of CRUISE_OVER) {
            for (const pace of PACES) {
              if (loop && pace > LOOP_PACE_MAX) continue;
              for (const climbRun of CLIMB_RUNS) {
                const r = route(o, { dir: dir as -1 | 1, turns, loop, reach, cruise, climbRun, speed: o.speed * pace, left, right, roof, least: room });
                if (!r) continue;
                const sec = r.climbSec + r.loopSec + r.turnSec + r.glideSec;
                if (sec > o.sec * SEC_MAX) continue;
                const cost =
                  Math.abs(sec - o.sec) + (loop ? 0 : 0.7) + (dir === toward ? 0 : AWAY_COST) + 0.2 * turns + 0.15 * reach + (cruise === CRUISE_OVER[0] ? 0 : 0.3) + Math.max(0, 2.4 - r.rx / h) * 0.4 + 2.5 * (pace - 1) + (climbRun === CLIMB_RUNS[0] ? 0 : 1);
                if (cost < bestCost) {
                  best = r;
                  bestCost = cost;
                }
              }
            }
          }
        }
      }
    }
  }
  return best;
}

function route(
  o: AirTourSpec,
  c: { readonly dir: -1 | 1; readonly turns: number; readonly loop: boolean; readonly reach: number; readonly cruise: number; readonly climbRun: number; readonly speed: number; readonly left: number; readonly right: number; readonly roof: number; readonly least: Room },
): Route | null {
  const { h } = o;
  const { least } = c;
  // 半圈收尾时已经掉了头，落点在身后那一边
  const back = c.turns % 1 !== 0;
  const home = back ? (c.dir === 1 ? -1 : 1) : c.dir;
  const goalX = o.goalX - home * (o.skid?.(home) ?? 0);
  const ahead = c.dir * (goalX - o.x);
  /** 台面上面这么高的地方够兜圈用 */
  const headroom = o.goalY - least.over * h - c.roof;
  if (headroom < 0) return null;
  let rx = least.firstRadius * h;
  let v = c.speed;
  let out: Route | null = null;
  // 半径、速度、落差互相牵着：来回几遍就稳了
  for (let i = 0; i < 4; i++) {
    const ry = Math.min(rx * FLATNESS, headroom / 2);
    const over = Math.max(c.loop ? 2 * LOOP_RADIUS * h : 0, 2 * ry);
    const leaveY = Math.max(o.goalY - c.cruise * h, c.roof + 2 * ry);
    let joinY = Math.max(Math.min(o.y - 0.8 * c.cruise * h, leaveY), c.roof + over);
    if (joinY > leaveY + 1) return null;
    const fall = o.goalY - leaveY + (back ? 2 * ry : 0);
    const runMin = Math.max(least.run * h, least.spiral === undefined ? c.climbRun * Math.abs(joinY - o.y) : 0);
    // 飞得快就滑得长：放平、压下去都不突然
    const glideMin = (Math.max(least.glide * h, 1.5 * fall) * c.speed) / o.speed;
    const glide = back ? Math.max(glideMin * c.reach, runMin - ahead) : glideMin * c.reach;
    const cx = goalX - home * glide;
    const run = c.dir * (cx - o.x);
    if (run < runMin - 0.5) return null;
    if (least.spiral !== undefined) joinY = Math.max(joinY, o.y - run / c.climbRun);
    const room = Math.min(cx - c.left, c.right - cx, RADIUS_MAX * h);
    if (room < least.radius * h) return null;
    const climbSec = Math.max(0.45, (1.05 * Math.hypot(run, joinY - o.y)) / v);
    const loopSec = c.loop ? (TAU * LOOP_RADIUS * h) / v : 0;
    const spare = o.sec - climbSec - loopSec - glide / v;
    rx = clamp((spare * v) / (TAU * c.turns), least.radius * h, room);
    v = Math.min(c.speed, TURN_MAX * rx);
    out = { dir: c.dir, turns: c.turns, loop: c.loop, cx, joinY, leaveY, rx, ry: Math.min(rx * FLATNESS, ry), v, climbSec, loopSec: c.loop ? (TAU * LOOP_RADIUS * h) / v : 0, turnSec: (TAU * c.turns * rx) / v, glideSec: glide / v, touch: 1 - Math.min(TOUCH_LEFT, (LEFT_OVER * h) / glide) };
    // 盘旋着上去：往上爬得比横着飞还快就成了垂直升降
    if (joinY - leaveY > 1 && (1.5 * (joinY - leaveY) * (least.spiral ?? 0)) / out.turnSec > v) return null;
  }
  return out;
}

/** 两头的位置和速度都给定的一段：t 时刻的位置与速度 */
function hermite(t: number, T: number, p0: number, v0: number, p1: number, v1: number): readonly [number, number] {
  const u = t / T;
  const u2 = u * u;
  const u3 = u2 * u;
  const p = (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * T * v0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * T * v1;
  const v = ((6 * u2 - 6 * u) * (p0 - p1)) / T + (3 * u2 - 4 * u + 1) * v0 + (3 * u2 - 2 * u) * v1;
  return [p, v];
}

/**
 * 不兜了，从这会儿的位置和速度接上，直接滑到台面上：页面滚了、窗口窄了、卡片挪了，剩下的航线会飞出画面或落在卡片外面时用。
 * 飞到时几乎挨着台面，正轻轻往下
 */
export function planLanding(o: {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly goalX: number;
  readonly goalY: number;
  /** 横着不出这个范围 */
  readonly left: number;
  readonly right: number;
  readonly h: number;
  readonly speed: number;
  /** 挨着台面时往下的速度 */
  readonly touchdown: number;
  /** 同 AirTourSpec.skid */
  readonly skid?: ((home: -1 | 1) => number) | undefined;
  /** 已经在往下落了，还剩这么久：接着落完，不从头再来一程（卡片一直在动时，每一帧都重来就永远落不下） */
  readonly remaining?: number;
}): AirTour {
  const far = o.goalX - o.x;
  const home: -1 | 1 = Math.abs(far) > 0.5 * o.h ? (far < 0 ? -1 : 1) : o.vx < 0 ? -1 : 1;
  // 留一小段贴着台面滑；已经离得这么近了就不往回折
  const dx = far - home * Math.min(o.skid?.(home) ?? 0, Math.max(0, far * home));
  const leg = (sec: number) => {
    // 先收着点，不然短短一程会甩出去再拐回来
    const cap = (Math.abs(dx) + o.h) / sec;
    // 正往窗口边上飞：剩多少地方就冲多远（这一段最多甩出去 0.15 × 速度 × 时长）
    const vx0 = clamp(o.vx, Math.max(-cap, (-5 * Math.max(0, o.x - o.left)) / sec), Math.min(cap, (5 * Math.max(0, o.right - o.x)) / sec));
    const vy0 = clamp(o.vy, -o.h / sec, o.speed);
    const vx1 = home * Math.min(0.6 * o.speed, cap);
    return (t: number) => [hermite(t, sec, o.x, vx0, o.x + dx, vx1), hermite(t, sec, o.y, vy0, o.goalY - 1, o.touchdown)] as const;
  };
  const way = Math.hypot(dx, o.goalY - o.y);
  let sec = o.remaining === undefined ? Math.max(0.8, (1.1 * way) / o.speed) : Math.max(o.remaining, way / (LANDING_RUSH * o.speed));
  // 半路最快的那一下也别比巡航快太多：不然就飞久一点
  const rush = (s: number): number => Math.max(...[0.2, 0.35, 0.5, 0.65, 0.8].map((u) => leg(s)(u * s)).map(([x, y]) => Math.hypot(x[1], y[1])));
  while (o.remaining === undefined && rush(sec) > LANDING_RUSH * o.speed && sec < 6) sec *= 1.15;
  const at = leg(sec);
  let facing: -1 | 1 = o.vx < 0 ? -1 : 1;
  return {
    sec,
    at(time) {
      const [[x, vx], [y, vy]] = at(clamp(time, 0, sec));
      if (vx !== 0) facing = vx < 0 ? -1 : 1;
      return { x, y, vx, vy, facing };
    },
  };
}

function fly(o: AirTourSpec, r: Route): AirTour {
  const { ry } = r;
  const rl = LOOP_RADIUS * o.h;
  const start = { vx: 0.8 * r.dir * r.v, vy: -r.v * clamp((o.y - r.joinY) / Math.max(1, Math.abs(r.cx - o.x)), 0.25, 0.75) };
  const home: -1 | 1 = r.turns % 1 === 0 ? r.dir : r.dir === 1 ? -1 : 1;
  // 半圈收尾时在椭圆的另一边
  const leaveY = r.leaveY - (home === r.dir ? 0 : 2 * ry);
  const sec = r.climbSec + r.loopSec + r.turnSec + r.touch * r.glideSec;
  return {
    sec,
    at(time) {
      let t = clamp(time, 0, sec);
      if (t < r.climbSec) {
        const T = r.climbSec;
        const [x, vx] = hermite(t, T, o.x, start.vx, r.cx, r.dir * r.v);
        const [y, vy] = hermite(t, T, o.y, start.vy, r.joinY, 0);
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
