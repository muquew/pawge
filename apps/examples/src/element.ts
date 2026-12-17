import { currentPawge } from '@pawge/sdk';
import { definePawgeCompanion } from '@pawge/sdk/element';
import { wireToggle } from './expose.js';

/** 页面入口：浏览器全局只在这里访问（示例页同样遵守服务端渲染安全规则） */
function start(): void {
  definePawgeCompanion();
  const el = document.createElement('pawge-companion');
  el.setAttribute('pets', 'bookmark,chameleon');
  el.setAttribute('locale', 'zh');
  document.getElementById('app')?.append(el);
  const toggle = (): void => {
    if (el.isConnected) el.remove();
    else document.getElementById('app')?.append(el);
  };
  wireToggle(toggle);
  window.__example = { instance: currentPawge, toggle };
}

start();
