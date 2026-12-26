// expect: pawge/no-network
// 放行的只有写：读剪贴板、把剪贴板整个拿走，仍然报错
export async function peek(): Promise<string> {
  const all = navigator.clipboard;
  void all;
  return navigator.clipboard.readText();
}
