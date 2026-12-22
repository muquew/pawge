import { describe, expect, it } from 'vitest';
import { measureViewport } from '../src/viewport.js';

/** 没有 visualViewport 的引擎（蓝图 11.5）：可见区按布局视口计算，浮层不做反向缩放 */
describe('measureViewport', () => {
  it('不支持 visualViewport：可见区等于布局视口，缩放倍率为 1', () => {
    const fake = new Proxy(window, {
      get(target, key) {
        if (key === 'visualViewport') return undefined;
        const v: unknown = Reflect.get(target, key, target);
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const info = measureViewport(fake);
    expect(info.visible).toEqual({ x: 0, y: 0, width: info.width, height: info.height });
    expect(info.pinchScale).toBe(1);
    expect(info.width).toBeGreaterThan(0);
  });

  it('没写 doctype 的老页面：视口的高取窗口的，不取整页的', () => {
    // 怪异模式下 documentElement.clientHeight 是整页的高，scrollingElement 是 body，它的才是窗口的高
    const view = {
      innerWidth: 300,
      innerHeight: 200,
      devicePixelRatio: 1,
      matchMedia: () => ({ matches: false }),
      document: { compatMode: 'BackCompat', documentElement: { clientWidth: 300, clientHeight: 3000 }, scrollingElement: { clientWidth: 300, clientHeight: 200 } },
    } as unknown as Window;
    expect(measureViewport(view)).toMatchObject({ width: 300, height: 200, visible: { height: 200 } });
  });
});
