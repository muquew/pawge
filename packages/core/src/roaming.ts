import type { Rect2D, RoamingHandoffBundle, RoamingSlotHandoff } from '@pawge/contracts';

/** 离场最长等待（蓝图 6.2）：留出余量，必须短于漫游后端的移交超时（3s） */
export const ROAM_EXIT_MAX_MS = 2500;
/** 离场期间检查“是否都已走出边缘”的间隔 */
export const ROAM_EXIT_POLL_MS = 50;
const Y_RATIO_MIN = 0.1;
const Y_RATIO_MAX = 0.95;

export type Edge = 'left' | 'right';

export function oppositeEdge(edge: Edge): Edge {
  return edge === 'left' ? 'right' : 'left';
}

/** 落点高度比例：钳到 [0.1, 0.95]，非有限值或视口高度为 0 时取中间 */
export function yRatioOf(y: number, viewportHeight: number): number {
  if (!Number.isFinite(y) || !(viewportHeight > 0)) return 0.5;
  return Math.min(Y_RATIO_MAX, Math.max(Y_RATIO_MIN, y / viewportHeight));
}

/** 包围盒完全位于视口水平范围之外（或宠物已不报告包围盒）即视为离场 */
export function isOffscreen(rect: Rect2D | null, viewportWidth: number): boolean {
  if (!rect) return true;
  return rect.x >= viewportWidth || rect.x + rect.width <= 0;
}

/** 每只宠物离场时的簿记：从哪条边离开、离开时的高度比例 */
export interface RoamOutRecord {
  readonly edge: Edge;
  readonly yRatio: number;
}

export interface SlotView {
  readonly slotId: string;
  readonly petId: string;
  /** 该槽位此前是否自己走出了边缘（主权被拿走后没有收到交接包时，原路走回来） */
  readonly roamedOut: RoamOutRecord | null;
}

/**
 * 入场分配：交接包按 petId 逐条交给对应槽位（同一 petId 有多只时按顺序一一对应）；
 * 没有分到记录、但自己走出过边缘的槽位从原边缘走回来。分不到槽位的记录丢弃（接收页没有这只宠物）。
 */
export function assignEnters(bundle: RoamingHandoffBundle | null, slots: ReadonlyArray<SlotView>): Map<string, RoamingSlotHandoff> {
  const out = new Map<string, RoamingSlotHandoff>();
  const pending = [...(bundle?.slots ?? [])];
  for (const s of slots) {
    const i = pending.findIndex((h) => h.petId === s.petId);
    if (i >= 0) {
      const [h] = pending.splice(i, 1);
      if (h) out.set(s.slotId, h);
      continue;
    }
    if (s.roamedOut) {
      out.set(s.slotId, { petId: s.petId, enterEdge: s.roamedOut.edge, yRatio: s.roamedOut.yRatio, vxSign: s.roamedOut.edge === 'left' ? 1 : -1 });
    }
  }
  return out;
}
