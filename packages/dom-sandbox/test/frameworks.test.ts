import { diffDomSnapshots, takeDomSnapshot } from '@pawge/testkit';
import { createElement, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, defineComponent, h, onMounted, onUnmounted, ref, type App } from 'vue';
import type { RollbackReason } from '@pawge/contracts';
import { cleanup, fixture, flushObservers, rig, sleep, type Rig } from './helpers.js';

/**
 * 框架免疫（实施计划 P2.1 验收）：React 19 / Vue 3 组件每秒 20 次同步重渲染期间签发并持有租约，
 * 框架零报错；租约以 host-mutation 让位；卸载后宿主 DOM 与签发前恒等。
 */

const HEADING = 'font: 700 24px/1.3 serif; margin: 12px; background: #fff';
const CARD = 'display:inline-block;width:180px;padding:6px;margin:8px;background:#eef;border:1px solid #99c;border-radius:6px';

function captureErrors(): { errors: string[]; restore: () => void } {
  const errors: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  };
  const onError = (e: ErrorEvent): void => {
    errors.push(`error: ${e.message}`);
  };
  const onRejection = (e: PromiseRejectionEvent): void => {
    errors.push(`rejection: ${String(e.reason)}`);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return {
    errors,
    restore: () => {
      console.error = origError;
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    },
  };
}

/** 反复在三个元素上签发三种租约，记录撤销原因 */
async function hammer(r: Rig, targets: () => { heading: Element; card: Element; badge: Element } | null, rounds: number): Promise<RollbackReason[]> {
  const reasons: RollbackReason[] = [];
  for (let i = 0; i < rounds; i++) {
    const t = targets();
    if (!t) break;
    const s = r.open('a');
    const glyph = s.liftGlyph(r.id(t.heading));
    const comp = s.composite(r.id(t.card), { maxDurationMs: 2000 });
    const region = s.liftRegion(r.id(t.badge), { maxDurationMs: 2000 });
    for (const l of [glyph, comp, region]) l?.onRevoked((x) => reasons.push(x));
    for (let f = 0; f < 6; f++) {
      comp?.set({ translate: `0px ${String(f)}px` });
      await sleep(16);
    }
    s.close();
  }
  return reasons;
}

describe('框架免疫：React 19 / Vue 3 每秒 20 次同步重渲染', () => {
  let r: Rig;
  let reactRoot: Root | null = null;
  let vueApp: App | null = null;
  afterEach(() => {
    reactRoot?.unmount();
    reactRoot = null;
    vueApp?.unmount();
    vueApp = null;
    cleanup();
  });

  it('React 19：租约以 host-mutation 让位、零框架报错、卸载后零残留', async () => {
    const host = fixture('<div id="react-root"></div>');
    const mount = host.firstElementChild as HTMLElement;
    const cap = captureErrors();
    try {
      function Ticker(): ReturnType<typeof createElement> {
        const [n, setN] = useState(0);
        useEffect(() => {
          const t = setInterval(() => flushSync(() => setN((v) => v + 1)), 50);
          return () => clearInterval(t);
        }, []);
        return createElement('section', null,
          createElement('h1', { id: 'rh', style: { font: '700 24px/1.3 serif', margin: 12, background: '#fff' } }, `Headline ${String(n)}`),
          createElement('div', { id: 'rc', style: { display: 'inline-block', width: 180, padding: 6, margin: 8, background: '#eef' } }, `Card ${String(n % 3)}`),
          createElement('span', { id: 'rb', style: { display: 'inline-block', padding: '2px 8px', borderRadius: 10, background: 'rgb(30,120,220)', color: '#fff' } }, String(n)));
      }
      reactRoot = createRoot(mount);
      flushSync(() => reactRoot?.render(createElement(Ticker)));
      r = rig();
      const reasons = await hammer(r, () => {
        const heading = document.getElementById('rh');
        const card = document.getElementById('rc');
        const badge = document.getElementById('rb');
        return heading && card && badge ? { heading, card, badge } : null;
      }, 10);
      expect(reasons.length).toBeGreaterThan(0);
      expect(reasons.filter((x) => x === 'host-mutation').length).toBeGreaterThan(0);
      expect(reasons.every((x) => x === 'host-mutation' || x === 'completed')).toBe(true);
      reactRoot.unmount();
      reactRoot = null;
      await flushObservers();
      expect(r.sandbox.activeLeaseCount).toBe(0);
      expect(r.sandbox.selfCheck()).toEqual([]);
      expect(cap.errors).toEqual([]);
    } finally {
      cap.restore();
    }
  });

  it('Vue 3：租约以 host-mutation 让位、零框架报错；停止重渲染后签发、释放，domSnapshot 恒等', async () => {
    fixture('<div id="vue-root"></div>');
    const cap = captureErrors();
    try {
      const running = ref(true);
      const Ticker = defineComponent({
        setup() {
          const n = ref(0);
          let t: ReturnType<typeof setInterval> | null = null;
          onMounted(() => {
            t = setInterval(() => {
              if (running.value) n.value++;
            }, 50);
          });
          onUnmounted(() => {
            if (t !== null) clearInterval(t);
          });
          return () => h('section', [
            h('h1', { id: 'vh', style: HEADING }, `Headline ${String(n.value)}`),
            h('div', { id: 'vc', style: CARD }, `Card ${String(n.value % 3)}`),
            h('span', { id: 'vb', style: 'display:inline-block;padding:2px 8px;border-radius:10px;background:rgb(30,120,220);color:#fff' }, String(n.value)),
          ]);
        },
      });
      vueApp = createApp(Ticker);
      vueApp.config.errorHandler = (err) => cap.errors.push(`vue: ${String(err)}`);
      vueApp.config.warnHandler = (msg) => cap.errors.push(`vue-warn: ${msg}`);
      vueApp.mount('#vue-root');
      r = rig();
      const targets = (): { heading: Element; card: Element; badge: Element } | null => {
        const heading = document.getElementById('vh');
        const card = document.getElementById('vc');
        const badge = document.getElementById('vb');
        return heading && card && badge ? { heading, card, badge } : null;
      };
      const reasons = await hammer(r, targets, 10);
      expect(reasons.filter((x) => x === 'host-mutation').length).toBeGreaterThan(0);
      running.value = false;
      await sleep(120);
      const before = takeDomSnapshot();
      const quiet = await hammer(r, targets, 2);
      expect(quiet.every((x) => x === 'completed')).toBe(true);
      await flushObservers();
      expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
      expect(cap.errors).toEqual([]);
    } finally {
      cap.restore();
    }
  });
});
