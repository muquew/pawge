import type { EntityId, PageSnapshot, Rect2D } from '@pawge/contracts';

/** The end of a section counts as read once it has stayed on screen this long at reading pace (walking up to it takes a few seconds more). */
export const READ_SECTION_MIN_MS = 3000;
/** Fewer lines than this under a heading is a teaser on a list of links, not a section somebody read through. */
const READ_SECTION_MIN_LINES = 4;
/** Nobody has read a section to its end before scrolling down the page at least this far (px). */
const READ_SCROLL_MIN_PX = 100;
/** Line height to go by when a block's own is not known (px). */
const LINE_PX = 24;
/** No line of words is thinner than this (px). */
const THINNEST_LINE_PX = 8;
/** Scrolling faster than this is a fling, not reading. */
export const READ_FLING_PX_PER_SEC = 2500;
/** A gap between two frames this long means the tab was hidden (animation frames stop). */
export const READER_AWAY_GAP_MS = 15000;
/** A new run of scrolling starts when the page was still at least this long. */
const RUN_BREAK_MS = 600;

type Platform = PageSnapshot['platforms'][number];

/**
 * What the reader has been doing, as far as the page shows it: no content is read, only geometry and the
 * snapshot's signals. Skills feed it every snapshot from scoreSuitability (cheap, idempotent per frame) and turn
 * its events into triggers: a pause to read closely, coming back to the tab, a new page; and which sections the reader
 * has read to the end (`sectionsRead`).
 */
export interface ReaderState {
  /** Snapshot clock (ms). */
  readonly now: number;
  /** Bumps each time a new run of scrolling starts. */
  readonly scrollRuns: number;
  /** How far the last (or current) run of scrolling went, px, down positive. */
  readonly runPx: number;
  /** When the reader came back after the tab was hidden; null once consumed. */
  readonly returnedAt: number | null;
  /** When the site moved to another page (route change); null once consumed. */
  readonly routeChangedAt: number | null;
  /** Bumps each time the pointer or keyboard is used after a rest (idleMs fell). */
  readonly inputRuns: number;
}

export class ReaderWatch implements ReaderState {
  now = 0;
  scrollRuns = 0;
  runPx = 0;
  returnedAt: number | null = null;
  routeChangedAt: number | null = null;
  inputRuns = 0;
  #frame = -1;
  #lastTs: number | null = null;
  #lastSince = Infinity;
  #lastIdle = 0;
  #epoch: number | null = null;
  #hidden = false;
  #ys = new Map<EntityId, number>();
  /** Blocks of text whose last line is on screen: since when, not counting flings */
  #ends = new Map<EntityId, number>();
  /** How far down this page has been scrolled at reading pace, px */
  #downPx = 0;

  /** Fold in one snapshot. Calling it again with the same frame does nothing. */
  observe(snap: PageSnapshot): void {
    if (snap.frameId === this.#frame && this.#lastTs !== null) return;
    this.#frame = snap.frameId;
    const now = snap.timestamp;
    const sig = snap.signals;
    if (this.#lastTs !== null && now - this.#lastTs > READER_AWAY_GAP_MS) this.returnedAt = now;
    if (!sig.pageVisible) this.#hidden = true;
    else if (this.#hidden) {
      this.#hidden = false;
      this.returnedAt = now;
    }
    if (this.#epoch !== null && snap.routeEpoch !== this.#epoch) {
      this.routeChangedAt = now;
      this.#ys.clear();
      this.#ends.clear();
      this.#downPx = 0;
    }
    this.#epoch = snap.routeEpoch;
    // nobody was reading while the tab was hidden
    if (this.returnedAt === now) this.#ends.clear();
    if (sig.idleMs < this.#lastIdle - 50) this.inputRuns++;
    this.#lastIdle = sig.idleMs;
    if (sig.msSinceScroll < this.#lastSince - 30 && this.#lastSince >= RUN_BREAK_MS) {
      this.scrollRuns++;
      this.runPx = 0;
    }
    this.#lastSince = sig.msSinceScroll;
    this.#track(snap, now);
    this.now = now;
    this.#lastTs = now;
  }

  /** Mark an event as acted on, so it triggers once. */
  consume(kind: 'return' | 'route'): void {
    if (kind === 'return') this.returnedAt = null;
    else this.routeChangedAt = null;
  }

  /**
   * The last block of text of each section on screen that the reader has read to the end, furthest down first: the next
   * heading has come up below it, or the page has nothing more to read below it, and it has been there long enough to
   * read. A section whose end is not on screen yet, a teaser of a line or two, or a page that has only just opened,
   * counts for nothing.
   */
  sectionsRead(snap: PageSnapshot): Platform[] {
    if (this.#downPx < READ_SCROLL_MIN_PX) return [];
    const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
    const texts = snap.platforms.filter((p) => isWritten(p) && !p.isFixed);
    const headings = snap.platforms.filter((p) => p.semantic === 'heading' && !p.isFixed);
    const out = new Set<Platform>();
    const ends = headings.filter((next) => next.rect.y > vy && bottom(next) <= vh).map((next) => {
      let end: Platform | null = null;
      for (const t of texts) if (inColumn(t, next) && bottom(t) <= next.rect.y + 1 && (end === null || bottom(t) > bottom(end))) end = t;
      return end;
    });
    for (const end of [...ends, lastWords(texts, headings)]) {
      const since = end === null ? undefined : this.#ends.get(end.id);
      if (end === null || since === undefined || snap.timestamp - since < READ_SECTION_MIN_MS) continue;
      const last = end;
      const from = Math.max(-Infinity, ...headings.filter((q) => inColumn(q, last) && bottom(q) <= last.rect.y + 1).map(bottom));
      const lines = texts.filter((t) => inColumn(t, last) && t.rect.y >= from - 1 && bottom(t) <= bottom(last) + 1).reduce((n, t) => n + lineCount(t), 0);
      if (lines >= READ_SECTION_MIN_LINES) out.add(last);
    }
    return [...out].sort((a, b) => bottom(b) - bottom(a));
  }

  /** Document-flow platforms move together when the page scrolls: their median shift is the scroll. */
  #track(snap: PageSnapshot, now: number): void {
    const deltas: number[] = [];
    const next = new Map<EntityId, number>();
    const fling = Math.abs(snap.signals.scrollVelocityY) > READ_FLING_PX_PER_SEC;
    for (const p of snap.platforms) {
      if (p.isFixed || p.scrollParentId !== null || p.semantic === 'edge') continue;
      const y = p.rect.y;
      next.set(p.id, y);
      const before = this.#ys.get(p.id);
      if (before !== undefined) deltas.push(y - before);
      if (p.semantic !== 'text') continue;
      if (fling || !inPlainSight(snap, lastLine(p))) this.#ends.delete(p.id);
      else if (!this.#ends.has(p.id)) this.#ends.set(p.id, now);
    }
    for (const id of this.#ends.keys()) if (!next.has(id)) this.#ends.delete(id);
    this.#ys = next;
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      const mid = deltas[Math.floor(deltas.length / 2)] ?? 0;
      if (Math.abs(mid) > 0.5) {
        this.runPx -= mid;
        if (mid < 0 && !fling) this.#downPx -= mid;
      }
    }
  }
}

const bottom = (p: Platform): number => p.rect.y + p.rect.height;
const inColumn = (a: Platform, b: Platform): boolean => a.rect.x < b.rect.x + b.rect.width && a.rect.x + a.rect.width > b.rect.x;

/** The last line of a block of text */
function lastLine(p: Platform): Rect2D {
  const height = Math.min(p.rect.height, LINE_PX);
  return p.lines?.at(-1) ?? { ...p.rect, y: bottom(p) - height, height };
}

/** Tucked this far under a header, or past the window's edge, a line can still be read (px): line boxes are taller than their letters */
const HIDDEN_PX = 3;

/** All of this spot is on screen, and nothing that always stays in front (a sticky header, a tab bar, a cookie notice) covers any of it */
export function inPlainSight(snap: PageSnapshot, spot: Rect2D): boolean {
  const { top = 0, bottom: floor = snap.viewport.height } = snap.viewport;
  if (spot.y < top - HIDDEN_PX || spot.y + spot.height > floor + HIDDEN_PX) return false;
  return !snap.occluders.some(({ alwaysFront, rect: o }) => alwaysFront && o.x < spot.x + spot.width && o.x + o.width > spot.x && o.y < spot.y + spot.height - HIDDEN_PX && o.y + o.height > spot.y + HIDDEN_PX);
}

/** Written further apart than this (px), two blocks are not one text: the small print of a footer below an article */
const TEXT_GAP_PX = 56;

/**
 * Where the last section of a page ends, with no heading below to tell by: the foot of its lowest run of text, with at
 * most a line or two of small print further down. The snapshot reaches half a window past the screen, so a picture
 * between two paragraphs is no end: the words after it are there to see. Null: there is more to come.
 */
function lastWords(texts: ReadonlyArray<Platform>, headings: ReadonlyArray<Platform>): Platform | null {
  const left = [...texts].sort((a, b) => bottom(b) - bottom(a));
  for (let below = 0; below < READ_SECTION_MIN_LINES; ) {
    const foot = left[0];
    if (!foot || headings.some((h) => bottom(h) > bottom(foot))) return null;
    let lines = 0;
    let top: Platform | undefined = foot;
    while (top) {
      const at: Platform = top;
      lines += lineCount(at);
      left.splice(left.indexOf(at), 1);
      top = left.find((q) => inColumn(q, at) && at.rect.y - bottom(q) <= TEXT_GAP_PX);
    }
    if (lines >= READ_SECTION_MIN_LINES) return foot;
    below += lines;
  }
  return null;
}

/**
 * A block with words of its own. A rule between two sections is a text block too, too thin for any words; and so is the
 * card, tinted band or callout box a whole section sits in, whose words are in the blocks inside it.
 */
export function isWritten(p: Platform): boolean {
  return p.semantic === 'text' && p.rect.height >= THINNEST_LINE_PX && (p.framed !== true || p.lines !== undefined);
}

/** Text somebody reads, not a link in a menu or a footer, a label or a caption: at least two lines, with room for a few words in them */
export function isReading(p: Platform): boolean {
  if (!isWritten(p) || lineCount(p) < READING_MIN_LINES) return false;
  const last = p.lines?.at(-1)?.height ?? LINE_PX;
  return Math.max(...(p.lines ?? [p.rect]).map((l) => l.width)) >= last * READING_MIN_WIDTH;
}
const READING_MIN_LINES = 2;
/** (in line heights) */
const READING_MIN_WIDTH = 7;

/**
 * The last block of words of a section that ends on screen, read or not: right above the lowest heading that has come up,
 * or the lowest one in the upper two thirds of the window. For someone who asks for a seal without saying where.
 */
export function sectionEnd(snap: PageSnapshot, filter: (p: Platform) => boolean = () => true): Platform | null {
  const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
  const headings = snap.platforms.filter((p) => p.semantic === 'heading' && p.rect.y > vy && p.rect.y < vh);
  const shown = snap.platforms.filter((p) => isWritten(p) && inPlainSight(snap, lastLine(p))).sort((a, b) => bottom(b) - bottom(a));
  const ends = headings.flatMap((h) => shown.find((p) => inColumn(p, h) && bottom(p) <= h.rect.y + 1) ?? []).sort((a, b) => bottom(b) - bottom(a));
  return ends.find(filter) ?? shown.find((p) => bottom(p) <= vy + (vh - vy) * 0.67 && filter(p)) ?? null;
}

/** About how many lines of text a block has, from the height of its last line. */
function lineCount(p: Platform): number {
  const last = p.lines?.at(-1)?.height ?? LINE_PX;
  return Math.max(1, Math.round(p.rect.height / Math.max(1, last)));
}

/** The platform passing filter nearest the middle of the viewport (what the reader is looking at). */
export function readingSpot(snap: PageSnapshot, filter: (p: Platform) => boolean): Platform | null {
  const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
  const mid = vy + (vh - vy) * 0.45;
  let best: Platform | null = null;
  let bestD = Infinity;
  for (const p of snap.platforms) {
    if (p.rect.y + p.rect.height < vy || p.rect.y > vh) continue;
    const d = p.rect.y <= mid && p.rect.y + p.rect.height >= mid ? 0 : Math.min(Math.abs(p.rect.y - mid), Math.abs(p.rect.y + p.rect.height - mid));
    // asked last: it may take some working out
    if (d < bestD && filter(p)) {
      bestD = d;
      best = p;
    }
  }
  return best;
}
