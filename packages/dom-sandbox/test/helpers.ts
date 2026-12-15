import type { DiagnosticEntry, DomFxSession, EntityId, SlotDomSandbox } from '@pawge/contracts';
import { entityId } from '@pawge/testkit';
import { DomSandbox, type DomSandboxOptions } from '../src/index.js';

let root: HTMLElement | null = null;
let stageHost: HTMLElement | null = null;

/** 在 body 里放一段夹具 HTML（测试代码，不进入产物） */
export function fixture(html: string): HTMLElement {
  root?.remove();
  root = document.createElement('div');
  root.id = 'fixture';
  root.innerHTML = html;
  document.body.append(root);
  window.scrollTo(0, 0);
  return root;
}

export interface Rig {
  readonly sandbox: DomSandbox;
  readonly proxyHost: HTMLElement;
  readonly diagnostics: DiagnosticEntry[];
  id(el: Element | null): EntityId;
  slot(slotId?: string): SlotDomSandbox;
  open(slotId?: string, origin?: 'auto' | 'user', signal?: AbortSignal): DomFxSession;
  clock: { t: number };
}

let current: DomSandbox | null = null;

export function rig(opts: Partial<Omit<DomSandboxOptions, 'resolver' | 'proxyHost'>> & { readonly fakeClock?: boolean } = {}): Rig {
  current?.dispose();
  stageHost?.remove();
  // 与舞台同名的宿主元素：takeDomSnapshot 默认跳过它，代理层位于其 Shadow 内
  stageHost = document.createElement('pawge-stage-host');
  stageHost.style.setProperty('position', 'fixed');
  stageHost.style.setProperty('inset', '0');
  stageHost.style.setProperty('pointer-events', 'none');
  const shadow = stageHost.attachShadow({ mode: 'open' });
  const proxyHost = document.createElement('div');
  proxyHost.className = 'pawge-sandbox-proxies';
  proxyHost.style.setProperty('position', 'absolute');
  proxyHost.style.setProperty('inset', '0');
  shadow.append(proxyHost);
  document.documentElement.append(stageHost);
  const ids = new Map<EntityId, Element>();
  const reverse = new WeakMap<Element, EntityId>();
  let n = 0;
  const diagnostics: DiagnosticEntry[] = [];
  const clock = { t: 0 };
  const sandbox = new DomSandbox({
    resolver: { resolve: (id) => {
      const el = ids.get(id);
      return el?.isConnected === true ? el : null;
    } },
    proxyHost,
    selfCheck: true,
    onDiagnostic: (e) => diagnostics.push(e),
    ...(opts.fakeClock === true ? { now: () => clock.t } : {}),
    ...opts,
  });
  current = sandbox;
  const r: Rig = {
    sandbox,
    proxyHost,
    diagnostics,
    clock,
    id(el) {
      if (!el) throw new Error('fixture element missing');
      let v = reverse.get(el);
      if (v === undefined) {
        v = entityId(`e${String(++n)}`);
        reverse.set(el, v);
        ids.set(v, el);
      }
      return v;
    },
    slot: (slotId = 'a') => sandbox.createSlotView(slotId),
    open(slotId = 'a', origin = 'user', signal = new AbortController().signal) {
      const res = sandbox.createSlotView(slotId).openSession({ origin, signal });
      if (!res.ok) throw new Error(`session denied: ${res.reason}`);
      return res.session;
    },
  };
  return r;
}

export function cleanup(): void {
  current?.dispose();
  current = null;
  stageHost?.remove();
  stageHost = null;
  root?.remove();
  root = null;
  // 用例失败时也不把宿主表、选区带进下一个用例
  document.adoptedStyleSheets = [];
  document.getSelection()?.removeAllRanges();
  window.scrollTo(0, 0);
}

export function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

export async function frames(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await nextFrame();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 等 MutationObserver / IntersectionObserver 回调 */
export async function flushObservers(): Promise<void> {
  await Promise.resolve();
  await nextFrame();
  await nextFrame();
}

export function pawgeAnimations(el: Element = document.documentElement): Animation[] {
  return (el === document.documentElement ? document.getAnimations() : el.getAnimations()).filter((a) => a.id.startsWith('pawge:'));
}
