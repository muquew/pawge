import type { StageChromeProvider } from '@pawge/contracts';
import { describeChromeProviderConformance } from '../../src/index.js';

/** 违规：用 innerHTML 渲染，dispose 不清理 */
const create = (): StageChromeProvider => {
  let host: HTMLElement | null = null;
  return {
    mount(h) {
      host = h;
    },
    showBubble(p) {
      // eslint-disable-next-line pawge/no-unsafe-html -- 故意违规的夹具
      if (host) host.innerHTML = `<div>${p.text}</div>`;
    },
    hideBubble: () => undefined,
    openContextMenu: () => undefined,
    closeContextMenu: () => undefined,
    dispose: () => undefined,
  };
};
describeChromeProviderConformance('bad', { create });
