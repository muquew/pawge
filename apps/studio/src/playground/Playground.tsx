import type { JSX } from 'react';
import { ChaosZone } from './ChaosZone.js';
import { IframeBand } from './IframeBand.js';
import { Modals } from './Modals.js';
import { RerenderZone } from './RerenderZone.js';
import { SensitiveForm } from './SensitiveForm.js';
import { ShadowCards } from './ShadowCards.js';
import { StickyList } from './StickyList.js';
import { TwinScroll } from './TwinScroll.js';
import { VideoBox } from './VideoBox.js';

/**
 * 复杂拓扑全真试验场（蓝图 9.2 第 1 条）：吸顶栏、sticky 分组、双栏独立滚动、Open Shadow、跨域 iframe、
 * 客服球、敏感框、原生与自定义弹窗、播放中视频、React 高频重渲染区。每块都带稳定 id，供端到端用例定位。
 */
export function Playground({ rerender }: { readonly rerender: boolean }): JSX.Element {
  return (
    <div className="pg">
      <header className="pg-topbar" id="pg-topbar">
        <span className="pg-logo">Pawge 试验场</span>
        <nav>
          <a href="#pg-article">文章</a>
          <a href="#pg-sticky">分组</a>
          <a href="#pg-twin">双栏</a>
          <a href="#pg-forms">表单</a>
        </nav>
      </header>
      <main id="pg-main">
        <article id="pg-article" className="pg-article">
          <h1 id="pg-title">一只宠物能在哪里站稳？</h1>
          <p className="pg-card" id="pg-card-1">
            试验场把现代网页里最难缠的拓扑放在同一页：吸顶栏、分组粘性标题、互不相干的两条滚动轨道、Shadow DOM 组件、跨域子框架、悬浮客服球、敏感输入、两类弹窗和播放中的视频。
          </p>
          <p className="pg-card" id="pg-card-2">
            感知层只读几何与计算样式，从不读文字内容；宠物看到的是平台、墙、遮挡体和必须远离的区域。
          </p>
          <pre className="pg-code" id="pg-code">{'const pawge = createPawgeWith(modules, { pets: [dummyBox] });\nawait pawge.mount();'}</pre>
        </article>
        <StickyList />
        <TwinScroll />
        <ShadowCards />
        <IframeBand />
        <SensitiveForm />
        <Modals />
        <VideoBox />
        <RerenderZone running={rerender} />
        <ChaosZone running={rerender} />
        <footer className="pg-footer">页脚：地面以下没有平台。</footer>
      </main>
      <button type="button" className="pg-chatball" id="pg-chatball" aria-label="客服">
        💬
      </button>
    </div>
  );
}
