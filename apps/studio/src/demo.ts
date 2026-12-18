import { createStudioRuntime } from './runtime.js';
import { petsFromQuery } from './query.js';
import './demo.css';

/**
 * 门面演示页（demo.html）：一篇普通博客文章，挂书签精灵与像素变色龙。
 * scripts/record-demo.mjs 经 window.__pawgeStudio 点播技能并录屏，生成 README 的演示动图。
 */
function start(): void {
  const params = new URLSearchParams(location.search);
  if (!params.has('kinds')) params.set('kinds', 'bookmark,chameleon');
  const runtime = createStudioRuntime();
  const ready = (async () => {
    await runtime.pawge.mount();
    for (const kind of petsFromQuery(params)) await runtime.addDummy(kind);
  })();
  window.__pawgeStudio = Object.assign(runtime, { cspViolations: [] as string[], ready });
}

start();
