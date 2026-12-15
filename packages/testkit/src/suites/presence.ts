import type { PresenceAdapter } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';

export interface PresenceConformanceOptions {
  readonly create: () => PresenceAdapter | Promise<PresenceAdapter>;
}

/**
 * PresenceAdapter 一致性套件（蓝图 6.2）。这里只断言单实例可推出的行为；
 * 多页主权移交、强关接管 < 50ms、移交间隔 ≥ 3s 等跨页行为由各后端的浏览器测试验证（实施计划 P3.6）。
 */
export function describePresenceConformance(name: string, opts: PresenceConformanceOptions): void {
  describe(`PresenceAdapter 一致性：${name}`, () => {
    it('isPrimaryActive 为布尔值；订阅返回可重复调用的注销函数', async () => {
      const p = await opts.create();
      expect(typeof p.isPrimaryActive).toBe('boolean');
      const off1 = p.onTransferOut(() => Promise.resolve(null));
      const off2 = p.onTransferIn(() => undefined);
      off1();
      off1();
      off2();
      off2();
      p.dispose();
    });

    it('dispose 可重复调用，之后不再回调', async () => {
      const p = await opts.create();
      let calls = 0;
      p.onTransferIn(() => {
        calls++;
      });
      p.dispose();
      p.dispose();
      expect(calls).toBe(0);
    });
  });
}
