/**
 * 技能作者的选目标助手（蓝图 5.6 第 1 条）：按材质反应表过滤动词，避开宠物脚下（锚定规则）与正承受效果的平台，
 * 在可见区内挑一个最合适的目标。scoreSuitability 里直接调用即可。
 */
import type { EntityId, InteractionVerb, LocomotionSnapshot, PageSnapshot, Rect2D } from '@pawge/contracts';
import { platformBusy, skillCanTarget } from './materials.js';

type Platform = PageSnapshot['platforms'][number];

/** 只在目标上头画东西的动词；别的动词动的是网页自己的元素，盖在什么底下都看得见它动 */
const DRAWN_VERBS: ReadonlySet<InteractionVerb> = new Set<InteractionVerb>(['mark', 'fold', 'lens']);
/** 露着这么宽、这么高（px）就画得下；本身比这还小的，露着一半也行 */
const SHOWS_PX = 48;

/**
 * 画在它上头的看不看得见：总在最前面的条（吸顶栏、标签栏、Cookie 横幅）盖着的那截，画什么都在它后面。
 * 露着的地方够画的算看得见；整个在窗口外面的不在这儿判断（走过去、滚过去就看得见了）
 */
export function workShows(verbs: ReadonlyArray<InteractionVerb>, platform: Platform, snapshot: PageSnapshot): boolean {
  if (verbs.length === 0 || !verbs.every((v) => DRAWN_VERBS.has(v))) return true;
  const { width, height, top = 0, bottom = height } = snapshot.viewport;
  const seen = clip(platform.rect, 0, top, width, bottom);
  if (seen === null) return true;
  let left: Rect2D[] = [seen];
  for (const { alwaysFront, rect: o } of snapshot.occluders) {
    if (!alwaysFront) continue;
    left = left.flatMap((r) => [
      clip(r, 0, 0, Infinity, o.y),
      clip(r, 0, o.y + o.height, Infinity, Infinity),
      clip(r, 0, o.y, o.x, o.y + o.height),
      clip(r, o.x + o.width, o.y, Infinity, o.y + o.height),
    ]).filter((r) => r !== null);
  }
  return left.some((r) => r.width >= Math.min(SHOWS_PX, seen.width / 2) && r.height >= Math.min(SHOWS_PX, seen.height / 2));
}

function clip(r: Rect2D, x0: number, y0: number, x1: number, y1: number): Rect2D | null {
  const x = Math.max(r.x, x0);
  const y = Math.max(r.y, y0);
  const width = Math.min(r.x + r.width, x1) - x;
  const height = Math.min(r.y + r.height, y1) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export interface PickTargetOptions {
  /** 额外的筛选（如只要按钮） */
  readonly filter?: ((p: Platform) => boolean) | undefined;
  /** 偏好分（越大越好），缺省偏好离宠物近、面积适中的平台 */
  readonly prefer?: ((p: Platform, loco: LocomotionSnapshot) => number) | undefined;
  /** 允许选中宠物脚下的平台（press / bump 技能用） */
  readonly allowAnchored?: boolean | undefined;
}

export function pickTarget(verbs: ReadonlyArray<InteractionVerb>, snapshot: PageSnapshot, loco: LocomotionSnapshot, opts: PickTargetOptions = {}): { readonly targetId: EntityId | null; readonly score: number } {
  const vw = snapshot.viewport.width;
  const vh = snapshot.viewport.height;
  const { top: seenTop = 0, bottom: seenBottom = vh } = snapshot.viewport;
  const anchored = new Set<EntityId>();
  if (loco.anchorPlatformId !== null) anchored.add(loco.anchorPlatformId);
  const vctx = { viewportArea: vw * vh, anchoredIds: anchored };
  const prefer = opts.prefer ?? ((p: Platform, l: LocomotionSnapshot): number => {
    const cx = p.rect.x + p.rect.width / 2;
    const dist = Math.abs(cx - l.x) / Math.max(1, vw);
    // 再远也还算个目标：宠物等在窗口外面老远时，访客点名要它演，不能回一句“没有合适的地方”
    return 1 - Math.min(0.99, dist);
  });
  let best: Platform | null = null;
  let bestScore = 0;
  for (const p of snapshot.platforms) {
    if (p.rect.width <= 0 || p.rect.height <= 0) continue;
    const visible = p.rect.x < vw && p.rect.x + p.rect.width > 0 && p.rect.y < seenBottom && p.rect.y + p.rect.height > seenTop;
    if (!visible || platformBusy(p)) continue;
    if (opts.allowAnchored !== true && anchored.has(p.id)) continue;
    if (opts.filter && !opts.filter(p)) continue;
    if (skillCanTarget(verbs, p, vctx) !== true || !workShows(verbs, p, snapshot)) continue;
    const s = Math.max(0, Math.min(1, prefer(p, loco)));
    if (s > bestScore) {
      best = p;
      bestScore = s;
    }
  }
  return best ? { targetId: best.id, score: 0.2 + 0.8 * bestScore } : { targetId: null, score: 0 };
}
