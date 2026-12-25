import type { EntityId, PageSnapshot } from '@pawge/contracts';

/** A heading counts as read when it stayed on screen at least this long before scrolling off the top. */
export const READ_SECTION_MIN_MS = 3000;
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
 * its events into triggers: a section read through, a pause to read closely, coming back to the tab, a new page.
 */
export interface ReaderState {
  /** Snapshot clock (ms). */
  readonly now: number;
  /** The last heading the reader scrolled past at reading pace, and when; null once consumed. */
  readonly sectionPassed: { readonly headingId: EntityId; readonly at: number } | null;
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
  sectionPassed: { headingId: EntityId; at: number } | null = null;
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
  #seen = new Map<EntityId, number>();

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
      this.sectionPassed = null;
      this.#ys.clear();
      this.#seen.clear();
    }
    this.#epoch = snap.routeEpoch;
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
  consume(kind: 'section' | 'return' | 'route'): void {
    if (kind === 'section') this.sectionPassed = null;
    else if (kind === 'return') this.returnedAt = null;
    else this.routeChangedAt = null;
  }

  /** Document-flow platforms move together when the page scrolls: their median shift is the scroll. */
  #track(snap: PageSnapshot, now: number): void {
    const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
    const deltas: number[] = [];
    const next = new Map<EntityId, number>();
    const fling = Math.abs(snap.signals.scrollVelocityY) > READ_FLING_PX_PER_SEC;
    for (const p of snap.platforms) {
      if (p.isFixed || p.scrollParentId !== null || p.semantic === 'edge') continue;
      const y = p.rect.y;
      next.set(p.id, y);
      const before = this.#ys.get(p.id);
      if (before !== undefined) deltas.push(y - before);
      if (p.semantic !== 'heading') continue;
      if (y >= vy && y < vh) {
        if (!this.#seen.has(p.id)) this.#seen.set(p.id, now);
      } else if (y >= vh) this.#seen.delete(p.id);
      // left through the top edge, after a proper look, not flung past
      if (before !== undefined && before >= vy && y < vy) {
        const since = this.#seen.get(p.id);
        if (since !== undefined && now - since >= READ_SECTION_MIN_MS && !fling) this.sectionPassed = { headingId: p.id, at: now };
        this.#seen.delete(p.id);
      }
    }
    this.#ys = next;
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      const mid = deltas[Math.floor(deltas.length / 2)] ?? 0;
      if (Math.abs(mid) > 0.5) this.runPx -= mid;
    }
  }
}

/**
 * The end of the section the reader just finished: the last block of text above the next heading still on
 * screen (or, with no heading in view, the lowest text block in the top two thirds of the viewport).
 */
export function sectionEnd(snap: PageSnapshot, filter: (p: Platform) => boolean = (p) => p.semantic === 'text'): Platform | null {
  const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
  let nextHeading = Infinity;
  for (const p of snap.platforms) if (p.semantic === 'heading' && p.rect.y > vy && p.rect.y < vh) nextHeading = Math.min(nextHeading, p.rect.y);
  const limit = Number.isFinite(nextHeading) ? nextHeading : vy + (vh - vy) * 0.67;
  let best: Platform | null = null;
  for (const p of snap.platforms) {
    if (!filter(p) || p.rect.y < vy || p.rect.y + p.rect.height > limit + 1) continue;
    if (!best || p.rect.y > best.rect.y) best = p;
  }
  return best;
}

/** The platform passing filter nearest the middle of the viewport (what the reader is looking at). */
export function readingSpot(snap: PageSnapshot, filter: (p: Platform) => boolean): Platform | null {
  const { top: vy = 0, bottom: vh = snap.viewport.height } = snap.viewport;
  const mid = vy + (vh - vy) * 0.45;
  let best: Platform | null = null;
  let bestD = Infinity;
  for (const p of snap.platforms) {
    if (!filter(p) || p.rect.y + p.rect.height < vy || p.rect.y > vh) continue;
    const d = p.rect.y <= mid && p.rect.y + p.rect.height >= mid ? 0 : Math.min(Math.abs(p.rect.y - mid), Math.abs(p.rect.y + p.rect.height - mid));
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}
