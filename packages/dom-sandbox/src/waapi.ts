// 同源副本的源：packages/perception/src/shared/waapi.ts 与本文件正文逐字一致（感知与 DOM 沙箱互不引用）。改动须两边同步，pnpm deps:check 会比对。
/**
 * WAAPI `composite: 'add'`（蓝图 11.5：Chromium 84 / Safari 14 / Firefox 63）。不支持时 T1 合成与 T1.5 裁剪一律不可用，
 * 技能按降级阶梯落到 T0 覆盖层。只认真正生效的 add：旧引擎会忽略未知的 composite 选项，读回来不是 'add'。
 */
export function supportsCompositeAdd(view: Window & typeof globalThis): boolean {
  if (typeof view.KeyframeEffect !== 'function' || typeof view.Element.prototype.animate !== 'function') return false;
  try {
    return new view.KeyframeEffect(null, [{ opacity: 1 }], { composite: 'add' }).composite === 'add';
  } catch {
    return false;
  }
}
