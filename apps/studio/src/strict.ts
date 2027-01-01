import { installLeakGuard } from '@pawge/testkit';
import { createStudioRuntime } from './runtime.js';
import { petsFromQuery } from './query.js';
import './strict.css';

/**
 * 超严苛 CSP 夹具（strict.html，P4.4）：不挂 React 工作台，只有一页普通内容与宠物（默认书签精灵、变色龙，`?kinds=` 另选），
 * 供端到端用例断言 `img-src 'none'` 等策略下零违规、零外部资源、纯内存绘制。
 */
function start(): void {
  const cspViolations: string[] = [];
  document.addEventListener('securitypolicyviolation', (e) => {
    cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`);
  });
  const params = new URLSearchParams(location.search);
  // 泄漏守卫要在舞台、感知与任何宠物之前装好，才能统计到它们申请的全部资源
  if (params.get('leak') === '1') window.__pawgeLeak = installLeakGuard();
  if (!params.has('kinds')) params.set('kinds', 'bookmark,chameleon');
  const runtime = createStudioRuntime();
  const ready = (async () => {
    await runtime.pawge.mount();
    for (const kind of petsFromQuery(params)) await runtime.addDummy(kind);
  })();
  window.__pawgeStudio = Object.assign(runtime, { cspViolations, ready });
}

start();
