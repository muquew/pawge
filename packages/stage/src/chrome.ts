import type { BubbleRenderPayload, ContextMenuAction, Rect2D, StageChromeProvider } from '@pawge/contracts';
import { pressedIn } from './host.js';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 头顶放不下（宠物贴着浮层上沿）：放在头的旁边、不带尾巴，不再掉到锚点下面盖住宠物自己和下面的字 */
  side?: boolean;
  /** 摞在别的宠物的气泡上面 */
  stacked?: boolean;
}

/** 气泡放在宠物的哪一边。头顶是平常的地方；另外三处只给非说不可的话，头顶放不下、或头顶全是字时才用 */
type Spot = 'above' | 'right' | 'left' | 'below';

interface Bubble {
  readonly el: HTMLElement;
  box: Box;
  tailX: number;
  dx: number;
  spot: Spot;
  /** 放在身子旁边时，气泡上沿离脚下多高：摊手、呼吸时身子的框一高一矮，气泡不跟着上下跳 */
  rise: number;
  readonly optional: boolean;
  /** 到这一刻之前，头抬起几像素不跟（够把这句读完） */
  readonly settledAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  removeTimer: ReturnType<typeof setTimeout> | null;
}

/** 头顶放不下时，气泡离头的水平距离 */
const SIDE_GAP = 26;
/** 气泡、菜单放在身子旁边时离它这么远 */
const BODY_GAP = 10;
/** 放在脚下时尾巴朝上，尾尖离脚这么远 */
const BELOW_GAP = 24;
/** 已经放好的，要少盖这么多（占气泡面积）才值得换到另一边去 */
const SPOT_SWITCH = 0.1;
/**
 * 刚说出口的话至少留这么久（毫秒），够把一句短话读完：宠物刚站定，坐下、弯腰时头还要挪一挪，
 * 气泡跟着蹭到旁边的标题上就收起，看着像闪了一下。长一点的话按字数算
 */
const SETTLE_MS = 1200;
/** 读一个汉字、一个字母约要多久（毫秒） */
const READ_MS = [110, 55] as const;
function readingMs(text: string): number {
  let ms = 0;
  for (const ch of text) ms += (ch.codePointAt(0) ?? 0) >= 0x2e80 ? READ_MS[0] : READ_MS[1];
  return Math.max(SETTLE_MS, ms);
}
/** 这段时间里头高低变了不到这么多，气泡就停在原来的高度 */
const SETTLE_PX = 14;
/**
 * 已经说着的话，头顶差这么几像素就放不下了（宠物踮了踮脚、蹦了一下）：气泡贴着窗口上沿等着，不收起来。
 * 站在高处的宠物动一动头就把刚冒出来的一句收掉，看着像闪了一下
 */
const TOP_SLACK_PX = 14;

/** 气泡底边到锚点（宠物头顶）的距离：比燕尾尾巴（伸出 20px）长一点，尾尖刚好停在头顶上方 */
const GAP = 22;
/** 两个气泡摞着时隔这么多：上面那个的尾巴（连投影）不戳进下面那个的字里 */
const STACK_GAP = 26;
/** 气泡（连同描边和右下硬投影）离浮层边缘至少这么远，手机上也不会贴着屏幕边、看起来像被切掉 */
const EDGE = 12;
/** 子菜单和上一层搭上这么一点：鼠标挪过去的路上不经过空处 */
const SUBMENU_OVERLAP = 4;
/** 开着一份子菜单时，鼠标在别的条目上停这么久（毫秒）才换 */
const SUBMENU_SETTLE_MS = 300;
/** 菜单开着时网页滚动不到这么多不收：手指按着时蹭一下、触控板的余劲 */
const SCROLL_AWAY_PX = 24;
/** 描边 1.5px 四周都有；硬投影再往右下多出 2.5px（与 host.ts 的 box-shadow 一致） */
const RING = 1.5;
const DROP = 4;
/** 尾巴离气泡左右边至少这么远：丝带宽 20px，不能压到 10px 的圆角上 */
const TAIL_INSET = 22;
/**
 * 压字的门槛（占气泡面积）：可有可无的话挪到最好的位置仍压住这么多字（链接、页脚小字、一行短字都算）就不说了；
 * 跟着宠物走到字上超过它，可省的收起、必说的重挑左右。只留一点余量给描边、投影擦过字框的边角
 */
const TEXT_COVER_MAX = 0.015;
/**
 * 咬住字的一头：横着盖住 BITE_PX 以上、竖着盖住行高的 BITE_TALL 以上，就看得出少了一个字母；比一行字高的（带底色的按钮、
 * 插图）盖住 BITE_TALL_PX 就看得出缺了一角。面积再小也按气泡面积的 BITE_SHARE 算：比挪到最边上的代价还大，能挪就挪，挪不开的闲话不说
 */
const BITE_PX = 2;
const BITE_TALL = 0.35;
const BITE_TALL_PX = 8;
const BITE_SHARE = 0.1;

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** 已经放好的菜单占的地方 */
function boxOf(menu: HTMLElement): Box {
  return { x: parseFloat(menu.style.left), y: parseFloat(menu.style.top), w: menu.offsetWidth, h: menu.offsetHeight };
}

/**
 * 手指点在菜单外面只是要收起菜单：这一下不再去点底下的按钮、链接（手机上菜单占半个屏幕，旁边剩下的多半就是它们）。
 * 从那儿开始滑动照常滚网页。鼠标不这样：收起菜单的同时点到底下的东西，和各家网页一样
 */
function swallowTap(win: Window): void {
  const ac = new AbortController();
  win.addEventListener('click', (e) => {
    ac.abort();
    if (e.detail === 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, { capture: true, signal: ac.signal });
  // 又按了一下，说明刚才那下没有变成点击
  win.setTimeout(() => {
    win.addEventListener('pointerdown', () => {
      ac.abort();
    }, { capture: true, signal: ac.signal });
  });
}

/**
 * 默认浮层（蓝图 3.2、3.5）：气泡防重叠、键盘可达的 role="menu" 菜单（子菜单、勾选项、置灰原因、技能盘冷却进度）。
 * 收到的坐标已由舞台换算到浮层层的局部坐标（已含 visualViewport 偏移与 1 / pinchScale 反向缩放）。
 * 全部文本经 textContent 写入，不使用任何 HTML 字符串。
 */
export class DefaultChrome implements StageChromeProvider {
  #layer: HTMLElement | null = null;
  #doc: Document | null = null;
  readonly #bubbles = new Map<string, Bubble>();
  #menu: { root: HTMLElement; ac: AbortController; restore: Element | null } | null = null;
  /** 开着的菜单要让开的宠物身子（手指长按打开的才有） */
  #petBox: Rect2D | undefined;
  /** 菜单里最近一下用的是键盘，鼠标还停在 #mouse 没动过 */
  #byKeys = false;
  #mouse: { x: number; y: number } | null = null;
  /** 每一层菜单怎么收掉它自己开的那一层 */
  readonly #closeChildOf = new WeakMap<HTMLElement, () => void>();
  /** 子菜单开在上一层的哪边；第一层、换到原地的没有 */
  readonly #sideOf = new WeakMap<HTMLElement, 'left' | 'right'>();

  mount(hostLayer: HTMLElement): void {
    this.#layer = hostLayer;
    this.#doc = hostLayer.ownerDocument;
  }

  showBubble(payload: BubbleRenderPayload, peerAnchors: ReadonlyArray<{ x: number; y: number }>): void {
    const layer = this.#layer;
    const doc = this.#doc;
    if (!layer || !doc) return;
    // 访客正看着菜单：可省的话先不说
    if (this.#menu !== null && payload.optional === true) return;
    this.#dropBubble(payload.slotId, true);
    const el = doc.createElement('div');
    el.className = 'pawge-bubble';
    el.dataset['theme'] = payload.theme;
    el.dataset['slot'] = payload.slotId;
    el.setAttribute('aria-hidden', 'true'); // 3.5 第 3 条：气泡默认不朗读
    el.dir = 'auto'; // 从右往左写的网页上，中文、英文的句号还在句末；台词是阿拉伯文、希伯来文时照样从右往左
    if (payload.icon !== undefined) {
      const icon = doc.createElement('span');
      icon.className = 'pawge-bubble-icon';
      icon.textContent = payload.icon;
      el.append(icon);
    }
    el.append(doc.createTextNode(payload.text));
    const tail = doc.createElement('span');
    tail.className = 'pawge-bubble-tail';
    el.append(tail);
    layer.append(el);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const optional = payload.optional === true;
    const keepOff = payload.keepOff ?? [];
    const { box, dx, spot } = this.#choose(payload.slotId, payload.anchorX, payload.anchorY, w, h, peerAnchors, keepOff, optional, payload.body);
    // 可省的话：挪到哪儿都压着字，头顶放不下，或得摞在别的气泡上面，就不说（两只挨着时一只说完另一只再说，不摞成一叠）
    if (optional && this.#misplaced(payload.slotId, box, keepOff, true)) {
      el.remove();
      return;
    }
    this.#clearUnder(payload.slotId, box);
    const b: Bubble = { el, box, tailX: this.#tailX(payload.anchorX, box), dx, spot, rise: this.#rise(box, payload.body), optional, settledAt: performance.now() + readingMs(payload.text), timer: null, removeTimer: null };
    this.#paint(b);
    el.setAttribute('data-shown', '');
    if (payload.durationMs > 0) {
      b.timer = setTimeout(() => {
        this.hideBubble(payload.slotId);
      }, payload.durationMs);
    }
    this.#bubbles.set(payload.slotId, b);
  }

  hideBubble(slotId: string): void {
    this.#dropBubble(slotId, false);
  }

  moveBubble(slotId: string, anchorX: number, anchorY: number, keepOff: ReadonlyArray<Rect2D> = [], body?: Rect2D): void {
    const b = this.#bubbles.get(slotId);
    if (!b || b.removeTimer !== null) return;
    const { w, h } = b.box;
    const along = b.spot === 'above' ? this.#place(slotId, anchorX, anchorY, w, h, [], b.dx, b.optional, b.box.side === true ? 0 : TOP_SLACK_PX) : this.#beside(b.spot, anchorX, anchorY, w, h, body, b.dx, b.rise);
    const cramped = along === null || (b.spot === 'above' && along.side === true && body !== undefined);
    let box = along ?? b.box;
    if (cramped || this.#misplaced(slotId, box, keepOff, b.optional)) {
      // 跟过去就压着字：先停在原处不动，让尾巴跟着头。停不住了（宠物走开、字滚到了它底下），可省的收起，必说的重新挑地方
      const held = this.#hold(b, anchorX, box);
      if (held && !this.#misplaced(slotId, held, keepOff, b.optional)) {
        box = held;
        b.dx = held.x + w / 2 - anchorX;
      } else if (b.optional) {
        this.#dropBubble(slotId, false);
        return;
      } else {
        const next = this.#choose(slotId, anchorX, anchorY, w, h, [], keepOff, false, body);
        if (cramped || next.spot === b.spot || this.#covered(box, keepOff) - this.#covered(next.box, keepOff) > SPOT_SWITCH) {
          box = next.box;
          b.dx = next.dx;
          b.spot = next.spot;
          b.rise = this.#rise(box, body);
        }
      }
    }
    const tailX = this.#tailX(anchorX, box);
    // 每帧都会调到这里：位置没变就不写样式，免得宠物站着不动时也让宿主页每帧重排
    if (box.x === b.box.x && box.y === b.box.y && tailX === b.tailX && box.side === b.box.side) return;
    this.#clearUnder(slotId, box);
    b.box = box;
    b.tailX = tailX;
    this.#paint(b);
  }

  bubbleAt(x: number, y: number): string | null {
    for (const [id, { box, removeTimer }] of this.#bubbles) if (removeTimer === null && x >= box.x - RING && x <= box.x + box.w + DROP && y >= box.y - RING && y <= box.y + box.h + DROP) return id;
    return null;
  }

  openContextMenu(x: number, y: number, items: ReadonlyArray<ContextMenuAction>, theme: 'light' | 'dark', via: 'pointer' | 'keyboard' = 'pointer', keepOff?: Rect2D): void {
    const layer = this.#layer;
    const doc = this.#doc;
    if (!layer || !doc) return;
    this.closeContextMenu();
    const restore = doc.activeElement;
    const ac = new AbortController();
    this.#byKeys = false;
    this.#mouse = null;
    this.#petBox = keepOff;
    // 主菜单与子菜单都放在同一个容器里，空白处判定只需看事件路径是否经过它
    const root = doc.createElement('div');
    root.className = 'pawge-menu-host';
    layer.append(root);
    const main = this.#buildMenu(doc, root, items, theme, ac.signal, null);
    root.append(main);
    this.#position(main, x, y, keepOff);
    this.#menu = { root, ac, restore };
    // 空白处按下即关，并放行该事件（蓝图 3.1 结构图注释）
    const win = doc.defaultView;
    win?.addEventListener('pointerdown', (e) => {
      if (pressedIn(root, e, e.clientX, e.clientY)) return;
      this.closeContextMenu();
      if (e.pointerType === 'touch') swallowTap(win);
    }, { capture: true, signal: ac.signal });
    // 和系统的菜单一样：网页滚开了、窗口变了、点进嵌着的框架里或切去别的程序了，菜单就收起来，不孤零零留在原处
    const from = { x: win?.scrollX ?? 0, y: win?.scrollY ?? 0, w: win?.innerWidth ?? 0 };
    const gone = (): void => {
      this.closeContextMenu();
    };
    win?.addEventListener('scroll', () => {
      if (Math.hypot(win.scrollX - from.x, win.scrollY - from.y) > SCROLL_AWAY_PX) gone();
    }, { passive: true, signal: ac.signal });
    win?.addEventListener('resize', () => {
      // 手机上地址栏收起、放出来只变高矮：还放得下就留着
      if (win.innerWidth !== from.w || main.offsetTop + main.offsetHeight > layer.offsetHeight) gone();
    }, { passive: true, signal: ac.signal });
    win?.addEventListener('blur', gone, { signal: ac.signal });
    // 按在菜单上：不把网页里选中的字弄没，也不拖选出菜单里的字
    root.addEventListener('mousedown', (e) => {
      e.preventDefault();
    }, { signal: ac.signal });
    // 菜单开着时按的键归菜单，不当成网页的快捷键
    for (const type of ['keydown', 'keypress', 'keyup'] as const) {
      root.addEventListener(type, (e) => {
        e.stopPropagation();
      }, { signal: ac.signal });
    }
    // 用鼠标、手指打开的，和系统的菜单一样先不亮着哪一条；按了方向键再从头一条亮起
    if (via === 'keyboard') this.#focusFirst(main);
    else main.focus({ preventScroll: true });
  }

  closeContextMenu(): void {
    const m = this.#menu;
    if (!m) return;
    this.#menu = null;
    m.ac.abort();
    const hadFocus = m.root.contains(this.#activeInLayer());
    m.root.remove();
    if (hadFocus && m.restore instanceof HTMLElement && m.restore.isConnected) m.restore.focus({ preventScroll: true });
  }

  menuOpen(): boolean {
    return this.#menu !== null;
  }

  dispose(): void {
    this.closeContextMenu();
    for (const id of [...this.#bubbles.keys()]) this.#dropBubble(id, true);
    this.#layer = null;
    this.#doc = null;
  }

  // —— 气泡 ——

  /**
   * 气泡在锚点上方左右挪多少（尾巴仍要够得着锚点）：挑压住 keepOff 最少的位置，挪得越远代价越大；
   * 一点都没压住就不挪。除了均匀的几处，也试刚好贴着每一块字、每一个按钮旁边的那一处（中间的空只比气泡宽一点时，
   * 均匀的几处都压着）。只在显示时挑一次，跟着宠物走时沿用，免得气泡一路左右跳。
   */
  #leastCovering(slotId: string, ax: number, ay: number, w: number, h: number, peers: ReadonlyArray<{ x: number; y: number }>, keepOff: ReadonlyArray<Rect2D>, optional: boolean): { dx: number; covered: number } {
    if (keepOff.length === 0) return { dx: 0, covered: 0 };
    const reach = Math.max(0, w / 2 - TAIL_INSET);
    const area = (w + RING + DROP) * (h + RING + DROP);
    let best = 0;
    let bestCovered = 0;
    let bestCost = Infinity;
    const beside = keepOff.flatMap((r) => [r.x + r.width + RING + 1 - ax + w / 2, r.x - DROP - 1 - w / 2 - ax]).filter((dx) => Math.abs(dx) <= reach);
    for (const dx of [...[0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1].map((at) => reach * at), ...beside]) {
      const box = this.#place(slotId, ax, ay, w, h, peers, dx, optional);
      const covered = this.#covered(box, keepOff) * area;
      const cost = covered + (reach > 0 ? (Math.abs(dx) / reach) * 0.08 * w * h : 0);
      if (cost < bestCost - 0.5) {
        best = dx;
        bestCovered = covered;
        bestCost = cost;
      }
      if (covered === 0 && dx === 0) break;
    }
    return { dx: best, covered: bestCovered / area };
  }

  /** 气泡（连描边和硬投影）压住 keepOff 的面积占自身的比例。咬掉一个字母也算实实在在压着字 */
  #covered(box: Box, keepOff: ReadonlyArray<Rect2D>): number {
    const area = (box.w + RING + DROP) * (box.h + RING + DROP);
    let covered = 0;
    for (const r of keepOff) {
      const ix = Math.min(box.x + box.w + DROP, r.x + r.width) - Math.max(box.x - RING, r.x);
      const iy = Math.min(box.y + box.h + DROP, r.y + r.height) - Math.max(box.y - RING, r.y);
      if (ix <= 0 || iy <= 0) continue;
      covered += ix > BITE_PX && iy > Math.min(r.height * BITE_TALL, BITE_TALL_PX) ? Math.max(ix * iy, area * BITE_SHARE) : ix * iy;
    }
    return covered / area;
  }

  #place(slotId: string, ax: number, ay: number, w: number, h: number, peers: ReadonlyArray<{ x: number; y: number }>, dx: number, optional: boolean, slack = 0): Box {
    const layer = this.#layer;
    const W = layer?.offsetWidth ?? 0;
    const box: Box = { x: ax - w / 2 + dx, y: ay - h - GAP, w, h };
    // 不遮住其他宠物：气泡盖住同伴锚点时横向让开
    for (const p of peers) {
      if (p.x >= box.x && p.x <= box.x + w && p.y >= box.y && p.y <= box.y + h + GAP) {
        const toLeft = box.x + w - p.x + GAP;
        const toRight = p.x - box.x + GAP;
        box.x += toLeft < toRight ? -toLeft : toRight;
      }
    }
    // 与其他气泡错开：向上堆叠，尾巴也不戳进下面那个气泡里。必说的话不为别人可省的闲话让位（那句会收起，见 #clearUnder）
    for (let i = 0; i < 6; i++) {
      const hit = [...this.#bubbles].find(([id, b]) => id !== slotId && b.removeTimer === null && (optional || !b.optional) && overlap(box, b.box));
      if (!hit) break;
      box.y = hit[1].box.y - h - STACK_GAP;
      box.stacked = true;
    }
    const minX = EDGE + RING;
    if (box.y < EDGE + RING && box.y >= EDGE + RING - slack) box.y = EDGE + RING;
    if (box.y < EDGE + RING) {
      // 顶部放不下：贴着上沿、放到头的旁边（哪边放得下放哪边），不带尾巴
      box.y = EDGE + RING;
      box.side = true;
      const right = ax + SIDE_GAP;
      box.x = W > 0 && right + w + DROP + EDGE > W ? ax - SIDE_GAP - w : right;
    }
    if (W > 0) box.x = Math.min(Math.max(minX, box.x), Math.max(minX, W - w - DROP - EDGE));
    return box;
  }

  /**
   * 非说不可的话头顶不行时的另外几处：身子左边、右边（和头齐平），或脚下。放不进浮层、和别的气泡叠着的返回 null。
   * 用身子的框而不是头的位置量：横着长的宠物，头旁边就是它自己的背
   */
  #beside(spot: Exclude<Spot, 'above'>, ax: number, ay: number, w: number, h: number, body: Rect2D | undefined, dx: number, rise?: number): Box | null {
    if (!body) return null;
    const W = this.#layer?.offsetWidth ?? 0;
    const H = this.#layer?.offsetHeight ?? 0;
    const [minX, maxX] = [EDGE + RING, W - w - DROP - EDGE];
    const [minY, maxY] = [EDGE + RING, H - h - DROP - EDGE];
    if (spot === 'below') {
      const y = body.y + body.height + BELOW_GAP;
      if (y < minY || y > maxY) return null;
      return { x: Math.min(Math.max(minX, ax - w / 2 + dx), Math.max(minX, maxX)), y, w, h };
    }
    const x = spot === 'right' ? body.x + body.width + BODY_GAP : body.x - BODY_GAP - DROP - w;
    if (x < minX || x > maxX) return null;
    const y = rise === undefined ? ay + body.height / 4 - h / 2 : body.y + body.height + rise;
    return { x, y: Math.min(Math.max(minY, y), Math.max(minY, maxY)), w, h, side: true };
  }

  #rise(box: Box, body: Rect2D | undefined): number {
    return body ? box.y - body.y - body.height : 0;
  }

  /** 气泡放哪儿：头顶左右挪一挪（#leastCovering）；非说不可的话头顶放不下、或怎么挪都压着字，再看身子两边和脚下，挑压得最少的 */
  #choose(slotId: string, ax: number, ay: number, w: number, h: number, peers: ReadonlyArray<{ x: number; y: number }>, keepOff: ReadonlyArray<Rect2D>, optional: boolean, body: Rect2D | undefined): { box: Box; dx: number; spot: Spot } {
    const { dx, covered } = this.#leastCovering(slotId, ax, ay, w, h, peers, keepOff, optional);
    let best: { box: Box; dx: number; spot: Spot } = { box: this.#place(slotId, ax, ay, w, h, peers, dx, optional), dx, spot: 'above' };
    if (optional || !body || (best.box.side !== true && covered <= TEXT_COVER_MAX)) return best;
    // 头顶放不下时退回去的那个地方盖着它自己
    let cost = best.box.side === true ? Infinity : covered;
    // 盖得一样多时：先看头朝着的那一边，再看另一边，最后看脚下
    const [near, far] = ax >= body.x + body.width / 2 ? (['right', 'left'] as const) : (['left', 'right'] as const);
    const reach = Math.max(0, w / 2 - TAIL_INSET);
    const others: ReadonlyArray<readonly [Exclude<Spot, 'above'>, number, number]> = [[near, 0, 0.03], [far, 0, 0.04], ...[0, -0.5, 0.5, -1, 1].map((at) => ['below', reach * at, 0.05 + Math.abs(at) * 0.04] as const)];
    for (const [side, shift, price] of others) {
      const box = this.#beside(side, ax, ay, w, h, body, shift);
      if (!box || [...this.#bubbles].some(([id, b]) => id !== slotId && b.removeTimer === null && !b.optional && overlap(box, b.box))) continue;
      const c = this.#covered(box, keepOff) + price;
      if (c >= cost) continue;
      cost = c;
      best = { box, dx: shift, spot: side };
    }
    return best;
  }

  /** 放在这儿不行：压着字；可省的话还不能放到头旁边、摞在别的气泡上、和别的气泡叠着 */
  #misplaced(slotId: string, box: Box, keepOff: ReadonlyArray<Rect2D>, optional: boolean): boolean {
    return this.#covered(box, keepOff) > TEXT_COVER_MAX || (optional && (box.side === true || box.stacked === true || this.#overlapsOther(slotId, box)));
  }

  /**
   * 气泡停在原处（尾巴还够得着锚点），不跟着头挪过去；够不着就只挪到够得着为止。高低照样跟着脚下走，
   * 只有刚冒出来那一会儿，头抬起几像素也不跟。头顶已经放不下（网页滚得它快出窗口了）、上面摞着别的气泡，就不停在原处
   */
  #hold(b: Bubble, ax: number, next: Box): Box | null {
    if (b.spot !== 'above' || b.box.side === true || next.side === true || next.stacked === true) return null;
    const { w, h } = b.box;
    const W = this.#layer?.offsetWidth ?? 0;
    let x = Math.min(Math.max(b.box.x, ax - w + TAIL_INSET), ax - TAIL_INSET);
    if (W > 0) x = Math.min(Math.max(EDGE + RING, x), Math.max(EDGE + RING, W - w - DROP - EDGE));
    const settling = performance.now() < b.settledAt && Math.abs(next.y - b.box.y) <= SETTLE_PX;
    return { x, y: settling ? b.box.y : next.y, w, h };
  }

  #tailX(ax: number, box: Box): number {
    return Math.min(Math.max(ax - box.x, TAIL_INSET), Math.max(TAIL_INSET, box.w - TAIL_INSET));
  }

  #paint(b: Bubble): void {
    b.el.toggleAttribute('data-side', b.box.side === true);
    b.el.toggleAttribute('data-below', b.spot === 'below');
    b.el.style.left = `${String(b.box.x)}px`;
    b.el.style.top = `${String(b.box.y)}px`;
    b.el.style.setProperty('--tail-x', `${String(b.tailX)}px`);
  }

  /** 和别的（还没在收起的）气泡叠在一起 */
  #overlapsOther(slotId: string, box: Box): boolean {
    return [...this.#bubbles].some(([id, b]) => id !== slotId && b.removeTimer === null && overlap(box, b.box));
  }

  /** 这个气泡要占的地方上，别的宠物可省的气泡收起来：必说的话不和闲话叠在一起 */
  #clearUnder(slotId: string, box: Box): void {
    for (const [id, b] of [...this.#bubbles]) if (id !== slotId && b.optional && b.removeTimer === null && overlap(box, b.box)) this.#dropBubble(id, false);
  }

  #dropBubble(slotId: string, immediate: boolean): void {
    const b = this.#bubbles.get(slotId);
    if (!b) return;
    if (b.timer !== null) clearTimeout(b.timer);
    b.timer = null;
    if (immediate) {
      if (b.removeTimer !== null) clearTimeout(b.removeTimer);
      b.el.remove();
      this.#bubbles.delete(slotId);
      return;
    }
    if (b.removeTimer !== null) return;
    b.el.removeAttribute('data-shown');
    b.removeTimer = setTimeout(() => {
      b.el.remove();
      if (this.#bubbles.get(slotId) === b) this.#bubbles.delete(slotId);
    }, 160);
  }

  // —— 菜单 ——

  #activeInLayer(): Element | null {
    const root = this.#layer?.getRootNode();
    if (root && 'activeElement' in root) return (root as ShadowRoot | Document).activeElement;
    return null;
  }

  /** 手指按着宠物打开的菜单（keepClear）：放在它旁边、下面或上面，别盖住它；哪边都放不下，就挑盖得最少的，不行还开在按的地方 */
  #position(menu: HTMLElement, x: number, y: number, keepClear?: Rect2D): void {
    const layer = this.#layer;
    const W = layer?.offsetWidth ?? 0;
    const H = layer?.offsetHeight ?? 0;
    // 屏幕矮、条目多：放不下就在菜单里上下滚
    if (H > 0) menu.style.maxHeight = `${String(H - EDGE * 2)}px`;
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    let left = W > 0 && x + w > W - EDGE ? Math.max(EDGE, Math.min(x - w, W - w - EDGE)) : W > 0 ? Math.max(EDGE, x) : x;
    let top = H > 0 && y + h > H - EDGE ? Math.max(EDGE, H - h - EDGE) : H > 0 ? Math.max(EDGE, y) : y;
    if (keepClear && W > 0 && H > 0) {
      const p = keepClear;
      const hidden = (l: number, t: number): number => Math.max(0, Math.min(l + w, p.x + p.width) - Math.max(l, p.x)) * Math.max(0, Math.min(t + h, p.y + p.height) - Math.max(t, p.y));
      const center = p.x + p.width / 2 - w / 2;
      // 原来的位置就没盖住它（手机上原地换成子菜单）：别挪，不然顶上那条“返回”从指头底下跳开
      let least = hidden(left, top);
      for (const [l, t] of [[p.x + p.width + BODY_GAP, p.y], [p.x - BODY_GAP - DROP - w, p.y], [center, p.y + p.height + BODY_GAP], [center, p.y - BODY_GAP - DROP - h]] as const) {
        const cl = Math.max(EDGE, Math.min(l, W - w - EDGE));
        const ct = Math.max(EDGE, Math.min(t, H - h - EDGE));
        const c = hidden(cl, ct);
        if (c >= least) continue;
        least = c;
        left = cl;
        top = ct;
      }
    }
    menu.style.left = `${String(left)}px`;
    menu.style.top = `${String(top)}px`;
  }

  #focusFirst(menu: HTMLElement): void {
    const first = this.#items(menu).find((i) => i.getAttribute('aria-disabled') !== 'true' && !('back' in i.dataset)) ?? this.#items(menu)[0];
    this.#focusItem(first ?? menu);
  }

  /** 用键盘走到一条：网页不跟着滚；窗口矮、菜单自己在滚的，把这一条滚进来 */
  #focusItem(item: HTMLElement): void {
    item.focus({ preventScroll: true });
    const menu = item.parentElement;
    if (!menu || !item.classList.contains('pawge-menuitem')) return;
    const below = item.offsetTop + item.offsetHeight - menu.clientHeight;
    menu.scrollTop = Math.max(below, Math.min(menu.scrollTop, item.offsetTop));
  }

  #items(menu: HTMLElement): HTMLElement[] {
    return [...menu.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('pawge-menuitem'));
  }

  /** 一行：前面的小图案（勾、返回箭头）加文字 */
  #item(doc: Document, mark: string, text: string): HTMLElement {
    const item = doc.createElement('div');
    item.className = 'pawge-menuitem';
    item.tabIndex = -1;
    item.setAttribute('role', 'menuitem');
    const check = doc.createElement('span');
    check.className = 'pawge-menuitem-check';
    check.textContent = mark;
    const label = doc.createElement('span');
    label.className = 'pawge-menuitem-label';
    label.textContent = text;
    item.append(check, label);
    return item;
  }

  #buildMenu(doc: Document, container: HTMLElement, items: ReadonlyArray<ContextMenuAction>, theme: 'light' | 'dark', signal: AbortSignal, parentItem: HTMLElement | null, parentLabel: string | null = null): HTMLElement {
    const menu = doc.createElement('div');
    menu.className = 'pawge-menu';
    menu.dataset['theme'] = theme;
    menu.setAttribute('role', 'menu');
    menu.tabIndex = -1;
    menu.addEventListener('keydown', () => { this.#byKeys = true; }, { signal, capture: true });
    // 停在条目之间的空边上也要记住：菜单一滚，条目就滑到它底下来了
    for (const type of ['pointerover', 'pointermove'] as const) {
      menu.addEventListener(type, (e) => {
        if (e.target === menu) this.#mouse = { x: e.clientX, y: e.clientY };
      }, { signal });
    }
    if (parentLabel !== null) menu.setAttribute('aria-label', parentLabel);
    let openChild: { menu: HTMLElement; item: HTMLElement } | null = null;
    let settling: ReturnType<typeof setTimeout> | undefined;
    const closeChild = (): void => {
      clearTimeout(settling);
      if (!openChild) return;
      openChild.item.setAttribute('aria-expanded', 'false');
      // 每一层都是并排放在容器里的：先让它把自己开的那一层收掉，不然孙菜单会孤零零留在页面上
      this.#closeChildOf.get(openChild.menu)?.();
      openChild.menu.remove();
      openChild = null;
      menu.hidden = false;
    };
    this.#closeChildOf.set(menu, closeChild);
    // 子菜单放在旁边：右边放不下就放左边，不盖住这一层（盖住了，点“睡觉”就点成了子菜单里的条目）。
    // 再往下的一层接着往同一边放，掉头就正好盖住上上层。
    // 放不下（手机，或离窗口边太近）就换到原地，顶上一条返回；只在点下去时才换，鼠标路过不换
    const openSub = (item: HTMLElement, action: ContextMenuAction, how: 'hover' | 'press' | 'key'): void => {
      clearTimeout(settling);
      if (openChild?.item === item) return;
      closeChild();
      const sub = this.#buildMenu(doc, container, action.children ?? [], theme, signal, item, action.label);
      container.append(sub);
      sub.addEventListener('pointerenter', () => { clearTimeout(settling); }, { signal });
      const W = this.#layer?.offsetWidth ?? 0;
      const at = { x: menu.offsetLeft, y: menu.offsetTop };
      const right = at.x + menu.offsetWidth - SUBMENU_OVERLAP;
      const left = at.x - sub.offsetWidth + SUBMENU_OVERLAP;
      const came = this.#sideOf.get(menu);
      const side = came !== 'left' && (W === 0 || right + sub.offsetWidth <= W - EDGE) ? 'right' : came !== 'right' && left >= EDGE ? 'left' : null;
      if (side) this.#position(sub, side === 'right' ? right : left, at.y + item.offsetTop - menu.scrollTop);
      // 平板上手指长按开的：那一边正好是宠物，也换到原地，不盖到它身上
      const inPlace = side === null || (this.#petBox !== undefined && overlap(boxOf(sub), { x: this.#petBox.x, y: this.#petBox.y, w: this.#petBox.width, h: this.#petBox.height }));
      if (side && !inPlace) this.#sideOf.set(sub, side);
      if (inPlace && how === 'hover') {
        sub.remove();
        return;
      }
      if (inPlace) {
        const back = this.#item(doc, '‹', action.label);
        back.dataset['back'] = '';
        const leave = (): void => {
          closeChild();
          item.focus({ preventScroll: true });
        };
        back.addEventListener('click', (e) => {
          e.stopPropagation();
          leave();
        }, { signal });
        back.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          leave();
        }, { signal });
        sub.prepend(back);
        this.#position(sub, at.x, at.y, this.#petBox);
        menu.hidden = true;
      }
      item.setAttribute('aria-expanded', 'true');
      openChild = { menu: sub, item };
      sub.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeChild();
          item.focus({ preventScroll: true });
        }
      }, { signal });
      if (how === 'key') this.#focusFirst(sub);
      else if (inPlace) sub.focus({ preventScroll: true });
    };

    for (const action of items) {
      const item = this.#item(doc, action.checked === true ? '✓' : action.icon ?? '', action.label);
      item.dataset['id'] = action.id;
      const hasChildren = (action.children?.length ?? 0) > 0;
      if (action.checked !== undefined) {
        item.setAttribute('role', 'menuitemcheckbox');
        item.setAttribute('aria-checked', String(action.checked));
      }
      if (hasChildren) {
        item.setAttribute('aria-haspopup', 'menu');
        item.setAttribute('aria-expanded', 'false');
      }
      if (action.disabled === true) {
        item.setAttribute('aria-disabled', 'true');
        if (action.disabledReason !== undefined) {
          item.title = action.disabledReason;
          item.setAttribute('aria-description', action.disabledReason);
        }
      }
      if (action.badge === true) {
        const dot = doc.createElement('span');
        dot.className = 'pawge-menuitem-badge';
        dot.setAttribute('aria-hidden', 'true');
        item.append(dot);
      }
      if (hasChildren) {
        const arrow = doc.createElement('span');
        arrow.className = 'pawge-menuitem-arrow';
        arrow.textContent = '›';
        arrow.setAttribute('aria-hidden', 'true');
        item.append(arrow);
      }
      if (action.progress !== undefined) {
        const bar = doc.createElement('div');
        bar.className = 'pawge-menuitem-progress';
        bar.setAttribute('aria-hidden', 'true');
        const fill = doc.createElement('span');
        fill.style.width = `${String(Math.round(Math.min(1, Math.max(0, action.progress)) * 100))}%`;
        bar.append(fill);
        item.append(bar);
        item.setAttribute('aria-valuenow', String(Math.round(action.progress * 100)));
      }
      const activate = (viaKeyboard: boolean): void => {
        if (action.disabled === true) return;
        if (hasChildren) {
          openSub(item, action, viaKeyboard ? 'key' : 'press');
          return;
        }
        this.closeContextMenu();
        action.onSelect?.();
      };
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        activate(false);
      }, { signal });
      const pointed = (e: PointerEvent): void => {
        // 手指没有“路过”：碰到就等于按下，子菜单这时冒出来，抬手就点在了它上面。等抬手的那一下（click）再开
        if (e.pointerType === 'touch') return;
        const still = this.#mouse?.x === e.clientX && this.#mouse.y === e.clientY;
        this.#mouse = { x: e.clientX, y: e.clientY };
        // 用方向键走，菜单跟着滚，条目从没动过的鼠标底下滑过去：不算鼠标指了它，不然焦点被拽回来，永远走不到最后几条
        if (this.#byKeys ? still : e.type === 'pointermove') return;
        this.#byKeys = false;
        item.focus({ preventScroll: true });
        clearTimeout(settling);
        const settle = (): void => {
          if (signal.aborted) return;
          if (hasChildren) openSub(item, action, 'hover');
          else closeChild();
        };
        // 斜着移向旁边的子菜单，一路会蹭过这一层别的条目：停住了才算换，不然子菜单当场关掉，或者换成另一份，点下去改的是别的设置
        if (openChild && openChild.item !== item) settling = setTimeout(settle, SUBMENU_SETTLE_MS);
        else settle();
      };
      item.addEventListener('pointerenter', pointed, { signal });
      item.addEventListener('pointermove', pointed, { signal });
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowRight' && hasChildren)) {
          e.preventDefault();
          e.stopPropagation();
          activate(true);
        }
      }, { signal });
      menu.append(item);
    }

    menu.addEventListener('keydown', (e) => {
      const list = this.#items(menu);
      const current = list.indexOf(this.#activeInLayer() as HTMLElement);
      let next: number;
      switch (e.key) {
        case 'ArrowDown':
          next = (current + 1) % list.length;
          break;
        case 'ArrowUp':
          next = current < 0 ? list.length - 1 : (current - 1 + list.length) % list.length;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = list.length - 1;
          break;
        case 'Escape':
          if (!parentItem) {
            e.preventDefault();
            e.stopPropagation(); // 菜单一收，上面那几个 keydown 的拦截也撤了
            this.closeContextMenu();
          }
          return;
        case 'Tab':
          e.preventDefault();
          e.stopPropagation();
          if (!parentItem) this.closeContextMenu();
          return;
        default:
          return;
      }
      e.preventDefault();
      e.stopPropagation();
      closeChild();
      const item = list[next];
      if (item) this.#focusItem(item);
    }, { signal });
    return menu;
  }
}

export function createDefaultChrome(): StageChromeProvider {
  return new DefaultChrome();
}
