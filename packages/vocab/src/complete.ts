/**
 * 编译期完整性检查：`allOf<T>()(list)` 要求 list 恰好覆盖联合类型 T 的全部成员。
 * 契约新增成员而词表漏写时，这里会编译失败（实施计划 P0.2 验收）。
 */
type Missing<T, A extends readonly unknown[]> = Exclude<T, A[number]>;

export function allOf<T>(): <const A extends readonly T[]>(list: A & ([Missing<T, A>] extends [never] ? unknown : { readonly __missing__: Missing<T, A> })) => A {
  return (list) => Object.freeze(list.slice()) as unknown as typeof list;
}
