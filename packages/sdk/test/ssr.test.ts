// @vitest-environment node
import { describe, expect, it } from 'vitest';

describe('服务端渲染安全（蓝图 7.5）', () => {
  it('Node 中 import 全部已实现的包不抛错，也不触碰浏览器全局', async () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
    const mods = await Promise.all([
      import('@pawge/contracts'),
      import('@pawge/vocab'),
      import('@pawge/core'),
      import('@pawge/stage'),
      import('@pawge/perception'),
      import('@pawge/dom-sandbox'),
      import('@pawge/storage'),
      import('@pawge/audio'),
      import('../src/index.js'),
    ]);
    expect(mods).toHaveLength(9);
  });

  it('Node 中可以创建实例（只是不会挂载）', async () => {
    const { createPawgeWith, readHostEnv } = await import('../src/index.js');
    const { createFakeRuntime } = await import('@pawge/testkit');
    expect(readHostEnv()).toEqual({ language: expect.any(String) as unknown, hostname: '', frame: 'top' });
    const pawge = createPawgeWith(createFakeRuntime().modules);
    expect(pawge.getStatus().mounted).toBe(false);
  });

  it('Node 中 createPawge（官方底座）也能创建实例', async () => {
    const { createPawge } = await import('../src/index.js');
    expect(createPawge().getStatus().mounted).toBe(false);
  });
});
