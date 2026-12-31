/** 页面空间感知快照与内核注入的窄接口（蓝图 4.3；beginFrame 为实施计划 G4 补全）。 */
import type { EntityId, Rect2D } from './primitives.js';

export type PlatformSemantic = 'text' | 'heading' | 'code' | 'media' | 'control' | 'edge';
export type PlatformMaterial = 'paper' | 'code' | 'glass' | 'media' | 'control' | 'ground';

export interface ScrollContainerSnapshot {
  readonly id: EntityId;
  readonly parentId: EntityId | null; // 构成嵌套滚动树（null 表示直接隶属顶层 window 文档流）
  readonly clipRect: Rect2D;
  readonly scrollLeft: number;
  readonly scrollTop: number;
}

export interface PageSnapshot {
  readonly frameId: number;
  readonly timestamp: number;
  readonly routeEpoch: number; // 每次 SPA 路由切换自增，纯数字零 URL 隐私泄露
  /** 整页（窗口）滚动位置，和这一帧的各个 rect 同步。一下跳滚很远时旧台面会整批消失，靠它知道页面往哪边、走了多远 */
  readonly scrollY?: number;
  readonly viewport: {
    readonly width: number;
    readonly height: number;
    /**
     * 看得见的窗口上沿、下沿（布局视口坐标），省略时就是 0 和 height。
     * 手机上内容比屏幕宽的页面、弹出软键盘时，布局视口比屏幕高，看得见的只是其中一块
     */
    readonly top?: number;
    readonly bottom?: number;
    readonly dpr: number;
    readonly theme: 'light' | 'dark';
    readonly modalActive: boolean;
    readonly modalMinZIndex: number | null; // 供舞台动态下调 z-index 退至自定义弹窗遮罩后方
  };
  readonly scrollContainers: ReadonlyArray<ScrollContainerSnapshot>;
  readonly platforms: ReadonlyArray<{
    readonly id: EntityId;
    readonly scrollParentId: EntityId | null;
    readonly rect: Rect2D; // 已与全部祖先 clipRect 求交后的真实可见框
    readonly walkableSegments: ReadonlyArray<readonly [number, number]>;
    /**
     * 上沿本来看得见、这会儿让别的东西（弹出来的菜单、弹窗、提示，fixed 的也算）盖住了的几截：从 x0 到 x1，`by` 是盖着它的那样东西的框。
     * 台面还在底下，不是没了：正站在那儿的不算踩空，那样东西一收走这一截就回到 walkableSegments 里（两头总在同一帧里换，不会空出一帧）。
     * 不在 walkableSegments 里，没站在上面的别往那儿去。ledges 里的也一样。没有被盖住的就不给。
     * 半透明的暗幕不算盖住（边只是暗了一点），弹窗只算板子后面的那一截；铺满窗口的一层实底、毛玻璃算，`by` 就是整个窗口那么大
     */
    readonly covered?: ReadonlyArray<{ readonly x0: number; readonly x1: number; readonly by: Rect2D }> | undefined;
    readonly semantic: PlatformSemantic;
    readonly material: PlatformMaterial;
    readonly materialSource: 'inferred' | 'declared' | 'fallback'; // declared 来自 data-pawge-material；fallback 为推断不出时的保守 paper（第 5.7 节）
    readonly surfaceColor: readonly [number, number, number, number]; // [R, G, B, A]
    readonly borderRadius: number;
    readonly climbLeft: boolean;
    readonly climbRight: boolean;
    /** 有看得见的外框（底色、描边、投影）；false 是一段没有外框的字，rect 是字的外框，不能站。手写的快照不给时按两侧能不能爬猜 */
    readonly framed?: boolean | undefined;
    /**
     * 看得见的上沿不是 rect 的上边（只在 ledges 里）：歪着放的卡片、照片，画在字后面的底色块。从左头到右头一条线，视口坐标；
     * 站在 x 处，脚就在这条线上那么高（不高过 rect 的上边：外层把它裁掉了一截）。platforms 里同一个 id 的那一份只认得出最高的一头，以这条线为准
     */
    readonly topLine?: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } | undefined;
    /** 两侧、下沿画没画出看得见的边：只有顶上一道线的条目、分节两样都没有，身子从那儿伸过去不挡什么。不给时都算画了 */
    readonly drawn?: { readonly sides: boolean; readonly bottom: boolean } | undefined;
    /** 字实际占的几块：末行比上面短，就分成“末行以上”和“末行”两块，末行后面的空白不算字；一行中间空着一大截的（标题和靠在行尾的 “#”、菜名和价钱）几头各算一块；有外框的代码块不含四周的留白。不给时整个 rect 都算 */
    readonly lines?: ReadonlyArray<Rect2D> | undefined;
    readonly isFixed: boolean;
    readonly perch: 'preferred' | 'normal' | 'never'; // 来自 data-pawge-perch
    readonly effectOffset: { readonly dx: number; readonly dy: number; readonly rotRad: number } | null; // 本平台正承受的 T1 效果位移（第 4.4 节）
    readonly hostCue: string | null;  // 来自 data-pawge-cue
    readonly domCapabilities: {
      readonly canComposite: boolean;            // T1：可见、非禁区、子树无 fixed / sticky 后代（变换会改变它们的定位基准）、面积 <= 35% 视口
      readonly canClip: boolean;                 // T1 clip-path：宿主自身无 clip-path
      readonly canLiftGlyph: boolean;            // T2 文字：见第 5.3 节适用条件
      readonly liftRegion: 'paint' | 'clone' | null; // T2 整块：可复绘 / 可内联克隆 / 不可
      readonly magnify?: boolean | undefined;    // 放大镜照得出放大的字：整块搬不动的（带按钮的代码块、太大太碎的），原物不动、只把看得见的字放大重画也行
    };
  }>;
  /**
   * 看得见上沿、它自己却不会去站的东西（可选）：输入框（密码框也是，只给几何）、视频、嵌入的框、进度条、几十像素的小按钮、行内的小标签、
   * 贴着白底的照片、很浅的灰卡片、浮在角上的提示、页头下沿、留白区（keepClear）和里面的东西……只有访客亲手把宠物放上去才站得住。闲逛、寻路、技能挑地方都不看它，
   * 原来该让开的照样让开。形状和 platforms 里的一样；和 platforms 里同一个 id 的是同一样东西，那儿一截能站的都没有、这儿有。
   * 歪着放的卡片、照片，画在字后面的斜色块：上沿在哪儿看 `topLine`
   */
  readonly ledges?: PageSnapshot['platforms'];
  readonly walls: ReadonlyArray<{ readonly side: 'left' | 'right'; readonly x: number; readonly top: number; readonly bottom: number; readonly platformId?: EntityId | undefined }>;
  readonly occluders: ReadonlyArray<{ readonly id: EntityId; readonly scrollParentId: EntityId | null; readonly rect: Rect2D; readonly borderRadius: number; readonly zOrder: number; readonly alwaysFront: boolean }>;
  readonly avoidZones: ReadonlyArray<{
    readonly id: EntityId;
    readonly rect: Rect2D;
    /** keepClear：页面作者用 [data-pawge-avoid] 标出的留白区（大标题、工具栏），宠物自己不在那里出生、停留或闲逛；访客亲手放上去照样站得住（见 ledges） */
    readonly reason: 'sensitiveInput' | 'input' | 'video' | 'activeControl' | 'floatingWidget' | 'keepClear';
  }>;
  /**
   * 当不了台面的字（宽不到 48px 或高不到 16px 的标签、页脚栏目名，不是段落标签、自己又没有外框的小字）：视口坐标的字框。
   * 宠物站的地方身子不压它们，气泡也让开；它们不能站、不能当目标。手写的快照可以不给
   */
  readonly bareText?: ReadonlyArray<Rect2D> | undefined;
  /**
   * 滚不走的整张画面（画图、表格、地图这类单屏应用里的画布、图表）：视口坐标。
   * 平时照样让开（每一块在 bareText 或 perch 为 never 的台面里也有，框一样）；让开以后窗口里一处能站的都没有时，
   * 宠物当它是背景，站在窗口下沿上，不一直等在窗口外面。会随页面滚走的不在这里：等它滚开就有地方了。手写的快照可以不给
   */
  readonly backdrops?: ReadonlyArray<Rect2D> | undefined;
  readonly signals: {
    readonly pointer: { readonly x: number; readonly y: number; readonly speed: number; readonly insideViewport: boolean };
    readonly scrollVelocityY: number;
    readonly isTyping: boolean;
    readonly activeMediaPlaying: boolean;
    readonly idleMs: number;
    readonly pageVisible: boolean;
    readonly routeJustChanged: boolean;
    readonly hasSelection: boolean; // 页面存在非折叠选区（只判断有无，从不读取选中内容）
    readonly appLike: boolean;      // 应用型页面（第 4.4 节）
    readonly msSinceScroll: number;
    /**
     * 刚打开、刚滚到页面别处：画面里有什么还没认全，platforms 里缺的、还没有可走线段的，过一会儿可能就有了。
     * 访客点名的技能等到它变成 false 再断定“附近没地方站”。手写的快照可以不给，当作认全了
     */
    readonly stillReading?: boolean | undefined;
    /** 焦点所在的回避区（reason 为 sensitiveInput 或 input），供安全裁决判定 avertGaze / yieldInput（第 7.2 节）；只比对元素身份，从不读取输入内容 */
    readonly focusedAvoidZoneId: EntityId | null;
  };
}

/** 微内核注入给 @pawge/perception 的极窄单向句柄登记器 */
export interface ElementRegistrar {
  register(el: Element): EntityId;
  /** 元素被原地换成了一个一模一样的（框架把列表整批重画）：id 跟着给顶替它的那个，拿着 id 的人不受影响 */
  adopt(id: EntityId, el: Element): void;
  sweepDisconnected(): void;
}

/** 微内核注入给 @pawge/dom-sandbox 的句柄解析器：沙箱只能经此由 EntityId 取回元素，已断开的元素返回 null */
export interface ElementResolver {
  resolve(id: EntityId): Element | null;
}

/** 微内核注入给 @pawge/perception 的租约几何只读视图（数据源是 dom-sandbox，经 core 转接，见第 4.4 节） */
export interface LeaseGeometryView {
  isFrozen(id: EntityId): boolean;
  effectOffset(id: EntityId): { readonly dx: number; readonly dy: number; readonly rotRad: number } | null;
}

export interface PerceptionStats {
  readonly scanMsP50: number;
  readonly scanMsP95: number;
  readonly platformCount: number;
  readonly degraded: boolean;
}

export interface PerceptionController {
  /** 1.4 第 2 步：应用本帧累积的滚动增量与 effectOffset，返回与本帧对齐的不可变快照（空闲重扫由感知层自行调度） */
  beginFrame(nowMs: number): PageSnapshot;
  getSnapshot(): PageSnapshot;
  registerDynamicElement(el: Element): EntityId | null; // 供 PawgeDirector 即时补测新节点
  /** 供 PawgeDiagnostics 汇总：扫描耗时分位数（毫秒）、当前平台数、是否处于变更风暴降级 */
  getStats(): PerceptionStats;
  pause(): void;
  resume(): void;
  dispose(): void;
}
