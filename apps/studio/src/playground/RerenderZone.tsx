import type { JSX } from 'react';
import { useEffect, useState } from 'react';

/** React 高频同步重渲染压测区（蓝图 9.2 第 1、5 条）：每秒 20 次整块重渲染 */
export function RerenderZone({ running }: { readonly running: boolean }): JSX.Element {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 50);
    return () => window.clearInterval(id);
  }, [running]);
  return (
    <section id="pg-rerender" className="pg-section">
      <h2>React 高频重渲染区</h2>
      <div className="pg-rerender-grid" data-studio-volatile="">
        {Array.from({ length: 6 }, (_, i) => (
          <h4 key={`${String(i)}-${String(tick % 2)}`} className="pg-card pg-rerender-item" id={`pg-rerender-${String(i)}`}>
            第 {i + 1} 项 · 渲染 {tick}
          </h4>
        ))}
      </div>
    </section>
  );
}
