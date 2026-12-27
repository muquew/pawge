import { describe, expect, it } from 'vitest';
import { PresenceCoordinator } from '../src/background/coordinator.js';
import { CommandRouter } from '../src/background/router.js';

/** 一个连着的标签页，照 answer 回话 */
function rig(answer: { readonly ok: boolean; readonly data: unknown }): CommandRouter {
  const c = new PresenceCoordinator({ now: () => 0, setTimer: () => 0, clearTimer: () => undefined, edgeFor: () => Promise.resolve('right') });
  const router = new CommandRouter(c);
  c.connect({ tabId: 1, windowId: 1, post: (m) => {
    if (m.t === 'cmd') router.resolve(1, m.id, answer.ok, answer.data);
  } });
  return router;
}

describe('Popup 指令路由', () => {
  it('那一页连着、但是没有宠物在跑：等于没有人执行，Popup 才会自己去改存储，不会说清了其实没清', async () => {
    await expect(rig({ ok: false, data: 'no-runtime' }).command(1, { c: 'clear', petId: 'bookmark' })).resolves.toEqual({ ok: false, data: 'no-runtime', tabId: null });
  });

  it('执行了但是没成：照实说是哪一页没成', async () => {
    await expect(rig({ ok: false, data: null }).command(1, { c: 'import', petId: 'bookmark', json: '{}' })).resolves.toEqual({ ok: false, data: null, tabId: 1 });
    await expect(rig({ ok: true, data: null }).command(1, { c: 'clear', petId: 'bookmark' })).resolves.toEqual({ ok: true, data: null, tabId: 1 });
  });
});
