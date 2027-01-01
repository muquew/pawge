import { describeChromeProviderConformance, installLeakGuard } from '@pawge/testkit';
import { STAGE_HOST_TAG } from '@pawge/vocab';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DefaultChrome } from '../src/chrome.js';
import { HANDSHAKE_EVENT, STAGE_ORIGIN_ATTR } from '../src/constants.js';
import { StageConflictError, queryExistingStage } from '../src/stage.js';
import { surfaceRectFor } from '../src/surfaces.js';
import { hintTop } from '../src/target-picker.js';
import { makeStage, pointer, stubCanvas, stubWebGL2 } from './helpers.js';

let restoreCanvas: () => void = () => undefined;
beforeEach(() => {
  restoreCanvas = stubCanvas();
});
afterEach(() => {
  restoreCanvas();
  document.querySelectorAll(STAGE_HOST_TAG).forEach((el) => {
    el.remove();
  });
});

describeChromeProviderConformance('DefaultChrome', { create: () => new DefaultChrome() });

describe('Shadow 结构与单例（蓝图 3.1、3.5）', () => {
  it('宿主挂在 documentElement 上，结构与无障碍属性正确', () => {
    const s = makeStage();
    const host = document.querySelector(STAGE_HOST_TAG);
    expect(host?.parentElement).toBe(document.documentElement);
    expect(host?.hasAttribute('aria-hidden')).toBe(false);
    const root = s.root();
    const vp = root.querySelector('.pawge-viewport');
    expect(vp).not.toBeNull();
    expect(root.querySelector('.pawge-sandbox-proxies')?.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('.pawge-target-layer')?.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('.pawge-live')?.getAttribute('aria-live')).toBe('polite');
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    const slot = root.querySelector('.pawge-slot[data-slot="slot-0"]');
    expect(slot?.getAttribute('aria-hidden')).toBe('true');
    expect(slot?.querySelector('canvas')?.getAttribute('role')).toBe('presentation');
    expect(s.stage.proxyHostElement.className).toBe('pawge-sandbox-proxies');
    s.stage.dispose();
    expect(document.querySelector(STAGE_HOST_TAG)).toBeNull();
  });

  it('页面上已有舞台时以 ERR_STAGE_CONFLICT 拒绝', () => {
    const a = makeStage();
    expect(() => makeStage()).toThrow(StageConflictError);
    a.stage.dispose();
    makeStage().stage.dispose();
  });

  it('站长舞台遇到扩展舞台时请它让位：扩展同步撤下后站长舞台照常挂载；扩展遇到任何舞台都不挂载（蓝图 7.6）', () => {
    const ext = makeStage({}, () => null, 'extension');
    const host = document.querySelector(STAGE_HOST_TAG);
    expect(host?.getAttribute(STAGE_ORIGIN_ATTR)).toBe('extension');
    expect(() => makeStage({}, () => null, 'extension')).toThrow(StageConflictError);
    // 扩展没有响应让位请求：站长舞台按冲突处理
    expect(() => makeStage()).toThrow(StageConflictError);
    const seen: unknown[] = [];
    const onEvict = (e: Event): void => {
      const msg = JSON.parse((e as CustomEvent<string>).detail) as { type: string };
      seen.push(msg.type);
      if (msg.type === 'evict') ext.stage.dispose();
    };
    document.addEventListener(HANDSHAKE_EVENT, onEvict);
    const site = makeStage();
    document.removeEventListener(HANDSHAKE_EVENT, onEvict);
    expect(seen).toEqual(['evict']);
    expect(document.querySelectorAll(STAGE_HOST_TAG).length).toBe(1);
    expect(document.querySelector(STAGE_HOST_TAG)?.hasAttribute(STAGE_ORIGIN_ATTR)).toBe(false);
    // 站长舞台在场时扩展不挂载，也不请站长让位
    expect(() => makeStage({}, () => null, 'extension')).toThrow(StageConflictError);
    site.stage.dispose();
  });

  it('握手：后到者能询问到先到者的版本与能力', async () => {
    const s = makeStage();
    const reply = await queryExistingStage(window, 200);
    expect(reply).toMatchObject({ type: 'reply', apiVersion: 1, guestPets: false });
    s.stage.dispose();
    expect(await queryExistingStage(window, 50)).toBeNull();
  });

  it('不支持 adoptedStyleSheets 时回退为带 styleNonce 的 <style>（蓝图 11.5）', () => {
    // 沿原型链找到声明 adoptedStyleSheets 的那一层，暂时拿掉
    let owner: object | null = ShadowRoot.prototype;
    while (owner && !Object.prototype.hasOwnProperty.call(owner, 'adoptedStyleSheets')) owner = Object.getPrototypeOf(owner) as object | null;
    const desc = owner ? Object.getOwnPropertyDescriptor(owner, 'adoptedStyleSheets') : undefined;
    if (owner) Reflect.deleteProperty(owner, 'adoptedStyleSheets');
    try {
      const s = makeStage({ styleNonce: 'n0nce' });
      const styles = [...s.root().querySelectorAll('style')];
      expect(styles.length).toBe(2);
      for (const el of styles) expect(el.nonce).toBe('n0nce');
      expect(styles.map((el) => el.textContent).join('\n')).toContain('2147483000');
      s.stage.setModalYield(true, 1000);
      expect(styles.map((el) => el.textContent).join('\n')).toContain('z-index: 999');
    } finally {
      if (owner && desc) Object.defineProperty(owner, 'adoptedStyleSheets', desc);
    }
  });

  it('样式：:host 规则含 !important 与打印隐藏；模态退让动态改 z-index 并可恢复', () => {
    const s = makeStage();
    const root = s.root();
    const text = (): string => {
      const sheets = root.adoptedStyleSheets.length > 0 ? root.adoptedStyleSheets.map((sh) => [...sh.cssRules].map((r) => r.cssText).join('\n')) : [...root.querySelectorAll('style')].map((el) => el.textContent);
      return sheets.join('\n');
    };
    expect(text()).toContain('2147483000');
    expect(text()).toMatch(/@media print/);
    s.stage.setModalYield(true, 1000);
    expect(text()).toContain('z-index: 999');
    s.stage.setModalYield(false, null);
    expect(text()).toContain('2147483000');
    s.stage.dispose();
  });
});

describe('分层画布（蓝图 2.1、3.1）', () => {
  it('包围盒外扩 16px 并对齐 32px 网格；无效或完全出屏时为空', () => {
    const vp = { width: 1280, height: 800 };
    expect(surfaceRectFor({ x: 100, y: 100, width: 40, height: 60 }, vp)).toEqual({ x: 64, y: 64, width: 96, height: 128 });
    expect(surfaceRectFor({ x: Number.NaN, y: 0, width: 1, height: 1 }, vp).width).toBe(0);
    expect(surfaceRectFor({ x: 5000, y: 0, width: 10, height: 10 }, vp).width).toBe(0);
  });

  it('body 常驻，效果层惰性创建、按 fxUnder → body → fxOver 排列、闲置 200ms 后回收', () => {
    const s = makeStage();
    const surf = s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    const container = s.root().querySelector('.pawge-slot');
    surf.acquire('fxOver');
    surf.acquire('fxUnder');
    expect([...(container?.querySelectorAll('canvas') ?? [])].map((c) => c.dataset['layer'])).toEqual(['fxUnder', 'body', 'fxOver']);
    s.advance(100);
    surf.releaseIdle();
    expect(surf.liveLayers().length).toBe(2);
    surf.acquire('fxOver');
    s.advance(150);
    surf.releaseIdle();
    surf.releaseIdle(); // 重复调用无副作用
    expect(surf.liveLayers()).toEqual(['fxOver']);
    s.stage.dispose();
  });

  it('begin 设置画布物理像素（dpr 上限 2）与 translate3d 定位，返回已预置视口变换的上下文', () => {
    const s = makeStage();
    const surf = s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 3 });
    surf.setDpr(3);
    const ctx = surf.body.begin({ x: 100, y: 100, width: 40, height: 60 }) as CanvasRenderingContext2D;
    expect(surf.body.dpr).toBe(2);
    expect(surf.body.canvas.width).toBe(96 * 2);
    expect(surf.body.canvas.style.transform).toBe('translate3d(64px, 64px, 0)');
    expect(ctx).toBeDefined();
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
    s.stage.dispose();
  });
});

describe('穿透输入管线（蓝图 3.3）', () => {
  it('未命中宠物：事件原样到达宿主，且先经过让路检查', () => {
    const s = makeStage();
    const got: string[] = [];
    const onHost = (e: Event): void => {
      got.push(e.type);
    };
    for (const t of ['pointerdown', 'mousedown', 'click']) document.body.addEventListener(t, onHost);
    const e = pointer('pointerdown', { clientX: 10, clientY: 10 });
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(e.defaultPrevented).toBe(false);
    expect(got).toEqual(['pointerdown', 'mousedown', 'click']);
    expect(s.log.preempts).toEqual([{ x: 10, y: 10 }]);
    for (const t of ['pointerdown', 'mousedown', 'click']) document.body.removeEventListener(t, onHost);
    s.stage.dispose();
  });

  it('按在宠物上：pointerdown / mousedown / pointerup / click 都不到达宿主，产出 tap', () => {
    const s = makeStage({}, (x) => (x > 100 ? 'slot-0' : null));
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    const got: string[] = [];
    const onHost = (e: Event): void => {
      got.push(e.type);
    };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'click', 'contextmenu']) document.body.addEventListener(t, onHost);
    const down = pointer('pointerdown', { clientX: 200, clientY: 200 });
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    s.advance(50);
    pointer('pointerup', { clientX: 200, clientY: 200 });
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(down.defaultPrevented).toBe(true);
    expect(got).toEqual([]);
    expect(s.log.interactions.map((i) => i.event.type)).toEqual(['tap']);
    // 序列结束后的普通点击照常到达
    s.advance(600);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(got).toEqual(['click']);
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'click', 'contextmenu']) document.body.removeEventListener(t, onHost);
    s.stage.dispose();
  });

  it('松手后紧接着按别处：新的按下结束收尾窗口，那次点击照常到达宿主', () => {
    const s = makeStage({}, (x) => (x > 100 ? 'slot-0' : null));
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    const got: string[] = [];
    const onHost = (e: Event): void => {
      got.push(e.type);
    };
    for (const t of ['mousedown', 'click']) document.body.addEventListener(t, onHost);
    // 触屏按在宠物上（合成指针事件，后面没有兼容鼠标事件跟来）
    pointer('pointerdown', { clientX: 200, clientY: 200 });
    s.advance(50);
    pointer('pointerup', { clientX: 200, clientY: 200 });
    // 不到 0.5 秒就按别处
    s.advance(100);
    pointer('pointerdown', { clientX: 20, clientY: 20 });
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    pointer('pointerup', { clientX: 20, clientY: 20 });
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(got).toEqual(['mousedown', 'click']);
    for (const t of ['mousedown', 'click']) document.body.removeEventListener(t, onHost);
    s.stage.dispose();
  });

  describe('站在嵌进来的网页（iframe）前面：那儿按下去外面听不见，舞台替宠物垫几片接住', () => {
    interface Box {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }
    const at = { x: 100, y: 80, width: 60, height: 90 };
    const inside = (b: Box, x: number, y: number): boolean => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
    /** 垫着的几片合起来盖到哪儿 */
    const pads = (s: ReturnType<typeof makeStage>): Box[] =>
      [...s.root().querySelectorAll<HTMLElement>('.pawge-pad')].map((el) => {
        const [ox = 0, oy = 0] = (el.parentElement?.style.transform.match(/-?[\d.]+/g) ?? []).map(Number);
        const n = (v: string): number => Number.parseFloat(v);
        return { x: ox + n(el.style.left), y: oy + n(el.style.top), width: n(el.style.width), height: n(el.style.height) };
      });
    const covered = (s: ReturnType<typeof makeStage>, x: number, y: number): boolean => pads(s).some((p) => inside(p, x, y));

    /** happy-dom 不排版：框由测试给，越后面放的越靠前 */
    const placed: Array<{ readonly el: HTMLElement; readonly box: Box }> = [];
    const put = (tag: string, box: Box, into: ParentNode = document.body): HTMLElement => {
      const el = document.createElement(tag);
      el.getBoundingClientRect = () => ({ ...box, left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, toJSON: () => null });
      into.append(el);
      placed.push({ el, box });
      return el;
    };
    const stackAt = (root: Document | ShadowRoot) => (x: number, y: number): Element[] => placed.filter((p) => p.el.isConnected && p.el.getRootNode() === root && p.el.style.pointerEvents !== 'none' && inside(p.box, x, y)).map((p) => p.el).reverse();

    beforeEach(() => {
      Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: stackAt(document) });
    });
    afterEach(() => {
      for (const p of placed.splice(0)) p.el.remove();
      Reflect.deleteProperty(document, 'elementsFromPoint');
    });

    /** 身子画在 box() 里，点得中的是 hit 说的那些 */
    const rig = (box: () => Box | null, hit: (x: number, y: number) => boolean = (x, y) => {
      const b = box();
      return b !== null && inside(b, x, y);
    }): ReturnType<typeof makeStage> => {
      const s = makeStage({}, (x, y) => (hit(x, y) ? 'slot-0' : null), 'site', () => null, box);
      s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
      return s;
    };

    it('只垫身子和它重叠的那一块；跟着身子走，走开了、它没了就收起来', () => {
      const body = { ...at };
      const s = rig(() => body);
      s.frame();
      expect(pads(s)).toEqual([]);
      const el = put('iframe', { x: 120, y: 0, width: 400, height: 300 });
      s.frame(250);
      expect(covered(s, 125, 100)).toBe(true);
      expect(covered(s, 155, 165)).toBe(true);
      expect(covered(s, 110, 100)).toBe(false);
      body.x = 130;
      s.frame();
      expect(covered(s, 180, 100), '没到重新量的时候，也先跟着挪').toBe(true);
      s.frame(250);
      expect(covered(s, 135, 100)).toBe(true);
      expect(covered(s, 185, 100)).toBe(true);
      body.x = 600;
      s.frame();
      s.frame();
      expect(pads(s)).toEqual([]);
      body.x = 130;
      s.frame();
      expect(pads(s)).not.toEqual([]);
      el.remove();
      s.frame(250);
      expect(pads(s)).toEqual([]);
      s.stage.dispose();
    });

    it('照着身子的样子垫：透明的角上还是 iframe 自己的，高出头顶的那一截也接得住', () => {
      // 上半截只有中间一条（回形针、冠子），下半截是整个身子
      const s = rig(() => at, (x, y) => inside(at, x, y) && (y > 125 || (x > 122 && x < 138)));
      put('iframe', { x: 0, y: 0, width: 800, height: 600 });
      s.frame(250);
      expect(covered(s, 130, 85)).toBe(true);
      expect(covered(s, 104, 150)).toBe(true);
      expect(covered(s, 104, 85)).toBe(false);
      expect(covered(s, 156, 85)).toBe(false);
      s.stage.dispose();
    });

    it('按下去外面听得见的地方不垫：iframe 不接鼠标、被别的盖着，或者只被盖住一截', () => {
      const s = rig(() => at);
      const el = put('iframe', { x: 0, y: 0, width: 800, height: 600 });
      el.style.pointerEvents = 'none';
      s.frame(250);
      expect(pads(s)).toEqual([]);
      el.style.pointerEvents = '';
      s.frame(250);
      expect(pads(s)).not.toEqual([]);
      const bar = put('a', { x: 0, y: 130, width: 800, height: 60 });
      s.frame(250);
      expect(covered(s, 130, 100)).toBe(true);
      expect(covered(s, 130, 150), '盖在 iframe 上面的链接').toBe(false);
      bar.remove();
      put('div', { x: 0, y: 0, width: 800, height: 600 });
      s.frame(250);
      expect(pads(s)).toEqual([]);
      s.stage.dispose();
    });

    it('藏着的、统计用的小框不算，也不占名额', () => {
      const s = rig(() => at);
      for (let i = 0; i < 80; i++) put('object', { x: 110, y: 90, width: i % 2, height: i % 2 });
      s.frame(250);
      expect(pads(s)).toEqual([]);
      put('iframe', { x: 0, y: 0, width: 800, height: 600 });
      s.frame(250);
      expect(pads(s)).not.toEqual([]);
      s.stage.dispose();
    });

    it('页面上没有嵌着的网页时，不去描身子的样子', () => {
      let hits = 0;
      const s = rig(() => at, () => {
        hits += 1;
        return true;
      });
      for (let i = 0; i < 40; i++) s.frame(100);
      expect(hits).toBe(0);
      s.stage.dispose();
    });

    it('收起宠物、让开弹窗、挑地方、停放、撤下的时候都不垫', async () => {
      const s = rig(() => at);
      put('embed', { x: 0, y: 0, width: 800, height: 600 });
      const shown = (): void => {
        s.frame(250);
        expect(pads(s)).not.toEqual([]);
      };
      shown();
      s.stage.setModalYield(true, 1000);
      expect(pads(s)).toEqual([]);
      s.frame(250);
      expect(pads(s)).toEqual([]);
      s.stage.setModalYield(false, null);
      shown();
      const stop = new AbortController();
      const picked = s.stage.pickTarget([], { timeoutMs: 1000, signal: stop.signal });
      expect(pads(s)).toEqual([]);
      stop.abort();
      await picked;
      shown();
      s.stage.setSlotParked('slot-0', true);
      expect(pads(s)).toEqual([]);
      s.stage.setSlotParked('slot-0', false);
      shown();
      s.stage.releaseSlotSurfaces('slot-0');
      expect(pads(s)).toEqual([]);
      s.stage.dispose();
    });

    it('有东西正被拖着：马上收起来，放下了再垫；从 iframe 里拖起又放回里面的，外面听不见放下，过一阵也垫回来', () => {
      const s = rig(() => at);
      const el = put('iframe', { x: 0, y: 0, width: 800, height: 600 });
      const later = put('b', { x: 0, y: 700, width: 80, height: 40 });
      const drag = (type: string, target: Element): void => void target.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
      const shown = (ms: number): boolean => {
        s.advance(ms);
        s.frame();
        return pads(s).length > 0;
      };
      expect(shown(250)).toBe(true);
      pointer('pointerover', { clientX: 10, clientY: 710, target: later });
      drag('dragenter', later);
      expect(pads(s)).toEqual([]);
      expect(shown(60_000), '拖多久都不挡着').toBe(false);
      drag('dragend', later);
      expect(shown(250)).toBe(true);
      // 窗口外面拖来的文件：放下以后鼠标一动，就是刚进来
      drag('dragenter', document.body);
      expect(shown(60_000)).toBe(false);
      pointer('pointerover', { clientX: 500, clientY: 100, target: el });
      expect(shown(250)).toBe(true);
      drag('dragenter', s.stage.hostElement);
      expect(pads(s)).toEqual([]);
      expect(shown(2000)).toBe(false);
      expect(shown(4000)).toBe(true);
      s.stage.dispose();
    });

    it('Shadow 里的 iframe：没有鼠标进去过也认得出来；鼠标一进去就算离开了宠物', () => {
      const s = rig(() => at);
      const host = put('div', { x: 0, y: 0, width: 800, height: 600 });
      const shadow = host.attachShadow({ mode: 'open' });
      const inner = put('iframe', { x: 0, y: 0, width: 800, height: 600 }, shadow);
      Object.defineProperty(shadow, 'elementsFromPoint', { configurable: true, value: stackAt(shadow) });
      s.frame(1100);
      s.frame(250);
      expect(pads(s)).not.toEqual([]);
      pointer('pointermove', { clientX: 130, clientY: 100 });
      s.frame();
      pointer('pointermove', { clientX: 131, clientY: 100 });
      pointer('pointerover', { clientX: 130, clientY: 100, target: inner });
      s.frame();
      expect(s.log.interactions.map((i) => i.event.type)).toEqual(['hoverStart', 'hoverEnd']);
      s.stage.dispose();
    });

    describe('按下以后', () => {
      const pressed = (kind: 'mouse' | 'touch'): { s: ReturnType<typeof makeStage>; pad: Element; view: HTMLElement; held: number[] } => {
        const s = rig(() => at);
        put('iframe', { x: 0, y: 0, width: 800, height: 600 });
        s.frame(250);
        const pad = s.root().querySelector('.pawge-pad');
        const view = s.root().querySelector<HTMLElement>('.pawge-viewport');
        if (!pad || !view) throw new Error('没有垫');
        const held: number[] = [];
        view.setPointerCapture = (id) => void held.push(id);
        pointer('pointerdown', { clientX: 130, clientY: 100, buttons: 1, pointerType: kind, target: pad });
        return { s, pad, view, held };
      };

      it('马上把指针留住：手一滑松在旁边的 iframe 里，外面也听得见；画面里没有 iframe 就等拎起来再说', () => {
        const { s, held, view } = pressed('mouse');
        expect(held).toEqual([1]);
        expect(view.hasAttribute('data-capturing'), '还没拎起来，不挡着网页').toBe(false);
        pointer('pointerup', { clientX: 130, clientY: 100 });
        for (const p of placed.splice(0)) p.el.remove();
        s.frame(250);
        pointer('pointerdown', { clientX: 130, clientY: 100, buttons: 1 });
        expect(held).toEqual([1]);
        s.stage.dispose();
      });

      it('手指按着的那一片换给了舞台，不当成松手，接着拖得动', () => {
        const { s, pad, view } = pressed('touch');
        pointer('pointermove', { clientX: 160, clientY: 100, buttons: 1, pointerType: 'touch', target: pad });
        pad.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, composed: true, pointerId: 1, pointerType: 'touch' }));
        pointer('pointermove', { clientX: 200, clientY: 100, buttons: 1, pointerType: 'touch', target: view });
        expect(s.log.interactions.map((i) => i.event.type)).toEqual(['grabStart', 'dragMove', 'dragMove']);
        view.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, composed: true, pointerId: 1, pointerType: 'touch' }));
        expect(s.log.interactions.at(-1)?.event.type).toBe('throwRelease');
        s.stage.dispose();
      });

      it('鼠标在听不见的地方松开了：回来时一个键都没按着，就放下，不一直粘在鼠标上', () => {
        const { s } = pressed('mouse');
        pointer('pointermove', { clientX: 160, clientY: 100, buttons: 1 });
        pointer('pointermove', { clientX: 300, clientY: 200, buttons: 0 });
        expect(s.log.interactions.map((i) => i.event.type)).toEqual(['grabStart', 'dragMove', 'throwRelease']);
        s.stage.dispose();
      });
    });

    it('滚轮停在宠物身上：iframe 放在网页自己会滚的一栏里，就替它滚那一栏；滚到头了、没有这样的一栏，照常滚整页', () => {
      const s = rig(() => at);
      const column = put('main', { x: 0, y: 0, width: 800, height: 600 });
      column.style.overflowY = 'auto';
      Object.defineProperties(column, { scrollHeight: { value: 2000 }, clientHeight: { value: 600 }, scrollTop: { value: 0, writable: true } });
      column.scrollBy = (o?: ScrollToOptions | number) => {
        if (typeof o === 'object') column.scrollTop += o.top ?? 0;
      };
      put('iframe', { x: 0, y: 0, width: 800, height: 600 }, column);
      const turn = (deltaY: number, more: WheelEventInit = {}): boolean => {
        // 上一下滚过以后让开了：鼠标去别处转一圈再回来
        pointer('pointerover', { clientX: 900, clientY: 100, target: document.body });
        s.frame(250);
        const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, deltaY, ...more });
        // happy-dom 的滚轮事件没有位置
        Object.defineProperties(e, { clientX: { value: 130 }, clientY: { value: 100 }, ctrlKey: { value: more.ctrlKey ?? false } });
        s.root().querySelector('.pawge-pad')?.dispatchEvent(e);
        return e.defaultPrevented;
      };
      expect(turn(120)).toBe(true);
      expect(column.scrollTop).toBe(120);
      expect(turn(3, { deltaMode: 1 })).toBe(true);
      expect(column.scrollTop).toBe(168);
      expect(turn(120, { ctrlKey: true }), '按着 Ctrl 是放大网页').toBe(false);
      column.scrollTop = 1400;
      expect(turn(120)).toBe(false);
      expect(column.scrollTop).toBe(1400);
      s.stage.dispose();
    });

    it('在宠物身上滚过底下的 iframe：让开，接下来的滚轮归它；鼠标到了别处再垫上，一直没动静的过一阵也垫回来', () => {
      const s = rig(() => at);
      const el = put('iframe', { x: 0, y: 0, width: 800, height: 600 });
      const shown = (ms: number): boolean => {
        s.advance(ms);
        s.frame();
        return pads(s).length > 0;
      };
      const wheel = (): void => {
        const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, deltaY: 120 });
        Object.defineProperties(e, { clientX: { value: 130 }, clientY: { value: 100 } });
        s.root().querySelector('.pawge-pad')?.dispatchEvent(e);
        expect(e.defaultPrevented).toBe(false);
      };
      expect(shown(250)).toBe(true);
      wheel();
      expect(shown(16)).toBe(false);
      pointer('pointerover', { clientX: 130, clientY: 100, target: el });
      expect(shown(2000)).toBe(false);
      pointer('pointerover', { clientX: 900, clientY: 100, target: document.body });
      expect(shown(250)).toBe(true);
      wheel();
      expect(shown(2000)).toBe(false);
      expect(shown(4000)).toBe(true);
      s.stage.dispose();
    });

    it('鼠标停在垫着的上面，卡片带着宠物抬起来一点：垫着的不跟，鼠标不会一会儿在上面一会儿不在；挪远了、鼠标走了再跟', () => {
      const body = { ...at };
      const s = rig(() => body);
      const el = put('iframe', { x: 0, y: 0, width: 800, height: 600 });
      s.frame(250);
      const foot = (): number => Math.max(...pads(s).map((p) => p.y + p.height));
      const rest = foot();
      const pad = s.root().querySelector('.pawge-pad');
      if (!pad) throw new Error('没有垫');
      pointer('pointerover', { clientX: 130, clientY: 165, target: pad });
      body.y -= 10;
      s.frame();
      s.frame(250);
      expect(foot()).toBe(rest);
      body.y -= 30;
      s.frame();
      s.frame(250);
      expect(foot()).toBeCloseTo(rest - 40, 0);
      body.y += 10;
      s.frame(250);
      expect(foot()).toBeCloseTo(rest - 40, 0);
      pointer('pointerout', { clientX: 130, clientY: 165, target: pad });
      pointer('pointerover', { clientX: 130, clientY: 400, target: el });
      s.frame(250);
      expect(foot()).toBeCloseTo(rest - 30, 0);
      s.stage.dispose();
    });

    it('鼠标一直在垫着的上面，宠物换了地方：照新地方重描，不在 iframe 前面的那一截收起来，不挡旁边的链接', () => {
      const body = { ...at };
      const s = rig(() => body);
      put('iframe', { x: 0, y: 0, width: 400, height: 600 });
      s.frame(250);
      const pad = s.root().querySelector('.pawge-pad');
      if (!pad) throw new Error('没有垫');
      pointer('pointerover', { clientX: 130, clientY: 120, target: pad });
      body.x = 370;
      s.frame();
      s.frame(250);
      s.frame();
      expect(covered(s, 385, 120)).toBe(true);
      expect(covered(s, 420, 120), 'iframe 外面的链接').toBe(false);
      s.stage.dispose();
    });

    it('拎着宠物滚滚轮：不用让开，一放下就又点得到它', () => {
      const body = { ...at };
      const s = rig(() => body);
      put('iframe', { x: 0, y: 0, width: 800, height: 600 });
      s.frame(250);
      pointer('pointerdown', { clientX: 130, clientY: 120, buttons: 1 });
      s.frame(16);
      pointer('pointermove', { clientX: 200, clientY: 120, buttons: 1 });
      s.frame(16);
      expect(s.log.interactions.map((i) => i.event.type)).toContain('grabStart');
      const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, deltaY: 120 });
      Object.defineProperties(e, { clientX: { value: 130 }, clientY: { value: 100 } });
      s.root().querySelector('.pawge-pad')?.dispatchEvent(e);
      s.frame(16);
      expect(pads(s)).not.toEqual([]);
      pointer('pointerup', { clientX: 200, clientY: 120 });
      s.frame(250);
      expect(covered(s, 130, 120)).toBe(true);
      s.stage.dispose();
    });
  });

  it('菜单开着时按住另一只宠物：菜单关掉，不留在页面上', () => {
    const s = makeStage({ chrome: new DefaultChrome() }, (x) => (x > 100 ? 'slot-0' : null));
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    s.stage.openMenu(10, 10, [{ id: 'a', label: 'A', onSelect: () => undefined }], { theme: 'light', via: 'pointer' });
    const menu = (): Element | null => s.stage.hostElement.shadowRoot?.querySelector('[role="menu"]') ?? null;
    expect(menu()).not.toBeNull();
    pointer('pointerdown', { clientX: 200, clientY: 200 });
    expect(menu()).toBeNull();
    pointer('pointerup', { clientX: 200, clientY: 200 });
    s.stage.dispose();
  });

  it('右键宠物：请求菜单，浏览器原生菜单被吞掉', () => {
    const s = makeStage({}, () => 'slot-0');
    pointer('pointerdown', { clientX: 50, clientY: 60, button: 2 });
    const ctx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    document.body.dispatchEvent(ctx);
    expect(ctx.defaultPrevented).toBe(true);
    expect(s.log.menus).toEqual([{ slotId: 'slot-0', x: 50, y: 60, via: 'pointer' }]);
    s.stage.dispose();
  });

  describe('宠物的菜单和浏览器的右键菜单不同时出来', () => {
    const native = (target: EventTarget = document.body): boolean => {
      const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true });
      target.dispatchEvent(e);
      return !e.defaultPrevented;
    };

    it('Windows 上右键松手时先来 auxclick、再来 contextmenu：两个都拦下', () => {
      const s = makeStage({}, () => 'slot-0');
      const heard: string[] = [];
      const onHost = (e: Event): void => {
        heard.push(e.type);
      };
      const types = ['mousedown', 'mouseup', 'auxclick', 'contextmenu'] as const;
      for (const t of types) document.body.addEventListener(t, onHost);
      pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2 });
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 }));
      s.advance(90);
      pointer('pointerup', { clientX: 50, clientY: 60, button: 2 });
      for (const t of ['mouseup', 'auxclick']) document.body.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 2 }));
      expect(native()).toBe(false);
      expect(heard).toEqual([]);
      expect(s.log.menus).toHaveLength(1);
      for (const t of types) document.body.removeEventListener(t, onHost);
      s.stage.dispose();
    });

    it('按住再久才松手也拦得住；松手以后过一会儿，别处的照常', () => {
      const s = makeStage({}, (x) => (x > 40 ? 'slot-0' : null));
      const heard: string[] = [];
      const onHost = (e: Event): void => {
        heard.push(e.type);
      };
      document.body.addEventListener('pointerup', onHost);
      pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2 });
      s.advance(3000);
      pointer('pointerup', { clientX: 50, clientY: 60, button: 2 });
      expect(native()).toBe(false);
      expect(heard).toEqual([]);
      s.advance(600);
      expect(native()).toBe(true);
      expect(s.log.menus).toHaveLength(1);
      document.body.removeEventListener('pointerup', onHost);
      s.stage.dispose();
    });

    it('右键按在宠物上、到窗口外面才松手：回来以后，网页别处的右键菜单照常', () => {
      const s = makeStage({}, (x) => (x > 40 ? 'slot-0' : null));
      pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2 });
      s.advance(3000);
      pointer('pointermove', { clientX: 10, clientY: 10, buttons: 0 });
      s.advance(600);
      expect(native()).toBe(true);
      // 没听见松手、也没听见移动，直接按在别处
      pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2 });
      s.advance(3000);
      pointer('pointerdown', { clientX: 10, clientY: 10, button: 2, buttons: 2 });
      expect(native()).toBe(true);
      s.stage.dispose();
    });

    it('连点两次右键，第二下落在宠物的菜单上：浏览器的菜单不出来，宠物的菜单还在', () => {
      const s = makeStage({ chrome: new DefaultChrome() }, (x) => (x > 40 ? 'slot-0' : null));
      s.stage.openMenu(10, 10, [{ id: 'a', label: 'A', onSelect: () => undefined }], { theme: 'light', via: 'pointer' });
      const item = s.root().querySelector('[role="menuitem"]');
      if (!item) throw new Error('菜单没有打开');
      pointer('pointerdown', { clientX: 12, clientY: 12, button: 2, buttons: 2, target: item });
      expect(native(item)).toBe(false);
      expect(s.root().querySelector('[role="menu"]')).not.toBeNull();
      s.stage.dispose();
    });

    it('macOS 上按着 Control 点宠物：打开宠物的菜单，不当成点一下，也不拎起来', () => {
      const s = makeStage({}, () => 'slot-0');
      pointer('pointerdown', { clientX: 50, clientY: 60, button: 0, buttons: 1, ctrlKey: true });
      expect(native()).toBe(false);
      s.frame(400);
      pointer('pointermove', { clientX: 90, clientY: 60, buttons: 1 });
      pointer('pointerup', { clientX: 90, clientY: 60 });
      expect(s.log.menus).toEqual([{ slotId: 'slot-0', x: 50, y: 60, via: 'pointer' }]);
      expect(s.log.interactions).toEqual([]);
      s.stage.dispose();
    });

    it('右键点气泡，等于右键点说话的那只；左键点在气泡上照样归网页', () => {
      const s = makeStage({ chrome: Object.assign(new DefaultChrome(), { bubbleAt: (x: number) => (x > 40 ? 'slot-1' : null) }) });
      pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2 });
      expect(native()).toBe(false);
      expect(s.log.menus).toEqual([{ slotId: 'slot-1', x: 50, y: 60, via: 'pointer' }]);
      pointer('pointerup', { clientX: 50, clientY: 60, button: 2 });
      expect(pointer('pointerdown', { clientX: 50, clientY: 60 }).defaultPrevented).toBe(false);
      pointer('pointerup', { clientX: 50, clientY: 60 });
      s.stage.dispose();
    });

    it('手指长按气泡（系统这时才说要菜单）：出宠物的菜单，浏览器的不出来', () => {
      const s = makeStage({ chrome: Object.assign(new DefaultChrome(), { bubbleAt: () => 'slot-1' }) });
      pointer('pointerdown', { clientX: 50, clientY: 60, pointerType: 'touch' });
      expect(native()).toBe(false);
      expect(s.log.menus).toHaveLength(1);
      s.stage.dispose();
    });

    it('宠物刚从这儿走开：右键仍算点中它，左键不算', () => {
      const s = makeStage({}, () => null, 'site', (x) => (x > 40 ? 'slot-0' : null));
      expect(pointer('pointerdown', { clientX: 50, clientY: 60 }).defaultPrevented).toBe(false);
      pointer('pointerup', { clientX: 50, clientY: 60 });
      expect(pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2 }).defaultPrevented).toBe(true);
      expect(native()).toBe(false);
      s.stage.dispose();
    });

    it('正挑地方时按右键：不挑了；按在宠物身上就打开它的菜单', async () => {
      for (const onPet of [false, true]) {
        const s = makeStage({}, () => (onPet ? 'slot-0' : null));
        const picked = s.stage.pickTarget([{ id: 'p1' as never, rect: { x: 10, y: 10, width: 100, height: 40 }, ok: true }], { timeoutMs: 5000, signal: new AbortController().signal });
        const layer = s.root().querySelector('.pawge-target-layer');
        if (!layer) throw new Error('没有拦截层');
        pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2, target: layer });
        expect(native(layer)).toBe(false);
        expect(await picked).toBeNull();
        expect(s.log.menus).toHaveLength(onPet ? 1 : 0);
        s.stage.dispose();
      }
    });

    it('手写笔的侧键和右键一样，打开宠物的菜单', () => {
      const s = makeStage({}, () => 'slot-0');
      pointer('pointerdown', { clientX: 50, clientY: 60, button: 2, buttons: 2, pointerType: 'pen' });
      expect(native()).toBe(false);
      expect(s.log.menus).toHaveLength(1);
      s.stage.dispose();
    });
  });

  it('双击宠物：网页也收不到 dblclick；双击别处照常', () => {
    const s = makeStage({}, (x) => (x > 100 ? 'slot-0' : null));
    const heard = vi.fn();
    document.body.addEventListener('dblclick', heard);
    const twice = (x: number): void => {
      for (const n of [1, 2]) {
        pointer('pointerdown', { clientX: x, clientY: 50 });
        s.advance(40);
        pointer('pointerup', { clientX: x, clientY: 50 });
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: n }));
      }
      document.body.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }));
    };
    twice(200);
    expect(heard).not.toHaveBeenCalled();
    twice(20);
    expect(heard).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('dblclick', heard);
    s.stage.dispose();
  });

  it('拎着宠物的时候，网页脚本自己点的按钮照样管用', () => {
    const s = makeStage({}, () => 'slot-0');
    const button = document.createElement('button');
    document.body.append(button);
    const heard = vi.fn();
    button.addEventListener('click', heard);
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 140, clientY: 100, buttons: 1 });
    button.click();
    expect(heard).toHaveBeenCalledTimes(1);
    pointer('pointerup', { clientX: 140, clientY: 100 });
    button.remove();
    s.stage.dispose();
  });

  it('拎在手里的那只画在别的宠物前面，松手就放回去；气泡和菜单还在它上面', () => {
    const s = makeStage({}, () => 'slot-0');
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    s.stage.allocateSlotSurfaces('slot-1', 'canvas2d');
    const z = (sel: string): number => {
      const el = s.root().querySelector(sel);
      return el ? Number(getComputedStyle(el).zIndex) || 0 : NaN;
    };
    const [held, other] = ['[data-slot="slot-0"]', '[data-slot="slot-1"]'] as const;
    expect(z(held)).toBe(z(other));
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 120, clientY: 100, buttons: 1 });
    expect(z(held)).toBeGreaterThan(z(other));
    expect(z('.pawge-chrome-layer')).toBeGreaterThan(z(held));
    pointer('pointerup', { clientX: 120, clientY: 100 });
    expect(z(held)).toBe(z(other));
    s.stage.dispose();
  });

  it('拖拽：开启瞬态捕获，松手 / 失焦后立即复位 pointer-events', () => {
    const s = makeStage({}, () => 'slot-0');
    const vp = s.root().querySelector('.pawge-viewport');
    pointer('pointerdown', { clientX: 100, clientY: 100 });
    pointer('pointermove', { clientX: 120, clientY: 100, buttons: 1 });
    expect(vp?.hasAttribute('data-capturing')).toBe(true);
    expect(s.log.interactions.map((i) => i.event.type)).toEqual(['grabStart', 'dragMove']);
    window.dispatchEvent(new Event('blur'));
    expect(vp?.hasAttribute('data-capturing')).toBe(false);
    expect(s.log.interactions.at(-1)?.event).toMatchObject({ type: 'throwRelease', vx: 0, vy: 0 });
    s.stage.dispose();
  });

  it('唯一的非被动 touchstart：只在命中宠物时阻止默认行为', () => {
    const s = makeStage({}, (x) => (x > 100 ? 'slot-0' : null));
    const touch = (x: number): TouchEvent => {
      const t = new TouchEvent('touchstart', { bubbles: true, cancelable: true, changedTouches: [{ clientX: x, clientY: 10, identifier: 1, target: document.body } as unknown as Touch] });
      document.body.dispatchEvent(t);
      return t;
    };
    expect(touch(10).defaultPrevented).toBe(false);
    expect(touch(200).defaultPrevented).toBe(true);
    s.stage.dispose();
  });

  it('按在宠物上的手指，从按下到抬起网页都听不见；同时按着网页的另一根照常', () => {
    const s = makeStage({}, (x) => (x > 100 ? 'slot-0' : null));
    const heard: string[] = [];
    const types = ['touchstart', 'touchmove', 'touchend'] as const;
    const onHost = (e: Event): void => {
      heard.push(`${e.type}${String((e as TouchEvent).changedTouches[0]?.identifier)}`);
    };
    for (const type of types) document.body.addEventListener(type, onHost);
    const touch = (type: string, identifier: number, x: number): void => {
      document.body.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, changedTouches: [{ clientX: x, clientY: 10, identifier, target: document.body } as unknown as Touch] }));
    };
    touch('touchstart', 1, 200);
    touch('touchstart', 2, 10);
    touch('touchmove', 1, 20);
    touch('touchmove', 2, 300);
    touch('touchend', 1, 20);
    touch('touchend', 2, 300);
    expect(heard).toEqual(['touchstart2', 'touchmove2', 'touchend2']);
    // 编号会重用：抬起以后，这个编号就不再是宠物的
    touch('touchstart', 1, 10);
    expect(heard.at(-1)).toBe('touchstart1');
    for (const type of types) document.body.removeEventListener(type, onHost);
    s.stage.dispose();
  });

  it('拎着时底下的元素被网页删掉，抬手那一下没人听见：下一根手指照样归网页', () => {
    const s = makeStage({}, (x) => (x > 100 ? 'slot-0' : null));
    const under = document.body.appendChild(document.createElement('div'));
    const touch = (type: string, x: number, target: Element, down: boolean): void => {
      const t = { clientX: x, clientY: 10, identifier: 0, target } as unknown as Touch;
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: down ? [t] : [], changedTouches: [t] }));
    };
    touch('touchstart', 200, under, true);
    under.remove();
    touch('touchend', 200, under, false);
    const heard: string[] = [];
    const onHost = (e: Event): void => void heard.push(e.type);
    for (const type of ['touchstart', 'touchmove', 'touchend']) document.body.addEventListener(type, onHost);
    touch('touchstart', 10, document.body, true);
    touch('touchmove', 20, document.body, true);
    touch('touchend', 20, document.body, false);
    for (const type of ['touchstart', 'touchmove', 'touchend']) document.body.removeEventListener(type, onHost);
    expect(heard).toEqual(['touchstart', 'touchmove', 'touchend']);
    s.stage.dispose();
  });

  it('两根手指是要放大网页：不拦，拎着的宠物也放下', () => {
    const s = makeStage({}, (x) => (x > 100 ? 'slot-0' : null));
    const at = (identifier: number, x: number): Touch => ({ clientX: x, clientY: 10, identifier, target: document.body }) as unknown as Touch;
    pointer('pointerdown', { clientX: 200, clientY: 10, pointerType: 'touch' });
    document.body.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [at(1, 200)], changedTouches: [at(1, 200)] }));
    pointer('pointermove', { clientX: 230, clientY: 10, pointerType: 'touch', buttons: 1 });
    const second = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [at(1, 230), at(2, 210)], changedTouches: [at(2, 210)] });
    document.body.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
    expect(s.log.interactions.at(-1)?.event).toMatchObject({ type: 'throwRelease', vx: 0, vy: 0 });
    s.stage.dispose();
  });

  it('悬停检测合并到每帧至多一次', () => {
    let calls = 0;
    const s = makeStage({}, () => {
      calls++;
      return 'slot-0';
    });
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    for (let i = 0; i < 10; i++) pointer('pointermove', { clientX: 100 + i, clientY: 100 });
    s.frame();
    expect(calls).toBe(1);
    expect(s.log.interactions.map((i) => i.event.type)).toEqual(['hoverStart']);
    s.stage.dispose();
  });

  it('快捷键：焦点在可编辑区时不触发', () => {
    const s = makeStage({ hotkeys: { toggleVisible: 'Alt+Shift+P', openMenu: null } });
    const press = (): void => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'P', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    };
    press();
    expect(s.log.hotkeys).toEqual(['toggleVisible']);
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    press();
    expect(s.log.hotkeys).toEqual(['toggleVisible']);
    input.remove();
    s.stage.dispose();
  });
});

describe('帧率、可见性与生命周期（蓝图 3.4、11.1）', () => {
  it('隐藏时停 rAF，恢复后继续；页面生命周期转交 core', () => {
    const s = makeStage();
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    expect(s.rafPending).toBe(true);
    s.frame();
    expect(s.log.frames.length).toBe(1);
    s.stage.setVisible(false);
    expect(s.rafPending).toBe(false);
    expect(s.stage.frameTier).toBe('hidden');
    s.stage.setVisible(true);
    expect(s.rafPending).toBe(true);
    window.dispatchEvent(new Event('beforeprint'));
    window.dispatchEvent(new Event('pagehide'));
    expect(s.log.lifecycle).toEqual(['beforeprint', 'pagehide']);
    s.stage.dispose();
  });

  it('隐私面纱以槽位容器 opacity 施加', () => {
    const s = makeStage();
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    s.stage.setSlotVeil('slot-0', 0.2);
    const slot = s.root().querySelector<HTMLElement>('.pawge-slot');
    expect(slot?.style.opacity).toBe('0.2');
    s.stage.setSlotVeil('slot-0', 1);
    expect(slot?.style.opacity).toBe('');
    s.stage.dispose();
  });

  it('停放槽位：容器不显示（display: none），取消停放后恢复', () => {
    const s = makeStage();
    s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
    const slot = s.root().querySelector<HTMLElement>('.pawge-slot');
    if (!slot) throw new Error('slot missing');
    s.stage.setSlotParked('slot-0', true);
    expect(getComputedStyle(slot).display).toBe('none');
    s.stage.setSlotParked('slot-0', false);
    expect(getComputedStyle(slot).display).not.toBe('none');
    s.stage.setSlotParked('missing', true);
    s.stage.dispose();
  });

  it('WebGL 槽位反复分配与回收：监听随画布撤掉；上下文进池复用，30 轮只建 1 个，舞台销毁时全部交还（P4.4）', () => {
    const restoreGL = stubWebGL2();
    const s = makeStage();
    const guard = installLeakGuard();
    try {
      for (let i = 0; i < 30; i++) {
        const surf = s.stage.allocateSlotSurfaces('slot-0', i % 2 === 0 ? 'webgl2' : 'canvas2d');
        surf.acquire('fxOver');
        s.stage.releaseSlotSurfaces('slot-0');
      }
      // 两个槽位同时用 3D：池里只有一张，第二个槽位新建
      s.stage.allocateSlotSurfaces('slot-a', 'webgl2');
      s.stage.allocateSlotSurfaces('slot-b', 'webgl2');
      expect(restoreGL.created()).toBe(2);
      s.stage.releaseSlotSurfaces('slot-a');
      s.stage.releaseSlotSurfaces('slot-b');
      expect(restoreGL.lost()).toBe(0);
    } finally {
      guard.restore();
      expect(guard.outstanding(), guard.listeners().join(', ')).toEqual({});
      s.stage.dispose();
      expect(restoreGL.lost()).toBe(2);
      restoreGL.restore();
    }
  });

  it('拿不到 WebGL2 上下文时分配即以 ERR_SURFACE_UNAVAILABLE 失败，不留半成品画布，也没在页面里进出过', () => {
    const s = makeStage();
    const watch = new MutationObserver(() => undefined);
    watch.observe(s.root(), { childList: true, subtree: true });
    expect(() => s.stage.allocateSlotSurfaces('slot-0', 'webgl2')).toThrow(expect.objectContaining({ code: 'ERR_SURFACE_UNAVAILABLE' }) as Error);
    expect(watch.takeRecords()).toEqual([]);
    watch.disconnect();
    expect(s.root().querySelectorAll('.pawge-slot').length).toBe(0);
    expect(s.root().querySelectorAll('canvas').length).toBe(0);
    s.stage.dispose();
  });

  it('销毁后零残留：监听器、定时器、DOM', () => {
    const guard = installLeakGuard();
    try {
      const s = makeStage({ chrome: new DefaultChrome(), hotkeys: { toggleVisible: 'Alt+P', openMenu: 'Alt+M' } });
      const surf = s.stage.allocateSlotSurfaces('slot-0', 'canvas2d');
      surf.acquire('fxOver');
      s.stage.showBubble({ slotId: 'slot-0', anchorX: 100, anchorY: 100, text: 'hi', theme: 'light', durationMs: 3000 }, []);
      s.stage.openMenu(10, 10, [{ id: 'a', label: 'A', onSelect: () => undefined }], { theme: 'light', via: 'pointer' });
      s.stage.dispose();
      expect(document.querySelector(STAGE_HOST_TAG)).toBeNull();
    } finally {
      guard.restore();
      expect(guard.outstanding(), guard.listeners().join(', ')).toEqual({});
    }
  });
});

describe('DefaultChrome 气泡跟随', () => {
  it('moveBubble 把气泡平移到新锚点，尾巴仍指着锚点；已在收起的气泡不再移动', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    chrome.showBubble({ slotId: 's', anchorX: 200, anchorY: 300, text: 'hi', theme: 'light', durationMs: 0 }, []);
    const el = layer.querySelector<HTMLElement>('.pawge-bubble');
    if (!el) throw new Error('no bubble');
    const left0 = parseFloat(el.style.left);
    const top0 = parseFloat(el.style.top);
    chrome.moveBubble('s', 260, 250);
    expect(parseFloat(el.style.left)).toBeCloseTo(left0 + 60, 5);
    expect(parseFloat(el.style.top)).toBeCloseTo(top0 - 50, 5);
    chrome.hideBubble('s');
    const left1 = el.style.left;
    chrome.moveBubble('s', 500, 500);
    expect(el.style.left).toBe(left1);
    chrome.dispose();
    layer.remove();
  });
});

describe('DefaultChrome 气泡不出浮层', () => {
  it('锚点贴着右边、左边时，气泡连同描边和右下硬投影都留在浮层里，离边至少 12px', () => {
    // happy-dom 不排版：浮层 390px 宽（手机），气泡量出来 180 × 30
    const proto = HTMLElement.prototype;
    const ow = Object.getOwnPropertyDescriptor(proto, 'offsetWidth');
    const oh = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
    Object.defineProperty(proto, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 180 : 390; } });
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 30 : 844; } });
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    try {
      chrome.mount(layer);
      for (const anchorX of [385, 4]) {
        chrome.showBubble({ slotId: 's', anchorX, anchorY: 400, text: '嘘……我只是路过这页', theme: 'light', durationMs: 0 }, []);
        const el = layer.querySelector<HTMLElement>('.pawge-bubble[data-shown]');
        if (!el) throw new Error('no bubble');
        const left = parseFloat(el.style.left);
        // box-shadow：1.5px 描边四周都有，硬投影再往右下 2.5px
        expect(left - 1.5).toBeGreaterThanOrEqual(12 - 0.01);
        expect(left + 180 + 4).toBeLessThanOrEqual(390 - 12 + 0.01);
        chrome.moveBubble('s', anchorX, 380);
        expect(parseFloat(el.style.left)).toBeCloseTo(left, 5);
      }
    } finally {
      chrome.dispose();
      layer.remove();
      if (ow) Object.defineProperty(proto, 'offsetWidth', ow);
      if (oh) Object.defineProperty(proto, 'offsetHeight', oh);
    }
  });
});

describe('DefaultChrome 头顶放不下、和别的气泡叠在一起', () => {
  it('宠物贴着上沿：气泡放在头旁边、不带尾巴，不掉到锚点下面；可省的话不说；可省的话和别的气泡叠着也不说', () => {
    const proto = HTMLElement.prototype;
    const ow = Object.getOwnPropertyDescriptor(proto, 'offsetWidth');
    const oh = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
    Object.defineProperty(proto, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 160 : 1280; } });
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 30 : 800; } });
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    try {
      chrome.mount(layer);
      chrome.showBubble({ slotId: 's', anchorX: 400, anchorY: 30, text: '记住这一页', theme: 'light', durationMs: 0 }, []);
      const el = layer.querySelector<HTMLElement>('.pawge-bubble[data-shown]');
      if (!el) throw new Error('no bubble');
      expect(el.hasAttribute('data-side')).toBe(true);
      expect(parseFloat(el.style.top)).toBeLessThan(30);
      expect(parseFloat(el.style.left)).toBeGreaterThan(400);
      chrome.showBubble({ slotId: 'q', anchorX: 700, anchorY: 30, text: '嗯……', theme: 'light', durationMs: 0, optional: true }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"]')).toBeNull();
      // 两只挨着：可省的那句和已经在说的那句叠在一起，就不说
      chrome.showBubble({ slotId: 'a', anchorX: 900, anchorY: 400, text: '这行是重点', theme: 'light', durationMs: 0 }, []);
      chrome.showBubble({ slotId: 'b', anchorX: 930, anchorY: 400, text: '尾巴倒挂', theme: 'light', durationMs: 0, optional: true }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="a"]')).not.toBeNull();
      expect(layer.querySelector('.pawge-bubble[data-slot="b"]')).toBeNull();
      // 两句都必说：上下摞开，上面那个的尾巴（伸出 24px）也不戳进下面那个
      chrome.showBubble({ slotId: 'b', anchorX: 930, anchorY: 400, text: '尾巴倒挂', theme: 'light', durationMs: 0 }, []);
      const topOf = (slot: string): number => parseFloat(layer.querySelector<HTMLElement>(`.pawge-bubble[data-slot="${slot}"]`)?.style.top ?? '');
      const height = layer.querySelector<HTMLElement>('.pawge-bubble[data-slot="b"]')?.offsetHeight ?? 0;
      expect(topOf('a') - topOf('b') - height).toBeGreaterThanOrEqual(24);
      // 反过来：别的宠物正说着可省的话，必说的话压上来，闲话收起
      chrome.showBubble({ slotId: 'c', anchorX: 400, anchorY: 600, text: '嗯，今天天气不错', theme: 'light', durationMs: 0, optional: true }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="c"][data-shown]')).not.toBeNull();
      chrome.showBubble({ slotId: 'd', anchorX: 420, anchorY: 600, text: '记住这一页', theme: 'light', durationMs: 0 }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="d"][data-shown]')).not.toBeNull();
      expect(layer.querySelector('.pawge-bubble[data-slot="c"][data-shown]')).toBeNull();
    } finally {
      chrome.dispose();
      layer.remove();
      if (ow) Object.defineProperty(proto, 'offsetWidth', ow);
      if (oh) Object.defineProperty(proto, 'offsetHeight', oh);
    }
  });
});

describe('DefaultChrome 气泡避开正文', () => {
  it('锚点上方左边是一行字：气泡往右挪到空白处，尾巴仍指着锚点；跟着走时沿用这次的挪法；压着字的闲话不说，走到字上就收起', () => {
    const proto = HTMLElement.prototype;
    const ow = Object.getOwnPropertyDescriptor(proto, 'offsetWidth');
    const oh = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
    Object.defineProperty(proto, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 120 : 800; } });
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 30 : 800; } });
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    try {
      chrome.mount(layer);
      // 不给 keepOff：居中
      chrome.showBubble({ slotId: 's', anchorX: 400, anchorY: 300, text: '我在下面陪你读', theme: 'light', durationMs: 0 }, []);
      const el = layer.querySelector<HTMLElement>('.pawge-bubble');
      if (!el) throw new Error('no bubble');
      expect(parseFloat(el.style.left)).toBeCloseTo(340, 5);
      // 锚点上方 x ≤ 370 是一行字（120px 宽的气泡最多挪 60 − 22 = 38px，尾巴还够得着锚点）
      const line = { x: 100, y: 240, width: 270, height: 24 };
      chrome.showBubble({ slotId: 's', anchorX: 400, anchorY: 300, text: '我在下面陪你读', theme: 'light', durationMs: 0, keepOff: [line] }, []);
      const moved = layer.querySelector<HTMLElement>('.pawge-bubble');
      if (!moved) throw new Error('no bubble');
      const left = parseFloat(moved.style.left);
      expect(left).toBeGreaterThanOrEqual(line.x + line.width);
      const tailX = parseFloat(moved.style.getPropertyValue('--tail-x'));
      expect(left + tailX).toBeCloseTo(400, 5);
      chrome.moveBubble('s', 430, 300);
      expect(parseFloat(moved.style.left)).toBeCloseTo(left + 30, 5);
      // 只咬住行尾一个字母（面积不到气泡的 2%）：也挪开，不让人少看一个字母
      const word = { x: 250, y: 252, width: 94, height: 10 };
      chrome.showBubble({ slotId: 's', anchorX: 400, anchorY: 300, text: '我在下面陪你读', theme: 'light', durationMs: 0, keepOff: [word] }, []);
      expect(parseFloat(layer.querySelector<HTMLElement>('.pawge-bubble')?.style.left ?? 'NaN') - 1.5).toBeGreaterThanOrEqual(word.x + word.width - 2);
      // 两边都是字、哪儿都盖得住：留在默认位置
      chrome.showBubble({ slotId: 's', anchorX: 400, anchorY: 300, text: '我在下面陪你读', theme: 'light', durationMs: 0, keepOff: [{ x: 0, y: 240, width: 800, height: 24 }] }, []);
      const stay = layer.querySelector<HTMLElement>('.pawge-bubble');
      expect(parseFloat(stay?.style.left ?? 'NaN')).toBeCloseTo(340, 5);
      // 可有可无的闲话：挪到哪儿都压着字，就不说了；不压字时照常说
      chrome.hideBubble('s');
      chrome.showBubble({ slotId: 'q', anchorX: 400, anchorY: 300, text: '嗯……', theme: 'light', durationMs: 0, optional: true, keepOff: [{ x: 0, y: 240, width: 800, height: 24 }] }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"]')).toBeNull();
      chrome.showBubble({ slotId: 'q', anchorX: 400, anchorY: 300, text: '嗯……', theme: 'light', durationMs: 0, optional: true, keepOff: [line] }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"]')).not.toBeNull();
      // 跟着宠物走到一行字底下：闲话收起
      const below = { x: 0, y: 440, width: 800, height: 24 };
      chrome.moveBubble('q', 400, 500, [below]);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"][data-shown]')).toBeNull();
      // 必说的话不收，重新挑左右：右边是空白就挪过去
      chrome.showBubble({ slotId: 'm', anchorX: 400, anchorY: 300, text: '长按我', theme: 'light', durationMs: 0 }, []);
      const must = layer.querySelector<HTMLElement>('.pawge-bubble[data-slot="m"]');
      chrome.moveBubble('m', 400, 500, [{ x: 0, y: 440, width: 400, height: 40 }]);
      expect(must?.hasAttribute('data-shown')).toBe(true);
      expect(parseFloat(must?.style.left ?? 'NaN')).toBeGreaterThan(340 + 30);
    } finally {
      chrome.dispose();
      layer.remove();
      if (ow) Object.defineProperty(proto, 'offsetWidth', ow);
      if (oh) Object.defineProperty(proto, 'offsetHeight', oh);
    }
  });
});

describe('DefaultChrome 气泡连短链接也让开', () => {
  it('左边一个链接的末尾两个字（只占气泡面积的几十分之一）：必说的话挪开；可省的闲话跟着走到它上面就收起', () => {
    const proto = HTMLElement.prototype;
    const ow = Object.getOwnPropertyDescriptor(proto, 'offsetWidth');
    const oh = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
    Object.defineProperty(proto, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 120 : 800; } });
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('pawge-bubble') ? 30 : 800; } });
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    try {
      chrome.mount(layer);
      // 居中时气泡左沿在 340：链接的最后 12px 落在气泡左下角
      const link = { x: 240, y: 252, width: 112, height: 19 };
      chrome.showBubble({ slotId: 'm', anchorX: 400, anchorY: 300, text: '拖我、戳我都行', theme: 'light', durationMs: 0, keepOff: [link] }, []);
      const must = layer.querySelector<HTMLElement>('.pawge-bubble[data-slot="m"]');
      expect(parseFloat(must?.style.left ?? 'NaN')).toBeGreaterThanOrEqual(link.x + link.width);
      chrome.hideBubble('m');
      chrome.showBubble({ slotId: 'q', anchorX: 420, anchorY: 300, text: '嗯……', theme: 'light', durationMs: 0, optional: true, keepOff: [link] }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"][data-shown]')).not.toBeNull();
      // 宠物往左挪了 30px，气泡再跟就压到链接末尾的字：停在原处，尾巴跟着头。走得更远、尾巴够不着了，闲话收起
      const quiet = layer.querySelector<HTMLElement>('.pawge-bubble[data-slot="q"]');
      const left = quiet?.style.left;
      chrome.moveBubble('q', 390, 300, [link]);
      expect(quiet?.hasAttribute('data-shown')).toBe(true);
      expect(quiet?.style.left).toBe(left);
      expect(parseFloat(quiet?.style.left ?? '') + parseFloat(quiet?.style.getPropertyValue('--tail-x') ?? '')).toBeCloseTo(390, 5);
      chrome.moveBubble('q', 350, 300, [link]);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"][data-shown]')).toBeNull();
    } finally {
      chrome.dispose();
      layer.remove();
      if (ow) Object.defineProperty(proto, 'offsetWidth', ow);
      if (oh) Object.defineProperty(proto, 'offsetHeight', oh);
    }
  });
});

/** happy-dom 不排版：浮层、气泡、菜单多大由测试给 */
function withLayer(size: { readonly layer: readonly [number, number]; readonly bubble?: readonly [number, number]; readonly menu?: (el: HTMLElement) => readonly [number, number] }, run: (chrome: DefaultChrome, layer: HTMLElement) => void): void {
  const of = (el: HTMLElement): readonly [number, number] => (el.classList.contains('pawge-bubble') ? size.bubble ?? [0, 0] : el.classList.contains('pawge-menu') ? size.menu?.(el) ?? [0, 0] : size.layer);
  const spies = [
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return of(this)[0]; }),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return of(this)[1]; }),
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return parseFloat(this.style.left) || 0; }),
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return parseFloat(this.style.top) || 0; }),
  ];
  const layer = document.createElement('div');
  document.body.append(layer);
  const chrome = new DefaultChrome();
  chrome.mount(layer);
  try {
    run(chrome, layer);
  } finally {
    chrome.dispose();
    layer.remove();
    for (const spy of spies) spy.mockRestore();
  }
}

const meets = (a: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, b: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('DefaultChrome 刚说的话不一闪就没', () => {
  const say = { slotId: 's', anchorX: 424, anchorY: 194, text: '好，这行替你划上', theme: 'light', durationMs: 0, optional: true } as const;
  const shown = (layer: HTMLElement): HTMLElement | null => layer.querySelector<HTMLElement>('.pawge-bubble[data-shown]');

  it('站定以后坐下、弯腰，头挪几像素、抬高几像素，气泡蹭到旁边的标题：停在没压着字的原处，尾巴跟着头', () => {
    withLayer({ layer: [1080, 860], bubble: [129, 32] }, (chrome, layer) => {
      // 左边是标题框，上方 12px 是一行字
      const heading = { x: 40, y: 120, width: 318, height: 95 };
      const above = { x: 300, y: 100, width: 400, height: 38 };
      chrome.showBubble({ ...say, keepOff: [heading, above] }, []);
      const el = shown(layer);
      const at = [el?.style.left, el?.style.top];
      for (const [dx, dy] of [[-3, 0], [-9, 0], [-9, -8], [-14, -11], [-6, -4]] as const) {
        chrome.moveBubble('s', say.anchorX + dx, say.anchorY + dy, [heading, above]);
        expect([shown(layer)?.style.left, shown(layer)?.style.top], `${String(dx)}, ${String(dy)}`).toEqual(at);
        expect(parseFloat(el?.style.left ?? '') + parseFloat(el?.style.getPropertyValue('--tail-x') ?? '')).toBeCloseTo(say.anchorX + dx, 5);
      }
    });
  });

  it('字滚到它底下、宠物走开：照样当场收起', () => {
    withLayer({ layer: [1080, 860], bubble: [129, 32] }, (chrome, layer) => {
      chrome.showBubble(say, []);
      chrome.moveBubble('s', say.anchorX, say.anchorY, [{ x: 300, y: 150, width: 300, height: 24 }]);
      expect(shown(layer)).toBeNull();
      const heading = { x: 40, y: 120, width: 318, height: 95 };
      chrome.showBubble({ ...say, keepOff: [heading] }, []);
      chrome.moveBubble('s', say.anchorX - 60, say.anchorY, [heading]);
      expect(shown(layer)).toBeNull();
    });
  });

  it('网页滚得它快出窗口上沿、头顶放不下了：闲话收起，非说不可的换到旁边，都不停在原处盖着它自己的头', () => {
    withLayer({ layer: [1080, 860], bubble: [129, 32] }, (chrome, layer) => {
      const at = (top: number): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } => ({ x: 394, y: top, width: 60, height: 72 });
      chrome.showBubble({ ...say, anchorY: 72 }, []);
      chrome.moveBubble('s', say.anchorX, 50, []);
      expect(shown(layer)).toBeNull();
      chrome.showBubble({ ...say, anchorY: 72, optional: false, body: at(72) }, []);
      chrome.moveBubble('s', say.anchorX, 50, [], at(50));
      const el = shown(layer);
      expect(meets({ x: parseFloat(el?.style.left ?? ''), y: parseFloat(el?.style.top ?? ''), width: 129, height: 32 }, at(50))).toBe(false);
    });
  });

  it('站在高处、头顶刚好放得下时说的话：头一抬（蹦一下、踮一下）差那么几像素，气泡贴着窗口上沿等着，不闪一下就收', () => {
    withLayer({ layer: [360, 740], bubble: [140, 29] }, (chrome, layer) => {
      const top = (): number => parseFloat(shown(layer)?.style.top ?? '');
      const at = { ...say, anchorX: 240 };
      chrome.showBubble({ ...at, anchorY: 66 }, []);
      expect(top()).toBe(66 - 22 - 29);
      for (const up of [63, 58, 53, 60, 66]) {
        chrome.moveBubble('s', 240, up, []);
        expect(shown(layer), `头顶 ${String(up)}`).not.toBeNull();
        expect(shown(layer)?.hasAttribute('data-side')).toBe(false);
        // 不出窗口，也没盖到头上
        expect(top()).toBeGreaterThanOrEqual(12);
        expect(top() + 29).toBeLessThan(up);
      }
      // 一上来就放不下的，还是不说
      chrome.hideBubble('s');
      chrome.showBubble({ ...at, slotId: 'q', anchorY: 58 }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"]')).toBeNull();
    });
  });

  it('长一点的话容它久一点，够读完：操作提示四十来个字母，两秒里抬高几像素不收', () => {
    vi.useFakeTimers();
    try {
      withLayer({ layer: [1080, 860], bubble: [240, 51] }, (chrome, layer) => {
        const above = { x: 200, y: 80, width: 500, height: 38 };
        const hint = { ...say, text: 'Drag me or poke me. Right-click for more.' };
        chrome.showBubble({ ...hint, keepOff: [above] }, []);
        vi.advanceTimersByTime(2000);
        chrome.moveBubble('s', say.anchorX, say.anchorY - 9, [above]);
        expect(shown(layer)).not.toBeNull();
        vi.advanceTimersByTime(600);
        chrome.moveBubble('s', say.anchorX, say.anchorY - 9.6, [above]);
        expect(shown(layer)).toBeNull();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('抬高只容它一会儿：过了一秒多还压着上面的字，就收起', () => {
    vi.useFakeTimers();
    try {
      withLayer({ layer: [1080, 860], bubble: [129, 32] }, (chrome, layer) => {
        const above = { x: 300, y: 100, width: 400, height: 38 };
        chrome.showBubble({ ...say, keepOff: [above] }, []);
        vi.advanceTimersByTime(900);
        chrome.moveBubble('s', say.anchorX, say.anchorY - 9, [above]);
        expect(shown(layer)).not.toBeNull();
        vi.advanceTimersByTime(600);
        chrome.moveBubble('s', say.anchorX, say.anchorY - 9.6, [above]);
        expect(shown(layer)).toBeNull();
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('DefaultChrome 气泡连按钮的边角也让开', () => {
  const say = { slotId: 's', anchorX: 400, anchorY: 300, text: '拖我、戳我都行', theme: 'light', durationMs: 0 } as const;
  const left = (layer: HTMLElement): number => parseFloat(layer.querySelector<HTMLElement>('.pawge-bubble[data-shown]')?.style.left ?? 'NaN');

  it('带底色的按钮比一行字高得多：只盖住它一个角（十几像素宽、不到三成高）也看得出缺一块，一样挪开', () => {
    withLayer({ layer: [1280, 720], bubble: [262, 51] }, (chrome, layer) => {
      // 居中时气泡占 269…531 × 227…278：盖住按钮右下角 11 × 12
      const button = { x: 123, y: 187, width: 157, height: 52 };
      chrome.showBubble({ ...say, optional: true, keepOff: [button] }, []);
      expect(left(layer)).toBeGreaterThan(button.x + button.width);
      // 两边都是按钮、挪到哪儿都碰着一个角：闲话不说
      chrome.hideBubble('s');
      const between = [{ x: 210, y: 187, width: 100, height: 52 }, { x: 490, y: 187, width: 157, height: 52 }];
      chrome.showBubble({ ...say, slotId: 'q', optional: true, keepOff: between }, []);
      expect(layer.querySelector('.pawge-bubble[data-slot="q"]')).toBeNull();
    });
  });

  it('两个按钮中间的空只比气泡宽几像素：正好放进空里', () => {
    withLayer({ layer: [1280, 720], bubble: [262, 51] }, (chrome, layer) => {
      const buttons = [{ x: 100, y: 187, width: 186, height: 52 }, { x: 556, y: 187, width: 157, height: 52 }];
      chrome.showBubble({ ...say, optional: true, keepOff: buttons }, []);
      expect(left(layer)).toBeGreaterThan(286);
      expect(left(layer) + 262).toBeLessThan(556);
    });
  });
});

describe('DefaultChrome 非说不可的话换个地方说', () => {
  const words = (layer: HTMLElement): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } => {
    const el = layer.querySelector<HTMLElement>('.pawge-bubble[data-shown]');
    if (!el) throw new Error('no bubble');
    return { x: parseFloat(el.style.left), y: parseFloat(el.style.top), width: 128, height: 32 };
  };

  it('站在页头里、头顶没有地方：放到身子旁边或脚下，不盖住它自己，也不压着页头里的链接', () => {
    withLayer({ layer: [1440, 900], bubble: [128, 32] }, (chrome, layer) => {
      const body = { x: 830, y: 10, width: 66, height: 62 };
      const say = { slotId: 's', anchorX: 878, anchorY: 10, text: '从这儿够不着……', theme: 'light', durationMs: 0, body } as const;
      chrome.showBubble(say, []);
      expect(meets(words(layer), body)).toBe(false);
      expect(words(layer).x).toBeGreaterThan(body.x + body.width);
      // 右边是链接：去左边
      const link = { x: 940, y: 24, width: 90, height: 24 };
      chrome.showBubble({ ...say, keepOff: [link] }, []);
      expect(words(layer).x + 128).toBeLessThan(body.x);
      // 两边都是：去脚下，尾巴朝上指着它
      const links = [link, { x: 700, y: 24, width: 90, height: 24 }];
      chrome.showBubble({ ...say, keepOff: links }, []);
      expect(words(layer).y).toBeGreaterThan(body.y + body.height);
      expect(layer.querySelector('.pawge-bubble[data-shown]')?.hasAttribute('data-below')).toBe(true);
      expect(links.some((l) => meets(words(layer), l))).toBe(false);
      // 可省的闲话照旧：头顶放不下就不说，不去占别的地方
      chrome.showBubble({ ...say, keepOff: links, optional: true }, []);
      expect(layer.querySelector('.pawge-bubble[data-shown]')).toBeNull();
    });
  });

  it('头顶全是字：换到身子旁边；头顶有空处时还在头顶。宠物挪动，它跟着', () => {
    withLayer({ layer: [1080, 860], bubble: [128, 32] }, (chrome, layer) => {
      const body = { x: 400, y: 300, width: 60, height: 72 };
      const say = { slotId: 's', anchorX: 430, anchorY: 290, text: '这里没有能折的纸角', theme: 'light', durationMs: 0, body } as const;
      chrome.showBubble(say, []);
      expect(words(layer).y).toBeLessThan(290 - 32);
      const para = { x: 100, y: 200, width: 800, height: 80 };
      chrome.showBubble({ ...say, keepOff: [para] }, []);
      const at = words(layer);
      expect(meets(at, para) || meets(at, body)).toBe(false);
      chrome.moveBubble('s', 440, 300, [para], { ...body, x: 410, y: 310 });
      expect(words(layer)).toMatchObject({ x: at.x + 10, y: at.y + 10 });
      // 摊手、呼吸：脚没动，身子的框高了 12px、头抬了 9px，旁边的话不跟着上下跳
      chrome.moveBubble('s', 440, 291, [para], { x: 410, y: 298, width: 60, height: 84 });
      expect(words(layer)).toMatchObject({ x: at.x + 10, y: at.y + 10 });
    });
  });

  it('到处都是字：留在头顶，不来回换', () => {
    withLayer({ layer: [1080, 860], bubble: [128, 32] }, (chrome, layer) => {
      const body = { x: 400, y: 300, width: 60, height: 72 };
      const page = { x: 0, y: 0, width: 1080, height: 860 };
      chrome.showBubble({ slotId: 's', anchorX: 430, anchorY: 290, text: '从这儿够不着……', theme: 'light', durationMs: 0, body, keepOff: [page] }, []);
      const { x, y } = words(layer);
      expect(y).toBeLessThan(290 - 32);
      chrome.moveBubble('s', 436, 290, [page], { ...body, x: 406 });
      expect(words(layer)).toMatchObject({ x: x + 6, y });
    });
  });
});

describe('DefaultChrome 手指长按出来的菜单不盖住按着的那只', () => {
  const items = [{ id: 'pet', label: '抚摸', onSelect: () => undefined }, { id: 'skills', label: '技能', children: [{ id: 'a', label: '盖章', onSelect: () => undefined }] }];
  const rect = (el: HTMLElement | null, [width, height]: readonly [number, number]): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } => ({ x: parseFloat(el?.style.left ?? ''), y: parseFloat(el?.style.top ?? ''), width, height });
  const inside = (r: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, [W, H]: readonly [number, number]): boolean => r.x >= 0 && r.y >= 0 && r.x + r.width <= W && r.y + r.height <= H;

  it('放得下就在它旁边、下面或上面，整份都在窗口里；换到原地的子菜单也让开', () => {
    const screen = [390, 844] as const;
    const size = (el: HTMLElement): readonly [number, number] => (el.getAttribute('aria-label') === null ? [188, 320] : [200, 380]);
    withLayer({ layer: screen, menu: size }, (chrome, layer) => {
      // 靠左、靠右、正中偏上、正中偏下
      for (const [x, y] of [[20, 300], [310, 300], [165, 120], [165, 700]] as const) {
        const pet = { x, y, width: 60, height: 72 };
        chrome.openContextMenu(x + 30, y + 43, items, 'light', 'pointer', pet);
        const main = rect(layer.querySelector('.pawge-menu'), [188, 320]);
        expect(meets(main, pet), `${String(x)}, ${String(y)}`).toBe(false);
        expect(inside(main, screen)).toBe(true);
        layer.querySelectorAll<HTMLElement>('.pawge-menuitem')[1]?.click();
        const sub = rect(layer.querySelector('.pawge-menu:not([hidden])'), [200, 380]);
        expect(meets(sub, pet), `sub ${String(x)}, ${String(y)}`).toBe(false);
        expect(inside(sub, screen)).toBe(true);
      }
      // 右键（没给身子）：照旧开在指针那儿
      chrome.openContextMenu(100, 200, items, 'light');
      expect(rect(layer.querySelector('.pawge-menu'), [188, 320])).toMatchObject({ x: 100, y: 200 });
    });
  });

  it('menuOpen：打开、换到子菜单都算开着；收起就不算', () => {
    withLayer({ layer: [360, 740], menu: () => [188, 320] }, (chrome, layer) => {
      expect(chrome.menuOpen()).toBe(false);
      chrome.openContextMenu(100, 200, items, 'light');
      expect(chrome.menuOpen()).toBe(true);
      layer.querySelectorAll<HTMLElement>('.pawge-menuitem')[1]?.click();
      expect(chrome.menuOpen()).toBe(true);
      chrome.closeContextMenu();
      expect(chrome.menuOpen()).toBe(false);
    });
  });

  it('原地换成子菜单：原来的位置没盖住它就不挪，返回那一条留在指头底下', () => {
    const size = (el: HTMLElement): readonly [number, number] => (el.getAttribute('aria-label') === null ? [188, 320] : [188, 280]);
    withLayer({ layer: [360, 740], menu: size }, (chrome, layer) => {
      chrome.openContextMenu(236, 508, items, 'light', 'pointer', { x: 203, y: 476, width: 66, height: 64 });
      const main = rect(layer.querySelector('.pawge-menu'), [188, 320]);
      layer.querySelectorAll<HTMLElement>('.pawge-menuitem')[1]?.click();
      expect(rect(layer.querySelector('.pawge-menu:not([hidden])'), [188, 280])).toMatchObject({ x: main.x, y: main.y });
    });
  });

  it('平板：子菜单要伸到宠物身上的那一边去，就换到原地；另一边空着照旧放旁边', () => {
    const screen = [768, 1024] as const;
    withLayer({ layer: screen, menu: () => [188, 320] }, (chrome, layer) => {
      for (const [x, beside] of [[420, false], [120, true]] as const) {
        const pet = { x, y: 400, width: 60, height: 72 };
        chrome.openContextMenu(x + 30, 443, items, 'light', 'pointer', pet);
        layer.querySelectorAll<HTMLElement>('.pawge-menuitem')[1]?.click();
        const shown = [...layer.querySelectorAll<HTMLElement>('.pawge-menu:not([hidden])')];
        expect(shown.length, String(x)).toBe(beside ? 2 : 1);
        for (const el of shown) expect(meets(rect(el, [188, 320]), pet), String(x)).toBe(false);
      }
    });
  });

  it('屏幕太小、哪边都放不下：盖得最少，而且整份还在窗口里', () => {
    const screen = [360, 480] as const;
    withLayer({ layer: screen, menu: () => [188, 320] }, (chrome, layer) => {
      const pet = { x: 120, y: 200, width: 60, height: 72 };
      chrome.openContextMenu(150, 243, items, 'light', 'pointer', pet);
      const main = rect(layer.querySelector('.pawge-menu'), [188, 320]);
      expect(inside(main, screen)).toBe(true);
      // 开在手指那儿要盖住一半
      const hidden = (Math.min(main.x + 188, 180) - Math.max(main.x, 120)) * (Math.min(main.y + 320, 272) - Math.max(main.y, 200));
      expect(hidden / (60 * 72)).toBeLessThan(0.4);
    });
  });
});

describe('选地方的那句话放哪儿', () => {
  const tip = { x: 72, y: 584, width: 247, height: 56 };
  const at = (...clear: ReadonlyArray<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }>): number => hintTop(tip, 24, 664, clear);

  it('平时在下方；下方有能选的框、或站着宠物，就挪到上方', () => {
    expect(at()).toBe(584);
    expect(at({ x: 0, y: 200, width: 390, height: 80 })).toBe(584);
    expect(at({ x: 180, y: 590, width: 60, height: 74 })).toBe(24);
    // 宠物站在左下角，碰不到它：不用挪
    expect(at({ x: 5, y: 590, width: 60, height: 74 })).toBe(584);
  });

  it('两头都有：往里挪到旁边的空处；没有空处就留在盖得少的那一头，不跑到窗口中间去', () => {
    const pet = { x: 180, y: 590, width: 60, height: 74 };
    const top = { x: 0, y: 0, width: 390, height: 120 };
    const y = at(pet, top);
    expect(y).toBe(590 - 12 - 56);
    const list = Array.from({ length: 24 }, (_, i) => ({ x: 120, y: i * 28, width: 150, height: 22 }));
    expect([24, 584]).toContain(at(...list));
  });
});

describe('DefaultChrome 键盘与焦点（蓝图 3.5）', () => {
  it('窗口矮、菜单自己在滚：方向键走到哪一条，哪一条就滚进来，绕回第一条也是', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    chrome.openContextMenu(10, 10, Array.from({ length: 12 }, (_, i) => ({ id: `i${String(i)}`, label: `第 ${String(i)} 条`, onSelect: () => undefined })), 'light', 'keyboard');
    const menu = layer.querySelector<HTMLElement>('[role="menu"]');
    if (!menu) throw new Error('菜单没打开');
    // 这里不排版：给它一个只露得下三条的高度
    const [ROW, SHOWN] = [32, 100];
    Object.defineProperty(menu, 'clientHeight', { value: SHOWN });
    const items = [...menu.querySelectorAll<HTMLElement>('.pawge-menuitem')];
    items.forEach((item, i) => Object.defineProperties(item, { offsetTop: { value: 6 + i * ROW }, offsetHeight: { value: ROW } }));
    for (let i = 1; i <= 12; i++) {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      const top = items[i % 12]?.offsetTop ?? NaN;
      expect(document.activeElement).toBe(items[i % 12]);
      expect(menu.scrollTop, `第 ${String(i % 12)} 条`).toBeLessThanOrEqual(top);
      expect(menu.scrollTop + SHOWN, `第 ${String(i % 12)} 条`).toBeGreaterThanOrEqual(top + ROW);
    }
    chrome.dispose();
    layer.remove();
  });

  it('鼠标停在菜单上不动，用方向键走：条目从它底下滑过去，不把焦点拽回来；鼠标真的动了才又归鼠标', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    chrome.openContextMenu(10, 10, Array.from({ length: 6 }, (_, i) => ({ id: `i${String(i)}`, label: `第 ${String(i)} 条`, onSelect: () => undefined })), 'light', 'pointer');
    const items = [...layer.querySelectorAll<HTMLElement>('.pawge-menuitem')];
    const mouse = (type: string, i: number, y: number): boolean | undefined => items[i]?.dispatchEvent(new PointerEvent(type, { clientX: 60, clientY: y, pointerType: 'mouse', bubbles: type === 'pointermove' }));
    const down = (): boolean | undefined => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    mouse('pointerenter', 2, 80);
    expect(document.activeElement).toBe(items[2]);
    down();
    down();
    expect(document.activeElement).toBe(items[4]);
    // 菜单滚了一条，浏览器说鼠标“进了”第 3 条；Safari 还会在原地补一个 pointermove
    mouse('pointerenter', 3, 80);
    mouse('pointermove', 3, 80);
    expect(document.activeElement).toBe(items[4]);
    down();
    expect(document.activeElement).toBe(items[5]);
    mouse('pointermove', 3, 81);
    expect(document.activeElement).toBe(items[3]);
    mouse('pointerenter', 1, 50);
    expect(document.activeElement).toBe(items[1]);
    chrome.dispose();
    layer.remove();
  });

  it('键盘打开时焦点在第一条，方向键遍历，Esc 关闭并把焦点还给打开前的元素', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const before = document.createElement('button');
    document.body.append(before);
    before.focus();
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    chrome.openContextMenu(10, 10, [
      { id: 'a', label: 'A', onSelect: () => undefined },
      { id: 'b', label: 'B', disabled: true, disabledReason: '冷却中' },
      { id: 'c', label: 'C', children: [{ id: 'c1', label: 'C1', onSelect: () => undefined }] },
    ], 'light', 'keyboard');
    const items = [...layer.querySelectorAll<HTMLElement>('.pawge-menuitem')];
    expect(document.activeElement).toBe(items[0]);
    items[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    expect(items[1]?.getAttribute('aria-disabled')).toBe('true');
    expect(items[1]?.title).toBe('冷却中');
    items[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    items[2]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(items[2]?.getAttribute('aria-expanded')).toBe('true');
    expect(layer.querySelectorAll('[role="menu"]').length).toBe(2);
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(items[2]);
    items[2]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(layer.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(before);
    chrome.dispose();
    before.remove();
    layer.remove();
  });

  it('上一层收掉子菜单时，子菜单开的那一层也跟着收掉', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    chrome.openContextMenu(10, 10, [
      { id: 'here', label: '叫过来', children: [{ id: 'now', label: '马上', onSelect: () => undefined }] },
      { id: 'settings', label: '设置', children: [{ id: 'frequency', label: '活跃度', children: [{ id: 'rare', label: '偶尔', onSelect: () => undefined }] }] },
    ], 'light');
    const press = (id: string): void => layer.querySelector<HTMLElement>(`.pawge-menuitem[data-id="${id}"]`)?.click();
    press('settings');
    press('frequency');
    expect(layer.querySelectorAll('[role="menu"]').length).toBe(3);
    press('here');
    expect([...layer.querySelectorAll('[role="menu"]')].map((m) => m.getAttribute('aria-label'))).toEqual([null, '叫过来']);
    chrome.dispose();
    layer.remove();
  });

  it('一层接一层往同一边开，不掉头盖住上上层；没地方了就换到原地', () => {
    const wide = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('pawge-menu') ? 188 : 1366;
    });
    const at = vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return Number.parseFloat(this.style.left) || 0;
    });
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    /** 在 x 处打开，一路点到第三层：每一层的左边在哪儿，收起来的不算 */
    const open = (x: number): number[] => {
      chrome.openContextMenu(x, 10, [{ id: 'settings', label: '设置', children: [{ id: 'frequency', label: '活跃度', children: [{ id: 'rare', label: '偶尔', onSelect: () => undefined }] }] }], 'light');
      for (const id of ['settings', 'frequency']) layer.querySelector<HTMLElement>(`.pawge-menuitem[data-id="${id}"]`)?.click();
      return [...layer.querySelectorAll<HTMLElement>('[role="menu"]')].filter((m) => !m.hidden).map((m) => m.offsetLeft);
    };
    expect(open(100)).toEqual([100, 284, 468]);
    // 靠右：第二层往左开，第三层接着往左，不回到第一层上面
    expect(open(1136)).toEqual([1136, 952, 768]);
    // 往右开了一层，再往右放不下：左边是第一层，换到第二层原来的地方
    expect(open(980)).toEqual([980, 1164]);
    chrome.dispose();
    layer.remove();
    wide.mockRestore();
    at.mockRestore();
  });

  describe('菜单和系统的一样', () => {
    const open = (): { chrome: DefaultChrome; layer: HTMLElement; menu: () => HTMLElement | null; done: () => void } => {
      const layer = document.createElement('div');
      document.body.append(layer);
      const chrome = new DefaultChrome();
      chrome.mount(layer);
      chrome.openContextMenu(10, 10, [{ id: 'a', label: 'A', onSelect: () => undefined }, { id: 'b', label: 'B', onSelect: () => undefined }], 'light', 'pointer');
      return {
        chrome,
        layer,
        menu: () => layer.querySelector<HTMLElement>('[role="menu"]'),
        done: () => {
          chrome.dispose();
          layer.remove();
        },
      };
    };
    const key = (el: Element | null | undefined, k: string): void => {
      el?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    };

    it('用鼠标打开的先不亮着哪一条；往下从第一条起，往上从最后一条起', () => {
      for (const [k, at] of [['ArrowDown', 0], ['ArrowUp', 1]] as const) {
        const m = open();
        const items = [...m.layer.querySelectorAll('.pawge-menuitem')];
        expect(document.activeElement).toBe(m.menu());
        key(m.menu(), k);
        expect(document.activeElement).toBe(items[at]);
        m.done();
      }
    });

    it('网页滚开了就收起来，手一抖蹭的那几像素不收', () => {
      const m = open();
      const y = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(10);
      window.dispatchEvent(new Event('scroll'));
      expect(m.menu()).not.toBeNull();
      y.mockReturnValue(120);
      window.dispatchEvent(new Event('scroll'));
      expect(m.menu()).toBeNull();
      y.mockRestore();
      m.done();
    });

    it('窗口变窄、点进嵌着的框架（窗口失焦）：收起来', () => {
      const a = open();
      const w = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(500);
      window.dispatchEvent(new Event('resize'));
      expect(a.menu()).toBeNull();
      w.mockRestore();
      a.done();
      const b = open();
      window.dispatchEvent(new Event('blur'));
      expect(b.menu()).toBeNull();
      b.done();
    });

    it('按的键归菜单，网页的快捷键听不见；Esc 只收菜单', () => {
      const m = open();
      const heard: string[] = [];
      const onHost = (e: KeyboardEvent): void => {
        heard.push(e.key);
      };
      document.addEventListener('keydown', onHost);
      for (const k of ['j', 'd', 'Delete', 'ArrowDown', 'Escape']) key(document.activeElement, k);
      expect(heard).toEqual([]);
      expect(m.menu()).toBeNull();
      document.removeEventListener('keydown', onHost);
      m.done();
    });

    it('开着的时候，可省的话不说，非说不可的照说', () => {
      const m = open();
      const say = (optional: boolean): void => {
        m.chrome.showBubble({ slotId: 's', anchorX: 100, anchorY: 200, text: '嗨', theme: 'light', durationMs: 0, optional }, []);
      };
      say(true);
      expect(m.layer.querySelector('.pawge-bubble')).toBeNull();
      say(false);
      expect(m.layer.querySelector('.pawge-bubble')).not.toBeNull();
      m.done();
    });

    it('气泡占着的地方查得到是谁在说；说完了就不算', () => {
      const m = open();
      m.chrome.closeContextMenu();
      const size = [vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100), vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(30)];
      m.chrome.showBubble({ slotId: 's', anchorX: 100, anchorY: 200, text: '嗨', theme: 'light', durationMs: 0 }, []);
      const b = m.layer.querySelector<HTMLElement>('.pawge-bubble');
      const x = Number.parseFloat(b?.style.left ?? '') + 50;
      const y = Number.parseFloat(b?.style.top ?? '') + 15;
      expect(m.chrome.bubbleAt(x, y)).toBe('s');
      expect(m.chrome.bubbleAt(x, y + 60)).toBeNull();
      m.chrome.hideBubble('s');
      expect(m.chrome.bubbleAt(x, y)).toBeNull();
      for (const spy of size) spy.mockRestore();
      m.done();
    });
  });

  it('手指点在菜单外面：只收菜单，不按到底下的按钮；再点一下就按得到', () => {
    vi.useFakeTimers();
    const layer = document.createElement('div');
    const button = document.createElement('button');
    document.body.append(layer, button);
    const heard = vi.fn();
    button.addEventListener('click', heard);
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    const tap = (pointerType: string): void => {
      pointer('pointerdown', { clientX: 500, clientY: 500, pointerType, target: button });
      vi.runAllTimers();
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    };
    const open = (): void => {
      chrome.openContextMenu(10, 10, [{ id: 'a', label: 'A', onSelect: () => undefined }], 'light', 'pointer');
    };
    open();
    tap('touch');
    expect(layer.querySelector('[role="menu"]')).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    tap('touch');
    expect(heard).toHaveBeenCalledTimes(1);
    // 从旁边滑走（没有 click）：下一次点击不受牵连
    open();
    pointer('pointerdown', { clientX: 500, clientY: 500, pointerType: 'touch', target: button });
    vi.runAllTimers();
    tap('touch');
    expect(heard).toHaveBeenCalledTimes(2);
    open();
    tap('mouse');
    expect(heard).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
    chrome.dispose();
    layer.remove();
    button.remove();
  });

  it('空白处按下即关闭菜单，且不拦截该事件', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const chrome = new DefaultChrome();
    chrome.mount(layer);
    chrome.openContextMenu(10, 10, [{ id: 'a', label: 'A', onSelect: () => undefined }], 'light');
    const e = pointer('pointerdown', { clientX: 500, clientY: 500 });
    expect(e.defaultPrevented).toBe(false);
    expect(layer.querySelector('[role="menu"]')).toBeNull();
    chrome.dispose();
    layer.remove();
  });
});

describe('选目标模式（蓝图 5.8）', () => {
  const cands = [
    { id: 'p1' as never, rect: { x: 10, y: 10, width: 100, height: 40 }, ok: true as const },
    { id: 'p2' as never, rect: { x: 10, y: 100, width: 100, height: 40 }, ok: { reason: '太远了' } },
    { id: 'p3' as never, rect: { x: 10, y: 200, width: 100, height: 40 }, ok: true as const },
  ];

  it('点中可选候选返回其 id，拦截层随即复原', async () => {
    const s = makeStage();
    const p = s.stage.pickTarget(cands, { timeoutMs: 5000, signal: new AbortController().signal });
    const boxes = s.root().querySelectorAll<HTMLElement>('.pawge-target');
    expect(boxes.length).toBe(3);
    expect(s.root().querySelector('.pawge-target-layer')?.hasAttribute('data-active')).toBe(true);
    boxes[1]?.click();
    // 按下还不算：层要留到 click 来，不然 click 会落到底下的网页上
    boxes[2]?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    expect(s.root().querySelector('.pawge-target-layer')?.hasAttribute('data-active')).toBe(true);
    boxes[2]?.click();
    expect(await p).toBe('p3');
    expect(s.root().querySelector('.pawge-target-layer')?.hasAttribute('data-active')).toBe(false);
    expect(s.root().querySelector('.pawge-listbox')).toBeNull();
    s.stage.dispose();
  });

  it('框里叠着选不了的标题：点标题就是点外面那张卡片；几层都能选时选最里面那层', async () => {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const nested = [
      { id: 'section' as never, rect: { x: 0, y: h * 0.4, width: w, height: h * 0.6 }, ok: true as const },
      { id: 'card' as never, rect: { x: 20, y: h * 0.5, width: 200, height: 120 }, ok: true as const },
      { id: 'title' as never, rect: { x: 30, y: h * 0.5 + 10, width: 150, height: 30 }, ok: { reason: '太小了' } },
    ];
    const s = makeStage();
    const p = s.stage.pickTarget(nested, { timeoutMs: 5000, signal: new AbortController().signal });
    s.root().querySelectorAll<HTMLElement>('.pawge-target')[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: h * 0.5 + 20 }));
    expect(await p).toBe('card');
    s.stage.dispose();
  });

  it('键盘：listbox 方向键 + Enter；不可选项跳不过去也选不中', async () => {
    const s = makeStage();
    const p = s.stage.pickTarget(cands, { timeoutMs: 5000, signal: new AbortController().signal });
    const lb = s.root().querySelector<HTMLElement>('[role="listbox"]');
    expect(lb?.querySelector('[aria-disabled="true"]')?.getAttribute('aria-description')).toBe('太远了');
    lb?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    lb?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    lb?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    lb?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(await p).toBe('p3');
    s.stage.dispose();
  });

  it('下方有一句话告诉访客点哪儿，编号列表只给读屏用；选完一起收走', async () => {
    const s = makeStage();
    const p = s.stage.pickTarget(cands, { timeoutMs: 5000, signal: new AbortController().signal, hint: '点一下想让它演的地方', theme: 'dark' });
    const tip = s.root().querySelector<HTMLElement>('.pawge-pick-hint');
    const lb = s.root().querySelector<HTMLElement>('.pawge-listbox');
    expect(tip?.textContent).toBe('点一下想让它演的地方');
    expect(tip?.dataset['theme']).toBe('dark');
    expect(lb?.getAttribute('aria-labelledby')).toBe(tip?.id);
    expect(lb?.getBoundingClientRect().width ?? 99).toBeLessThanOrEqual(1);
    // 用上方向键之前，页面上没有哪一框先亮着
    expect(s.root().querySelector('.pawge-target[data-current]')).toBeNull();
    lb?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(s.root().querySelectorAll('.pawge-target[data-current]').length).toBe(1);
    lb?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await p).toBeNull();
    expect(s.root().querySelector('.pawge-pick-hint')).toBeNull();
    s.stage.dispose();
  });

  it('边挑边滚：滚停后滚进来的也亮框、也选得中，鼠标底下没变的框不重画；滚着就不算走开了，一个能选的都没有就留着原来的', async () => {
    const s = makeStage();
    const first = { id: 'old' as never, rect: { x: 10, y: 10, width: 100, height: 40 }, ok: true as const };
    const fresh = { id: 'new' as never, rect: { x: 10, y: 300, width: 100, height: 40 }, ok: true as const };
    let now: ReadonlyArray<typeof first> = [first];
    let done = false;
    const p = s.stage.pickTarget([first], { timeoutMs: 1200, signal: new AbortController().signal, again: () => now });
    void p.then(() => (done = true));
    const boxes = (): HTMLElement[] => [...s.root().querySelectorAll<HTMLElement>('.pawge-target')];
    const scroll = async (ms: number): Promise<void> => {
      document.dispatchEvent(new Event('scroll'));
      await new Promise((r) => setTimeout(r, ms));
    };
    const [was] = boxes();
    await scroll(400);
    expect(boxes()[0], '没变的框还是原来那个').toBe(was);
    now = [];
    await scroll(400);
    expect(boxes()).toEqual([was]);
    now = [fresh];
    await scroll(400);
    expect(boxes().map((b) => b.style.top)).toEqual(['300px']);
    expect(s.root().querySelectorAll('.pawge-option').length).toBe(1);
    await scroll(800);
    expect(done, '一直在滚着找，不当成走开了').toBe(false);
    // 页面里有一条一直自己滚着的：照样隔一阵就看一眼
    now = [first];
    for (let i = 0; i < 16; i++) await scroll(90);
    expect(boxes().map((b) => b.style.top)).toEqual(['10px']);
    // 刚滚过来、框还没换上就点：照现在的认
    now = [{ ...fresh, id: 'newer' as never, rect: { x: 10, y: 400, width: 100, height: 40 } }];
    s.root().querySelector('.pawge-target-layer')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: 420 }));
    expect(await p).toBe('newer');
    s.stage.dispose();
  }, 20_000);

  it('中止与超时返回 null', async () => {
    const s = makeStage();
    const ac = new AbortController();
    const p = s.stage.pickTarget(cands, { timeoutMs: 5000, signal: ac.signal });
    ac.abort();
    expect(await p).toBeNull();
    expect(await s.stage.pickTarget(cands, { timeoutMs: 5, signal: new AbortController().signal })).toBeNull();
    s.stage.dispose();
  });
});
