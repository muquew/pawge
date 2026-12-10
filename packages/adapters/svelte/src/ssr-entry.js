import { mount } from '@pawge/pawge';

/**
 * Svelte 无打包器 Node SSR 导入兜底入口（确保无 DOM 环境直接 import 不抛错）
 * 实际 Svelte / SvelteKit 构建通过 package.json 的 "svelte" 条件走 src/PawgePet.svelte
 */
export function PawgePet() {
  void mount;
  return { html: '', css: { code: '', map: null }, head: '' };
}

export default PawgePet;
