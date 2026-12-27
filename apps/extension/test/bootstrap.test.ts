import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RoamingHandoffBundle } from '@pawge/contracts';
import { fakeStorageArea } from './fakes.js';

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20));
const slot = { petId: 'bookmark', enterEdge: 'left', yRatio: 0.5, vxSign: 1 } as const;
const bundle: RoamingHandoffBundle = { emittedAt: 1, slots: [slot] };

/** 引导脚本一加载就启动：装好替身 API 再引入它，运行时是一段要等放行才加载完的小模块 */
const g = globalThis as unknown as { chrome: unknown; pawgeGate: Promise<void>; pawgeCalls: unknown[] };
const sent: unknown[] = [];
let deliver: (msg: unknown) => void = () => undefined;
let open: () => void = () => undefined;
let drop: () => void = () => undefined;
const calls = (): unknown[] => g.pawgeCalls.splice(0).map((c) => (c as unknown[])[0]);

beforeAll(async () => {
  g.pawgeCalls = [];
  g.pawgeGate = new Promise((r) => {
    open = r;
  });
  const runtime = `await globalThis.pawgeGate;
    const say = (...x) => { globalThis.pawgeCalls.push(x); };
    export const createRuntime = () => ({
      mounted: true, primary: false,
      grant: async (b) => say('grant', b), revoke: () => say('revoke'), stop: async () => say('stop'), apply: async () => {},
      transferOut: async (edge) => { say('out', edge); return null; },
      status: () => ({ mounted: true, primary: true, onScreen: false, hiddenBy: null, muted: true, domEffects: 'full', slots: [] }),
      command: async (c) => ({ ok: true, data: c.c }),
    });`;
  const none = { addListener: () => undefined, removeListener: () => undefined };
  g.chrome = {
    runtime: {
      id: 'x',
      getURL: () => `data:text/javascript,${encodeURIComponent(runtime)}`,
      connect: () => ({
        name: 'pawge', onDisconnect: { addListener: (cb: () => void) => { drop = cb; } }, disconnect: () => undefined,
        onMessage: { addListener: (cb: (m: unknown) => void) => { deliver = cb; } },
        postMessage: (m: unknown) => sent.push(m),
      }),
    },
    storage: { local: fakeStorageArea(), onChanged: none },
  };
  await import('../src/content/bootstrap.js');
  await settle();
  deliver({ t: 'welcome', sessionOff: [] });
});

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'chrome');
});

describe('引导脚本：运行时还在加载，主权就又走了', () => {
  it('随它来的交接包原样转交出去、换到对面那边进，加载好以后不再把宠物放出来', async () => {
    deliver({ t: 'grant', bundle });
    deliver({ t: 'transfer-out', id: 7, edge: 'left' });
    deliver({ t: 'revoke' });
    await settle();
    expect(sent.at(-1)).toEqual({ t: 'out-done', id: 7, bundle: { emittedAt: 1, slots: [{ ...slot, enterEdge: 'right', vxSign: -1 }] } });
    open();
    await settle();
    expect(g.pawgeCalls).toEqual([]);
  });

  it('再给回来就照常：只放一次，用最后那一次的交接包', async () => {
    deliver({ t: 'grant', bundle: null });
    deliver({ t: 'revoke' });
    deliver({ t: 'grant', bundle });
    await settle();
    expect(g.pawgeCalls.filter((c) => (c as unknown[])[0] === 'grant')).toEqual([['grant', bundle]]);
    deliver({ t: 'transfer-out', id: 8, edge: 'right' });
    await settle();
    expect(g.pawgeCalls.at(-1)).toEqual(['out', 'right']);
  });

  it('从往返缓存里回来、后台断开了而宠物不在这一页：停着的旧记忆不写回，直接卸掉，再重新报到', async () => {
    calls();
    const hellos = (): number => sent.filter((m) => (m as { t: string }).t === 'hello').length;
    window.dispatchEvent(new Event('pagehide'));
    const before = hellos();
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await settle();
    expect(calls()).toEqual(['revoke', 'stop']);
    deliver({ t: 'welcome', sessionOff: [] });
    expect(hellos()).toBe(before + 1);
    expect(sent.at(-1)).toMatchObject({ t: 'hello', claim: false });
    drop();
    expect(calls()).toEqual(['revoke', 'stop']);
    await new Promise((r) => setTimeout(r, 150));
    deliver({ t: 'welcome', sessionOff: [] });
  });

  it('没藏起来、但是还在画面外面：状态照实说', async () => {
    deliver({ t: 'cmd', id: 3, cmd: { c: 'status' } });
    await settle();
    expect(sent.at(-1)).toMatchObject({ t: 'reply', id: 3, ok: true, data: { state: 'offscreen' } });
  });
});
