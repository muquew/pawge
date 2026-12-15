import type { JSX } from 'react';

/** 跨域 iframe 拖拽穿越带：同一份构建在相邻端口提供 frame.html，端口不同即不同源 */
function frameSrc(): string {
  const port = Number(location.port || (location.protocol === 'https:' ? 443 : 80));
  const params = new URLSearchParams(location.search);
  const override = params.get('framePort');
  return `${location.protocol}//${location.hostname}:${override ?? String(port + 1)}/frame.html`;
}

export function IframeBand(): JSX.Element {
  return (
    <section id="pg-iframe" className="pg-section">
      <h2>跨域 iframe 穿越带</h2>
      <iframe id="pg-frame" title="跨域子框架" src={frameSrc()} className="pg-frame" />
    </section>
  );
}
