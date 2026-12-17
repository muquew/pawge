import type { PawgeInstance } from '@pawge/contracts';
import { currentPawge } from '@pawge/sdk';
import { PawgeCompanion } from '@pawge/sdk/react';
import { createElement, StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { wireToggle } from './expose.js';

/** 页面入口：浏览器全局只在这里访问（示例页同样遵守服务端渲染安全规则） */
function start(): void {
  // StrictMode 开发模式会“挂载 → 卸载 → 再挂载”：页面上仍只有一个舞台
  function App(props: { readonly onReady: (p: PawgeInstance) => void }): ReturnType<typeof createElement> | null {
    const [shown, setShown] = useState(true);
    window.__example = { instance: currentPawge, toggle: () => setShown((s) => !s) };
    return shown ? createElement(PawgeCompanion, { pets: 'bookmark,chameleon', onReady: props.onReady }) : null;
  }

  const root = document.getElementById('app');
  if (root) {
    createRoot(root).render(createElement(StrictMode, null, createElement(App, { onReady: () => undefined })));
    wireToggle(() => window.__example?.toggle?.());
  }
}

start();
