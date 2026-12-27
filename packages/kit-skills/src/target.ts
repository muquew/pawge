/**
 * 技能作者的选目标助手（蓝图 5.6 第 1 条）：按材质反应表过滤动词，避开宠物脚下（锚定规则）与正承受效果的平台，
 * 在可见区内挑一个最合适的目标。scoreSuitability 里直接调用即可。
 */
import type { EntityId, InteractionVerb, LocomotionSnapshot, PageSnapshot } from '@pawge/contracts';
import { platformBusy, skillCanTarget } from './materials.js';

type Platform = PageSnapshot['platforms'][number];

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
    if (skillCanTarget(verbs, p, vctx) !== true) continue;
    const s = Math.max(0, Math.min(1, prefer(p, loco)));
    if (s > bestScore) {
      best = p;
      bestScore = s;
    }
  }
  return best ? { targetId: best.id, score: 0.2 + 0.8 * bestScore } : { targetId: null, score: 0 };
}
