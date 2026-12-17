import type { PawgeInstance } from '@pawge/contracts';
import './page.css';

/** 端到端冒烟的探针：当前实例与“卸载 / 重新挂载组件”开关 */
export interface ExampleProbe {
  instance(): PawgeInstance | null;
  toggle?(): void;
}

declare global {
  interface Window {
    __example?: ExampleProbe;
  }
}

/** 页面上的开关按钮与状态文字；mounted 为 false 时组件已卸载 */
export function wireToggle(onToggle: (mounted: boolean) => void): () => void {
  let mounted = true;
  const state = document.getElementById('state');
  const flip = (): void => {
    mounted = !mounted;
    if (state) state.textContent = mounted ? '挂载中' : '已卸载';
    onToggle(mounted);
  };
  document.getElementById('toggle')?.addEventListener('click', flip);
  return flip;
}
