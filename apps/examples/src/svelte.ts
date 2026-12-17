import { currentPawge } from '@pawge/sdk';
import { mount } from 'svelte';
import App from './App.svelte';
import { wireToggle } from './expose.js';

/** 页面入口：浏览器全局只在这里访问（示例页同样遵守服务端渲染安全规则） */
function start(): void {
  const target = document.getElementById('app');
  if (target) {
    const app = mount(App, { target }) as { toggle(): void };
    const toggle = (): void => app.toggle();
    wireToggle(toggle);
    window.__example = { instance: currentPawge, toggle };
  }
}

start();
