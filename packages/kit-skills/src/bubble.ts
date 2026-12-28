import type { PageSnapshot, PuppetAdapter, Rect2D } from '@pawge/contracts';

/**
 * 气泡挂在哪：躯体给了头的位置就对准头（横着长的宠物头在身体一端），否则碰撞框上沿正中。
 * 视口坐标；躯体还没挂上时返回 null。
 */
export function bubbleAnchor(puppet: PuppetAdapter): { readonly x: number; readonly y: number } | null {
  const head = puppet.getHeadAnchor?.() ?? null;
  if (head) return head;
  const b = puppet.getBounds();
  return b ? { x: b.x + b.width / 2, y: b.y } : null;
}

/** 气泡大概多宽、多高（手机上最宽 208px，一两行字）、离锚点多远，尾巴离左右边多远（与舞台浮层一致） */
const BUBBLE_W = 212;
const BUBBLE_H = 52;
const BUBBLE_GAP = 22;
const TAIL_INSET = 22;
const EDGE = 12;
/** 控件高过这个就是整块面板，不按“一行字”算 */
const WORD_CONTROL_MAX_PX = 80;

/** 页面上看得见的字：标题、代码、一行高的按钮、没有外框的正文块，以及当不了台面的小字。(x, y) 身后那张滚不走的画面不算（整块画布的应用里没有别处可去） */
function wordsOf(snapshot: PageSnapshot, x: number, y: number): Rect2D[] {
  const out: Rect2D[] = [];
  for (const p of snapshot.platforms) {
    if (p.perch === 'never') continue;
    const words = p.semantic === 'heading' || p.semantic === 'code' || (p.semantic === 'control' && p.rect.height <= WORD_CONTROL_MAX_PX) || (p.semantic === 'text' && !(p.framed ?? (p.climbLeft || p.climbRight)));
    if (words) out.push(...(p.lines ?? [p.rect]));
  }
  // 吸顶的页头：气泡画在最上层，会压住导航
  for (const o of snapshot.occluders) if (o.alwaysFront) out.push(o.rect);
  const behind = (snapshot.backdrops ?? []).filter((b) => x > b.x && x < b.x + b.width && y > b.y && y < b.y + b.height);
  return out.concat((snapshot.bareText ?? []).filter((r) => !behind.some((b) => b.x === r.x && b.y === r.y && b.width === r.width && b.height === r.height)));
}

/**
 * 锚点上方挤满了字（或同伴的身子，bodies）：一个气泡左右怎么挪（尾巴还够得着锚点、不出视口）都会压到字。
 * 可以晚点说的话（初次见面后的操作提示）就先等等，换个地方再说
 */
export function crowdedAbove(snapshot: PageSnapshot, x: number, y: number, bodies: ReadonlyArray<Rect2D> = []): boolean {
  const top = y - BUBBLE_GAP - BUBBLE_H;
  const bottom = y - BUBBLE_GAP + 4;
  const spans = [...wordsOf(snapshot, x, y), ...bodies]
    .filter((r) => r.y < bottom && r.y + r.height > top)
    .map((r) => [r.x, r.x + r.width] as const);
  const lo = Math.max(EDGE, x - BUBBLE_W + TAIL_INSET);
  const hi = Math.min(snapshot.viewport.width - EDGE - BUBBLE_W, x - TAIL_INSET);
  if (hi < lo) return spans.length > 0;
  // 左沿只需试最左边和每段字的右沿
  const starts = [lo, ...spans.map(([, b]) => b + 1).filter((b) => b > lo && b <= hi)];
  return !starts.some((l) => spans.every(([a, b]) => b <= l || a >= l + BUBBLE_W));
}
