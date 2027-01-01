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

### 1.1 产品终局定义

本蓝图是 Pawge 的**最终完整规范**：一次性定义 1.0 正式版的全部形态，不设过渡版本、不做裁剪版。旧实现（现在的 `legacy` 分支）只作为经验来源，`main` 是按本蓝图从零重建的工程（落地方式见第 9.4 节）。1.0 必须在真实互联网严苛生产环境中闭环以下六个维度：

1. **全地形攻克现代复杂网页拓扑**：原生支持 SPA 嵌套局部滚动容器（`overflow: auto/scroll`）、`position: sticky` 动态吸附切换、触控板双指缩放（`visualViewport`）、CSS `transform` 祖先、Open Shadow DOM、跨域 `<iframe>` 拖拽防吞事件、右下角客服浮窗智能出生避让以及单页无刷新路由跳转。
2. **高表现力且虚拟 DOM 零冲突的网页互动技能**：宠物能真实踩瘪按钮、吐舌拉拽标签、折弯卡片纸角、把标题里的单字抠出来当球颠再磁吸塞回原位；底层采用**零宿主节点增删、零宿主属性写入的四级效果通道**（覆盖层绘制 → Web Animations 合成效果 → Custom Highlight 隐字 + 代理体 → 永不触碰的禁区，详见第 5 章），即便 React 18/19 或 Vue 3 正在同步重渲染，或用户突袭框选复制（`Ctrl+C`），也保证 **0 框架报错、0ms 抢占与字节级无损复原**。
3. **内外双层彻底正交解耦**：宿主底座五个同级子域严禁横向互引、只经微内核接线；宠物模块内部同样遵循**躯体表现（Puppet）⊥ 空间运动（Locomotion）⊥ 大脑决策（Mind）⊥ 技能协程（Skills）**的正交协议，彻底杜绝跨层读写私有字段。
4. **鲜活且跨窗口/跨站点连贯的生命感**：120Hz 固定步长帧率无关物理、四维内驱、五维性格、连贯叙事习惯链、防死循环探索记忆、多宠同屏并坐防重叠与相遇社交、零外链程序化微音效；并在十开标签页时支持崩溃安全的**“单灵魂跨窗口漫游”**。
5. **生产级容错、严苛 CSP 免疫与故障自熔断**：纯内存矢量/点阵绘制路径天然免疫 `img-src 'none'` 等严苛 CSP；任一宠物运行期抛错，槽位级熔断器在**出错当帧**回滚其全部租约，`3s` 内累计 `3` 次即跳闸卸载该槽位（第 7.3 节），绝不污染宿主 `window.onerror` / Sentry，也不波及同屏健康宠物。
6. **双向宿主协同与可观测性**：既支持 MV3 浏览器扩展零配合注入第三方站点，也支持站长通过声明式 `data-pawge-*` 地标与命令式 `PawgeDirector` API 编排站点交互向导，并内置零日志刷屏的结构化环形诊断遥测。

### 1.2 双层彻底解耦哲学（底座六域正交 + 宠内四维正交）

采用**“微内核正交底座 + 按需组合工具包 + 代码化自治宠物”**架构，并在宏观与微观两个层级同时锁死边界：

#### 第一层：宿主底座六域正交（杜绝大泥球 Runtime）
底座按单一职责拆分为六个独立包，**仅通过 `@pawge/contracts` 纯类型契约与微内核持有的不透明句柄 `EntityId` 通信**；六个包彼此之间没有任何 `import`，由 `@pawge/sdk` 在组装根按第 1.5 节装配：
- **`@pawge/perception`（空间感知域）**：纯只读扫描宿主 DOM，通过窄接口向微内核注册 `EntityId <-> Element`，输出不可变快照 `PageSnapshot`。**零 DOM 写入、零画布感知、零存储感知。**
- **`@pawge/dom-sandbox`（宿主 DOM 事务沙箱域）**：以租约事务管理宠物对宿主元素的一切视觉影响——合成层效果一律经 **Web Animations API（WAAPI）** 施加（不写 `style` 属性、不增删节点、取消即瞬时复原）；单字抠取走 Custom Highlight 隐字 + 画布代理；整块搬运走代理体（画布复绘或计算样式内联克隆）。内核为每个宠物槽位包装受限视图 `SlotDomSandbox`（宠物只能操作与回滚自身租约，绝不能越权终止其他宠物租约）。
- **`@pawge/stage`（隔离舞台与穿透输入域）**：Shadow DOM 视口容器、**按内容包围盒自适应的分层槽位画布（Surface）分配与回收**、`visualViewport` 可见区跟踪、动态模态框层级退让、可插拔 UI 浮层（`StageChromeProvider`）、跨域 `iframe` 安全的 `hitTest` 捕获穿透手势及四级帧率调度器。**零宿主 DOM 扫描、零宿主 DOM 修改、不耦合任何具体宠物的内部渲染分层。**
- **`@pawge/storage`（版本化记忆与灵魂漫游域）**：信封版本化按宠隔离存储、Schema 迁移管线、JSON 导入导出，以及多标签漫游契约 `PresenceAdapter` 的同源后端 `WebLocksPresenceAdapter`（扩展跨站后端 `ExtensionRuntimePresenceAdapter` 由 `apps/extension` 实现并注入，第 6.2 节）。
- **`@pawge/audio`（程序化微音效域）**：零外部音频强依赖的 Web Audio 合成器与音效总线，统一管控用户手势解锁、活跃媒体自动避让静音与后台静默。
- **`@pawge/core`（微内核编排域）**：唯一持有 `ElementRegistry`（`EntityId <-> WeakRef<Element>`）与根 `DomSandboxController`，负责顶层窗口守卫、各底座子域的装配接线、6 步原子热切换事务、安全裁决（`SafetyGovernor`）、槽位故障熔断器（`SlotCircuitBreaker`）、环形诊断遥测与 i18n 回退。

#### 第二层：宠物内部四维正交（根除渲染/物理/大脑/技能缠绕）
在顶层 `PetModule` 极简契约之下，`@pawge/contracts` 提供标准可选的**宠内四维正交协议**：
- **`PuppetAdapter`（纯躯体表现层）**：只接收姿态、微表情、2.5D 侧转角、视线、调色板与物理链缩放向画布绘制躯体，**零 DOM、零寻路、零 AI 逻辑**。
- **`LocomotionAdapter`（纯空间运动层）**：只消费 `PageSnapshot`、同伴占位与运动指令，基于固定物理子步解算刚体位置、实边攀爬与 A* 路径，**零私有字段外泄、零情绪/气泡逻辑**。
- **`MindAdapter`（纯大脑决策层）**：只消费归一化感知快照、运动快照、内驱记忆与同伴坐标，输出高层意图或习惯链，**与像素/矢量/3D 渲染形态完全解耦**。
- **`SkillDefinition`（五阶段可打断技能协程层）**：通过 `AbortSignal` 编排走位、蓄力、DOM 沙箱租约、跨屏画布道具与收尾复原，任何毫秒被打断均确定性退栈清理。

> **完全自治逃生舱**：常规宠物调用 `createModularPet({ meta, character, createPuppet, createLocomotion, createMind, createRenderPipeline, skills })` 即可零耦合组装（第 2.2 节）；非常规形态宠物（如多体群落、流体软体生物）可直接实现顶层 `PetModule`，底座对其内部实现零限制。

### 1.3 严格有向无环依赖图（DAG）

```text
                              ┌──────────────────────┐
                              │   @pawge/contracts   │ (纯 TS 类型与正交协议，0 运行时代码)
                              └──────────┬───────────┘
      ┌────────────┬────────────┬────────┼────────┬────────────┬────────────┬──────────────┐
      ▼            ▼            ▼        ▼        ▼            ▼            ▼              ▼
 perception      stage     dom-sandbox storage   audio        core        kit-*        testkit
 (只读空间采样) (Shadow舞台/手势) (DOM租约) (存储/漫游) (WebAudio) (微内核：只依赖  (render-2d/3d, (契约一致性
      │            │            │        │        │       契约，经工厂注入  motion, brain,  测试套件)
      │            │            │        │        │        五域实现)       skills)
      │            │            │        │        │            │            │
      │            │            │        │        │            │            ▼
      │            │            │        │        │            │      pets/<pet-id>
      └────────────┴────────────┴────┬───┴────────┴────────────┘            │
                                     ▼                                      │
                         @pawge/sdk（组装根：选择各域实现注入 core）◄───────────┘
                                     │
                                     ▼
                   框架封装（React / Vue / Svelte / Web Component）与 apps/extension
```

**编译期 ESLint 硬禁令**：
1. 五个同级底座子域（`perception`、`stage`、`dom-sandbox`、`storage`、`audio`）之间**严禁横向互相 `import`**，彼此只经 `core` 运行时接线（例如 `stage` 的按下命中先经 `core` 转调 `dom-sandbox` 的 `preemptAtPoint`）。`core` 自身**也不 import 这五个包**，只依赖 `@pawge/contracts`，由组装根 `@pawge/sdk` 通过 `PawgeRuntimeModules` 工厂把具体实现注入（第 1.5 节）；因此任何一个底座子域都能被替换为另一实现而不改动 `core`。
2. 五个工具包（`kit-render-2d`、`kit-render-3d`、`kit-motion`、`kit-brain`、`kit-skills`）之间**严禁硬绑定互引**：`kit-skills` 的 `createModularPet` 只通过 `@pawge/contracts` 中的工厂接口（`createPuppet` / `createLocomotion` / `createMind` / `createRenderPipeline`）接收其余工具包的实例，组装发生在宠物包内。
3. 除 `core`、`perception`、`dom-sandbox` 外，任何包与宠物代码严禁持有宿主网页裸 `Element` 引用（`sdk` 只把 `PawgeDirector` 收到的 `Element` 原样转交 `core` 登记，不保留引用）。
4. 工具包与宠物包严禁依赖 `core` / `stage` 等底座运行时，只依赖 `@pawge/contracts`；宠物运行所需的一切底座能力都经 `PetWorld` 注入。
5. `@pawge/vocab` 与 `contracts` 同属最底层：它只依赖 `contracts`，提供与契约联合类型一一对应的运行时常量（姿态、表情、接触标记、动词、材质、错误码、安全模式优先级等），不含任何行为；上文凡言“只依赖 `@pawge/contracts`”之处均允许同时依赖 `@pawge/vocab`。

### 1.4 单帧确定性管线与跨层契约总表

单帧严格按以下 5 步顺序执行，消除帧内竞态、遮挡闪烁与坐标滞后：
1. **输入抢占与手势归一化（Input & Preemption，舞台经 `StageHooks` 交给 `core`）**：若用户点击/聚焦/选字触及活跃 `DomSandbox` 租约区域，捕获阶段 `0ms` 同步回滚租约并原样放行；否则将已接管的指针流归一化为 `StageInteractionEvent`。
2. **多容器滚动树增量同步（Scroller-Tree Delta Sync，由 `PerceptionController.beginFrame()` 完成）**：消费本帧 `window` 与任意内部滚动容器的 `scrollDelta`，沿 `ScrollContainerSnapshot.parentId` 滚动容器树自顶向下 O(k) 传播位移并重算嵌套 `clipRect` 交集，原地更新受影响子树下全部平台、遮挡体与沙箱锚点的视口坐标（含 `sticky` 临界态判定）。
3. **模态框层级与可见区同步（Viewport & Modal Sync）**：同步 `visualViewport` 可见区（供运动层判定边缘、浮层反向缩放保持可读）；若检测到宿主自定义高层级弹窗，动态将舞台退让至弹窗遮罩层之下。
4. **槽位隔离步进与渲染（Per-Slot Step，受 `SlotCircuitBreaker` 保护）**：
   - 分发手势事件 `onInteraction` 与宿主指令 `onDirectorCommand`；
   - 执行 `pet.update(dt, world)`（内核先算好本帧 `world.safety` 裁决；采用 `createModularPet` 的标准宠物在内部按 `应用安全裁决 -> Mind -> SkillCoroutine -> Locomotion(120Hz固定子步) -> RenderPipeline 分层合成` 推进；纯自定义 `PetModule` 则自由掌控自身 `world.surfaces`，但仍受内核安全裁决与隐私面纱约束，见第 7.2 节）；
   - 画布的定位与扩缩只发生在宠物（或其 `RenderPipeline`）调用 `SlotSurface.begin(contentBounds)` 时：尺寸不变只改 CSS `transform`（合成线程移动、零重绘），越出 32px 网格才重分配；内核不在步进之后另行移动画布，调试模式下核对 `body` 层 `rect` 覆盖 `getPaintBounds()`。
5. **浮层定位与空闲提交（Chrome & Idle Commit）**：对齐多宠气泡与菜单坐标，裁决下一帧节能帧率档位；空闲时间片消费感知脏区队列做增量重扫（第 4.4 节）或节流落盘。

| 契约组 | 生产方 | 消费方 | 所属章节 |
| --- | --- | --- | --- |
| `PetModule` / `PetWorld` / `SlotSurface` / `SlotDomSandbox` / `AudioBus` | 宠物模块 / `core` / `stage` | `core` / 宠物模块 | 第 2.1 节 |
| `PuppetAdapter` / `LocomotionAdapter` / `MindAdapter` / `SkillDefinition` / `RenderPipeline` / `ModularPetConfig` | `kit-*` / 宠物模块 | `createModularPet` / 宠物模块 | 第 2.2 节 |
| `CharacterSpec` / 标准姿态、表情、接触标记词表 | 宠物模块 | 全部躯体后端 / `kit-skills` / Studio | 第 2.4 节 |
| `StageController` / `StageHooks` / `StageInteractionEvent` / `StageChromeProvider` | `stage` / 宿主定制 | `core` / 宠物模块 / `stage` | 第 3.2 - 3.3 节 |
| `PerceptionController` / `ElementRegistrar` / `ElementResolver` / `LeaseGeometryView` / `PageSnapshot` / `EntityId` | `perception` / `core` | `core` / 宠物模块 / `dom-sandbox` | 第 4.3 节 |
| `DomSandboxController` / `SlotDomSandbox` / `EffectLease` 族 | `dom-sandbox` | `core` / 宠物模块 / `kit-skills` | 第 5.4 节 |
| `SafetyVerdict` / `SafetyGovernor` | `core` | 宠物模块 / `kit-skills` | 第 7.2 节 |
| `InteractionVerb` / `MaterialResponse` / `SkillFrequency` / `DomFxSession` | `kit-skills` / `dom-sandbox` | 宠物模块 / Studio / 浮层菜单 | 第 5.4、5.7 - 5.8 节 |
| 躯体后端（`PuppetAdapter` 的五种实现）/ 美术资产格式（`RigPack` / `PixelPack` / `AtlasPack` / glTF） | `kit-render-2d` / `kit-render-3d` | 宠物模块 / Studio | 第 2.3、8.1 - 8.2 节 |
| `ScopedStorage` / `StorageBackend` / `PresenceAdapter` / `RoamingHandoffBundle` | `storage` / `extension` | 宠物模块 / `core` | 第 6.1 - 6.2 节 |
| `PawgeInstance` / `PawgeDirector` / `PawgeEventMap` / `PawgeDiagnostics` | `core` / `sdk` | 宿主网页 / 框架组件 / MV3 扩展 | 第 7.4 节 |
| `PawgeRuntimeModules`（组装根注入契约） | `sdk` / `apps/extension` | `core` | 第 1.5 节 |


### 1.5 可插拔点总表与装配契约

解耦的检验标准只有一条：**替换任何一个实现，不需要改动其他任何包**。为此全系统只允许通过下表列出的插拔点扩展或替换行为；每个插拔点都只依赖 `@pawge/contracts`，并在 `@pawge/testkit` 中有对应的契约一致性测试套件，第三方实现跑通该套件即视为合规。

| 插拔点 | 契约 | 官方默认实现 | 谁来替换 | 章节 |
| --- | --- | --- | --- | --- |
| 底座五域 | `PawgeRuntimeModules` 中的五个工厂 | `@pawge/stage` 等五个包 | 测试替身、特殊宿主（经 `createPawgeWith`） | 本节 |
| 浮层外观 | `StageChromeProvider` | 默认气泡与菜单 | 站长 | 3.2 |
| 存储后端 | `StorageBackend` | IndexedDB / localStorage / 内存 / 扩展存储 | 站长、扩展 | 6.1 |
| 漫游后端 | `PresenceAdapter` | `WebLocksPresenceAdapter` / `ExtensionRuntimePresenceAdapter` | 扩展、站长 | 6.2 |
| 宠物 | `PetModule` | 官方三只宠物 | 站长选择、宠物作者实现 | 2.1 |
| 躯体 | `PuppetAdapter` | 五种躯体后端 | 宠物作者 | 2.2 - 2.4 |
| 渲染管线 | `RenderPipeline` | `Canvas2DPipeline` / `WebGLBodyPipeline` | 宠物作者 | 2.2、8.1 - 8.2 |
| 运动 | `LocomotionAdapter` | `kit-motion` | 宠物作者 | 2.2、8.3 |
| 大脑 | `MindAdapter`（含可选异步 `plan()`，用于外接 AI） | `kit-brain` | 宠物作者 | 2.2、8.4 |
| 技能 | `SkillDefinition` | `kit-skills` 六大组件编排的技能 | 宠物作者 | 2.2、5.7 - 5.9 |
| 词典 | `PetMeta.locales` 与底座词典 | 中英双语 | 宠物作者、站长（覆盖底座文案） | 7.5 |

**刻意不开放的点**（引擎内部同样按插件结构组织，但不接受外部实现，理由是保证全体宠物共享同一套物理与安全承诺）：材质推断（`perception` 只读推断并写入快照，第 4.3 节）与材质反应表（`kit-skills`，第 5.7 节）、安全裁决（第 7.2 节）、效果通道与打扰配额（第 5.2、5.4 节）、模态与悬浮挂件识别规则（第 3.4、4.1 节）。这些只能通过修订本蓝图、向引擎提交新规则来扩展。

```ts
/** 组装根注入给 core 的底座实现；core 只认这些接口，不 import 任何实现包 */
export interface PawgeRuntimeModules {
  createStage(opts: { readonly zIndex: number; readonly shadowMode: 'closed' | 'open'; readonly styleNonce: string | null; readonly chrome: StageChromeProvider; readonly hooks: StageHooks; readonly hotkeys: { readonly toggleVisible: string | null; readonly openMenu: string | null } | null }): StageController;
  createPerception(deps: { readonly registrar: ElementRegistrar; readonly leases: LeaseGeometryView; readonly onDiagnostic: (entry: DiagnosticEntry) => void }): PerceptionController;
  createDomSandbox(deps: { readonly resolver: ElementResolver; readonly proxyHost: HTMLElement }): DomSandboxController;
  /**
   * 按偏好创建物理存储后端（第 6.1 节）：'auto' 依次尝试 IndexedDB、localStorage、内存；namespace 为键前缀附加段。
   * 返回后端的 kind 与偏好不符（含 'auto' 落到内存）时，内核发 ERR_STORAGE_FALLBACK。扩展组装根返回扩展存储后端。
   */
  createStorageBackend(preference: 'auto' | 'indexeddb' | 'localstorage' | 'memory', namespace: string | null): StorageBackend;
  createStorage(backend: StorageBackend): {
    scoped(petId: string, schemaVersion: number, migrate: ((raw: unknown, from: number) => unknown) | null): ScopedStorage;
  };
  createPresence(mode: 'roaming' | 'independent'): PresenceAdapter | null; // independent 时返回 null
  readonly sessionRelay?: { write(bundle: RoamingHandoffBundle): boolean; take(): RoamingHandoffBundle | null } | undefined; // 同标签页整页跳转接力（第 6.2 节），可选
  readonly visitorSettings?: { load(): Promise<VisitorSettings>; save(change: VisitorSettings): Promise<void>; subscribe(onChange: (settings: VisitorSettings) => void): () => void } | undefined; // 访客的设置归谁管：缺省由内核自己存；扩展的小窗和宠物菜单共用一份（第 7.7 节），可选
  createAudio(): {
    busFor(slotId: string): AudioBus;
    setSignals(s: { readonly muted: boolean; readonly pageVisible: boolean; readonly reducedMotion: boolean; readonly mediaPlaying: boolean }): void;
    dispose(): Promise<void>;
  };
}
```

`@pawge/sdk` 提供两个入口：`createPawge(options)` 使用官方默认模块（绝大多数站长只用它）；`createPawgeWith(modules, options)` 接受自定义 `PawgeRuntimeModules`，供测试、无头环境与特殊宿主使用。浏览器扩展同样只是另一个组装根：它复用全部底座包，只把存储后端与漫游后端换成扩展实现。

---

## 2. 核心契约体系（`@pawge/contracts` — 兼容 `exactOptionalPropertyTypes`）

> **全局空间坐标系唯一不变量（Universal Coordinate Invariant）**：全系统（`PageSnapshot`、`LocomotionSnapshot`、`PuppetFrameInput`、`StageInteractionEvent`、`Bubble`、`DomSandbox`）的 `(x, y, width, height)` **永远严格采用 1:1 布局视口（layout viewport）CSS 像素坐标系**，即 `getBoundingClientRect()` 与 `PointerEvent.clientX/Y` 所用的同一坐标系。双指缩放（pinch zoom）不改变布局视口，浏览器会把整页连同 `position: fixed` 的舞台一起放大，宠物与页面元素因此天然对齐；`visualViewport` 只用于判断“用户此刻真正看得见的区域”（出生、离屏回归、墙壁与边缘的判定）以及让菜单、气泡保持可读尺寸，**绝不用于变换宠物与特效的绘制坐标**。用户设置的 `viewport.scale (0.5 - 2.0)` 仅用于缩放宠物本体局部绘制尺寸、像素逻辑倍率、碰撞盒大小、跳跃高度能力与同伴间距，**严禁对全局视口坐标乘除 `scale`**，从根源消除缩放后宠物与卡片台沿错位。
> 所有可选属性均显式兼容 TypeScript `exactOptionalPropertyTypes: true` 严格编译检查。

### 2.1 顶层宠物模块与世界上下文契约

渲染载体统一收敛为 `'canvas2d' | 'webgl2'`（现代 Three.js r163+ 标配 WebGL2）。**画布不按全视口分配**：一张 2560×1440 视口在 `dpr = 2` 下单张全屏画布约 59 MB 显存，且每帧整屏清除与遮挡擦除只为画一只约 100px 的宠物，代价不成比例。改为**按内容包围盒自适应的分层画布（`SlotSurface`）**：

- 每个槽位固定一张 **`body` 层**，尺寸 = 宠物 `getPaintBounds()`（含物理链、耳尾、施法姿态外扩）+ 16px 边距，并向上取整到 32px 网格以避免频繁重分配；宠物移动时只更新该画布的 CSS `transform: translate3d()`（合成线程移动，零重绘、零回流）。
- 技能印记与跨屏道具按需申请 **`fxUnder`（躯体之下：随页印记）/ `fxOver`（躯体之上：长舌头、字块、粒子）** 两层，尺寸 = 当前存活效果包围盒并集；全部效果消散的那一帧就擦干净，200 ms 内没再用上便释放回收，静止生活时槽位只剩一张小画布。
- **上下文类型**：`body` 层按 `meta.renderMode` 取 `canvas2d` 或 `webgl2`；`fxUnder` / `fxOver` 两层**恒为 `canvas2d`**（印记、道具、字块与粒子统一用 2D 绘制），因此 3D 宠物与 2D 宠物共用同一套技能与印记代码。
- 绘制坐标不变：渲染管线为每层预置 `ctx.setTransform(dpr, 0, 0, dpr, -rect.x * dpr, -rect.y * dpr)`，宠物与技能仍按**全局视口 CSS 像素**绘制，坐标系唯一不变量（第 2 章开头）完全保持。

```ts
export type SurfaceLayer = 'fxUnder' | 'body' | 'fxOver';

export interface SlotSurface {
  readonly layer: SurfaceLayer;
  readonly canvas: HTMLCanvasElement;
  readonly rect: Rect2D;   // 当前覆盖的视口区域（CSS 像素）
  readonly dpr: number;    // 上限 2
  /** 为本帧准备绘制：按需扩缩画布、清除脏区并预置视口坐标变换（2D）或视口/裁剪（WebGL2） */
  begin(contentBounds: Rect2D): CanvasRenderingContext2D | WebGL2RenderingContext;
}

export interface SlotSurfaces {
  readonly body: SlotSurface;
  /** 惰性申请；无存活效果时自动回收，返回的引用在回收后失效 */
  acquire(layer: 'fxUnder' | 'fxOver'): SlotSurface;
  /** 回收持续 200ms 未申请的效果层；舞台在每拍 onFrame 之后对到期槽位调用，重复调用无副作用 */
  releaseIdle(): void;
}
```

顶层契约：

```ts
export type EntityId = string & { readonly __brand: 'PawgeEntityId' };

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 底座各域上报给 core 环形诊断的一条记录 */
export interface DiagnosticEntry {
  readonly level: 'info' | 'warn' | 'fault';
  readonly code: string;
  readonly detail: string;
}

export interface PetSkillMeta {
  readonly id: string;
  readonly nameKey: string;
  readonly descKey?: string | undefined;
  readonly cooldownSec?: number | undefined;
  /** 该技能用到的最高效果等级（第 5.2 节）；菜单据此在 domEffects 受限时标注“简化表现” */
  readonly maxTier: EffectTier;
  /** 触发方式（第 5.8 节）：'auto' 仅自主、'user' 仅用户点选、'both' 两者皆可 */
  readonly trigger: 'auto' | 'user' | 'both';
  /** 招牌技能：双击宠物时点播它（每只宠物至多一个） */
  readonly signature?: boolean | undefined;
  /** 用户点选时是否进入选目标模式（第 5.8 节）；false 表示宠物自行挑选最合适目标 */
  readonly userTargeting?: boolean | undefined;
  /** 用于菜单与技能盘的图标名（取自宠物 locales 之外的内置图标集或宠物自绘） */
  readonly icon?: string | undefined;
}

export interface PetMeta {
  readonly id: string; // ^[a-z0-9]+(-[a-z0-9]+)*$
  readonly version: string;
  /** 宠物所依据的契约主版本；内核只加载主版本一致的宠物，否则发 ERR_PET_INCOMPATIBLE（第 7.8 节） */
  readonly apiVersion: number;
  readonly schemaVersion: number; // 持久化记忆 Schema 版本（整数 >= 1）
  readonly renderMode: 'canvas2d' | 'webgl2'; // 默认方案的渲染载体，必须等于默认 variant 的 renderMode（第 2.4 节）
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
  readonly landing?: { readonly platformId: EntityId; readonly x: number } | null | undefined; // 正在半空、正往上爬时要落在哪块台面的哪一点
}

export type PetDirectorCommand =
  | { readonly type: 'goToPlatform'; readonly targetId: EntityId }
  | { readonly type: 'goToPoint'; readonly x: number; readonly y: number }
  | { readonly type: 'castSkill'; readonly skillId?: string | undefined; readonly targetId?: EntityId | undefined; readonly origin: 'auto' | 'user' }
  | { readonly type: 'say'; readonly textOrKey: string; readonly durationMs?: number | undefined; readonly expression?: string | undefined }
  | { readonly type: 'hostCue'; readonly cueId: string; readonly targetId: EntityId | null }
  /** 菜单“睡觉 / 叫醒”（第 3.2 节）：宠物以 emitState({ stance }) 反映结果 */
  | { readonly type: 'rest'; readonly asleep: boolean }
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
  playPreset(preset: SynthSoundPreset, opts?: { readonly volume?: number | undefined; readonly pitch?: number | undefined; readonly brightness?: number | undefined }): void; // 配方与音色见第 6.3 节
  playTone(freqHz: number, durationMs: number, opts?: { readonly type?: OscillatorType | undefined; readonly volume?: number | undefined }): void;
}

export interface PetWorld {
  readonly slotId: string;
  readonly surfaces: SlotSurfaces;
  readonly viewport: {
    readonly width: number;
    readonly height: number;
    readonly dpr: number;
    readonly scale: number;
    /** 可见区域：visualViewport 相对布局视口的矩形与缩放倍率（未缩放时等于 {0, 0, width, height} 与 1） */
    readonly visible: Rect2D;
    readonly pinchScale: number;
    readonly reducedMotion: boolean;
    readonly theme: 'light' | 'dark';
    readonly modalActive: boolean;
  };
  /** now：这一页打开以后过了多久；wallNow：真实的日期（Unix 毫秒），跨页面、跨天的事拿它记 */
  readonly clock: { now(): number; localHour(): number; wallNow?(): number };
  /** 访客偏好的生效值（站长默认值叠加访客菜单覆盖，第 5.8 节第四部分）；每帧可能变化 */
  readonly prefs: {
    readonly skillFrequency: SkillFrequency;
    /** 起手时是否在头顶显示技能名气泡（默认不显示，菜单“设置”可打开） */
    readonly skillNameBubble: boolean;
    /** 应用型页面且站长选了 appPages: 'edge'（第 4.4 节）：只在视口边缘栖息、低频活动 */
    readonly edgeOnly: boolean;
  };
  /** 内核安全裁决（隐私禁区、弹窗、拖拽等不可绕过状态），每帧更新；见第 7.2 节 */
  readonly safety: SafetyVerdict;
  /** 访客这会儿正开着它的菜单，或正替它挑演把戏的地方：在原地等着，自己起的念头先不动身 */
  readonly choosing?: boolean | undefined;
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
      readonly params?: Readonly<Record<string, string | number>> | undefined; // 键文案的插值参数（如 {verb}）
      readonly optional?: boolean | undefined; // 可有可无的闲话：挪到哪儿都会压住正文时就不显示
      readonly asked?: boolean | undefined; // 访客自己要的（技能名、推掉点播时的回话）：不受“一页隔一会儿才说一句”的限制，宠物被滚出窗口就收起
    }): void; // 按 key 显示时在同一语言内随机选一条台词变体（第 2.5.3 节）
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
    readonly landing?: PetPeerInfo['landing'];
    /** 宠物确认已进入的安全模式（第 7.2 节）；完全自治宠物靠它通过合规检查 */
    readonly safetyAck?: SafetyMode | undefined;
    /** 技能生命周期：内核据此发出 skill 事件（第 7.4 节）；createModularPet 自动上报 */
    readonly skillEvent?: { readonly skillId: string; readonly stage: 'start' | 'complete' | 'aborted' } | undefined;
  }): void;
}

export interface PetModule {
  readonly meta: PetMeta;
  preload?(): Promise<void>;
  migrateMemory?(raw: unknown, fromSchemaVersion: number): unknown;
  mount(world: PetWorld): Promise<void> | void;
  update(dt: number, world: PetWorld): void; // dt 单位秒，内核硬钳制 <= 1/15 s（与最低帧率档 sleep 15fps 一致，第 8.3 节）
  onResize?(viewport: PetWorld['viewport']): void;
  onInteraction(event: StageInteractionEvent, world: PetWorld): void;
  onDirectorCommand?(cmd: PetDirectorCommand, world: PetWorld): boolean;
  getSkills?(): ReadonlyArray<PetSkillMeta>;
  /** 技能盘所需的实时状态（第 5.8 节）；createModularPet 由 SkillRunner 的就绪表生成 */
  getSkillStates?(): ReadonlyArray<{
    readonly id: string;
    readonly ready: boolean;
    readonly cooldownRemainingSec: number;
    readonly degradedTo: EffectTier | 'pose' | null; // 当前环境下会降级到的等级，null 表示完整表现
    readonly disabledReasonKey: string | null;
  }>;
  /** 选目标模式的候选表（第 5.8 节）：内核拿到后交给 StageController.pickTarget，选中后以 castSkill 指令回传 */
  getTargetCandidates?(skillId: string): ReadonlyArray<{ readonly id: EntityId; readonly ok: true | { readonly reasonKey: string } }>;
  onResetMemory?(): void;
  onMemoryChanged?(world: PetWorld): void | Promise<void>; // 主权回到本页，而记忆在别处变过：从 world.storage 重读（第 6.1 节）
  getInspectState?(): PetInspectState;
  /** 命中检测须同时覆盖躯体与技能前景道具（createModularPet 自动合并 SkillRenderLayer.hitTestProp） */
  hitTest(x: number, y: number): boolean;
  getBounds?(): Rect2D | null;
  /** 绘制包围盒（可大于碰撞盒：丝带、尾巴、施法外扩），用于 body 层画布定位与扩缩 */
  getPaintBounds(): Rect2D | null;
  /** 可选美术方案（第 2.4 节）；缺省视为只有一套方案，renderMode 取 meta.renderMode */
  readonly variants?: ReadonlyArray<{ readonly id: string; readonly nameKey: string; readonly renderMode: 'canvas2d' | 'webgl2' }> | undefined;
  readonly activeVariant?: string | undefined;
  /** 在内核已按新 renderMode 准备好 body 层之后调用（第 7.1 节）；只换躯体与渲染管线，不动大脑与记忆 */
  setVariant?(variantId: string, world: PetWorld): Promise<void> | void;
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
  readonly pose: string;        // 已由 createModularPet 按 CharacterSpec.fallback 与 capabilities 解析为后端支持的姿态
  readonly gaitPhase: number;
  readonly expression: string;
  readonly gazeTarget: { readonly x: number; readonly y: number } | null;
  readonly blinkMode: 'fast' | 'normal' | 'slow';
  readonly chainMoodScale: { readonly stiffness: number; readonly amplitude: number };
  /** 整体拟态目标色（sRGB 0-255）；后端把它按色板令牌映射混合（第 2.4 节第 5 条），null 表示还原 */
  readonly paletteOverride?: readonly [number, number, number] | null | undefined;
  readonly squashStretch: { readonly sx: number; readonly sy: number; readonly tiltRad: number };
  readonly groundDistancePx: number; // 供 RenderPipeline 统一绘制接触阴影（第 2.4 节第 2 条）
  readonly landsInSec?: number; // 访客松了手的：还有几秒碰到地（可选）；翻着跟头的身子靠它赶在落地前把脚翻到下面
}

/** 躯体后端声明自己实际支持的词表子集（第 2.4 节），技能与大脑据此选择或回退 */
export interface PuppetCapabilities {
  readonly poses: ReadonlyArray<string>;
  readonly expressions: ReadonlyArray<string>;
  readonly markers: ReadonlyArray<ContactMarker>;
  readonly turn: 'flip' | 'views' | 'continuous'; // 镜像翻转 / 多视角切换 / 3D 连续转身
  readonly paletteOverride: boolean;
}

export interface PuppetAdapter {
  readonly capabilities: PuppetCapabilities;
  /** 躯体不持有画布：绘制上下文由 RenderPipeline 逐帧传入；WebGL2 后端在 mount 时拿到 gl 以上传网格与纹理 */
  mount(viewport: PetWorld['viewport'], gl?: WebGL2RenderingContext): void;
  resize(viewport: PetWorld['viewport']): void;
  triggerImpulse(kind: 'poke' | 'pet' | 'land' | 'startle', intensity?: number): void;
  step(dt: number, input: PuppetFrameInput): void;
  /** 2D 木偶向槽位 body 层绘制躯体（ctx 已预置视口坐标变换，纳入分层遮挡合成）；3D 木偶向 body 层 WebGL2 上下文渲染并接收生效遮挡框 */
  render2D?(ctx: CanvasRenderingContext2D, viewport: PetWorld['viewport']): void;
  renderWebGL2?(gl: WebGL2RenderingContext, surfaceRect: Rect2D, activeOccluders: ReadonlyArray<{ readonly rect: Rect2D; readonly borderRadius: number }>, viewport: PetWorld['viewport']): void;
  hitTest(x: number, y: number): boolean;
  getBounds(): Rect2D | null;
  getPaintBounds(): Rect2D | null;
  hidesFeet?(): boolean; // 脚藏在台面后面（从边上探头）：不画脚下的影子
  inPassage?(): boolean; // 正在坐下、站起来：按满帧画
  /** 动画接触标记（如 'footDown' / 'handHit' / 'tongueReach'），供技能把宿主效果对齐到躯体动作的确切帧 */
  onMarker?(cb: (marker: ContactMarker) => void): () => void;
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
  readonly landsInSec?: number; // 访客松了手、正在半空：照这条弧线还有几秒碰到台面（可选，撞墙弹回也算在内）
  readonly anchorPlatformId: EntityId | null;
  readonly scrollParentId: EntityId | null;
  readonly peekOccluderId: EntityId | null; // 非空时仅对该卡片激活 2.5D 躯体遮挡
  readonly inTransit: boolean;
  readonly offscreenDurationSec: number;
  readonly squashStretch: { readonly sx: number; readonly sy: number; readonly tiltRad: number };
  readonly roam?: 'exiting' | 'gone' | null | undefined; // 漫游离场进度（第 6.2 节）
  readonly landing?: PetPeerInfo['landing']; // 经 emitState 报给同伴，见 PetPeerInfo.landing
  readonly hanging?: boolean | undefined; // 倒挂在卡片下沿、这会儿只有尾巴搭着：身子摆挂着的姿势（'hang'），不摆贴墙爬的
  readonly disturbed?: 'groundGone' | 'inTheWay' | null | undefined; // 这一帧身子出了没料到的事：脚下没了，或者躺着的地方要让出来
  readonly stirring?: { readonly x: number; readonly y: number } | null | undefined; // 大约一秒以后就要自己挪开了，(x, y) 是惹它挪的东西：大脑先看过去一眼，再走就不是没来由地拔腿就跑
  readonly leavingInSec?: number | null | undefined; // 站着的这儿不能久待：还有多久就得走开。大脑拿它估量值不值得坐下
  readonly flung?: 'flying' | 'out' | 'peeking' | 'back' | null | undefined; // 被扔了出去、或者脚下没了掉出去，这一趟走到哪一步：飞着、在窗口外面缓着、从出去的那条边探头、正跳回来
}

export interface LocomotionAdapter {
  spawn(snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void;
  getState(): LocomotionSnapshot;
  /** opts.backwards：不转身，脸还朝着原来那边倒着走过去；不支持的实现照常转身走 */
  moveToPoint(x: number, opts?: { readonly speed?: 'walk' | 'run' | undefined; readonly backwards?: boolean | undefined; readonly least?: number | undefined }): boolean; // least：真走得成的不到这么远（px）就不动身，返回 false
  navigateToPlatform(platformId: EntityId, opts?: { readonly preferClimb?: boolean | undefined; readonly anchorRatio?: number | undefined; readonly x?: number | undefined }): boolean; // x：站到离这个横坐标最近、站得下的地方（一块台面可能只有几截能站）
  enterPeek(occluderId: EntityId): boolean;
  exitPeek(): void;
  hop(impulseVy?: number, vx?: number): void;
  beginDrag(x: number, y: number): void;
  moveDrag(x: number, y: number, dx: number, dy: number): void;
  releaseDrag(vx: number, vy: number): void;
  abortTransit(): void;
  step(dt: number, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): LocomotionSnapshot;
  exitThroughEdge?(edge: 'left' | 'right'): boolean; // roamExit：走出视口边缘，期间不触发离屏回归
  enterFromEdge?(edge: 'left' | 'right', yRatio: number, vxSign: -1 | 1, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void; // roamEnter：从边缘外侧跃入或走入
}

/**
 * 物理链（第 2.3 节）：丝带、尾巴、耳朵的“只旋转不拉伸”二级运动统一由 kit-motion 的 Verlet 链提供，
 * 躯体后端只负责把链节画出来。工具包彼此不互引，宠物包组装时把 PhysicsChainFactory 注入躯体后端（实施计划 G14）。
 */
export interface PhysicsChainSpec {
  readonly segments: number;          // 链节数（不含根节点）
  readonly segmentLengthPx: number;   // 每节长度（已按 viewport.scale 换算）
  readonly restAngleRad: number;      // 静止时每节相对上一节的弯曲角（首节相对根方向）
  readonly stiffness: number;         // 回复静止形状的角刚度，[0, 1]，每 120Hz 子步回复的比例
  readonly damping: number;           // 速度保留率，[0, 1]
  readonly gravityScale: number;      // 受重力比例（重力基准 1800 px/s²，调用方按 viewport.scale 换算后传入）
  readonly maxBendRad: number;        // 相邻两节的最大弯折角
  /** 布料飘动（可选）：在每节静止弯曲角上叠加沿链向尾端传播的正弦，幅度随情绪 amplitude 放大；缺省不飘 */
  readonly wave?: { readonly ampRad: number; readonly freqHz: number; readonly phasePerSeg: number } | undefined;
}

export interface PhysicsChainRoot {
  readonly x: number;
  readonly y: number;
  readonly angleRad: number; // 根节点朝向（首节静止方向的基准）
  readonly mirror?: -1 | 1 | undefined; // 躯体镜像（朝左）时为 -1：静止弯曲角随之反向
}

export interface PhysicsChain {
  reset(root: PhysicsChainRoot): void;
  /** 以 120Hz 固定子步推进；mood 即 PuppetFrameInput.chainMoodScale（情绪耦合，第 8.4 节） */
  step(dt: number, root: PhysicsChainRoot, mood: { readonly stiffness: number; readonly amplitude: number }): void;
  /** 给链节施加一次速度冲量（被戳、落地） */
  impulse(vx: number, vy: number): void;
  /** 含根节点的链节坐标，长度为 segments + 1 */
  readonly nodes: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  /** 每节的绝对朝向角，长度为 segments */
  readonly angles: ReadonlyArray<number>;
}

export type PhysicsChainFactory = (spec: PhysicsChainSpec) => PhysicsChain;

/** 3. 五阶段可打断技能协程契约：严格分离“施法在途瞬态道具”与“施法后驻留世界的随页印记” */
export interface WorldDecalSpec {
  readonly id?: string | undefined;
  readonly platformId: EntityId;
  readonly ttlSec: number; // 技能协程结束后继续在目标平台上驻留并渐隐的时长（上限池 16 个 FIFO，unmount/关闭特效即刻清空）
  /** 绘制于 fxUnder 层，ctx 已预置视口坐标并裁剪到 platformRect（随嵌套滚动实时更新） */
  render(ctx: CanvasRenderingContext2D, platformRect: Rect2D, ageSec: number, alpha: number): void;
}

export interface SkillRenderLayer {
  /** 绘制于 fxOver 层（躯体之上）；返回本帧内容包围盒，供画布按需扩缩，返回 null 表示本帧无内容 */
  renderForegroundProps?(ctx: CanvasRenderingContext2D, snapshot: PageSnapshot, viewport: PetWorld['viewport']): Rect2D | null;
  hitTestProp?(x: number, y: number): boolean; // 允许用户点击/拍打正在把玩的刚体字块或长舌头
}

/** 技能使用的效果通道等级（第 5.2 节）；声明所需最高等级，环境不允许时协程自动走更低等级分支 */
export type EffectTier = 'overlay' | 'composite' | 'proxy';

export interface SkillExecutionContext {
  readonly signal: AbortSignal;
  readonly world: PetWorld;
  readonly locomotion: LocomotionAdapter;
  readonly puppet: PuppetAdapter;
  readonly targetPlatformId: EntityId | null;
  /** 本次施放来源：自主或用户点播（第 5.8 节） */
  readonly origin: 'auto' | 'user';
  /** 目标平台的材质反应（弹性上限、音色、印记风格），由引擎查表给出 */
  readonly response: MaterialResponse | null;
  setStage(stage: 'approach' | 'windup' | 'sustain' | 'resolve'): void;
  setPoseAndExpr(pose: string, expression?: string): void;
  setPaletteOverride(rgb: readonly [number, number, number] | null): void;
  /** 注册施法期间瞬态前景道具（长舌头/手中字块），协程结束或 abort 自动销毁 */
  registerRenderLayer(layer: SkillRenderLayer): () => void;
  /** 投射施法完成后继续驻留平台表面的随页印记（荧光划线/印章/蜕皮），独立按 ttlSec 渐隐消散 */
  spawnDecal(decal: WorldDecalSpec): () => void;
  /** 当前允许的最高效果等级（受 domEffects 策略、减动效、目标能力与安全裁决共同决定） */
  readonly allowedTier: EffectTier;
  waitSeconds(sec: number): Promise<void>;
  waitUntilArrived(timeoutSec: number): Promise<boolean>;
  /** 等待躯体动画发出指定接触标记，使“脚落下的那一帧”按钮才下沉 */
  waitForMarker(marker: ContactMarker, timeoutSec: number): Promise<boolean>;
}

export interface SkillDefinition {
  readonly meta: PetSkillMeta;          // meta.maxTier 即该技能最高效果等级
  /** 用到的互动动词（第 5.7 节）；引擎据材质反应表判断某个平台能否作为目标 */
  readonly verbs: ReadonlyArray<InteractionVerb>;
  /** 自主施放或自动选目标时调用：返回最佳目标与效用分 */
  scoreSuitability(snapshot: PageSnapshot, loco: LocomotionSnapshot): { readonly targetId: EntityId | null; readonly score: number };
  /** 选目标模式下逐个过滤候选（在材质反应表过滤之后），返回 false 时附带给用户看的原因键 */
  canTarget?(platformId: EntityId, snapshot: PageSnapshot, picking?: LocomotionSnapshot, linesOf?: (id: EntityId) => ReadonlyArray<Rect2D>): true | { readonly reasonKey: string }; // picking：访客正在挑目标时附上宠物这会儿的状态，只框这会儿真做得到的；linesOf：同时附上，就是 DomSandbox.textLines；按 id 直接点名时都缺省
  execute(ctx: SkillExecutionContext): Promise<void>;
}

export interface SkillReadiness {
  readonly meta: PetSkillMeta;
  readonly ready: boolean;
  readonly bestTargetId: EntityId | null;
  readonly score: number; // scoreSuitability 结果，[0, 1]
  readonly answers?: boolean | undefined; // 正好能回应访客刚做的事：ready 为 false 时也能由触发型意图施放
}

/** 4. 纯大脑决策契约 */
export type BrainDecision =
  | { readonly type: 'pose'; readonly pose: string; readonly expression: string; readonly gaze: { readonly x: number; readonly y: number } | null; readonly durationSec: number; readonly turn?: boolean | undefined; readonly once?: boolean | undefined } // gaze：冲着哪一点做，眼睛也看着那儿；挥手、欢呼的和写了 turn 的，背对着它会先转过身来。once：只从头演一遍，被别的姿势打断就作罢
  | { readonly type: 'navigate'; readonly targetPlatformId: EntityId; readonly speed?: 'walk' | 'run' | undefined; readonly expression?: string | undefined; readonly viaOffscreen?: boolean | undefined; readonly anchorRatio?: number | undefined; readonly x?: number | undefined } // anchorRatio：停在台面的哪一处（0 – 1），缺省中间；x：停在离这个横坐标最近、站得下的地方（有它就不看 anchorRatio）
  | { readonly type: 'wanderPlatform'; readonly offsetRatio: number; readonly speed?: 'walk' | 'run' | undefined }
  | { readonly type: 'peek'; readonly occluderId: EntityId; readonly durationSec: number }
  | { readonly type: 'castSkill'; readonly skillId: string; readonly targetPlatformId: EntityId | null }
  | { readonly type: 'sleep' };

/**
 * 大脑只产出“想做什么”。隐私禁区回避、弹窗退让、拖拽等不可绕过行为由内核 SafetyGovernor 裁决（第 7.2 节），
 * 在 Mind 之前执行并可覆盖其决策——任何自定义或 AI 大脑都无法绕过。
 */
export interface MindAdapter {
  restoreMemory(data: unknown, nowMs: number): void;
  adoptLiveDrives?(drives: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number }, annoyance?: number): void; // 漫游入场接上交接包的实时内驱，和走的时候还没消的气
  staged?(snapshot: PageSnapshot, scale?: number): boolean; // 这一页安排了亮相（站长标的 hostCue）：接力过来的也在页面上出场，不从屏幕边上跳进来
  receptive?(): boolean; // 这会儿肯不肯应访客的双击去演把戏：没醒透、正晕、正生气的不肯；菜单里点名要的不问。不实现时一律肯
  refreshMemory?(data: unknown, nowMs: number): void; // 记忆在别处变过：换成新的，手上正做的事不打断；不实现时改用 restoreMemory
  serializeMemory(nowMs: number): unknown;
  resetMemory(): void;
  onInteraction(event: StageInteractionEvent, loco: LocomotionSnapshot): void;
  onHostCue(cue: string, platformId: EntityId | null): void;
  refused?(decision: BrainDecision): void; // 刚才那个决定身子没照办（没有路、没处躲）：身子没动，还摆着原来的姿势，大脑当没起过这个念头
  step(dt: number, ctx: {
    readonly snapshot: PageSnapshot;
    readonly loco: LocomotionSnapshot;
    readonly peers: ReadonlyArray<PetPeerInfo>;
    readonly localHour: number;
    readonly reducedMotion: boolean;
    /** 技能就绪表：由 SkillRunner 综合冷却、SkillFrequency、静默时机、打扰配额与安全裁决算好（第 5.8 节）；大脑只选不执行 */
    readonly availableSkills: ReadonlyArray<SkillReadiness>;
    /** 身子这会儿正演着把戏（走过去的那一段也算）：想打的招呼等它演完 */
    readonly performing?: boolean | undefined;
    /** 访客正开着它的菜单、正替它挑地方（PetWorld.choosing）：别起走开、表演、打招呼的念头，起了身子也不照办 */
    readonly choosing?: boolean | undefined;
    /** 刚好好演完一出（这一帧才报一次）：收尾时脸上是什么表情，那股得意、害羞再留一会儿 */
    readonly acted?: string | null | undefined;
  }): {
    readonly decision: BrainDecision | null;
    /** 本次决策所属的打断级别（第 8.4 节）：0 = P0 拖拽抛掷 … 3 = P3 习惯链 / 巡逻 / 睡眠 / 专属技能；数字越小越紧急，≤ 2 的决策可以打断正在进行的技能 */
    readonly interruptPriority: 0 | 1 | 2 | 3;
    readonly expression: string;
    readonly blinkMode: 'fast' | 'normal' | 'slow';
    readonly chainMoodScale: { readonly stiffness: number; readonly amplitude: number };
    /** 想说的台词（宠物词典键，第 2.5.3 节）；词典里没有该键时 createModularPet 静默忽略 */
    readonly say?: { readonly key: string; readonly durationMs?: number | undefined } | null | undefined;
    /** 想发出的微音效（如熟睡被轻抚的呼噜、社交挥手的啾鸣），经 AudioBus 的四重静音礼仪 */
    readonly sound?: SynthSoundPreset | null | undefined;
    readonly inspect: Omit<PetInspectState, 'position' | 'stance'>;
  };
  /**
   * 可选异步规划（外接 AI 大脑等）：由 createModularPet 按节奏调用，结果在后续 step 中被采纳；
   * 超时、断网、非法输出或 signal 中止时一律忽略，宠物继续按同步 step 生活，绝不僵住。
   * 隐私由构造保证：传入的快照只有几何、语义、材质与信号，不含任何页面文字、URL 或输入内容，外接大脑即使把它发往网络也泄露不了页面内容。
   * 外接大脑的网络请求属于宠物作者与站长的选择，官方宠物不使用（第 11.3 节）。
   */
  plan?(ctx: {
    readonly snapshot: PageSnapshot;
    readonly loco: LocomotionSnapshot;
    /** 与 step 相同的技能就绪表：外接大脑同样只能在 ready 的技能中挑选，返回不就绪技能的决策会被丢弃 */
    readonly availableSkills: ReadonlyArray<SkillReadiness>;
    readonly signal: AbortSignal;
  }): Promise<BrainDecision | null>;
}

/**
 * 5. 分层合成管线契约：把躯体、印记池与技能道具按 fxUnder / body / fxOver 落到槽位画布（第 8.1 节）。
 * 由 kit-render-2d 提供 Canvas2DPipeline，kit-render-3d 提供 WebGLBodyPipeline（body 用 WebGL2，fx 层仍走 2D）。
 */
export interface RenderPipeline {
  /** 返回 body 层的 WebGL2 上下文（2D 管线为 null），createModularPet 随后把它交给 PuppetAdapter.mount */
  mount(surfaces: SlotSurfaces, viewport: PetWorld['viewport']): { readonly gl: WebGL2RenderingContext | null };
  render(frame: {
    readonly puppet: PuppetAdapter;
    readonly loco: LocomotionSnapshot;
    readonly snapshot: PageSnapshot;
    readonly decals: ReadonlyArray<{ readonly spec: WorldDecalSpec; readonly ageSec: number; readonly alpha: number }>;
    readonly props: ReadonlyArray<SkillRenderLayer>;
    readonly viewport: PetWorld['viewport'];
  }): void; // 隐私面纱由舞台以槽位容器 opacity 统一施加（第 7.2 节），管线无需感知
  dispose(): void;
}

/** 四维正交零耦合组装配置：由 @pawge/kit-skills 的 createModularPet(config) 粘合为标准 PetModule */
export interface ModularPetConfig {
  readonly meta: PetMeta;
  readonly character: CharacterSpec; // 第 2.4 节
  readonly createPuppet: (variantId: string) => PuppetAdapter;
  readonly createLocomotion: () => LocomotionAdapter;
  readonly createMind: () => MindAdapter;
  readonly createRenderPipeline: (variantId: string) => RenderPipeline; // 按方案的 renderMode 返回 2D 或 WebGL2 管线（换皮时重建）
  readonly skills?: ReadonlyArray<SkillDefinition> | undefined;
  /** 姿态个性化（第 2.5.2 节）：通用姿态按概率换成私有姿态，如 { sleep: [['x-curlSleep', 0.7]] }；每条决策抽一次 */
  readonly poseStyle?: Readonly<Record<string, ReadonlyArray<readonly [string, number]>>> | undefined;
  /** 被用力扔出去、摔在画面里：先照这个姿势趴这么久（秒），再爬起来晕；缺省时直接站着晕 */
  readonly knockedDown?: { readonly pose: string; readonly sec: number } | undefined;
  /** 坐着、趴着时要去别处：先站起来这么久（秒）再迈步；缺省时直接走 */
  readonly riseSec?: Readonly<Record<string, number>> | undefined;
  /** 没有特别要看的时，眼睛跟着指针；缺省 true */
  readonly watchesPointer?: boolean | undefined;
  /** 宠物音色（第 6.3 节），叠加到大脑微音效与技能音效上 */
  readonly voice?: { readonly pitch: number; readonly brightness: number } | undefined;
  readonly preload?: (() => Promise<void>) | undefined;
  readonly migrateMemory?: ((raw: unknown, fromSchemaVersion: number) => unknown) | undefined;
}
```

### 2.3 美术后端矩阵、CSP 免疫分级与灰盒先行策略

**底座不押注单一美术方案**：`PuppetAdapter` 是唯一渲染契约，`kit-render-2d` / `kit-render-3d` 并列提供五种可互换的躯体后端，每只宠物按角色气质自选（或在 Studio 中并排对比后再定）。五种后端共享第 2.4 节 `CharacterSpec` 定义的姿态、表情、接触标记词表与 `getPaintBounds()` 语义，因此 Locomotion / Mind / Skills 对后端零感知，同一只角色可在不同后端间迁移而不改一行行为代码。

| 后端 | 资产形态 | 制作工具链 | 转身与形变 | 适合的角色 |
| --- | --- | --- | --- | --- |
| **程序化矢量**（`ProceduralVectorPuppet`） | 纯 TS 几何与参数 | 代码 + Studio 参数面板 | 代码驱动任意形变 | 几何感强、需要程序化形变的角色 |
| **2D 骨骼绑定**（`RigPuppet`，`RigPack` JSON） | 骨骼树、插槽、矢量附件（含蒙皮路径）、关键帧轨道、IK、物理链 | SVG（Figma / Illustrator 导出部件）→ Studio 绑骨与时间轴 | 多视角手绘切换；蒙皮路径平滑弯曲、零接缝 | 手绘风、需要设计师参与的旗舰角色 |
| **位打包像素**（`PixelPuppet`，`PixelPack`） | 索引色位图帧 + 调色板 + 部件锚点 | Aseprite JSON 导入 / Studio 像素编辑 | 帧切换 + 运行时调色板插值 | 像素风角色（变色龙） |
| **图集序列帧**（`AtlasPuppet`，`AtlasPack`） | 打包图集 + 帧表 + 锚点 | 任意绘图软件 / 3D 预渲染 | 逐帧手绘 | 需要极致手绘细节的角色 |
| **3D 平面化渲染**（`ToonGltfPuppet`，glTF 2.0 `.glb`） | 网格、骨骼、动画片段、形态键 | Blender → glTF | 真 3D 任意角度；Toon 着色 + 描边呈现 2D 观感 | 需要连续转身、翻面、折纸等立体动作的角色 |

所有后端的物理链（丝带、尾巴、耳朵）统一由 `kit-motion` 的 Verlet 链提供“只旋转不拉伸”的二级运动，后端只负责把链节姿态画出来（矢量蒙皮、像素分段或 3D 骨骼）。工具包彼此不互引，因此链的形状由契约 `PhysicsChain` / `PhysicsChainFactory` 约定，宠物包组装时把 `kit-motion` 的 `createVerletChain` 作为工厂注入躯体后端。

**CSP 免疫分级**：
1. **最高级（零外部资源）**：程序化矢量、2D 骨骼、位打包像素后端全部以数值几何 / 调色板向 `<canvas>` 绘制，结合 `adoptedStyleSheets` 注入 Shadow 样式——**全程零 `<img>`、零 `blob:`、零 `data:` URL、零内联 `<style>`**，在 `img-src 'none'; style-src 'self'; connect-src 'none'` 的超严苛站点照常渲染。全部运行时代码只用 `createElement` / `textContent` / CSSOM 构建节点与样式，从不使用 `innerHTML`、`insertAdjacentHTML`、`eval` 或字符串形式的定时器，因此在启用 Trusted Types（`require-trusted-types-for 'script'`）的站点上同样零报错。
2. **二进制内联级**：图集与 `.glb` 在构建期编译为内联 `ArrayBuffer`，运行时经 `createImageBitmap(Blob)` / WebGL Buffer 直接解码（不经 URL 加载，不受 `img-src` 约束）；MV3 扩展下可经扩展源读取。
3. **灰盒先行验证（`pets/dummy-box`）**：阶段 0 即实现完整符合 2.2 四维正交协议的纯代码弹性灰盒宠物，在投入旗舰角色美术与动作打磨前，先把复杂网页拓扑、DOM 沙箱回滚、多标签漫游和熔断机制锤炼成熟。

### 2.4 角色规格（`CharacterSpec`）与美术底座

多后端可互换的前提是“角色”与“画法”分离：角色规格定义一只宠物**是什么、能摆出哪些姿态、动作在哪一帧接触世界**；躯体后端只负责**怎么画**。所有后端、技能、大脑与 Studio 都以这份规格为准。

```ts
/** 标准姿态词表：必备姿态每个后端都必须实现；可选姿态缺失时按 fallback 回退 */
export type CorePose =
  | 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land' | 'climb' | 'hang'
  | 'sit' | 'lie' | 'sleep' | 'dragged' | 'thrown' | 'dizzy'
  | 'peek' | 'coverEyes' | 'turnAway' | 'interrupted';
export type ActionPose =
  | 'wave' | 'cheer' | 'stretch' | 'look' | 'read' | 'shrug'
  | 'windup' | 'stomp' | 'press' | 'push' | 'pull' | 'grab' | 'carry' | 'toss' | 'catch' | 'kick' | 'lick';

export type CoreExpression =
  | 'neutral' | 'happy' | 'joy' | 'curious' | 'focused' | 'surprised'
  | 'shy' | 'sleepy' | 'annoyed' | 'sad' | 'dizzy' | 'love';

/** 标准接触标记：动作作用到世界的确切帧（第 5.6 节） */
export type ContactMarker =
  | 'footDown' | 'handHit' | 'grabClose' | 'release' | 'tongueReach' | 'tongueRetract' | 'landImpact';

export interface CharacterSpec {
  readonly id: string;                 // 与 PetMeta.id 一致
  readonly heightPx: number;           // scale = 1 时的站立高度，取值 56 - 96，基准 72
  readonly footAnchor: 'bottomCenter'; // 所有后端统一以脚底中心为原点
  readonly palette: {                  // 语义色板令牌（CSS 颜色字符串）：后端只按令牌取色，便于调色板覆盖与主题适配
    readonly base: string; readonly accent: string; readonly outline: string; readonly shade: string;
  };
  readonly poses: ReadonlyArray<CorePose | ActionPose | `x-${string}`>;            // x- 前缀为宠物私有姿态
  readonly expressions: ReadonlyArray<CoreExpression | `x-${string}`>;
  readonly markers: ReadonlyArray<ContactMarker>;
  readonly fallback: Readonly<Record<string, string>>; // 例：{ kick: 'stomp', stomp: 'jump', lick: 'grab' }，链尾必须是 CorePose
  /** 同一角色可并存多套美术方案（皮肤），共用全部行为与记忆 */
  readonly variants: ReadonlyArray<{
    readonly id: string;               // 例：'vector' | 'rig' | 'pixel' | 'atlas' | 'toon3d'
    readonly nameKey: string;
    readonly renderMode: 'canvas2d' | 'webgl2';
  }>;
  readonly defaultVariant: string;     // 其 renderMode 必须等于 PetMeta.renderMode
}
```

**美术底座（所有方案必须满足的统一约束）**：

1. **统一尺度与原点**：站立高度 `heightPx`（基准 `72px`，`scale` 再整体缩放）；脚底中心为原点；碰撞盒、`getPaintBounds()` 外扩与接触阴影都以此推导，换后端不改物理手感。
2. **接触阴影归管线**：地面接触阴影由 `RenderPipeline` 按 `groundDistancePx` 统一绘制，后端不自绘，保证不同方案在同一页面上的落地感一致。
3. **双主题可读**：`palette.outline` 与 `#ffffff` 的对比度 `>= 3:1`；暗色主题下运行时描边（`PaletteRemapper` 至少向白提亮 18%，仍不足时自适应提到达标并留 1% 余量，抵消 8 位取整误差）与 `#111111` 的对比度 `>= 3:1`，因此深色描边的原设定无需为暗色主题改稿；Studio 在亮暗背景、`80 / 120 / 240px` 三档尺寸与纯剪影下逐姿态检查，剪影不可辨的姿态不得准出。
4. **动作时序归规格**：每个带接触的姿态在资产中声明标记时间点（骨骼与 3D 为片段时间，像素与图集为帧号），后端在播放到该点时经 `onMarker` 发出；技能只认标记，不认帧号。
5. **语义色板令牌**：角色本色只按 `base / accent / outline / shade` 令牌取色；运行时调色板覆盖（变色龙拟态、暗色主题微调）只改令牌映射，不改资产。不属于角色本色的部件（眼白、金属夹、腮红、口腔等）可在资产中写 `#rrggbb` 字面固定色，不参与映射与拟态。
6. **姿态回退**：后端在 `capabilities` 中声明实际支持的子集；缺失姿态沿 `fallback` 链回退到必备姿态，绝不出现空帧或 T 字姿态。
7. **多方案并存与切换**：`variants` 中的每套方案都是完整实现；用户可在菜单中切换方案，内核按 7.1 节热切换事务重建 `body` 层（`renderMode` 不同则换上下文），行为、记忆与技能保持不变。
8. **方案选型流程**：新角色先用灰盒躯体跑通全部行为与技能，再在 Studio 后端对比台并排评审候选方案（第 9.2 节），选定的方案进入 `variants` 并成为 `defaultVariant`，其余候选可保留为可选皮肤。


### 2.5 旗舰角色档案

> 两只旗舰宠物 2026-12 重做过。2.5.1 的数值仍有效；姿态、技能名和台词是第一版，现状见 [`ART_DIRECTION.md`](ART_DIRECTION.md) 第 4 节和各宠物的 `src/locales.ts`。这里说的三只是书签精灵、变色龙和灰盒；2027-01 加进来的牧羊犬不在表里，见 `ART_DIRECTION.md`。

三只官方宠物的完整角色设定。数值直接写入各自的 `CharacterSpec` 与 `kit-brain` 配置，台词写入 `meta.locales`。

#### 2.5.1 性格、作息与体型

| 宠物 | `curious` | `playful` | `studious` | `social` | `shy` | 作息模板 | `heightPx` | 一句话设定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `bookmark` 书签精灵 | `0.55` | `0.45` | `0.95` | `0.60` | `0.35` | `day` | `72` | 夹在书页间长大的纸片精灵，爱读、爱整理，安静而认真，偶尔得意 |
| `chameleon` 像素变色龙 | `0.95` | `0.75` | `0.30` | `0.40` | `0.65` | `balanced` | `64` | 好奇心旺盛又有点怕生的像素小龙，喜欢躲起来观察，被发现会害羞 |
| `dummy-box` 灰盒 | `0.50` | `0.50` | `0.50` | `0.50` | `0.50` | `balanced` | `72` | 测试用，无个性，所有参数取中值 |

性格对行为的主要影响（`kit-brain` 效用加权，第 8.4 节）：书签精灵的“探访有趣元素”偏向 `heading` / `text`，打字时更常进入伴读观察，招牌技能是“读完盖章”；变色龙的“躲卡片后偷看”权重最高，被连戳或高速抛掷后更容易进入 `shy` 表情并伪装定格，招牌技能是“拟态变色”。

#### 2.5.2 私有姿态与表情

| 宠物 | 私有姿态（回退目标） | 私有表情（回退目标） |
| --- | --- | --- |
| `bookmark` | `x-curlSleep` 坐在地上歪着睡着（`sleep`）、`x-standInCard` 像书签一样插在卡片边沿立正（`sit`）、`x-adjustClip` 扶正头顶回形针（`stretch`）、`x-pageTurn` 像翻书页一样转身（`turnAway`） | `x-proud` 盖完章的得意（`happy`）、`x-squint` 凑近看小字（`focused`）、`x-glum` 气刚消、还没笑出来（`neutral`） |
| `chameleon` | `x-tongueShot` 弹射吐舌（`lick`）、`x-camoFreeze` 伪装定格（`idle`）、`x-eyeSwivel` 两只眼各看一边（`look`）、`x-tailHang` 用尾巴卷住边缘倒挂（`hang`） | `x-sneaky` 伪装中偷笑（`happy`）、`x-blep` 舌尖露在外面（`curious`） |

两只旗舰都实现全部必备姿态与第 5.9 节技能用到的可选姿态：书签精灵需要 `windup` `stomp` `press` `pull` `grab` `toss` `catch` `read` `wave` `shrug`；变色龙需要 `windup` `lick` `pull` `grab` `carry` `stomp` `look` `wave` `shrug`。

#### 2.5.3 台词表

台词以 i18n 键存放，每个键至少两条变体随机选用，中英双语齐备；以下为每个键的首条。变体的存放约定：`键` 为第一条，`键#2`、`键#3`… 为其余各条（各语言键集合仍须一致）；气泡按键显示时在同一语言内随机选一条，同一键不连续重复。台词只在气泡中显示，绝不引用页面文字。

`line.skill.*` 是宠物对引擎通用文案 `kit.skill.*` 的角色化覆盖：宠物词典有这个键时引擎说它，否则说 `kit-skills` 自带的通用句；`{verb}` 取宠物词典的 `verb.<动词>`。`line.hint.first`（初次招呼后约 4 秒）、`line.privacy.cover`（进入隐私回避时）、`line.roam.leave`（开始漫游离场时）、`line.skill.interrupted`（技能演到一半被拎起时）由 `createModularPet` 按约定触发，词典里没有就不说。

| 键 | 书签精灵（中 / 英） | 像素变色龙（中 / 英） |
| --- | --- | --- |
| `line.hello.first` | 你好呀，我在这页住下啦 / Hi! I'll be staying on this page. | ……你看得见我？ / ...You can see me? |
| `line.hello.again` | 欢迎回来，上次读到哪儿了？ / Welcome back. Where were we? | 又是你！我记得你 / It's you again! I remember. |
| `line.hint.first` | 想看我的本事？右键点我。 / Want to see my tricks? Right-click me. | 同左 / same |
| `line.petted` | 嘿嘿，纸边要被你摸皱啦 / Hehe, you'll crease my edges. | 咕噜…… / Purr... |
| `line.poked.annoyed` | 别戳啦，在看书呢 / Hey, I'm reading here. | 再戳我就变成墙了 / Poke again and I'll turn into the wall. |
| `line.thrown.dizzy` | 我的页码全乱了…… / My page numbers are all mixed up... | 天、天在转…… / The sky is spinning... |
| `line.wake` | 唔……刚夹在书里睡着了 / Mm... fell asleep between the pages. | 我没睡！我在伪装！ / I wasn't asleep! I was camouflaged! |
| `line.sleep` | 我先合上一会儿 / I'll close my covers for a bit. | 隐身休息中 / Going invisible for a nap. |
| `line.skill.noTarget` | 这里没有能{verb}的地方呢 / Nothing here I can {verb}. | 找不到可以{verb}的东西 / Can't find anything to {verb}. |
| `line.skill.wait` | 稍等，上一个还没收拾完 / One moment, still tidying up the last one. | 等等，我舌头还没收回来 / Wait, my tongue's still out. |
| `line.skill.interrupted` | 好好，不碰了 / Okay, okay, hands off. | 吓我一跳！ / You startled me! |
| `line.peer.greet` | 你也在读这页吗？ / Reading this page too? | 嘘，你别暴露我 / Shh, don't give me away. |
| `line.route.new` | 新的一页！ / A new page! | 新地方，先躲起来看看 / New place. Hiding first. |
| `line.roam.leave` | 我去隔壁那页看看 / I'll check the next page. | 我溜了 / Slipping away. |
| `line.privacy.cover` | 我不看，我不看 / I'm not looking, I promise. | 闭眼了！两只都闭了！ / Eyes shut! Both of them! |

技能名与起手喊名（`skill.<id>.name` / `skill.<id>.call`）：

| 宠物 | 技能 id | 名称 | 起手喊名 |
| --- | --- | --- | --- |
| `bookmark` | `press-key` | 踩键回弹 / Key Stomp | 嘿咻！ / Heave-ho! |
| | `fold-corner` | 折个书签角 / Dog-ear | 记住这一页！ / Marking this page! |
| | `pluck-glyph` | 抠字颠球 / Letter Juggle | 借个字玩玩 / Borrowing a letter! |
| | `highlight` | 荧光划线 / Highlighter | 这句重要 / This one matters. |
| | `stamp` | 读完盖章 / Read Stamp | 啪！已读 / Stamp! Read. |
| | `magnifier` | 放大镜 / Magnifier | 让我仔细看看 / Let me take a closer look. |
| `chameleon` | `camouflage` | 拟态变色 / Camouflage | 你看不见我 / You can't see me. |
| | `tongue-pull` | 吐舌拽按钮 / Tongue Tug | 嗖—— / Thwip! |
| | `tongue-glyph` | 舌卷一个字 / Letter Snatch | 这个字归我了 / This letter is mine. |
| | `badge-carry` | 叼走小徽章 / Badge Heist | 借走一下下 / Just borrowing it. |
| | `card-hop` | 跳踩卡片 / Card Hop | 嘿！ / Hup! |
| | `shed` | 蜕皮 / Shed | 换件新衣服 / New outfit! |

舞台级提示（不属于任何宠物，存放在底座词典）：熔断提示“它有点不舒服，先去休息了 / It's not feeling well and is taking a rest.”、菜单项“重新召唤 / Call it back”、选目标提示“点一个目标，Esc 取消 / Pick a target, Esc to cancel.”。

---

## 3. 舞台、穿透输入与可插拔浮层域（`@pawge/stage`）

### 3.1 Shadow DOM 结构、可见区跟踪与顶层窗口守卫

1. **顶层窗口防误注守卫**：默认 `allowIframe: false`——若检测到当前处于第三方广告框、支付框或微小内嵌 `<iframe>`（`window !== window.top`），自动静默跳过挂载并发出 `ERR_IFRAME_SKIPPED` 诊断记录；MV3 扩展强制 `all_frames: false`。
2. **单舞台多槽位隔离 DOM 结构与跨显示器 DPI 动态监听**（舞台同时监听 `window.resize`、`visualViewport` 与一次性自重绑 `matchMedia(\`(resolution: \${dpr}dppx)\`)`，确保把浏览器窗口从 1080p 副屏拖入 4K/Retina 主屏或 `Ctrl+/-` 缩放时立即按新 `dpr` 重配各层画布物理像素 `width = round(rect.width * dpr)`，绝不糊边）：

```text
<pawge-stage-host>                                      # 经 :host 规则设置且全部带 !important（Shadow 内的 !important 优先于页面样式）：all: initial; display: block; position: fixed; inset: 0; pointer-events: none; z-index: 2147483000
  #shadow-root (mode: closed | open，默认 closed)
    adoptedStyleSheets (仅本 Shadow 内回退为带 styleNonce 的 <style>；宿主 document 永不插入 <style>)
    <div class="pawge-viewport">                        # 与布局视口重合（不随 visualViewport 变换）；宠物与特效画布按布局视口坐标定位
      <div class="pawge-sandbox-proxies" />             # DomSandbox 代理体层（计算样式内联克隆 / 单字遮罩回退）
      <div class="pawge-slot" data-slot="0">            # 槽位 0：按层叠顺序排列的自适应小画布，均 position:absolute + translate3d 定位
        <canvas data-layer="fxUnder" />                 #   按需创建：随页印记（无效果时回收）
        <canvas data-layer="body" />                    #   常驻：躯体，尺寸 = getPaintBounds() + 边距
        <canvas data-layer="fxOver" />                  #   按需创建：跨屏道具 / 字块 / 粒子（无效果时回收）
      </div>
      <div class="pawge-slot" data-slot="1"> … </div>
      <div class="pawge-target-layer" />                # 选目标模式（第 5.8 节）期间临时 pointer-events: auto 的透明拦截层与高亮框
      <div class="pawge-chrome-layer">                  # 可插拔气泡与右键菜单层：随 visualViewport 偏移并以 1 / pinchScale 反向缩放，双指放大时菜单文字不跟着变大
        <div class="pawge-menu" />                      # 仅菜单展开时自身局部 pointer-events: auto，空白点击捕获即关并放行
        <div class="pawge-live" aria-live="polite" />   # 站长显式要求播报时使用的朗读区（第 3.5 节）
      </div>
    </div>
</pawge-stage-host>
```

3. **单例与共存**：每个文档最多一个舞台。挂载前检查 `document` 上是否已有 `<pawge-stage-host>`（SDK 与扩展各自注入时以先到者为准，后到者通过 `CustomEvent('pawge:handshake')` 与先到者握手并让位，第 7.6 节）；同页重复调用 SDK `mount()` 返回同一实例。
4. **打印与截图友好**：舞台样式表含 `@media print { :host { display: none } }`，打印与“另存为 PDF”时宠物与特效全部隐藏；进入打印前（`beforeprint`）回滚全部 DOM 租约，打印内容与原页面完全一致。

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
  /** 最好别压住的字、标题、按钮（与锚点同一坐标系） */
  readonly keepOff?: ReadonlyArray<Rect2D> | undefined;
  /** 可有可无的闲话：挪到哪儿都压着字就不说。引导、站长让它说的、推掉访客点播时的回话不设 */
  readonly optional?: boolean | undefined;
  /** 说话的那只的身子：非说不可的话，头顶放不下、或头顶全是字时，放到它旁边或脚下 */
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
   * 气泡跟着宠物走（可不实现）。跟过去会压着字的，先停在没压着字的原处、只让尾巴跟着头：刚说出口的话，
   * 不因为宠物站定时头挪了几像素就一闪而过。停不住了，可省的收起，非说不可的重新挑地方
   */
  moveBubble?(slotId: string, anchorX: number, anchorY: number, keepOff?: ReadonlyArray<Rect2D>, body?: Rect2D): void;
  /** 这一点上是谁的气泡（右键点气泡等于右键点它）；没有气泡为 null。可不实现 */
  bubbleAt?(x: number, y: number): string | null;
  /** keepOff：手指按着的那只宠物的身子，菜单放在它旁边、下面或上面，别盖住它；不填就开在 (x, y) */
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
  /** 刚才（约 0.35 秒内）经过这一点的是谁，只给右键用：走动中的宠物，瞄着点下去它已经挪开了半步。可不实现 */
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

export interface StageController {
  readonly proxyHostElement: HTMLElement; // 注入给 DomSandboxController 的 .pawge-sandbox-proxies 隔离层
  readonly viewport: StageViewportInfo;
  /** 浮层转交（StageChromeProvider 渲染）：文本与菜单项由 core 组装，舞台负责定位、1 / pinchScale 反向缩放与焦点管理 */
  showBubble(payload: BubbleRenderPayload, peerAnchors: ReadonlyArray<{ readonly x: number; readonly y: number }>): void;
  hideBubble(slotId: string): void;
  openMenu(x: number, y: number, items: ReadonlyArray<ContextMenuAction>, opts: { readonly theme: 'light' | 'dark'; readonly via: 'pointer' | 'keyboard'; readonly keepOff?: Rect2D | undefined }): void;
  closeMenu(): void;
  /** 菜单这会儿开着吗（可选），见 StageChromeProvider.menuOpen */
  readonly menuOpen?: boolean | undefined;
  /** 为槽位创建分层自适应画布组（body 常驻，fxUnder/fxOver 惰性创建与回收） */
  allocateSlotSurfaces(slotId: string, renderMode: PetMeta['renderMode']): SlotSurfaces;
  releaseSlotSurfaces(slotId: string): void;
  setModalYield(active: boolean, modalMinZIndex: number | null): void;
  setVisible(visible: boolean): void;
  setSlotFrameRate(slotId: string, tier: 'active' | 'idle' | 'sleep'): void;
  /** 停放槽位（第 6.2 节非主权标签页）：容器不显示、不参与帧调度；全部停放时不跑 rAF，宠物与其状态留在内存 */
  setSlotParked(slotId: string, parked: boolean): void;
  /** 隐私面纱：以槽位容器 CSS opacity 施加，1 为正常（第 7.2 节） */
  setSlotVeil(slotId: string, opacity: number): void;
  /** 选目标模式（第 5.8 节）：显示拦截层与候选高亮，返回用户选中的 EntityId，取消时为 null。hint 是告诉访客点哪儿的一句话，avoid 是它也别盖住的地方（宠物的身子）；again 是现在能选哪些，访客边挑边滚页面时，滚停后照它重画 */
  pickTarget(candidates: ReadonlyArray<PickCandidate>, opts: { readonly timeoutMs: number; readonly signal: AbortSignal; readonly hint?: string | undefined; readonly theme?: 'light' | 'dark' | undefined; readonly avoid?: ReadonlyArray<Rect2D> | undefined; readonly again?: (() => ReadonlyArray<PickCandidate>) | undefined }): Promise<EntityId | null>;
  /** 经 .pawge-live 区域朗读（仅站长 announce 时使用） */
  announce(text: string): void;
  /** 菜单“记忆 → 导出”：以下载方式把文本交给用户（第 6.1 节） */
  saveFile(filename: string, mime: string, content: string): void;
  /** 菜单“记忆 → 导入”：须在菜单项的 onSelect 内同步调用（用户手势）；用户取消或读取失败时为 null */
  openFile(accept: string): Promise<string | null>;
  dispose(): void;
}
```

**标准菜单**（`core` 组装、`StageChromeProvider` 渲染，站长可经 `chrome` 选项替换外观但不能删去“隐藏”与“静音”）：

| 一级项 | 内容 |
| --- | --- |
| 抚摸 / 叫过来 | 等价于对宠物 `pet` 手势 / 让宠物走到指针或焦点附近 |
| 技能 | 技能盘（第 5.8 节）：图标、名称、冷却进度、“简化表现”标注与置灰原因 |
| 睡觉 / 叫醒 | 切换睡眠 |
| 外观 | 美术方案（`variants` 多于一套时出现） |
| 设置 | 活跃度（`SkillFrequency`）、效果深度（不超过站长上限）、静音、技能名气泡开关 |
| 隐藏 | 这一页上先藏起来，刷新网页就回来。扩展里在 Popup 点“让它出来”也行；没打开“在所有网站出现”的，刷新以后要再叫一次；要让某个网站一直不出现，在 Popup 里关（第 7.7 节） |
| 记忆 | 导出 / 导入 / 清零（带二次确认） |

### 3.3 跨域 `<iframe>` 安全的零侵入穿透管线与语义手势

1. **常态 100% 穿透**：`<pawge-stage-host>` 与所有 `<canvas>` 常态保持 `pointer-events: none`。
2. **按下命中与跨域 `<iframe>` 防吞事件锁（关键浏览器陷阱防护）**：
   - `window` 捕获阶段 `pointerdown` 先经 `core` 触发 `DomSandboxController.preemptAtPoint(x, y)` 让路检查，再按槽位叠放逆序执行 `getBounds()` + `pet.hitTest(x, y)`（宠物的 `hitTest` 已覆盖其技能前景道具）。
   - **按在宠物身上的那一次指针序列归 Pawge 独占**：宠物画布对指针透明，按下事件的真实目标是宠物身下的宿主元素。命中宠物时，舞台对该 `pointerdown` 及其后的兼容事件 `mousedown` 调用 `preventDefault()` + `stopImmediatePropagation()`（阻止宿主收到按下、阻止焦点转移与文本选择开始），并登记一次性标记，在随后同一指针的 `click` / `auxclick` / `contextmenu` 到达宿主前于捕获阶段吞掉。这是 Pawge 唯一会拦截的宿主事件：只拦截用户明确按在宠物像素上的那一串，未命中时所有事件原样放行。
   - **悬停检测节流**：`pointermove` 以被动监听接收，命中检测合并到每帧至多一次，桌面悬停与抚摸手势由此得出，不拦截任何移动事件。
   - **一旦命中宠物并进入拖拽（`grabStart`）**：立即临时将 `.pawge-viewport` 置为 `pointer-events: auto` 并调用 `viewportEl.setPointerCapture(e.pointerId)`，在 `pointerup` / `pointercancel` / `lostpointercapture` / `window.blur` 任一事件触发时**立即复位 `pointer-events: none`**！
   - **触屏拖拽与页面滚动的仲裁**：触屏上浏览器会把手指在宠物上的移动当成页面滚动并发出 `pointercancel`。舞台在 `window` 捕获阶段注册**唯一一个**非被动 `touchstart` 监听，处理函数只做 O(槽位数) 的包围盒比较：命中宠物（或技能道具）时 `preventDefault()` 阻止本次滚动与长按选字，未命中则立即返回、不做任何事。这样触屏可以拎起宠物，而页面其余位置的滚动手感不受影响；`touchstart` 处理耗时计入诊断，`> 1ms` 记 `warn`。
   - **为什么必须这样做**：若不开启拖拽期瞬态捕获屏障，当用户拎着宠物滑过页面内嵌的跨域 `<iframe>`（如 YouTube 视频框、CodeSandbox、广告位）上方时，跨域 `iframe` 会彻底吞掉外部 `window` 的 `pointermove` 与 `pointerup`，导致宠物永远黏在鼠标上无法松手。该机制既保证常态 100% 穿透，又彻底消灭跨域 `iframe` 吞事件死锁。

| 手势参数与输入设备分流 | 默认阈值 | 归一化产出事件（彻底消除触屏长按拖拽与呼出菜单冲突） |
| --- | --- | --- |
| 桌面鼠标（`pointerType === 'mouse'`） | 左键位移 `>= 8px` 或按住 `>= 200ms` | 进入 `grabStart -> dragMove -> throwRelease`；**右键（`button === 2`）**直接呼出隔离菜单 |
| 触屏/手写笔（`touch` / `pen`） | 按下即移 `>= 8px` vs **原地静按 `>= 480ms`（位移 `< 8px`）** | 移动 `>= 8px` 立即丝滑进入 `grabStart` 拖拽；**原地静按 `>= 480ms`** 呼出隔离菜单并伴随微缩放反馈 |
| `doubleTapWindowMs` | `260 ms`（抬起到再按下；`< 16px`，手指 `< 40px`） | 单击 `tap(x, y)` / 双击 `doubleTap(x, y)` |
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
   - 宿主自定义 DOM 弹窗（如 React/Radix/AntD 的 `role="dialog"` + `z-index: 1000` 遮罩）在普通层叠上下文中原本低于舞台 `2147483000` -> 感知层测得 `modalMinZIndex`（取弹窗遮罩所在根层叠上下文的有效 `z-index`，即沿祖先链找到挂在根层叠上下文上的那一层）后，舞台**自动将 `<pawge-stage-host>` 的 `z-index` 动态退让至 `Math.max(0, modalMinZIndex - 1)`**，让宠物真实退到弹窗半透明黑幕后方安静待命（而非像幽灵一样浮在结账弹窗正中间），弹窗关闭后立即恢复原层级！
2. **四级动态帧率与 `prefers-reduced-motion`**：`active (60fps)` / `idle (30fps)` / `sleep (15fps)` / `hidden (0fps)`，全系统统一使用这四个档名（宠物经 `requestFrameRate` 只能申请前三档，`hidden` 由舞台在页面隐藏、最小化、全屏或 `setVisible(false)` 时强制进入）；系统开启减动效时同步 `reducedMotion: true` 切入安静栖息态。

### 3.5 无障碍与键盘可达

1. **不干扰辅助技术**：`.pawge-viewport` 中的槽位、代理体与选目标拦截层一律 `aria-hidden="true"`、全部画布 `role="presentation"`，宠物与特效永不进入可访问性树、永不抢焦点；**`aria-hidden` 不加在 `<pawge-stage-host>` 本身**，否则其中的控制菜单与朗读区也会对辅助技术隐身；DOM 沙箱效果不改变宿主元素的可访问名称、角色与焦点顺序（第 5 章保证零属性写入）。
2. **键盘可达的控制菜单**：右键 / 长按菜单为 `role="menu"` + `role="menuitem"`，打开时焦点移入、方向键遍历、`Esc` 关闭并把焦点还给打开前的元素；SDK 提供可选全局快捷键（`PawgeOptions.hotkeys`，默认关闭）用于隐藏 / 召回宠物与打开菜单；快捷键只在焦点不在可编辑区时生效。宠物本身可经菜单项“抚摸 / 叫过来 / 让它睡觉”完成全部核心互动，键盘用户不缺任何能力。
3. **气泡文本**：气泡默认不朗读；站长可通过 `PawgeDirector.say(..., { announce: true })` 经 Shadow 内 `aria-live="polite"` 区域播报引导语。

---

## 4. 现代复杂网页空间感知域（`@pawge/perception`）

### 4.1 只读、读写分离、8ms 预算与智能出生选址支持

1. 绝对只读：零 DOM 写操作；严禁读取任何表单控件 `.value` 与可编辑区内容；宿主文本**不进入快照**——仅当技能需要时由 DOM 沙箱按单字 `Range` 即时读取用于绘制代理（第 5.3 节），用后即弃，永不存储、永不外发；跳过 `<pawge-stage-host>` 与 `[data-pawge-ignore]` 子树。
2. 空闲只读批处理与读写分离：在空闲回调（`requestIdleCallback`；不支持的引擎以“下一帧 rAF 之后的 `setTimeout(0)`”模拟，同样受 8ms 预算约束）中合并读取 `getBoundingClientRect` 与 `getComputedStyle`，最多扫描 `600` 候选节点，耗时 `>= 8ms` 即截断。Pawge 自身从不写入影响布局的属性（第 5 章的效果只作用于合成层属性），因此读取不会因 Pawge 而触发额外回流；若宿主自身已使布局失效，首次读取会冲刷一次布局，这部分耗时计入 8ms 预算并据此截断。
3. **右下/左下悬浮挂件识别（防出生撞车）**：识别紧贴视口底角的 `fixed` 小型悬浮球/客服气泡（如 Intercom/Crisp/回到顶部按钮，面积 `< 12%` 视口）归入 `avoidZones`（`reason: 'floatingWidget'`），供 `LocomotionAdapter.spawn()` 自动避开，绝不出生在网站客服按钮头上。
4. **敏感分级（只看结构，不读内容）**：`sensitiveInput` 判定为 `input[type=password]`、`autocomplete` 取 `cc-*` / `one-time-code` / `current-password` / `new-password`、`inputmode="numeric"` 且位于 `form` 内带支付或验证语义的 `name` / `id`（如 `card`、`cvc`、`otp`、`pin`）、`[data-pawge-sensitive]` 及其后代；其余 `input` / `textarea` / `select` / `[contenteditable]` / 富文本编辑器根节点归 `input`；当前获得焦点或正被指针按住的交互元素（链接、按钮、`summary`、`[tabindex]`）在交互期间归 `activeControl`。`isTyping` 只由“焦点位于可编辑区且 `1.5s` 内有 `keydown`”推出，从不读取按键值与输入内容。

### 4.2 五大复杂网页拓扑攻克机制

1. **嵌套局部滚动容器树（`ScrollContainerSnapshot` Tree）**：
   - 识别页面内所有 `overflow: auto | scroll` 可滚容器，分配 `EntityId`，记录其父级滚动容器 `parentId`（顶层 `window` 记为 `null`）与视口可见裁剪框 `clipRect`；每个平台与遮挡体标记直接所属的 `scrollParentId`。
   - `document` 捕获阶段 `{ capture: true, passive: true }` 监听 `scroll`：当任一滚动源 `S`（含 `window` 或任意子容器）发生位移 `(dx, dy)` 时，沿 `parentId` 滚动树**自顶向下级联更新 `S` 的所有子滚动容器 `clipRect` 以及子树内全部非 `fixed` 平台与遮挡体坐标**，并逐层与祖先 `clipRect` 求交更新 `walkableSegments`——无论用户滚外层主页面还是滚内层局部面板，卡片滚入遮罩后外露段均实时归零，零悬空穿帮。
2. **`position: sticky` 临界态精确跟踪**：记录 `sticky` 节点的 `top/bottom` 吸附阈值与父容器边界，在每帧滚动增量补偿中精确切换“随父容器平移”与“触顶静止吸附”两种几何状态。
3. **Open Shadow DOM 递归穿透**：遇到带 `el.shadowRoot` 的自定义 Web Components 时继承当前 `clipRectStack` 深入扫描，完整感知组件内部卡片与输入禁区。Closed Shadow Root 无法读取，宿主元素整体视为一个不透明盒子：可作平台与遮挡体，但不作任何 DOM 效果目标；若它是表单关联自定义元素（`static formAssociated`）或带 `role="textbox"` 等输入语义，整体按 `input` 回避。
4. **活跃音视频媒体探测（`activeMediaPlaying`）**：扫描页面是否存在 `!el.paused && !el.muted && el.currentTime > 0` 的 `<video>` / `<audio>`，一方面将可见视频核心区列入 `avoidZones`，另一方面输出 `signals.activeMediaPlaying = true` 通知 `@pawge/audio` 自动静音避让。
5. **SPA 无刷新路由变更探测**：结合历史记录的变化（有 Navigation API 时用 `currententrychange`，没有时用 `popstate` / `hashchange`）与主landmark容器大面积节点更替识别切页；跳到页内另一处、边滚边改写地址（`replaceState`）的还是同一页，一次换页只算一次，输出仅驻留内存的瞬态路由代数 `routeEpoch: number`（**严禁暴露或持久化含敏感路径/Token 的 URL 字符串**），触发高优重扫与新页好奇心激励。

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
    readonly materialSource: 'inferred' | 'declared' | 'fallback'; // declared 来自 data-pawge-material；fallback 为推断不出时的保守 paper（第 5.7 节）
    readonly surfaceColor: readonly [number, number, number, number]; // [R, G, B, A]
    readonly borderRadius: number;
    readonly climbLeft: boolean;
    readonly climbRight: boolean;
    readonly isFixed: boolean;
    readonly perch: 'preferred' | 'normal' | 'never'; // 来自 data-pawge-perch
    readonly effectOffset: { readonly dx: number; readonly dy: number; readonly rotRad: number } | null; // 本平台正承受的 T1 效果位移（第 4.4 节）
    readonly hostCue: string | null;  // 来自 data-pawge-cue
    readonly domCapabilities: {
      readonly canComposite: boolean;            // T1：可见、非禁区、子树无 fixed / sticky 后代（变换会改变它们的定位基准）、面积 <= 35% 视口
      readonly canClip: boolean;                 // T1 clip-path：宿主自身无 clip-path
      readonly canLiftGlyph: boolean;            // T2 文字：见第 5.3 节适用条件
      readonly liftRegion: 'paint' | 'clone' | null; // T2 整块：可复绘 / 可内联克隆 / 不可
      readonly magnify?: boolean | undefined;    // liftRegion 为 null 时：放大镜（原物不动，keepOrigin）照样能把里面的字放大重画
    };
    readonly topLine?: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } | undefined; // 只在 ledges 里：看得见的上沿不是 rect 的上边（歪着放的卡片、画在字后面的底色块），从左头到右头一条线，视口坐标
    readonly covered?: ReadonlyArray<{ readonly x0: number; readonly x1: number; readonly by: Rect2D }> | undefined; // 上沿这会儿让菜单、弹窗、提示盖住的几截：台面还在底下，站在那儿的不算踩空，看一眼再让开
  }>;
  /** 看得见上沿、宠物自己却不会去站的东西：输入框、视频、几十像素的小按钮、页头下沿、留白区……只有访客亲手放上去才站得住；闲逛、寻路、技能都不看它。形状同 platforms；歪着放的卡片、照片，上沿是哪条线看 `topLine`，站在 x 处就按那儿的高低算 */
  readonly ledges?: PageSnapshot['platforms'];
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
    readonly hasSelection: boolean; // 页面存在非折叠选区（只判断有无，从不读取选中内容）
    readonly appLike: boolean;      // 应用型页面（第 4.4 节）
    readonly msSinceScroll: number;
    /** 焦点所在的回避区（reason 为 sensitiveInput 或 input），供安全裁决判定 avertGaze / yieldInput（第 7.2 节）；只比对元素身份，从不读取输入内容 */
    readonly focusedAvoidZoneId: EntityId | null;
  };
}

/** 微内核注入给 @pawge/perception 的极窄单向句柄登记器 */
export interface ElementRegistrar {
  register(el: Element): EntityId;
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
```

### 4.4 快照失效与增量更新策略

快照绝不靠定时全量轮询保持新鲜，而由五类信号驱动的**脏区队列**增量维护，空闲时间片消费：

| 信号源 | 监听方式 | 处理 |
| --- | --- | --- |
| 滚动 | `document` 捕获阶段 `scroll`（passive） | 沿滚动容器树 O(k) 平移子树坐标（4.2 节），不重扫 |
| 尺寸变化 | `ResizeObserver` 观察已登记平台与滚动容器 | 仅重测该实体几何与 `walkableSegments` |
| 结构 / 样式变化 | `MutationObserver`（`subtree` + `childList` + `attributes` 过滤 `class` / `style` / `hidden` / `open` / `aria-modal`），回调只记录脏子树根 | 空闲时重扫脏子树；`sweepDisconnected()` 清理已移除实体 |
| 可见性 | `IntersectionObserver`（`rootMargin: 50%`）维护“视口附近候选集” | 远离视口的元素退出扫描与快照，回到附近时补测 |
| 全局事件 | `document.fonts` 加载完成、宿主 `transitionend` / `animationend`、SPA 路由变更 | 字体与过渡结束触发局部重测；`routeEpoch` 自增触发高优全量重扫 |

所有观察器回调只做 O(1) 标记，不读布局；读取统一在空闲批处理中完成。

**变更风暴降级**：在线文档、表格、行情页等宿主可能每秒产生数万条 DOM 变更。当 `MutationObserver` 记录数连续 `2s` 超过每秒 `5000` 条时，感知层断开全文档子树观察，改为“只观察已登记实体 + 每 `2s` 一次空闲增量重扫”的粗粒度模式，风暴平息 `10s` 后恢复；切换记入诊断。

**应用型页面**：当页面主体是单屏应用而非文档（根滚动高度不超过视口 `1.1` 倍，且单个 `canvas` / 地图 / 编辑器容器占可见区 `> 60%`），或可用平台少于 `3` 个时，`signals.appLike = true`。如何处理取决于是谁装的宠物：
- **浏览器扩展**（访客自己的宠物进入别人的网站）：默认在应用型页面上**不出现**：宠物到了这一页，但是先藏起来，Popup 照实说“宠物先藏起来了”，用户点“让它在这个网站出来”就对这个站点放开。
- **站长 SDK**：站长在自己的页面上主动安装了宠物，判断应由站长做，因此默认照常出现；站长可用 `appPages` 选项改为 `'hide'`（不出现）或 `'edge'`（只在边缘栖息、低频活动）。

**自身效果不污染几何**：T1 合成效果会改变 `getBoundingClientRect()` 的结果（`transform` 计入包围盒）。感知层经内核注入的 `LeaseGeometryView`（第 4.3 节，不 import `dom-sandbox`）获知哪些实体正持有合成租约：这些实体在租约期间**冻结为签发租约前的布局几何**，不重测、不因此标脏；平台在快照中额外带 `effectOffset`（宠物所站平台被踩下沉时的实时位移），由 Locomotion 叠加，使宠物随按钮一起下沉而不会被判离台。租约释放后该实体补测一次。

### 4.5 声明式站点地标（`data-pawge-*`）

站长无需写代码即可调教宠物在本站的行为。感知层只读取以下属性，不认识的 `data-pawge-*` 一律忽略并在调试模式下告警：

| 属性 | 作用 |
| --- | --- |
| `data-pawge-perch="preferred" \| "never"` | 宠物偏爱栖息 / 永不站上该元素 |
| `data-pawge-cue="<cueId>"` | 给宠物的提示词，进快照的 `hostCue`（大脑 P2 处理），不认识的不理。`peek`：宠物一来就落在它上面时，先从上沿后面探出头来，再跳上来站好 |
| `data-pawge-sensitive` | 敏感区：触发 `avertGaze`，子树禁签任何租约 |
| `data-pawge-no-fx` | 允许站立与覆盖层效果，禁止 T1 / T2 作用于该子树 |
| `data-pawge-avoid` | 留白区：整块成为 `keepClear` 回避区，宠物自己不在此出生、停留或闲逛，子树不作平台，只进 `ledges`（访客亲手放上去还是站得住）；伸到视口底边时地面在它下面断开（大标题、工具栏、卡片网格） |
| `data-pawge-ignore` | 感知完全忽略该子树（不作平台、不作遮挡、不作目标） |
| `data-pawge-occluder="front"` | 强制作为常前遮挡体（自定义吸顶栏等未被自动识别时） |
| `data-pawge-material="<PlatformMaterial>"` | 覆盖自动推断的材质，用于让技能挑对反应（第 5.7 节） |
| `<meta name="pawge" content="off">` | 整站拒绝浏览器扩展注入宠物（SDK 不受影响，因为是站长自己装的） |


---

## 5. 事务化深度 DOM 交互沙箱域（`@pawge/dom-sandbox`）

### 5.1 设计原则：只改“看到的”，不改“存在的”

宠物与网页互动的全部魅力来自**视觉上**真的碰到了页面元素；而宿主网站的一切风险来自**结构上**被改动（节点增删、属性改写、事件派发、焦点与滚动被抢）。浏览器恰好提供了三个“只影响绘制、不进入 DOM 与框架对账”的层，Pawge 只在这三层里工作：

1. **自有覆盖层**：Shadow 舞台中的自适应画布（第 2.1 节）——宿主完全无感。
2. **动画合成层**：Web Animations API（WAAPI）施加的效果位于层叠的“动画来源”，**不写 `style` 属性、不触发宿主 CSS `transition`、`cancel()` 当帧即复原**；只用合成层属性（`transform` / `translate` / `rotate` / `scale` / `opacity` / `filter` / `clip-path`），不改变布局，兄弟元素纹丝不动、零回流。
3. **高亮绘制层**：CSS Custom Highlight API 只改变文字的绘制颜色，文本节点、选区与复制内容不受影响。

由此宿主 DOM 树、属性、框架虚拟 DOM、事件流、焦点、滚动位置、可访问性树**全程零改动**；React / Vue 任意时刻同步重渲染都不会与 Pawge 冲突，因为它们根本看不到 Pawge 的存在。

全书仅有以下三处明确列出的例外，均不进入框架对账、均可当帧撤销：
1. 文字租约期间向 `document`（及目标所在 Open Shadow Root）的 `adoptedStyleSheets` **追加**一张隐字表，并在 `CSS.highlights` 注册一个名为 `pawge-hidden` 的高亮（第 5.3 节）；
2. 用户按在宠物像素上的那一次指针序列被 Pawge 独占，不传给宠物身下的宿主元素（第 3.3 节）；
3. 选目标模式期间，舞台拦截层接住指针事件，宿主收不到（第 5.8 节）。

### 5.2 四级效果通道

| 等级 | 通道 | 技术 | 典型表现 | 适用条件（感知层预检，见 `domCapabilities`） |
| --- | --- | --- | --- | --- |
| **T0 覆盖层**（`overlay`） | 只画在自有画布上 | `fxUnder` / `fxOver` 层绘制，几何跟随平台实时裁剪 | 荧光划线、阅读盖章、脚印、像素蜕皮、聚光、长舌头、墨点 | 任何可见平台（始终可用，零风险） |
| **T1 合成效果**（`composite`） | 作用于宿主元素本体 | WAAPI 保持型效果：`new Animation(new KeyframeEffect(el, frame, { duration: 0, fill: 'forwards', composite }))`，每帧 `effect.setKeyframes()` 实时更新；`transform` 系属性用 `composite: 'add'` 叠加在宿主自身变换之上 | 按钮被踩下沉回弹、卡片被拽倾斜、标题被顶得晃动、卡角被折起（`clip-path` 裁去纸角 + `fxOver` 画出翻起的纸背）、放大镜（对原元素施加 `scale` + 圆形 `clip-path`，放大的是真实内容） | 元素可见、非禁区；`clip-path` 仅当宿主自身无 `clip-path`；宿主以 `!important` 锁定同一属性时自动降级（见 5.5） |
| **T2 代理体**（`proxy`） | 原物隐形留位 + 代理体移动 | 文字：Custom Highlight 隐去单字 + 画布按原字体绘制代理字块；整块：原元素以同一个整块租约内部的 WAAPI `opacity: 0` 隐形（占位不变、零回流，不另占合成租约）+ 代理体 | 把标题里的一个字抠出来颠球再磁吸归位、叼走一枚徽章再放回 | 文字：非可编辑、非禁区；整块：子树小而“可复绘”（5.3 节） |
| **禁区**（永不） | — | — | 修改表单值、派发合成事件（点击 / 聚焦 / 提交）、导航、改变宿主滚动位置、增删或移动宿主节点、改写属性与内联样式 | 一律拒绝，无例外 |

**降级阶梯**：技能声明 `maxTier`，运行时按 `allowedTier`（策略 × 减动效 × 目标能力 × 安全裁决）逐级降到 `proxy → composite → overlay → 纯姿态表演`，每一级都有完整表现，绝不空转或报错。

### 5.3 代理体的两种生成方式

**文字代理（`liftGlyph`）**：

适用条件（感知层预检为 `canLiftGlyph`）：非可编辑、含可见文字、Highlight API 可用（或纯色背景回退）；横排书写（`writing-mode: horizontal-tb`）；不用 `background-clip: text`、`-webkit-text-stroke` 或渐变文字；目标字符所在文字不依赖字形连写（阿拉伯文、天城文等复杂文字及启用了连字的拉丁连写处一律不可抠，因为单独画出一个字会与原文形状不同）。

1. 只读 `TreeWalker` 定位目标字符，以 `Intl.Segmenter`（`granularity: 'grapheme'`）按字素切分，确保 emoji、组合附加符号与汉字都作为完整一“字”抠出；绘制时套用计算样式中的 `text-transform`，用**活动 `Range`**（非 `StaticRange`）选中单字，测出 `originRect` 与计算字体（`font` 简写、`letter-spacing`、`font-feature-settings`、颜色）。字符在内存中即时使用，永不存储、永不外发。
2. 共享单一 `Highlight` 实例 `CSS.highlights.set('pawge-hidden', shared)`；隐字规则 `::highlight(pawge-hidden) { color: transparent; -webkit-text-fill-color: transparent; text-shadow: none; text-decoration-color: transparent; }` 以内存 `CSSStyleSheet` 挂入 `document.adoptedStyleSheets`；若目标文字位于 Open Shadow DOM 内，同一张表按引用计数挂入该 `shadowRoot.adoptedStyleSheets`（`::highlight` 只在同一树作用域生效）。挂入方式只允许**追加**（`document.adoptedStyleSheets = [...current, sheet]`），绝不替换或重排宿主已有表；部分框架会整体重新赋值 `adoptedStyleSheets` 而把 Pawge 的表挤掉，因此每次签发文字租约前与每帧持有期间都检查表是否仍在，被移除则以 `host-override` 释放全部文字租约（字随即重新显示，视觉上只是字块提前归位），不与宿主争抢。最后一个租约释放时移除全部引用并 `shared.delete(range)`，不留任何强引用。
3. 代理字块由技能在 `fxOver` 层用相同字体 `fillText` 绘制并接受物理（颠球、旋转、磁吸），归位动画终点与 `originRect` 像素对齐后才释放隐字，视觉无缝。
4. 无 Highlight API 的旧内核：仅当目标背景为纯色时，在 `.pawge-sandbox-proxies` 层放置同色遮罩片（受滚动树裁剪）；否则该能力标记为不可用。

**整块代理（`liftRegion`）**，按优先级选择：
1. **画布复绘（`paint`）**：感知层判定为“简单盒”（纯色或线性渐变背景、边框、圆角、阴影、≤ 12 个后代且只含文字与内联 SVG 图标）时，直接读取计算样式在画布上复绘——零 DOM、CSP 最高级安全、可随物理任意变形。
2. **样式内联克隆（`clone`）**：子树 ≤ 40 节点且不含 `video` / `canvas` / `iframe` / `object` / 表单控件 / 自定义元素（标签名含连字符，克隆会在 Pawge 的 Shadow 内触发其构造逻辑）/ 引用外部符号的 SVG `<use>` 时，深克隆并：移除 `script` / `style` / `link` / `template` 节点，移除全部 `id` / `name` / `on*` / `href` / `src`（`<img>` 除外）/ `style` 属性（内联 SVG 按 `id` 引用的渐变、遮罩、裁切框等例外：引用到的那几个换成页面里没有的新名字，引用一起改；定义在这一块外面的抄一份放在旁边）；再把每个节点的视觉相关计算样式经 CSSOM `style.setProperty()` 写回克隆节点（克隆体位于 Shadow 层，页面 CSS 无法作用其中，因此必须内联；CSSOM 写入不受 CSP `style-src` 内联限制）；置 `inert` 与 `aria-hidden`；`<img>` 复用已加载的 `currentSrc`。克隆体放入 `.pawge-sandbox-proxies`，原元素绝不移动或重挂载。
3. 两者都不满足：该元素不提供整块代理，技能降级到 T1。
4. 放大镜要的是原物不动的像（`keepOrigin`），不受上面的节点数、面积和表单控件限制：横排文字就把看得见的字在画布上重画一份（按钮、插图处留空；块里滚过的，照眼前的位置画），感知层预检为 `magnify`。镜片底下一律先垫一层不透明的颜色，放大的字不和原来的字叠在一起：祖先的底色一层层说得准就照样叠一遍，说不准（图片、渐变、字后面另垫了一块）就换成镜片自己的玻璃，深色的字配纸色、浅色的字配墨色。

### 5.4 槽位权限隔离与完整契约

- 微内核持有根控制器 `DomSandboxController`，向每个槽位仅注入绑定 `slotId` 的受限门面 **`SlotDomSandbox`**：宠物只能创建与回滚自身租约。
- 同一 `EntityId` 同一时刻**互斥租约**（不同槽位、不同通道一律互斥），避免多宠并发改写同一元素。
- **效果会话与打扰配额**：一次技能对宿主元素的全部作用必须在一个 `DomFxSession` 内完成（会话内至多 `4` 个租约，例如“踩下按钮 + 抠走其上一个字”）。`DomSandboxController` 是全页唯一能看到所有槽位租约的地方，因此打扰配额在这里统一执行：全页同一时刻至多 `1` 个打开的会话；自主会话（`origin: 'auto'`）每 `60s` 滑动窗口至多 `4` 个；用户点播会话不计入每分钟上限，但仍须等待当前会话结束。纯 T0 覆盖层技能不打开会话、不占配额。

```ts
export type DomEffectsPolicy = 'full' | 'composite-only' | 'overlay-only' | 'off';
export type RollbackReason =
  | 'completed' | 'ttl-expired' | 'user-preempt' | 'host-mutation' | 'host-cancel' | 'host-override'
  | 'modal' | 'hidden' | 'skill-aborted' | 'policy-change' | 'fault-circuit' | 'unmount';

/** 合成层白名单属性（均不影响布局） */
export interface CompositeStyle {
  readonly transform?: string | undefined;
  readonly translate?: string | undefined;
  readonly rotate?: string | undefined;
  readonly scale?: string | undefined;
  readonly opacity?: number | undefined;
  readonly filter?: string | undefined;
  readonly clipPath?: string | undefined;
  readonly transformOrigin?: string | undefined;
}

export interface EffectLease {
  readonly id: string;
  readonly targetId: EntityId;
  readonly tier: 'composite' | 'proxy';
  readonly active: boolean;
  release(): void;
  onRevoked(cb: (reason: RollbackReason) => void): () => void;
}

export interface CompositeLease extends EffectLease {
  /** 保持型实时效果：每帧可调用，内部 effect.setKeyframes() */
  set(style: CompositeStyle): void;
  /** 一次性关键帧动画（WAAPI 原生插值），结束后回到保持值 */
  play(keyframes: ReadonlyArray<CompositeStyle & { readonly offset?: number | undefined; readonly easing?: string | undefined }>, opts: { readonly durationMs: number; readonly easing?: string | undefined }): Promise<void>;
}

export interface GlyphLease extends EffectLease {
  readonly char: string;
  readonly typography: {
    readonly font: string;
    readonly color: string;
    readonly fontSizePx: number;
    readonly letterSpacing: string;
  };
  getCurrentOriginRect(): Rect2D | null; // 随滚动 / 尺寸变化实时更新
  /** 在 fxOver 层按原字体绘制代理字块 */
  drawProxy(ctx: CanvasRenderingContext2D, cx: number, cy: number, rotationRad: number, scale: number): void;
}

export interface RegionLease extends EffectLease {
  readonly strategy: 'paint' | 'clone';
  getCurrentOriginRect(): Rect2D | null;
  /** paint：在 fxOver 层复绘；clone：更新 Shadow 克隆体的变换。两者统一以视口坐标中心、旋转与缩放驱动 */
  moveProxy(cx: number, cy: number, rotationRad: number, scale: number, ctx?: CanvasRenderingContext2D): void;
}

export type FxSessionDenial = 'quota' | 'busy' | 'policy' | 'safety';

export interface DomFxSession {
  readonly origin: 'auto' | 'user';
  canLease(targetId: EntityId, kind: 'composite' | 'clip' | 'glyph' | 'region'): boolean;
  composite(targetId: EntityId, opts: { readonly maxDurationMs: number }): CompositeLease | null;
  liftGlyph(targetId: EntityId, opts?: { readonly prefer?: 'start' | 'end' | 'nearPoint' | undefined; readonly x?: number | undefined; readonly y?: number | undefined; readonly maxDurationMs?: number | undefined }): GlyphLease | null;
  liftRegion(targetId: EntityId, opts: { readonly maxDurationMs: number }): RegionLease | null;
  /** 释放会话内全部租约并归还配额；signal 中止时自动调用 */
  close(): void;
}

export interface SlotDomSandbox {
  readonly policy: DomEffectsPolicy;
  /** 打开效果会话；被拒时给出原因与建议重试时间（用户点播据此排队并提示“稍等”） */
  openSession(opts: { readonly origin: 'auto' | 'user'; readonly signal: AbortSignal }):
    | { readonly ok: true; readonly session: DomFxSession }
    | { readonly ok: false; readonly reason: FxSessionDenial; readonly retryAfterMs: number | null };
  /** 不打开会话的只读预检：当前是否有可能打开（供技能就绪表与菜单置灰使用） */
  sessionAvailable(origin: 'auto' | 'user'): boolean;
  rollbackMine(reason?: RollbackReason): void;
}

export interface DomSandboxController {
  readonly activeLeaseCount: number;
  /** 供 core 转接给感知层的 LeaseGeometryView 数据源（第 4.3 - 4.4 节） */
  readonly geometry: LeaseGeometryView;
  createSlotView(slotId: string): SlotDomSandbox;
  setPolicy(policy: DomEffectsPolicy): void;
  preemptAtPoint(x: number, y: number): boolean;
  rollbackSlot(slotId: string, reason?: RollbackReason): void;
  /** 按槽位收紧（第 7.2 节）：restricted 为 true 时立即以 reason 释放该槽位全部租约，并以 'safety' 拒绝其新会话，直到解除 */
  restrictSlot(slotId: string, restricted: boolean, reason: RollbackReason): void;
  rollbackAll(reason?: RollbackReason): void;
  dispose(): void;
}
```

### 5.5 冲突检测、抢占与零残留回滚

1. **禁碰名单**：`<input>`、`<textarea>`、`<select>`、`[contenteditable]`、富文本 / 代码编辑器、表单敏感区、`[data-pawge-sensitive]`、`[data-pawge-ignore]`、`[data-pawge-no-fx]`、`<iframe>`、`<video>`、`<audio>`、`<canvas>`、原生顶层 `<dialog>` 内元素一律拒绝签发租约。
2. **用户优先**：`window` 捕获阶段监听 `pointerdown` / `keydown` / `focusin` / `selectionchange` / `copy` / `wheel`，凡触及租约元素或其祖先，当帧同步 `cancel()` 全部相关效果并原样放行事件。原物没藏也没动的租约（`keepOrigin`，放大镜）不碍访客的事，滚动、点按、敲键不用让；选中或复制里面的字才让。
3. **宿主改动即让位**：对每个租约元素挂 `MutationObserver`（属性、子节点、字符数据）——宿主一旦改动该元素（框架重渲染、文案更新），立即以 `host-mutation` 释放；文字租约的活动 `Range` 失效或折叠时同样释放，绝不隐错字。`keepOrigin` 的租约当帧照新的内容重做一份，变得不许碰、抄不了了才释放。
4. **宿主覆盖检测**：合成租约生效后的首帧读取一次目标属性计算值；若宿主以 `!important` 锁定同一属性导致效果不生效，以 `host-override` 释放并让技能降级；宿主或第三方脚本 `cancel()` 了 Pawge 的动画（`animation.oncancel`）则以 `host-cancel` 释放。
5. **环境变化**：原生顶层弹窗、自定义模态、页面隐藏、元素离开视口、`domEffects` 策略降级、`prefers-reduced-motion` 开启时，按对应原因即时释放或降级。
6. **时限**：每个租约强制 `maxDurationMs`（默认 `6s`，上限 `25s`），技能 `AbortSignal` 中止、熔断跳闸、`unmount`、`pagehide` 兜底全清。
7. **光敏安全**：任何效果（含覆盖层粒子与 T1 `opacity` / `filter`）每秒亮度大幅翻转不超过 `3` 次，大面积（`> 25%` 视口）闪烁一律禁止；`kit-skills` 在提交关键帧前做频率校验，超限的关键帧被平滑处理。
8. **复原自检（调试与测试模式）**：释放后断言目标 `getAnimations()` 中不再含 Pawge 动画、`adoptedStyleSheets` 与共享 `Highlight` 已回到无 Pawge 引用状态、宿主属性快照未被触碰。

### 5.6 技能编排：动作与效果同帧咬合

最好的网页互动不是“播一段特效”，而是**宠物身体的动作在确切的那一帧真的作用到元素上**：

1. **选目标**：`scoreSuitability` 综合平台语义与材质（按 5.7 节材质反应表过滤可用动词）、`domCapabilities`、距离与防重复记忆打分。
2. **五阶段协程**：`approach`（走位 / 攀爬到位）→ `windup`（蓄力姿态）→ 接触（`waitForMarker('footDown' | 'handHit' | 'tongueReach')`，效果在该帧开始）→ `sustain`（效果参数实时由宠物物理驱动：落地速度决定按钮下沉深度，拖拽距离决定卡角翻起角度）→ `resolve`（弹性回位，与宠物收势同步）。
3. **反作用力回馈宠物**：宿主元素的回弹反过来驱动宠物（被按钮弹起、被翻回的纸角轻拍），由 `locomotion.hop()` 与 `puppet.triggerImpulse()` 完成，形成双向物理感。
4. **任意时刻可打断**：用户一碰即同帧让位（5.5 第 2 条），宠物播放“被打断”的小表情收势，绝不留半截效果。

### 5.7 材质反应表：作者做编排，不发明物理

同一种互动在所有宠物身上必须遵守同一套“物理”：踩纸卡是软的、按按钮会回弹、玻璃只会被轻敲出高光。站长与访客因此能形成稳定预期，宿主安全红线也只需在引擎里守一次。为此把技能拆成两层：

- **引擎层（宠物不可改）**：材质由感知层只读推断并写入快照（`PageSnapshot.platforms[].material`，第 4.3 节）；互动动词、材质反应表、弹性参数、降级分支与安全校验由 `kit-skills` 内置。
- **宠物层（技能作者）**：选择用哪个动词、对哪类目标、配什么姿态序列、台词与音效，以及在 `approach / windup / sustain / resolve` 各阶段的节奏。新动词只能向引擎提议加入，所有宠物共享，不存在某只宠物私有的物理。

```ts
/** 互动动词：技能对页面元素能做的全部事情 */
export type InteractionVerb =
  | 'press'  // 踩 / 按：沿法线下沉后回弹（T1 translate + scale）
  | 'tilt'   // 拽 / 推：绕接触点倾斜后回摆（T1 rotate）
  | 'bump'   // 顶 / 撞：短促晃动（T1 translate 关键帧）
  | 'fold'   // 折角：clip-path 裁角 + fxOver 纸背（T1 + T0）
  | 'pluck'  // 抠字：单字代理颠球后归位（T2 文字）
  | 'lift'   // 叼走：整块代理搬运后归位（T2 整块）
  | 'lens'   // 放大镜：原物不动，镜片里画它放大的像（T2 整块代理 keepOrigin；读不了整块时只有镜框）
  | 'mark';  // 印记：划线、盖章、脚印、蜕皮（T0）

export interface MaterialResponse {
  readonly material: PlatformMaterial;
  readonly verbs: ReadonlyArray<InteractionVerb>;   // 该材质允许的动词，不在表内的动词对其直接降级到 mark 或纯姿态表演
  readonly spring: { readonly stiffness: number; readonly damping: number; readonly maxDisplacePx: number; readonly maxTiltRad: number };
  readonly sound: SynthSoundPreset;
  readonly decal: 'ink' | 'stamp' | 'scuff' | 'shine' | 'footprint';
}
```

| 材质 | 推断依据（只读结构与计算样式） | 允许的动词 | 手感 | 音色 / 印记 |
| --- | --- | --- | --- | --- |
| `paper` | 卡片、段落容器、引用块；不透明浅色或中性背景 | `press` `tilt` `bump` `fold` `pluck` `lift` `lens` `mark` | 软、阻尼大，下沉 `<= 6px`，倾斜 `<= 8°` | `rustle` / `ink` `stamp` |
| `control` | `button`、`[role=button]`、`summary`、按钮样式链接 | `press` `tilt` `bump` `lift` `mark` | 硬、回弹快，下沉 `<= 4px`，倾斜 `<= 5°` | `pop` / `footprint` |
| `code` | `pre`、`code`、等宽字体为主的块 | `bump` `lens` `mark` | 很硬，只做 `<= 2px` 晃动，绝不抠字（代码中字符错位会误导读者） | `step` / `scuff` |
| `glass` | 半透明背景、`backdrop-filter`、高亮渐变面板 | `bump` `mark` | 不形变，只在 `fxOver` 画一道流光 | `chirp` / `shine` |
| `media` | `img`、`svg`、`picture`、背景图块（`video` 永远是禁区） | `tilt` `bump` `lift` `lens` `mark` | 中等，倾斜 `<= 4°`，`lift` 仅限面积 `< 4%` 视口的小图标与徽章 | `pop` / `scuff` |
| `ground` | 视口底边、页脚、无更低平台时的地面 | `mark` | 不形变 | `step` / `footprint` |

规则：

1. **语义决定能抠什么**：`pluck` 只对 `semantic` 为 `heading` 或 `text` 且材质为 `paper` 的平台开放；`code` 永不抠字。
2. **站长可纠正**：推断置信度低或站长不满意时，用 `data-pawge-material` 覆盖（第 4.5 节）。推断不出的元素记为 `material: 'paper'`、`materialSource: 'fallback'`，只开放 `bump` 与 `mark` 两个动词。
3. **动作驱动强度**：表中弹性参数是上限；实际位移由宠物物理驱动（落地速度、拖拽距离、体重系数 `heightPx / 72`），同一按钮被小宠物踩和被大宠物踩深浅不同。
4. **锚定平台规则**：宠物站在、正在攀爬或正要跳往的平台，作用于宿主元素的动词只允许 `press` 与 `bump`（宠物随之一起下沉，见第 4.4 节 `effectOffset`）；`mark` 只画在覆盖层、不动元素，因此不受限（脚印、蜕皮、拟态都发生在脚下平台）；其余动词需要宠物先离开该平台。平台正承受效果时，大脑不得把它选为新的跳跃或攀爬目标。

### 5.8 技能与用户的交互：何时放、谁来选、怎么反馈

技能既是宠物自主生活的一部分，也是用户可以主动“点播”的玩法。两条路径共享同一个技能实现与全部安全约束。

```ts
export type SkillFrequency = 'off' | 'rare' | 'normal' | 'lively';
```

**一、自主施放（默认路径）**

1. 由大脑 `performSignatureSkill` 意图（第 8.4 节）在效用分胜出时发起；`SkillFrequency` 决定单宠两次自主技能的最短间隔：`off`（从不）/ `rare`（`420s`）/ `normal`（`150s`，默认）/ `lively`（`45s`），并在此基础上叠加各技能自身 `cooldownSec`。由触发型意图发起、回应访客的技能（适合度 ≥ 0.8：指针停在旁边、读完一节、离开又回来，就绪表里的 `answers`）另算一份间隔：`rare` `180s` / `normal` `60s` / `lively` `20s`，离它上一次自己耍的把戏至少 `12s`。起了意却没走到就收场的不占间隔。
2. **页面级打扰配额**（由 `DomSandboxController` 以效果会话统一执行，跨全部宠物，第 5.4 节）：同一时刻至多 `1` 个技能在作用宿主元素；自主技能每分钟至多 `4` 次作用宿主元素；T0 覆盖层技能不占配额。
3. **静默时机**：以下任一成立时不发起自主技能（用户点播不受此限）：`signals.isTyping`、`signals.msSinceScroll < 800`、`signals.hasSelection`、指针距目标 `< 120px`（用户可能正要点它）、目标与 `reason: 'video'` 的回避区相交、安全裁决非 `normal`。
4. **就绪表**：`SkillRunner` 每次大脑步进前把以上条件、技能冷却与 `sessionAvailable('auto')` 汇总为 `SkillReadiness[]` 交给大脑（第 2.2 节），大脑只在 `ready` 的技能中挑选，因此任何大脑实现都不会突破频率与配额。

**二、用户点播（菜单 / 技能盘）**

1. **入口**：右键或长按宠物打开菜单，“技能”分组即技能盘：列出 `trigger` 为 `user` / `both` 的技能，显示图标、名称、冷却进度；当前 `domEffects` 策略或安全裁决使该技能只能降级时标注“简化表现”，完全不可用时置灰并给出原因。双击清醒的宠物等同于点播它的招牌技能（`signature: true`）；双击熟睡的宠物只唤醒它。
2. **目标选择**：`userTargeting: false` 的技能由宠物自动挑最合适目标（按 5.6 节打分）。`userTargeting: true` 的技能进入**选目标模式**：
   - 舞台的 `.pawge-target-layer` 临时置 `pointer-events: auto` 覆盖视口，宿主在此期间收不到任何指针事件，因此用户的选择点击绝不会误触页面上的链接或按钮；
   - 指针悬停时在覆盖层画出可选目标的高亮框（按材质反应表过滤，不可选的元素显示禁止光标与一句原因），宠物同时转头看向当前高亮目标；
   - 画面里一个能选的都没有（有的话也都在窗口上面、下面）时不进入选目标模式，宠物直接说“这里没有合适的目标”；不替访客滚动网页；
   - 单击确定目标；`Esc`、右键、点击宠物本身或 `8s` 无操作即取消，拦截层立即撤销（期间仅 `Esc` 一个按键被 Pawge 截获）；
   - **键盘选目标**不走拦截层（它对辅助技术隐藏），而在浮层菜单里展开一个可访问的候选列表（`role="listbox"`）：每个候选以“序号 + 语义 + 材质”命名（如“目标 3 / 12：标题，纸”，从不读取页面文字），方向键切换时覆盖层同步高亮对应元素，`Enter` 确认、`Esc` 返回。
3. **调用链**：菜单中点选技能 → `core` 调用 `pet.getTargetCandidates(skillId)`（需要选目标时）→ `StageController.pickTarget()` → 以 `onDirectorCommand({ type: 'castSkill', targetId, origin: 'user' })` 交回宠物执行。菜单的冷却与置灰来自 `pet.getSkillStates()`。`core` 与 `stage` 都不理解技能内部，宠物也不接触菜单 DOM。
4. **点播优先**：用户点播不受 `SkillFrequency` 与静默时机限制，但仍受冷却、打扰配额（超额时排队等待并在气泡里提示“稍等”）、安全裁决与禁区约束。

**三、反馈与可发现性**

**首次见面引导**：某只宠物在一个存储作用域内第一次出现时，出生落地后用一个气泡提示一次“右键点我，看看我会什么”（触屏“长按我，看看我会什么”），并在菜单的“技能”项上显示一次小红点；之后不再提示（状态存于该宠物记忆）。引导由 `core` 统一负责（文案在底座词典，落地以 `emitState` 的 `stance: 'grounded'` 判定，状态存于该宠物作用域内的保留键 `pawge:onboarding`），对任何 `PetModule` 都生效，宠物无需实现。 词典里既有 `line.hello.first` 又有 `line.hint.first` 的宠物自己来：落地站稳先问好，隔几秒再说自己的那句提示，一页仍只提示一次；过了 20 秒它还没说，才由 `core` 补上。问好是一来就问的（头一回来、隔了几小时再来都一样）：落地、露着脸 8 秒还没机会开口就不问了，头顶一直放不下话的在这之前站着挥挥手；不从已经坐下的地方站起来补一句。

1. 起手时宠物头顶可以短暂显示技能名气泡（默认不显示，可在菜单打开）；技能结束发出 `skill` 事件（第 7.4 节）。
2. 无合适目标、租约被拒或中途让位时，宠物做“摊手 / 歪头”小表演并用一句台词说明（“这里没有能折的纸角”），绝不静默失败：访客点播后的这句回话不是可省的闲话，头顶放不下或全是字时，放到身子旁边或脚下。它自己起意没演成的不出声。
3. 用户在技能进行中点击、选字或聚焦目标时，效果当帧让位（5.5 节），宠物播放 `interrupted` 姿态收势。

**四、站长与用户的控制面**

| 控制 | 站长（SDK） | 访客（菜单 / 扩展 Popup） |
| --- | --- | --- |
| 效果深度 | `domEffects: 'full' \| 'composite-only' \| 'overlay-only' \| 'off'` | 只能在站长允许的范围内再调低 |
| 自主频率 | `skillFrequency` 默认值 | 菜单“活跃度”覆盖（存本地） |
| 局部禁用 | `data-pawge-no-fx` / `data-pawge-ignore` | 扩展 Popup 按站点关闭 |
| 编排 | `PawgeDirector.castSkill()` / `emitCue()` | 技能盘点播 |

### 5.9 旗舰宠物技能清单

> 下表里两只旗舰宠物的技能是第一版，现在的技能见 [`ART_DIRECTION.md`](ART_DIRECTION.md) 第 4、5 节。

| 宠物 | 技能 | 动词 | 目标 | 最高等级 | 触发 |
| --- | --- | --- | --- | --- | --- |
| `bookmark` 书签精灵 | 踩键回弹 | `press` | `control` | T1 | both |
| | 折个书签角 | `fold` | `paper` 卡片右上角 | T1 + T0 | both（选目标） |
| | 抠字颠球 | `pluck` | `heading` | T2 | both（选目标） |
| | 荧光划线 | `mark` | `text` 段落行 | T0 | auto |
| | 读完盖章（招牌） | `mark` | `heading` / 段落末尾 | T0 | both |
| | 放大镜 | `lens` | `text` / `code` | T1 | user（选目标） |
| `chameleon` 像素变色龙 | 拟态变色（招牌） | 调色板覆盖（不触碰宿主） | 所站平台 `surfaceColor` | T0 | both |
| | 吐舌拽按钮 | `tilt` | `control` | T1 | both（选目标） |
| | 舌卷一个字 | `pluck` | `heading` | T2 | both（选目标） |
| | 叼走小徽章 | `lift` | 小 `media` / `control` | T2 | user（选目标） |
| | 跳踩卡片 | `press` | `paper` | T1 | auto |
| | 蜕皮 | `mark` | 所站平台 | T0 | auto |
| `dummy-box` 灰盒 | 每个动词一个最小技能 | 全部 | 全部材质 | 各自上限 | both |

技能 id、名称与起手喊名见第 2.5.3 节。每个技能都实现完整降级链（5.2 节），`domEffects: 'off'` 时仍以姿态与 T0 覆盖层完成一段完整表演。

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
  changedElsewhere?(): Promise<boolean>; // 盘上的记忆在本页上回读写以后变过吗；没有这一项就当没变
  getItem<T>(key: string): Promise<T | null>;
  setItem<T>(key: string, value: T): Promise<void>;
  clear(): Promise<void>;
  exportBundle(): Promise<string>;
  importBundle(json: string): Promise<boolean>;
}

/** 物理存储后端：storage 包内置 IndexedDB / localStorage / 内存三种，扩展注入 chrome.storage.local 后端 */
export interface StorageBackend {
  readonly kind: 'indexeddb' | 'localstorage' | 'memory' | 'extension';
  get(key: string): Promise<StorageEnvelope | null>;
  /** 带修订号的比较写入：expectedRevision 为 null 表示“仅当键不存在时写入”；与现存修订号不匹配时返回 false，调用方重读合并后再写 */
  put(key: string, envelope: StorageEnvelope, expectedRevision: number | null): Promise<boolean>;
  delete(key: string): Promise<void>;
  keys(prefix: string): Promise<ReadonlyArray<string>>;
}
```

1. **作用域**：SDK 模式下记忆存放在宿主站点源下（键前缀 `pawge:v1:<petId>:`），因此同一只宠物在不同站点各有一份独立记忆，这是浏览器同源隔离的必然结果，也是隐私上更安全的默认（同一源下的多个站点，如同一 GitHub Pages 用户域下的不同项目，会共享这份记忆，站长可用 `storageNamespace` 选项区分）；扩展模式统一存放在 `chrome.storage.local`，宠物跨站共享同一份记忆。
2. **后端选择**：`storage: 'auto'` 依次尝试 IndexedDB → localStorage → 内存，降级时发 `ERR_STORAGE_FALLBACK`（`recoverable: true`）；内存后端在页面关闭后遗忘一切，宠物照常生活。
3. **多标签写入**：`roaming` 模式下只有持有漫游主权（`isPrimaryActive`）的标签页写记忆，其余标签页只读；`independent` 模式下各标签页都会写。写入一律经 `put(..., expectedRevision)` 比较写入，冲突时重读、合并（数值取较新、计数取较大）后重试，绝不互相覆盖。
4. **导入即不可信输入**：`importBundle` / `importMemory` 的 JSON 一律当作外部数据处理：整包上限 `256 KB`、对象嵌套至多 `8` 层、只接受与信封结构一致的数值 / 布尔 / 枚举字符串字段（字符串单个上限 `64` 字符），`petId` 必须与目标宠物一致，`schemaVersion` 高于当前宠物时拒绝；不合规时整包拒收、原记忆保持不变，并发 `ERR_MEMORY_IMPORT_INVALID`。合规后先经 `migrateMemory` 升级，再以新修订号原子写入。
5. **落盘节奏**：空闲时间片节流写入（至多每 `15s` 一次），`pagehide` / `visibilitychange: hidden` / 热切换 / 卸载 / 交出漫游主权时立即 `onFlush`，几只宠物同时存、互不等待。访客点过、摸过、拎过它，停手 `2s` 后就存一次：离开网页时只来得及走一趟存储，没有别处写过的话，`writeState` 这一趟就写完。
6. **停着的标签页重读**：主权回到本页时，内核先问一句 `changedElsewhere()`，变过的（别的标签页养过它，清零、导入过）经 `onMemoryChanged` 重读，再让宠物上场、接交接包（包里的实时内驱比盘上的新，后接）；最多等 `400ms`。不重读的话，本页下一次落盘会拿停下时的旧记忆盖掉较新的。

### 6.2 双后端跨窗口/跨站点灵魂漫游（`PresenceAdapter`）

为彻底解决“同源多标签页”与“MV3 扩展跨不同域名标签页”两套浏览器隔离模型的漫游问题，抽象统一的 `PresenceAdapter` 契约并提供两套原生后端：

```ts
export interface RoamingSlotHandoff {
  readonly petId: string;
  readonly enterEdge: 'left' | 'right';
  readonly yRatio: number; // [0.1, 0.95] 保持跨窗口进出高度视觉连续
  readonly vxSign: -1 | 1;
  readonly liveDrives?: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number } | undefined;
  readonly expression?: string | undefined;
  readonly annoyance?: number | undefined; // 走的时候还没消的气（0–100）：换一页也还绷着脸
}

export interface RoamingHandoffBundle {
  readonly emittedAt: number;
  readonly slots: ReadonlyArray<RoamingSlotHandoff>; // 原生支持单宠与同屏多宠小队整编跨窗口漫游
}

export interface PresenceAdapter {
  readonly isPrimaryActive: boolean;
  onPrimaryChange(cb: (primary: boolean) => void): () => void; // 获得或失去主权时通知，内核据此停放或恢复槽位
  requestPrimary(): boolean; // 菜单“叫它过来”；与焦点触发的请求共用 3s 间隔，被拒时返回 false
  onTransferOut(cb: (edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>): () => void;
  onTransferIn(cb: (bundle: RoamingHandoffBundle) => void): () => void;
  dispose(): void;
}
```

**主权规则**（两种后端一致）：持锁者即主权页。主权页在页面隐藏超过 `1s` 后主动释放；可见且获得焦点的标签页在没有主权页时立即接管，在有主权页时发出移交请求，由主权页在下一帧以 `roamExit` 走出边缘后释放；同时有多个可见窗口时，主权停留在最近获得焦点者，不来回抢夺（移交请求之间至少间隔 `3s`）。

**同一标签页内跳转**（多页面站点的整页导航）：`pagehide` 时把位置比例、朝向、当前内驱与表情写入 `sessionStorage` 的一条短期接力记录（`10s` 过期，只含数值），新页面挂载时若读到有效记录，宠物从同侧边缘续接而不是重新出生；那一页安排了亮相的（`data-pawge-cue="peek"`，`MindAdapter.staged`），改为在台面上出场，内驱照样接上。接力经 `PawgeRuntimeModules.sessionRelay` 注入内核。

**离场与入场的执行**：内核收到 `onTransferOut(edge)` 后向每只宠物下发 `roamExit`，宠物经 `LocomotionAdapter.exitThroughEdge` 走出边缘（拖拽可打断）；全部离开或等满 `2.5s` 后，内核按各槽位的落点高度比例、朝向、`MindAdapter` 的实时内驱与当前表情组装交接包。接收方在 `onTransferIn` 中按 `petId` 把每条记录交给对应槽位的 `roamEnter`，宠物经 `enterFromEdge` 从对侧边缘进入、经 `adoptLiveDrives` 接上内驱；未实现这些可选方法的宠物退化为原地淡出与重新出生。

**往返缓存（bfcache）友好**：`pagehide` 时释放 Web Locks、关闭 `BroadcastChannel`、暂停主循环，`pageshow`（`persisted: true`）时恢复；全系统禁止注册 `unload` / `beforeunload` 监听，保证 Pawge 不会让宿主页面失去往返缓存资格。

`presenceMode` 默认 `'roaming'`：同一浏览器里一只宠物同一时刻只活在一个标签页。非主权标签页停放全部槽位（画布不显示、不参与帧调度、不跑感知扫描，零开销；宠物模块与状态留在内存，拿回主权时立即续上），只保留舞台壳与一个微型“它在别处”状态，供菜单显示“叫它过来”（点击即经 `requestPrimary` 请求主权移交）。`'independent'` 下每个标签页各自运行一只独立实例，互不协调，适用于站长希望每页都有宠物的场景。

1. **网页 SDK 同源后端（`WebLocksPresenceAdapter`）**：
   - 结合 **Web Locks API（`navigator.locks`）** + `BroadcastChannel('pawge_presence')`：当用户从并排窗口 A 切至窗口 B 时，窗口 A 收到礼貌移交信号驱动宠物迈出屏幕边缘（`roamExit`）并主动释放锁，窗口 B 接锁驱动宠物跃入（`roamEnter`）；
   - **崩溃与强关标签秒级自愈**：若活跃标签页直接被 `Ctrl+W` 关闭或崩溃，浏览器内核在 `0ms` 内自动释放其持有的 `navigator.locks`，剩余可见窗口在 `< 50ms` 内无阻塞接管灵魂，**绝不出现心跳死锁丢宠**！
2. **MV3 浏览器扩展跨站后端（`ExtensionRuntimePresenceAdapter`）**：
   - 因 `BroadcastChannel` 与 `navigator.locks` 受同源策略限制无法跨 `github.com` 与 `developer.mozilla.org` 通信，扩展态由扩展后台（Chromium 为 Service Worker，Firefox 为事件页，第 7.7 节）统一监听 `chrome.tabs.onActivated` 与 `chrome.windows.onFocusChanged`，通过 `chrome.runtime.Port` 长连接跨任意不同域名标签页调度唯一活跃灵魂进出场，共享 `chrome.storage.local` 实时内驱状态。

### 6.3 零外链程序化微音效总线（`@pawge/audio`）

- **全局单实例 `AudioContext` 惰性生命周期**：浏览器严格限制单进程 `AudioContext` 数量上限；总线仅在首次获用户手势解锁且实际需要发声时创建**唯一一个**共享 `AudioContext`，纯代码节点实时合成（脚步、跳跃、纸角翻折沙沙声、气泡轻响、变色龙吐舌声、呼噜声），并在全量 `unmount` 时显式调用 `await audioCtx.close()` 归还操作系统音频线程。
- **默认静音**：SDK 默认 `muted: true`（站长主动开启才发声）；MV3 扩展由用户在 Popup 中自行开关。
- **四重静音礼仪**：`muted === true`、标签页非可见（`!pageVisible`）、系统开启 `prefers-reduced-motion`、或感知层检测到**宿主页面正在播放音视频（`signals.activeMediaPlaying === true`）**时，`effectiveSilent` 自动置 `true`，100% 不打扰用户观影或办公。
- **声音设计**：全部音效由振荡器与噪声源实时合成，无采样文件。统一约束：主音量峰值不超过 `-18 dBFS`；同时发声至多 `4` 个；同一音效两次触发间隔至少 `60ms`；除呼噜外单个音效不超过 `400ms`；每次触发加入 `±4%` 随机音高抖动，避免机械重复感。

| 音效 | 用途 | 合成配方 | 时长 | 默认音量 |
| --- | --- | --- | --- | --- |
| `step` | 脚步（每个 `footDown`，步行时每两步一次） | 白噪声经带通 `1.8 kHz`（Q `1.2`）+ 指数衰减包络 | `35ms` | `0.15` |
| `hop` | 起跳 | 正弦波 `320 → 560 Hz` 上滑 + 轻噪声 | `90ms` | `0.25` |
| `land` | 落地（音量随落地速度） | 正弦波 `140 Hz` 短冲击 + 低通噪声 `600 Hz` | `80ms` | `0.30` |
| `pop` | 按钮回弹、气泡出现 | 三角波 `880 Hz` 极短包络 + `1320 Hz` 泛音 | `60ms` | `0.25` |
| `chirp` | 打招呼、玻璃流光、好奇 | 正弦波 `1.2 → 2.0 kHz` 快速上滑两次 | `140ms` | `0.20` |
| `purr` | 抚摸、熟睡轻抚 | 锯齿波 `38 Hz` 经低通 `220 Hz`，`22 Hz` 振幅调制，抚摸持续时循环 | 抚摸期间，单次至多 `2s` | `0.18` |
| `rustle` | 纸张翻动、折角、书签精灵转身 | 粉噪声经高通 `2.5 kHz`，三段随机颗粒包络 | `180ms` | `0.20` |
| `tongue` | 变色龙吐舌、收舌 | 正弦波 `200 → 900 Hz` 弹性上滑（收舌反向）+ 湿润短噪声 | `120ms` | `0.25` |
| `stamp` | 盖章、重踩 | 正弦波 `95 Hz` 冲击 + 中频噪声 `1 kHz` 短爆 | `110ms` | `0.30` |

- **宠物音色**：宠物经 `playPreset(preset, { pitch, brightness })` 叠加自己的音色。书签精灵 `pitch: 1.0`、`brightness: 1.2`（纸感更亮，脚步与 `rustle` 偏高频）；变色龙 `pitch: 1.25`、`brightness: 0.8`（更轻更软，`tongue` 是招牌音）；灰盒 `pitch: 1.0`、`brightness: 1.0`。

---

## 7. 微内核编排、故障熔断、诊断遥测与宿主协同域（`@pawge/core` & `@pawge/sdk`）

### 7.1 微内核装配与 6 步原子热切换回滚事务

`loadPet(newPet, slotId)` 严格按 6 步事务执行：
1. 后台加载模块，校验 `meta.apiVersion`（不兼容发 `ERR_PET_INCOMPATIBLE` 中止），并完成 `await newPet.preload?.()`（期间旧宠照常运行；失败直接发可恢复 `error` 中止）；
2. 同步执行 `DomSandboxController.rollbackSlot(slotId, 'unmount')` -> 触发旧宠 `onFlush` 落盘 -> 调用 `await oldPet.unmount()`；
3. 按新旧 `renderMode` 复用或重建该槽位的 `body` 层画布（`renderMode` 相同则复用，不同则换上下文），`fxUnder` / `fxOver` 一律回收待新宠按需申请；
4. 读取信封存储并运行 `newPet.migrateMemory?.()`，注入专属 `PetWorld` 调用 `await newPet.mount(world)`；
5. 若 `mount()` 抛错：回滚新宠残留，按旧 `renderMode` 重建 `body` 层并重新挂载 `oldPet` 确保不丢宠，发出 `ERR_PET_LOAD_FAILED`；
6. 挂载成功恢复主循环并发出 `petLoaded` 事件。

同一宠物切换美术方案（`PawgeInstance.setVariant`，第 2.4 节）走简化事务：回滚该槽位租约 -> 按新方案的 `renderMode` 复用或重建 `body` 层 -> 调用 `pet.setVariant(variantId, world)`（只换躯体与 `RenderPipeline`，不重读记忆、不重建大脑与运动状态）；失败则按旧方案重建并发 `ERR_PET_LOAD_FAILED`（`recoverable: true`），宠物在原地换装继续生活。

### 7.2 不可绕过的安全裁决（`SafetyGovernor`）

隐私礼仪与“不打扰”是产品承诺，不能依赖每只宠物、每个大脑各自记得遵守。微内核每帧在调用 `pet.update()` 之前计算一次裁决，写入 `world.safety`：

```ts
export type SafetyMode =
  | 'normal'
  | 'avertGaze'      // 敏感输入（密码 / 支付 / 验证码 / [data-pawge-sensitive]）聚焦：必须背身或捂眼，禁止看向该区域
  | 'yieldInput'     // 普通输入 / 打字：让出输入区附近，压低喧哗技能
  | 'yieldModal'     // 原生顶层或自定义模态：退至幕后、暂停主动技能
  | 'dragged'        // 用户拎起：一切自主行为暂停
  | 'quiet';         // 减动效 / 页面隐藏：安静栖息

export interface SafetyVerdict {
  readonly mode: SafetyMode;
  readonly avoidRects: ReadonlyArray<Rect2D>;   // 必须远离的区域（含敏感框外扩边距）
  readonly allowSkills: boolean;
  readonly allowDomEffects: boolean;
}
```

多种条件同时成立时按 `avertGaze > yieldModal > dragged > yieldInput > quiet > normal` 取最高者。各模式的能力开关：

| 模式 | `allowSkills` | `allowDomEffects` | 说明 |
| --- | --- | --- | --- |
| `normal` | 是 | 是 | — |
| `avertGaze` | 否 | 否 | 进行中的技能立即中止，全部租约释放 |
| `yieldModal` | 否 | 否 | 同上；舞台层级同时退让（第 3.4 节） |
| `dragged` | 否 | 否 | 拎起即中止技能 |
| `yieldInput` | 是（仅 T0 覆盖层） | 否 | 不打扰正在输入的人 |
| `quiet` | 是（仅 T0 覆盖层） | 否 | 减动效时只保留静态印记。它自己安静坐着；访客点的技能仍由它摆出姿势来演（不翻跟头、不蹦），被摸时脸上、身上照样有反应 |

1. **模块化宠物**：`createModularPet` 在 Mind 之前执行裁决——`avertGaze` 直接下发“背身 / 捂眼 + 撤离 `avoidRects`”指令并屏蔽 Mind 决策，`allowSkills: false` 时中止进行中的技能协程。任何自定义或 AI 大脑都无法绕过。
2. **完全自治宠物**：内核同样下发裁决；合规判定为“`300ms` 内经 `emitState({ safetyAck })` 确认了当前模式，且 `getBounds()` 不与 `avoidRects` 相交”。不合规时舞台以 `setSlotVeil(slotId, 0.15)` 对该槽位施加**隐私面纱**，并禁用其全部 DOM 租约，直到合规或裁决解除。
3. 裁决期间 `SlotDomSandbox` 自动收紧到对应策略（`avertGaze` / `yieldModal` 时全部租约立即释放）。

### 7.3 槽位级故障隔离熔断器（`SlotCircuitBreaker`）

所有进入 `PetModule` 的调用（`preload`、`migrateMemory`、`mount`、`update`、`onInteraction`、`onDirectorCommand`、`getSkills`、`getSkillStates`、`getTargetCandidates`、`hitTest`、`getBounds`、`getPaintBounds`、`getInspectState`、`onResize`、`setVariant`、`onResetMemory`、`onMemoryChanged`、`unmount`，以及宠物经 `onFlush` 注册的回调）均由槽位独立错误边界包裹，异步调用的拒绝同样被捕获：
- 捕获同步或异步协程异常后立即写入内部环形诊断缓冲区，**绝不向外泄漏未捕获异常污染宿主网站全局 `window.onerror` / `unhandledrejection`**；
- 异常**当帧**立即执行该槽位 `rollbackMine('fault-circuit')` 保护宿主 DOM，并跳过该槽位本帧剩余步骤（单次异常不卸载，下一帧照常尝试）；
- 同一槽位在 `3s` 滑动窗口内累计 `3` 次异常即跳闸隔离（自动卸载该故障槽位、销毁其画布并发出单次 `ERR_PET_RUNTIME_FAULT`），宿主网页与同屏其余宠物零感知继续运行。
- 跳闸后不让宠物无声消失：舞台在原位置显示一个小气泡（“它有点不舒服，先去休息了”），菜单中保留“重新召唤”项，用户点击后按 7.1 节重新加载该宠物；同一会话内第二次跳闸后不再自动提供重新召唤。

### 7.4 对外 SDK、宿主协同 `PawgeDirector`、事件表与诊断契约

```ts
export type PetInput = PetModule | (() => Promise<PetModule>);

export type PawgeErrorCode =
  | 'ERR_IFRAME_SKIPPED'
  | 'ERR_PET_LOAD_FAILED'
  | 'ERR_PET_INCOMPATIBLE'
  | 'ERR_STAGE_CONFLICT'
  | 'ERR_PET_RUNTIME_FAULT'
  | 'ERR_SURFACE_UNAVAILABLE'
  | 'ERR_DOM_LEASE_DENIED'
  | 'ERR_STORAGE_FALLBACK'
  | 'ERR_SLOT_LIMIT'          // 已达 maxPets：addPet 以此拒绝，不挤掉已有宠物
  | 'ERR_MEMORY_IMPORT_INVALID';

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
  readonly variantChange: { readonly slotId: string; readonly petId: string; readonly variant: string };
  readonly presence: { readonly primary: boolean };
  readonly error: PawgeError;
}

export interface PawgeDiagnostics {
  readonly fpsTier: 'active' | 'idle' | 'sleep' | 'hidden';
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
  /** 同屏宠物上限，默认 4，站长可调高；不设硬上限，超过 8 只时诊断给出性能告警；达到上限后 `addPet` 以 `ERR_SLOT_LIMIT` 拒绝，不挤掉已有宠物。页面级打扰配额与宠物数量无关，宠物再多也不会更频繁地触碰页面 */
  readonly maxPets?: number | undefined;
  /** 应用型页面（第 4.4 节）的处理方式，SDK 默认 'normal'；扩展固定按 'hide' 起步，用户可按站点放开 */
  readonly appPages?: 'normal' | 'edge' | 'hide' | undefined;
  readonly locale?: string | undefined; // 默认取 navigator.language，按 7.5 节回退链匹配
  /** 覆盖底座词典（熔断提示、菜单项、选目标提示等，第 7.5 节）：语言 -> 键 -> 文案 */
  readonly messages?: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined;
  readonly scale?: number | undefined; // 0.5 - 2.0，默认 1.0
  readonly zIndex?: number | undefined; // 默认 2147483000
  readonly shadowMode?: 'closed' | 'open' | undefined; // 默认 'closed'；'open' 仅供调试与自动化测试
  readonly styleNonce?: string | undefined; // 极端不支持 adoptedStyleSheets 环境下的 CSP nonce 回退
  readonly allowIframe?: boolean | undefined; // 默认 false，防止误注入第三方子 iframe
  readonly domEffects?: DomEffectsPolicy | undefined; // 默认 'full'
  readonly presenceMode?: 'roaming' | 'independent' | undefined; // 默认 'roaming'（第 6.2 节）
  readonly skillFrequency?: SkillFrequency | undefined; // 默认 'normal'（第 5.8 节）
  readonly hotkeys?: { readonly toggleVisible?: string | undefined; readonly openMenu?: string | undefined } | false | undefined; // 默认 false（第 3.5 节）
  readonly muted?: boolean | undefined; // 默认 true：站点默认静音，需站长显式开启或用户在菜单中开启
  readonly storage?: 'auto' | 'indexeddb' | 'localstorage' | 'memory' | undefined;
  readonly storageNamespace?: string | undefined; // 键前缀附加段，用于同源多站点隔离记忆（第 6.1 节）
  readonly chrome?: Partial<StageChromeProvider> | false | undefined;
  /** disabledDomains 只在扩展与多域共用一份 SDK 配置的站群中有意义：匹配当前 location.hostname 时不挂载 */
  readonly privacy?: { readonly pausePerception?: boolean | undefined; readonly disabledDomains?: ReadonlyArray<string> | undefined } | undefined;
  readonly debug?: boolean | undefined;
}

export interface PawgeDirector {
  /** 支持传入选择器或动态新渲染尚未入快照的 DOM 节点：内核验证非隐藏/非敏感后即时登记 EntityId 并执行单节点几何补测 */
  goToElement(selectorOrEl: string | Element, opts?: { readonly slotId?: string | undefined }): boolean;
  /** 站长编排的施放按用户点播（origin: 'user'）处理：不受频率与静默时机限制，仍受冷却、配额与安全约束 */
  castSkill(skillId?: string, opts?: { readonly slotId?: string | undefined; readonly target?: string | Element | undefined }): boolean;
  say(textOrKey: string, opts?: { readonly slotId?: string | undefined; readonly durationMs?: number | undefined; readonly expression?: string | undefined; readonly announce?: boolean | undefined }): void;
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
  setSkillFrequency(freq: SkillFrequency): void;
  setVariant(slotId: string, variantId: string): Promise<void>; // 切换美术方案（第 2.4 节）
  updatePrivacy(partial: NonNullable<PawgeOptions['privacy']>): void;
  clearMemory(petId?: string): Promise<void>;
  exportMemory(petId: string): Promise<string>;
  importMemory(petId: string, bundleJson: string): Promise<boolean>;
  getDiagnostics(): PawgeDiagnostics; // 零 console 污染的生产级环形诊断快照（上限 50 条）
  getStatus(): {
    readonly mounted: boolean;
    readonly paused: boolean;
    readonly visible: boolean;
    readonly appHidden: boolean; // 应用型页面上按 appPages: 'hide' 藏起来了（第 4.4 节）
    readonly muted: boolean;
    readonly domEffects: DomEffectsPolicy;
    readonly presencePrimary: boolean;
    readonly slots: ReadonlyArray<{
      readonly slotId: string;
      readonly petId: string;
      readonly healthy: boolean;
      readonly onScreen: boolean; // 身子至少有三分之一在画面里；走到画外、在画外等着时为 false
      readonly action: string;
      readonly expression: string;
      readonly skills: ReadonlyArray<PetSkillMeta>;
      readonly variant: string;
      readonly variants: ReadonlyArray<string>;
    }>;
  };
  on<K extends keyof PawgeEventMap>(event: K, handler: (payload: PawgeEventMap[K]) => void): () => void;
}
```

### 7.5 多语言构建守卫与多端分发矩阵

- **多语言零裸键保证**：底座词典与宠物 `meta.locales` 严格分域，回退链 `选定语言 -> 语言主前缀 -> pet.defaultLocale -> en -> 情绪图标`，构建期强制对账全部语言命名空间键集合（`pnpm i18n:check`，读取构建产物：底座与每只宠物各自的语言键集合一致、同键占位符一致、台词变体编号连续、宠物键不与底座重名、技能名键可解析）。底座词典随 `core` 提供，站长可经 `PawgeOptions.messages` 覆盖其中任意键。
- **全形态接入**：ESM Tree-shakable 模块、`<script data-pets="bookmark,chameleon" ... defer>` 零配置单标签 IIFE、React / Vue / Svelte / `<pawge-companion>` Web Component 薄封装，以及最小权限 Manifest V3 跨站漫游浏览器扩展。
  - `@pawge/sdk` 子路径：`.`（`createPawge` 等）、`/pets`（官方宠物的按需加载器 `OFFICIAL_PETS`）、`/react`（`usePawge` 与 `<PawgeCompanion>`）、`/vue`（同名组合式函数与组件）、`/svelte`（`use:pawge` action，不依赖 svelte 包）、`/element`（`definePawgeCompanion()` 注册 `<pawge-companion>`）、`/iife`（单标签 `pawge.iife.js`，一只官方宠物一个 `pawge-<id>.js` 放在旁边，写了哪只才取哪只，挂载后在 `window.Pawge` 暴露 `instance` / `ready` / `version`）。React 与 Vue 为可选 peer 依赖。
  - 声明式属性（`<script data-*>` 与 `<pawge-companion>` 共用同一套名字）：`pets`（逗号分隔的官方宠物名）、`locale`、`scale`、`max-pets`、`z-index`、`muted`、`debug`、`allow-iframe`、`dom-effects`、`skill-frequency`、`presence`、`app-pages`、`storage`、`storage-namespace`、`hotkeys`（`切换显示键,打开菜单键`）。不合法的值回到默认值，不认识的宠物名经元素的 `pawge-unknown-pets` 事件报告。
  - 同一页面上的全部框架组件与 `<pawge-companion>` 共享一个页面级实例：第一个取用者的选项生效，之后只增加引用计数，最后一个离开时卸载，之后再取用按新选项重建。
- **服务端渲染安全**：所有包在模块顶层不访问 `window` / `document`，在 Node 与边缘运行时中可被安全 `import`；只有 `mount()` 触及浏览器 API。框架封装只在客户端挂载阶段调用 `mount()`。
- **挂载幂等**：`mount()` / `unmount()` 可重复调用且结果一致，React 18+ 开发模式 `StrictMode` 的“挂载 → 卸载 → 再挂载”不会产生第二个舞台、重复监听或记忆写入竞争；框架封装在组件卸载时只减少引用计数，最后一个引用离开时才真正卸载。

### 7.6 多实例与 SDK / 扩展共存

1. **同页单舞台**：全局只认一个 `<pawge-stage-host>`。SDK 重复 `mount()` 返回同一实例；多份不同版本的 SDK 同时加载时，后加载者检测到已有舞台即不挂载，发 `ERR_STAGE_CONFLICT`（`recoverable: true`）。
2. **站长 SDK 优先于扩展**：扩展内容脚本在 `document_idle` 后检查页面是否已有 Pawge 舞台或 `<meta name="pawge" content="off">`。已有站长宠物时，扩展经 `CustomEvent('pawge:handshake')` 询问对方版本与能力：对方支持“访客宠物”时，扩展把用户自己的宠物作为额外槽位交给站长舞台托管（受站长的 `domEffects` 与频率设置约束）；否则扩展在本页静默让位。站长 SDK 晚于扩展挂载时，站长舞台发现页面上已有带 `data-pawge-origin="extension"` 标记的扩展舞台，先经同一事件发出 `evict` 请它让位，扩展在同一次事件分发里撤下舞台，站长舞台照常挂载。站长的设置在自己的站点上永远优先。
3. **iframe 内不重复**：默认 `allowIframe: false` 与扩展 `all_frames: false` 保证子框架不出现第二只宠物。

### 7.7 MV3 浏览器扩展（`apps/extension`）

1. **权限最小化**：只申请 `storage` 与内容脚本注入；漫游所需的 `tabs.onActivated` / `windows.onFocusChanged` 事件无需 `tabs` 权限即可拿到标签与窗口编号，因此不申请 `tabs`；授予主机权限后浏览器虽然允许读取对应标签页的 `url` / `title`，扩展代码仍由静态规则禁止访问这两个字段；不申请 `history`、`cookies`、`webRequest`、`clipboardRead`，不含任何远程代码。主机权限默认按需（`activeTab`；用户在 Popup 中打开“在所有网站出现”后才请求 `<all_urls>`）。
2. **按需加载**：每个标签页只注入一个极小的引导脚本（握手、站点规则判断、接收漫游主权）；完整运行时只在该标签页取得主权时，经 `import(runtime.getURL(...))` 动态加载（资源声明为 `web_accessible_resources` 并启用 `use_dynamic_url`，避免被网页用于探测扩展）。十个标签页里只有一个承担完整运行时的内存与 CPU。
3. **跨浏览器**：同一份代码构建 Chromium（后台为 Service Worker）、Firefox（后台为事件页 `background.scripts`）与 Safari（Web Extension 包装）三个目标；`ExtensionRuntimePresenceAdapter` 只依赖三者共有的 `runtime.Port` 与 `storage.local`。
4. **Popup 控制台**：宠物选择与美术方案切换、静音、活跃度、效果深度、本站关闭 / 仅本次关闭、记忆导出 / 导入 / 清零、诊断面板（与 `getDiagnostics()` 同源）。
   - **主次**：一直露在外面的只有四样：宠物此刻在不在（藏着就说藏着，还在画面外面就说在画面外面，不说“正在这一页”）、选宠物、至多一个此刻能做的主按钮、宠物去哪儿（本站开关；“在所有网站出现”没打开时也在这里）。其余一律收进“更多设置”，默认折着；折着时整个小窗不高过浏览器给的 600px，不用滚。
   - **同一份设置**：静音、活跃度、效果深度在宠物菜单与 Popup 里是同一份（经 `PawgeRuntimeModules.visitorSettings`，第 1.5 节），谁后改听谁的，两边随时一致；技能名也存在这一份里，只在宠物菜单里改。
   - **按钮收起时不误触**：主按钮做完事就收起来，下面的开关会挪到它的位置；挪动后的一秒里它们不接受点按，焦点落到最上面那句话，不落到开关上。
   - **改了记忆就是改了**：导入、清零交给宠物所在的标签页去做，宠物不在任何标签页时由 Popup 直接改存储。动手以前，别的标签页里停放着的宠物先卸掉；从往返缓存里回来的、和后台断开过的标签页也一样。宠物再回去时重新读记忆，旧的盖不掉新的。写到一半被冻住的那一次，醒来时已经不归它写、别处又写过，就作罢；离开网页时留的接力记录要是比记忆还旧，只接着用位置，不用里面的内驱。
5. **按站点规则**：用户可按域名关闭（一直关着，或关到退出浏览器为止）、降低效果深度；静音不分网站，旧版本留下的本站静音照旧生效，在菜单或 Popup 里关掉静音就一起解开；站点 `<meta name="pawge" content="off">` 与用户规则同时生效，取更保守者。站点规则是用户自己写下的设置，单独存放在扩展的设置区，只含用户主动添加的主机名，从不自动记录浏览过的站点，也不进入宠物记忆（第 11.3 节）。

### 7.8 宠物的分发、加载与兼容

1. **宠物即代码包**：一只宠物就是一个实现 `PetModule`（通常经 `createModularPet`）的 ESM 包，美术资产在构建期内联。官方宠物随 SDK 与扩展一同发布；第三方宠物以普通 npm 包发布，由站长自行 `import` 并传给 `pets`。不提供运行时下载、在线画廊或数据化宠物包格式。
2. **信任边界**：宠物代码与宿主页面同权运行，无法也不假装沙箱化。安全保证来自契约而非隔离：宠物拿不到裸 `Element`、只能经 `SlotDomSandbox` 影响页面、受 `SafetyGovernor` 与熔断器约束；官方宠物额外过隐私静态规则与零网络审计（第 9.1 节）。扩展只加载随扩展打包的官方宠物。
3. **契约版本**：`@pawge/contracts` 遵循语义化版本，`PetMeta.apiVersion` 记录宠物所依据的契约主版本；内核只加载主版本一致的宠物，次版本新增的能力一律以可选成员出现，旧宠物无需改动即可运行。
4. **创作工具对第三方开放**：Pet Studio 同时以 `@pawge/studio` 包发布，宠物作者在自己的仓库中运行 `pawge studio` 即可获得与官方相同的复杂拓扑试验场、后端对比台、技能检视台与混沌注入器；`@pawge/testkit` 一致性套件同样可在第三方仓库运行。
5. **宠物脚手架**：`pnpm create @pawge/pet` 生成基于 `dummy-box` 的模板（角色规格、灰盒躯体、默认运动与大脑、一个示例技能、Studio 预览配置），新宠物从灰盒起步，再按 2.4 节流程选定美术方案。
6. **保留名**：宠物 id `pawge` 保留给内核（存放访客菜单偏好），宠物作用域内以 `pawge:` 开头的存储键保留给内核（首次引导状态），宠物不得使用；宠物的显示名取它词典里的 `pet.name` 键（“重新召唤”等底座文案引用），缺省时用 `meta.id`。

---

## 8. 可选正交公共工具包体系（`@pawge/kit-*`）

### 8.1 2D 渲染、分层合成管线与四种 2D 躯体后端（`@pawge/kit-render-2d`）

1. **分层 Canvas 2D 标准合成器（`Canvas2DPipeline`，实现 `RenderPipeline` 契约；合成逻辑留在 2D 工具包而非污染 `stage`）**：按第 2.1 节的三层自适应画布分五步落位，每层只在自身包围盒内工作：
   - **Pass 1（每层：按需扩缩、清除与像素栅格对齐）**：`SlotSurface.begin()` 按本帧内容包围盒扩缩画布、`clearRect` 脏区并预置视口坐标变换（`dpr` 上限 `2`）；像素风模式自动 `imageSmoothingEnabled = false` 并将角色渲染原点按逻辑像素倍率 `round(PixelPack.pixelScale * viewport.scale)`（`pixelScale` 为资产声明的每逻辑像素屏幕像素数）取整吸附，消灭亚像素游走闪烁；
   - **Pass 2（`fxUnder` 层：随页驻留印记）**：渲染 `spawnDecal` 驻留池中尚未过期的 `WorldDecalSpec`（荧光笔划线、印章、蜕皮），自动裁剪在目标 `platform.rect`（跟随嵌套滚动裁剪，技能结束宠物走开后仍按 `ttlSec` 平滑渐隐）；池空即回收该层；
   - **Pass 3（`body` 层：接触阴影、躯体与探头局部遮挡）**：先按 `groundDistancePx` 绘制统一接触阴影（第 2.4 节），再执行 `PuppetAdapter.render2D`；若 `peekOccluderId !== null`，紧接着仅对该目标卡片执行圆角 `destination-out` 擦除（只裁躲在卡后的躯体）；
   - **Pass 4（`fxOver` 层：前景跨屏道具与近景粒子）**：执行 `SkillRenderLayer.renderForegroundProps`（跨屏长舌头、翻起的纸角、弹跳字块）与近景粒子池；无内容即回收该层；
   - **Pass 5（与各层相交的吸顶遮挡终裁）**：仅对与本层矩形相交的 `alwaysFront: true` 遮挡体（如 `fixed` 顶栏）执行 `destination-out` 圆角擦除并复位 `source-over`，确保躯体、长舌头与半空字块穿过吸顶栏下方时被真实遮挡。
2. **四种可互换的 2D 躯体后端**（第 2.3 节矩阵），均实现 `PuppetAdapter`，共享姿态 / 表情 / 接触标记命名：
   - `ProceduralVectorPuppet`：纯代码几何与参数化形变；
   - `RigPuppet`：加载 `RigPack`（骨骼树、插槽、刚性与蒙皮矢量附件、关键帧轨道与交叉淡化、可按片段切换弯向的两骨 IK、只旋转不拉伸的物理链），多视角附件切换实现手绘转身；
   - `PixelPuppet`：加载 `PixelPack`（位打包索引色帧、部件锚点、调色板与运行时调色板插值）；可选扩展均为增量字段：`eyes`（多只独立眼窝，第 1 只跟随视线，其余按 `independence` 混入各自的游移，即“炮塔眼”）、表情帧可带 `over` / 每眼 `pupils` / `mouth`、`paletteSweepSec`（拟态换色从头部向尾部扫过而非整体渐变），片段可逐帧给出 `look`（每眼注视方向）、`eyes`（`open` / `closed` / `hidden`）与 `mouth`（`expression` / `baked`，后者表示嘴已画进躯体帧）；
   - `AtlasPuppet`：加载 `AtlasPack`（构建期内联的打包图集、帧表与锚点）。
3. **共享助手**：`GazeAndTurnSolver`、`ExpressionBlender`、`PaletteRemapper`、`SpriteAnimator`、120 粒子零 GC `ParticlePool` 与 `128x128` 离屏 `HitTestHelper`（`alpha > 16` 像素级轮廓拾取）。

### 8.2 3D 平面化渲染包（`@pawge/kit-render-3d`）
- 提供 `WebGLBodyPipeline`（实现 `RenderPipeline`：`body` 层走 WebGL2，`fxUnder` / `fxOver` 两层复用与 2D 管线相同的绘制逻辑。为不构成工具包互引，`WebGLBodyPipeline` 以构造参数接收一个 `fx` 渲染器（`kit-render-2d` 导出的 `createFxLayers()`），由宠物包在组装时传入：`createWebGLBodyPipeline({ fx: createFxLayers() })`）。
- 加载 glTF 2.0（`.glb`，构建期内联）并实现标准 `PuppetAdapter.renderWebGL2`：渲染到 `body` 层的小尺寸 WebGL2 画布，低 FOV（`28°`）视口像素对齐相机、2-3 阶 Toon 着色与平滑法线背面描边（呈现 2D 观感）、增量四元数骨骼驱动、形态键表情、`Depth-Only` 前景遮挡面片、3D 射线 `hitTest` 与 `webglcontextlost` 自动恢复。
- 物理链节点映射为 glTF 骨骼，由 `kit-motion` 驱动；表情可选形态键或贴图切换。

### 8.3 帧率无关空间运动与寻路包（`@pawge/kit-motion`）

1. **120Hz 固定子步物理累加器与基准手感参数**（`FIXED_DT = 1/120s`，内核已把 `dt` 钳制到 `<= 1/15 s`，故单帧至多 8 子步；线性渲染插值，确保 `15fps..240Hz` 任意帧率下弹道与弹簧阻尼 100% 恒等；超过 `1/15 s` 的卡顿按慢放处理而非跳帧）：

| 物理参数 | 基准值（随 `viewport.scale` 等比缩放位移量） | 物理语义 |
| --- | --- | --- |
| `gravityPx` | `1800 px/s²` | 跳跃与自由落体重力加速度 |
| `walkSpeedPx` / `runSpeedPx` / `climbSpeedPx` | `95` / `220` / `80 px/s` | 常规步行 / 奔跑撤离 / 实边攀爬速度 |
| `maxJumpHeightPx` | `2.2 * CharacterSpec.heightPx * scale` | 单次常规起跳最大垂直高度 |
| `airDrag` / `wallBounce` / `floorBounce` | `0.015` / `0.42` / `0.25` | 抛掷空阻 / 视口侧壁反弹 / 高速落地（`vy > 650`）二次小弹跳 |
| `squashStiffness` / `dragSwingGain` | `180`（临界阻尼 `2*sqrt(k)`） / `0.00045` | 落地挤压拉伸刚度 / 拖拽水平加速度钟摆增益（钳制 `±0.66 rad`） |

2. **智能出生选址（`SmartSpawnSolver`）与多宠 `72px * scale` 软排斥并坐**：出生时自动避开 `avoidZones`（含右下角 `floatingWidget` 客服球）；多宠同登一张宽卡片时按同伴坐标自动预约错位栖息点，杜绝重叠。两只不从彼此身上穿过去：同伴挡在路上时从它头顶跳过去、在它跟前就起跳或往下落，都不行就停在它跟前等一会儿，再不行就不去了；正在半空、正往上爬的同伴按它报出来的落点（`landing`）算占着地方。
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
| `tap` | `+0.5` | `+2` | `+0.3` | `+4` | `arousal +15`（熟睡被点醒另 `annoyance +8`，3s 内连戳 `>= 4` 次触发不耐烦微表情；坐着、读着、趴着的，前三下不起身，只换脸看过来） |
| `doubleTap` | `+1` | `+5` | `+0.6` | `+6` | `warmth +25`；熟睡时只唤醒并赋予 `120s` 唤醒保护期，清醒时由 `SkillRunner` 点播招牌技能（第 5.8 节），招牌技能不可用时播放开心姿态 |
| `pet`（每 1s） | `+0.5` | `+6 * intensity` | `+1.2 * intensity` | `-2` | `warmth +30`、`annoyance -20`（熟睡轻抚不吵醒，触发呼噜微音效） |
| `grabStart` / 轻放 | `-1` | `0` | `+0.2` | `+2` | 拎起 `arousal +35`；轻放（`< 500 px/s`）`arousal -10` |
| 剧烈抛掷（`>= 1100 px/s`） | `-4` | `-12` | `-1.5` | `-5` | `annoyance +45`，落地触发 `dizzy` 眩晕 `2.6s` |
| 用户打字（`isTyping`） | `0` | `0` | `+0.02/s` | `-3` | 压低喧哗技能与跟随光标权重，抬高伴读观察（`studious` 加成） |

3. **昼夜作息活力曲线 `C(h) ∈ [0.35, 1.25]`**：内置 `day`（08-18h 活跃 `1.15`，22:30-07h 休眠 `0.38`）、`night`（夜猫型）、`balanced` 三种模板，经 `world.clock.localHour()` 采样。
4. **滑动防往复记忆 + 多拍连贯习惯链（`RoutineChain`） + 可扩展 Utility AI（周期 `12 - 20s`，动过一次歇 `25 - 55s`，同伴在动时等着）**：
   - 对候选平台施加去重衰减因子 `repeatDecay = (id === lastId ? 0.02 : id === prevId ? 0.14 : 1 / (1 + visits * 1.8))` 与语义防乒乓衰减，叠加 `perch === 'preferred' (* 1.8)`（`'never'` 直接剔除） 与长期 `favoriteSemantic (* 1.25)`；起了意却去不成的那一处，四分钟里不再想（换个地方站、页面滚过就重新算），坐着的接着坐着；
   - 10 大基础意图（`evadeAvoidZone`、`sleep`、`restSit`、`patrolPlatform`、`visitInterestingElement`、`peekOccluder`、`performSignatureSkill`、`greetPeer`、`followPointer`、`idleObserve`）计算效用分，当前意图享 `+0.12` 迟滞惯性防抽风，前 3 名经 Softmax（`T = 0.12`）抽样；
   - 严格受 **P0（拖拽抛掷） > P1（离屏回归；捂眼背身、禁区撤离与弹窗退让由内核 `SafetyGovernor` 强制执行，大脑只需在此级让路而不重复实现） > P2（手势反馈 / 同伴 `< 260px` 转向挥手音符社交 / `hostCue` 彩蛋） > P3（习惯链 / 巡逻 / 睡眠 / 专属技能）** 四级打断仲裁。

### 8.5 可打断技能协程与深度网页特效包（`@pawge/kit-skills`）
- **`SkillRunner` + `createModularPet`**：以 `AbortController` 驱动五阶段技能协程，经 `RenderPipeline` 契约（不直接 import 渲染工具包）把技能道具与上限 16 个的 FIFO `WorldDecal` 驻留池交给分层合成；内置材质反应表与选目标过滤（第 5.7 - 5.8 节；材质本身由感知层推断），自主频率由 `SkillFrequency` 控制，作用宿主元素前经 `world.domSandbox.openSession()` 取得效果会话（页面级打扰配额在此执行），并向大脑提供 `SkillReadiness` 就绪表；技能按 `allowedTier` 沿 `proxy → composite → overlay → 纯姿态表演` 逐级降级，租约被拒或中途让位时自动切换到下一级分支，绝不报错空转；
- **六大高表现力网页互动组件**（即第 5.7 节八个互动动词的引擎实现，按第 5.2 节效果通道分级，均内置降级分支）：
  1. `DomElasticReactor`（`press` / `tilt` / `bump`，T1：WAAPI `translate`/`scale` 叠加，按钮与卡片被踩下沉、被舌头拉拽后弹性回位，下沉深度由宠物落地速度驱动）；
  2. `PaperCornerFolder`（`fold`，T1 + T0：WAAPI `clip-path` 真切卡片顶角，`fxOver` 同步绘制翻起纸背与投影，翻折角度由拖拽距离驱动）；
  3. `PhysicalGlyphToy`（`pluck`，T2：Custom Highlight 隐去原字 + `fxOver` 刚体字块颠球碰撞与贝塞尔磁吸归位，归位像素对齐后才释放隐字）；
  4. `RegionLiftActor`（`lift`，T2：原元素 WAAPI 隐形留位 + 画布复绘或样式内联克隆代理体，叼走徽章晃动后归位）；
  5. `LensMagnifier`（`lens`，T2 整块代理 `keepOrigin`：原物不动，镜片里画它放大的像；放大的像中途被收走，镜子当场放下）；
  6. `PlatformDecalProjector`（`mark`，T0：`fxUnder` 随局部/全局滚动容器实时裁剪贴合的荧光笔划线、阅读盖章与像素蜕皮）。黄底、橙底上的黄荧光笔换成橙红的薄墨。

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
    vocab/              # 契约词表的运行时常量（姿态、表情、标记、动词、材质、错误码等），以 satisfies 与契约联合类型绑定
    perception/         # 复杂网页拓扑只读空间感知（局部滚动/sticky/ShadowDOM/媒体探测/敏感分级）
    dom-sandbox/        # 独立事务化 DOM 沙箱（CSS.highlights 零节点插入抠字 / VDOM 免疫 / 0ms 抢占）
    stage/              # Shadow 多槽画布容器、跨屏 DPI、visualViewport 可见区跟踪、跨域 iframe 拖拽锁、弹窗退让、浮层与节能调度
    storage/            # 信封版本化存储、迁移管线、WebLocks 同源多宠小队漫游后端
    audio/              # 零外链单实例 Web Audio 微音效合成总线与四重静音礼仪
    core/               # 微内核（只依赖 contracts）：ElementRegistry、运行时接线、SafetyGovernor、6 步原子热切换、槽位故障熔断器、遥测、Director API
    kit-render-2d/      # 分层 2D 合成器；程序化矢量 / 2D 骨骼（RigPack）/ 位打包像素（PixelPack）/ 图集（AtlasPack）四种躯体后端；遮挡、视线、调色板、粒子与 Alpha 拾取
    kit-render-3d/      # glTF 平面化渲染：Toon 着色、平滑法线描边、骨骼与形态键、WebGL 恢复
    kit-motion/         # 120Hz 固定子步物理、智能出生、多宠防重叠、实边攀爬、局部滚动 A* 与双模回归
    kit-brain/          # 四维内驱、防往复探索记忆、RoutineChain 习惯链、内驱物理联动、Utility AI 与 P0-P3
    kit-skills/         # AbortSignal 五阶段技能协程机、createModularPet（应用内核安全裁决）、材质反应表、技能就绪表与六大网页互动组件
    sdk/                # 组装根（createPawge / createPawgeWith）、ESM、声明式 data-* IIFE、React / Vue / Svelte / WebComponent 薄封装
    testkit/            # 各插拔点的契约一致性测试套件（第 1.5 节），供官方与第三方实现共用
  pets/
    dummy-box/          # 四维正交灰盒验证宠物（自带最小躯体 / 运动 / 大脑 / 管线；阶段 2 起经 kit-skills 组装，见第 10 章）
    bookmark/           # 1.0 旗舰宠物：书签精灵（矢量纸片；盖章、折书签角、荧光划线、放大镜、纸飞机、翻页）
    chameleon/          # 1.0 旗舰宠物：像素变色龙（用 Pixel Adventure 2 的像素素材；拟态变色、吐舌拽按钮、舌卷一个字、叼走小徽章、抓光标、尾巴倒挂）
  apps/
    studio/             # Pet Studio 全栈可视化调试与 Chaos Monkey 混沌压测工作台（同时以 @pawge/studio 发布给第三方作者）
    site/               # 1.0 官方站点（第 9.5 节）
    extension/          # Manifest V3 跨站单灵魂漫游浏览器扩展（含 Background 跨源漫游后端）
    examples/           # 各种接入方式的示例页与冒烟测试
  tools/
    create-pawge-pet/   # 宠物脚手架（第 7.8 节）
    dag/                # 依赖图的唯一来源与检查
    eslint-plugin/      # 隐私与 CSP 规则（反例在 lint-fixtures/）
    i18n/               # 多语言对账
    release/            # 发布到 npm
  brand/                # 标志
  docs/                 # 本蓝图、美术方向、品牌、官网设计、宠物创作指南等
```

- 宠物包只依赖 `@pawge/contracts` 与所选 `kit-*`；`core` 只依赖 `@pawge/contracts`；只有 `@pawge/sdk` 与 `apps/extension` 两个组装根可以同时依赖多个实现包；
- 全部库包声明 `"sideEffects": false` 与显式 ESM `exports`；
- ESLint `boundaries` 硬锁第 1.3 节 DAG；隐私静态规则全仓封禁对宿主元素的 `.value`、`.textContent`、`.innerText`、`.innerHTML` 读取，以及 `document.cookie`、`navigator.clipboard`、`fetch` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`；宠物运行时里唯一的豁免是 `dom-sandbox` 内的单字读取模块（经 `Range.toString()` 读取一个字符），该模块由白名单列名并要求代码审查；官网、扩展弹窗与 Studio 可以读自己页面上的控件，官网的“复制”按钮可以写（不能读）剪贴板，都在 `eslint.config.js` 里逐条列明。

### 9.2 Pet Studio 全栈工作台（`apps/studio`）

1. **复杂拓扑全真试验场**：同屏包含 `fixed` 吸顶栏、`sticky` 分组栏、双栏独立 `overflow-y: auto` 滚动区、Open Shadow DOM 组件、**内嵌跨域 `<iframe>` 拖拽穿越带**、右下角悬浮客服球、密码/信用卡敏感框、原生 `<dialog>` 与自定义高 `z-index` 弹窗、`<video>` 播放源以及 **React 高频同步重渲染压测区**。
2. **多宠、漫游与刷新率模拟台**：单宠/多宠编排、模拟 `15fps / 30fps / 60fps / 144fps` 步长一致性对比、24 小时时间滑块、`visualViewport` 缩放模拟与分层画布（含各层实时包围盒）分步检视开关。
3. **美术制作与后端对比台**：同一角色的多个躯体后端并排预览（全部姿态 × 表情 × 80 / 120 / 240px × 亮暗背景 × 剪影）；导入 SVG 部件（Figma / Illustrator）、Aseprite JSON、glTF；`RigPack` 骨骼绑定、插槽与关键帧时间轴编辑器；导出各资产格式。
4. **技能与互动检视台**：材质推断结果与材质反应表可视化（逐平台标出材质、可用动词与 `domCapabilities`）；任意技能 × 任意目标 × 任意 `domEffects` 档位的一键施放与降级链逐级演示；选目标模式与键盘选目标的走查。
5. **混沌故障注入器（Chaos Monkey）**：一键并发执行“React 每秒 20 次同步重渲染被抠字标题 + 用户随机 `Ctrl+C` 复制 + 拎起打断 + 注入宠物帧异常测熔断跳闸 + 强关活跃漫游窗口测 Web Locks 秒级接管”。

### 9.3 三层自动化验证矩阵

1. **单元与契约测试（Vitest）**：每个官方实现都必须跑通 `@pawge/testkit` 中对应插拔点的一致性套件（第 1.5 节）；各包零耦合独立测试——全部躯体后端对 `CharacterSpec` 必备姿态与接触标记的覆盖断言、材质反应表与选目标过滤、打扰配额计数、嵌套裁剪栈与 `sticky` 几何补偿、`120Hz` 子步在不同输入帧率下的弹道一致性断言、防往复探索权重、`CSS.highlights` 抠字与 WAAPI 合成租约零 DOM / 零属性变动断言、分层画布按需分配与回收断言、跨版本存储迁移、熔断器“出错当帧回滚、`3s` 内 `3` 次跳闸”断言。
2. **跨引擎真实浏览器回归（Playwright — Chromium / WebKit / Firefox）**：空白 100% 穿透、拖拽横跨跨域 `iframe` 不粘连、分层渲染管线 `destination-out` 像素采样断言、局部滚动裁剪与滑落、自定义弹窗 `z-index` 退居幕后、严苛 CSP（`img-src 'none'; style-src 'self'`）零报错挂载断言、触屏在宠物上拖拽不滚动页面且在空白处滚动不受影响、选目标模式期间宿主零指针事件、宿主重设 `adoptedStyleSheets` 后文字租约干净释放、打印输出与原页面一致、SDK 与扩展同页共存只出现一个舞台。
3. **混沌与长稳压测（Chaos & Soak Suite）**：高频虚拟 DOM 重渲染下连续 100 次深度 DOM 技能与突袭框选复制 **0 框架异常、100% 原文复制、卸载后宿主 DOM 树与样式快照 100% 恒等**；连续 30 次异构热切换与挂载卸载零内存/监听器增长。

### 9.4 落地方式：孤儿分支从零搭建，完成后替换为 `main`

> 2026-12-29 已切换：旧 `main` 现在叫 `legacy`（停在 `93ed960`，没有另打 `legacy-final` 标签），`next` 已改名为 `main` 并设为默认分支，官网也已换成 `apps/site`。下面第 1–3 条是当时的步骤，只剩分支保护规则还没设。现在所有 PR 都以 `main` 为目标，见 [`CONTRIBUTING.md`](../CONTRIBUTING.md#pull-requests)。

1. **建立干净分支**：在 `muquew/pawge` 上用 `git switch --orphan next` 新建一条与旧历史无关的分支，首个提交只包含 `docs/BLUEPRINT_0_TO_1.md` 一个文件。旧代码不迁移、不复用，需要的经验以本蓝图为准重新实现。
2. **在 `next` 上从零搭建**：按第 10 章各阶段顺序在 `next` 上搭建第 9.1 节的 Monorepo；所有 PR 以 `next` 为目标分支，CI 工作流也在 `next` 上从零编写（旧 `main` 上的工作流不会作用于 `next` 的 PR，需要在 `next` 上自带）。旧 `main` 在此期间冻结，只读不改。
3. **切换为主分支**（1.0 准出后一次完成）：
   - 在 GitHub 仓库设置中把旧 `main` 改名为 `legacy`，并为其最后一个提交打标签 `legacy-final`；
   - 把 `next` 改名为 `main` 并设为默认分支（GitHub 改名会自动把指向旧名的未合并 PR 改指新名，并保留重定向）；
   - 按新 `main` 重新配置分支保护规则与 GitHub Pages 发布来源；
   - 本地克隆需执行一次 `git fetch` 与 `git branch -m` 跟随改名。
4. **包与站点**：新包沿用 `@pawge/*` 作用域；切换前不对外发布任何 npm 版本，首个公开版本即 `1.0.0`，已在 2027-01-01 发布。包括脚手架在内，所有包都在这个作用域下：不带作用域的名字可能因为和别的包太像被 npm 拒绝，而且真正发布时才知道。1.0 发布并确认能用以后，删除没有人在用的旧包（`@pawge/pawge` 与 `react`、`vue`、`svelte`、`angular` 四个适配包）；npm 不允许删除的，标记为 `deprecated` 并指向 `@pawge/sdk`；GitHub Pages 站点已整体替换为 `apps/site`（<https://muquew.github.io/pawge/>，推到 `main` 时由 `.github/workflows/pages.yml` 部署）。
5. **文档**：本蓝图是唯一规范；实现中发现蓝图有误或缺漏，先改蓝图再改代码，同一个 PR 内完成。


### 9.5 官方站点（`apps/site`）

官方站点本身就是 Pawge 的第一个真实宿主：它用正式发布的 SDK、在最严格的设置下运行，访客在这里第一次见到宠物。

**全站约束**：纯静态站点，中英双语（路径前缀 `/zh/`、`/en/`，按浏览器语言首访跳转并可切换）；自身启用严苛 CSP（`default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'`）与 Trusted Types，以此证明 Pawge 能在这种环境下运行；零第三方脚本、零统计分析、零 Cookie；文档页在禁用 JavaScript 时完整可读；无障碍达到 WCAG 2.2 AA。

> 下表是最初的设计。现在官网只有首页、宠物、安装、配置参考四页，以 [`SITE_DESIGN.md`](SITE_DESIGN.md) 第 1 节为准；表里其余地址都会跳到新位置。

| 页面 | 路径 | 内容 |
| --- | --- | --- |
| 首页 | `/` | 两只旗舰宠物住在一篇真实排版的文章页上（标题、段落、卡片、按钮、代码块、图片、小徽章一应俱全），8 个互动动词都有可用目标；顶部一条控制栏可切换宠物、美术方案、效果深度与静音；首屏给出一行安装代码与“装进我的网站 / 试用浏览器扩展”两个入口 |
| 宠物图鉴 | `/pets/`、`/pets/<id>/` | 每只宠物一页：角色设定、性格五维图、作息、全部技能（每个技能一张可直接点播的演示卡片，并能切换效果深度对比降级表现）、美术方案并排切换 |
| 快速开始 | `/docs/start/` | 单标签脚本接入、npm 接入、React / Vue / Svelte / Web Component 示例、服务端渲染注意事项、常见问题 |
| 配置参考 | `/docs/reference/` | `PawgeOptions` 全部选项、`data-pawge-*` 地标、`PawgeDirector` 编排 API、事件表、诊断字段、错误码 |
| 宠物创作 | `/docs/create/` | 脚手架、`CharacterSpec` 与标准词表、用工具包组装、Studio 使用、一致性测试、发布到 npm |
| 浏览器扩展 | `/extension/` | 构建包下载与开发者模式安装步骤（商店上架不在 1.0 范围内）、权限逐项说明、按站点规则、与站长宠物共存的规则 |
| 隐私与安全 | `/privacy/` | Pawge 读什么、从不读什么、存什么；CSP 与 Trusted Types 兼容；零网络外发；记忆导出与清零 |
| 试验场 | `/playground/` | Studio 复杂拓扑试验场的公开精简版：吸顶栏、内嵌滚动区、跨域 iframe、自定义弹窗、密码框、播放中的视频，访客可亲眼看宠物如何避让与退让 |
| 更新日志 | `/changelog/` | 版本记录 |

---

## 10. 从 0 到 1.0 实施路线（六阶段交付闭环）

> 六个阶段都已合入 `main`，`1.0.0` 已发布到 npm，只剩真机与真实网站走查（[`RELEASE_AUDIT.md`](RELEASE_AUDIT.md)）。阶段 4 写的是第一版宠物，现状见 [`ART_DIRECTION.md`](ART_DIRECTION.md)。

### 阶段 0：工程地基、全量可编译正交契约与灰盒木偶
- **核心交付**：初始化 pnpm Monorepo、TS 严格配置（含 `exactOptionalPropertyTypes`）与 ESLint DAG/隐私静态守卫；落定 `@pawge/contracts` 全部跨层与宠内四维契约（含 `RenderPipeline`、`CharacterSpec` 标准词表与 `apiVersion`）；按第 9.4 节建立只含本蓝图的孤儿分支 `next` 并在其上开工；建立 `@pawge/testkit`（第 1.5 节各插拔点的一致性套件骨架，以及内存存储、静默音频、空漫游三个测试替身，和供阶段 1 微内核测试使用的可记录调用的舞台、感知与 DOM 沙箱替身）；编写纯代码四维正交灰盒宠物 `pets/dummy-box`（自带最小躯体、运动、大脑与渲染管线实现，只依赖 `@pawge/contracts`，不依赖任何 `kit-*`，使阶段 1、2 可在工具包落地前独立验证；阶段 2 起改由 `createModularPet` 组装并加入每个动词一个的最小技能，此时只新增对 `kit-skills` 的依赖，躯体、运动、大脑与管线仍用自带实现）。
- **准出红线**：全仓类型编译与边界 Lint 零告警，`dummy-box` 通过契约测试。

### 阶段 1：多槽隔离舞台、复杂拓扑感知与微内核熔断闭环
- **核心交付**：实现 `@pawge/stage`（多槽独立画布、跨显示器 DPI 与 `visualViewport` 可见区跟踪、跨域 `iframe` 安全拖拽锁、鼠触分流手势、双轨弹窗层级退让、可插拔浮层与四级节能）、`@pawge/perception`（嵌套滚动容器树、`sticky`、Open Shadow DOM、活跃媒体、客服球避让、色彩材质与敏感分级）及 `@pawge/core` 微内核（`ElementRegistry`、`SafetyGovernor` 安全裁决、`SlotCircuitBreaker` 熔断器与诊断遥测）；建立 `@pawge/sdk` 的组装根骨架 `createPawgeWith`（存储、音频与漫游暂用 `testkit` 替身，阶段 3 换成正式实现，`core` 无需改动）；搭建 `apps/studio` 复杂拓扑试验场。
- **准出红线**：复杂嵌套滚动、跨域 `iframe` 拖拽穿越、自定义弹窗幕后退让与严苛 CSP 场景 Playwright 回归全绿；单次扫描 `<= 8ms`；故障注入后当帧回滚租约、`3s` 内 `3` 次异常跳闸卸载该槽位，宿主 `window.onerror` 为 `0`。

### 阶段 2：独立零插节点 DOM 事务沙箱与五阶段可打断技能引擎
- **核心交付**：实现 `@pawge/dom-sandbox`（槽位隔离门面、互斥租约锁、四级效果通道：WAAPI 合成租约 `composite`、Custom Highlight 隐字 + 画布代理 `liftGlyph`、画布复绘 / 样式内联克隆 `liftRegion`，以及抢占、宿主改动让位、覆盖检测与零残留复原自检）；实现 `@pawge/kit-skills`（`AbortSignal` 五阶段技能机、`createModularPet`、`SafetyGovernor` 接入、八个互动动词的六大组件、材质反应表、自主频率与页面级打扰配额、技能盘与选目标模式）及 Studio 技能检视台与 Chaos Monkey 压测台。
- **准出红线**：在高频同步重渲染虚拟 DOM 组件上并发施放抠字与折角技能并注入随机点击/`Ctrl+C` 复制，实现 **0 框架报错、复制文本 100% 完整、回滚后宿主 DOM 字节级零残留**。

### 阶段 3：120Hz 运动寻路、灵动大脑、版本化存储、双后端灵魂漫游与微音效
- **核心交付**：实现 `@pawge/kit-render-2d`（分层合成器与程序化矢量 / 2D 骨骼 / 位打包像素 / 图集四种躯体后端、视线与侧转、余韵与动态调色）、`@pawge/kit-render-3d`（glTF 平面化渲染）与 Studio 美术制作与后端对比台、`@pawge/kit-motion`（`120Hz` 固定子步物理、智能出生、多宠 `72px` 防重叠、实边四段攀爬、局部滚动 A* 与离屏回归）、`@pawge/kit-brain`（四维内驱、防往复记忆、`RoutineChain`、内驱物理联动、双宠社交与久别重逢）、`@pawge/storage`（信封版本迁移、`WebLocksPresenceAdapter` 秒级自愈漫游）与 `@pawge/audio`（程序化合成与活跃媒体静音礼仪）。
- **准出红线**：跨刷新率物理弹道一致；长时间自主生活零死循环与卡死；强关活跃漫游窗口 `< 50ms` 无缝接管灵魂；跨版本记忆迁移与重置防回写全绿。

### 阶段 4：双旗舰异构 1.0 宠物与招牌深度网页技能精修
- **核心交付**：
  1. **旗舰宠 `pets/bookmark`（书签精灵）**：先在 Studio 后端对比台以同一角色并排比较 2D 骨骼、程序化矢量与 3D 平面化渲染三种后端，选定后精修；细腻纸片回形针与情绪飘带物理，实装真实卡片立体裁切折角、零插节点标题真字抠取颠球磁吸归位、随局部滚动裁剪的荧光划线与阅读盖章，高 `studious` 伴读性格与纸张沙沙微音效。
  2. **位打包像素风旗舰宠 `pets/chameleon`（像素变色龙）**：独立炮塔眼、丰富微表情余韵与运行时调色板插值，实装实时取色拟态伪装、跨屏吐舌拉拽真实按钮弹震、平台像素蜕皮，高 `curious` 探索性格与吐舌弹射微音效。
  3. 完整调校双宠 CSP `img-src 'none'` 纯内存渲染、多语言词典、同屏并坐社交与 6 步原子热切换；落地第 5.9 节两只旗舰的全部技能与降级链；Studio 对比台中未当选但达标的方案作为可切换皮肤保留在 `variants` 中。
- **准出红线**：外观审美、微动作生命感与网页互动冲击力达 1.0 正式交付品质，异构共存与高频热切换零串扰、零泄漏。

### 阶段 5：全形态 SDK、宿主协同门户站、MV3 跨站漫游扩展与多后端终验（1.0 GA）
- **核心交付**：完成 `@pawge/sdk`（ESM、单标签 `data-*` IIFE、`PawgeDirector` 协同 API、React/Vue/Svelte/WebComponent 封装）、`apps/site` 1.0 官方交互门户与接入文档站、`apps/extension` Manifest V3 扩展（Chromium / Firefox / Safari 三目标，含 `ExtensionRuntimePresenceAdapter` 跨域名单灵魂漫游、完整 Popup 控制台与站长 SDK 共存握手，第 7.6 - 7.7 节；1.0 只产出三个目标的可安装构建包，供开发者模式加载，各浏览器商店上架不在 1.0 范围内）；`tools/create-pawge-pet` 脚手架；验证五种躯体后端均通过同一 `PuppetAdapter` 契约与全部回归套件。
- **准出红线**：Chromium / WebKit / Firefox 三大引擎 Playwright + Chaos & Soak 全绿，iOS Safari 与 Android Chrome 真机走查通过，主流重型生产网站实测稳定 60fps、后台 0 占用，隐私与零残留上线审计 100% 通过。

---

## 11. 1.0 全局工程红线与交付基线

### 11.1 性能、帧率无关物理与资源生命周期基线
- 活跃期稳定 `60fps`，静置 `30fps`，熟睡 `15fps`，隐藏/最小化/全屏时 **0 rAF / 0 CPU / 0 GPU 占用**；`120Hz` 固定物理子步确保不同刷新率与降频档位下物理行为严格一致。
- 核心底座与全部 2D 工具包零 Three.js 依赖；感知层单次空闲扫描严格 `<= 8ms`（候选节点上限 `600`）。
- 画布按内容包围盒分层分配：静止生活时每个槽位只保留一张 `body` 小画布，效果层在无效果时回收；严禁分配全视口画布。
- 任意槽位卸载或全量 `unmount()` 后，100% 释放画布、Web Audio 节点、Web Locks、定时器、观察器与全局监听器，循环挂载卸载零内存增长。
- Pawge 不得让宿主页面失去往返缓存（bfcache）资格：不注册 `unload` / `beforeunload`，`pagehide` 时释放锁与通道（第 6.2 节）。

### 11.2 宿主零破坏、虚拟 DOM 100% 免疫与故障自熔断红线
- 常态空白区 `pointer-events` 100% 穿透，拖拽期瞬态捕获锁确保横跨跨域 `<iframe>` 不丢事件、松手即刻恢复穿透；子 `<iframe>` 默认零误注。
- 对宿主 DOM 的一切视觉联动必须 **100% 经由槽位隔离的 `SlotDomSandbox` 的四级效果通道执行**：严禁增删、移动或重挂载宿主节点，严禁写入宿主属性与内联样式，严禁派发合成事件、改变焦点或宿主滚动位置；仅允许第 5.1 节列明的三处例外；
- 技能对宿主的作用受页面级打扰配额约束（同一时刻至多 `1` 个效果会话，自主会话每分钟至多 `4` 个），满足光敏安全限制（第 5.4 - 5.5 节）；用户点击/聚焦/选字复制必须 **`0ms` 同步抢占无损放行**，租约结束或卸载后宿主 DOM 必须 **100% 字节级零残留复原**。
- 任一宠物异常必须由 `SlotCircuitBreaker` 捕获并在出错当帧回滚其租约，`3s` 滑动窗口内累计 `3` 次即跳闸卸载该槽位，严禁向宿主全局抛出未捕获错误。

### 11.3 隐私绝对禁区与本地数据透明红线
- 全仓严禁读取任何输入控件 `.value`、可编辑区内容、密码、表单内容、`Cookie`、剪贴板，严禁持久化任何 URL / 路径 / 页面文本（唯一例外：扩展中用户主动添加的站点规则主机名，第 7.7 节）；技能绘制代理字块时可在内存中即时读取单个可见字符，用后即弃；严禁对输入控件与 `[data-pawge-sensitive]` 签发任何 DOM 租约。
- 隐私礼仪由内核 `SafetyGovernor` 统一裁决（第 7.2 节），任何宠物与大脑实现均不可绕过。
- 核心运行时与官方宠物默认**零网络外发**；持久化存储仅保存版本化脱敏数值摘要，支持一键 JSON 导出透明审计与内存/存储同步彻底清零。

### 11.4 严苛 CSP 免疫、无障碍与全环境静默降级基线
- 运行时零 `innerHTML` / `eval` 类字符串注入，在启用 Trusted Types 的站点零报错（第 2.3 节）；
- 程序化矢量、2D 骨骼与位打包像素后端必须保持**零外部图片请求、零 `blob:/data:` 依赖**的纯 Canvas 内存绘制能力，在 `img-src 'none'` 等严苛 CSP 站点 100% 正常渲染；图集与 glTF 后端以构建期内联二进制直接解码。
- 原生响应 `prefers-reduced-motion: reduce`、宿主活跃音视频自动静音避让、默认静音、自定义弹窗动态层级退居幕后及 `domEffects` 四级管控（`full` / `composite-only` / `overlay-only` / `off`）；舞台与画布不进入可访问性树，控制菜单键盘可达（第 3.5 节）；任何受限环境优雅降级，绝不导致宿主网页功能受损或白屏。

### 11.5 浏览器支持基线

以三大引擎的稳定版为准，关键能力的最低版本如下；低于最低版本时对应能力按降级阶梯退化，宠物照常生活：

| 能力 | Chromium | Safari | Firefox | 缺失时 |
| --- | --- | --- | --- | --- |
| CSS Custom Highlight API（T2 抠字） | 105 | 17.2 | 140 | 纯色背景遮罩回退，否则 `pluck` 降级到 T1 / T0 |
| WAAPI `composite: 'add'`（T1） | 84 | 14 | 63 | 降级到 T0 覆盖层 |
| 独立变换属性 `translate` / `rotate` / `scale` | 104 | 14.1 | 72 | 合成租约改用 `transform` 简写叠加 |
| `adoptedStyleSheets` | 73 | 16.4 | 101 | 带 `styleNonce` 的 `<style>` 回退 |
| Web Locks（同源漫游） | 69 | 15.4 | 96 | `presenceMode` 退化为 `independent` |
| `visualViewport` | 61 | 13 | 91 | 可见区按布局视口计算，浮层不做反向缩放 |
| `requestIdleCallback` | 47 | 运行时特性检测（旧版不支持） | 55 | 以 rAF 后 `setTimeout(0)` 模拟，同样受 8ms 预算约束 |
| WebGL2（3D 方案） | 56 | 15 | 51 | 该宠物切换到其 2D 美术方案；无 2D 方案时不加载并发 `ERR_SURFACE_UNAVAILABLE` |

移动端：iOS Safari 与 Android Chrome 为一等公民，触屏手势、长按菜单与双指缩放下的对齐均纳入 Playwright 移动设备回归。
