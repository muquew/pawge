import { describe, expect, it } from 'vitest';
import type { PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, platform } from '@pawge/testkit';
import { READER_AWAY_GAP_MS, ReaderWatch, readingSpot, sectionEnd } from '../src/index.js';

type Platform = PageSnapshot['platforms'][number];

/** An article: a heading every 600 px with two paragraphs under it, scrolled by `scroll` px. */
function article(scroll: number): Platform[] {
  const out: Platform[] = [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', material: 'ground' })];
  for (let i = 0; i < 6; i++) {
    const top = 200 + i * 600 - scroll;
    out.push(platform(`h${String(i)}`, { x: 120, y: top, width: 600, height: 40 }, { semantic: 'heading' }));
    out.push(platform(`p${String(i)}a`, { x: 120, y: top + 80, width: 600, height: 200 }));
    out.push(platform(`p${String(i)}b`, { x: 120, y: top + 320, width: 600, height: 200 }));
  }
  return out;
}

class Reader {
  readonly watch = new ReaderWatch();
  t = 0;
  frame = 0;
  scroll = 0;
  sinceScroll = 10_000;
  idle = 0;
  visible = true;
  epoch = 0;

  snap(velocity = 0): PageSnapshot {
    return createSnapshot({
      platforms: article(this.scroll),
      frameId: this.frame,
      timestamp: this.t,
      routeEpoch: this.epoch,
      signals: { msSinceScroll: this.sinceScroll, idleMs: this.idle, pageVisible: this.visible, scrollVelocityY: velocity },
    });
  }

  /** Scroll `px` over `ms`, one frame every 1/30 s. */
  scrollBy(px: number, ms: number): void {
    const frames = Math.max(1, Math.round(ms / 33));
    const v = (px / ms) * 1000;
    for (let i = 0; i < frames; i++) {
      this.t += ms / frames;
      this.frame++;
      this.scroll += px / frames;
      this.sinceScroll = 0;
      this.idle += ms / frames;
      this.watch.observe(this.snap(v));
    }
  }

  /** Sit still for `ms`. */
  rest(ms: number): void {
    const frames = Math.max(1, Math.round(ms / 33));
    for (let i = 0; i < frames; i++) {
      this.t += ms / frames;
      this.frame++;
      this.sinceScroll += ms / frames;
      this.idle += ms / frames;
      this.watch.observe(this.snap());
    }
  }
}

describe('ReaderWatch', () => {
  it('notices a section read through at reading pace, and only once', () => {
    const r = new Reader();
    r.rest(100);
    r.rest(3500); // h0 on screen long enough
    r.scrollBy(300, 1500); // h0 leaves through the top
    expect(r.watch.sectionPassed?.headingId).toBe(entityId('h0'));
    r.watch.consume('section');
    expect(r.watch.sectionPassed).toBeNull();
    r.rest(500);
    expect(r.watch.sectionPassed).toBeNull();
  });

  it('ignores headings that were flung past or only glimpsed', () => {
    const r = new Reader();
    r.rest(100);
    r.scrollBy(1400, 300); // fling: h0 and h1 shoot past
    expect(r.watch.sectionPassed).toBeNull();
    const g = new Reader();
    g.rest(100);
    g.scrollBy(260, 1200); // h0 gone after barely a second on screen
    expect(g.watch.sectionPassed).toBeNull();
  });

  it('counts runs of scrolling and how far each went', () => {
    const r = new Reader();
    r.rest(100);
    r.scrollBy(400, 800);
    const first = r.watch.scrollRuns;
    expect(r.watch.runPx).toBeCloseTo(400, 0);
    r.rest(700);
    r.scrollBy(-150, 500);
    expect(r.watch.scrollRuns).toBe(first + 1);
    expect(r.watch.runPx).toBeCloseTo(-150, 0);
  });

  it('notices coming back to the tab, by a long frame gap or by visibility', () => {
    const r = new Reader();
    r.rest(100);
    r.t += READER_AWAY_GAP_MS + 1000;
    r.rest(33);
    expect(r.watch.returnedAt).toBe(r.t);
    r.watch.consume('return');
    r.visible = false;
    r.rest(100);
    expect(r.watch.returnedAt).toBeNull();
    r.visible = true;
    r.rest(33);
    expect(r.watch.returnedAt).toBe(r.t);
  });

  it('notices a new page and forgets the old one', () => {
    const r = new Reader();
    r.rest(3600);
    r.epoch = 1;
    r.rest(33);
    expect(r.watch.routeChangedAt).toBe(r.t);
    r.scrollBy(300, 1500); // h0 of the new page was only just seen
    expect(r.watch.sectionPassed).toBeNull();
  });

  it('counts pointer or keyboard use after a rest', () => {
    const r = new Reader();
    r.rest(2000);
    const before = r.watch.inputRuns;
    r.idle = 0;
    r.rest(33);
    expect(r.watch.inputRuns).toBe(before + 1);
  });

  it('is idempotent per frame', () => {
    const r = new Reader();
    r.rest(3500);
    r.scrollBy(300, 1500);
    const runs = r.watch.scrollRuns;
    const snap = r.snap();
    r.watch.observe(snap);
    r.watch.observe(snap);
    expect(r.watch.scrollRuns).toBe(runs);
  });
});

describe('sectionEnd and readingSpot', () => {
  it('sectionEnd picks the last paragraph above the next heading on screen', () => {
    const snap = createSnapshot({ platforms: article(380) }); // h1 at y 420, p0b at y 140
    expect(sectionEnd(snap)?.id).toBe(entityId('p0b'));
  });

  it('readingSpot picks what covers the middle of the viewport', () => {
    const snap = createSnapshot({ platforms: article(0) }); // p0b covers 520–720, p0a 280–480; middle = 360
    expect(readingSpot(snap, (p) => p.semantic === 'text')?.id).toBe(entityId('p0a'));
    expect(readingSpot(snap, (p) => p.semantic === 'heading')?.id).toBe(entityId('h0'));
  });
});
