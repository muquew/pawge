import type { JSX } from 'react';
import { useEffect, useRef } from 'react';

const SHADOW_CSS = `.wrap { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.card { background: #fff; border: 1px solid #c9d3e6; border-radius: 10px; padding: 16px; min-height: 60px; }`;

/** Open Shadow DOM 组件（蓝图 4.2）：样式经 adoptedStyleSheets 注入，严格 CSP 下同样可用 */
export function ShadowCards(): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || el.shadowRoot) return;
    const root = el.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(SHADOW_CSS);
    root.adoptedStyleSheets = [sheet];
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    for (let i = 0; i < 3; i++) {
      const card = document.createElement('div');
      card.className = 'card';
      card.id = `shadow-card-${String(i)}`;
      card.append(document.createTextNode(`Shadow 卡片 ${String(i + 1)}`));
      wrap.append(card);
    }
    root.append(wrap);
  }, []);
  return (
    <section id="pg-shadow" className="pg-section">
      <h2>Open Shadow DOM 组件</h2>
      <div ref={host} id="pg-shadow-host" />
    </section>
  );
}
