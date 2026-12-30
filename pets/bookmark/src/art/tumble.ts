/**
 * Bookmark Sprite: thrown hard it goes head over heels, and comes down on its feet. How long the fall takes is known
 * from the start (how high it is, how fast it goes), so it takes as many whole turns as fit in that at about the pace it
 * tumbles anyway, and slows into the last one, the way one looks for the ground. Angles are degrees, + tops forward.
 */
import { clamp } from './rig.js';

export interface Tumble {
  angle: number;
  /** Degrees a second */
  rate: number;
}

/** Tumbling with nothing said about the ground; going round on average between two landings, at best and at most (degrees a second) */
const FREE = 720;
const PACE = 520;
const MOST = 1050;
/** It cannot start or stop turning any quicker than this (degrees a second, each second) */
const JERK = 16000;
/** Upright this long before it touches down (seconds) */
const EARLY = 0.03;
/** Not a turn's worth of time left: it stays the way up it is, or goes back this much (degrees) */
const BACK = 60;
/** Tumbled the wrong way up onto the ground it goes on the way it was turning, unless it is hardly past upright (degrees), at this pace */
const PAST = 110;
const ROLL = 850;

/** Seconds until it lands: `height` above the ground, going down at `down`, pulled at by `gravity` (any one unit of length) */
export function secToLand(height: number, down: number, gravity: number): number {
  return (Math.sqrt(down * down + 2 * gravity * Math.max(0, height)) - down) / gravity;
}

/** One step of it; `sec` is what is left until it lands, null when nobody knows. */
export function tumbleOn(t: Tumble, dt: number, sec: number | null): void {
  if (dt <= 0) return;
  const way = t.rate < 0 ? -1 : 1;
  const left = sec === null ? 0 : sec - EARLY;
  const end = sec === null ? null : uprightIn(t.angle * way, Math.max(left, 1e-3));
  if (end !== null && left <= dt) {
    t.rate = 0;
    t.angle = end * way;
    return;
  }
  let rate = way * FREE - (way * FREE - t.rate) * Math.exp(-dt / 0.06);
  if (end !== null) {
    // the smoothest way there from how it is turning now, still when it gets there
    const u = dt / left;
    rate = t.rate * (1 - 4 * u + 3 * u * u) + ((end * way - t.angle) / left) * 6 * u * (1 - u);
  }
  rate = t.rate + clamp(rate - t.rate, -JERK * dt, JERK * dt);
  t.angle += ((t.rate + rate) / 2) * dt;
  t.rate = rate;
}

/** The upright (a multiple of 360) it can be at in `left` seconds at the pace nearest its own; null: none without a jerk. */
function uprightIn(angle: number, left: number): number | null {
  let best: number | null = null;
  let off = Infinity;
  for (let n = Math.floor(angle / 360); n <= angle / 360 + (MOST * left) / 360 + 1; n++) {
    const need = n * 360 - angle;
    if (need < -BACK || need / left > MOST) continue;
    const o = Math.abs(need / left - PACE);
    if (o < off) {
      off = o;
      best = n * 360;
    }
  }
  return best;
}

/** Out of a tumble into whatever comes next, `angle` as it was: from which angle it turns upright (0), and how long it takes. */
export function rollOut(angle: number, rate: number): { from: number; sec: number } {
  const way = rate < 0 ? -1 : 1;
  const near = angle - 360 * Math.round(angle / 360);
  const from = near * way > PAST ? near - 360 * way : near;
  return { from, sec: Math.abs(from) / ROLL };
}
