import type {
  BubbleRenderPayload,
  ContextMenuAction,
  EntityId,
  PetMeta,
  Rect2D,
  StageChromeProvider,
  StageController,
  StageHooks,
  StageInteractionEvent,
  StageViewportInfo,
} from '@pawge/contracts';
import { createFakeSurfaces, type FakeSlotSurfaces } from '../fake-surfaces.js';

/**
 * 舞台替身（实施计划 G6）：不创建任何 DOM，记录 core 对舞台的全部调用，
 * 并提供驱动 StageHooks 的方法（模拟按下、手势、帧节拍、生命周期），供阶段 1 的 core 测试使用。
 */
export interface FakeStageOptions {
  readonly hooks: StageHooks;
  readonly chrome?: StageChromeProvider | undefined;
  readonly viewport?: Partial<StageViewportInfo> | undefined;
  readonly zIndex?: number | undefined;
}

export type FakeStageCall =
  | { readonly op: 'allocate'; readonly slotId: string; readonly renderMode: PetMeta['renderMode'] }
  | { readonly op: 'release'; readonly slotId: string }
  | { readonly op: 'modalYield'; readonly active: boolean; readonly modalMinZIndex: number | null }
  | { readonly op: 'visible'; readonly visible: boolean }
  | { readonly op: 'frameRate'; readonly slotId: string; readonly tier: 'active' | 'idle' | 'sleep' }
  | { readonly op: 'veil'; readonly slotId: string; readonly opacity: number }
  | { readonly op: 'parked'; readonly slotId: string; readonly parked: boolean }
  | { readonly op: 'showBubble'; readonly payload: BubbleRenderPayload }
  | { readonly op: 'hideBubble'; readonly slotId: string }
  | { readonly op: 'moveBubble'; readonly slotId: string; readonly anchorX: number; readonly anchorY: number }
  | { readonly op: 'openMenu'; readonly x: number; readonly y: number; readonly items: ReadonlyArray<ContextMenuAction>; readonly via: 'pointer' | 'keyboard' }
  | { readonly op: 'closeMenu' }
  | { readonly op: 'announce'; readonly text: string }
  | { readonly op: 'saveFile'; readonly filename: string; readonly mime: string; readonly content: string }
  | { readonly op: 'openFile'; readonly accept: string }
  | { readonly op: 'pickTarget'; readonly candidates: ReadonlyArray<{ readonly id: EntityId; readonly rect: Rect2D }> }
  | { readonly op: 'dispose' };

export class FakeStage implements StageController {
  readonly calls: FakeStageCall[] = [];
  readonly surfaces: Map<string, FakeSlotSurfaces> = new Map();
  readonly frameRates: Map<string, 'active' | 'idle' | 'sleep'> = new Map();
  readonly veils: Map<string, number> = new Map();
  /** 当前停放的槽位（与真实舞台一致：停放槽位不到期，全部停放时不发帧） */
  readonly parked: Set<string> = new Set();
  readonly proxyHostElement: HTMLElement;
  readonly hooks: StageHooks;
  readonly chrome: StageChromeProvider | null;
  viewport: StageViewportInfo;
  zIndex: number;
  visible = true;
  menuOpen = false;
  disposed = false;
  /** 下一次 openFile 的回答（模拟用户选中的文件内容；null 为取消） */
  nextFile: string | null = null;
  /** 下一次 pickTarget 的回答；函数形式可按候选决定 */
  nextPick: EntityId | null | ((ids: ReadonlyArray<EntityId>) => EntityId | null) = null;
  #nowMs = 0;
  readonly #lastStep = new Map<string, number>();

  constructor(opts: FakeStageOptions) {
    this.hooks = opts.hooks;
    this.chrome = opts.chrome ?? null;
    this.zIndex = opts.zIndex ?? 2147483000;
    const width = opts.viewport?.width ?? 1280;
    const height = opts.viewport?.height ?? 800;
    this.viewport = {
      width,
      height,
      dpr: 1,
      visible: { x: 0, y: 0, width, height },
      pinchScale: 1,
      reducedMotion: false,
      pageVisible: true,
      ...opts.viewport,
    };
    this.proxyHostElement = typeof document === 'undefined' ? ({} as HTMLElement) : document.createElement('div');
  }

  allocateSlotSurfaces(slotId: string, renderMode: PetMeta['renderMode']): FakeSlotSurfaces {
    this.calls.push({ op: 'allocate', slotId, renderMode });
    const s = createFakeSurfaces(renderMode, this.viewport.dpr);
    this.surfaces.set(slotId, s);
    this.frameRates.set(slotId, 'active');
    return s;
  }
  releaseSlotSurfaces(slotId: string): void {
    this.calls.push({ op: 'release', slotId });
    this.surfaces.delete(slotId);
    this.frameRates.delete(slotId);
    this.#lastStep.delete(slotId);
    this.parked.delete(slotId);
  }
  setModalYield(active: boolean, modalMinZIndex: number | null): void {
    this.calls.push({ op: 'modalYield', active, modalMinZIndex });
    this.zIndex = active && modalMinZIndex !== null ? Math.max(0, modalMinZIndex - 1) : 2147483000;
  }
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.calls.push({ op: 'visible', visible });
  }
  setSlotFrameRate(slotId: string, tier: 'active' | 'idle' | 'sleep'): void {
    this.frameRates.set(slotId, tier);
    this.calls.push({ op: 'frameRate', slotId, tier });
  }
  setSlotParked(slotId: string, parked: boolean): void {
    if (parked) this.parked.add(slotId);
    else if (this.parked.delete(slotId)) this.#lastStep.delete(slotId);
    this.calls.push({ op: 'parked', slotId, parked });
  }
  setSlotVeil(slotId: string, opacity: number): void {
    this.veils.set(slotId, opacity);
    this.calls.push({ op: 'veil', slotId, opacity });
  }
  showBubble(payload: BubbleRenderPayload, peerAnchors: ReadonlyArray<{ readonly x: number; readonly y: number }>): void {
    this.calls.push({ op: 'showBubble', payload });
    this.chrome?.showBubble(payload, peerAnchors);
  }
  hideBubble(slotId: string): void {
    this.calls.push({ op: 'hideBubble', slotId });
    this.chrome?.hideBubble(slotId);
  }
  moveBubble(slotId: string, anchorX: number, anchorY: number, keepOff?: ReadonlyArray<Rect2D>): void {
    this.calls.push({ op: 'moveBubble', slotId, anchorX, anchorY });
    this.chrome?.moveBubble?.(slotId, anchorX, anchorY, keepOff);
  }
  openMenu(x: number, y: number, items: ReadonlyArray<ContextMenuAction>, opts: { readonly theme: 'light' | 'dark'; readonly via: 'pointer' | 'keyboard' }): void {
    this.menuOpen = true;
    this.calls.push({ op: 'openMenu', x, y, items, via: opts.via });
    this.chrome?.openContextMenu(x, y, items, opts.theme);
  }
  closeMenu(): void {
    this.menuOpen = false;
    this.calls.push({ op: 'closeMenu' });
    this.chrome?.closeContextMenu();
  }
  pickTarget(
    candidates: ReadonlyArray<{ readonly id: EntityId; readonly rect: Rect2D; readonly ok: true | { readonly reason: string } }>,
    opts: { readonly timeoutMs: number; readonly signal: AbortSignal },
  ): Promise<EntityId | null> {
    this.calls.push({ op: 'pickTarget', candidates: candidates.map((c) => ({ id: c.id, rect: c.rect })) });
    if (opts.signal.aborted) return Promise.resolve(null);
    const ids = candidates.filter((c) => c.ok === true).map((c) => c.id);
    const pick = typeof this.nextPick === 'function' ? this.nextPick(ids) : this.nextPick;
    return Promise.resolve(pick !== null && ids.includes(pick) ? pick : null);
  }
  announce(text: string): void {
    this.calls.push({ op: 'announce', text });
  }
  saveFile(filename: string, mime: string, content: string): void {
    this.calls.push({ op: 'saveFile', filename, mime, content });
  }
  openFile(accept: string): Promise<string | null> {
    this.calls.push({ op: 'openFile', accept });
    return Promise.resolve(this.nextFile);
  }
  dispose(): void {
    this.disposed = true;
    this.calls.push({ op: 'dispose' });
    this.surfaces.clear();
  }

  // —— 驱动 StageHooks 的测试方法 ——

  /** 推进时钟并发出一拍：按各槽位帧率档决定谁到期（与真实舞台同一规则：节拍取最高档） */
  tick(dtSec: number): void {
    this.#nowMs += dtSec * 1000;
    const due: Array<{ slotId: string; dt: number }> = [];
    const interval = { active: 1000 / 60, idle: 1000 / 30, sleep: 1000 / 15 } as const;
    let active = this.frameRates.size === 0;
    for (const [slotId, tier] of this.frameRates) {
      if (this.parked.has(slotId)) continue;
      active = true;
      const last = this.#lastStep.get(slotId) ?? this.#nowMs - dtSec * 1000;
      if (this.#nowMs - last + 0.5 >= interval[tier] || dtSec * 1000 >= interval[tier]) {
        due.push({ slotId, dt: (this.#nowMs - last) / 1000 });
        this.#lastStep.set(slotId, this.#nowMs);
      }
    }
    if (active && this.visible && this.viewport.pageVisible) this.hooks.onFrame({ nowMs: this.#nowMs, dueSlots: due });
  }

  get nowMs(): number {
    return this.#nowMs;
  }

  /** 模拟捕获阶段 pointerdown：先让路，再命中检测；返回命中的槽位 */
  pointerDown(x: number, y: number): { readonly preempted: boolean; readonly slotId: string | null } {
    const preempted = this.hooks.preemptAtPoint(x, y);
    return { preempted, slotId: this.hooks.hitTestSlots(x, y) };
  }

  interact(slotId: string, event: StageInteractionEvent): void {
    this.hooks.onInteraction(slotId, event);
  }

  requestMenu(slotId: string | null, x: number, y: number, via: 'pointer' | 'keyboard' = 'pointer'): void {
    this.hooks.onMenuRequest({ slotId, x, y, via });
  }

  lifecycle(event: Parameters<StageHooks['onLifecycle']>[0]): void {
    if (event === 'hidden') this.viewport = { ...this.viewport, pageVisible: false };
    if (event === 'visible') this.viewport = { ...this.viewport, pageVisible: true };
    this.hooks.onLifecycle(event);
  }

  hotkey(action: Parameters<StageHooks['onHotkey']>[0]): void {
    this.hooks.onHotkey(action);
  }

  resize(patch: Partial<StageViewportInfo>): void {
    this.viewport = { ...this.viewport, ...patch };
    this.hooks.onViewportChange(this.viewport);
  }

  /** 菜单项按 id 路径查找并选择（如 ['skills', 'stamp']） */
  selectMenu(path: ReadonlyArray<string>): boolean {
    const last = [...this.calls].reverse().find((c) => c.op === 'openMenu');
    if (last?.op !== 'openMenu') return false;
    let items: ReadonlyArray<ContextMenuAction> | undefined = last.items;
    let found: ContextMenuAction | undefined;
    for (const id of path) {
      found = items?.find((i) => i.id === id);
      items = found?.children;
    }
    if (!found?.onSelect || found.disabled === true) return false;
    found.onSelect();
    return true;
  }
}
