import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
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

/**
 * 等 Studio 自己的界面字体（字标、面板标题用的 Bricolage）到位再请宠物上台。网络字体晚到时浏览器要整页重算样式、
 * 重新排版（WebKit 上连同解码十几毫秒）；这次重排若落在感知的第一片扫描里，就会被算进扫描耗时。
 * 最多等 1.5 秒：字体加载失败或很慢就用系统字体，不挡启动。
 */
async function uiFontsReady(): Promise<void> {
  const fonts = (document as Partial<Pick<Document, 'fonts'>>).fonts;
  if (fonts) {
    await Promise.race([fonts.load('700 16px "Bricolage Grotesque"').catch(() => []), new Promise((r) => setTimeout(r, 1500))]);
  }
  // 再等一帧，让字体到位后的那次重排在浏览器自己的渲染时机完成
  await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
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
    await uiFontsReady();
    await runtime.pawge.mount();
    for (const kind of petsFromQuery(params)) await runtime.addDummy(kind);
  })();
  window.__pawgeStudio = Object.assign(runtime, { cspViolations, ready });
  // 界面当场画好再往下走：侧面板占了位置，试验场就不会在宠物到了以后才往左让
  flushSync(() => {
    createRoot(root).render(
      <StrictMode>
        <App runtime={runtime} />
      </StrictMode>,
    );
  });
}

start();
