import type { LocomotionSnapshot, PageSnapshot, SkillDefinition } from '@pawge/contracts';
import { HABIT_SCORE } from '@pawge/kit-brain';
import { LABEL_SEAL_LANDING, labelSealWidth } from '@pawge/kit-skills';
import { createSnapshot, entityId, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createBookmarkSkills, TRIGGERED } from '../src/index.js';
import { sealSpot, sheetOf } from '../src/skills.js';

type Platform = PageSnapshot['platforms'][number];

/** On the window's bottom edge, to the right of the text */
const LOCO: LocomotionSnapshot = {
  x: 1000, y: 800, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0,
  anchorPlatformId: entityId('ground'), scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

/** A paragraph's words: all of it, but for the right half of its last line. */
const words = (x: number, y: number, width: number, height: number): NonNullable<Platform['lines']> => [{ x, y, width, height: height - 24 }, { x, y: y + height - 24, width: width / 2, height: 24 }];

/** An article scrolled by `scroll` px: a heading every 700 px, two paragraphs and a code block under each. */
function article(scroll: number): Platform[] {
  const out: Platform[] = [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', material: 'ground', climbLeft: false, climbRight: false })];
  for (let i = 0; i < 6; i++) {
    const top = 200 + i * 700 - scroll;
    out.push(platform(`h${String(i)}`, { x: 120, y: top, width: 600, height: 40 }, { semantic: 'heading' }));
    out.push(platform(`p${String(i)}a`, { x: 120, y: top + 80, width: 600, height: 160 }, { lines: words(120, top + 80, 600, 160), framed: false, walkableSegments: [] }));
    out.push(platform(`c${String(i)}`, { x: 120, y: top + 280, width: 600, height: 160 }, { semantic: 'code', material: 'code' }));
    out.push(platform(`p${String(i)}b`, { x: 120, y: top + 480, width: 600, height: 160 }, { lines: words(120, top + 480, 600, 160), framed: false, walkableSegments: [] }));
  }
  return out;
}

/** A card with an edge to it beside the second paragraph of every section. */
function cards(scroll: number): Platform[] {
  return Array.from({ length: 6 }, (_, i) => platform(`card${String(i)}`, { x: 760, y: 680 + i * 700 - scroll, width: 260, height: 120 }, { framed: true }));
}

/** A reader in front of the page: scrolls, pauses, leaves and comes back; every frame, the skills score it. */
class Reader {
  readonly skills: SkillDefinition[] = createBookmarkSkills();
  t = 0;
  frame = 0;
  scroll = 0;
  sinceScroll = 60_000;
  epoch = 0;
  visible = true;
  loco = LOCO;
  cards = false;

  snap(v = 0): PageSnapshot {
    return createSnapshot({ platforms: [...article(this.scroll), ...(this.cards ? cards(this.scroll) : [])], frameId: this.frame, timestamp: this.t, routeEpoch: this.epoch, signals: { msSinceScroll: this.sinceScroll, scrollVelocityY: v, pageVisible: this.visible } });
  }

  #tick(dt: number, scrollPx: number): void {
    this.t += dt;
    this.frame++;
    this.scroll += scrollPx;
    this.sinceScroll = scrollPx !== 0 ? 0 : this.sinceScroll + dt;
    const snap = this.snap((scrollPx / dt) * 1000);
    for (const s of this.skills) s.scoreSuitability(snap, this.loco);
  }

  scrollBy(px: number, ms: number): void {
    const n = Math.max(1, Math.round(ms / 33));
    for (let i = 0; i < n; i++) this.#tick(ms / n, px / n);
  }

  rest(ms: number): void {
    const n = Math.max(1, Math.round(ms / 33));
    for (let i = 0; i < n; i++) this.#tick(ms / n, 0);
  }

  score(id: string): { targetId: string | null; score: number } {
    const s = this.skills.find((x) => x.meta.id === id);
    if (!s) throw new Error(id);
    const r = s.scoreSuitability(this.snap(), this.loco);
    return { targetId: r.targetId === null ? null : String(r.targetId), score: r.score };
  }
}

describe('书签精灵的技能由读者的举动引出来', () => {
  it('没有发生什么时，每个技能都只报低分（菜单仍有目标），够不着触发线', () => {
    const r = new Reader();
    r.rest(8000);
    for (const s of r.skills) expect(r.score(s.meta.id).score, s.meta.id).toBeLessThan(0.8);
  });

  /** 读到第一节末尾：下一节的标题升到了 y 580，这一节最后一段在它上面 */
  function atEnd(loco = LOCO): Reader {
    const r = new Reader();
    r.loco = loco;
    r.rest(4000);
    r.scrollBy(320, 1600);
    return r;
  }

  it('读到一节末尾、停稳：读完盖章到这一节末尾；人走开了就作废', () => {
    const r = atEnd();
    expect(r.score('stamp').score, '还在滚动时不盖').toBeLessThan(0.8);
    r.rest(1500);
    expect(r.score('stamp').score, '最后一段刚露出来，还没读到').toBeLessThan(0.8);
    r.rest(3500);
    const hit = r.score('stamp');
    expect(hit.score).toBeGreaterThanOrEqual(TRIGGERED);
    // the last paragraph above the next heading
    expect(hit.targetId).toBe(String(entityId('p0b')));
    r.rest(40_000);
    expect(r.score('stamp').score).toBeLessThan(0.8);
  });

  it('这一节还没到头（下一个标题还没露出来）：不在半中间盖章', () => {
    const r = new Reader();
    r.rest(4000);
    r.scrollBy(120, 600); // h1 is still below the window
    r.rest(8000);
    expect(r.score('stamp').score).toBeLessThan(0.8);
  });

  it('走过去也够不着：不盖，不跑到半路又放弃', () => {
    // 站在正文上面老远的一条边上：这一节的末尾离哪儿都远，只有窗口下沿近，可它不在那儿
    const up = atEnd({ ...LOCO, y: 80, anchorPlatformId: entityId('shelf') });
    up.rest(5000);
    expect(up.score('stamp').score).toBeLessThan(0.8);
    // 隔着整整一段字，窗口下沿走不过去
    const left = atEnd({ ...LOCO, x: 40 });
    left.rest(5000);
    expect(left.score('stamp').score).toBeLessThan(0.8);
  });

  it('一路快速甩过去不算读完', () => {
    const r = new Reader();
    r.rest(4000);
    r.scrollBy(2000, 400);
    r.rest(2000);
    expect(r.score('stamp').score).toBeLessThan(0.8);
  });

  it('停在正文上细读 6 秒：荧光划线；停在代码块上 3.5 秒：放大镜', () => {
    const r = new Reader();
    r.rest(1000);
    r.scrollBy(120, 400); // body text p0a sits in the middle of the screen
    r.rest(4000);
    expect(r.score('highlight').score).toBeLessThan(0.8);
    r.rest(2500);
    expect(r.score('highlight').score).toBeGreaterThanOrEqual(TRIGGERED);
    const code = new Reader();
    code.loco = { ...LOCO, x: 800, y: 380, anchorPlatformId: entityId('aside') }; // on something beside the text
    code.rest(1000);
    code.scrollBy(330, 800); // code block c0 in the middle
    code.rest(3800);
    const m = code.score('magnifier');
    expect(m.score).toBeGreaterThanOrEqual(TRIGGERED);
    expect(m.targetId).toBe(String(entityId('c0')));
    // on the window's bottom edge, a long way down, with words all round the code: it does not set out for nothing
    code.loco = LOCO;
    expect(code.score('magnifier').score).toBeLessThan(0.8);
  });

  it('切走标签页再回来：折个书签角；换到网站的另一页：翻页', () => {
    const r = new Reader();
    r.cards = true;
    r.rest(2000);
    r.visible = false;
    r.rest(200);
    r.visible = true;
    r.rest(100);
    expect(r.score('fold-corner').score).toBeGreaterThanOrEqual(TRIGGERED);
    r.rest(13_000);
    expect(r.score('fold-corner').score).toBeLessThan(0.8);
    r.epoch = 1;
    r.rest(100);
    expect(r.score('page-flip').score).toBeGreaterThanOrEqual(TRIGGERED);
    r.rest(7000);
    expect(r.score('page-flip').score).toBeLessThan(0.8);
  });

  it('折角只折看得见边的卡片：没有框的一段字没有角可折，回来时不对着它白跑，点名也先说清楚', () => {
    const r = new Reader();
    r.rest(2000);
    r.visible = false;
    r.rest(200);
    r.visible = true;
    r.rest(100);
    expect(r.score('fold-corner')).toEqual({ targetId: null, score: 0 });
    const fold = r.skills.find((s) => s.meta.id === 'fold-corner');
    expect(fold?.canTarget?.(entityId('p0a'), r.snap())).toEqual({ reasonKey: 'kit.target.material' });
    r.cards = true;
    expect(fold?.canTarget?.(entityId('card0'), r.snap())).toBe(true);
  });

  it('切走再回来时，屏幕中间正好是它脚下那张大卡片：你读的就是这张，折它的角，不跑去折旁边的一张', () => {
    const under = platform('under', { x: 100, y: 300, width: 1080, height: 480 });
    const card = platform('card', { x: 700, y: 560, width: 400, height: 160 });
    const [fold] = createBookmarkSkills().filter((s) => s.meta.id === 'fold-corner');
    const loco = { ...LOCO, y: 300, anchorPlatformId: entityId('under') };
    const at = (t: number, pageVisible: boolean): PageSnapshot => createSnapshot({ platforms: [under, card], frameId: t, timestamp: t * 1000, signals: { msSinceScroll: 60_000, pageVisible } });
    for (let t = 1; t < 5; t++) fold?.scoreSuitability(at(t, true), loco);
    for (let t = 5; t < 20; t++) fold?.scoreSuitability(at(t, false), loco);
    expect(fold?.scoreSuitability(at(20, true), loco)).toEqual({ targetId: entityId('under'), score: 1 });
  });

  it('切走再回来，读完的那一节末尾正好也在画面里：先抚平它给你留的折角，盖章不抢在前面', () => {
    const r = atEnd();
    r.cards = true;
    r.rest(5000);
    r.visible = false;
    r.rest(20_000);
    r.visible = true;
    r.rest(5000);
    expect(r.score('stamp').score, '前提：这会儿也正好该盖章').toBe(TRIGGERED);
    expect(r.score('fold-corner').score).toBeGreaterThan(TRIGGERED);
  });

  it('一时兴起也不白跑：哪儿都够不着时分低到它自己不会起意，你点名还是演', () => {
    const skill = createBookmarkSkills().find((s) => s.meta.id === 'highlight') ?? expect.fail('highlight');
    const far = platform('far', { x: 120, y: 60, width: 500, height: 100 }, { lines: words(120, 60, 500, 100), framed: false, walkableSegments: [] });
    const near = platform('near', { x: 120, y: 640, width: 500, height: 100 }, { lines: words(120, 640, 500, 100), framed: false, walkableSegments: [] });
    // the card in the corner is nearer than either of them, and has no words of its own
    const box = platform('box', { x: 900, y: 500, width: 300, height: 120 }, { framed: true });
    const loco = { ...LOCO, x: 660, anchorPlatformId: null };
    const some = skill.scoreSuitability(createSnapshot({ platforms: [box, far, near] }), loco);
    expect(some.targetId).toBe(entityId('near'));
    expect(some.score).toBeGreaterThanOrEqual(HABIT_SCORE);
    const none = skill.scoreSuitability(createSnapshot({ platforms: [box, far] }), loco);
    expect(none.targetId).not.toBeNull();
    expect(none.score).toBeGreaterThan(0);
    expect(none.score).toBeLessThan(HABIT_SCORE);
  });

  it('屏幕正中是一段它过不去的字（大标题旁边的引言）：改划够得着的一段，不白跑一趟', () => {
    const lead = platform('lead', { x: 40, y: 340, width: 300, height: 60 }, { walkableSegments: [] });
    const near = platform('near', { x: 760, y: 420, width: 300, height: 60 }, { walkableSegments: [] });
    const shelf = platform('shelf', { x: 700, y: 520, width: 500, height: 200 }, { semantic: 'media' });
    const [mark] = createBookmarkSkills().filter((s) => s.meta.id === 'highlight');
    const loco = { ...LOCO, x: 900, y: 80, anchorPlatformId: entityId('top') };
    let hit = null;
    for (let t = 0; t < 12; t++) hit = mark?.scoreSuitability(createSnapshot({ platforms: [lead, near, shelf], frameId: t, timestamp: t * 1000, signals: { msSinceScroll: t < 3 ? 0 : (t - 2) * 1000 } }), loco);
    expect(hit).toEqual({ targetId: entityId('near'), score: TRIGGERED });
  });

  it('纸飞机挑远处、不太高的卡片', () => {
    const skills = createBookmarkSkills();
    const plane = skills.find((s) => s.meta.id === 'paper-plane');
    expect(plane).toBeDefined();
    if (!plane) return;
    const snap = createSnapshot({
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', material: 'ground' }),
        platform('here', { x: 80, y: 400, width: 300, height: 120 }),
        platform('near', { x: 400, y: 420, width: 120, height: 120 }),
        platform('far-high', { x: 900, y: 150, width: 300, height: 120 }),
        platform('far', { x: 880, y: 500, width: 300, height: 120 }),
        // 更近一点，可是在窗口下面：飞过去就没人看见了
        platform('below', { x: 640, y: 1000, width: 300, height: 120 }),
      ],
    });
    const r = plane.scoreSuitability(snap, { ...LOCO, x: 300, y: 400, anchorPlatformId: entityId('here') });
    expect(r.targetId).toBe(entityId('far'));
    expect(r.score).toBeGreaterThanOrEqual(0.4);
  });
});

describe('读完盖章：章盖在最后一行字后面的空白里', () => {
  const box = { x: 100, y: 200, width: 400, height: 56 };
  const lines = [
    { x: 100, y: 200, width: 400, height: 28 },
    { x: 100, y: 228, width: 150, height: 28 },
  ];
  const cover = (c: { x: number; y: number }, r: number, l: { x: number; y: number; width: number; height: number }): boolean =>
    c.x + r > l.x && c.x - r < l.x + l.width && c.y + r > l.y && c.y - r < l.y + l.height;

  it('连落下那一下放大的 1.3 倍也不压字，也不出框', () => {
    const { at, radius } = sealSpot(box, lines);
    const r = radius * 1.3;
    for (const l of lines) expect(cover(at, r, l)).toBe(false);
    expect(at.x + r).toBeLessThanOrEqual(box.x + box.width);
    expect(at.y + r).toBeLessThanOrEqual(box.y + box.height);
    expect(at.x - r).toBeGreaterThanOrEqual(250);
  });

  it('有印文时盖一枚一行字高的字章，挨着最后一个字，连落下放大和歪斜也不压字、不出框', () => {
    const seal = sealSpot(box, lines, '已读');
    expect(seal.label).toBe('已读');
    const h = seal.radius * 2;
    expect(h).toBeGreaterThanOrEqual(20);
    const w = labelSealWidth('已读', h);
    const halfW = ((w + h * 0.16) / 2) * LABEL_SEAL_LANDING;
    const halfH = ((h + w * 0.16) / 2) * LABEL_SEAL_LANDING;
    expect(seal.at.x - halfW).toBeGreaterThanOrEqual(250);
    expect(seal.at.x - halfW).toBeLessThan(270);
    expect(seal.at.x + halfW).toBeLessThanOrEqual(box.x + box.width);
    expect(seal.at.y + halfH).toBeLessThanOrEqual(box.y + box.height + 1);
    // 竖着落在最后一行上：不压上一行的字（字的下沿比行框高出一截）
    expect(seal.at.y - (h + w * 0.16) / 2).toBeGreaterThanOrEqual(200 + 28 * 0.8);
    const last = { x: 100, y: 228, width: 150, height: 28 };
    expect(seal.at.y).toBeGreaterThan(last.y);
    expect(seal.at.y).toBeLessThan(last.y + last.height);
  });

  it('知道它站在哪：字章沿最后一行后面的空白滑向它，最远到框的右边，从不压字', () => {
    const plain = sealSpot(box, lines, '已读');
    const h = plain.radius * 2;
    const halfW = ((labelSealWidth('已读', h) + h * 0.16) / 2) * LABEL_SEAL_LANDING;
    // standing past the end of the paragraph: the seal goes to the box's right end, near it
    const far = sealSpot(box, lines, '已读', 600);
    expect(far.at.x + halfW).toBeLessThanOrEqual(box.x + box.width + 2);
    expect(far.at.x + halfW).toBeGreaterThan(box.x + box.width - 4);
    expect(far.at.y).toBe(plain.at.y);
    // standing under the blank: right above it
    expect(sealSpot(box, lines, '已读', 380).at.x).toBeCloseTo(380);
    // standing under the words: no further back than just after the last word
    expect(sealSpot(box, lines, '已读', 150).at.x).toBe(plain.at.x);
  });

  it('最后一行写到了头、后面放不下字章时，改盖小圆章', () => {
    const full = [{ x: 100, y: 200, width: 400, height: 28 }, { x: 100, y: 228, width: 380, height: 28 }];
    const seal = sealSpot(box, full, '已读');
    expect(seal.label).toBeUndefined();
  });

  it('框和字一样宽（一个人名）：没有空白可盖，说明白会压着字；它自己起意时就不盖', () => {
    const name = { x: 150, y: 80, width: 236, height: 28 };
    expect(sealSpot(name, [{ x: 150, y: 80, width: 234, height: 26 }], 'READ').onWords).toBe(true);
    expect(sealSpot(box, lines, 'READ').onWords).toBeUndefined();
  });

  it('同一行右边还写着字（左边版本号、右边日期）：章盖在那些字后面，后面没有空处就算压着字', () => {
    const row = { x: 20, y: 525, width: 350, height: 44 };
    const version = { x: 20, y: 536, width: 46, height: 22 };
    const wide = sealSpot(row, [version, { x: 178, y: 540, width: 100, height: 14 }], 'READ');
    expect(wide.at.x - wide.radius).toBeGreaterThan(278);
    expect(sealSpot(row, [version, { x: 178, y: 540, width: 190, height: 14 }], 'READ').onWords).toBe(true);
  });

  it.each([5, 3, -3, -5])('歪着放的卡片（%i 度）：章盖在卡片上，不盖到外框的角上空着的地方去', (deg) => {
    const [w, h, a] = [420, 430, (deg * Math.PI) / 180];
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    // 四个角绕着中心转过以后在哪儿；外框是它们外面那个正的方框
    const turned = (x: number, y: number): readonly [number, number] => [600 + (x - w / 2) * cos - (y - h / 2) * sin, 400 + (x - w / 2) * sin + (y - h / 2) * cos];
    const [tl, tr, bl, br] = [turned(0, 0), turned(w, 0), turned(0, h), turned(w, h)];
    const [x, y] = [Math.min(tl[0], bl[0]), Math.min(tl[1], tr[1])];
    const rect = { x, y, width: Math.max(tr[0], br[0]) - x, height: Math.max(bl[1], br[1]) - y };
    const note = platform('note', rect);
    const topLine = { x0: tl[0], y0: tl[1], x1: tr[0], y1: tr[1] };
    const on = sheetOf(createSnapshot({ platforms: [note], ledges: [{ ...note, topLine }] }), note);
    const row = { x: x + 40, y: rect.y + rect.height - 60, width: rect.width - 90, height: 40 };
    for (const lines of [[], [row]]) {
      const { at, radius } = sealSpot(on, lines, 'READ');
      // 转回去看：在卡片里面离右边、下边多远
      const [dx, dy] = [at.x - 600, at.y - 400];
      expect(w / 2 - (dx * cos + dy * sin), `右边 ${String(lines.length)}`).toBeGreaterThan(radius * 0.8);
      expect(h / 2 - (dy * cos - dx * sin), `下边 ${String(lines.length)}`).toBeGreaterThan(radius * 0.8);
    }
    // 平着放的照旧用整个外框
    expect(sheetOf(createSnapshot({ platforms: [note] }), note)).toEqual(rect);
  });

  it('拿不到逐行外框时照旧盖在框的右下角', () => {
    const { at } = sealSpot(box, []);
    expect(at.x).toBeGreaterThan(box.x + box.width / 2);
    expect(at.y).toBeGreaterThanOrEqual(box.y + box.height / 2);
  });
});
