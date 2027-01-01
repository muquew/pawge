import { lengthOf, middleOf, reachFrom, reachOf, type DrawnPart } from './drawn.js';

/** 一帧里画出来的身子 */
export interface MotionFrame {
  /** 秒 */
  readonly t: number;
  /** 脚在哪儿，像素。不要带着页面滚动（加上 scrollY），不然滚一下就成了它自己跳 */
  readonly x: number;
  readonly y: number;
  /** 画出来的各块，和 x、y 用同一个坐标系 */
  readonly parts: ReadonlyArray<DrawnPart>;
  /** 在做什么姿势。写进报告，也用来认出是哪一帧换的姿势 */
  readonly pose: string;
  /** 不是自己在地上走（半空、落地的那一下、攀着挂着）：快慢由重力和撞击定，急一点说得通 */
  readonly air?: boolean | undefined;
  /** 位置不归它管（被访客拎着、脚下的东西在挪） */
  readonly held?: boolean | undefined;
  /** 这一刻在窗口外面，看不见 */
  readonly unseen?: boolean | undefined;
}

/** 一处不顺 */
export interface MotionFault {
  /** 第几帧（从 0 数），和它的秒数 */
  readonly frame: number;
  readonly t: number;
  /**
   * - pop：一帧（最多三帧）之内挪开一大截，前一帧、后一帧却都没有这么动。看着是跳了一下
   * - flash：只有这一帧是另一个样子，下一帧又回来了。看着是闪了一下
   * - gone：身上少了一块（或者整只不见了），几帧以后又有了
   * - jolt：整只在地上走着，一眨眼就从站着到全速、从全速到站住，或者掉了个头
   * - freeze：换姿势的那一帧，手脚身子正动着忽然都停住了
   * - stall：这样停住以后愣着，过一会儿才接着动
   */
  readonly rule: 'pop' | 'flash' | 'gone' | 'jolt' | 'freeze' | 'stall';
  /** 哪一块（DrawnPart.key）；整只一起的是 whole，手脚身子合在一起算的是 body */
  readonly part: string;
  /** pop、flash：多挪了几个身高（像素画的 flash 是这幅画有几成不一样）；jolt：快慢一下子差了一秒几个身高；freeze：停住以前一秒动几个身高；gone、stall：多少秒 */
  readonly by: number;
  /** 那会儿的姿势：前一帧 > 这一帧 */
  readonly pose: string;
  /** 那一块的正中在脚的哪儿（像素，右、下为正） */
  readonly at?: readonly [x: number, y: number];
}

export interface MotionRules {
  /** 身高（像素，按画出来的大小） */
  readonly heightPx: number;
  /** 身上软的、自己会飘的（对着 DrawnPart.key 找）：手脚停没停住，不看它 */
  readonly loose?: RegExp | undefined;
  /** 一帧之内多挪这么多个身高就算跳；两三帧里挪的放宽一点（见 SLOWER） */
  readonly pop?: number | undefined;
  /** 像素画的重心：一格画面换一格，本来就一跳一跳 */
  readonly pixelPop?: number | undefined;
  /** 单单一帧挪开这么多个身高就算闪 */
  readonly flash?: number | undefined;
  /** 像素画单单一帧有这么多成不一样就算闪 */
  readonly pixelFlash?: number | undefined;
  /** JOLT_SEC 里快慢差出一秒这么多个身高，就算急起急停 */
  readonly jolt?: number | undefined;
  /** 手脚一秒动这么多个身高以上，才谈得上忽然停住 */
  readonly freeze?: number | undefined;
  /** 停住以后愣上这么多秒，就不只是停得急了 */
  readonly stall?: number | undefined;
}

/** 急起急停看的是这么短一会儿里的快慢（秒） */
const JOLT_SEC = 0.05;
/** 换姿势的那一帧还留着原来速度的几成以下，算忽然停住 */
const FROZEN = 0.3;
/** 停住以后，手脚又动到一秒这么多个身高，是接着动了；这么久还没动，是本来就该停在这儿（秒） */
const MOVING_AGAIN = 0.5;
const STALL_MAX_SEC = 1;
/** 少了的那一块这么快又回来，不会是它自己收起来的（秒） */
const GONE_SEC = 0.15;
/** 小于这么多个身高的（眼珠、嘴、曲别针上的高光）不单独算：表情一换它们本来就换 */
const SMALL = 0.1;
/** 有这么长的才算身上的一块：少了看得出来。脸上的笔画换表情时本来就来来去去 */
const LIMB = 0.25;
/** 两三帧里挪完的，看着比一帧里跳过去的轻，真的动作也有这么快的：挪的路除以它再算 */
const SLOWER = 1.4;
/** 头一帧、末一帧各挪了全程的这么多，才算是分几帧挪的 */
const SHARE = 0.15;
/** 比对像素画用的格子有多大（像素） */
const GRID_PX = 2;

interface Track {
  readonly key: string;
  /** 最近几帧伸到哪儿（相对脚），新的在后 */
  readonly past: ReadonlyArray<ReadonlyArray<number>>;
  /** 刚才给剪掉了一截 */
  readonly cut: boolean;
}
type Reach = ReadonlyArray<number>;

/** 最多看几帧里挪完的 */
const WINDOW = 3;
const gap = (p: Reach, q: Reach): number => Math.max(...p.map((r, k) => Math.abs(r - (q[k] ?? r))));

/** 照刚才的走法，这一帧该到哪儿：手脚交叉的时候，离得最近的常常是另一只 */
function ahead({ past }: Track): Reach {
  const [b, c] = [past[past.length - 2], past[past.length - 1] ?? []];
  return b ? c.map((r, k) => 2 * r - (b[k] ?? r)) : c;
}

/** 同一块东西转到暗处颜色会变：认的是怎么画的、有几个点。软的单独认 */
const kindOf = (key: string, loose?: RegExp): string => `${key.split(' ')[0] ?? ''} ${key.split(' ').at(-1) ?? ''} ${String(loose?.test(key) === true)}`;

/** 左手和右手是同一支笔画的，先画哪只会换：位置最对得上的才是原来那只 */
function follow(tracks: ReadonlyArray<Track>, parts: ReadonlyArray<DrawnPart>, loose?: RegExp): { readonly next: Track[]; readonly lost: Track[] } {
  const pairs: { track: Track; part: DrawnPart; d: number }[] = [];
  for (const track of tracks) {
    const at = ahead(track);
    for (const part of parts) if (kindOf(part.key, loose) === kindOf(track.key, loose)) pairs.push({ track, part, d: gap(at, part.reach) });
  }
  pairs.sort((a, b) => a.d - b.d);
  const used = new Set<Track | DrawnPart>();
  const next: Track[] = [];
  for (const { track, part } of pairs) {
    if (used.has(track) || used.has(part)) continue;
    used.add(track).add(part);
    next.push({ key: part.key, past: [...track.past.slice(-WINDOW - 2), part.reach], cut: part.cut === true });
  }
  for (const part of parts) if (!used.has(part)) next.push({ key: part.key, past: [part.reach], cut: part.cut === true });
  return { next, lost: tracks.filter((t) => !used.has(t)) };
}

/**
 * 最后一步以前的那 w 步，比前面一步、后面一步照样走下去多挪了多少。
 * 一个方向一个方向地比：越过去又慢下来的，两头总有一头对得上
 */
function leap(past: ReadonlyArray<Reach>, w: number): number {
  const [o, a, in1, out1, b, z] = [-w - 3, -w - 2, -w - 1, -3, -2, -1].map((n) => past[past.length + n]);
  if (!o || !a || !in1 || !out1 || !b || !z) return 0;
  return Math.max(
    ...a.map((from, k) => {
      const d = (b[k] ?? 0) - from;
      // 一帧里跳完、别的几帧没动的，已经按一帧算过了
      if (w > 1 && Math.min(((in1[k] ?? 0) - from) * d, ((b[k] ?? 0) - (out1[k] ?? 0)) * d) < SHARE * d * d) return 0;
      const [before, after] = [d - w * (from - (o[k] ?? 0)), d - w * ((z[k] ?? 0) - (b[k] ?? 0))];
      return before * after <= 0 ? 0 : Math.min(Math.abs(before), Math.abs(after));
    }),
  );
}

/** 一帧里跳过去的，和两三帧里挪过去的，取厉害的那个 */
const most = (past: ReadonlyArray<Reach>, steps: ReadonlyArray<number>): number => Math.max(0, ...steps.map((w) => leap(past, w) / (w === 1 ? 1 : SLOWER)));

/** 中间那一帧单独挪开了多少：去了又回来 */
function blink(past: ReadonlyArray<Reach>): number {
  const [a, b, c] = past.slice(-3);
  if (!a || !b || !c) return 0;
  return Math.max(
    ...b.map((r, k) => {
      const [out, back] = [r - (a[k] ?? r), r - (c[k] ?? r)];
      return out * back <= 0 ? 0 : Math.min(Math.abs(out), Math.abs(back));
    }),
  );
}

/** 一幅像素画占了哪些格子，相对脚 */
function picture(cells: Float32Array, x: number, y: number): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < cells.length; i += 4) {
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map((k) => Math.round(((cells[i + k] ?? 0) - Math.round(k % 2 === 0 ? x : y)) / GRID_PX));
    for (let v = y0 ?? 0; v < (y1 ?? 0); v++) for (let u = x0 ?? 0; u < (x1 ?? 0); u++) out.add((v + 500) * 1000 + u + 500);
  }
  return out;
}

/** 两幅画有几成对不上 */
function unlike(p: ReadonlySet<number>, q: ReadonlySet<number>): number {
  let both = 0;
  for (const k of p) if (q.has(k)) both++;
  return (p.size + q.size - 2 * both) / Math.max(1, p.size, q.size);
}

/** n 帧以前那一步挪了多少；这中间离过地、出过窗口的不比 */
function calm(frames: ReadonlyArray<MotionFrame>, i: number, n: number): readonly [number, number] | null {
  const [p, q] = [frames[i - n - 1], frames[i - n]];
  if (!p || !q) return null;
  for (let k = i - n - 1; k <= i; k++) if ([frames[k]?.air, frames[k]?.held, frames[k]?.unseen].includes(true)) return null;
  return [q.x - p.x, q.y - p.y];
}

/**
 * 逐帧量画出来的身子，找出一下子跳开、一下子停住、闪一下的地方。
 * 整只往哪儿走，和手脚身子相对脚怎么动，分开量：走得快不等于手脚在闪。
 * 站着、走着、演着都用同一把尺子，和姿势是什么、是哪只宠物无关
 */
export function motionFaults(frames: ReadonlyArray<MotionFrame>, rules: MotionRules): MotionFault[] {
  const { heightPx, loose, pop = 0.32, pixelPop = 0.35, flash = 0.17, pixelFlash = 0.33, jolt = 1.2, freeze = 1.2, stall = 0.15 } = rules;
  const out: MotionFault[] = [];
  let tracks: Track[] = [];
  /** 刚刚不见了的：几帧之内又画出来，就是闪没了 */
  let lost: { readonly key: string; readonly at: Reach; readonly since: number }[] = [];
  let whole: Reach[] = [];
  let pictures: ReadonlySet<number>[] = [];
  /** 一次起步连着好几帧都算得出来：从哪一帧起的 */
  let joltFrom = -Infinity;
  /** 露过面了：从边上探头时，头几帧整只还躲在后面 */
  let shown = false;
  let stopped: { readonly since: number; readonly pose: string } | null = null;
  for (const [i, f] of frames.entries()) {
    const c = frames[i - 1];
    const names = `${frames[i - 2]?.pose ?? ''} > ${c?.pose ?? ''}`;
    const fault = (rule: MotionFault['rule'], part: string, by: number, frame = i - 1, pose = names, reach?: Reach): void => {
      out.push({ frame, t: frames[frame]?.t ?? 0, rule, part, by, pose, ...(reach ? { at: middleOf(reach) } : {}) });
    };
    if (f.unseen === true) {
      [tracks, lost, whole, pictures, stopped, shown] = [[], [], [], [], null, false];
      continue;
    }
    const here = f.parts.flatMap((p): DrawnPart[] => (p.cells || lengthOf(p.reach) >= SMALL * heightPx ? [{ ...p, reach: reachFrom(p.reach, f.x, f.y) }] : []));
    const { next, lost: dropped } = follow(tracks, here, loose);
    tracks = next;
    const sec = c ? f.t - c.t : 1 / 60;
    const perSec = (px: number): number => px / sec / heightPx;

    // 整只不见了；少了一块，又回来了
    const body = here.filter((p) => loose?.test(p.key) !== true);
    if (body.length > 0) shown = true;
    else if (shown) fault('gone', 'whole', sec, i, `${c?.pose ?? ''} > ${f.pose}`);
    lost = lost.filter((l) => f.t - l.since <= GONE_SEC);
    for (const t of tracks) {
      if (t.past.length > 1) continue;
      const k = lost.findIndex((l) => kindOf(l.key, loose) === kindOf(t.key, loose));
      const was = lost[k];
      if (!was) continue;
      lost.splice(k, 1);
      fault('gone', t.key, f.t - was.since, i - 1, names, was.at);
    }
    for (const t of dropped) {
      const at = t.past[t.past.length - 1] ?? [];
      // 滑到卡片的边后面去的，不是闪没了
      if (!t.cut && lengthOf(at) >= LIMB * heightPx) lost.push({ key: t.key, at, since: f.t });
    }

    // 整只。被拎着的那一步不归它管；松手以后就归它了
    whole = [...whole.slice(-WINDOW - 2), reachOf([[f.x, f.y]])];
    const hop = most(whole, [1, 2, 3].filter((w) => frames.slice(Math.max(0, i - w), i).every((o) => o.held !== true))) / heightPx;
    if (hop > pop) fault('pop', 'whole', hop);
    const then = calm(frames, i, Math.max(1, Math.round(JOLT_SEC / sec)));
    if (then && c) {
      const by = perSec(Math.hypot(f.x - c.x - then[0], f.y - c.y - then[1]));
      const last = out.findLastIndex((o) => o.rule === 'jolt');
      // 只记最厉害的那一帧
      const again = f.t - joltFrom < 2 * JOLT_SEC && last >= 0;
      if (by > jolt && (!again || by > (out[last]?.by ?? 0))) {
        if (again) out.splice(last, 1);
        else joltFrom = f.t;
        fault('jolt', 'whole', by, i, `${frames[i - 2]?.pose ?? ''} > ${f.pose}`);
      }
    }

    // 像素画：是不是只有一帧换成了别的画
    const cells = f.parts.find((p) => p.cells)?.cells;
    pictures = cells ? [...pictures.slice(-2), picture(cells, f.x, f.y)] : [];
    const [pa, pb, pc] = pictures;
    if (pa && pb && pc) {
      const by = Math.min(unlike(pa, pb), unlike(pb, pc));
      const less = by > pixelFlash ? by - unlike(pa, pc) : 0;
      if (less > pixelFlash) fault('flash', 'pixels', less);
    }

    // 手脚和身子，相对脚
    let [was, kept, going, n] = [0, 0, 0, 0];
    for (const { key, past } of tracks) {
      const [q, r, s] = past.slice(-3);
      const pixels = key === 'pixels';
      if (q && r && s && !pixels && loose?.test(key) !== true) {
        // 像素画一格画面要停好几帧，说不上停得急不急
        for (const [k, far] of s.entries()) {
          const [d1, d2] = [(r[k] ?? 0) - (q[k] ?? 0), far - (r[k] ?? 0)];
          was += d1 * d1;
          kept += d1 * d2;
          going += d2 * d2;
          n++;
        }
      }
      // 像素画换一格就是一跳，飘带甩一下也就两三帧：只看一帧里的
      const jump = most(past, pixels || loose?.test(key) === true ? [1] : [1, 2, 3]) / heightPx;
      if (jump > (pixels ? pixelPop : pop)) fault('pop', key, jump, i - 1, names, s);
      const by = pixels ? 0 : blink(past) / heightPx;
      if (by > flash) fault('flash', key, by, i - 1, names, r);
    }
    // 一个方向上只看得到速度的一部分：转一圈平均下来，平方是一半
    const speed = (sum: number): number => (n === 0 ? 0 : perSec(Math.sqrt((2 * sum) / n)));
    if (c && f.pose !== c.pose) {
      stopped = null;
      if (f.air !== true && f.held !== true && speed(was) >= freeze && kept / was < FROZEN) {
        fault('freeze', 'body', speed(was), i, `${c.pose} > ${f.pose}`);
        stopped = { since: f.t - sec, pose: `${c.pose} > ${f.pose}` };
      }
    }
    if (stopped && speed(going) >= MOVING_AGAIN) {
      if (f.t - sec - stopped.since > stall) fault('stall', 'body', f.t - sec - stopped.since, i, stopped.pose);
      stopped = null;
    } else if (stopped && f.t - stopped.since > STALL_MAX_SEC) stopped = null;
  }
  return out;
}
