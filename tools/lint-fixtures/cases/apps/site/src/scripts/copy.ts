// expect: none
// 访客点“复制”：只写剪贴板
export async function copy(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}
