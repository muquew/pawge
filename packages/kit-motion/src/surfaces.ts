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

/** 控件高过这个就是整块面板（表单、工具条），不按“一行字”算 */
const WORD_CONTROL_MAX_PX = 80;
/** 身子两侧允许蹭到字的一点点（× 半身宽）：轮廓边上碰一下看不出来 */
const HEADROOM_SIDE_SLACK = 0.2;

/** 看得见的字：标题、代码、按钮（一行高的），以及没有外框的正文块（感知只按字的范围给它们台面，两侧不能爬） */
export function isWords(q: Platform): boolean {
  if (q.perch === 'never') return false;
  if (q.semantic === 'heading' || q.semantic === 'code') return true;
  if (q.semantic === 'control') return q.rect.height <= WORD_CONTROL_MAX_PX;
  return q.semantic === 'text' && !q.climbLeft && !q.climbRight;
}

const headroomCache = new WeakMap<ReadonlyArray<Platform>, { h: number; hw: number; out: Platform[] }>();

/**
 * 站上去身子会压住字的那几截不能站：台面顶边往上一个身高里有标题、正文、按钮、代码（整个在顶边上方）时，台面在它们正下方（左右各让大半个身宽）断开。
 * 卡片网格上沿紧挨着分段标题、页脚分隔线贴着小字、正文第二段贴着第一段的末行，宠物站在那儿就是挡在字前面。
 * 同一份台面数组（感知没重算几何的帧）只算一次。
 */
export function withHeadroom(snapshot: PageSnapshot, bodyHeight: number, halfWidth: number): PageSnapshot {
  const cached = headroomCache.get(snapshot.platforms);
  if (cached?.h === bodyHeight && cached.hw === halfWidth) return { ...snapshot, platforms: cached.out };
  const words = snapshot.platforms.filter(isWords);
  const pad = halfWidth * (1 - HEADROOM_SIDE_SLACK);
  const out = snapshot.platforms.map((p) => {
    if (!standable(p)) return p;
    const top = p.rect.y;
    let segs: ReadonlyArray<readonly [number, number]> = p.walkableSegments;
    let changed = false;
    for (const q of words) {
      // 只算整个在台面顶边上方的字（把台面包在里面的外层文字块不算：那是台面自己所在的地方）
      const bottom = q.rect.y + q.rect.height;
      if (q === p || bottom > top + 1 || bottom <= top - bodyHeight) continue;
      const x0 = q.rect.x - pad;
      const x1 = q.rect.x + q.rect.width + pad;
      const next: Array<readonly [number, number]> = [];
      for (const s of segs) {
        if (x1 <= s[0] || x0 >= s[1]) {
          next.push(s);
          continue;
        }
        changed = true;
        if (x0 > s[0]) next.push([s[0], x0]);
        if (x1 < s[1]) next.push([x1, s[1]]);
      }
      segs = next;
    }
    if (!changed) return p;
    return { ...p, walkableSegments: segs.filter(([a, b]) => b - a >= halfWidth) };
  });
  headroomCache.set(snapshot.platforms, { h: bodyHeight, hw: halfWidth, out });
  return { ...snapshot, platforms: out };
}
