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
