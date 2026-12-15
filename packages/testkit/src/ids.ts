import type { EntityId } from '@pawge/contracts';

/** 测试中直接构造 EntityId（生产代码只能经内核登记取得） */
export function entityId(raw: string | number): EntityId {
  return `e:${String(raw)}` as EntityId;
}
