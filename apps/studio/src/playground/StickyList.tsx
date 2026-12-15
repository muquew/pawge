import type { JSX } from 'react';

const GROUPS = ['A 组', 'B 组', 'C 组'];

export function StickyList(): JSX.Element {
  return (
    <section id="pg-sticky" className="pg-section">
      <h2>sticky 分组</h2>
      {GROUPS.map((g, gi) => (
        <div key={g} className="pg-sticky-group">
          <h3 className="pg-sticky-head" id={`pg-sticky-head-${String(gi)}`}>
            {g}
          </h3>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="pg-row">
              {g} · 第 {i + 1} 行
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
