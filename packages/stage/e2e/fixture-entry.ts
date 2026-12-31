/**
 * 浏览器端到端夹具：一只 60×60 的方块“宠物”，命中检测、拖拽跟手与绘制都走真实舞台。
 * 由 e2e/harness.ts 用 rolldown 打包成 IIFE，内联进带 nonce 的 <script>。
 */
import type { StageInteractionEvent } from '@pawge/contracts';
import { DefaultChrome, createStage } from '../src/index.js';

interface FixtureLogEntry {
  readonly type: string;
  readonly [k: string]: unknown;
}

declare global {
  interface Window {
    __pawge: {
      readonly log: FixtureLogEntry[];
      readonly pet: { x: number; y: number; w: number; h: number };
      readonly stage: ReturnType<typeof createStage>;
      /** 舞台的 Shadow：closed 的时候从外面拿不到 */
      readonly root: ShadowRoot;
      rafCalls: number;
      frames: number;
      bodyCanvas(): { width: number; height: number; cssWidth: string } | null;
    };
  }
}

const origRaf = window.requestAnimationFrame.bind(window);
let rafCalls = 0;
window.requestAnimationFrame = (cb) => {
  rafCalls++;
  if (typeof window.__pawge !== 'undefined') window.__pawge.rafCalls = rafCalls;
  return origRaf(cb);
};

const log: FixtureLogEntry[] = [];
const pet = { x: 80, y: 260, w: 60, h: 60 };
const inside = (x: number, y: number): boolean => x >= pet.x && x <= pet.x + pet.w && y >= pet.y && y <= pet.y + pet.h;
const script = document.currentScript as HTMLScriptElement | null;

const roots: ShadowRoot[] = [];
const attach = Element.prototype.attachShadow; // eslint-disable-line @typescript-eslint/unbound-method
Element.prototype.attachShadow = function (this: Element, init) {
  const made = attach.call(this, init);
  roots.push(made);
  return made;
};

const stage = createStage({
  zIndex: 2147483000,
  shadowMode: script?.dataset['shadow'] === 'open' ? 'open' : 'closed',
  styleNonce: script?.nonce ?? null,
  chrome: new DefaultChrome(),
  hotkeys: { toggleVisible: 'Alt+Shift+P', openMenu: null },
  hooks: {
    preemptAtPoint: () => false,
    hitTestSlots: (x, y) => (inside(x, y) ? 'slot-0' : null),
    drawnBoxOf: () => ({ x: pet.x, y: pet.y, width: pet.w, height: pet.h }),
    onInteraction: (_slot, e: StageInteractionEvent) => {
      log.push({ ...e });
      if (e.type === 'dragMove') {
        pet.x += e.dx;
        pet.y += e.dy;
      }
    },
    onMenuRequest: (r) => log.push({ type: 'menu', ...r }),
    onFrame: (f) => {
      window.__pawge.frames++;
      for (const { slotId } of f.dueSlots) {
        if (slotId !== 'slot-0') continue;
        const ctx = surfaces.body.begin({ x: pet.x, y: pet.y, width: pet.w, height: pet.h }) as CanvasRenderingContext2D;
        ctx.fillStyle = '#4a7dff';
        ctx.fillRect(pet.x, pet.y, pet.w, pet.h);
      }
    },
    onViewportChange: (v) => log.push({ type: 'viewport', dpr: v.dpr }),
    onLifecycle: (e) => log.push({ type: 'lifecycle', e }),
    onDiagnostic: (d) => log.push({ type: 'diagnostic', ...d }),
    onHotkey: (a) => log.push({ type: 'hotkey', a }),
  },
});
Element.prototype.attachShadow = attach;
const [root] = roots;
if (!root) throw new Error('no stage');
const surfaces = stage.allocateSlotSurfaces('slot-0', 'canvas2d');

window.__pawge = {
  log,
  pet,
  stage,
  root,
  rafCalls,
  frames: 0,
  bodyCanvas: () => {
    const c = surfaces.body.canvas;
    return { width: c.width, height: c.height, cssWidth: c.style.width };
  },
};
