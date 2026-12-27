import { describe, expect, it, vi } from 'vitest';
import { PresenceCoordinator } from '../src/background/coordinator.js';
import { CommandRouter } from '../src/background/router.js';
import type { TabCommand } from '../src/shared/protocol.js';

type Answer = { readonly ok: boolean; readonly data: unknown };

/** 几个连着的标签页，照 answers 回话（null 是不答）；宠物在 primary 那一页 */
function rig(answers: Record<number, Answer | null>, primary: number | null = 1): { readonly router: CommandRouter; readonly coordinator: PresenceCoordinator; readonly log: Array<readonly [tabId: number, cmd: TabCommand['c']]> } {
  const c = new PresenceCoordinator({ now: () => 0, setTimer: () => 0, clearTimer: () => undefined, edgeFor: () => Promise.resolve('right') });
  const router = new CommandRouter(c);
  const log: Array<readonly [number, TabCommand['c']]> = [];
  for (const [key, answer] of Object.entries(answers)) {
    const tabId = Number(key);
    c.connect({ tabId, windowId: 1, post: (m) => {
      if (m.t !== 'cmd') return;
      log.push([tabId, m.cmd.c]);
      if (answer) router.resolve(tabId, m.id, answer.ok, answer.data);
    } });
  }
  if (primary !== null) c.onMessage(primary, { t: 'hello', visible: true, focused: true, claim: true });
  return { router, coordinator: c, log };
}
const done: Answer = { ok: true, data: null };

describe('Popup 指令路由', () => {
  it('那一页连着、但是没有宠物在跑：等于没有人执行，Popup 才会自己去改存储，不会说清了其实没清', async () => {
    await expect(rig({ 1: { ok: false, data: 'no-runtime' } }).router.command(1, { c: 'clear', petId: 'bookmark' })).resolves.toEqual({ ok: false, data: 'no-runtime', tabId: null });
  });

  it('执行了但是没成：照实说是哪一页没成', async () => {
    await expect(rig({ 1: { ok: false, data: null } }).router.command(1, { c: 'import', petId: 'bookmark', json: '{}' })).resolves.toEqual({ ok: false, data: null, tabId: 1 });
    await expect(rig({ 1: done }).router.command(1, { c: 'clear', petId: 'bookmark' })).resolves.toEqual({ ok: true, data: null, tabId: 1 });
  });

  it('改记忆以前，先让别的标签页卸掉停放着的旧记忆；宠物不在任何一页时，全卸掉再还给 Popup', async () => {
    const lived = rig({ 1: done, 2: done, 3: done }, 2);
    await expect(lived.router.command(1, { c: 'import', petId: 'bookmark', json: '{}' })).resolves.toMatchObject({ ok: true, tabId: 2 });
    expect(lived.log).toEqual([[1, 'unload'], [3, 'unload'], [2, 'import']]);

    const nowhere = rig({ 1: done, 2: done }, null);
    await expect(nowhere.router.command(1, { c: 'clear', petId: 'bookmark' })).resolves.toMatchObject({ tabId: null });
    expect(nowhere.log).toEqual([[1, 'unload'], [2, 'unload']]);

    const reading = rig({ 1: done, 2: done });
    await reading.router.command(1, { c: 'export', petId: 'bookmark' });
    expect(reading.log).toEqual([[1, 'export']]);
  });

  it('等别的标签页卸的时候宠物换了一页：刚离开的那页也卸掉，再交给宠物现在在的那页', async () => {
    const { router, log, coordinator } = rig({ 1: done, 2: done });
    const cleared = router.command(1, { c: 'clear', petId: 'bookmark' });
    coordinator.onMessage(1, { t: 'leave' });
    coordinator.onMessage(2, { t: 'hello', visible: true, focused: true, claim: false });
    await expect(cleared).resolves.toMatchObject({ ok: true, tabId: 2 });
    expect(log).toEqual([[2, 'unload'], [1, 'unload'], [2, 'clear']]);
  });

  it('宠物那一页半天不答话：改记忆就说没成，不去绕过它改；只是读的，还给 Popup 自己读', async () => {
    vi.useFakeTimers();
    try {
      const { router } = rig({ 1: null });
      const cleared = router.command(1, { c: 'clear', petId: 'bookmark' });
      const exported = router.command(1, { c: 'export', petId: 'bookmark' });
      await vi.advanceTimersByTimeAsync(5000);
      await expect(cleared).resolves.toEqual({ ok: false, data: 'timeout', tabId: 1 });
      await expect(exported).resolves.toEqual({ ok: false, data: 'no-runtime', tabId: null });
    } finally {
      vi.useRealTimers();
    }
  });
});
