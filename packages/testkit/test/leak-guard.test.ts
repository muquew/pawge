import { describe, expect, it } from 'vitest';
import { diffDomSnapshots, installLeakGuard, takeDomSnapshot } from '../src/index.js';

describe('leakGuard', () => {
  it('统计未移除的监听、定时器与观察器，释放后归零', () => {
    const guard = installLeakGuard();
    try {
      const onResize = (): void => undefined;
      window.addEventListener('resize', onResize);
      const t = setTimeout(() => undefined, 10_000);
      const mo = new MutationObserver(() => undefined);
      mo.observe(document.body, { childList: true });
      expect(guard.outstanding()).toMatchObject({ listener: 1, timeout: 1, mutationObserver: 1 });
      expect(guard.listeners().join()).toContain('resize');
      window.removeEventListener('resize', onResize);
      clearTimeout(t);
      mo.disconnect();
      expect(guard.outstanding()).toEqual({});
    } finally {
      guard.restore();
    }
  });

  it('AbortSignal 与 once 自动移除的监听不算泄漏', () => {
    const guard = installLeakGuard();
    try {
      const ac = new AbortController();
      window.addEventListener('scroll', () => undefined, { signal: ac.signal });
      window.addEventListener('blur', () => undefined, { once: true });
      ac.abort();
      window.dispatchEvent(new Event('blur'));
      expect(guard.outstanding()).toEqual({});
    } finally {
      guard.restore();
    }
  });
});

describe('domSnapshot', () => {
  it('任何属性、内联样式或节点变化都会被发现，复原后恒等', () => {
    document.body.replaceChildren();
    const p = document.createElement('p');
    p.append('原文');
    document.body.append(p);
    const before = takeDomSnapshot();
    p.style.transform = 'translateY(2px)';
    expect(diffDomSnapshots(before, takeDomSnapshot()).length).toBeGreaterThan(0);
    p.removeAttribute('style');
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
    p.append('!');
    expect(diffDomSnapshots(before, takeDomSnapshot()).length).toBeGreaterThan(0);
  });

  it('跳过 Pawge 自己的舞台', () => {
    document.body.replaceChildren();
    const before = takeDomSnapshot();
    document.body.append(document.createElement('pawge-stage-host'));
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
  });
});
