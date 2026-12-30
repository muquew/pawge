import type { JSX } from 'react';
import { useEffect, useState } from 'react';

/**
 * 混沌区（蓝图 9.2 第 5 条）：被抠字的标题所在组件每秒 20 次重渲染；标题本身输出不变（React 不触碰它的 DOM），
 * 旁边的计数每次都变，验证沙箱在高频重渲染下不与框架冲突。计数画着框，正好在标题底下：变色龙站在上面够得着标题里的字
 * （上面那几张卡片每秒重建 20 次，过一阵就认不出来，站不了）。另有一枚可踩的按钮（effectOffset 验收用）。
 */
export function ChaosZone({ running }: { readonly running: boolean }): JSX.Element {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 50);
    return () => window.clearInterval(id);
  }, [running]);
  return (
    <section id="pg-chaos" className="pg-section pg-chaos-zone">
      <h2 id="pg-chaos-title" className="pg-chaos-title">
        Pawge plucks letters from this title
      </h2>
      <p className="pg-chaos-count">
        重渲染计数：<span id="pg-chaos-tick" data-studio-volatile="">{tick}</span>
      </p>
      <div className="pg-press-row">
        <button type="button" id="pg-press" className="pg-press">
          踩我
        </button>
      </div>
    </section>
  );
}
