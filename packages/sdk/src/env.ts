/**
 * 组装根读取的宿主环境。全部在调用时惰性读取，模块顶层不碰任何浏览器全局，保证 SSR 下可安全 import（蓝图 7.5）。
 */
export interface HostEnv {
  readonly language: string | null;
  readonly hostname: string;
  readonly frame: 'top' | 'child';
}

export function readHostEnv(): HostEnv {
  const g = globalThis as Partial<{ navigator: Navigator; location: Location; window: Window }>;
  let frame: HostEnv['frame'] = 'top';
  const win = g.window;
  if (win) {
    try {
      frame = win.top === win ? 'top' : 'child';
    } catch {
      frame = 'child'; // 跨源父框架连 top 都读不到：一定是子框架
    }
  }
  return {
    language: g.navigator?.language ?? null,
    hostname: g.location?.hostname ?? '',
    frame,
  };
}
