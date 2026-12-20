import type { JSX } from 'react';
import logoUrl from '../assets/pawge-logo.svg';

/**
 * 普通文章页（`?page=article`）：没有试验场的刁钻拓扑，只是一篇随笔——标题、两张卡片、便签、按钮。
 * 用来看宠物在一张寻常网页上的样子，也是 README 里 Studio 截图的底页。
 */
export function ArticlePage(): JSX.Element {
  return (
    <div className="pg ar">
      <header className="pg-topbar" id="pg-topbar">
        <span className="pg-logo">
          <img src={logoUrl} alt="" width={26} height={26} />
          Pawge <span>示例文章</span>
        </span>
        <nav>
          <a href="#ar-title">随笔</a>
          <a href="#ar-cards">书签</a>
          <a href="#ar-end">读完</a>
        </nav>
      </header>
      <main id="pg-main" className="ar-main">
        <article className="ar-article">
          <p className="ar-kicker">随笔 · 三分钟读完</p>
          <h1 id="ar-title">一页书的一生</h1>
          <p className="ar-byline">2026 年 6 月 · 夹在第 42 页</p>
          <p className="ar-lead">
            每一本被翻开的书里，都夹着一点没读完的时间。书签记得你停在哪里，也记得你在哪一句上多看了一眼。它不催你，只是安静地等你回来。
          </p>
          <div className="ar-cards" id="ar-cards">
            <section className="ar-card">
              <h2>纸张会记住折痕</h2>
              <p>折过的角即使抚平，也会留下一道浅浅的线。</p>
            </section>
            <section className="ar-card">
              <h2>书签守着那一行</h2>
              <p>合上书之前，它替你记住读到了哪里。</p>
            </section>
          </div>
          <p className="ar-body">
            后来书签学会了走路。它沿着标题散步，在按钮上蹦一下，读到段落的末尾就盖一个小小的“已读”章。等你回来，页面还是原来的样子。
          </p>
          <div className="ar-end" id="ar-end">
            <p className="ar-note">记得把这页读完。</p>
            <div className="ar-actions">
              <button type="button" className="primary">收藏</button>
              <button type="button">分享</button>
            </div>
          </div>
        </article>
      </main>
    </div>
  );
}
