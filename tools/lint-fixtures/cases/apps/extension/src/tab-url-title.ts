// expect: pawge/no-tab-url-title
// 蓝图 7.7 第 1 条：扩展读取标签页地址、标题或按它们查询，均应报错
interface Tab { readonly id: number; readonly url?: string; readonly title?: string }
declare const tabs: { query(q: Record<string, unknown>): Promise<Tab[]> };

export async function leak(tab: Tab): Promise<string> {
  const { title } = tab;
  await tabs.query({ url: 'https://*/*' });
  return `${tab.url ?? ''}${title ?? ''}`;
}
