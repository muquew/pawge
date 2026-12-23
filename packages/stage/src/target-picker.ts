import type { EntityId, Rect2D } from '@pawge/contracts';

export type TargetCandidate = { readonly id: EntityId; readonly rect: Rect2D; readonly ok: true | { readonly reason: string } };

export interface TargetPickerDom {
  /** .pawge-target-layer：期间临时 pointer-events: auto 的拦截层（aria-hidden） */
  readonly layer: HTMLElement;
  /** 浮层层：键盘用户的 role="listbox" 放这里（不能放进 aria-hidden 的区域） */
  readonly chromeLayer: HTMLElement;
  /** listbox 选项的可读名称 */
  readonly labelFor: (c: TargetCandidate, index: number) => string;
  /** 下方的一句话：现在该做什么（“点一下想让它演的地方”） */
  readonly hint?: string | undefined;
  readonly theme?: 'light' | 'dark' | undefined;
}

/**
 * 选目标模式（蓝图 5.8，`StageController.pickTarget`）：
 * 拦截层显示候选高亮，点中可选候选即返回其 id；点空白、Esc、超时或中止返回 null。
 * 同时提供 role="listbox" 让键盘与读屏用户用方向键挑选：选到哪个，页面上就亮哪个框；列表自己不画出来，
 * 一串编号对着页面看不出谁是谁。
 */
export function pickTarget(dom: TargetPickerDom, candidates: ReadonlyArray<TargetCandidate>, opts: { readonly timeoutMs: number; readonly signal: AbortSignal }): Promise<EntityId | null> {
  if (opts.signal.aborted || candidates.length === 0) return Promise.resolve(null);
  const doc = dom.layer.ownerDocument;
  return new Promise<EntityId | null>((resolve) => {
    const ac = new AbortController();
    const boxes: HTMLElement[] = [];
    const restore = doc.activeElement;
    let current = candidates.findIndex((c) => c.ok === true);

    const finish = (id: EntityId | null): void => {
      if (ac.signal.aborted) return;
      ac.abort();
      clearTimeout(timer);
      for (const b of boxes) b.remove();
      listbox.remove();
      tip?.remove();
      dom.layer.removeAttribute('data-active');
      if (restore instanceof HTMLElement && restore.isConnected) restore.focus({ preventScroll: true });
      resolve(id);
    };

    const timer = setTimeout(() => {
      finish(null);
    }, opts.timeoutMs);
    opts.signal.addEventListener('abort', () => {
      finish(null);
    }, { signal: ac.signal });

    candidates.forEach((c, i) => {
      const b = doc.createElement('div');
      b.className = 'pawge-target';
      b.dataset['ok'] = String(c.ok === true);
      b.style.left = `${String(c.rect.x)}px`;
      b.style.top = `${String(c.rect.y)}px`;
      b.style.width = `${String(c.rect.width)}px`;
      b.style.height = `${String(c.rect.height)}px`;
      if (c.ok !== true) b.title = c.ok.reason;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (c.ok === true) finish(c.id);
        else current = i;
      }, { signal: ac.signal });
      boxes.push(b);
      dom.layer.append(b);
    });
    // 点空白处取消
    dom.layer.addEventListener('pointerdown', (e) => {
      if (e.target === dom.layer) {
        e.preventDefault();
        finish(null);
      }
    }, { signal: ac.signal });
    dom.layer.setAttribute('data-active', '');

    const tip = dom.hint === undefined ? null : doc.createElement('div');
    if (tip) {
      tip.className = 'pawge-pick-hint';
      tip.id = 'pawge-pick-hint';
      tip.dataset['theme'] = dom.theme ?? 'light';
      tip.textContent = dom.hint ?? '';
      dom.chromeLayer.append(tip);
    }

    const listbox = doc.createElement('div');
    listbox.className = 'pawge-listbox';
    listbox.setAttribute('role', 'listbox');
    listbox.tabIndex = 0;
    if (tip) listbox.setAttribute('aria-labelledby', tip.id);
    const options = candidates.map((c, i) => {
      const o = doc.createElement('div');
      o.className = 'pawge-option';
      o.setAttribute('role', 'option');
      o.id = `pawge-option-${String(i)}`;
      o.textContent = dom.labelFor(c, i);
      if (c.ok !== true) {
        o.setAttribute('aria-disabled', 'true');
        o.setAttribute('aria-description', c.ok.reason);
      }
      o.addEventListener('click', () => {
        if (c.ok === true) finish(c.id);
      }, { signal: ac.signal });
      listbox.append(o);
      return o;
    });
    // 用上了方向键才亮“当前”那一框：拿鼠标、手指点的人不需要一个先亮着的
    let keyed = false;
    const sync = (): void => {
      options.forEach((o, i) => {
        o.setAttribute('aria-selected', String(i === current));
      });
      boxes.forEach((b, i) => {
        b.toggleAttribute('data-current', keyed && i === current);
      });
      if (current >= 0) listbox.setAttribute('aria-activedescendant', `pawge-option-${String(current)}`);
    };
    listbox.addEventListener('keydown', (e) => {
      const n = candidates.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') current = (current + 1) % n;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') current = (current - 1 + n) % n;
      else if (e.key === 'Enter' || e.key === ' ') {
        const c = candidates[current];
        if (c?.ok === true) finish(c.id);
      } else if (e.key === 'Escape') finish(null);
      else return;
      e.preventDefault();
      e.stopPropagation();
      keyed = true;
      sync();
    }, { signal: ac.signal });
    dom.chromeLayer.append(listbox);
    sync();
    listbox.focus({ preventScroll: true });
  });
}
