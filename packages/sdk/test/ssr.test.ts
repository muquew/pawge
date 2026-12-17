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
      import('../src/pets.js'),
      import('../src/element.js'),
      import('../src/react.js'),
      import('../src/vue.js'),
      import('../src/svelte.js'),
      import('../src/iife.js'),
      import('@pawge/pet-bookmark'),
      import('@pawge/pet-chameleon'),
    ]);
    expect(mods).toHaveLength(17);
    // 冷启动时要从源码转译十几个包：CI 与 e2e 并行时 5s 默认时限不够，这里只验“不抛错”，不验速度
  }, 30_000);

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

describe('服务端渲染：框架封装', () => {
  it('React 服务端渲染 <PawgeCompanion> 输出空、不取用实例', async () => {
    const { createElement } = await import('react');
    const { renderToString } = await import('react-dom/server');
    const { PawgeCompanion } = await import('../src/react.js');
    const { currentPawge } = await import('../src/index.js');
    expect(renderToString(createElement(PawgeCompanion, { pets: 'bookmark' }))).toBe('');
    expect(currentPawge()).toBeNull();
  });

  it('Vue 服务端渲染 <PawgeCompanion> 输出注释占位、不取用实例', async () => {
    const { createSSRApp, h } = await import('vue');
    const { renderToString } = await import('vue/server-renderer');
    const { PawgeCompanion } = await import('../src/vue.js');
    const { currentPawge } = await import('../src/index.js');
    const html = await renderToString(createSSRApp({ render: () => h(PawgeCompanion, { pets: 'chameleon' }) }));
    expect(html).toBe('<!---->');
    expect(currentPawge()).toBeNull();
  });
});
