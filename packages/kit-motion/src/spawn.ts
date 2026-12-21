import type { EntityId, PageSnapshot, PetPeerInfo, PetWorld, Rect2D } from '@pawge/contracts';
import { bodyRect, overlaps } from './math.js';
import { surfacesOf } from './surfaces.js';

/** 偏爱栖息台面的加分：高于宽度、高度、随机项加起来的上限（0.5 + 0.8 + 0.15），等于“先在它们里面挑” */
const PREFERRED_TIER = 2;

export interface SpawnRequest {
  readonly snapshot: PageSnapshot;
  readonly peers: ReadonlyArray<PetPeerInfo>;
  readonly viewport: PetWorld['viewport'];
  readonly bodyWidth: number;  // 已乘 scale
  readonly bodyHeight: number; // 已乘 scale
  readonly spacing: number;    // 同伴间距（72px × scale）
  readonly random: () => number;
}

export interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly platformId: EntityId | null;
}

/**
 * 智能出生选址（蓝图 8.3 第 2 条）：只在用户看得见的区域（visualViewport）里、能整只站下的台面上出生，
 * 避开全部回避区（含右下角悬浮客服球、页面标出的留白区）与同伴（72px × scale 以内）。页面标了偏爱栖息的台面先选，
 * 其余偏好宽阔、靠下、非固定的台面。
 * 找不到合格位置时退到可见区底边中点（宁可站在地上，也不压住回避区）。
 */
export class SmartSpawnSolver {
  solve(req: SpawnRequest): SpawnPoint {
    const { snapshot, viewport } = req;
    const vis = viewport.visible;
    const hw = req.bodyWidth / 2;
    const zones: Rect2D[] = snapshot.avoidZones.map((z) => z.rect);
    const peerRects = req.peers.map((p) => p.bounds ?? bodyRect(p.x, p.y, req.bodyWidth, req.bodyHeight));
    let best: SpawnPoint | null = null;
    let bestScore = -Infinity;
    for (const s of surfacesOf(snapshot)) {
      const p = s.platform;
      if (p.isFixed && p.semantic !== 'edge') continue;
      if (s.y - req.bodyHeight < vis.y || s.y > vis.y + vis.height) continue;
      const lo = Math.max(s.x0, vis.x) + hw;
      const hi = Math.min(s.x1, vis.x + vis.width) - hw;
      if (hi < lo) continue;
      // 每个台面抽若干候选点，按得分择优
      const tries = Math.min(12, 2 + Math.floor((hi - lo) / req.bodyWidth));
      for (let t = 0; t < tries; t++) {
        const x = lo + req.random() * (hi - lo);
        const body = bodyRect(x, s.y, req.bodyWidth, req.bodyHeight);
        if (zones.some((z) => overlaps(body, z))) continue;
        let crowd = 0;
        for (const r of peerRects) {
          const d = Math.abs(r.x + r.width / 2 - x);
          if (Math.abs(r.y + r.height - s.y) < req.bodyHeight && d < req.spacing) crowd += req.spacing - d;
        }
        if (crowd > 0) continue;
        const width = Math.min(1, (hi - lo) / (req.bodyWidth * 8));
        const low = (s.y - vis.y) / Math.max(1, vis.height);
        // 页面作者标了偏爱栖息（data-pawge-perch="preferred"）的台面，只要看得见、站得下就先选它们
        const score = width * 0.5 + low * 0.8 + (p.perch === 'preferred' ? PREFERRED_TIER : 0) + req.random() * 0.15;
        if (score > bestScore) {
          bestScore = score;
          best = { x, y: s.y, platformId: p.id };
        }
      }
    }
    if (best) return best;
    return { x: vis.x + vis.width / 2, y: Math.min(viewport.height, vis.y + vis.height), platformId: null };
  }
}

/**
 * 多宠并坐（蓝图 8.3 第 2 条）：在同一台面上为自己预约一个与所有同伴相距 ≥ spacing 的栖息点。
 * `gaps` 可为每个同伴单独给出最小间距（体型宽的同伴需要更大的间距，身体才不会叠在一起），缺省用 `spacing`。
 * 从期望点向两侧交替搜索；整段都挤不下时返回期望点本身（软排斥稍后慢慢推开）。
 */
export function reservePerch(desired: number, lo: number, hi: number, peerXs: ReadonlyArray<number>, spacing: number, gaps?: ReadonlyArray<number>): number {
  const ok = (x: number): boolean => peerXs.every((px, i) => Math.abs(px - x) >= Math.max(spacing, gaps?.[i] ?? 0) - 0.5);
  if (hi < lo) return (lo + hi) / 2;
  const start = Math.min(hi, Math.max(lo, desired));
  if (ok(start)) return start;
  const stepPx = Math.max(4, Math.max(spacing, ...(gaps ?? [])) / 6);
  for (let d = stepPx; d <= hi - lo + stepPx; d += stepPx) {
    for (const x of [start - d, start + d]) if (x >= lo && x <= hi && ok(x)) return x;
  }
  return start;
}
