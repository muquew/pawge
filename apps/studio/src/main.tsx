import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { installLeakGuard, type LeakGuard } from '@pawge/testkit';
import { createStudioRuntime, type StudioRuntime } from './runtime.js';
import { petsFromQuery } from './query.js';
import './ui.css';
import './studio.css';

declare global {
  interface Window {
    /** 端到端用例与手动调试的入口（只在 Studio 中存在） */
    __pawgeStudio?: StudioRuntime & { readonly cspViolations: string[]; readonly ready: Promise<void> };
    /** `?leak=1` 时在一切之前装好的资源泄漏守卫（热切换零泄漏回归用，P4.4） */
    __pawgeLeak?: LeakGuard;
  }
}

function start(): void {
  const root = document.getElementById('root');
  if (!root) return;
  const params = new URLSearchParams(location.search);
  if (params.get('leak') === '1') window.__pawgeLeak = installLeakGuard();
  const runtime = createStudioRuntime();
  const cspViolations: string[] = [];
  document.addEventListener('securitypolicyviolation', (e) => {
    cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`);
  });
  const ready = (async () => {
    await runtime.pawge.mount();
    for (const kind of petsFromQuery(params)) await runtime.addDummy(kind);
  })();
  window.__pawgeStudio = Object.assign(runtime, { cspViolations, ready });
  createRoot(root).render(
    <StrictMode>
      <App runtime={runtime} />
    </StrictMode>,
  );
}

start();
