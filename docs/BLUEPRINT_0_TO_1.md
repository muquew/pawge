# Pawge 1.0 架构蓝图（从 0 到 1 终局规范）

> 一只真正生活在现代复杂网页里、可与网页万物深度互动、内外双层彻底正交解耦的数字小生命

---

## 目录

1. 产品终局定义与双层彻底解耦架构
2. 核心契约体系（`@pawge/contracts` — 全量可编译正交契约）
3. 舞台、穿透输入与可插拔浮层域（`@pawge/stage`）
4. 现代复杂网页空间感知域（`@pawge/perception`）
5. 事务化深度 DOM 交互沙箱域（`@pawge/dom-sandbox`）
6. 版本化记忆、跨端灵魂漫游与程序化音频域（`@pawge/storage` & `@pawge/audio`）
7. 微内核编排、故障熔断、诊断遥测与宿主协同域（`@pawge/core` & `@pawge/sdk`）
8. 可选正交公共工具包体系（`@pawge/kit-*`）
9. 工程体系、可视化工作台（Pet Studio）与混沌验证策略
10. 从 0 到 1.0 实施路线（六阶段交付闭环）
11. 1.0 全局工程红线与交付基线

---

## 1. 产品终局定义与双层彻底解耦架构

### 1.1 什么是“到 1.0”而非“到 0.x”

`0.x` 原型只解决“在简单静态长网页上画一只会走的小人”；**`1.0` 正式版**必须在真实互联网严苛生产环境中闭环以下六个维度：

1. **全地形攻克现代复杂网页拓扑**：原生支持 SPA 嵌套局部滚动容器（`overflow: auto/scroll`）、`position: sticky` 动态吸附切换、触控板双指缩放（`visualViewport`）、CSS `transform` 祖先、Open Shadow DOM、跨域 `<iframe>` 拖拽防吞事件、右下角客服浮窗智能出生避让以及单页无刷新路由跳转。
2. **高表现力且虚拟 DOM 零冲突的网页互动技能**：宠物能真实踩瘪按钮、吐舌拉拽标签、折弯卡片纸角、把标题里的单字抠出来当球颠再磁吸塞回原位；底层采用**零宿主节点插入/零重挂载技术**，即便 React 18/19 或 Vue 3 正在同步重渲染，或用户突袭框选复制（`Ctrl+C`），也保证 **0 框架报错、0ms 抢占与 100% 字节级无损复原**。
3. **内外双层彻底正交解耦**：宿主底座六大子域严禁横向互引；宠物模块内部同样遵循**躯体表现（Puppet）⊥ 空间运动（Locomotion）⊥ 大脑决策（Mind）⊥ 技能协程（Skills）**的正交协议，彻底杜绝跨层读写私有字段。
4. **鲜活且跨窗口/跨站点连贯的生命感**：120Hz 固定步长帧率无关物理、四维内驱、五维性格、连贯叙事习惯链、防死循环探索记忆、多宠同屏并坐防重叠与相遇社交、零外链程序化微音效；并在十开标签页时支持崩溃安全的**“单灵魂跨窗口漫游”**。
5. **生产级容错、严苛 CSP 免疫与故障自熔断**：纯内存矢量/点阵绘制路径天然免疫 `img-src 'none'` 等严苛 CSP；任一宠物运行期抛错由槽位级熔断器在 3 帧内精准隔离并自动回滚租约，绝不污染宿主 `window.onerror` / Sentry，也不波及同屏健康宠物。
6. **双向宿主协同与可观测性**：既支持 MV3 浏览器扩展零配合注入第三方站点，也支持站长通过声明式 `data-pawge-*` 地标与命令式 `PawgeDirector` API 编排站点交互向导，并内置零日志刷屏的结构化环形诊断遥测。

### 1.2 双层彻底解耦哲学（底座六域正交 + 宠内四维正交）

采用**“微内核正交底座 + 按需组合工具包 + 代码化自治宠物”**架构，并在宏观与微观两个层级同时锁死边界：

#### 第一层：宿主底座六域正交（杜绝大泥球 Runtime）
底座按单一职责拆分为六个独立包，**仅通过 `@pawge/contracts` 纯类型契约与微内核持有的不透明句柄 `EntityId` 通信**：
- **`@pawge/perception`（空间感知域）**：纯只读扫描宿主 DOM，通过窄接口向微内核注册 `EntityId <-> Element`，输出不可变快照 `PageSnapshot`。**零 DOM 写入、零画布感知、零存储感知。**
- **`@pawge/dom-sandbox`（宿主 DOM 事务沙箱域）**：独立管理宿主元素的弹性动画、几何裁切、零节点插入单字抠取（共享 `Highlight` 集合与按需挂载的顶层 `document.adoptedStyleSheets` 透明规则）与克隆遮罩租约。内核为每个宠物槽位包装受限视图 `SlotDomSandbox`（宠物只能操作与回滚自身租约，绝不能越权终止其他宠物租约）。
- **`@pawge/stage`（隔离舞台与穿透输入域）**：Shadow DOM 视口容器、多槽位 `<canvas>` 分配与 `visualViewport` 对齐、动态模态框层级退让、可插拔 UI 浮层（`StageChromeProvider`）、跨域 `iframe` 安全的 `hitTest` 捕获穿透手势及四级帧率调度器。**零宿主 DOM 扫描、零宿主 DOM 修改、不耦合任何具体宠物的内部渲染分层。**
- **`@pawge/storage`（版本化记忆与灵魂漫游域）**：信封版本化按宠隔离存储、Schema 迁移管线、JSON 导入导出，以及双后端可插拔的多标签 `PresenceCoordinator`（同源 Web Locks 协调 + 扩展跨站 Background 协调）。
- **`@pawge/audio`（程序化微音效域）**：零外部音频强依赖的 Web Audio 合成器与音效总线，统一管控用户手势解锁、活跃媒体自动避让静音与后台静默。
- **`@pawge/core`（微内核编排域）**：唯一持有 `ElementRegistry`（`EntityId <-> WeakRef<Element>`）与根 `DomSandboxController`，负责顶层窗口守卫、6 步原子热切换事务、槽位故障熔断器（`SlotCircuitBreaker`）、环形诊断遥测与 i18n 回退。

#### 第二层：宠物内部四维正交（根除渲染/物理/大脑/技能缠绕）
在顶层 `PetModule` 极简契约之下，`@pawge/contracts` 提供标准可选的**宠内四维正交协议**：
- **`PuppetAdapter`（纯躯体表现层）**：只接收姿态、微表情、2.5D 侧转角、视线、调色板与物理链缩放向画布绘制躯体，**零 DOM、零寻路、零 AI 逻辑**。
- **`LocomotionAdapter`（纯空间运动层）**：只消费 `PageSnapshot`、同伴占位与运动指令，基于固定物理子步解算刚体位置、实边攀爬与 A* 路径，**零私有字段外泄、零情绪/气泡逻辑**。
- **`MindAdapter`（纯大脑决策层）**：只消费归一化感知快照、运动快照、内驱记忆与同伴坐标，输出高层意图或习惯链，**与像素/矢量/3D 渲染形态完全解耦**。
- **`SkillDefinition`（五阶段可打断技能协程层）**：通过 `AbortSignal` 编排走位、蓄力、DOM 沙箱租约、跨屏画布道具与收尾复原，任何毫秒被打断均确定性退栈清理。

> **完全自治逃生舱**：常规宠物调用 `createModularPet({ puppet, locomotion, mind, skills })` 即可零耦合组装；非常规形态宠物（如多体群落、流体软体生物）可直接实现顶层 `PetModule`，底座对其内部实现零限制。

### 1.3 严格有向无环依赖图（DAG）

```text
                        ┌──────────────────────┐
                        │   @pawge/contracts   │ (纯 TS 类型与正交协议，0 运行时代码)
                        └──────────┬───────────┘
         ┌──────────────┬──────────┼──────────┬──────────────┬──────────────┐
         ▼              ▼          ▼          ▼              ▼              ▼
  @pawge/perception  @pawge/stage  @pawge/dom-sandbox  @pawge/storage  @pawge/audio  @pawge/kit-*
  (只读空间采样)    (Shadow舞台/手势) (宿主DOM事务租约)  (版本化存储/漫游) (WebAudio总线) (render-2d/3d,
         │              │          │          │              │           motion, brain,
         └──────────────┴──────────┼──────────┴──────────────┘           skills)
                                   ▼                                        │
                             @pawge/core                                    ▼
                    (微内核装配 / ElementRegistry /                   pets/<pet-id>
                     多槽生命周期 / 故障熔断 / 遥测)                 (自治宠物模块包)
                                   │                                        │
                                   └───────────────────┬────────────────────┘
                                                       ▼
                                        @pawge/sdk  &  apps/extension
                                        (ESM / 单标签IIFE / 框架组件 / MV3扩展)
```

**编译期 ESLint 硬禁令**：
1. 六个底座子域同级之间（`perception`、`stage`、`dom-sandbox`、`storage`、`audio`）**严禁横向互相 `import`**。
2. 五个工具包（`kit-render-2d`、`kit-render-3d`、`kit-motion`、`kit-brain`、`kit-skills`）之间**严禁硬绑定互引**（仅 `kit-skills` 的 `createModularPet` 通过 `@pawge/contracts` 接口接收其余 Adapter 实例）。
3. 除 `core`、`perception`、`dom-sandbox` 外，任何包与宠物代码严禁持有宿主网页裸 `Element` 引用。

### 1.4 单帧确定性管线与跨层契约总表

单帧严格按以下 5 步顺序执行，消除帧内竞态、遮挡闪烁与坐标滞后：
1. **输入抢占与手势归一化（Input & Preemption）**：若用户点击/聚焦/选字触及活跃 `DomSandbox` 租约区域，捕获阶段 `0ms` 同步回滚租约并原样放行；否则将已接管的指针流归一化为 `StageInteractionEvent`。
2. **多容器滚动树增量同步（Scroller-Tree Delta Sync）**：消费本帧 `window` 与任意内部滚动容器的 `scrollDelta`，沿 `ScrollContainerSnapshot.parentId` 滚动容器树自顶向下 O(k) 传播位移并重算嵌套 `clipRect` 交集，原地更新受影响子树下全部平台、遮挡体与沙箱锚点的视口坐标（含 `sticky` 临界态判定）。
3. **模态框层级与视口对齐（Viewport & Modal Sync）**：同步 `visualViewport` 缩放偏移；若检测到宿主自定义高层级弹窗，动态将舞台退让至弹窗遮罩层之下。
4. **槽位隔离步进与渲染（Per-Slot Step，受 `SlotCircuitBreaker` 保护）**：
   - 分发手势事件 `onInteraction` 与宿主指令 `onDirectorCommand`；
   - 执行 `pet.update(dt, world)`（采用 `createModularPet` 的标准 2D 宠物在内部按 `Mind -> SkillCoroutine -> Locomotion(120Hz固定子步) -> kit-render-2d 五段式画布合成管线` 推进；纯自定义 `PetModule` 则完全自由掌控自身 `world.surface`）。
5. **浮层定位与空闲提交（Chrome & Idle Commit）**：对齐多宠气泡与菜单坐标，裁决下一帧节能帧率档位；空闲时间片触发增量感知重扫或节流落盘。

| 契约组 | 生产方 | 消费方 | 所属章节 |
| --- | --- | --- | --- |
| `PetModule` / `PetWorld` / `SlotDomSandbox` / `AudioBus` | 宠物模块 / `core` | `core` / 宠物模块 | 第 2.1 节 |
| `PuppetAdapter` / `LocomotionAdapter` / `MindAdapter` / `SkillDefinition` / `ModularPetConfig` | `kit-*` / 宠物模块 | `createModularPet` / 宠物模块 | 第 2.2 节 |
| `StageController` / `StageInteractionEvent` / `StageChromeProvider` | `stage` / 宿主定制 | `core` / 宠物模块 / `stage` | 第 3.2 - 3.3 节 |
| `PerceptionController` / `ElementRegistrar` / `PageSnapshot` / `EntityId` | `perception` / `core` | `core` / 宠物模块 / `dom-sandbox` | 第 4.3 节 |
| `DomSandboxController` / `SlotDomSandbox` / `DomLeaseHandle` | `dom-sandbox` | `core` / 宠物模块 / `kit-skills` | 第 5.3 节 |
| `ScopedStorage` / `PresenceAdapter` / `RoamingHandoffBundle` | `storage` / `extension` | 宠物模块 / `core` | 第 6.1 - 6.2 节 |
| `PawgeInstance` / `PawgeDirector` / `PawgeEventMap` / `PawgeDiagnostics` | `core` / `sdk` | 宿主网页 / 框架组件 / MV3 扩展 | 第 7.3 节 |

---

## 2. 核心契约体系（`@pawge/contracts` — 兼容 `exactOptionalPropertyTypes`）

> **全局空间坐标系唯一不变量（Universal Coordinate Invariant）**：全系统（`PageSnapshot`、`LocomotionSnapshot`、`PuppetFrameInput`、`StageInteractionEvent`、`Bubble`、`DomSandbox`）的 `(x, y, width, height)` **永远严格采用 1:1 视口 CSS 像素坐标系**。用户设置的 `viewport.scale (0.5 - 2.0)` 仅用于缩放宠物本体局部绘制尺寸、像素逻辑倍率、碰撞盒大小、跳跃高度能力与同伴间距，**严禁对全局视口坐标乘除 `scale`**，从根源消除缩放后宠物与卡片台沿错位。
> 所有可选属性均显式兼容 TypeScript `exactOptionalPropertyTypes: true` 严格编译检查。

### 2.1 顶层宠物模块与世界上下文契约

渲染载体统一收敛为 `'canvas2d' | 'webgl2'`（现代 Three.js r163+ 标配 WebGL2），每只挂载宠物独占一张全视口 `HTMLCanvasElement`：

```ts
export type EntityId = string & { readonly __brand: 'PawgeEntityId' };

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PetSkillMeta {
  readonly id: string;
  readonly nameKey: string;
  readonly descKey?: string | undefined;
  readonly cooldownSec?: number | undefined;
  readonly requiresDomSandbox?: boolean | undefined;
}

export interface PetMeta {
  readonly id: string; // ^[a-z0-9]+(-[a-z0-9]+)*$
  readonly version: string;
  readonly schemaVersion: number; // 持久化记忆 Schema 版本（整数 >= 1）
  readonly renderMode: 'canvas2d' | 'webgl2';
  readonly defaultLocale: string;
  readonly locales?: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined;
  readonly previewUrl?: string | undefined;
}

export type PetStance = 'grounded' | 'climbing' | 'airborne' | 'dragged' | 'sleeping';

export interface PetPeerInfo {
  readonly slotId: string;
  readonly petId: string;
  readonly x: number;
  readonly y: number;
  readonly facing: -1 | 1;
  readonly stance: PetStance;
  readonly anchorPlatformId: EntityId | null;
  readonly action: string;
  readonly expression: string;
  readonly bounds: Rect2D | null;
}

export type PetDirectorCommand =
  | { readonly type: 'goToPlatform'; readonly targetId: EntityId }
  | { readonly type: 'goToPoint'; readonly x: number; readonly y: number }
  | { readonly type: 'castSkill'; readonly skillId?: string | undefined; readonly targetId?: EntityId | undefined }
  | { readonly type: 'say'; readonly textOrKey: string; readonly durationMs?: number | undefined; readonly expression?: string | undefined }
  | { readonly type: 'hostCue'; readonly cueId: string; readonly targetId: EntityId | null }
  | { readonly type: 'roamExit'; readonly edge: 'left' | 'right'; readonly targetExitYRatio?: number | undefined }
  | { readonly type: 'roamEnter'; readonly handoff: RoamingSlotHandoff };

export interface PetInspectState {
  readonly action: string;
  readonly expression: string;
  readonly stance: PetStance;
  readonly position: { readonly x: number; readonly y: number; readonly facing: -1 | 1 };
  readonly intent?: string | undefined;
  readonly activeRoutine?: ReadonlyArray<string> | undefined;
  readonly activeSkill?: { readonly id: string; readonly stage: string } | null | undefined;
  readonly drives?: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number } | undefined;
  readonly stimuli?: { readonly arousal: number; readonly annoyance: number; readonly warmth: number } | undefined;
  readonly scheduleFactor?: number | undefined;
  readonly intentScores?: ReadonlyArray<{ readonly id: string; readonly score: number }> | undefined;
}

export type SynthSoundPreset = 'step' | 'hop' | 'land' | 'pop' | 'chirp' | 'purr' | 'rustle' | 'tongue' | 'stamp';

export interface AudioBus {
  readonly muted: boolean;
  readonly effectiveSilent: boolean; // muted || 页面隐藏 || 宿主音视频播放中 || reducedMotion
  playPreset(preset: SynthSoundPreset, opts?: { readonly volume?: number | undefined; readonly pitchJitter?: number | undefined }): void;
  playTone(freqHz: number, durationMs: number, opts?: { readonly type?: OscillatorType | undefined; readonly volume?: number | undefined }): void;
}

export interface PetWorld {
  readonly slotId: string;
  readonly surface: HTMLCanvasElement;
  readonly viewport: {
    readonly width: number;
    readonly height: number;
    readonly dpr: number;
    readonly scale: number;
    readonly offsetLeft: number; // visualViewport 缩放偏移 X
    readonly offsetTop: number;  // visualViewport 缩放偏移 Y
    readonly reducedMotion: boolean;
    readonly theme: 'light' | 'dark';
    readonly modalActive: boolean;
  };
  readonly clock: { now(): number; localHour(): number };
  getSnapshot(): PageSnapshot;
  getPeers(): ReadonlyArray<PetPeerInfo>;
  readonly domSandbox: SlotDomSandbox; // 仅限操作与回滚当前槽位自身的租约
  readonly storage: ScopedStorage;
  readonly audio: AudioBus;
  readonly bubble: {
    show(anchorX: number, anchorY: number, opts: {
      readonly key?: string | undefined;
      readonly text?: string | undefined;
      readonly icon?: string | undefined;
      readonly durationMs?: number | undefined;
    }): void;
    hide(): void;
  };
  readonly i18n: {
    t(key: string, params?: Readonly<Record<string, string | number>>): string;
    getLocale(): string;
  };
  onFlush(handler: () => Promise<void> | void): () => void;
  requestFrameRate(mode: 'active' | 'idle' | 'sleep'): void;
  emitState(patch: {
    readonly action: string;
    readonly expression: string;
    readonly stance?: PetStance | undefined;
    readonly anchorPlatformId?: EntityId | null | undefined;
    readonly intent?: string | undefined;
    readonly x?: number | undefined;
    readonly y?: number | undefined;
    readonly facing?: -1 | 1 | undefined;
  }): void;
}

export interface PetModule {
  readonly meta: PetMeta;
  preload?(): Promise<void>;
  migrateMemory?(raw: unknown, fromSchemaVersion: number): unknown;
  mount(world: PetWorld): Promise<void> | void;
  update(dt: number, world: PetWorld): void; // dt 硬钳制 <= 0.05s
  onResize?(viewport: PetWorld['viewport']): void;
  onInteraction(event: StageInteractionEvent, world: PetWorld): void;
  onDirectorCommand?(cmd: PetDirectorCommand, world: PetWorld): boolean;
  getSkills?(): ReadonlyArray<PetSkillMeta>;
  onResetMemory?(): void;
  getInspectState?(): PetInspectState;
  hitTest(x: number, y: number): boolean;
  getBounds?(): Rect2D | null;
  unmount(): Promise<void> | void;
}
```

### 2.2 宠物内部四维正交契约（`Puppet` ⊥ `Locomotion` ⊥ `Skill` ⊥ `Mind`）

```ts
/** 1. 纯躯体木偶契约：只负责躯体微物理步进与向传入的 2D/WebGL 上下文绘制自身（不自行清屏或抢占全局遮挡） */
export interface PuppetFrameInput {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly facing: -1 | 1;
  readonly turnTarget?: number | undefined; // [-1, 1] 2.5D 转身目标
  readonly pose: string;
  readonly gaitPhase: number;
  readonly expression: string;
  readonly gazeTarget: { readonly x: number; readonly y: number } | null;
  readonly blinkMode: 'fast' | 'normal' | 'slow';
  readonly chainMoodScale: { readonly stiffness: number; readonly amplitude: number };
  readonly paletteOverride?: readonly [number, number, number] | null | undefined;
  readonly squashStretch: { readonly sx: number; readonly sy: number; readonly tiltRad: number };
  readonly groundDistancePx: number; // 用于计算接触阴影浓淡
}

export interface PuppetAdapter {
  mount(surface: HTMLCanvasElement, viewport: PetWorld['viewport']): void;
  resize(viewport: PetWorld['viewport']): void;
  triggerImpulse(kind: 'poke' | 'pet' | 'land' | 'startle', intensity?: number): void;
  step(dt: number, input: PuppetFrameInput): void;
  /** 2D 木偶向共享槽位 2D 上下文绘制躯体（纳入五段式遮挡合成）；3D WebGL2 木偶在 renderSelf 中直接渲染并接收生效遮挡框 */
  render2D?(ctx: CanvasRenderingContext2D, viewport: PetWorld['viewport']): void;
  renderWebGL2?(activeOccluders: ReadonlyArray<{ readonly rect: Rect2D; readonly borderRadius: number }>, viewport: PetWorld['viewport']): void;
  hitTest(x: number, y: number): boolean;
  getBounds(): Rect2D | null;
  dispose(): void;
}

/** 2. 纯空间运动契约：内置 120Hz 固定子步刚体物理、A* 寻路、实边攀爬、同伴软排斥与智能出生选址 */
export interface LocomotionSnapshot {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly facing: -1 | 1;
  readonly gaitPhase: number;
  readonly stance: 'grounded' | 'climbing' | 'airborne' | 'dragged';
  readonly groundDistancePx: number;
  readonly anchorPlatformId: EntityId | null;
  readonly scrollParentId: EntityId | null;
  readonly peekOccluderId: EntityId | null; // 非空时仅对该卡片激活 2.5D 躯体遮挡
  readonly inTransit: boolean;
  readonly offscreenDurationSec: number;
  readonly squashStretch: { readonly sx: number; readonly sy: number; readonly tiltRad: number };
}

export interface LocomotionAdapter {
  spawn(snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void;
  getState(): LocomotionSnapshot;
  moveToPoint(x: number, opts?: { readonly speed?: 'walk' | 'run' | undefined }): boolean;
  navigateToPlatform(platformId: EntityId, opts?: { readonly preferClimb?: boolean | undefined; readonly anchorRatio?: number | undefined }): boolean;
  enterPeek(occluderId: EntityId): boolean;
  exitPeek(): void;
  hop(impulseVy?: number, vx?: number): void;
  beginDrag(x: number, y: number): void;
  moveDrag(x: number, y: number, dx: number, dy: number): void;
  releaseDrag(vx: number, vy: number): void;
  abortTransit(): void;
  step(dt: number, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): LocomotionSnapshot;
}

/** 3. 五阶段可打断技能协程契约：严格分离“施法在途瞬态道具”与“施法后驻留世界的随页印记” */
export interface WorldDecalSpec {
  readonly id?: string | undefined;
  readonly platformId: EntityId;
  readonly ttlSec: number; // 技能协程结束后继续在目标平台上驻留并渐隐的时长（上限池 16 个 FIFO，unmount/关闭特效即刻清空）
  render(ctx: CanvasRenderingContext2D, platformRect: Rect2D, ageSec: number, alpha: number): void;
}

export interface SkillRenderLayer {
  renderForegroundProps?(ctx: CanvasRenderingContext2D, snapshot: PageSnapshot, viewport: PetWorld['viewport']): void;
  hitTestProp?(x: number, y: number): boolean; // 允许用户点击/拍打正在把玩的刚体字块或长舌头
}

export interface SkillExecutionContext {
  readonly signal: AbortSignal;
  readonly world: PetWorld;
  readonly locomotion: LocomotionAdapter;
  readonly puppet: PuppetAdapter;
  readonly targetPlatformId: EntityId | null;
  setStage(stage: 'approach' | 'windup' | 'sustain' | 'resolve'): void;
  setPoseAndExpr(pose: string, expression?: string): void;
  setPaletteOverride(rgb: readonly [number, number, number] | null): void;
  /** 注册施法期间瞬态前景道具（长舌头/手中字块），协程结束或 abort 自动销毁 */
  registerRenderLayer(layer: SkillRenderLayer): () => void;
  /** 投射施法完成后继续驻留平台表面的随页印记（荧光划线/印章/蜕皮），独立按 ttlSec 渐隐消散 */
  spawnDecal(decal: WorldDecalSpec): () => void;
  waitSeconds(sec: number): Promise<void>;
  waitUntilArrived(timeoutSec: number): Promise<boolean>;
}

export interface SkillDefinition {
  readonly meta: PetSkillMeta;
  scoreSuitability(snapshot: PageSnapshot, loco: LocomotionSnapshot): { readonly targetId: EntityId | null; readonly score: number };
  execute(ctx: SkillExecutionContext): Promise<void>;
}

/** 4. 纯大脑决策契约 */
export type BrainDecision =
  | { readonly type: 'pose'; readonly pose: string; readonly expression: string; readonly gaze: { readonly x: number; readonly y: number } | null; readonly durationSec: number }
  | { readonly type: 'navigate'; readonly targetPlatformId: EntityId; readonly speed?: 'walk' | 'run' | undefined; readonly expression?: string | undefined }
  | { readonly type: 'wanderPlatform'; readonly offsetRatio: number; readonly speed?: 'walk' | 'run' | undefined }
  | { readonly type: 'peek'; readonly occluderId: EntityId; readonly durationSec: number }
  | { readonly type: 'castSkill'; readonly skillId: string; readonly targetPlatformId: EntityId | null }
  | { readonly type: 'sleep' };

export interface MindAdapter {
  restoreMemory(data: unknown, nowMs: number): void;
  serializeMemory(nowMs: number): unknown;
  resetMemory(): void;
  onInteraction(event: StageInteractionEvent, loco: LocomotionSnapshot): void;
  onHostCue(cue: string, platformId: EntityId | null): void;
  step(dt: number, ctx: {
    readonly snapshot: PageSnapshot;
    readonly loco: LocomotionSnapshot;
    readonly peers: ReadonlyArray<PetPeerInfo>;
    readonly localHour: number;
    readonly reducedMotion: boolean;
    readonly availableSkills: ReadonlyArray<SkillDefinition>;
  }): {
    readonly decision: BrainDecision | null;
    readonly interruptPriority: 0 | 1 | 2 | 3;
    readonly expression: string;
    readonly blinkMode: 'fast' | 'normal' | 'slow';
    readonly chainMoodScale: { readonly stiffness: number; readonly amplitude: number };
    readonly inspect: Omit<PetInspectState, 'position' | 'stance'>;
  };
}

/** 四维正交零耦合组装配置：由 @pawge/kit-skills 的 createModularPet(config) 粘合为标准 PetModule */
export interface ModularPetConfig {
  readonly meta: PetMeta;
  readonly createPuppet: () => PuppetAdapter;
  readonly createLocomotion: () => LocomotionAdapter;
  readonly createMind: () => MindAdapter;
  readonly skills?: ReadonlyArray<SkillDefinition> | undefined;
  readonly preload?: (() => Promise<void>) | undefined;
  readonly migrateMemory?: ((raw: unknown, fromSchemaVersion: number) => unknown) | undefined;
}
```

### 2.3 CSP 天然免疫分级与灰盒先行策略

1. **最高级 CSP 免疫形态（双旗舰标配）**：纯代码 Canvas 2D 矢量宠物（`pets/bookmark`）与位打包点阵像素宠物（`pets/chameleon`）完全通过 JS 数值几何/调色板向 `<canvas>` 渲染，结合 `adoptedStyleSheets` 注入 Shadow 样式——**全程零 `<img>`、零 `blob:`、零 `data:` URL、零内联 `<style>`**，即使注入在 `img-src 'none'; style-src 'self'; connect-src 'none'` 的超严苛企业/代码托管站点亦 100% 正常渲染。
2. **外部图集/3D 模型扩展形态**：PNG 图集或 `.glb` 3D 宠物支持预编译内联 ArrayBuffer -> `createImageBitmap` / WebGL Buffer，或在 MV3 扩展下经扩展源安全读取。
3. **灰盒先行验证（`pets/dummy-box`）**：阶段 0 即实现完整符合 2.2 四维正交协议的纯代码弹性灰盒宠物，在投入旗舰角色美术与动作打磨前，先把复杂网页拓扑、DOM 沙箱回滚、多标签漫游和熔断机制 100% 锤炼成熟。

---

## 3. 舞台、穿透输入与可插拔浮层域（`@pawge/stage`）

### 3.1 Shadow DOM 结构、`visualViewport` 缩放对齐与顶层窗口守卫

1. **顶层窗口防误注守卫**：默认 `allowIframe: false`——若检测到当前处于第三方广告框、支付框或微小内嵌 `<iframe>`（`window !== window.top`），自动静默跳过挂载并发出 `ERR_IFRAME_SKIPPED` 诊断记录；MV3 扩展强制 `all_frames: false`。
2. **单舞台多槽位隔离 DOM 结构与跨显示器 DPI 动态监听**（舞台同时监听 `window.resize`、`visualViewport` 与一次性自重绑 `matchMedia(\`(resolution: \${dpr}dppx)\`)`，确保把浏览器窗口从 1080p 副屏拖入 4K/Retina 主屏或 `Ctrl+/-` 缩放时立即重配画布物理像素 `width = round(vw * dpr)`，绝不糊边）：

```text
<pawge-stage-host>                                      # all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483000
  #shadow-root (mode: closed | open)
    adoptedStyleSheets (回退带 host nonce 的 <style>)
    <div class="pawge-viewport">                        # transform/size 实时对齐 window.visualViewport
      <div class="pawge-sandbox-clones" />              # DomSandbox 视觉克隆与单字背景遮罩层
      <canvas class="pawge-slot-canvas" data-slot="0" /> # 槽位 0 独占全视口画布
      <canvas class="pawge-slot-canvas" data-slot="1" /> # 槽位 1 独占全视口画布
      <div class="pawge-chrome-layer">                  # 可插拔气泡与右键菜单层
        <div class="pawge-menu" />                      # 仅菜单展开时自身局部 pointer-events: auto，空白点击捕获即关并放行
      </div>
    </div>
</pawge-stage-host>
```

### 3.2 可插拔浮层契约（`StageChromeProvider`）

```ts
export interface BubbleRenderPayload {
  readonly slotId: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly text: string;
  readonly icon?: string | undefined;
  readonly theme: 'light' | 'dark';
  readonly durationMs: number;
}

export interface ContextMenuAction {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean | undefined;
  readonly onSelect: () => void;
}

export interface StageChromeProvider {
  mount(hostLayer: HTMLElement): void;
  showBubble(payload: BubbleRenderPayload, peerAnchors: ReadonlyArray<{ x: number; y: number }>): void;
  hideBubble(slotId: string): void;
  openContextMenu(x: number, y: number, items: ReadonlyArray<ContextMenuAction>, theme: 'light' | 'dark'): void;
  closeContextMenu(): void;
  dispose(): void;
}

export interface StageController {
  readonly cloneHostElement: HTMLElement; // 注入给 DomSandboxController 的 .pawge-sandbox-clones 隔离层
  allocateSlotCanvas(slotId: string, renderMode: PetMeta['renderMode']): HTMLCanvasElement;
  releaseSlotCanvas(slotId: string): void;
  setModalYield(active: boolean, modalMinZIndex: number | null): void;
  setVisible(visible: boolean): void;
  setSlotFrameRate(slotId: string, tier: 'active' | 'idle' | 'sleep'): void;
  dispose(): void;
}
```

### 3.3 跨域 `<iframe>` 安全的零侵入穿透管线与语义手势

1. **常态 100% 穿透**：`<pawge-stage-host>` 与所有 `<canvas>` 常态保持 `pointer-events: none`。
2. **按下命中与跨域 `<iframe>` 防吞事件锁（关键浏览器陷阱防护）**：
   - `window` 捕获阶段 `pointerdown` 先触发 `domSandbox.preemptAtPoint(x, y)` 让路检查，再按槽位叠放逆序执行 `getBounds()` + `pet.hitTest(x, y)`（含技能前景道具 `hitTestProp`）。
   - **一旦命中宠物并进入拖拽（`grabStart`）**：立即临时将 `.pawge-viewport` 置为 `pointer-events: auto` 并调用 `viewportEl.setPointerCapture(e.pointerId)`，在 `pointerup` / `pointercancel` / `lostpointercapture` / `window.blur` 任一事件触发时**立即复位 `pointer-events: none`**！
   - **为什么必须这样做**：若不开启拖拽期瞬态捕获屏障，当用户拎着宠物滑过页面内嵌的跨域 `<iframe>`（如 YouTube 视频框、CodeSandbox、广告位）上方时，跨域 `iframe` 会彻底吞掉外部 `window` 的 `pointermove` 与 `pointerup`，导致宠物永远黏在鼠标上无法松手。该机制既保证常态 100% 穿透，又彻底消灭跨域 `iframe` 吞事件死锁。

| 手势参数与输入设备分流 | 默认阈值 | 归一化产出事件（彻底消除触屏长按拖拽与呼出菜单冲突） |
| --- | --- | --- |
| 桌面鼠标（`pointerType === 'mouse'`） | 左键位移 `>= 8px` 或按住 `>= 200ms` | 进入 `grabStart -> dragMove -> throwRelease`；**右键（`button === 2`）**直接呼出隔离菜单 |
| 触屏/手写笔（`touch` / `pen`） | 按下即移 `>= 8px` vs **原地静按 `>= 480ms`（位移 `< 8px`）** | 移动 `>= 8px` 立即丝滑进入 `grabStart` 拖拽；**原地静按 `>= 480ms`** 呼出隔离菜单并伴随微缩放反馈 |
| `doubleTapWindowMs` | `280 ms` (`< 16px`) | 单击 `tap(x, y)` / 双击 `doubleTap(x, y)` |
| `petSpeedMinPxPerSec` / `Flips` | `60 px/s` / `2 次/900ms` | 桌面悬停 `hoverStart/End` + 往复抚摸 `pet(intensity, x, y)` |

```ts
export type StageInteractionEvent =
  | { readonly type: 'hoverStart' | 'hoverEnd'; readonly x: number; readonly y: number }
  | { readonly type: 'tap' | 'doubleTap'; readonly x: number; readonly y: number }
  | { readonly type: 'pet'; readonly intensity: number; readonly x: number; readonly y: number }
  | { readonly type: 'grabStart'; readonly x: number; readonly y: number }
  | { readonly type: 'dragMove'; readonly x: number; readonly y: number; readonly dx: number; readonly dy: number }
  | { readonly type: 'throwRelease'; readonly x: number; readonly y: number; readonly vx: number; readonly vy: number };
```

### 3.4 双类模态弹窗层级精准退让、四级节能与减动效

1. **原生 `#top-layer` 与自定义 CSS 模态框双轨退让**：
   - 浏览器原生 `<dialog>:modal` 与 `:fullscreen` 位于 `#top-layer`，天然压在一切 `z-index` 之上 -> 舞台立即回滚 DOM 租约、收起气泡、暂停主动技能；
   - 宿主自定义 DOM 弹窗（如 React/Radix/AntD 的 `role="dialog"` + `z-index: 1000` 遮罩）在普通层叠上下文中原本低于舞台 `2147483000` -> 感知层测得 `modalMinZIndex` 后，舞台**自动将 `<pawge-stage-host>` 的 `z-index` 动态退让至 `Math.max(0, modalMinZIndex - 1)`**，让宠物真实退到弹窗半透明黑幕后方安静待命（而非像幽灵一样浮在结账弹窗正中间），弹窗关闭后立即恢复原层级！
2. **四级动态帧率与 `prefers-reduced-motion`**：`active (60fps)` / `idle (30fps)` / `sleep (15fps)` / `hidden (0fps)`；系统开启减动效时同步 `reducedMotion: true` 切入安静栖息态。

---

## 4. 现代复杂网页空间感知域（`@pawge/perception`）

### 4.1 只读零回流、8ms 预算与智能出生选址支持

1. 绝对只读：零 DOM 写操作，严禁读 `.value` / `innerText`，跳过 `<pawge-stage-host>`、`[data-pawge-fx]` 与 `[data-pawge-ignore]`。
2. 空闲只读批处理：在空闲回调中合并读取 `getBoundingClientRect` 与 `getComputedStyle`，最多扫描 `600` 候选节点，耗时 `>= 8ms` 即截断。
3. **右下/左下悬浮挂件识别（防出生撞车）**：识别紧贴视口底角的 `fixed` 小型悬浮球/客服气泡（如 Intercom/Crisp/回到顶部按钮，面积 `< 12%` 视口）归入 `avoidZones`（`reason: 'floatingWidget'`），供 `LocomotionAdapter.spawn()` 自动避开，绝不出生在网站客服按钮头上。

### 4.2 五大复杂网页拓扑攻克机制

1. **嵌套局部滚动容器树（`ScrollContainerSnapshot` Tree）**：
   - 识别页面内所有 `overflow: auto | scroll` 可滚容器，分配 `EntityId`，记录其父级滚动容器 `parentId`（顶层 `window` 记为 `null`）与视口可见裁剪框 `clipRect`；每个平台与遮挡体标记直接所属的 `scrollParentId`。
   - `document` 捕获阶段 `{ capture: true, passive: true }` 监听 `scroll`：当任一滚动源 `S`（含 `window` 或任意子容器）发生位移 `(dx, dy)` 时，沿 `parentId` 滚动树**自顶向下级联更新 `S` 的所有子滚动容器 `clipRect` 以及子树内全部非 `fixed` 平台与遮挡体坐标**，并逐层与祖先 `clipRect` 求交更新 `walkableSegments`——无论用户滚外层主页面还是滚内层局部面板，卡片滚入遮罩后外露段均实时归零，零悬空穿帮。
2. **`position: sticky` 临界态精确跟踪**：记录 `sticky` 节点的 `top/bottom` 吸附阈值与父容器边界，在每帧滚动增量补偿中精确切换“随父容器平移”与“触顶静止吸附”两种几何状态。
3. **Open Shadow DOM 递归穿透**：遇到带 `el.shadowRoot` 的自定义 Web Components 时继承当前 `clipRectStack` 深入扫描，完整感知组件内部卡片与输入禁区。
4. **活跃音视频媒体探测（`activeMediaPlaying`）**：扫描页面是否存在 `!el.paused && !el.muted && el.currentTime > 0` 的 `<video>` / `<audio>`，一方面将可见视频核心区列入 `avoidZones`，另一方面输出 `signals.activeMediaPlaying = true` 通知 `@pawge/audio` 自动静音避让。
5. **SPA 无刷新路由变更探测**：结合 `popstate` / `hashchange` 与主landmark容器大面积节点更替识别切页，输出仅驻留内存的瞬态路由代数 `routeEpoch: number`（**严禁暴露或持久化含敏感路径/Token 的 URL 字符串**），触发高优重扫与新页好奇心激励。

### 4.3 `PageSnapshot` 完整契约

```ts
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
  readonly viewport: {
    readonly width: number;
    readonly height: number;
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
    readonly semantic: PlatformSemantic;
    readonly material: PlatformMaterial;
    readonly surfaceColor: readonly [number, number, number, number]; // [R, G, B, A]
    readonly borderRadius: number;
    readonly climbLeft: boolean;
    readonly climbRight: boolean;
    readonly isFixed: boolean;
    readonly perchPreferred: boolean; // 来自 data-pawge-perch="preferred"
    readonly hostCue: string | null;  // 来自 data-pawge-cue
    readonly domCapabilities: {
      readonly canAnimate: boolean;
      readonly canDeform: boolean;
      readonly canPluckGlyph: boolean;
      readonly canClone: boolean;
    };
  }>;
  readonly walls: ReadonlyArray<{ readonly side: 'left' | 'right'; readonly x: number; readonly top: number; readonly bottom: number; readonly platformId?: EntityId | undefined }>;
  readonly occluders: ReadonlyArray<{ readonly id: EntityId; readonly scrollParentId: EntityId | null; readonly rect: Rect2D; readonly borderRadius: number; readonly zOrder: number; readonly alwaysFront: boolean }>;
  readonly avoidZones: ReadonlyArray<{
    readonly id: EntityId;
    readonly rect: Rect2D;
    readonly reason: 'sensitiveInput' | 'input' | 'video' | 'activeControl' | 'floatingWidget';
  }>;
  readonly signals: {
    readonly pointer: { readonly x: number; readonly y: number; readonly speed: number; readonly insideViewport: boolean };
    readonly scrollVelocityY: number;
    readonly isTyping: boolean;
    readonly activeMediaPlaying: boolean;
    readonly idleMs: number;
    readonly pageVisible: boolean;
    readonly routeJustChanged: boolean;
  };
}

/** 微内核注入给 @pawge/perception 的极窄单向句柄登记器 */
export interface ElementRegistrar {
  register(el: Element): EntityId;
  sweepDisconnected(): void;
}

export interface PerceptionController {
  getSnapshot(): PageSnapshot;
  registerDynamicElement(el: Element): EntityId | null; // 供 PawgeDirector 即时补测新节点
  pause(): void;
  resume(): void;
  dispose(): void;
}
```

---

## 5. 事务化深度 DOM 交互沙箱域（`@pawge/dom-sandbox`）

### 5.1 槽位权限隔离与零耦合注入

- 微内核持有根控制器 `DomSandboxController`，向每个宠物槽位的 `PetWorld` 仅注入绑定了该 `slotId` 的受限门面 **`SlotDomSandbox`**：宠物只能创建属于自己的租约及调用 `rollbackMine()`，从类型与运行期彻底封堵槽位间越权操作。
- 同一 `EntityId` 同一时刻实行**互斥租约锁**：若卡片 X 已被宠物 A 折角，宠物 B 对卡片 X 的 `canLease` 返回 `false`，避免多宠并发篡改同一元素。

### 5.2 零节点插入的 `pluckGlyph` 突破性实现与虚拟 DOM 100% 免疫原理

**核心痛点深挖**：若为了“抠下标题里的一个字”去调用 `Text.splitText()` 并插入 `<span style="opacity:0">`，在 React 18/19 或 Vue 3 同步执行组件更新（`commitMutationEffects`）时，由于 `MutationObserver` 是异步微任务，框架在微任务触发前就会因持有的原 `Text` 节点结构失配抛出 `NotFoundError: removeChild` 或导致文本重复损坏！

**1.0 终极无损方案（全程零宿主 DOM 节点增删、零 `Text` 拆分、零 `<head>` 标签注入）**：
1. 通过只读 `TreeWalker` + `Range.setStart(textNode, idx)` / `setEnd(textNode, idx + 1)` 精确测出目标单字的视口框 `originRect` 及父元素计算字体与底色。
2. **首选通道（`CSS.highlights` Custom Highlight API，现代 Chromium / Safari / Firefox 原生支持）**：
   - **作用域陷阱规避**：`::highlight()` 伪元素仅在与目标文本相同的 Document Tree Scope 中生效（写在 Shadow DOM 内部无效）。沙箱按需构造唯一一张内存 `CSSStyleSheet`（`:root::highlight(pawge-plucked) { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }`）挂载至 `document.adoptedStyleSheets`（零 `<style>` 节点污染，全部租约清空或卸载时从数组中移除该引用）。
   - **多宠共享集合防覆盖**：根控制器维护单一共享 `Highlight` 实例（`CSS.highlights.set('pawge-plucked', sharedHighlight)`），多只宠物同时在不同标题抠字时各自 `sharedHighlight.add(staticRange)`、归位或中止时**立即 `sharedHighlight.delete(staticRange)` 释放对 `Text` 节点的强引用防 GC 泄漏**，互不覆盖。
   - **收益**：宿主 DOM 树**连一个字节、一个属性、一个子节点都没动过**！零重排回流；React/Vue 随时同步更新文本或卸载组件 100% 零异常；甚至用户在未回滚瞬间直接 `Ctrl+C` 复制该标题，剪贴板拿到的依然是**完整无缺的原文字**！
3. **降级兜底通道（不支持 `CSS.highlights` 的旧内核）**：
   - 感知层在 `domCapabilities.canPluckGlyph` 中预检：若无 `CSS.highlights` 支持，仅当目标元素背景为纯色（`backgroundImage === 'none'` 且非渐变裁切字）时才放行，在 Shadow `.pawge-sandbox-clones` 层放置精确受 `scrollParentId` 树裁剪的同底色微遮罩片盖住原字（渐变背景上自动降级不选此技能，绝不贴出违和色块）。
4. **宿主 CSS `transition` 防拖影与防重影锁**：
   - 宿主卡片/按钮普遍带有 `transition: all 0.3s`。执行 `deform` 逐帧裁切折角或 `cloneRegion` 原节点 `opacity: 0` 遮罩时，沙箱自动快照并临时写入 `style.transition = 'none !important'`，避免 60fps 折角滞后或原节点慢速淡出导致长达 300ms 的“双卡重影”；释放租约时先还原属性、经单帧合成保护后再恢复原 `transition` 内联值，确保 `0ms` 瞬时无痕复原。

### 5.3 `SlotDomSandbox` 与根控制器完整契约

```ts
export type DomEffectsPolicy = 'full' | 'motion-only' | 'off';
export type RollbackReason = 'completed' | 'ttl-expired' | 'user-preempt' | 'host-mutation' | 'modal' | 'skill-aborted' | 'policy-change' | 'fault-circuit' | 'unmount';

export interface DomLeaseHandle {
  readonly id: string;
  readonly targetId: EntityId;
  readonly active: boolean;
  release(): void;
  onRevoked(cb: (reason: RollbackReason) => void): () => void;
}

export interface DeformLease extends DomLeaseHandle {
  update(patch: {
    readonly clipPath?: string | undefined;
    readonly transform?: string | undefined;
    readonly transformOrigin?: string | undefined;
    readonly filter?: string | undefined;
    readonly opacity?: string | undefined;
  }): void;
}

export interface PluckedGlyphLease extends DomLeaseHandle {
  readonly char: string;
  readonly typography: {
    readonly font: string;
    readonly color: string;
    readonly fontSizePx: number;
    readonly fontWeight: string;
    readonly letterSpacing: string;
  };
  getCurrentOriginRect(): Rect2D | null;
}

export interface ClonedRegionLease extends DomLeaseHandle {
  readonly cloneEl: HTMLElement; // 位于 Shadow DOM .pawge-sandbox-clones 内，绝不重挂载宿主节点
  getCurrentOriginRect(): Rect2D | null;
  setSourceMasked(masked: boolean): void;
}

export interface SlotDomSandbox {
  readonly policy: DomEffectsPolicy;
  canLease(targetId: EntityId, kind: 'animate' | 'deform' | 'pluckGlyph' | 'clone'): boolean;
  animate(targetId: EntityId, keyframes: Keyframe[], opts: { readonly durationMs: number; readonly easing?: string | undefined; readonly composite?: CompositeOperation | undefined; readonly signal?: AbortSignal | undefined }): DomLeaseHandle | null;
  deform(targetId: EntityId, initialPatch: Parameters<DeformLease['update']>[0], opts: { readonly maxDurationMs: number; readonly signal?: AbortSignal | undefined }): DeformLease | null;
  pluckGlyph(targetId: EntityId, opts?: { readonly prefer?: 'start' | 'end' | 'nearPoint' | undefined; readonly x?: number | undefined; readonly y?: number | undefined; readonly maxDurationMs?: number | undefined; readonly signal?: AbortSignal | undefined }): PluckedGlyphLease | null;
  cloneRegion(targetId: EntityId, opts: { readonly maskSource?: boolean | undefined; readonly maxDurationMs: number; readonly signal?: AbortSignal | undefined }): ClonedRegionLease | null;
  rollbackMine(reason?: RollbackReason): void;
}

export interface DomSandboxController {
  readonly activeLeaseCount: number;
  createSlotView(slotId: string): SlotDomSandbox;
  setPolicy(policy: DomEffectsPolicy): void;
  preemptAtPoint(x: number, y: number): boolean;
  rollbackSlot(slotId: string, reason?: RollbackReason): void;
  rollbackAll(reason?: RollbackReason): void;
  dispose(): void;
}
```

### 5.4 高危禁碰红线与五重 `0ms` 原子回滚

1. **禁碰名单**：`<input>`、`<textarea>`、`<select>`、`[contenteditable]`、富文本/代码编辑器、表单敏感区、`[data-pawge-sensitive]`、`[data-pawge-ignore]`、`[data-pawge-no-fx]`、`<iframe>`、`<video>`、`<audio>`、`<canvas>` 一律拒绝签发租约。
2. **五重零残留保障**：技能协程 `AbortSignal` 直连同步释放 + 用户 `pointerdown/focusin/selectionchange/copy` 捕获阶段 `0ms` 同步抢占释放 + 强制 `maxDurationMs`（默认 `6s`，上限 `25s`）超时释放 + `modalActive` / `domEffects` 降级即时释放 + 熔断跳闸/`unmount`/`pagehide` 兜底全清。

---

## 6. 版本化记忆、跨端灵魂漫游与程序化音频域

### 6.1 信封版本化存储、迁移与透明备份（`@pawge/storage`）

```ts
export interface StorageEnvelope<T = unknown> {
  readonly petId: string;
  readonly schemaVersion: number;
  readonly updatedAt: number;
  readonly revision: number;
  readonly payload: T; // 仅限脱敏数值、枚举与聚合计数，严禁含 URL、域名或页面文本
}

export interface ScopedStorage {
  readState<T>(): Promise<T | null>; // 版本低于 pet.meta.schemaVersion 时自动经 pet.migrateMemory 升级落盘
  writeState<T>(payload: T): Promise<void>;
  getItem<T>(key: string): Promise<T | null>;
  setItem<T>(key: string, value: T): Promise<void>;
  clear(): Promise<void>;
  exportBundle(): Promise<string>;
  importBundle(json: string): Promise<boolean>;
}
```

### 6.2 双后端跨窗口/跨站点灵魂漫游协调器（`PresenceCoordinator`）

为彻底解决“同源多标签页”与“MV3 扩展跨不同域名标签页”两套浏览器隔离模型的漫游问题，抽象统一的 `PresenceAdapter` 契约并提供两套原生后端：

```ts
export interface RoamingSlotHandoff {
  readonly petId: string;
  readonly enterEdge: 'left' | 'right';
  readonly yRatio: number; // [0.1, 0.95] 保持跨窗口进出高度视觉连续
  readonly vxSign: -1 | 1;
  readonly liveDrives?: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number } | undefined;
  readonly expression?: string | undefined;
}

export interface RoamingHandoffBundle {
  readonly emittedAt: number;
  readonly slots: ReadonlyArray<RoamingSlotHandoff>; // 原生支持单宠与同屏多宠小队整编跨窗口漫游
}

export interface PresenceAdapter {
  readonly isPrimaryActive: boolean;
  onTransferOut(cb: (edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>): () => void;
  onTransferIn(cb: (bundle: RoamingHandoffBundle) => void): () => void;
  dispose(): void;
}
```

1. **网页 SDK 同源后端（`WebLocksPresenceAdapter`）**：
   - 结合 **Web Locks API（`navigator.locks`）** + `BroadcastChannel('pawge_presence')`：当用户从并排窗口 A 切至窗口 B 时，窗口 A 收到礼貌移交信号驱动宠物迈出屏幕边缘（`roamExit`）并主动释放锁，窗口 B 接锁驱动宠物跃入（`roamEnter`）；
   - **崩溃与强关标签秒级自愈**：若活跃标签页直接被 `Ctrl+W` 关闭或崩溃，浏览器内核在 `0ms` 内自动释放其持有的 `navigator.locks`，剩余可见窗口在 `< 50ms` 内无阻塞接管灵魂，**绝不出现心跳死锁丢宠**！
2. **MV3 浏览器扩展跨站后端（`ExtensionRuntimePresenceAdapter`）**：
   - 因 `BroadcastChannel` 与 `navigator.locks` 受同源策略限制无法跨 `github.com` 与 `developer.mozilla.org` 通信，扩展态由 **Background Service Worker** 统一监听 `chrome.tabs.onActivated` 与 `chrome.windows.onFocusChanged`，通过 `chrome.runtime.Port` 长连接跨任意不同域名标签页调度唯一活跃灵魂进出场，共享 `chrome.storage.local` 实时内驱状态。

### 6.3 零外链程序化微音效总线（`@pawge/audio`）

- **全局单实例 `AudioContext` 惰性生命周期**：浏览器严格限制单进程 `AudioContext` 数量上限；总线仅在首次获用户手势解锁且实际需要发声时创建**唯一一个**共享 `AudioContext`，纯代码节点实时合成（脚步、跳跃、纸角翻折沙沙声、气泡轻响、变色龙吐舌声、呼噜声），并在全量 `unmount` 时显式调用 `await audioCtx.close()` 归还操作系统音频线程。
- **四重静音礼仪**：`muted === true`、标签页非可见（`!pageVisible`）、系统开启 `prefers-reduced-motion`、或感知层检测到**宿主页面正在播放音视频（`signals.activeMediaPlaying === true`）**时，`effectiveSilent` 自动置 `true`，100% 不打扰用户观影或办公。

---

## 7. 微内核编排、故障熔断、诊断遥测与宿主协同域（`@pawge/core` & `@pawge/sdk`）

### 7.1 微内核装配与 6 步原子热切换回滚事务

`loadPet(newPet, slotId)` 严格按 6 步事务执行：
1. 后台加载模块并完成 `await newPet.preload?.()`（期间旧宠照常运行；失败直接发可恢复 `error` 中止）；
2. 同步执行旧槽位 `domSandbox.rollbackMine('unmount')` -> 触发旧宠 `onFlush` 落盘 -> 调用 `await oldPet.unmount()`；
3. 按新旧 `renderMode` 复用或重建该槽位独立 `<canvas>`；
4. 读取信封存储并运行 `newPet.migrateMemory?.()`，注入专属 `PetWorld` 调用 `await newPet.mount(world)`；
5. 若 `mount()` 抛错：回滚新宠残留，重建旧画布重新挂载 `oldPet` 确保不丢宠，发出 `ERR_PET_LOAD_FAILED`；
6. 挂载成功恢复主循环并发出 `petLoaded` 事件。

### 7.2 槽位级故障隔离熔断器（`SlotCircuitBreaker`）

所有进入 `PetModule` 的调用（`update`、`onInteraction`、`onDirectorCommand`、`hitTest`、`onResize`）均由槽位独立错误边界包裹：
- 捕获同步或异步协程异常后立即写入内部环形诊断缓冲区，**绝不向外泄漏未捕获异常污染宿主网站全局 `window.onerror` / `unhandledrejection`**；
- 异常当帧立即执行该槽位 `rollbackMine('fault-circuit')` 保护宿主 DOM；
- 同一槽位在 `3s` 滑动窗口内累计 `3` 次异常即跳闸隔离（自动卸载该故障槽位、销毁其画布并发出单次 `ERR_PET_RUNTIME_FAULT`），宿主网页与同屏其余宠物零感知继续运行。

### 7.3 对外 SDK、宿主协同 `PawgeDirector`、事件表与诊断契约

```ts
export type PetInput = PetModule | (() => Promise<PetModule>);

export type PawgeErrorCode =
  | 'ERR_IFRAME_SKIPPED'
  | 'ERR_PET_LOAD_FAILED'
  | 'ERR_PET_RUNTIME_FAULT'
  | 'ERR_SURFACE_UNAVAILABLE'
  | 'ERR_DOM_LEASE_DENIED'
  | 'ERR_STORAGE_FALLBACK';

export interface PawgeError {
  readonly code: PawgeErrorCode;
  readonly recoverable: boolean;
  readonly slotId?: string | undefined;
  readonly petId?: string | undefined;
  readonly message: string;
}

export interface PawgeEventMap {
  readonly ready: { readonly slotIds: ReadonlyArray<string> };
  readonly petLoaded: { readonly slotId: string; readonly petId: string };
  readonly petRemoved: { readonly slotId: string; readonly petId: string };
  readonly interaction: { readonly slotId: string; readonly petId: string; readonly event: StageInteractionEvent };
  readonly skill: { readonly slotId: string; readonly petId: string; readonly skillId: string; readonly stage: 'start' | 'complete' | 'aborted' };
  readonly stateChange: { readonly slotId: string; readonly petId: string; readonly action: string; readonly expression: string };
  readonly error: PawgeError;
}

export interface PawgeDiagnostics {
  readonly fpsTier: 'active' | 'idle' | 'sleep' | 'paused';
  readonly measuredFps: number;
  readonly perceptionScanMsP50: number;
  readonly perceptionScanMsP95: number;
  readonly platformCount: number;
  readonly activeDomLeases: number;
  readonly presencePrimary: boolean;
  readonly recentEvents: ReadonlyArray<{ readonly ts: number; readonly level: 'info' | 'warn' | 'fault'; readonly code: string; readonly detail: string }>;
}

export interface PawgeOptions {
  readonly pet?: PetInput | undefined;
  readonly pets?: ReadonlyArray<PetInput> | undefined;
  readonly locale?: string | undefined;
  readonly scale?: number | undefined; // 0.5 - 2.0，默认 1.0
  readonly zIndex?: number | undefined; // 默认 2147483000
  readonly shadowMode?: 'closed' | 'open' | undefined;
  readonly styleNonce?: string | undefined; // 极端不支持 adoptedStyleSheets 环境下的 CSP nonce 回退
  readonly allowIframe?: boolean | undefined; // 默认 false，防止误注入第三方子 iframe
  readonly domEffects?: DomEffectsPolicy | undefined; // 默认 'full'
  readonly presenceMode?: 'roaming' | 'independent' | undefined;
  readonly muted?: boolean | undefined;
  readonly storage?: 'auto' | 'indexeddb' | 'localstorage' | 'memory' | undefined;
  readonly chrome?: Partial<StageChromeProvider> | false | undefined;
  readonly privacy?: { readonly pausePerception?: boolean | undefined; readonly disabledDomains?: ReadonlyArray<string> | undefined } | undefined;
  readonly debug?: boolean | undefined;
}

export interface PawgeDirector {
  /** 支持传入选择器或动态新渲染尚未入快照的 DOM 节点：内核验证非隐藏/非敏感后即时登记 EntityId 并执行单节点几何补测 */
  goToElement(selectorOrEl: string | Element, opts?: { readonly slotId?: string | undefined }): boolean;
  castSkill(skillId?: string, opts?: { readonly slotId?: string | undefined; readonly target?: string | Element | undefined }): boolean;
  say(textOrKey: string, opts?: { readonly slotId?: string | undefined; readonly durationMs?: number | undefined; readonly expression?: string | undefined }): void;
  emitCue(cueId: string, target?: string | Element): void;
}

export interface PawgeInstance {
  readonly director: PawgeDirector;
  mount(): Promise<void>;
  unmount(): Promise<void>;
  loadPet(pet: PetInput, slotId?: string): Promise<string>;
  addPet(pet: PetInput): Promise<string>;
  removePet(slotId: string): Promise<void>;
  pause(): void;
  resume(): void;
  setVisible(visible: boolean): void;
  setMuted(muted: boolean): void;
  setLocale(locale: string): Promise<void>;
  setScale(scale: number): void;
  setDomEffects(policy: DomEffectsPolicy): void;
  updatePrivacy(partial: NonNullable<PawgeOptions['privacy']>): void;
  clearMemory(petId?: string): Promise<void>;
  exportMemory(petId: string): Promise<string>;
  importMemory(petId: string, bundleJson: string): Promise<boolean>;
  getDiagnostics(): PawgeDiagnostics; // 零 console 污染的生产级环形诊断快照（上限 50 条）
  getStatus(): {
    readonly mounted: boolean;
    readonly paused: boolean;
    readonly visible: boolean;
    readonly muted: boolean;
    readonly domEffects: DomEffectsPolicy;
    readonly presencePrimary: boolean;
    readonly slots: ReadonlyArray<{
      readonly slotId: string;
      readonly petId: string;
      readonly healthy: boolean;
      readonly action: string;
      readonly expression: string;
      readonly skills: ReadonlyArray<PetSkillMeta>;
    }>;
  };
  on<K extends keyof PawgeEventMap>(event: K, handler: (payload: PawgeEventMap[K]) => void): () => void;
}
```

### 7.4 多语言构建守卫与多端分发矩阵

- **多语言零裸键保证**：底座词典与宠物 `meta.locales` 严格分域，回退链 `选定语言 -> 语言主前缀 -> pet.defaultLocale -> en -> 情绪图标`，构建期强制对账全部语言命名空间键集合。
- **全形态接入**：ESM Tree-shakable 模块、`<script data-pets="bookmark,chameleon" ... defer>` 零配置单标签 IIFE、React / Vue / Svelte / `<pawge-companion>` Web Component 薄封装，以及最小权限 Manifest V3 跨站漫游浏览器扩展。

---

## 8. 可选正交公共工具包体系（`@pawge/kit-*`）

### 8.1 2D 渲染、五段式合成管线与程序化木偶包（`@pawge/kit-render-2d`）

1. **五段式 Canvas 2D 标准合成器（`Canvas2DPipeline`，把合成逻辑留在 2D 工具包而非污染 `stage`）**：
   - **Pass 1（清屏与像素栅格对齐）**：`clearRect` 并应用 `dpr`（上限 `2`）；像素风模式自动 `imageSmoothingEnabled = false` 并将角色渲染原点按逻辑像素倍率 `round(basePixelScale * viewport.scale)` 取整吸附，彻底消灭亚像素游走闪烁；
   - **Pass 2（背景随页驻留印记层）**：渲染 `spawnDecal` 驻留池中尚未过期的 `WorldDecalSpec`（荧光笔划线、印章、蜕皮），自动裁剪在目标 `platform.rect`（天然跟随嵌套滚动裁剪，即使技能协程已结束让宠物走开，印记仍按 `ttlSec` 平滑渐隐）；
   - **Pass 3（接触阴影、躯体与探头局部遮挡）**：执行 `PuppetAdapter.render2D`；若 `peekOccluderId !== null`，紧接着仅对该目标卡片执行圆角 `destination-out` 擦除（只裁躲在卡后的躯体，不误裁前景道具）；
   - **Pass 4（前景跨屏道具与近景粒子）**：执行 `SkillRenderLayer.renderForegroundProps`（跨屏长舌头、翻起的立体卡片纸角、弹跳刚体字块）与近景粒子池；
   - **Pass 5（全局吸顶遮挡终裁）**：对全部 `alwaysFront: true` 的遮挡体（如 `fixed` 顶栏）统一执行 `destination-out` 圆角擦除并复位 `source-over`，确保躯体、长舌头与半空字块穿过吸顶栏下方时全部被真实遮挡。
2. **`GazeAndTurnSolver`、`ExpressionBlender`、`PaletteRemapper`、`SpriteAnimator`、120 粒子零 GC `ParticlePool` 与 `128x128` 离屏 `HitTestHelper`（`alpha > 16` 像素级轮廓拾取）**。

### 8.2 3D 渲染扩展包（`@pawge/kit-render-3d`，可选）
- 基于 WebGL2（适配现代 Three.js r163+）实现标准 `PuppetAdapter.renderWebGL2`：低 FOV（`28°`）视口像素对齐相机、2-3 阶 Toon 着色与平滑法线背面描边、增量四元数骨骼驱动、`Depth-Only` 前景遮挡面片、3D 射线 `hitTest` 与 `webglcontextlost` 自动恢复。

### 8.3 帧率无关空间运动与寻路包（`@pawge/kit-motion`）

1. **120Hz 固定子步物理累加器与基准手感参数**（`FIXED_DT = 1/120s`，单帧上限 6 子步 + 线性渲染插值，确保 `15fps..240Hz` 任意帧率下弹道与弹簧阻尼 100% 恒等）：

| 物理参数 | 基准值（随 `viewport.scale` 等比缩放位移量） | 物理语义 |
| --- | --- | --- |
| `gravityPx` | `1800 px/s²` | 跳跃与自由落体重力加速度 |
| `walkSpeedPx` / `runSpeedPx` / `climbSpeedPx` | `95` / `220` / `80 px/s` | 常规步行 / 奔跑撤离 / 实边攀爬速度 |
| `maxJumpHeightPx` | `2.2 * petHeightPx * scale` | 单次常规起跳最大垂直高度 |
| `airDrag` / `wallBounce` / `floorBounce` | `0.015` / `0.42` / `0.25` | 抛掷空阻 / 视口侧壁反弹 / 高速落地（`vy > 650`）二次小弹跳 |
| `squashStiffness` / `dragSwingGain` | `180`（临界阻尼 `2*sqrt(k)`） / `0.00045` | 落地挤压拉伸刚度 / 拖拽水平加速度钟摆增益（钳制 `±0.66 rad`） |

2. **智能出生选址（`SmartSpawnSolver`）与多宠 `72px * scale` 软排斥并坐**：出生时自动避开 `avoidZones`（含右下角 `floatingWidget` 客服球）；多宠同登一张宽卡片时按同伴坐标自动预约错位栖息点，杜绝重叠。
3. **情绪耦合 Verlet 物理链、实边四段攀爬（`approach -> latch -> climb -> crest`）、嵌套滚动感知 A* 寻路与 `2.5s` 离屏边缘回归看门狗**。

### 8.4 灵动大脑与生命包（`@pawge/kit-brain` — 完整数值演化与决策模型）

1. **四维核心内驱（`0 - 100`）微分演化与五维性格（`curious / playful / studious / social / shy ∈ [0.1, 1.0]`）**：
   - `energy`（初值 `78`）：移动/攀爬/施法 `-0.08 * (1.3 - 0.4 * C(h)) * dt`；站/坐 `-0.015 * dt`；趴卧小憩 `+0.09 * dt`；熟睡 `+0.28 * dt`（离线 `>= 20min` 按离线时长补算回升至 `>= 72`）；
   - `mood`（初值 `68`）：按 12 分钟半衰期向基线 `60 + 0.15 * affinity` 指数回归；
   - `affinity`（初值 `25`）：互动长期累积；仅连续 7 天零互动才每日微降 `-0.3`，且永久锁定不低于历史峰值的 `60%`；
   - `curiosity`（初值 `55`）：静置或切新路由 `routeJustChanged` 时 `+0.06 * (0.5 + curious) * dt`（切页额外瞬时 `+12`），完成新平台探访或技能后 `-16`。
   - **内驱-物理耦合映射**：`mood > 78 && energy >= 45` 输出 `{ blink: 'fast', stiffness: 1.25, amplitude: 1.30 }`；`mood < 38 || energy < 35` 输出 `{ blink: 'slow', stiffness: 0.72, amplitude: 0.65 }`。
2. **瞬时刺激指数衰减池（`arousal / annoyance / warmth`，半衰期 `12s - 25s`）与交互响应表**：

| 触发源 | `energy` | `mood` | `affinity` | `curiosity` | 刺激池与特殊状态效果 |
| --- | --- | --- | --- | --- | --- |
| `tap` | `+0.5` | `+2` | `+0.3` | `+4` | `arousal +15`（熟睡被点醒另 `annoyance +8`，3s 内连戳 `>= 4` 次触发不耐烦微表情） |
| `doubleTap` | `+1` | `+5` | `+0.6` | `+6` | `warmth +25`，唤醒睡眠并赋予 `120s` 唤醒保护期，高概率触发开心姿态或招牌技能 |
| `pet`（每 1s） | `+0.5` | `+6 * intensity` | `+1.2 * intensity` | `-2` | `warmth +30`、`annoyance -20`（熟睡轻抚不吵醒，触发呼噜微音效） |
| `grabStart` / 轻放 | `-1` | `0` | `+0.2` | `+2` | 拎起 `arousal +35`；轻放（`< 500 px/s`）`arousal -10` |
| 剧烈抛掷（`>= 1100 px/s`） | `-4` | `-12` | `-1.5` | `-5` | `annoyance +45`，落地触发 `dizzy` 眩晕 `2.6s` |
| 用户打字（`isTyping`） | `0` | `0` | `+0.02/s` | `-3` | 压低喧哗技能与跟随光标权重，抬高伴读观察（`studious` 加成） |

3. **昼夜作息活力曲线 `C(h) ∈ [0.35, 1.25]`**：内置 `day`（08-18h 活跃 `1.15`，22:30-07h 休眠 `0.38`）、`night`（夜猫型）、`balanced` 三种模板，经 `world.clock.localHour()` 采样。
4. **滑动防往复记忆 + 多拍连贯习惯链（`RoutineChain`） + 可扩展 Utility AI（周期 `2.8 - 5.0s`）**：
   - 对候选平台施加去重衰减因子 `repeatDecay = (id === lastId ? 0.02 : id === prevId ? 0.14 : 1 / (1 + visits * 1.8))` 与语义防乒乓衰减，叠加 `perchPreferred (* 1.8)` 与长期 `favoriteSemantic (* 1.25)`；
   - 10 大基础意图（`evadeAvoidZone`、`sleep`、`restSit`、`patrolPlatform`、`visitInterestingElement`、`peekOccluder`、`performSignatureSkill`、`greetPeer`、`followPointer`、`idleObserve`）计算效用分，当前意图享 `+0.12` 迟滞惯性防抽风，前 3 名经 Softmax（`T = 0.12`）抽样；
   - 严格受 **P0（拖拽抛掷） > P1（`sensitiveInput` 捂眼背身退让 / 禁区撤离 / 弹窗退让 / 离屏回归） > P2（手势反馈 / 同伴 `< 260px` 转向挥手音符社交 / `hostCue` 彩蛋） > P3（习惯链 / 巡逻 / 睡眠 / 专属技能）** 四级打断仲裁。

### 8.5 可打断技能协程与深度网页特效包（`@pawge/kit-skills`）
- **`SkillRunner` + `createModularPet`**：以 `AbortController` 驱动五阶段技能协程并与 `@pawge/kit-render-2d` 的 `Canvas2DPipeline` 五段式合成器及上限 16 个的 FIFO `WorldDecal` 驻留池无缝对接；当 `domSandbox` 受限返回 `null` 时自动引导协程走纯画布表现分支，绝不报错空转；
- **五大高表现力网页互动组件**：
  1. `DomElasticReactor`（真实按钮/卡片踩压下沉与舌头拉拽回弹）；
  2. `PaperCornerFolder`（`deform` 动态 `clip-path` 真切卡片顶角 + Pass 4 立体阴影翻折纸页同步绘制）；
  3. `PhysicalGlyphToy`（零节点插入 `pluckGlyph` 隐形原字 + Pass 4 刚体字块颠球碰撞与贝塞尔磁吸飞回原位）；
  4. `RegionCloneActor`（Shadow 克隆层撕揭徽章叼走晃动与归位）；
  5. `PlatformDecalProjector`（Pass 2 随局部/全局滚动容器实时裁剪贴合的荧光笔划线、阅读盖章与像素蜕皮）。

---

## 9. 工程体系、可视化工作台（Pet Studio）与混沌验证策略

### 9.1 Monorepo 工程结构与包边界守卫

```text
pawge/
  package.json
  pnpm-workspace.yaml
  tsconfig.base.json
  packages/
    contracts/          # 全量跨层与宠内四维正交纯 TS 契约（0 运行时代码）
    perception/         # 复杂网页拓扑只读空间感知（局部滚动/sticky/ShadowDOM/媒体探测/敏感分级）
    dom-sandbox/        # 独立事务化 DOM 沙箱（CSS.highlights 零节点插入抠字 / VDOM 免疫 / 0ms 抢占）
    stage/              # Shadow 多槽画布容器、跨屏 DPI/visualViewport 对齐、跨域 iframe 拖拽锁、弹窗退让、浮层与节能调度
    storage/            # 信封版本化存储、迁移管线、WebLocks 同源多宠小队漫游后端
    audio/              # 零外链单实例 Web Audio 微音效合成总线与四重静音礼仪
    core/               # 微内核装配、ElementRegistry、6 步原子热切换、槽位故障熔断器、遥测、Director API
    kit-render-2d/      # 五段式 2D 合成器、矢量与整数栅格像素管线、2.5D 遮挡、侧转视线/余韵/调色板助手、粒子与 Alpha 拾取
    kit-render-3d/      # 可选：Three.js Toon、平滑法线描边、增量骨骼与 WebGL 恢复
    kit-motion/         # 120Hz 固定子步物理、智能出生、多宠防重叠、实边攀爬、局部滚动 A* 与双模回归
    kit-brain/          # 四维内驱、防往复探索记忆、RoutineChain 习惯链、内驱物理联动、Utility AI 与 P0-P3
    kit-skills/         # AbortSignal 五阶段技能协程机、createModularPet 与五大深度网页特效组件
    sdk/                # ESM、声明式 data-* IIFE、React / Vue / Svelte / WebComponent 薄封装
  pets/
    dummy-box/          # 四维正交灰盒验证宠物
    bookmark/           # 1.0 旗舰纯代码 2.5D 矢量宠物：书签精灵（立体折角、零插节点真字颠球、荧光划线、盖章）
    chameleon/          # 1.0 旗舰位打包像素风宠物：像素变色龙（炮塔眼、实时取色伪装、跨屏吐舌拽按钮、蜕皮）
  apps/
    studio/             # Pet Studio 全栈可视化调试与 Chaos Monkey 混沌压测工作台
    site/               # 1.0 官方交互体验门户与接入文档站
    extension/          # Manifest V3 跨站单灵魂漫游浏览器扩展（含 Background 跨源漫游后端）
  docs/
    BLUEPRINT_0_TO_1.md # 本架构蓝图
```

- 全部库包声明 `"sideEffects": false` 与显式 ESM `exports`；
- ESLint `boundaries` 硬锁第 1.3 节 DAG；隐私静态规则全仓封禁 `.value`、`document.cookie`、`navigator.clipboard` 与非授权运行时网络调用。

### 9.2 Pet Studio 全栈工作台（`apps/studio`）

1. **复杂拓扑全真试验场**：同屏包含 `fixed` 吸顶栏、`sticky` 分组栏、双栏独立 `overflow-y: auto` 滚动区、Open Shadow DOM 组件、**内嵌跨域 `<iframe>` 拖拽穿越带**、右下角悬浮客服球、密码/信用卡敏感框、原生 `<dialog>` 与自定义高 `z-index` 弹窗、`<video>` 播放源以及 **React 高频同步重渲染压测区**。
2. **多宠、漫游与刷新率模拟台**：单宠/多宠编排、模拟 `15fps / 30fps / 60fps / 144fps` 步长一致性对比、24 小时时间滑块、`visualViewport` 缩放模拟与五段画布合成图层分步检视开关。
3. **混沌故障注入器（Chaos Monkey）**：一键并发执行“React 每秒 20 次同步重渲染被抠字标题 + 用户随机 `Ctrl+C` 复制 + 拎起打断 + 注入宠物帧异常测熔断跳闸 + 强关活跃漫游窗口测 Web Locks 秒级接管”。

### 9.3 三层自动化验证矩阵

1. **单元与契约测试（Vitest）**：各包零耦合独立测试——嵌套裁剪栈与 `sticky` 几何补偿、`120Hz` 子步在不同输入帧率下的弹道一致性断言、防往复探索权重、`CSS.highlights` 抠字零 DOM 变动断言、跨版本存储迁移、熔断器 3 帧隔离断言。
2. **跨引擎真实浏览器回归（Playwright — Chromium / WebKit / Firefox）**：空白 100% 穿透、拖拽横跨跨域 `iframe` 不粘连、五段渲染管线 `destination-out` 像素采样断言、局部滚动裁剪与滑落、自定义弹窗 `z-index` 退居幕后、严苛 CSP（`img-src 'none'; style-src 'self'`）零报错挂载断言。
3. **混沌与长稳压测（Chaos & Soak Suite）**：高频虚拟 DOM 重渲染下连续 100 次深度 DOM 技能与突袭框选复制 **0 框架异常、100% 原文复制、卸载后宿主 DOM 树与样式快照 100% 恒等**；连续 30 次异构热切换与挂载卸载零内存/监听器增长。

---

## 10. 从 0 到 1.0 实施路线（六阶段交付闭环）

### 阶段 0：工程地基、全量可编译正交契约与灰盒木偶
- **核心交付**：初始化 pnpm Monorepo、TS 严格配置（含 `exactOptionalPropertyTypes`）与 ESLint DAG/隐私静态守卫；落定 `@pawge/contracts` 全部跨层与宠内四维契约；编写纯代码四维正交灰盒宠物 `pets/dummy-box`。
- **准出红线**：全仓类型编译与边界 Lint 零告警，`dummy-box` 通过契约测试。

### 阶段 1：多槽隔离舞台、复杂拓扑感知与微内核熔断闭环
- **核心交付**：实现 `@pawge/stage`（多槽独立画布、跨显示器 DPI 与 `visualViewport` 对齐、跨域 `iframe` 安全拖拽锁、鼠触分流手势、双轨弹窗层级退让、可插拔浮层与四级节能）、`@pawge/perception`（嵌套滚动容器树、`sticky`、Open Shadow DOM、活跃媒体、客服球避让、色彩材质与敏感分级）及 `@pawge/core` 微内核（`ElementRegistry`、`SlotCircuitBreaker` 熔断器与诊断遥测）；搭建 `apps/studio` 复杂拓扑试验场。
- **准出红线**：复杂嵌套滚动、跨域 `iframe` 拖拽穿越、自定义弹窗幕后退让与严苛 CSP 场景 Playwright 回归全绿；单次扫描 `<= 8ms`；故障注入 3 帧内干净隔离且宿主 `window.onerror` 为 `0`。

### 阶段 2：独立零插节点 DOM 事务沙箱与五阶段可打断技能引擎
- **核心交付**：实现 `@pawge/dom-sandbox`（槽位隔离门面、互斥租约锁、基于 `CSS.highlights` + Shadow 微遮罩回退的**零宿主节点增删 `pluckGlyph`**、零重挂载 `cloneRegion`、`deform`、`animate` 及五重 `0ms` 抢占回滚）；实现 `@pawge/kit-skills`（`AbortSignal` 五阶段技能机、`createModularPet` 与五大网页特效组件）及 Studio Chaos Monkey 压测台。
- **准出红线**：在高频同步重渲染虚拟 DOM 组件上并发施放抠字与折角技能并注入随机点击/`Ctrl+C` 复制，实现 **0 框架报错、复制文本 100% 完整、回滚后宿主 DOM 字节级零残留**。

### 阶段 3：120Hz 运动寻路、灵动大脑、版本化存储、双后端灵魂漫游与微音效
- **核心交付**：实现 `@pawge/kit-render-2d`（整数栅格像素/高清矢量、2.5D 侧转视线、余韵与动态调色）、`@pawge/kit-motion`（`120Hz` 固定子步物理、智能出生、多宠 `72px` 防重叠、实边四段攀爬、局部滚动 A* 与离屏回归）、`@pawge/kit-brain`（四维内驱、防往复记忆、`RoutineChain`、内驱物理联动、双宠社交与久别重逢）、`@pawge/storage`（信封版本迁移、`WebLocksPresenceAdapter` 秒级自愈漫游）与 `@pawge/audio`（程序化合成与活跃媒体静音礼仪）。
- **准出红线**：跨刷新率物理弹道一致；长时间自主生活零死循环与卡死；强关活跃漫游窗口 `< 50ms` 无缝接管灵魂；跨版本记忆迁移与重置防回写全绿。

### 阶段 4：双旗舰异构 1.0 宠物与招牌深度网页技能精修
- **核心交付**：
  1. **纯代码 2.5D 矢量旗舰宠 `pets/bookmark`（书签精灵）**：细腻纸片回形针与情绪飘带物理，实装真实卡片立体裁切折角、零插节点标题真字抠取颠球磁吸归位、随局部滚动裁剪的荧光划线与阅读盖章，高 `studious` 伴读性格与纸张沙沙微音效。
  2. **位打包像素风旗舰宠 `pets/chameleon`（像素变色龙）**：独立炮塔眼、丰富微表情余韵与运行时调色板插值，实装实时取色拟态伪装、跨屏吐舌拉拽真实按钮弹震、平台像素蜕皮，高 `curious` 探索性格与吐舌弹射微音效。
  3. 完整调校双宠 CSP `img-src 'none'` 纯内存渲染、多语言词典、同屏并坐社交与 6 步原子热切换。
- **准出红线**：外观审美、微动作生命感与网页互动冲击力达 1.0 正式交付品质，异构共存与高频热切换零串扰、零泄漏。

### 阶段 5：全形态 SDK、宿主协同门户站、MV3 跨站漫游扩展与可选 3D 终验（1.0 GA）
- **核心交付**：完成 `@pawge/sdk`（ESM、单标签 `data-*` IIFE、`PawgeDirector` 协同 API、React/Vue/Svelte/WebComponent 封装）、`apps/site` 1.0 官方交互门户与接入文档站、`apps/extension` Manifest V3 扩展（含 `ExtensionRuntimePresenceAdapter` 跨域名单灵魂漫游与完整 Popup 控制台）；验证可选 `@pawge/kit-render-3d` 扩展包接入同一 `PuppetAdapter` 契约。
- **准出红线**：Chromium / WebKit / Firefox 三大引擎 Playwright + Chaos & Soak 全绿，主流重型生产网站实测稳定 60fps、后台 0 占用，隐私与零残留上线审计 100% 通过。

---

## 11. 1.0 全局工程红线与交付基线

### 11.1 性能、帧率无关物理与资源生命周期基线
- 活跃期稳定 `60fps`，静置 `30fps`，熟睡 `15fps`，隐藏/最小化/全屏时 **0 rAF / 0 CPU / 0 GPU 占用**；`120Hz` 固定物理子步确保不同刷新率与降频档位下物理行为严格一致。
- 核心底座与全部 2D 工具包零 Three.js 依赖；感知层单次空闲扫描严格 `<= 8ms`（候选节点上限 `600`）。
- 任意槽位卸载或全量 `unmount()` 后，100% 释放画布、Web Audio 节点、Web Locks、定时器、观察器与全局监听器，循环挂载卸载零内存增长。

### 11.2 宿主零破坏、虚拟 DOM 100% 免疫与故障自熔断红线
- 常态空白区 `pointer-events` 100% 穿透，拖拽期瞬态捕获锁确保横跨跨域 `<iframe>` 不丢事件、松手即刻恢复穿透；子 `<iframe>` 默认零误注。
- 对宿主 DOM 的一切视觉联动必须 **100% 经由槽位隔离的 `SlotDomSandbox` 执行**，严禁插入破坏虚拟 DOM 对账的宿主包装节点或重挂载宿主元素；用户点击/聚焦/选字复制必须 **`0ms` 同步抢占无损放行**，租约结束或卸载后宿主 DOM 必须 **100% 字节级零残留复原**。
- 任一宠物异常必须由 `SlotCircuitBreaker` 捕获并在 3 帧连续故障内跳闸隔离及回滚租约，严禁向宿主全局抛出未捕获错误。

### 11.3 隐私绝对禁区与本地数据透明红线
- 全仓严禁读取任何输入控件 `.value`、密码、表单内容、`Cookie`、剪贴板或持久化任何 URL/路径文本；严禁对输入控件与 `[data-pawge-sensitive]` 签发任何 DOM 租约。
- 核心运行时与官方宠物默认**零网络外发**；持久化存储仅保存版本化脱敏数值摘要，支持一键 JSON 导出透明审计与内存/存储同步彻底清零。

### 11.4 严苛 CSP 免疫、无障碍与全环境静默降级基线
- 旗舰 2D 矢量与像素宠物必须保持**零外部图片请求、零 `blob:/data:` 依赖**的纯 Canvas 内存绘制能力，在 `img-src 'none'` 等严苛 CSP 站点 100% 正常渲染。
- 原生响应 `prefers-reduced-motion: reduce`、宿主活跃音视频自动静音避让、自定义弹窗动态层级退居幕后及 `domEffects` 三级管控；任何受限环境优雅降级，绝不导致宿主网页功能受损或白屏。
