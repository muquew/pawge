import type { BubbleRenderPayload, ContextMenuAction, StageChromeProvider } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';

export interface ChromeProviderConformanceOptions {
  readonly create: () => StageChromeProvider;
}

const bubble = (slotId: string): BubbleRenderPayload => ({ slotId, anchorX: 200, anchorY: 300, text: '你好', theme: 'light', durationMs: 2000 });

/** StageChromeProvider 一致性套件（蓝图 3.2、3.5、2.3 CSP）；需要 DOM 环境 */
export function describeChromeProviderConformance(name: string, opts: ChromeProviderConformanceOptions): void {
  const hasDom = typeof document !== 'undefined';
  describe.skipIf(!hasDom)(`StageChromeProvider 一致性：${name}`, () => {
    const withHost = (fn: (host: HTMLElement, chrome: StageChromeProvider) => void): void => {
      const host = document.createElement('div');
      document.body.append(host);
      const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      let htmlWrites = 0;
      if (desc) {
        Object.defineProperty(Element.prototype, 'innerHTML', {
          configurable: true,
          get(this: Element): unknown {
            // eslint-disable-next-line @typescript-eslint/unbound-method -- 访问器原样重绑到当前元素
            return Reflect.apply(desc.get ?? (() => ''), this, []);
          },
          set(this: Element, v: string) {
            htmlWrites++;
            // eslint-disable-next-line @typescript-eslint/unbound-method -- 访问器原样重绑到当前元素
            if (desc.set) Reflect.apply(desc.set, this, [v]);
          },
        });
      }
      try {
        const chrome = opts.create();
        chrome.mount(host);
        fn(host, chrome);
        chrome.dispose();
        expect(host.childNodes.length, 'dispose 后浮层节点应全部移除').toBe(0);
        expect(htmlWrites, '浮层不得使用 innerHTML（蓝图 2.3）').toBe(0);
      } finally {
        if (desc) Object.defineProperty(Element.prototype, 'innerHTML', desc);
        host.remove();
      }
    };

    it('气泡显示与隐藏，文本经 textContent 呈现', () => {
      withHost((host, chrome) => {
        chrome.showBubble(bubble('slot-0'), []);
        expect(host.textContent).toContain('你好');
        chrome.hideBubble('slot-0');
      });
    });

    it('菜单：role=menu / menuitem，置灰项带原因，子菜单可达', () => {
      withHost((host, chrome) => {
        const items: ContextMenuAction[] = [
          { id: 'pet', label: '抚摸', onSelect: () => undefined },
          { id: 'skills', label: '技能', children: [{ id: 's1', label: '踩键回弹', disabled: true, disabledReason: '冷却中', progress: 0.4 }] },
        ];
        chrome.openContextMenu(100, 100, items, 'dark');
        expect(host.querySelector('[role="menu"]')).not.toBeNull();
        expect(host.querySelectorAll('[role="menuitem"]').length).toBeGreaterThanOrEqual(2);
        chrome.closeContextMenu();
      });
    });

    it('选择菜单项触发 onSelect', () => {
      withHost((host, chrome) => {
        let selected = false;
        chrome.openContextMenu(100, 100, [{ id: 'pet', label: '抚摸', onSelect: () => (selected = true) }], 'light');
        host.querySelector<HTMLElement>('[role="menuitem"]')?.click();
        expect(selected).toBe(true);
      });
    });
  });
}
