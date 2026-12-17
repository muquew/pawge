import { currentPawge } from '@pawge/sdk';
import { PawgeCompanion } from '@pawge/sdk/vue';
import { createApp, defineComponent, h, ref } from 'vue';
import { wireToggle } from './expose.js';

/** 页面入口：浏览器全局只在这里访问（示例页同样遵守服务端渲染安全规则） */
function start(): void {
  // 只用渲染函数，不需要模板编译器（站点 CSP 不允许 eval）
  const shown = ref(true);
  const App = defineComponent({ setup: () => () => (shown.value ? h(PawgeCompanion, { pets: 'bookmark,chameleon' }) : null) });
  createApp(App).mount('#app');
  const toggle = (): void => {
    shown.value = !shown.value;
  };
  wireToggle(toggle);
  window.__example = { instance: currentPawge, toggle };
}

start();
