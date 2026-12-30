import { describe, expect, it } from 'vitest';
import type { PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, platform } from '@pawge/testkit';
import { isReading, READER_AWAY_GAP_MS, ReaderWatch, readingSpot, sectionEnd } from '../src/index.js';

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
  const read = (r: Reader): Array<Platform['id']> => r.watch.sectionsRead(r.snap()).map((p) => p.id);

  it('a section is read once its last paragraph has been on screen for a while, with the next heading below it', () => {
    const r = new Reader();
    r.rest(6000); // p0b's end is on screen, h1 not yet: the section may well go on
    expect(read(r)).toEqual([]);
    r.scrollBy(300, 1500); // h1 comes up at y 500
    expect(read(r)).toEqual([entityId('p0b')]);
    r.scrollBy(300, 1500); // p1a and p1b's end come up; h2 is still below the window
    expect(read(r)).toEqual([entityId('p0b')]);
    r.scrollBy(300, 1500); // h2 at y 500: p1b's end has not been there for long
    expect(read(r)).toEqual([]);
    r.rest(5000);
    expect(read(r)).toEqual([entityId('p1b')]);
  });

  it('nothing on a page that has only just opened, however long it sits there', () => {
    const r = new Reader();
    r.scroll = 300; // opened half way down
    r.rest(8000);
    expect(read(r)).toEqual([]);
  });

  it('sections flung past are not read; looked at properly afterwards, they are', () => {
    const r = new Reader();
    r.rest(100);
    r.scrollBy(150, 700);
    r.scrollBy(1350, 300); // a fling: h3 lands at y 500
    r.rest(1000);
    expect(read(r)).toEqual([]);
    r.rest(4500);
    expect(read(r)).toEqual([entityId('p2b')]);
  });

  it('a rule drawn between two sections is not the last thing read in the one above it', () => {
    const watch = new ReaderWatch();
    let snap = createSnapshot();
    for (let i = 0; i < 300; i++) {
      const y = 400 - Math.min(i, 20) * 10;
      snap = createSnapshot({
        platforms: [
          platform('h0', { x: 120, y: y - 40, width: 300, height: 30 }, { semantic: 'heading' }),
          platform('p', { x: 120, y, width: 600, height: 168 }, { semantic: 'text', framed: false }),
          platform('hr', { x: 120, y: y + 184, width: 600, height: 1 }, { semantic: 'text', framed: true }),
          platform('h1', { x: 120, y: y + 200, width: 300, height: 30 }, { semantic: 'heading' }),
        ],
        frameId: i,
        timestamp: i * 33,
      });
      watch.observe(snap);
    }
    expect(watch.sectionsRead(snap).map((p) => p.id)).toEqual([entityId('p')]);
  });

  it.each([
    ['a card around each section', { y: -60, height: 250 }],
    ['a shaded callout at its end', { y: 100, height: 80 }],
  ])('%s: the last thing read is the words in it, not the box', (_what, box) => {
    const watch = new ReaderWatch();
    let snap = createSnapshot();
    for (let i = 0; i < 300; i++) {
      const y = 400 - Math.min(i, 20) * 10;
      snap = createSnapshot({
        platforms: [
          platform('h0', { x: 120, y: y - 40, width: 300, height: 30 }, { semantic: 'heading' }),
          platform('box', { x: 100, y: y + box.y, width: 640, height: box.height }, { semantic: 'text', framed: true }),
          platform('p', { x: 120, y, width: 600, height: 168 }, { semantic: 'text', framed: false, lines: [{ x: 120, y, width: 600, height: 24 }, { x: 120, y: y + 144, width: 300, height: 24 }] }),
          platform('h1', { x: 120, y: y + 220, width: 300, height: 30 }, { semantic: 'heading' }),
        ],
        frameId: i,
        timestamp: i * 33,
      });
      watch.observe(snap);
    }
    expect(watch.sectionsRead(snap).map((p) => p.id)).toEqual([entityId('p')]);
    expect(sectionEnd(snap)?.id).toBe(entityId('p'));
  });

  /** Reads down to a stop: `page(scroll)` is what is on the page once it has been scrolled that far, 300 px down in the first second or two */
  const readDown = (page: (scroll: number) => Partial<PageSnapshot>, to = 300): { ids: Array<Platform['id']>; snap: PageSnapshot } => {
    const watch = new ReaderWatch();
    let snap = createSnapshot();
    for (let i = 0; i < 300; i++) {
      snap = createSnapshot({ ...page(Math.min(i / 60, 1) * to), frameId: i, timestamp: i * 33, signals: { msSinceScroll: i <= 60 ? 0 : (i - 60) * 33 } });
      watch.observe(snap);
    }
    return { ids: watch.sectionsRead(snap).map((p) => p.id), snap };
  };
  const words = (id: string, y: number, height: number, x = 120, width = 600): Platform => platform(id, { x, y, width, height }, { semantic: 'text', framed: false, lines: [{ x, y, width, height: height - 24 }, { x, y: y + height - 24, width: width / 2, height: 24 }] });

  it.each([
    ['behind a sticky header', 64, []],
    ['with the header above it', 30, ['p']],
  ])('the last line %s', (_what, header, expected) => {
    // stops with the last line at y 36–60
    const { ids, snap } = readDown((scroll) => ({
      platforms: [words('p', 180 - scroll, 180), platform('h1', { x: 120, y: 400 - scroll, width: 300, height: 30 }, { semantic: 'heading' })],
      occluders: [{ id: entityId('bar'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: header }, borderRadius: 0, zOrder: 9, alwaysFront: true }],
    }));
    expect(ids).toEqual(expected.map(entityId));
    expect(sectionEnd(snap)?.id ?? null).toBe(expected[0] ? entityId(expected[0]) : null);
  });

  it.each<[string, (y: number) => Platform[], string[]]>([
    ['nothing below it', () => [], ['last']],
    ['a line of small print far below', (y) => [words('foot', y + 120, 24)], ['last']],
    ['two lines of small print, one under the other', (y) => [words('foot', y + 120, 24), words('foot2', y + 150, 24)], ['last']],
    ['a short closing line right under it', (y) => [words('bye', y + 20, 24)], ['bye']],
    ['a picture, and the article goes on under it', (y) => [words('more', y + 360, 140)], []],
    ['a heading in the next column further down', (y) => [platform('aside', { x: 800, y: y + 40, width: 200, height: 30 }, { semantic: 'heading' })], []],
    ['the article going on in the column next to it', (y) => [words('main', y - 100, 700, 800)], []],
  ])('the last section of a page, with no heading below to tell by: %s', (_what, below, expected) => {
    const { ids } = readDown((scroll) => ({ platforms: [platform('h0', { x: 120, y: 340 - scroll, width: 300, height: 30 }, { semantic: 'heading' }), words('first', 400 - scroll, 168), words('last', 592 - scroll, 72), ...below(664 - scroll)] }));
    expect(ids).toEqual(expected.map(entityId));
  });

  it('time with the tab hidden is not reading: back again, the end of a section has to stay on screen a while more', () => {
    const r = new Reader();
    r.rest(100);
    r.scrollBy(300, 1000);
    r.rest(1000);
    r.t += READER_AWAY_GAP_MS + 1000;
    r.rest(66);
    expect(r.watch.sectionsRead(r.snap())).toEqual([]);
    r.rest(4000);
    expect(r.watch.sectionsRead(r.snap()).map((p) => p.id)).toEqual([entityId('p0b')]);
  });

  it('a list of links with a line or two under each heading has no sections to read through', () => {
    const watch = new ReaderWatch();
    let snap = createSnapshot();
    for (let i = 0; i < 300; i++) {
      const scroll = Math.min(i, 20) * 10;
      const platforms = [0, 1, 2, 3, 4, 5].flatMap((k) => [
        platform(`t${String(k)}`, { x: 120, y: 200 + k * 140 - scroll, width: 600, height: 30 }, { semantic: 'heading' }),
        platform(`s${String(k)}`, { x: 120, y: 240 + k * 140 - scroll, width: 600, height: 48 }),
      ]);
      snap = createSnapshot({ platforms, frameId: i, timestamp: i * 33, signals: { msSinceScroll: i <= 20 ? 0 : (i - 20) * 33, scrollVelocityY: i <= 20 ? 300 : 0 } });
      watch.observe(snap);
    }
    expect(watch.sectionsRead(snap)).toEqual([]);
  });

  it('a heading in the column next door ends nothing', () => {
    const watch = new ReaderWatch();
    let snap = createSnapshot();
    for (let i = 0; i < 300; i++) {
      const y = 400 - Math.min(i, 20) * 10;
      const platforms = [platform('p', { x: 120, y, width: 400, height: 200 }), platform('aside', { x: 700, y: y + 220, width: 300, height: 30 }, { semantic: 'heading' })];
      snap = createSnapshot({ platforms, frameId: i, timestamp: i * 33, signals: { msSinceScroll: i <= 20 ? 0 : (i - 20) * 33 } });
      watch.observe(snap);
    }
    expect(watch.sectionsRead(snap)).toEqual([]);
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
    r.scrollBy(300, 1500); // h1 of the new page is on screen, but p0b's end only for a moment
    expect(r.watch.sectionsRead(r.snap())).toEqual([]);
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

describe('readingSpot', () => {
  it('picks what covers the middle of the viewport', () => {
    const snap = createSnapshot({ platforms: article(0) }); // p0b covers 520–720, p0a 280–480; middle = 360
    expect(readingSpot(snap, (p) => p.semantic === 'text')?.id).toBe(entityId('p0a'));
    expect(readingSpot(snap, (p) => p.semantic === 'heading')?.id).toBe(entityId('h0'));
  });
});

describe('sectionEnd', () => {
  it('the last words above the lowest heading on screen, read or not; none there: the lowest in the upper two thirds', () => {
    // h0 at 200, its second paragraph ends at 720; h1 at 800 is off the bottom edge
    expect(sectionEnd(createSnapshot({ platforms: article(0) }))?.id).toBe(entityId('p0a'));
    expect(sectionEnd(createSnapshot({ platforms: article(100) }))?.id).toBe(entityId('p0b'));
    // turned down: the next one up
    expect(sectionEnd(createSnapshot({ platforms: article(100) }), (p) => p.id !== entityId('p0b'))?.id).toBe(entityId('p0a'));
  });
});

describe('正文（isReading）', () => {
  const text = (over: Partial<Platform>, rect = { x: 100, y: 200, width: 600, height: 72 }): boolean => isReading(platform('t', rect, { semantic: 'text', framed: false, ...over }));
  const row = (width: number, y = 200, height = 24): Platform['rect'] => ({ x: 100, y, width, height });

  it('两行以上、一行写得下几个词的才是给人读的；链接、页脚、标签、窄栏里的字不是', () => {
    expect(text({ lines: [{ ...row(600), height: 48 }, row(240, 248)] })).toBe(true);
    expect(text({ lines: [row(380)] }, row(380))).toBe(false); // 一行：图注、页脚
    expect(text({ lines: [row(120), row(70, 224)] }, { ...row(120), height: 48 })).toBe(false); // 折成两行的菜单链接
    expect(text({ semantic: 'heading', lines: [row(600), row(300, 224)] })).toBe(false);
    expect(text({ framed: true })).toBe(false); // 一张卡片，不知道里面哪儿有字
  });
});
