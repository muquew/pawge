import type { StageViewportInfo } from '@pawge/contracts';

function same(a: StageViewportInfo, b: StageViewportInfo): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.dpr === b.dpr &&
    a.pinchScale === b.pinchScale &&
    a.reducedMotion === b.reducedMotion &&
    a.touch === b.touch &&
    a.pageVisible === b.pageVisible &&
    a.visible.x === b.visible.x &&
    a.visible.y === b.visible.y &&
    a.visible.width === b.visible.width &&
    a.visible.height === b.visible.height
  );
}

/** 滚动条再宽也就这么宽：innerWidth 比 clientWidth 多出不止这些，就是手机上内容比屏幕宽、布局视口跟着变大的页面 */
const SCROLLBAR_MAX_PX = 20;

/** 读取当前视口信息；坐标以布局视口为准（蓝图第 2 章不变量） */
export function measureViewport(win: Window): StageViewportInfo {
  const doc = win.document;
  // 没写 doctype 的老页面（怪异模式）：documentElement 的 clientHeight 是整页的高，视口要问 body（scrollingElement）
  const root = doc.scrollingElement ?? doc.documentElement;
  const vv = win.visualViewport;
  const cw = root.clientWidth || win.innerWidth;
  const ch = root.clientHeight || win.innerHeight;
  // 内容比手机屏幕宽的页面：布局视口（position: fixed 铺满的那块）比 clientHeight 高，看得见的窗口在它里面上下平移。
  // 宽度仍按屏幕算：宠物不走到右边要横着拖才看得见的地方去
  const wide = win.innerWidth - cw > SCROLLBAR_MAX_PX || win.innerHeight - ch > SCROLLBAR_MAX_PX;
  const width = Math.max(cw, Math.floor(vv?.width ?? 0));
  const height = Math.max(ch, Math.floor(vv?.height ?? 0), wide ? win.innerHeight : 0);
  const visible = vv ? { x: vv.offsetLeft, y: vv.offsetTop, width: vv.width, height: vv.height } : { x: 0, y: 0, width, height };
  return {
    width,
    height,
    dpr: win.devicePixelRatio || 1,
    visible,
    pinchScale: vv?.scale ?? 1,
    reducedMotion: win.matchMedia('(prefers-reduced-motion: reduce)').matches,
    touch: win.matchMedia('(hover: none)').matches,
    pageVisible: doc.visibilityState !== 'hidden',
  };
}

/**
 * 视口跟踪（蓝图 3.1 第 2 条）：resize、visualViewport、一次性自重绑的 matchMedia(resolution)、减动效与页面可见性。
 * 只在值真正变化时回调。
 */
export class ViewportTracker {
  readonly #win: Window;
  readonly #onChange: (info: StageViewportInfo, prev: StageViewportInfo) => void;
  readonly #ac = new AbortController();
  /** MediaQueryList 的监听显式移除：部分环境不支持以 signal 注销它们 */
  readonly #mqls: Array<() => void> = [];
  #dprUnbind: (() => void) | null = null;
  #info: StageViewportInfo;

  constructor(win: Window, onChange: (info: StageViewportInfo, prev: StageViewportInfo) => void) {
    this.#win = win;
    this.#onChange = onChange;
    this.#info = measureViewport(win);
    const signal = this.#ac.signal;
    const update = (): void => {
      this.refresh();
    };
    win.addEventListener('resize', update, { passive: true, signal });
    win.visualViewport?.addEventListener('resize', update, { passive: true, signal });
    win.visualViewport?.addEventListener('scroll', update, { passive: true, signal });
    // 平板接上、拔掉鼠标时 hover 会变
    for (const query of ['(prefers-reduced-motion: reduce)', '(hover: none)']) {
      const mq = win.matchMedia(query);
      const onChange = (): void => {
        this.refresh();
      };
      mq.addEventListener('change', onChange);
      this.#mqls.push(() => {
        mq.removeEventListener('change', onChange);
      });
    }
    win.document.addEventListener('visibilitychange', update, { signal });
    this.#bindDpr();
  }

  get info(): StageViewportInfo {
    return this.#info;
  }

  refresh(): void {
    const next = measureViewport(this.#win);
    if (same(next, this.#info)) return;
    const prev = this.#info;
    this.#info = next;
    if (next.dpr !== prev.dpr) this.#bindDpr();
    this.#onChange(next, prev);
  }

  dispose(): void {
    this.#ac.abort();
    for (const off of this.#mqls) off();
    this.#dprUnbind?.();
    this.#dprUnbind = null;
  }

  /** matchMedia(resolution) 只在离开当前 dpr 时触发一次，因此每次触发后按新 dpr 重新绑定 */
  #bindDpr(): void {
    this.#dprUnbind?.();
    const mq = this.#win.matchMedia(`(resolution: ${String(this.#info.dpr)}dppx)`);
    const onChange = (): void => {
      this.#dprUnbind?.();
      this.#dprUnbind = null;
      this.refresh();
    };
    mq.addEventListener('change', onChange);
    this.#dprUnbind = () => {
      mq.removeEventListener('change', onChange);
    };
  }
}
