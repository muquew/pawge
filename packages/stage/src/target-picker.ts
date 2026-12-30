import type { EntityId, Rect2D } from '@pawge/contracts';

export type TargetCandidate = { readonly id: EntityId; readonly rect: Rect2D; readonly ok: true | { readonly reason: string }; readonly isFixed?: boolean | undefined };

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
  /** 那句话也别盖住的地方（宠物的身子），视口坐标 */
  readonly avoid?: ReadonlyArray<Rect2D> | undefined;
}

/** 那句话离要让开的东西至少这么远 */
const TIP_GAP = 12;
/** 上下两头都有东西挡着时，最多往窗口里面挪到这么高的地方（占窗口高）：再往里就挡在访客眼前了 */
const TIP_REACH = 0.4;

/**
 * 那句话放多高（上沿，视口坐标）：平时在下方（tip 现在的位置）；下方有能选的框、有宠物就挪到上方（upper）；
 * 两头都有，就往窗口里面挪一点，挪到挡路的那样旁边的空处。没有空处，就留在盖得少的那一头，一样多还放下方
 */
export function hintTop(tip: Rect2D, upper: number, windowHeight: number, clear: ReadonlyArray<Rect2D>): number {
  const cost = (y: number): number =>
    clear.reduce((sum, r) => sum + Math.max(0, Math.min(r.x + r.width, tip.x + tip.width) - Math.max(r.x, tip.x)) * Math.max(0, Math.min(r.y + r.height, y + tip.height) - Math.max(r.y, y)), 0);
  const least = cost(upper) < cost(tip.y) ? upper : tip.y;
  if (cost(least) === 0) return least;
  const away = (y: number): number => Math.min(tip.y - y, y - upper);
  const free = clear
    .flatMap((r) => [r.y - TIP_GAP - tip.height, r.y + r.height + TIP_GAP])
    .filter((y) => y > upper && y < tip.y && away(y) < windowHeight * TIP_REACH && cost(y) === 0)
    .sort((a, b) => away(a) - away(b));
  return free[0] ?? least;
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
    // 挑的时候页面仍能滚：框跟着自己那块内容走（固定在窗口上的除外）
    const win = doc.defaultView;
    const from = { x: win?.scrollX ?? 0, y: win?.scrollY ?? 0 };
    const placeOf = (c: TargetCandidate): { readonly x: number; readonly y: number } =>
      c.isFixed === true ? c.rect : { x: c.rect.x + from.x - (win?.scrollX ?? 0), y: c.rect.y + from.y - (win?.scrollY ?? 0) };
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

    candidates.forEach((c) => {
      const b = doc.createElement('div');
      b.className = 'pawge-target';
      b.dataset['ok'] = String(c.ok === true);
      b.style.left = `${String(c.rect.x)}px`;
      b.style.top = `${String(c.rect.y)}px`;
      b.style.width = `${String(c.rect.width)}px`;
      b.style.height = `${String(c.rect.height)}px`;
      if (c.ok !== true) b.title = c.ok.reason;
      boxes.push(b);
      dom.layer.append(b);
    });
    // 按下时什么都不收：手指抬起后浏览器才补发 click，那时拦截层若已撤走，click 就落到底下的链接上，页面跟着跳走。
    // 所以等 click 到了拦截层再算数，整串事件都不漏给网页（划一下仍是滚动，不算选）
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'] as const) {
      dom.layer.addEventListener(type, (e) => {
        // 不让焦点和选区被这一下带走。拦 mousedown，不拦 pointerdown：WebKit（iPhone）拦了 pointerdown 就不再补发 click，点了没反应
        if (type === 'mousedown') e.preventDefault();
        e.stopPropagation();
      }, { signal: ac.signal, passive: type !== 'mousedown' });
    }
    dom.layer.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 按下的地方叠着好几个框：选得中的里面最小的那个。卡片里的标题自己选不了，点它就是点那张卡片
      const hit = candidates.filter((c, i) => {
        const { x, y } = placeOf(c);
        return boxes[i] === e.target || (e.clientX >= x && e.clientX <= x + c.rect.width && e.clientY >= y && e.clientY <= y + c.rect.height);
      });
      const best = hit.filter((c) => c.ok === true).sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
      if (best) finish(best.id);
      else if (hit[0]) current = candidates.indexOf(hit[0]);
      else finish(null); // 点空白处取消
    }, { signal: ac.signal });
    win?.addEventListener('scroll', () => {
      candidates.forEach((c, i) => {
        const b = boxes[i];
        if (b && c.isFixed !== true) b.style.transform = `translate(${String(from.x - win.scrollX)}px, ${String(from.y - win.scrollY)}px)`;
      });
    }, { signal: ac.signal, passive: true });
    dom.layer.setAttribute('data-active', '');

    const tip = dom.hint === undefined ? null : doc.createElement('div');
    if (tip) {
      tip.className = 'pawge-pick-hint';
      tip.id = 'pawge-pick-hint';
      tip.dataset['theme'] = dom.theme ?? 'light';
      tip.textContent = dom.hint ?? '';
      dom.chromeLayer.append(tip);
      // 折成两行时，两行一样长（text-wrap: balance），牌子也收到字那么宽，不留两大截空白
      const words = doc.createRange();
      words.selectNodeContents(tip);
      const wide = tip.getBoundingClientRect();
      const side = parseFloat(win?.getComputedStyle(tip).paddingLeft ?? '');
      if (words.getClientRects().length > 1 && side > 0) tip.style.width = `${String(Math.ceil((words.getBoundingClientRect().width * tip.offsetWidth) / wide.width) + side * 2 + 1)}px`;
      const low = tip.getBoundingClientRect();
      tip.dataset['at'] = 'top';
      const { y: upper } = tip.getBoundingClientRect();
      const layer = dom.chromeLayer.getBoundingClientRect();
      const top = hintTop(low, upper, layer.height, [...candidates.filter((c) => c.ok === true).map((c) => c.rect), ...(dom.avoid ?? [])]);
      if (top === low.y || top !== upper) delete tip.dataset['at'];
      if (top !== low.y && top !== upper) {
        // 双指放大时浮层反着缩回来：层里的 1px 不是视口里的 1px
        tip.style.top = `${String(((top - layer.top) * tip.offsetHeight) / low.height)}px`;
        tip.style.bottom = 'auto';
      }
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
