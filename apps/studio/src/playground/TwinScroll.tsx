import type { JSX } from 'react';

function Column({ id, label }: { readonly id: string; readonly label: string }): JSX.Element {
  return (
    <div className="pg-col" id={id}>
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="pg-card pg-col-card" id={`${id}-card-${String(i)}`}>
          {label} · 卡片 {i + 1}
        </div>
      ))}
    </div>
  );
}

/** 双栏独立 overflow-y: auto 滚动区（蓝图 4.2 嵌套滚动） */
export function TwinScroll(): JSX.Element {
  return (
    <section id="pg-twin" className="pg-section">
      <h2>双栏独立滚动</h2>
      <div className="pg-twin">
        <Column id="pg-col-left" label="左栏" />
        <Column id="pg-col-right" label="右栏" />
      </div>
    </section>
  );
}
