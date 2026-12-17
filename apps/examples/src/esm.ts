import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';
import { wireToggle } from './expose.js';

/** 页面入口：浏览器全局只在这里访问（示例页同样遵守服务端渲染安全规则） */
function start(): void {
  // ESM 入口：站长自己持有实例，自己决定 mount / unmount 的时机
  const pawge = createPawge({ pets: [OFFICIAL_PETS['bookmark'], OFFICIAL_PETS['chameleon']].filter((p) => p !== undefined) });
  void pawge.mount();
  const toggle = wireToggle((mounted) => void (mounted ? pawge.mount() : pawge.unmount()));
  window.__example = { instance: () => pawge, toggle };
}

start();
