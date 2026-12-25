/**
 * 自主施放的频率与静默时机（蓝图 5.8 第一部分）。用户点播不受这两项限制。
 */
import type { EntityId, PageSnapshot, Rect2D, SafetyVerdict, SkillFrequency } from '@pawge/contracts';
import { REACTION_MIN_INTERVAL_SEC, SKILL_FREQUENCY_MIN_INTERVAL_SEC } from '@pawge/vocab';

/** 滚动后多久之内不发起自主技能 */
export const QUIET_AFTER_SCROLL_MS = 800;
/** 指针距目标多近时不发起（用户可能正要点它） */
export const QUIET_POINTER_PX = 120;

export type QuietReason = 'typing' | 'scrolling' | 'selection' | 'pointer' | 'video' | 'safety';

function distanceToRect(x: number, y: number, r: Rect2D): number {
  const dx = x < r.x ? r.x - x : x > r.x + r.width ? x - r.x - r.width : 0;
  const dy = y < r.y ? r.y - y : y > r.y + r.height ? y - r.y - r.height : 0;
  return Math.hypot(dx, dy);
}

function intersects(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** 静默时机：返回第一个成立的原因，全部不成立返回 null */
export function quietReason(snapshot: PageSnapshot, safety: SafetyVerdict, targetId: EntityId | null): QuietReason | null {
  const s = snapshot.signals;
  if (safety.mode !== 'normal') return 'safety';
  if (s.isTyping) return 'typing';
  if (s.msSinceScroll < QUIET_AFTER_SCROLL_MS) return 'scrolling';
  if (s.hasSelection) return 'selection';
  if (targetId === null) return null;
  const target = snapshot.platforms.find((p) => p.id === targetId);
  if (!target) return null;
  if (s.pointer.insideViewport && distanceToRect(s.pointer.x, s.pointer.y, target.rect) < QUIET_POINTER_PX) return 'pointer';
  if (snapshot.avoidZones.some((z) => z.reason === 'video' && intersects(z.rect, target.rect))) return 'video';
  return null;
}

/** 单宠两次自主技能的最短间隔（秒） */
export function minAutoIntervalSec(freq: SkillFrequency): number {
  return SKILL_FREQUENCY_MIN_INTERVAL_SEC[freq];
}

/** 单宠两次回应访客的最短间隔（秒） */
export function minReactionIntervalSec(freq: SkillFrequency): number {
  return REACTION_MIN_INTERVAL_SEC[freq];
}
