import type { EntityId, PageSnapshot, PlatformSemantic, Rect2D } from '@pawge/contracts';
import type { Personality } from './personality.js';

type Platform = PageSnapshot['platforms'][number];

/**
 * 滑动防往复记忆（蓝图 8.4 第 4 条）：只在当前页面路由内有效（EntityId 不跨页），路由切换即清空。
 * 去重衰减：刚去过 0.02、上上次 0.14、其余 1 / (1 + visits × 1.8)；
 * 语义防乒乓：最近两次在两种语义之间来回时，再去第一种语义的平台减半。
 */
export class ExploreMemory {
  #epoch = -1;
  #lastId: EntityId | null = null;
  #prevId: EntityId | null = null;
  readonly #visits = new Map<EntityId, number>();
  readonly #semantics: PlatformSemantic[] = [];

  sync(routeEpoch: number): void {
    if (routeEpoch === this.#epoch) return;
    this.#epoch = routeEpoch;
    this.#lastId = null;
    this.#prevId = null;
    this.#visits.clear();
    this.#semantics.length = 0;
  }

  /** 记一次到访；返回这是不是本页第一次来 */
  visit(p: Platform): boolean {
    if (p.id === this.#lastId) return false;
    this.#prevId = this.#lastId;
    this.#lastId = p.id;
    const n = (this.#visits.get(p.id) ?? 0) + 1;
    this.#visits.set(p.id, n);
    this.#semantics.push(p.semantic);
    if (this.#semantics.length > 4) this.#semantics.shift();
    return n === 1;
  }

  repeatDecay(id: EntityId): number {
    if (id === this.#lastId) return 0.02;
    if (id === this.#prevId) return 0.14;
    return 1 / (1 + (this.#visits.get(id) ?? 0) * 1.8);
  }

  pingPongDecay(semantic: PlatformSemantic): number {
    const n = this.#semantics.length;
    const last = this.#semantics[n - 1];
    const before = this.#semantics[n - 2];
    if (last !== undefined && before !== undefined && last !== before && semantic === before) return 0.5;
    return 1;
  }

  get lastId(): EntityId | null {
    return this.#lastId;
  }
}

/** 性格对各语义的偏好（书签精灵 studious 高偏 heading / text，蓝图 2.5.1） */
export function semanticAffinity(semantic: PlatformSemantic, p: Personality): number {
  switch (semantic) {
    case 'heading':
      return 0.7 + p.studious * 0.8 + p.curious * 0.2;
    case 'text':
      return 0.6 + p.studious * 0.9;
    case 'code':
      return 0.5 + p.studious * 0.5 + p.curious * 0.4;
    case 'media':
      return 0.5 + p.curious * 0.8;
    case 'control':
      return 0.4 + p.playful * 0.9;
    case 'edge':
      return 0.3;
  }
}

export interface InterestOptions {
  readonly personality: Personality;
  readonly favoriteSemantic: PlatformSemantic | null;
  readonly interests: Partial<Readonly<Record<PlatformSemantic, number>>>;
  readonly here: { readonly x: number; readonly y: number };
  readonly anchorId: EntityId | null;
  readonly bodyRect: (x: number, y: number) => Rect2D;
  /** 同伴现在站在哪块台面上：窄台面上已经有一只了就不去挤（两只叠在一起，后画的那只盖住前一只） */
  readonly occupied?: ReadonlyArray<EntityId> | undefined;
}

function inset(r: Rect2D, d: number): Rect2D {
  return { x: r.x + d, y: r.y + d, width: Math.max(0, r.width - 2 * d), height: Math.max(0, r.height - 2 * d) };
}

/** 看得见的字：标题、按钮、代码，以及没有外框的正文块（感知只按字的范围给它们台面，两侧不能爬） */
function isWords(q: Platform): boolean {
  if (q.perch === 'never') return false;
  return q.semantic === 'heading' || q.semantic === 'control' || q.semantic === 'code' || (q.semantic === 'text' && !(q.framed ?? (q.climbLeft || q.climbRight)));
}

function overlaps(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** “有趣的元素”打分：语义偏好 × 去重衰减 × 防乒乓 × perch（preferred ×1.8，never 剔除）× 长期偏好语义 ×1.25 × 距离 */
export function scorePlatforms(snapshot: PageSnapshot, mem: ExploreMemory, o: InterestOptions): Array<{ readonly platform: Platform; readonly score: number }> {
  const out: Array<{ platform: Platform; score: number }> = [];
  const vw = snapshot.viewport.width;
  const { top: vy = 0, bottom: vh = snapshot.viewport.height } = snapshot.viewport;
  for (const p of snapshot.platforms) {
    // 视口底边的地面（窗口下沿）上什么也没画，站在那儿像踩在屏幕边上：从不专门去那儿（松手、被滚走时临时落脚另说）
    if (p.perch === 'never' || p.semantic === 'edge' || p.walkableSegments.length === 0 || p.id === o.anchorId) continue;
    // 正承受效果的平台不得被选为新的跳跃或攀爬目标（蓝图 5.7 第 4 条）
    if (p.effectOffset !== null) continue;
    const seg = p.walkableSegments[0];
    const cx = seg ? (seg[0] + seg[1]) / 2 : p.rect.x + p.rect.width / 2;
    const body = o.bodyRect(cx, p.rect.y);
    // 只去看得见的地方：站上去整个身子都在屏幕里，脚也看得见（感知会扫到视口外半屏的元素，那些地方去了也看不见它；
    // 顶边贴着视口底边的台面，站上去像踩着窗口下沿）
    if (body.y < vy - 4 || p.rect.y > vh - 6 || cx < 0 || cx > vw) continue;
    if (snapshot.avoidZones.some((z) => overlaps(body, z.rect))) continue;
    // 站上去身子会挡住上面的字、标题或按钮（卡片里的正文紧挨着卡片标题；视口底边的地面压着页脚小字）：不去
    if (snapshot.platforms.some((q) => q !== p && (isWords(q) || q.perch === 'never') && (q.lines ?? [q.rect]).some((r) => overlaps(body, inset(r, 2))))) continue;
    if (snapshot.bareText?.some((r) => overlaps(body, inset(r, 1)))) continue;
    let score = (o.interests[p.semantic] ?? 1) * semanticAffinity(p.semantic, o.personality);
    score *= mem.repeatDecay(p.id) * mem.pingPongDecay(p.semantic);
    if (p.perch === 'preferred') score *= 1.8;
    if (o.favoriteSemantic === p.semantic) score *= 1.25;
    const d = Math.hypot(cx - o.here.x, p.rect.y - o.here.y);
    score *= 1 / (1 + d / 450);
    if (p.isFixed) score *= 0.5;
    if (o.occupied?.includes(p.id) === true && seg !== undefined && seg[1] - seg[0] < (body.width + 24) * 3) score *= 0.08;
    out.push({ platform: p, score });
  }
  return out.sort((a, b) => b.score - a.score);
}
