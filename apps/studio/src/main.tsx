import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { createStudioRuntime, type StudioRuntime } from './runtime.js';
import './studio.css';

declare global {
  interface Window {
    /** 端到端用例与手动调试的入口（只在 Studio 中存在） */
    __pawgeStudio?: StudioRuntime & { readonly cspViolations: string[]; readonly ready: Promise<void> };
  }
}

function start(): void {
  const root = document.getElementById('root');
  if (!root) return;
  const runtime = createStudioRuntime();
  const cspViolations: string[] = [];
  document.addEventListener('securitypolicyviolation', (e) => {
    cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`);
  });
  const params = new URLSearchParams(location.search);
  const petCount = Number(params.get('pets') ?? '1');
  const ready = (async () => {
    await runtime.pawge.mount();
    const kindParam = params.get('kind');
    const kind = kindParam === 'kit' || kindParam === 'bookmark' || kindParam === 'chameleon' ? kindParam : 'gray';
    for (let i = 0; i < petCount; i++) await runtime.addDummy(kind);
  })();
  window.__pawgeStudio = Object.assign(runtime, { cspViolations, ready });
  createRoot(root).render(
    <StrictMode>
      <App runtime={runtime} />
    </StrictMode>,
  );
}

start();
