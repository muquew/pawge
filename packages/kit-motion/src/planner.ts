import type { EntityId, PageSnapshot } from '@pawge/contracts';
import { clamp } from './math.js';
import { CLIMB_CREST_SEC, CLIMB_LATCH_SEC, CLIMB_REACH_RATIO, JUMP_CLEARANCE_RATIO, MAX_JUMP_DISTANCE_RATIO, type MotionParams } from './params.js';
import { CLIMB_WORDS_ROOM, isWords, surfacesOf, wordsBeside, type Surface } from './surfaces.js';

/**
 * 路径步骤。所有横坐标都记成“相对平台 rect.x 的偏移”，执行时按当帧快照换算：
 * 页面或嵌套容器滚动时，路径跟着平台一起移动，不必每帧重算 A*。
 */
export type PathStep =
  | { readonly kind: 'walk'; readonly platformId: EntityId; readonly dx: number }
  | {
      readonly kind: 'jump';
      readonly fromId: EntityId;
      readonly takeoffDx: number;
      readonly toId: EntityId;
      readonly landDx: number;
      readonly drop: boolean;
      /**
       * 穿过台面：drop 时先轻跳一下、再穿过脚下的台面落到正下方；否则从下面直着跳上去、穿过途中的台面。
       * 网页上的文字行、卡片顶边都是“单向台面”，没有普通路线时才这样走（见 planPath）
       */
      readonly through?: boolean | undefined;
    }
  | { readonly kind: 'climb'; readonly fromId: EntityId; readonly toId: EntityId; readonly side: -1 | 1 }
  /** 沿视口侧壁爬到目标台面略高处，再侧跃上去（桌面宠物经典的爬屏幕边） */
  | { readonly kind: 'wallClimb'; readonly fromId: EntityId; readonly wall: 'left' | 'right'; readonly toId: EntityId; readonly landDx: number }
  /**
   * 从屏幕侧边走出去、再从可见区顶边落到目标台面上（别无他路、又不爬视口边时的退路）：
   * 走到台面贴着屏幕边的那一头就出画，落下时只停在目标台面上
   */
  | { readonly kind: 'reenter'; readonly fromId: EntityId; readonly side: 'left' | 'right'; readonly takeoffDx: number; readonly toId: EntityId; readonly landDx: number };

export interface PlanRequest {
  readonly snapshot: PageSnapshot;
  readonly startPlatformId: EntityId;
  readonly startX: number;
  readonly goalPlatformId: EntityId;
  readonly goalX: number;
  readonly halfWidth: number;
  readonly heightPx: number; // 已乘 scale
  readonly scale: number;
  readonly params: MotionParams;
  readonly preferClimb: boolean;
  /** 别无他路时可以从视口底边的地面走出画、再从顶上落回（默认可以）；闲逛时传 false，到不了就换个去处 */
  readonly viaOffscreen?: boolean | undefined;
  /** goalX 是点了名要站的那一点：台面被标题、正文切成几截时，去离它最近的那一截。那一截到不了，才退到随便哪一截 */
  readonly exact?: boolean | undefined;
}

interface Edge {
  readonly to: number;
  readonly takeoffX: number;
  readonly landX: number;
  readonly cost: number;
  readonly step: (fromRectX: number, toRectX: number) => PathStep;
}

/** 跨滚动容器的代价：目标可能随时被滚走（蓝图 8.3“嵌套滚动感知 A*”） */
const CROSS_SCROLL_COST = 0.8;
const SCROLLING_COST = 1.5;
const JUMP_OVERHEAD_SEC = 0.45;
const DROP_OVERHEAD_SEC = 0.2;
/** 爬墙侧跃：在目标台面上方多少（× 身高）处离墙，以及侧跃弧线的净空 */
export const WALL_LEAP_RISE_RATIO = 0.3;
export const WALL_LEAP_CLEARANCE_RATIO = 0.25;

/**
 * 爬视口侧壁时身体中心离墙几个半身宽：脸朝墙时吻部比半身宽还往前一点，小于 1 会被视口边切掉。
 * 走到的墙脚、爬的时候、侧跃起跳都用它，走到了不用再退一步
 */
export const VIEWPORT_WALL_HUG = 1.1;

/** 穿台：起跳前的蹲伏与落地的额外代价，让它只在没有普通路线时才被用上 */
const THROUGH_OVERHEAD_SEC = 0.6;
/** 穿过脚下的台面往下落之前，先轻跳多高（× 身高） */
export const THROUGH_HOP_RATIO = 0.22;

/** 落体从高度差 h（向下为正）所需时间 */
function fallTime(h: number, g: number): number {
  return Math.sqrt((2 * Math.max(0, h)) / g);
}

/**
 * 一次受控跳跃的弹道：起跳点 (x0, y0) → 落点 (x1, y1)，弧顶比两者中更高的一点再高出 clearance。
 * 返回初速度与飞行时间；超出单次起跳高度上限时返回 null。
 */
export function solveJump(x0: number, y0: number, x1: number, y1: number, g: number, clearance: number, maxRise: number): { vx: number; vy: number; time: number } | null {
  const rise = Math.max(0, y0 - y1) + clearance; // 从起跳点算起的弧顶高度
  if (rise > maxRise + 1e-6) return null;
  const vy = -Math.sqrt(2 * g * rise);
  const tUp = -vy / g;
  const tDown = fallTime(rise + (y1 - y0), g);
  const time = tUp + tDown;
  return { vx: (x1 - x0) / time, vy, time };
}

/**
 * 嵌套滚动感知 A*：节点是台面区段，边是步行、走下台沿、跳跃与四段攀爬。
 * 普通路线走不通时（目标在一张卡片、一段正文的正下方，或被外框整个罩住），再允许穿过单向台面找一次
 */
export function planPath(req: PlanRequest): PathStep[] | null {
  const walls = req.params.climbViewportWalls;
  if (req.exact === true) {
    const there = search(req, false, walls ? 'climb' : 'none') ?? search(req, true, walls ? 'climb' : 'none');
    return there ?? planPath({ ...req, exact: false });
  }
  const route = search(req, false, walls ? 'climb' : 'none') ?? search(req, true, walls ? 'climb' : 'none');
  if (route || req.viaOffscreen === false) return route;
  // 点了名要去、内容之间又走不通：先看看贴着旁边的字爬上去行不行；再不行，把视口当桌面的宠物先下到窗口底边再爬上去，别的宠物从画外绕
  const tight = search(req, true, walls ? 'climb' : 'none', false, true);
  if (tight) return tight;
  return walls ? search(req, true, 'climb', true) : search(req, true, 'reenter');
}

/** 出画再落回的固定开销：走出去、在画外停一下 */
const REENTER_OVERHEAD_SEC = 2.5;

/** 视口两边怎么用：不用 / 爬上去再侧跃 / 从侧边出画、从顶边落回 */
type ScreenEdges = 'none' | 'climb' | 'reenter';

function search(req: PlanRequest, through: boolean, screenEdges: ScreenEdges, viaFloor = false, overWords = false): PathStep[] | null {
  const { snapshot, params } = req;
  const surfaces = surfacesOf(snapshot);
  const start = surfaces.findIndex((s) => s.platform.id === req.startPlatformId && req.startX >= s.x0 - 1 && req.startX <= s.x1 + 1);
  const startIdx = start >= 0 ? start : surfaces.findIndex((s) => s.platform.id === req.startPlatformId);
  if (startIdx < 0) return null;
  const goalIdxs = new Set<number>();
  surfaces.forEach((s, i) => {
    if (s.platform.id === req.goalPlatformId) goalIdxs.add(i);
  });
  if (goalIdxs.size === 0) return null;
  if (req.exact === true && goalIdxs.size > 1) {
    const off = (i: number): number => Math.max(0, (surfaces[i]?.x0 ?? 0) - req.goalX, req.goalX - (surfaces[i]?.x1 ?? 0));
    const nearest = [...goalIdxs].sort((a, b) => off(a) - off(b))[0];
    for (const i of goalIdxs) if (i !== nearest) goalIdxs.delete(i);
  }

  const g = params.gravityPx * req.scale;
  const walk = params.walkSpeedPx * req.scale;
  const run = params.runSpeedPx * req.scale;
  const climb = params.climbSpeedPx * req.scale;
  const maxRise = params.maxJumpHeightRatio * req.heightPx;
  const clearance = JUMP_CLEARANCE_RATIO * req.heightPx;
  const maxDist = MAX_JUMP_DISTANCE_RATIO * req.heightPx;
  const reach = CLIMB_REACH_RATIO * req.heightPx;
  const hw = req.halfWidth;
  const scrolling = snapshot.signals.msSinceScroll < 300;

  const scrollPenalty = (a: Surface, b: Surface): number =>
    (a.platform.scrollParentId !== b.platform.scrollParentId ? CROSS_SCROLL_COST : 0) + (scrolling && b.platform.scrollParentId !== null ? SCROLLING_COST : 0);

  /** 从 a 的 x 处以水平速度 vx 落下，途中是否先撞上别的台面 */
  const hop = -Math.sqrt(2 * g * THROUGH_HOP_RATIO * req.heightPx);

  const firstHit = (a: Surface, x: number, vx: number, vy0: number, targetY: number): number => {
    let hit = -1;
    let hitT = Infinity;
    for (let i = 0; i < surfaces.length; i++) {
      const s = surfaces[i];
      if (!s || s === a || s.y <= a.y - 0.5 || s.y > targetY + 0.5) continue;
      // y(t) = a.y + vy0 t + g t²/2 = s.y，取下落段的解
      const disc = vy0 * vy0 + 2 * g * (s.y - a.y);
      if (disc < 0) continue;
      const t = (-vy0 + Math.sqrt(disc)) / g;
      const xt = x + vx * t;
      if (xt >= s.x0 && xt <= s.x1 && t < hitT) {
        hitT = t;
        hit = i;
      }
    }
    return hit;
  };

  /**
   * 跳向 b 的弧线落下来时先踩上别的台面（b 是卡片里的标题，卡片顶边比它高一截）：运动层会落在那块上，
   * 再从那里规划回来就成了两块之间来回跳，所以这条跳跃不算数（要去 b 得先上那块，再穿台落下）
   */
  const caughtOnTheWay = (a: Surface, b: Surface, x: number, sol: { readonly vx: number; readonly vy: number; readonly time: number }): boolean => {
    for (const s of surfaces) {
      if (s === a || s === b || s.y >= b.y - 0.5) continue;
      const disc = sol.vy * sol.vy + 2 * g * (s.y - a.y);
      if (disc < 0) continue;
      const t = (-sol.vy + Math.sqrt(disc)) / g;
      if (t >= sol.time - 1e-6) continue;
      const xt = x + sol.vx * t;
      if (xt >= s.x0 && xt <= s.x1) return true;
    }
    return false;
  };

  /**
   * 卡片（四边看得见、不到三个身高的盒子）只能从顶上进出：起跳点和落点一个在卡片里、一个在外面，
   * 这一跳就是从卡片的侧边或底边穿过去的，像穿过一层透明的墙。从卡片顶边穿台落进去、从里面跳上顶边不算
   */
  const cards = snapshot.platforms.filter((p) => (p.climbLeft || p.climbRight) && p.rect.height < 3 * req.heightPx);
  const within = (r: PageSnapshot['platforms'][number]['rect'], x: number, y: number): boolean => x > r.x + 1 && x < r.x + r.width - 1 && y > r.y + 2 && y <= r.y + r.height + 0.5;
  const crossesCard = (a: Surface, ax: number, b: Surface, bx: number): boolean =>
    cards.some((c) => c.id !== a.platform.id && c.id !== b.platform.id && within(c.rect, ax, a.y) !== within(c.rect, bx, b.y));

  /**
   * 直上直下（穿台、走下台沿）这一路身子扫过的竖条里有字：宠物会从标题、正文、小字前面落过去，像穿过一层透明的东西。
   * 起落两块台面自己的字、把起落点整个罩住的那一块不算。只管往下落到中途落脚点和视口底边的地面：
   * 目标就在下面（卡片顶边落进卡片里那行字）、从卡片里跳回顶边时照走
   */
  const words: ReadonlyArray<{ readonly id: EntityId | null; readonly r: PageSnapshot['platforms'][number]['rect'] }> = [
    ...snapshot.platforms.filter(isWords).map((p) => ({ id: p.id, r: p.rect })),
    ...(snapshot.bareText ?? []).map((r) => ({ id: null, r })),
  ];
  const sweepsWords = (a: Surface, b: Surface, x0: number, x1: number): boolean => {
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    const lo = Math.min(x0, x1) - req.halfWidth;
    const hi = Math.max(x0, x1) + req.halfWidth;
    const holds = (r: PageSnapshot['platforms'][number]['rect'], x: number, y: number): boolean => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height;
    return words.some(
      (w) =>
        w.id !== a.platform.id &&
        w.id !== b.platform.id &&
        !holds(w.r, x0, a.y) &&
        !holds(w.r, x1, b.y) &&
        w.r.x < hi &&
        w.r.x + w.r.width > lo &&
        w.r.y < bottom - 0.5 &&
        w.r.y + w.r.height > top + 0.5,
    );
  };
  const sweepsPastWords = (a: Surface, bi: number, x0: number, x1: number): boolean => {
    const b = surfaces[bi];
    return b !== undefined && b.y > a.y && (!goalIdxs.has(bi) || b.platform.semantic === 'edge') && sweepsWords(a, b, x0, x1);
  };

  /** x 正下方就是 b，只是一路要从字前面穿过（卡片角上的按钮）：往旁边挪到最近的空当再落，剩下几步在下面走。lo–hi 里没有空当就是 null */
  const besideWords = (a: Surface, bi: number, x: number, lo: number, hi: number): number | null => {
    const b = surfaces[bi];
    if (!b || firstHit(a, x, 0, hop, b.y) !== bi) return null;
    const cols = words.filter(({ id, r }) => id !== a.platform.id && id !== b.platform.id && r.y >= a.y && r.y < b.y - 0.5 && r.y + r.height > a.y + 0.5).map(({ r }) => [r.x - hw, r.x + r.width + hw] as const);
    const spots = [-1, 1].map((dir) => {
      let at = x;
      for (let hit; (hit = cols.find(([l, r]) => at > l && at < r)); ) at = hit[dir < 0 ? 0 : 1];
      return at;
    });
    return spots.filter((at) => at >= lo && at <= hi && !sweepsPastWords(a, bi, at, at)).sort((p, q) => Math.abs(p - x) - Math.abs(q - x))[0] ?? null;
  };

  const wordBoxes = words.map((w) => w.r);
  // 视口侧壁（不属于任何元素的墙）：从贴墙的台面爬上去
  const screenWalls = snapshot.walls.filter((w) => w.platformId === undefined);

  const { top: seenTop = 0, bottom: seenBottom = snapshot.viewport.height } = snapshot.viewport;
  const edgesOf = (ai: number): Edge[] => {
    const a = surfaces[ai];
    if (!a) return [];
    const out: Edge[] = [];
    for (let bi = 0; bi < surfaces.length; bi++) {
      const b = surfaces[bi];
      if (!b || bi === ai) continue;
      // 中途落脚点要看得见：不经过视口上沿外、底边外的台面（爬一整面墙到画外的台顶再下来，一路都在对着空白爬）
      if (!goalIdxs.has(bi) && (b.y - req.heightPx < seenTop || b.y > seenBottom + 1)) continue;
      // 视口底边的地面（窗口下沿）什么也没画：不当路上的落脚点。从卡片上跳下去、沿屏幕底边走一段再上来，
      // 一路都像踩着屏幕边；本来就站在下沿上的从那儿出发照常。viaFloor：没有别的路了才走
      if (b.platform.semantic === 'edge' && !goalIdxs.has(bi) && !viaFloor) continue;
      const penalty = scrollPenalty(a, b);
      const aId = a.platform.id;
      const bId = b.platform.id;

      // 1. 走下台沿：以步行速度离开边缘自由下落，第一块接住的台面就是 b
      if (b.y > a.y + 2) {
        for (const dir of [-1, 1] as const) {
          const edge = dir < 0 ? a.x0 : a.x1;
          const vx = dir * walk;
          if (firstHit(a, edge, vx, 0, b.y) !== bi) continue;
          const landX = edge + vx * fallTime(b.y - a.y, g);
          if (crossesCard(a, edge, b, landX) || sweepsPastWords(a, bi, edge, landX)) continue;
          out.push({
            to: bi,
            takeoffX: edge,
            landX,
            cost: DROP_OVERHEAD_SEC + fallTime(b.y - a.y, g) + penalty,
            step: (ra, rb) => ({ kind: 'jump', fromId: aId, takeoffDx: edge - ra, toId: bId, landDx: landX - rb, drop: true }),
          });
        }
      }

      // 2. 四段攀爬：b 在上方，且 b 的侧壁底端够得着 a 的台面
      // 顶上在窗口外面的（整页高的侧栏）不爬，点了名要去也不爬：爬上去就出了画，从底边回来又接着爬
      if (params.climbCards && b.y < a.y - 4 && (screenEdges === 'climb' || b.y - req.heightPx >= seenTop)) {
        const bottom = b.platform.rect.y + b.platform.rect.height;
        if (bottom >= a.y - reach) {
          for (const side of [-1, 1] as const) {
            if (side < 0 ? !b.platform.climbLeft : !b.platform.climbRight) continue;
            const wallX = side < 0 ? b.platform.rect.x : b.platform.rect.x + b.platform.rect.width;
            // 通栏区块贴着视口边的那条竖边就是屏幕边；离屏幕边不到一个身宽的竖边外侧也挤不下身子：
            // 不爬视口边的宠物都不爬（爬上去像挂在屏幕边上、半个身子在画外）
            if (screenEdges !== 'climb' && (side < 0 ? wallX < 2 * hw : wallX > snapshot.viewport.width - 2 * hw)) continue;
            // 墙脚的落脚点在台面外一点点（通栏卡片的外侧只剩十几像素，站不下半个身子）也算够得着：从台面端头起爬
            const rawBase = wallX + side * hw * 0.6;
            if (rawBase < a.x0 - hw || rawBase > a.x1 + hw) continue;
            // 外头紧挨着字（窄缝那边的卡片里的字）：一路爬上去身子都盖在字上，走另一侧、换条路
            if (!overWords && wordsBeside(wordBoxes, b.platform, side, CLIMB_WORDS_ROOM * req.heightPx, b.y, a.y)) continue;
            const baseX = clamp(clamp(rawBase, hw * 0.9, snapshot.viewport.width - hw * 0.9), a.x0, a.x1);
            const crestX = clamp(wallX - side * hw, b.x0, b.x1);
            const height = a.y - b.y;
            const cost = (CLIMB_LATCH_SEC + height / climb + CLIMB_CREST_SEC) * (req.preferClimb ? 0.5 : 1) + penalty;
            out.push({ to: bi, takeoffX: baseX, landX: crestX, cost, step: () => ({ kind: 'climb', fromId: aId, toId: bId, side }) });
          }
        }
      }

      // 2b. 爬视口侧壁再侧跃：b 在上方，离墙不远（MotionParams.climbViewportWalls 打开时）
      if (screenEdges === 'climb' && b.y < a.y - 4) {
        for (const w of screenWalls) {
          const inward = w.side === 'left' ? 1 : -1;
          const baseX = w.x + inward * hw * VIEWPORT_WALL_HUG;
          if (baseX < a.x0 || baseX > a.x1 || a.y < w.top || a.y > w.bottom + 1) continue;
          const leapY = b.y - WALL_LEAP_RISE_RATIO * req.heightPx;
          if (leapY < w.top) continue;
          const near = inward > 0 ? b.x0 : b.x1;
          const lx = b.x1 - b.x0 < hw * 2 ? (b.x0 + b.x1) / 2 : near + inward * hw;
          const hugX = baseX;
          if ((lx - hugX) * inward < -hw * 0.75 || Math.abs(lx - hugX) > maxDist) continue;
          const leap = solveJump(hugX, leapY, lx, b.y, g, WALL_LEAP_CLEARANCE_RATIO * req.heightPx, Infinity);
          if (!leap) continue;
          const cost = CLIMB_LATCH_SEC + (a.y - leapY) / climb + JUMP_OVERHEAD_SEC + leap.time + penalty;
          const wall = w.side;
          out.push({ to: bi, takeoffX: baseX, landX: lx, cost, step: (_ra, rb) => ({ kind: 'wallClimb', fromId: aId, wall, toId: bId, landDx: lx - rb }) });
        }
      }

      // 2c. 出画再落回：a 是视口底边的地面、有一头贴着屏幕边，b 整个在可见区里（别无他路、又不爬视口边时）。
      // 只从地面走：站在半空的台面上走到屏幕边就凭空消失，看着像掉进了透明的洞
      if (screenEdges === 'reenter' && a.platform.semantic === 'edge' && b.y - req.heightPx >= seenTop && b.y <= seenBottom) {
        const vw = snapshot.viewport.width;
        const lx = clamp((b.x0 + b.x1) / 2, Math.max(b.x0, hw * 0.9), Math.min(b.x1, vw - hw * 0.9));
        const fall = fallTime(b.y + req.heightPx, g);
        for (const side of ['left', 'right'] as const) {
          const end = side === 'left' ? a.x0 : a.x1;
          if (side === 'left' ? end > hw : end < vw - hw) continue;
          const cost = REENTER_OVERHEAD_SEC + fall + penalty;
          out.push({ to: bi, takeoffX: end, landX: lx, cost, step: (ra, rb) => ({ kind: 'reenter', fromId: aId, side, takeoffDx: end - ra, toId: bId, landDx: lx - rb }) });
        }
      }

      // 3. 跳跃：向上不能穿过目标台面本身（从目标侧边起跳），向下 / 平跳从最近的边起跳
      const candidates: Array<readonly [number, number]> = [];
      if (b.y < a.y - 4) {
        if (b.x0 - hw * 1.2 >= a.x0) candidates.push([b.x0 - hw * 1.2, b.x0 + hw]);
        if (b.x1 + hw * 1.2 <= a.x1) candidates.push([b.x1 + hw * 1.2, b.x1 - hw]);
        if (b.x1 < a.x0) candidates.push([a.x0 + hw * 0.5, b.x1 - hw]);
        if (b.x0 > a.x1) candidates.push([a.x1 - hw * 0.5, b.x0 + hw]);
      } else if (b.x1 < a.x0 || b.x0 > a.x1) {
        const right = b.x0 > a.x1;
        candidates.push(right ? [a.x1 - hw * 0.5, b.x0 + hw] : [a.x0 + hw * 0.5, b.x1 - hw]);
      }
      // 4. 穿台：与 b 横向重叠时，从重叠段里离目标最近的一点直上直下
      if (through) {
        const ox0 = Math.max(a.x0, b.x0) + hw * 0.5;
        const ox1 = Math.min(a.x1, b.x1) - hw * 0.5;
        if (ox1 >= ox0) {
          const straight = clamp(req.goalX, ox0, ox1);
          const x = sweepsPastWords(a, bi, straight, straight) ? besideWords(a, bi, straight, ox0, ox1) : straight;
          if (x === null) {
            // 这一截里哪一竖条都从字前面穿过：不走
          } else if (b.y > a.y + 2) {
            if (firstHit(a, x, 0, hop, b.y) === bi) {
              const tUp = -hop / g;
              const time = tUp + fallTime(b.y - a.y + (hop * hop) / (2 * g), g);
              out.push({
                to: bi,
                takeoffX: x,
                landX: x,
                cost: THROUGH_OVERHEAD_SEC + time + penalty,
                step: (ra, rb) => ({ kind: 'jump', fromId: aId, takeoffDx: x - ra, toId: bId, landDx: x - rb, drop: true, through: true }),
              });
            }
          } else if (b.y < a.y - 4) {
            const sol = solveJump(x, a.y, x, b.y, g, clearance, maxRise);
            // 从弧顶落向 b 的途中不能先踩上别的台面
            const apex = b.y - clearance;
            const caught = sol !== null && surfaces.some((s) => s !== b && s.y >= apex && s.y < b.y - 0.5 && x >= s.x0 && x <= s.x1);
            if (sol && !caught) {
              out.push({
                to: bi,
                takeoffX: x,
                landX: x,
                cost: THROUGH_OVERHEAD_SEC + sol.time + penalty,
                step: (ra, rb) => ({ kind: 'jump', fromId: aId, takeoffDx: x - ra, toId: bId, landDx: x - rb, drop: false, through: true }),
              });
            }
          }
        }
      }

      for (const [tx0, lx0] of candidates) {
        const tx = clamp(tx0, a.x0, a.x1);
        const lx = b.x1 - b.x0 < hw * 2 ? (b.x0 + b.x1) / 2 : clamp(lx0, b.x0 + hw * 0.5, b.x1 - hw * 0.5);
        if (Math.abs(lx - tx) > maxDist) continue;
        const sol = solveJump(tx, a.y, lx, b.y, g, clearance, maxRise);
        if (!sol || caughtOnTheWay(a, b, tx, sol) || crossesCard(a, tx, b, lx)) continue;
        out.push({
          to: bi,
          takeoffX: tx,
          landX: lx,
          cost: JUMP_OVERHEAD_SEC + sol.time + Math.abs(lx - tx) / run + penalty,
          step: (ra, rb) => ({ kind: 'jump', fromId: aId, takeoffDx: tx - ra, toId: bId, landDx: lx - rb, drop: false }),
        });
      }
    }
    return out;
  };

  // A*：状态是“台面 + 入口横坐标”，入口坐标随最优前驱更新
  const n = surfaces.length;
  const gScore = new Float64Array(n).fill(Infinity);
  const entryX = new Float64Array(n);
  const prev = new Int32Array(n).fill(-1);
  const prevEdge: Array<Edge | null> = new Array<Edge | null>(n).fill(null);
  const closed = new Uint8Array(n);
  gScore[startIdx] = 0;
  entryX[startIdx] = req.startX;
  const h = (i: number): number => {
    const s = surfaces[i];
    if (!s) return 0;
    const gx = clamp(req.goalX, s.x0, s.x1);
    return Math.abs(gx - req.goalX) / (run * 4);
  };
  const open = new Set<number>([startIdx]);
  let found = -1;
  let bestFinal = Infinity;
  while (open.size > 0) {
    let cur = -1;
    let curF = Infinity;
    for (const i of open) {
      const f = (gScore[i] ?? Infinity) + h(i);
      if (f < curF) {
        curF = f;
        cur = i;
      }
    }
    if (cur < 0 || curF >= bestFinal) break;
    open.delete(cur);
    closed[cur] = 1;
    const curG = gScore[cur] ?? Infinity;
    const cx = entryX[cur] ?? 0;
    if (goalIdxs.has(cur)) {
      const final = curG + Math.abs(req.goalX - cx) / walk;
      if (final < bestFinal) {
        bestFinal = final;
        found = cur;
      }
      continue;
    }
    for (const e of edgesOf(cur)) {
      if (closed[e.to]) continue;
      const cand = curG + Math.abs(e.takeoffX - cx) / walk + e.cost;
      if (cand < (gScore[e.to] ?? Infinity)) {
        gScore[e.to] = cand;
        entryX[e.to] = e.landX;
        prev[e.to] = cur;
        prevEdge[e.to] = e;
        open.add(e.to);
      }
    }
  }
  if (found < 0) return null;

  const chain: number[] = [];
  for (let i = found; i >= 0; i = prev[i] ?? -1) chain.unshift(i);
  const steps: PathStep[] = [];
  for (let k = 1; k < chain.length; k++) {
    const ai = chain[k - 1];
    const bi = chain[k];
    if (ai === undefined || bi === undefined) return null;
    const a = surfaces[ai];
    const b = surfaces[bi];
    const e = prevEdge[bi];
    if (!a || !b || !e) return null;
    steps.push({ kind: 'walk', platformId: a.platform.id, dx: e.takeoffX - a.platform.rect.x });
    steps.push(e.step(a.platform.rect.x, b.platform.rect.x));
  }
  const last = surfaces[found];
  if (!last) return null;
  steps.push({ kind: 'walk', platformId: last.platform.id, dx: clamp(req.goalX, last.x0, last.x1) - last.platform.rect.x });
  return steps;
}
