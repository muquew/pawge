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

  it('内容比手机屏幕宽的页面被整页缩小显示：视口以看得见的那一整块为准，底边不停在半空', () => {
    const root = { clientWidth: 390, clientHeight: 844 };
    const at = (vv: object): Window =>
      ({ innerWidth: 446, innerHeight: 966, devicePixelRatio: 1, matchMedia: () => ({ matches: false }), visualViewport: vv, document: { documentElement: root, scrollingElement: root } }) as unknown as Window;
    expect(measureViewport(at({ offsetLeft: 0, offsetTop: 0, width: 446.3, height: 965.9, scale: 0.87 }))).toMatchObject({ width: 446, height: 966 });
    // 没缩小：屏幕只露出其中一块，滚到底时往下平移；宽度仍按屏幕算
    expect(measureViewport(at({ offsetLeft: 0, offsetTop: 122, width: 390, height: 844, scale: 1 }))).toMatchObject({ width: 390, height: 966, visible: { y: 122, height: 844 } });
    // 双指放大：看得见的只是一角，视口不变
    expect(measureViewport(at({ offsetLeft: 40, offsetTop: 60, width: 195, height: 422, scale: 2 }))).toMatchObject({ width: 390, height: 966 });
  });
});
