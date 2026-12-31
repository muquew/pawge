/** 舞台、可插拔浮层、舞台回调与语义手势（蓝图 3.2、3.3；StageHooks 等为实施计划 G1、G2 补全）。 */
import type { PetMeta } from './pet.js';
import type { DiagnosticEntry, EntityId, Rect2D } from './primitives.js';
import type { SlotSurfaces } from './surface.js';

export interface BubbleRenderPayload {
  readonly slotId: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly text: string;
  readonly icon?: string | undefined;
  readonly theme: 'light' | 'dark';
  readonly durationMs: number;
  /**
   * 气泡最好别压住的地方（锚点附近的正文、标题、按钮），与锚点同一坐标系。
   * 浮层在锚点上方左右挪一挪、往上抬一点，挑盖得最少的位置（可选）。
   */
  readonly keepOff?: ReadonlyArray<Rect2D> | undefined;
  /**
   * 可有可无的话（宠物自己的闲话、技能名）：挪到哪儿都要压着 keepOff 里的字就干脆不说，
   * 不在访客正读的字上面插话。引导、故障提示、站长让它说的话不设（可选）
   */
  readonly optional?: boolean | undefined;
  /** 说话的那只的身子（和锚点同一坐标系）：非说不可的话，头顶放不下、或头顶全是字时，放到它旁边或脚下（可选） */
  readonly body?: Rect2D | undefined;
}

export interface ContextMenuAction {
  readonly id: string;
  readonly label: string;
  readonly icon?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly disabledReason?: string | undefined;   // 置灰原因，读屏与悬停提示可见
  readonly checked?: boolean | undefined;         // 单选 / 开关项
  readonly progress?: number | undefined;         // [0, 1] 冷却进度（技能盘）
  readonly children?: ReadonlyArray<ContextMenuAction> | undefined; // 子菜单
  readonly badge?: boolean | undefined;           // 小红点（首次引导，第 5.8 节第三部分）
  readonly onSelect?: (() => void) | undefined;   // 有 children 时可省略
}

export interface StageChromeProvider {
  mount(hostLayer: HTMLElement): void;
  showBubble(payload: BubbleRenderPayload, peerAnchors: ReadonlyArray<{ x: number; y: number }>): void;
  hideBubble(slotId: string): void;
  /**
   * 气泡跟着宠物走：锚点移动时由舞台转交（可选；不实现时气泡停在显示时的位置）。
   * keepOff 是新位置附近要尽量让开的字（同 BubbleRenderPayload.keepOff）：跟过去会压着字的，先停在没压着字的原处，
   * 只让尾巴跟着头（宠物站定时头挪几像素，刚说的话不一闪就没）；停不住了，可省的收起，必说的重新挑地方。
   * body 同 BubbleRenderPayload.body
   */
  moveBubble?(slotId: string, anchorX: number, anchorY: number, keepOff?: ReadonlyArray<Rect2D>, body?: Rect2D): void;
  /** 这一点（mount 给的那一层里的坐标）落在哪只宠物的气泡上（可选）：右键点气泡，等于右键点说话的那只 */
  bubbleAt?(x: number, y: number): string | null;
  /**
   * via 不填按 pointer：鼠标、手指打开的，先不亮着第一条，按了方向键才亮。
   * keepOff（可选）：手指按着的那只宠物的身子，菜单放在它旁边、下面或上面，别盖住它；不填就开在 (x, y)
   */
  openContextMenu(x: number, y: number, items: ReadonlyArray<ContextMenuAction>, theme: 'light' | 'dark', via?: 'pointer' | 'keyboard', keepOff?: Rect2D): void;
  closeContextMenu(): void;
  /** 菜单这会儿开着吗（可选）：开着的时候，那只宠物在原地等，不自己走开。不实现就当没开着 */
  menuOpen?(): boolean;
  dispose(): void;
}

/** 舞台测得的视口信息（坐标系见第 2 章开头的唯一不变量） */
export interface StageViewportInfo {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  /** visualViewport 相对布局视口的可见矩形；不支持时等于 {0, 0, width, height} */
  readonly visible: Rect2D;
  readonly pinchScale: number;
  readonly reducedMotion: boolean;
  /** 主要靠手指点（指点设备不能悬停：手机、平板）：操作提示说“长按”，不说“右键”。不填按不是算 */
  readonly touch?: boolean | undefined;
  readonly pageVisible: boolean;
}

/** 四级帧率调度器的一拍：舞台只跑一个 rAF，节拍取各槽位最高档；hidden 档停掉 rAF（第 3.4 节、11.1） */
export interface StageFrame {
  readonly nowMs: number;
  /** 本拍到期的槽位与各自距上次步进的真实间隔（秒，未钳制；内核再钳制到 <= 1/15 s） */
  readonly dueSlots: ReadonlyArray<{ readonly slotId: string; readonly dt: number }>;
}

/** core 注入给舞台的回调：舞台只负责采集与归一化，判断与编排一律交回 core（第 1.4、3.3 节） */
export interface StageHooks {
  /** 1.4 第 1 步：捕获阶段 pointerdown 先经此让路（core 转调 DomSandboxController.preemptAtPoint），返回是否回滚了租约 */
  preemptAtPoint(x: number, y: number): boolean;
  /** 按槽位叠放逆序执行 getBounds + hitTest，返回命中的槽位；须为 O(槽位数)，touchstart 仲裁与悬停检测都调用它 */
  hitTestSlots(x: number, y: number): string | null;
  /** 正在走动的宠物，刚才是不是还在这一点上（可选）：右键瞄着它点下去，它已经走开半步，仍算点中 */
  hitTestTrail?(x: number, y: number): string | null;
  /** 这只宠物这会儿画在哪个方框里（可选，含高出头顶、甩在身后的），没有时为 null。它站在 iframe 前面时，舞台照着它的样子替它接住指针 */
  drawnBoxOf?(slotId: string): Rect2D | null;
  onInteraction(slotId: string, event: StageInteractionEvent): void;
  /** 右键 / 长按 / 快捷键请求打开菜单；slotId 为 null 表示不针对具体宠物（如“它在别处”状态）。held：手指（手写笔）按在它身上长按出来的 */
  onMenuRequest(request: { readonly slotId: string | null; readonly x: number; readonly y: number; readonly via: 'pointer' | 'keyboard'; readonly held?: boolean | undefined }): void;
  onFrame(frame: StageFrame): void;
  onViewportChange(viewport: StageViewportInfo): void;
  /** 舞台统一监听的页面生命周期：core 据此回滚租约、落盘与暂停（第 3.1 节第 4 条、6.1 节第 5 条、6.2 节 bfcache） */
  onLifecycle(event: 'beforeprint' | 'afterprint' | 'pagehide' | 'pageshow' | 'hidden' | 'visible'): void;
  /** 舞台自身的诊断（如 touchstart 处理超过 1ms 记 warn），由 core 写入环形诊断 */
  onDiagnostic(entry: DiagnosticEntry): void;
  /** 站长开启的全局快捷键被按下（焦点在可编辑区时不触发，第 3.5 节）；如何响应由 core 决定 */
  onHotkey(action: 'toggleVisible' | 'openMenu'): void;
}

/** 选目标模式里的一个框：rect 是视口坐标；ok 不是 true 的点不了，reason 是为什么 */
export interface PickCandidate {
  readonly id: EntityId;
  readonly rect: Rect2D;
  readonly ok: true | { readonly reason: string };
  /** 固定在窗口上，不跟着页面滚 */
  readonly isFixed?: boolean | undefined;
}

export interface StageController {
  readonly proxyHostElement: HTMLElement; // 注入给 DomSandboxController 的 .pawge-sandbox-proxies 隔离层
  readonly viewport: StageViewportInfo;
  /** 浮层转交（StageChromeProvider 渲染）：文本与菜单项由 core 组装，舞台负责定位、1 / pinchScale 反向缩放与焦点管理 */
  showBubble(payload: BubbleRenderPayload, peerAnchors: ReadonlyArray<{ readonly x: number; readonly y: number }>): void;
  hideBubble(slotId: string): void;
  /** 把已显示的气泡移到新锚点（宠物走动时每帧调用，锚点不变时不调用）；keepOff 见 StageChromeProvider.moveBubble */
  moveBubble?(slotId: string, anchorX: number, anchorY: number, keepOff?: ReadonlyArray<Rect2D>, body?: Rect2D): void;
  /** keepOff：别盖住的那只宠物的身子（手指长按打开时给），见 StageChromeProvider.openContextMenu */
  openMenu(x: number, y: number, items: ReadonlyArray<ContextMenuAction>, opts: { readonly theme: 'light' | 'dark'; readonly via: 'pointer' | 'keyboard'; readonly keepOff?: Rect2D | undefined }): void;
  closeMenu(): void;
  /** 菜单这会儿开着吗（可选），见 StageChromeProvider.menuOpen */
  readonly menuOpen?: boolean | undefined;
  /** 为槽位创建分层自适应画布组（body 常驻，fxUnder/fxOver 惰性创建与回收）；renderMode 为 webgl2 而浏览器拿不到 WebGL2 上下文时立即以 ERR_SURFACE_UNAVAILABLE 抛出 */
  allocateSlotSurfaces(slotId: string, renderMode: PetMeta['renderMode']): SlotSurfaces;
  releaseSlotSurfaces(slotId: string): void;
  setModalYield(active: boolean, modalMinZIndex: number | null): void;
  setVisible(visible: boolean): void;
  setSlotFrameRate(slotId: string, tier: 'active' | 'idle' | 'sleep'): void;
  /** 停放槽位（第 6.2 节非主权标签页）：容器不显示、不参与帧调度；全部槽位停放时舞台不跑 rAF。宠物与其状态保留在内存 */
  setSlotParked(slotId: string, parked: boolean): void;
  /** 隐私面纱：以槽位容器 CSS opacity 施加，1 为正常（第 7.2 节） */
  setSlotVeil(slotId: string, opacity: number): void;
  /** 选目标模式（第 5.8 节）：显示拦截层与候选高亮，返回用户选中的 EntityId，取消时为 null。hint 是显示在下方的一句话，告诉访客点哪儿；avoid 是那句话也别盖住的地方（宠物的身子）；again 是“现在能选哪些”，访客边挑边滚页面时，滚停后照它重画（空的就留着原来的） */
  pickTarget(candidates: ReadonlyArray<PickCandidate>, opts: { readonly timeoutMs: number; readonly signal: AbortSignal; readonly hint?: string | undefined; readonly theme?: 'light' | 'dark' | undefined; readonly avoid?: ReadonlyArray<Rect2D> | undefined; readonly again?: (() => ReadonlyArray<PickCandidate>) | undefined }): Promise<EntityId | null>;
  /** 经 .pawge-live 区域朗读（仅站长 announce 时使用） */
  announce(text: string): void;
  /** 菜单“记忆 → 导出”：以下载方式把文本交给用户（第 6.1 节） */
  saveFile(filename: string, mime: string, content: string): void;
  /** 菜单“记忆 → 导入”：须在菜单项的 onSelect 内同步调用（用户手势）；用户取消或读取失败时为 null */
  openFile(accept: string): Promise<string | null>;
  dispose(): void;
}

export type StageInteractionEvent =
  | { readonly type: 'hoverStart' | 'hoverEnd'; readonly x: number; readonly y: number }
  | { readonly type: 'tap' | 'doubleTap'; readonly x: number; readonly y: number }
  | { readonly type: 'pet'; readonly intensity: number; readonly x: number; readonly y: number }
  | { readonly type: 'grabStart'; readonly x: number; readonly y: number }
  | { readonly type: 'dragMove'; readonly x: number; readonly y: number; readonly dx: number; readonly dy: number }
  | { readonly type: 'throwRelease'; readonly x: number; readonly y: number; readonly vx: number; readonly vy: number };
