/**
 * A sheet of paper turning over. The notices hang from one pin; the one on top is taken by its lower right corner, bends
 * where it leaves the others, and goes over the pin. It follows a finger, and what it did under the finger goes on when that lets go.
 *
 * The sheet that moves is a copy (`.flight`), cut across the bend into bands: flat in front, a few that go round the bend,
 * and the blank back. Every band is one box with a 3D transform, painted in this order, so nothing needs sorting in depth
 * and a browser moves them without drawing them again. The real sheet underneath only waits unseen (`.lifted`).
 */

/**
 * How far round the bend, in bands: print can be seen on the first quarter, the back of the paper on the second. Every
 * one of the first is a whole sheet to paint before it moves: without a graphics card, more of them cost a flip its frames
 */
const FRONT = 3;
const BACK = 4;
/** The bend lies across the sheet at this angle as the corner is lifted, and straightens as the sheet goes over */
const TAKEN = 0.72;
const OVER = 0.1;
/** A corner curls this much tighter than the whole sheet bends: only so does its white back come round at once */
const CURL = 0.4;
/** The whole way over takes this long; less for what is left of it */
const TURN_MS = 820;
const LAND_MS = 760;
const FLUTTER_MS = 280;
/** How far the corner comes up by itself: enough to see that the back is white */
const PEEK = 0.11;
/** And how far it still comes up after landing */
const FLUTTER = 0.055;
/** The hard shadow every sheet has on the wall, as `.hang` in site.css draws it */
const SHADOW_PX = 8;
/** So many frames of one turn this far apart: a computer that draws without a graphics card */
const SLOW_MS = 55;
const SLOW_FRAMES = 4;

interface Band {
  readonly box: HTMLElement;
  readonly sheet: HTMLElement;
  /** Darkens it by how far it leans from the light. An opacity, not a filter: that would be worked out again for every frame */
  readonly dusk: HTMLElement;
}

interface Flight {
  readonly notice: HTMLElement;
  readonly stage: HTMLElement;
  readonly front: readonly Band[];
  readonly back: readonly Band[];
  readonly shade: Band;
  /** The shadow that what still lies flat keeps on the wall */
  readonly ground: Band;
  readonly wide: number;
  readonly high: number;
  /** From corner to corner: a box this large holds the sheet at any angle */
  readonly whole: number;
  /** The radius of the bend once the sheet is well on its way */
  readonly bend: number;
  /** From the pin to where a sheet is out of sight, up under the page's header */
  readonly above: number;
  /** 0: lying on the others; 1: over the pin and gone */
  at: number;
  speed: number;
  frame: number;
}

const flights = new Map<HTMLElement, Flight>();
/** On a slow computer the paper is folded over instead of bent. That takes two bands, not nine, and goes three times as smoothly */
let folded = false;

const clamp = (v: number, least: number, most: number): number => Math.min(most, Math.max(least, v));
const ease = (v: number): number => v * v * (3 - 2 * v);

export const mayTurn = (): boolean => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function band(kind: string, sheet: Node, wide: number, high: number): Band {
  const box = document.createElement('div');
  box.className = kind;
  const inner = document.createElement('div');
  inner.className = 'sheet-of-it';
  inner.style.width = `${String(wide)}px`;
  inner.style.height = `${String(high)}px`;
  const dusk = document.createElement('i');
  dusk.className = 'dusk';
  inner.append(sheet, dusk);
  box.append(inner);
  return { box, sheet: inner, dusk };
}

/** Takes a sheet off the others, still lying where it was (`at` 0) or already over the pin (1) */
function lift(notice: HTMLElement, at: number): Flight | null {
  const flying = flights.get(notice);
  if (flying) return flying;
  const poster = notice.querySelector<HTMLElement>('.poster');
  if (!poster) return null;
  const wide = poster.offsetWidth;
  const full = poster.offsetHeight;
  // On a phone a notice reaches below the window. Taken by its real corner, nothing would be seen to move until the bend
  // comes into sight: what turns is the part in the window, and its corner is where the window ends
  const high = Math.min(full, Math.max(window.innerHeight - notice.getBoundingClientRect().top, wide * 0.6));
  const stage = document.createElement('div');
  stage.className = 'flight';
  stage.setAttribute('aria-hidden', 'true');
  stage.inert = true;
  const print = (): Node => {
    const copy = poster.cloneNode(true) as HTMLElement;
    for (const el of copy.querySelectorAll('[id]')) el.removeAttribute('id');
    for (const img of copy.querySelectorAll('img')) img.decoding = 'sync';
    copy.style.height = `${String(full)}px`;
    return copy;
  };
  const blank = (): Node => {
    const copy = poster.cloneNode(false) as HTMLElement;
    copy.classList.add('blank');
    return copy;
  };
  const ground = band('ground', blank(), wide, high);
  const shade = band('shade', blank(), wide, high);
  const front = Array.from({ length: FRONT + 1 }, () => band('band', print(), wide, high));
  const back = Array.from({ length: BACK + 1 }, () => band('band', blank(), wide, high));
  stage.append(ground.box, shade.box, ...[...front, ...back].map((b) => b.box));
  const whole = Math.ceil(Math.hypot(wide, high)) + 2;
  const bend = clamp(wide * 0.13, 40, 84);
  // Every box gets its size once, here. While the sheet moves only transforms change: nothing to lay out or paint again
  const size = ({ box }: Band, tall: number): void => {
    box.style.width = `${String(whole)}px`;
    box.style.height = `${String(tall)}px`;
  };
  for (const [flat, ...round] of [front, back]) {
    if (flat) size(flat, whole);
    // A little longer than its share of the bend: no gap between one band and the next
    for (const b of round) size(b, 2 * bend * Math.sin(Math.PI / 4 / round.length) + 1);
  }
  size(ground, whole);
  size(shade, whole);
  const flight: Flight = {
    notice, stage, front, back, shade, ground, wide, high, whole, bend,
    above: Math.max(0, notice.getBoundingClientRect().top - (document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0)),
    at, speed: 0, frame: 0,
  };
  draw(flight);
  notice.append(stage);
  notice.classList.add('lifted');
  flights.set(notice, flight);
  return flight;
}

function draw(f: Flight): void {
  const { wide, high, whole, at } = f;
  const angle = TAKEN + (OVER - TAKEN) * ease(clamp(at * 1.5, 0, 1));
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  /** The sheet across the bend is this long, and begins so far to the left */
  const long = wide * sin + high * cos;
  const left = -high * sin - 1;
  const gone = -(f.above + Math.PI * f.bend + 60) / 2;
  const tight = CURL + (1 - CURL) * ease(clamp((at - 0.08) * 2.2, 0, 1));
  const bend = folded ? 2 : f.bend * tight;
  /** How much of it still lies flat */
  const flat = long + (gone - long) * at;
  /** One band: the sheet from `from` on, laid at y and z and leaning over by `lean` */
  const put = ({ box, sheet, dusk }: Band, shown: boolean, from: number, y: number, z: number, lean: number, light: number, scale = 1): void => {
    box.style.visibility = shown ? 'visible' : 'hidden';
    if (!shown) return;
    box.style.transform = `rotate(${String(-angle)}rad) translate3d(${String(left)}px, ${String(y)}px, ${String(z)}px) rotateX(${String(lean)}rad) scaleY(${String(scale)})`;
    dusk.style.opacity = (1 - light).toFixed(3);
    // The bands are cut for the widest bend; in a tighter one each is made shorter, and what is printed on it is not
    sheet.style.transform = `scaleY(${String(1 / scale)}) translate(${String(-left)}px, ${String(-from)}px) rotate(${String(angle)}rad)`;
  };
  const [lying, ...rising] = f.front;
  const [over, ...bending] = f.back;
  if (!lying || !over) return;
  // Its box ends where the bend begins, and reaches back past the top of the sheet
  put(lying, flat > 0, flat - whole, flat - whole, 0, 0, 1);
  put(f.ground, flat > 0, flat - whole, flat - whole, 0, 0, 1);
  f.ground.sheet.style.transform += ` translate(${String(SHADOW_PX)}px, ${String(SHADOW_PX)}px)`;
  const quarter = Math.PI / 2;
  const round = (bands: readonly Band[], start: number, light: (lean: number) => number): void => {
    const step = quarter / bands.length;
    bands.forEach((b, i) => {
      const a = start + i * step;
      const from = flat + a * bend;
      put(b, !folded && from < long && from + step * bend > 0, from, flat + bend * Math.sin(a), bend * (1 - Math.cos(a)), a + step / 2, light(a + step / 2), tight);
    });
  };
  round(rising, 0, (lean) => 1 - 0.3 * Math.sin(lean) ** 2);
  round(bending, quarter, (lean) => 0.8 + 0.2 * (1 - Math.sin(lean)) ** 0.6);
  const turned = flat + Math.PI * bend;
  const rest = long - turned;
  put(over, rest > 0, turned, flat, 2 * bend, Math.PI, 1);
  // Its shadow, as hard as every other one here, on whatever it is held over
  const reach = clamp(rest, 0, long);
  put(f.shade, rest > 0, turned - 1, flat + Math.min(bend * 1.3 + 12, bend * 0.5 + reach * 0.4), 1, Math.PI, 1);
  // Gone over the pin, there is nothing left for it to fall from
  f.shade.box.style.opacity = String(clamp(1 + flat / bend, 0, 1));
  // Over the pin: in front of it from here on
  f.notice.classList.toggle('over-pin', 2 * flat + Math.PI * bend - long < 10);
}

/** Lets go of the sheet: it moves on from the speed it has, and comes to rest `to` there. Where it lands, its corner comes up once more */
function settle(f: Flight, to: number, done?: () => void): void {
  cancelAnimationFrame(f.frame);
  const from = f.at;
  const way = to - from;
  const last = Math.max(260, (to === 1 ? TURN_MS : LAND_MS) * Math.sqrt(Math.abs(way)));
  // A quintic from where it is, as fast as it is, to rest: x(0)=0, x'(0)=v, x''(0)=0, x(1)=1, x'(1)=e, x''(1)=0
  const v = way === 0 ? 0 : clamp((f.speed * last) / way, -1.5, 5);
  const e = to === 1 ? 1.1 : 0;
  const [c3, c4, c5] = [10 - 6 * v - 4 * e, -15 + 8 * v + 7 * e, 6 - 3 * v - 3 * e];
  let began = 0;
  let before = 0;
  let slow = 0;
  const step = (now: number): void => {
    began ||= now;
    if (before && now - before > SLOW_MS && ++slow === SLOW_FRAMES) folded = true;
    before = now;
    const k = Math.min(1, (now - began) / last);
    const x = v * k + c3 * k ** 3 + c4 * k ** 4 + c5 * k ** 5;
    /** After landing, from 0 to 1: the corner's last flutter */
    const after = to === 0 && from > 2 * FLUTTER + PEEK ? clamp((now - began - last) / FLUTTER_MS, 0, 1) : 1;
    const was = f.at;
    f.at = k < 1 ? from + way * x : after < 1 ? FLUTTER * Math.sin(Math.PI * after) * (1 - after) : to;
    f.speed = (f.at - was) / 16;
    draw(f);
    if (k < 1 || after < 1) f.frame = requestAnimationFrame(step);
    else {
      f.speed = 0;
      if (to === 0 || to === 1) land(f);
      done?.();
    }
  };
  f.frame = requestAnimationFrame(step);
}

function land(f: Flight): void {
  cancelAnimationFrame(f.frame);
  flights.delete(f.notice);
  f.stage.remove();
  f.notice.classList.remove('lifted', 'over-pin');
}

/** Turns a sheet over the pin (1), or brings it back down onto the others (0) */
export function turn(notice: HTMLElement, to: 0 | 1, done: () => void): void {
  const f = lift(notice, 1 - to);
  if (!f) {
    done();
    return;
  }
  if (f.speed === 0) f.speed = (to === 1 ? 1 : -1.6) / TURN_MS;
  settle(f, to, done);
}

/** Pointed at what would turn it: the corner comes up a little, and lies down again */
export function peek(notice: HTMLElement, up: boolean, done?: () => void): void {
  // Not one that is on its way already
  if (up ? flights.has(notice) : (flights.get(notice)?.at ?? 1) > PEEK) return;
  const f = lift(notice, 0);
  if (f) settle(f, up ? PEEK : 0, done);
}

/** A finger has it: how far it is turned, from 0 to 1 */
export function hold(notice: HTMLElement, at: number, speed = 0): void {
  const f = lift(notice, at);
  if (!f) return;
  cancelAnimationFrame(f.frame);
  f.at = clamp(at, 0, 1);
  f.speed = speed;
  draw(f);
}

/** The window has changed, and with it the size of every sheet */
export function dropAll(): void {
  for (const f of [...flights.values()]) land(f);
}
