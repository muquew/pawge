// 同源副本中用到的几何小工具（与 packages/kit-render-2d/src/geometry.ts 的同名函数一致）。
export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
