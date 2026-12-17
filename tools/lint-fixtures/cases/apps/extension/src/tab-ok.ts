// expect: none
// 只用标签页编号、窗口编号与顺序；给扩展自己的节点写提示文字（纯赋值）不算读取
interface Tab { readonly id: number; readonly index: number; readonly windowId: number }
declare const tabs: { query(q: { active?: boolean }): Promise<Tab[]> };

export async function ids(button: { title: string }): Promise<number[]> {
  button.title = 'Pawge';
  const list = await tabs.query({ active: true });
  return list.map((t) => t.id * 1000 + t.index + t.windowId);
}
