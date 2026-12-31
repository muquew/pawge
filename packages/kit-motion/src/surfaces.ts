import type { EntityId, PageSnapshot } from '@pawge/contracts';

export type Platform = PageSnapshot['platforms'][number];

/** 一段可站立的台面：平台的一条 walkableSegment（寻路图的节点） */
export interface Surface {
  readonly platform: Platform;
  readonly seg: number;
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
}

/** 平台能否作为落脚点：有可走区段且没有声明 perch: 'never' */
export function standable(p: Platform): boolean {
  return p.perch !== 'never' && p.walkableSegments.length > 0;
}

export function surfacesOf(snapshot: PageSnapshot): Surface[] {
  const out: Surface[] = [];
  for (const p of snapshot.platforms) {
    if (!standable(p)) continue;
    p.walkableSegments.forEach(([a, b], seg) => {
      if (b - a >= 1) out.push({ platform: p, seg, x0: a, x1: b, y: p.rect.y });
    });
  }
  return out;
}

export function findPlatform(snapshot: PageSnapshot | null, id: EntityId | null): Platform | null {
  if (!snapshot || id === null) return null;
  for (const p of snapshot.platforms) if (p.id === id) return p;
  return null;
}

/** 上沿在 x 处有多高。x 过了两头的照那一头 */
export function topAt(p: Platform, x: number): number {
  const t = p.topLine;
  return t ? t.y0 + (t.y1 - t.y0) * (t.x1 > t.x0 ? Math.min(1, Math.max(0, (x - t.x0) / (t.x1 - t.x0))) : 0) : p.rect.y;
}

/** 上沿歪着的（Platform.topLine），站在 x 处看它就是一块平的，和脚一样高：走动、睡觉、跳上去都照平的算，一步步走过去高低跟着变 */
export function levelAt(p: Platform, x: number): Platform {
  if (!p.topLine) return p;
  const y = Math.max(p.rect.y, topAt(p, x));
  return { ...p, rect: { ...p.rect, y, height: Math.max(0, p.rect.y + p.rect.height - y) } };
}

/** x 落在平台哪条可走区段上（-1 表示不在任何区段） */
export function segmentAt(p: Platform, x: number, slack = 0): number {
  for (let i = 0; i < p.walkableSegments.length; i++) {
    const s = p.walkableSegments[i];
    if (s && x >= s[0] - slack && x <= s[1] + slack) return i;
  }
  return -1;
}

/** 平台上离 x 最近的可站立点（留出半个身宽的内缩；区段比身体还窄时取中点） */
export function nearestStandX(p: Platform, x: number, inset: number): number {
  let best = x;
  let bestD = Infinity;
  for (const [a, b] of p.walkableSegments) {
    const lo = a + inset;
    const hi = b - inset;
    const cx = lo <= hi ? Math.min(hi, Math.max(lo, x)) : (a + b) / 2;
    const d = Math.abs(cx - x);
    if (d < bestD) {
      bestD = d;
      best = cx;
    }
  }
  return best;
}

/** 某个 x 正下方（y 之下或与 y 齐平）最近的台面 */
export function surfaceBelow(snapshot: PageSnapshot | null, x: number, y: number): Platform | null {
  let best: Platform | null = null;
  for (const p of snapshot?.platforms ?? []) {
    if (p.rect.y < y - 0.5 || !standable(p)) continue;
    if (segmentAt(p, x) < 0) continue;
    if (!best || p.rect.y < best.rect.y) best = p;
  }
  return best;
}

/** 控件高过这个就是整块面板（表单、工具条），不按“一行字”算 */
const WORD_CONTROL_MAX_PX = 80;
/** 身子（画出来的半身宽）和字、卡片边之间再留的一点缝：尾巴尖、胳膊挨着字的最后一笔也像压着字 */
const HEADROOM_GAP_PX = 4;
/**
 * 头顶那一点（回形针尖、头顶）可以伸进上面那行字的行框底下这么多：行框下沿留的是下行笔画的空，汉字和大多数字母画不到那儿。
 * 不留这点余量，段落下面隔一个身高的代码块、卡片就整块站不上去（差两三像素），宠物只好去隔壁那一栏
 */
const HEADROOM_TOP_SLACK_PX = 4;

/** 一行字刚从窗口底边（或者贴在底部的提示条上沿）露出这么一点，还看不出是什么字：不为它把整条边让出来 */
const PEEKING_WORD_PX = 6;

/** 头顶（回形针尖）藏进窗口顶边、吸顶页头这么一点看不出来；再多就像被切掉了头 */
export const HEAD_CUT_PX = 6;

/** 吸顶的一叠（总在最前、从窗口顶边一层接一层贴下来的浮层：页头，页头下面再贴一条工具栏）：各自盖住的那几列和下沿 */
export function headerStack(page: PageSnapshot): ReadonlyArray<{ readonly x0: number; readonly x1: number; readonly bottom: number }> {
  const out: Array<{ readonly x0: number; readonly x1: number; readonly bottom: number }> = [];
  const top = page.viewport.top ?? 0;
  for (const { rect } of page.occluders.filter((o) => o.alwaysFront).sort((a, b) => a.rect.y - b.rect.y)) {
    const [x0, x1] = [rect.x, rect.x + rect.width];
    const above = Math.max(top, ...out.filter((q) => q.x0 < x1 && q.x1 > x0).map((q) => q.bottom));
    if (rect.y <= above + 1) out.push({ x0, x1, bottom: rect.y + rect.height });
  }
  return out;
}

/** 看得见的字：标题、代码、按钮（一行高的），以及没有外框的正文块（感知只按字的范围给它们台面，两侧不能爬） */
export function isWords(q: Platform): boolean {
  if (q.perch === 'never') return false;
  if (q.semantic === 'heading' || q.semantic === 'code') return true;
  if (q.semantic === 'control') return q.rect.height <= WORD_CONTROL_MAX_PX;
  return q.semantic === 'text' && !(q.framed ?? (q.climbLeft || q.climbRight));
}

/** 贴着窗口底边、矮得站在窗口下沿上身子就整个挡在它前面的一条：至多这么高，至少占窗口这么宽 */
const BOTTOM_BAR_MAX_PX = 120;
const BOTTOM_BAR_MIN_WIDTH = 0.4;

const barsCache = new WeakMap<ReadonlyArray<Platform>, { readonly fronts: PageSnapshot['occluders']; readonly out: ReadonlyArray<Platform['rect']> }>();

/**
 * 窗口底部的条：总盖在宠物前面的（fixed、sticky 的标签栏、Cookie 条），和应用外壳里排在内容区下面、
 * 底边正好贴着窗口底边的一条（只有字的标签栏、输入栏、状态栏）。宠物站在条的上沿上，不站在窗口下沿上挡在它前面、躲在它后面
 */
export function bottomBars(page: PageSnapshot): ReadonlyArray<Platform['rect']> {
  const cached = barsCache.get(page.platforms);
  if (cached?.fronts === page.occluders) return cached.out;
  const floor = page.platforms.find((q) => q.semantic === 'edge')?.rect.y ?? Infinity;
  const slim = page.platforms.filter((q) => q.semantic !== 'edge' && !isWords(q) && q.rect.height > HAIRLINE_PX && q.rect.height <= BOTTOM_BAR_MAX_PX && Math.abs(q.rect.y + q.rect.height - floor) <= 2 && q.rect.width >= page.viewport.width * BOTTOM_BAR_MIN_WIDTH);
  const out = [...page.occluders.filter((o) => o.alwaysFront), ...slim].map((o) => o.rect);
  barsCache.set(page.platforms, { fronts: page.occluders, out });
  return out;
}

/** 页面上看得见的字和画出来的插图占的地方：身子挡在它们前面就算压字 */
export function wordRects(page: PageSnapshot): Array<Platform['rect']> {
  return [...page.platforms.flatMap((q) => (isWords(q) || q.perch === 'never' ? (q.lines ?? [q.rect]) : [])), ...(page.bareText ?? [])];
}

const openCache = new WeakMap<ReadonlyArray<Platform>, { readonly backs: PageSnapshot['backdrops']; readonly bare: PageSnapshot['bareText']; readonly out: Pick<PageSnapshot, 'platforms' | 'bareText'> }>();

/** 把滚不走的整张画面当背景以后的页面（PageSnapshot.backdrops）：不躲开它，也不站它看不见的边。边看得见的画布还是一块台面 */
export function pastBackdrops(page: PageSnapshot): PageSnapshot {
  const backs = page.backdrops ?? [];
  if (backs.length === 0) return page;
  const known = openCache.get(page.platforms);
  if (known && known.backs === page.backdrops && known.bare === page.bareText) return { ...page, ...known.out };
  const back = (r: Platform['rect']): boolean => backs.some((b) => b.x === r.x && b.y === r.y && b.width === r.width && b.height === r.height);
  const out = { platforms: page.platforms.filter((q) => q.perch !== 'never' || !back(q.rect)), bareText: page.bareText?.filter((r) => !back(r)) };
  openCache.set(page.platforms, { backs: page.backdrops, bare: page.bareText, out });
  return { ...page, ...out };
}

/** 贴着卡片侧边爬，侧边外头要空出多宽（占身高）：到窗口边，整个身子连同尾巴；到旁边的字，身子那一截 */
const CLIMB_WINDOW_ROOM = 0.75;
export const CLIMB_WORDS_ROOM = 0.5;

/** 卡片这一侧外头，从 top 到 bottom 这一截贴着字：贴着侧边爬的身子会盖在字上（窄缝那边的卡片里的字） */
export function wordsBeside(words: ReadonlyArray<Platform['rect']>, p: Platform, side: -1 | 1, room: number, top: number, bottom: number): boolean {
  const x = side < 0 ? p.rect.x : p.rect.x + p.rect.width;
  const lo = Math.min(x, x + side * room) + 1;
  const hi = Math.max(x, x + side * room) - 1;
  return words.some((w) => w.x < hi && w.x + w.width > lo && w.y < bottom - 1 && w.y + w.height > top + 1);
}

/** 卡片这一侧外头空得下整个爬着的身子：不伸到窗口外面被切掉半截（tight：不管窗口边），也不盖着旁边的字 */
export function roomBeside(page: PageSnapshot, p: Platform, side: -1 | 1, bodyHeight: number, tight = false): boolean {
  const x = side < 0 ? p.rect.x : p.rect.x + p.rect.width;
  const need = bodyHeight * CLIMB_WINDOW_ROOM;
  if (!tight && (side < 0 ? x < need : x > page.viewport.width - need)) return false;
  return !wordsBeside(wordRects(page), p, side, bodyHeight * CLIMB_WORDS_ROOM, p.rect.y, p.rect.y + p.rect.height);
}

/** 倒挂只挂在卡片下沿的两头附近：离边角最远一个身高的这么多倍（在下沿底下横着爬得久了，像踩着空气走） */
const HANG_NEAR_CORNER = 1.5;
/** 尾巴伸到下沿上面多高、多宽（占身高；宽是一半） */
const HANG_TAIL_UP = 0.36;
const HANG_TAIL_HALF = 0.22;
/** 找倒挂的地方时一次挪这么多 */
const HANG_STEP_PX = 6;

/** 哪几处算得上能挂。自己起意的都不给：只挑两样都不占的地方 */
export interface HangRoom {
  /** 窗口窄、卡片两边都没多少空的（手机）也行：运动层爬的时候把身子收在窗口里 */
  readonly tight?: boolean | undefined;
  /** 底下跟着一段散着的字的也行，挑挡住最少的那几处。别的卡片里的字、按钮、输入框照样不挡 */
  readonly loose?: boolean | undefined;
  /** 紧挨着的下一张卡片里的正文，只挡住一行末尾一两个字的也行。标题、代码、按钮、一行的前半截照样不挡 */
  readonly ends?: boolean | undefined;
}

/** 一行字挡住后面这么多（占这一行的宽）以内，算只挡了末尾 */
const LINE_END = 1 / 3;

/** 散着的字：不在哪张别的卡片里，也不是按钮。p 自己待在哪张大卡片里，那张里面的不算“别的” */
function looseWords(page: PageSnapshot, p: Platform): ReadonlySet<Platform['rect']> {
  const inside = (a: Platform['rect'], b: Platform['rect']): boolean => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;
  const cards = page.platforms.filter((q) => q !== p && isBox(q) && !inside(p.rect, q.rect)).map((q) => q.rect);
  const buttons = page.platforms.filter((q) => q.semantic === 'control').map((q) => q.rect);
  return new Set(wordRects(page).filter((w) => !cards.some((r) => inside(w, r)) && !buttons.some((r) => inside(w, r))));
}

/** 正文一行行的字，按钮里的不算 */
function textLines(page: PageSnapshot): ReadonlySet<Platform['rect']> {
  const buttons = page.platforms.filter((q) => q.semantic === 'control').map((q) => q.rect);
  const lines = page.platforms.filter((q) => q.semantic === 'text' && isWords(q)).flatMap((q) => q.lines ?? [q.rect]);
  return new Set(lines.filter((w) => !buttons.some((b) => w.x < b.x + b.width && w.x + w.width > b.x && w.y < b.y + b.height && w.y + w.height > b.y)));
}

/**
 * 倒挂在卡片下沿时身子不压着字的那些横坐标，从左到右；一处也没有就是空的。
 * 身子垂在卡片下面一个身高：紧挨着卡片底下的链接、下一张卡片的标题都会被它挡住，得挑下面空着的那一头
 * 从近的那一侧爬下去：那一侧外头空不下身子（紧挨着窗口边、旁边的字），那一头也不挂。
 * drop：身子再往下垂多少（占身高，和运动参数的 hangDropRatio 一样）；room：访客点了名的，放宽到哪一步
 */
export function hangSpots(page: PageSnapshot, p: Platform, bodyHeight: number, halfWidth: number, drop = 0, room: HangRoom = {}): number[] {
  const bottom = p.rect.y + p.rect.height;
  const left = p.rect.x + halfWidth;
  const right = p.rect.x + p.rect.width - halfWidth;
  const near = bodyHeight * HANG_NEAR_CORNER;
  const all = [...wordRects(page), ...page.avoidZones.map((z) => z.rect)]; // 输入框、留白区里也不垂下去
  const under = all.filter((w) => w.y < bottom + bodyHeight * (1 + drop) + HEADROOM_GAP_PX && w.y + w.height > bottom);
  const loose = room.loose === true ? looseWords(page, p) : new Set<Platform['rect']>();
  const lines = room.ends === true ? textLines(page) : new Set<Platform['rect']>();
  const words = under.filter((w) => !loose.has(w) && !lines.has(w));
  const ends = under.filter((w) => !loose.has(w) && lines.has(w));
  const covers = under.filter((w) => loose.has(w) || lines.has(w));
  // 尾巴勾在下沿上面一截：细细一条，但也别盖住卡片角上的小图标
  const tail = bodyHeight * Math.max(0, HANG_TAIL_UP - drop);
  const hooks = all.filter((w) => !loose.has(w) && w.y < bottom && w.y + w.height > bottom - tail);
  const mid = (left + right) / 2;
  const open = { left: roomBeside(page, p, -1, bodyHeight, room.tight), right: roomBeside(page, p, 1, bodyHeight, room.tight) };
  const out: Array<{ readonly x: number; readonly covered: number }> = [];
  for (let x = left; x <= right; x += HANG_STEP_PX) {
    if ((x - left > near && right - x > near) || !(x < mid ? open.left : open.right)) continue;
    const over = (rects: ReadonlyArray<Platform['rect']>, half: number): boolean => rects.some((w) => w.x < x + half && w.x + w.width > x - half);
    if (over(words, halfWidth + HEADROOM_GAP_PX) || over(ends.filter((w) => x - halfWidth < w.x + w.width * (1 - LINE_END)), halfWidth + HEADROOM_GAP_PX) || over(hooks, bodyHeight * HANG_TAIL_HALF)) continue;
    const covered = covers.reduce((sum, w) => sum + Math.max(0, Math.min(w.x + w.width, x + halfWidth) - Math.max(w.x, x - halfWidth)) * w.height, 0);
    out.push({ x, covered });
  }
  const least = Math.min(...out.map((o) => o.covered));
  return out.filter((o) => o.covered <= least + 1).map((o) => o.x);
}

/** 贴着窗口左右边的台面至少往里伸出半个身宽的这么多倍：半个身子，加上脚离台面那一头的一点 */
const WINDOW_SIDE_ROOM = 1.35;

/** 细细一道线（分隔线、表格和列表一行行之间的线）：能站，从身子后面穿过去也不碍事，和站在横格纸前面一样 */
export const HAIRLINE_PX = 3;

/** 有外框的东西（卡片、图片、量出了字的范围的代码块）：身子跨在它的边上就像半截插在卡片里 */
export function isBox(q: Platform): boolean {
  return q.semantic !== 'edge' && q.rect.height > HAIRLINE_PX && q.perch !== 'never' && !q.isFixed && (!isWords(q) || (q.semantic === 'code' && q.framed === true && q.lines !== undefined));
}

/**
 * 看得见上沿、人觉得站得住的东西：卡片、图片，也算有底色或描边的按钮、标签页、标题条，还有钉在窗口上的条。
 * “身子别挡着它”（isWords）和“能不能站在它上面”是两回事：按钮上的字不能挡，站在按钮的上沿上一个字也没挡。
 * 光是一行字的（没有外框的链接、标题）看不见上沿，不算
 */
export function hasLedge(q: Platform): boolean {
  // 钉在窗口上的条（底部的 Cookie 条、标签栏）身子伸到它前面不算“插在卡片里”（isBox 不收），上沿照样看得见
  return isBox(q) || (q.rect.height > HAIRLINE_PX && (isWords(q) ? q.framed === true : q.isFixed && q.semantic !== 'edge' && q.perch !== 'never'));
}

/** 从一段段里挖掉 cuts；什么都没挖着就原样返回同一个数组 */
export function cutOut(from: ReadonlyArray<readonly [number, number]>, cuts: ReadonlyArray<readonly [number, number]>): ReadonlyArray<readonly [number, number]> {
  let segs = from;
  for (const [x0, x1] of cuts) {
    if (!segs.some((s) => x1 > s[0] && x0 < s[1])) continue;
    segs = segs.flatMap((s) => (x1 <= s[0] || x0 >= s[1] ? [s] : [...(x0 > s[0] ? [[s[0], x0] as const] : []), ...(x1 < s[1] ? [[x1, s[1]] as const] : [])]));
  }
  return segs;
}

interface Headroom { h: number; hw: number; over: boolean; bare: PageSnapshot['bareText']; zones: PageSnapshot['avoidZones']; fronts: PageSnapshot['occluders']; vtop: number | undefined; out: Platform[] }
/** 同一帧里会按几种身段问：站着的、探头的、放大缩小过的。各留一份，别互相挤掉 */
const HEADROOM_KEPT = 4;
const headroomCache = new WeakMap<ReadonlyArray<Platform>, Headroom[]>();

/**
 * 站上去身子会压住字、或者跨在别的卡片边上的那几截不能站（按宠物整个画出来的身体算：书签精灵连回形针比身高高三成）。
 * - 字：台面顶边往上一个身高里有标题、正文、按钮、代码或当不了台面的小字（整个在顶边上方）时，台面在它们正下方断开。
 *   卡片网格上沿紧挨着分段标题、页脚分隔线贴着小字、卡片里标题上面就是代码块的末行，宠物站在那儿就是挡在字前面。
 * - 外框：卡片的上沿或下沿落在身子的高度里（站在卡片里离上沿太近的标题上，上半身从卡片顶上探出去；
 *   站在紧挨着上一张卡片的台面上，身子盖住那张卡片的下半截），边线正下方断开；卡片从头到脚都包住身子时，只在它两侧的竖边附近断开。
 *   只有顶上一道线的条目、分节（Platform.drawn），看不见的下沿和两侧不算：那儿什么都没有，绕开它就是绕开一个看不见的盒子。
 * - 头顶：离窗口顶边、吸顶页头的下沿不到一个身高的台面也不站，不然只看见两条腿、看不见脸。
 * 视口底边的地面只按字算（宠物是站在窗口下沿上），伸到窗口外面的字也算；贴在底部、总在最前的条挡着的那一截也不站。左右各让半个身宽再多 4px。
 * overBoxes：只按字算，身子跨在卡片边上也行（别处实在没有地方时）。
 * 同一份台面数组（感知没重算几何的帧）、同样的身段只算一次。
 */
export function withHeadroom(snapshot: PageSnapshot, bodyHeight: number, halfWidth: number, overBoxes = false): PageSnapshot {
  const known = headroomCache.get(snapshot.platforms) ?? [];
  const cached = known.find((c) => c.h === bodyHeight && c.hw === halfWidth && c.over === overBoxes && c.bare === snapshot.bareText && c.zones === snapshot.avoidZones && c.fronts === snapshot.occluders && c.vtop === snapshot.viewport.top);
  if (cached) return { ...snapshot, platforms: cached.out };
  const words: Array<{ readonly rect: PageSnapshot['platforms'][number]['rect']; readonly of: Platform | null; readonly slack: number }> = [];
  // 透明底插图（perch=never）的框不是台面，但画出来的东西照样不能挡：和字一样让开
  for (const q of snapshot.platforms) if (isWords(q) || q.perch === 'never') for (const rect of q.lines ?? [q.rect]) words.push({ rect, of: q, slack: HEADROOM_TOP_SLACK_PX });
  for (const r of snapshot.bareText ?? []) words.push({ rect: r, of: null, slack: HEADROOM_TOP_SLACK_PX });
  // 页面标出的留白区（页头、演示卡片、按钮组、输入框）：身子也不伸进去。里面的东西不进快照，不让开就会挡住按钮、
  // 挡住页头里的导航（访客点的按钮被它的身子接住了）。它们的框画到底（吸顶页头盖在宠物前面），头顶不留余量，还要空开一点
  for (const z of snapshot.avoidZones) words.push({ rect: z.rect, of: null, slack: -HEADROOM_GAP_PX });
  const boxes = overBoxes ? [] : snapshot.platforms.filter(isBox);
  const pad = halfWidth + HEADROOM_GAP_PX;
  const headers = headerStack(snapshot);
  const vtop = snapshot.viewport.top ?? 0;
  // 底部的条（手机的标签栏、一行高的 Cookie 条）：站在窗口下沿上就沉到了它后面只露个头，或者整个挡在它前面
  const bars = bottomBars(snapshot);
  // 不随页面走、页面从它后面滚过去的：fixed 的，和吸在窗口边上的 sticky 条（加购条、标签栏）
  const front = new Set(snapshot.occluders.filter((o) => o.alwaysFront).map((o) => o.id));
  const afloat = (q: Platform): boolean => q.isFixed || front.has(q.id);
  const pictures = snapshot.platforms.filter((q) => q.semantic === 'media' && q.perch !== 'never' && isBox(q)).map((q) => q.rect);
  const out = snapshot.platforms.map((p) => {
    if (!standable(p)) return p;
    const top = p.rect.y;
    const head = top - bodyHeight;
    const cuts: Array<readonly [number, number]> = [];
    for (const w of words) {
      // 只算整个在台面顶边上方的字（把台面包在里面的外层文字块不算：那是台面自己所在的地方）
      // 窗口下沿没有“里面”：被窗口底边切掉半截的一大段字也在身子后面，照样让开。浮在页面上面的提示条、工具条同理：
      // 页面里的字从它后面露出上半截
      const bottom = w.rect.y + w.rect.height;
      const over = p.semantic === 'edge' || (afloat(p) && !(w.of !== null && afloat(w.of)));
      if (w.of === p || (over ? w.rect.y > top - PEEKING_WORD_PX : bottom > top + 1) || bottom <= head + w.slack) continue;
      cuts.push([w.rect.x - pad, w.rect.x + w.rect.width + pad]);
    }
    if (p.semantic === 'edge') for (const r of bars) if (r.y < top - HEAD_CUT_PX && r.y + r.height > head + HEAD_CUT_PX) cuts.push([r.x - pad, r.x + r.width + pad]);
    if (p.semantic !== 'edge') {
      if (top >= vtop) {
        if (head + HEAD_CUT_PX < vtop) return p.walkableSegments.length === 0 ? p : { ...p, walkableSegments: [] };
        for (const q of headers) if (top >= q.bottom && head + HEAD_CUT_PX < q.bottom) cuts.push([q.x0, q.x1]);
      }
      for (const q of boxes) {
        const qTop = q.rect.y;
        const qBottom = q.rect.y + q.rect.height;
        // 顶边和台面齐平（台面本身、贴着上沿的子元素）或整个在脚下：身子碰不到它的边
        if (q === p || qTop >= top - 2 || qBottom <= head) continue;
        const x0 = q.rect.x;
        const x1 = q.rect.x + q.rect.width;
        if (qTop > head || (qBottom < top - 2 && q.drawn?.bottom !== false)) cuts.push([x0 - pad, x1 + pad]);
        else if (q.drawn?.sides !== false) {
          cuts.push([x0 - pad, x0 + pad]);
          cuts.push([x1 - pad, x1 + pad]);
        }
      }
    }
    let segs = cutOut(p.walkableSegments, cuts);
    // 窗口下沿：站在一张图前面就挡着图里的东西（界面截图里的字、照片里的人）。旁边有空地就站旁边；
    // 整个窗口都是图的（手机上的通栏大图）没得挑，照样站
    if (p.semantic === 'edge') {
      const beside = cutOut(segs, pictures.filter((q) => q.y < top - PEEKING_WORD_PX && q.y + q.height > head).map((q) => [q.x - pad, q.x + q.width + pad] as const));
      if (beside !== segs && beside.some(([a, b]) => b - a >= pad * 2)) segs = beside;
    }
    const changed = segs !== p.walkableSegments;
    // 贴着窗口左右边的一小条：脚踩在它最靠里的那头，身子还是伸到窗口外面
    const vw = snapshot.viewport.width;
    const room = halfWidth * WINDOW_SIDE_ROOM;
    const kept = segs.filter(([a, b]) => (!changed || b - a >= halfWidth) && (p.semantic === 'edge' || (b >= room && a <= vw - room)));
    if (!changed && kept.length === segs.length) return p;
    return { ...p, walkableSegments: kept };
  });
  headroomCache.set(snapshot.platforms, [{ h: bodyHeight, hw: halfWidth, over: overBoxes, bare: snapshot.bareText, zones: snapshot.avoidZones, fronts: snapshot.occluders, vtop: snapshot.viewport.top, out }, ...known].slice(0, HEADROOM_KEPT));
  return { ...snapshot, platforms: out };
}
