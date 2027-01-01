# Pawge 1.0 实施计划

> 本文件把 `docs/BLUEPRINT_0_TO_1.md`（下称“蓝图”）第 10 章的六个阶段拆成可逐个合入的 PR（已全部合入；文中的“旧 main”是现在的 `legacy` 分支），写明每个 PR 的内容、依赖与验收标准。蓝图是唯一规范；本计划只回答“按什么顺序、以什么标准做完”。计划与蓝图冲突时以蓝图为准，并按第 0.3 节先修蓝图。

---

## 0. 总则

### 0.1 分支与 PR 流程

- 目标分支一律为 `main`（2026-12-29 以前叫 `next`，蓝图 9.4）。每个 PR 只做一件事；P0–P5 各步的标题以计划编号开头，例如 `[P0.2] contracts: 全量契约`。
- 每个 PR 合入前必须满足：本 PR 的验收标准全部通过；全仓 `pnpm check`（类型、Lint、单元测试、构建）零告警；CI 全绿；PR 内附一条中文总结评论（做了什么、验收如何证明、对蓝图的修订、遗留到后续 PR 的事项）。
- 阶段准出（蓝图第 10 章的“准出红线”）由每个阶段最后一个 PR 统一验证，并在该 PR 的总结评论中逐条给出证据（测试名、CI 运行链接、数值）。

### 0.2 完成定义（所有 PR 通用）

1. 公共 API 与蓝图契约逐字一致（名称、可选性、只读性、联合成员）。契约的唯一来源是 `@pawge/contracts`，实现包不得重新声明契约类型。
2. 每个实现插拔点的官方实现都跑通 `@pawge/testkit` 中对应的一致性套件（蓝图 1.5、9.3）。
3. 新增运行时代码满足：模块顶层不访问 `window` / `document`（7.5 SSR 安全）；不使用 `innerHTML` / `insertAdjacentHTML` / `eval` / 字符串定时器（2.3）；不注册 `unload` / `beforeunload`（11.1）；隐私静态规则零豁免（唯一白名单见 9.1）。
4. 资源生命周期对称：每个 `addEventListener` / 观察器 / 定时器 / rAF / 锁 / 通道 / 音频节点都有对应释放路径，并由“挂载-卸载零残留”测试覆盖（见 0.5 的 `leakGuard`）。
5. 文档同步：包 `README.md` 写清职责、依赖与插拔点；对外选项变化同步到 `apps/site` 配置参考（阶段 5 前先记在包 README）。

### 0.3 蓝图修订规则

实现中发现蓝图有误或缺漏，在同一个 PR 内先改蓝图再改代码（蓝图 9.4 第 5 条），PR 总结评论里单列“蓝图修订”一节。只涉及工程细节的修订直接做；改变产品行为（用户看得到的表现、默认值、隐私承诺、范围）的修订先在项目线程里请用户拍板。

### 0.4 工具链选型（工程决定，阶段 0 落定后不再更换）

| 项 | 选型 | 理由 |
| --- | --- | --- |
| 运行时 | Node 22 LTS，`engines` 锁定，`.nvmrc` | 与 CI 一致 |
| 包管理 | pnpm 10 workspace，`packageManager` 字段锁版本 | 蓝图 9.1 |
| 语言 | TypeScript 6.0.x，`strict` + `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess` + `verbatimModuleSyntax` + `isolatedDeclarations`，项目引用（`composite`） | typescript-eslint 当前只支持到 `<6.1`；`isolatedDeclarations` 让声明文件可并行生成 |
| 库构建 | tsdown（ESM、`.d.ts`、`sideEffects: false`、显式 `exports`），配 publint 校验产物 | 蓝图 9.1 包要求 |
| Lint | ESLint flat config + typescript-eslint + `eslint-plugin-boundaries`（DAG）+ 自写 `@pawge/eslint-plugin`（隐私与 CSP 规则） | 蓝图 1.3、9.1 |
| 单元测试 | Vitest（`happy-dom` 环境做纯逻辑；涉及布局、WAAPI、Highlight、Canvas 的测试走 Vitest Browser Mode + Playwright Chromium） | 真实浏览器 API 不可模拟 |
| 端到端 | Playwright（Chromium / WebKit / Firefox + iPhone / Pixel 设备描述），CI 中安装三引擎 | 蓝图 9.3 第 2 层 |
| Studio | Vite + React 19（Studio 自身需要 React 来做“高频同步重渲染压测区”） | 蓝图 9.2 |
| 官方站点 | Astro 静态输出（路径式中英双语、无 JS 可读、全部脚本外链以满足严格 CSP） | 蓝图 9.5 |
| 扩展 | 自建 Vite 多入口构建 + 三目标 manifest 生成脚本（不引入扩展框架，避免框架注入额外权限或远程代码） | 蓝图 7.7 |
| 版本 | Changesets，1.0 前不发布（蓝图 9.4 第 4 条），只用于汇总变更日志 | |
| CI | GitHub Actions，工作流在 `.github/workflows/` | |

### 0.5 全仓共用的测试设施（阶段 0 建立，后续各包复用）

- `leakGuard`：包装 `addEventListener`、`MutationObserver`、`ResizeObserver`、`IntersectionObserver`、`setTimeout`/`setInterval`、`requestAnimationFrame`、`requestIdleCallback`、`BroadcastChannel`、`navigator.locks.request` 的计数器，断言挂载-卸载后全部归零。
- `domSnapshot`：对宿主 DOM 树做“字节级”快照（节点、属性、内联样式、`adoptedStyleSheets`、`CSS.highlights`、`getAnimations()`），用于零残留断言（蓝图 5.5 第 8 条、9.3）。
- `fixedClock` / `frameDriver`：可控时钟与按指定帧率推进的帧驱动，用于跨帧率一致性断言。
- `cspPage`：Playwright 夹具，以 `img-src 'none'; style-src 'self'; script-src 'self'; require-trusted-types-for 'script'` 启动测试页。

---

## 1. 阶段 0 的蓝图补全清单（随 P0.2 一并修订蓝图）

通读蓝图后发现以下契约缺口。它们都属于工程细节（不改变用户可见行为），已在 P0.2 内修订蓝图并写入契约：

| 编号 | 缺口 | 修订方案 |
| --- | --- | --- |
| G1 | `StageController` 没有把手势、右键菜单与帧节拍交给 `core` 的出口；`PawgeRuntimeModules.createStage` 也拿不到命中检测与抢占回调，`core` 无法实现 1.4 第 1、4 步与 3.3 的调用链 | `createStage` 增加 `hooks: StageHooks`（`preemptAtPoint`、`hitTestSlots`（返回叠放最上层命中的槽位）、`onInteraction(slotId, event)`、`onMenuRequest`、`onFrame`、`onViewportChange`、`onLifecycle`）；`StageController` 增加 `showBubble` / `hideBubble` / `openMenu` / `closeMenu`（转交 `StageChromeProvider`）与只读 `viewport`（`StageViewportInfo`） |
| G2 | 四级帧率调度器归 `stage`，但没有约定多槽位不同档位如何驱动同一帧管线 | 舞台只跑一个 rAF，节拍取各槽位最高档；`onFrame` 携带“本帧到期的槽位列表与各自 dt”；`hidden` 时停 rAF（11.1 零占用） |
| G3 | `DomSandboxController` 缺少按槽位收紧的入口，无法实现 7.2 第 2、3 条（安全裁决与隐私面纱期间禁用某槽位租约） | 增加 `restrictSlot(slotId, restricted, reason)`：收紧时按 `reason` 即时释放该槽位全部租约，并以 `'safety'` 拒绝新会话（T0 覆盖层技能不经沙箱，因此无需区分“仅覆盖层”档） |
| G4 | 1.4 第 2 步要求快照与本帧滚动对齐，但 `PerceptionController` 只有 `getSnapshot()`，无帧对齐语义 | 增加 `beginFrame(nowMs): PageSnapshot`：应用累积滚动增量与 `effectOffset`，返回本帧不可变快照；空闲重扫仍由感知层自行调度 |
| G5 | 材质推断的归属前后不一：4.3 由感知层输出 `material`，5.7 / 8.5 写成 `kit-skills` 内置“材质推断” | 推断（读计算样式）归 `perception`，反应表与动词过滤归 `kit-skills`；修订 1.5、5.7、8.5 的措辞，两者仍同属“刻意不开放的点” |
| G6 | 阶段 1 准出要求“故障注入后当帧回滚租约”，但 `dom-sandbox` 阶段 2 才实现；`testkit` 只列了存储、音频、漫游三个替身 | `testkit` 增加可记录调用的 `FakeStage`、`FakePerception`、`FakeDomSandbox` 替身（阶段 1 的 core 测试与熔断准出靠它们） |
| G7 | `@pawge/contracts` 规定“0 运行时代码”，但词表（姿态、表情、标记、错误码、舞台标签名）需要在运行时被枚举校验 | `contracts` 仍保持 0 运行时；运行时词表常量放到新包 `@pawge/vocab`（只依赖 `contracts`，`satisfies` 契约类型保证同步），并加入 DAG |
| G8 | 底座词典（熔断提示、菜单项、选目标提示等）的归属未写明 | 归 `core`（`core/src/locales/*.ts`：英文为键集合基准，其余语言以 `Record<BaseMessageKey, string>` 标注，缺键或多键即编译失败，比运行时 JSON 对账更早），站长覆盖经 `PawgeOptions.messages`（新增可选项），构建期与宠物词典一起对账（7.5） |
| G9 | 舞台的 `touchstart` 耗时诊断（3.3）与全局快捷键（3.5、`PawgeOptions.hotkeys`）没有通往 `core` 的出口；效果层“无存活效果自动回收”未约定由谁、何时调用 `releaseIdle` | `StageHooks` 增加 `onDiagnostic(entry)` 与 `onHotkey('toggleVisible' \| 'openMenu')`；`createStage` 增加 `hotkeys` 选项；`releaseIdle` 约定为回收持续 200ms 未申请的效果层、由舞台每拍在 `onFrame` 之后调用、重复调用无副作用 |
| G10 | `PawgeDiagnostics` 需要感知扫描耗时分位数、平台数与变更风暴降级的诊断（4.4、7.4），但 `PerceptionController` 与 `createPerception` 都没有出口 | `PerceptionController.getStats()` 返回 `PerceptionStats`（`scanMsP50`、`scanMsP95`、`platformCount`、`degraded`）；`createPerception` 的依赖增加 `onDiagnostic`；诊断记录统一为 `DiagnosticEntry` 类型（`StageHooks.onDiagnostic` 同用） |
| G11 | 实现内核时发现的五处缺口：菜单“睡觉 / 叫醒”没有对应指令；`SkillFrequency` 与“技能名气泡”开关、`appPages: 'edge'` 无法传到宠物；`avertGaze` 需要“焦点在敏感框内”，快照只给出回避区不给焦点；菜单小红点无字段；记忆导入导出需要文件下载与选择，而内核不碰 DOM | `PetDirectorCommand` 增加 `{ type: 'rest'; asleep }`；`PetWorld.prefs`（`skillFrequency`、`skillNameBubble`、`edgeOnly`）；`signals.focusedAvoidZoneId`（感知层沿焦点祖先链比对已登记回避区，只比对身份）；`ContextMenuAction.badge`；`StageController.saveFile` / `openFile`。另定两条约定：宠物 id `pawge` 保留给内核存放访客偏好，宠物作用域内 `pawge:` 前缀的键保留给内核（首次引导状态）；宠物显示名取宠物词典键 `pet.name`，缺省为 `meta.id`。首次见面引导改由 `core` 统一负责（原列在 P2.2 的 `createModularPet`） |
| G12 | `PawgeOptions.storage` / `storageNamespace` 选择物理后端，但 `PawgeRuntimeModules.createStorage(backend)` 要求调用方先拿到后端：`createPawgeWith` 的自定义模块无从得知该用哪个后端，扩展又要换成自己的后端 | `PawgeRuntimeModules` 增加 `createStorageBackend(preference, namespace)`；内核挂载时按配置创建后端，返回的 `kind` 与偏好不符（含 `'auto'` 落到内存）时发可恢复的 `ERR_STORAGE_FALLBACK`。顶层窗口守卫与 `disabledDomains` 一样放在内核（配置项 `frame`、`allowIframe`），组装根只负责读取环境 |
| G13 | 蓝图 7.4 定义了 `skill` 事件（start / complete / aborted），但 `PetModule` 没有任何途径把技能生命周期告诉内核：内核不理解技能内部，只能轮询 `getInspectState()`，而且分不清完成与中止 | `PetWorld.emitState` 的 patch 增加可选 `skillEvent: { skillId, stage }`，内核收到即发出 `skill` 事件；`createModularPet` 由 `SkillRunner` 自动上报，自定义宠物按需调用 |

| G14 | 2.3 规定所有后端的物理链由 `kit-motion` 提供，但工具包之间不能互引，躯体后端拿不到链 | 契约增加 `PhysicsChainSpec` / `PhysicsChainRoot` / `PhysicsChain` / `PhysicsChainFactory`；`kit-motion` 导出 `createVerletChain`，宠物包组装时注入躯体后端（P3.1 修订） |
| G15 | 2.5.3 台词表里的摸摸、连戳、入睡、醒来、同伴问候、新页面、久别重逢等台词由大脑的情绪与事件触发，但 `MindAdapter.step` 没有说话或发声的出口；`interruptPriority` 的数字方向也没写明，`createModularPet` 与 8.4 的 P0 > P3 相反 | `step` 输出增加可选 `say`（词典键）与 `sound`（微音效预设），`createModularPet` 负责显示与播放；`interruptPriority` 约定为 P 级别本身（0 最紧急），≤ 2 的决策可打断正在进行的技能（P3.2 修订） |
另：`Studio` 使用 React 只限 `apps/studio`；库包零框架依赖。

---

## 2. 包依赖与实施顺序

```text
contracts ─► vocab ─► testkit
    │
    ├─► stage ─┐
    ├─► perception ─┤
    ├─► dom-sandbox ─┤
    ├─► storage ─┤      ┌─► sdk ─► 框架封装 / apps/site
    ├─► audio ─┤      │
    ├─► core ──────────┘
    │
    └─► kit-motion, kit-brain, kit-render-2d, kit-render-3d, kit-skills ─► pets/* ─► sdk(官方宠物入口)
apps/studio 与 apps/extension 依赖以上全部；tools/create-pawge-pet 依赖 pets/dummy-box 模板
```

关键路径：`contracts` → `testkit` → `dummy-box` → `stage`/`perception`/`core` → `sdk` 骨架 → `dom-sandbox` → `kit-skills` → `kit-motion`/`kit-brain`/`kit-render-2d` → 旗舰宠物 → 扩展与站点。`storage`、`audio`、`kit-render-3d` 可与其他包并行。

---

## 3. 阶段 0：工程地基、全量契约与灰盒木偶

### P0.1 工程地基

- 内容：根 `package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json`（第 0.4 节全部严格选项）、`.nvmrc`、`.editorconfig`、`.gitignore`、`LICENSE`（沿用旧仓库许可证）、`README.md`（中英，指向蓝图与本计划）；ESLint flat config：`boundaries` 元素类型按 9.1 目录划分并锁死 1.3 的四条禁令，`@pawge/eslint-plugin` 实现 9.1 隐私规则（封禁 `.value` / `.textContent` / `.innerText` / `.innerHTML` 读取、`document.cookie`、`navigator.clipboard`、`fetch` / `XMLHttpRequest` / `WebSocket` / `sendBeacon`）与 CSP 规则（封禁 `innerHTML`、`insertAdjacentHTML`、`eval`、`new Function`、字符串定时器、`unload` / `beforeunload` 监听、模块顶层访问 `window` / `document`），白名单仅 `packages/dom-sandbox/src/glyph-read.ts`；Vitest 工作区配置；Changesets；CI 工作流（安装、`pnpm check`、Playwright 三引擎缓存）。
- 验收：`pnpm install && pnpm check` 在空仓通过；为每条 Lint 禁令各放一个必须报错的反例夹具（`tools/lint-fixtures/`），CI 断言它们确实报错；CI 在 PR 上运行。

### P0.2 `@pawge/contracts` 与 `@pawge/vocab`

- 内容：逐节落定蓝图 2.1、2.2、2.4、3.2、3.3、4.3、5.4、5.7、5.8、6.1、6.2、7.2、7.4、1.5 的全部类型，按域分文件（`pet.ts`、`modular.ts`、`character.ts`、`stage.ts`、`perception.ts`、`sandbox.ts`、`skills.ts`、`storage.ts`、`presence.ts`、`audio.ts`、`safety.ts`、`sdk.ts`、`runtime.ts`）；第 1 节 G1–G8 的修订同时写入蓝图与契约；`API_VERSION = 1` 以类型字面量 `ApiVersion = 1` 表达；`@pawge/vocab` 导出姿态、表情、接触标记、动词、材质、错误码、安全模式优先级等运行时常量，全部以 `satisfies` 约束到契约类型。
- 验收：`tsc --noEmit` 在 `exactOptionalPropertyTypes` 下零错误；`contracts` 构建产物只有 `.d.ts` 与空 `index.js`（断言 0 运行时代码）；类型测试（`expectTypeOf`）覆盖每个联合类型的穷尽性与可选成员行为；`vocab` 测试断言词表与契约联合类型一一对应（新增成员遗漏即编译失败）。

### P0.3 `@pawge/testkit`

- 内容：各插拔点一致性套件骨架（`describePetModuleConformance`、`describePuppetConformance`、`describeLocomotionConformance`、`describeMindConformance`、`describeSkillConformance`、`describeRenderPipelineConformance`、`describeStorageBackendConformance`、`describePresenceConformance`、`describeChromeProviderConformance`、`describeRuntimeModulesConformance`），每个套件先写入契约本身可直接推出的断言（见第 9 节总表），随实现阶段逐步加深；测试替身：`MemoryStorageBackend`、`SilentAudio`、`NullPresence`（蓝图原列），以及 G6 的 `FakeStage`、`FakePerception`、`FakeDomSandbox`；`createFakeWorld()`（拼装可控 `PetWorld`）；第 0.5 节的 `leakGuard`、`domSnapshot`、`fixedClock`、`frameDriver`。
- 验收：每个套件对一个故意违规的样例实现至少报出一条失败（自测“套件能抓错”）；替身自身跑通对应套件（例如 `MemoryStorageBackend` 通过存储后端套件）。

### P0.4 `pets/dummy-box` 灰盒宠物

- 内容：只依赖 `contracts` 与 `vocab`，自带最小实现：`BoxPuppet`（纯色圆角盒，实现全部必备姿态的可辨差异、表情以眼睛形状区分、按时间点发出接触标记）、`BoxLocomotion`（重力、落台、步行、跳台、拖拽抛掷、视口侧壁；不做 A*，攀爬用直上直下）、`BoxMind`（在平台间随机巡逻、对手势做最小反馈）、`BoxPipeline`（三层 2D 合成的最小版：阴影、躯体、前景）；`CharacterSpec` 按 2.5.1 灰盒参数；中英词典。
- 验收：通过 `PetModule`、`Puppet`、`Locomotion`、`Mind`、`RenderPipeline` 五个一致性套件；在 `createFakeWorld()` 中以 15/30/60/144 fps 各运行 600 秒模拟时间无异常、无 NaN、始终在视口内或处于离屏回归中。
- **阶段 0 准出**：全仓类型编译与边界 Lint 零告警；`dummy-box` 通过契约测试。

---

## 4. 阶段 1：舞台、感知、微内核与组装根骨架

### P1.1 `@pawge/stage`

- 内容：3.1 Shadow 结构（`:host` `!important` 样式、`adoptedStyleSheets` 与 `styleNonce` 回退、打印隐藏）；`SlotSurfaces`（32px 网格、translate3d 定位、`dpr` 上限 2、DPI 自重绑 `matchMedia`、`fxUnder`/`fxOver` 惰性申请与回收、WebGL2 上下文）；3.3 输入管线（捕获阶段命中、按下序列独占与 `click`/`auxclick`/`contextmenu` 吞掉、被动悬停节流、拖拽瞬态捕获与五种复位、唯一非被动 `touchstart`、鼠触分流阈值、双击、抚摸检测）；3.4 模态退让与四级帧率调度（G2）；3.5 无障碍（`aria-hidden`、`role="presentation"`、菜单 `role="menu"` 键盘遍历与焦点归还、`aria-live`）；默认 `StageChromeProvider`（气泡防重叠、菜单、技能盘进度、子菜单、`listbox` 选目标）；`pickTarget` 拦截层；隐私面纱 `setSlotVeil`；单例握手（3.1 第 3 条）。
- 验收：`describeChromeProviderConformance` 通过；Playwright：空白处点击/滚动/选字 100% 到达宿主；按在宠物上的序列宿主零事件；拖拽横穿跨域 iframe 松手即放开（三引擎）；触屏在宠物上拖不滚页、在空白处正常滚动；`dpr` 切换后画布物理像素正确；严格 CSP + Trusted Types 下挂载零报错；`hidden` 档 0 rAF；`leakGuard` 归零。

### P1.2 `@pawge/perception`

- 内容：4.1 只读空闲批处理（600 候选、8ms 截断、`requestIdleCallback` 回退）；敏感分级与 `isTyping`；4.2 五大拓扑（滚动容器树与 O(k) 增量、`sticky`、Open Shadow 递归与 closed 盒、活跃媒体、SPA 路由代数）；4.3 快照全部字段（含 `domCapabilities` 预检与材质推断，G5）；4.4 五类脏区信号、变更风暴降级、应用型页面判定、`LeaseGeometryView` 冻结；4.5 全部 `data-pawge-*`；`beginFrame`（G4）。
- 验收：Vitest Browser Mode 夹具页覆盖每种拓扑并断言几何（误差 ≤ 0.5px）；`sticky` 两态切换；嵌套滚动后被裁平台 `walkableSegments` 归零；扫描 P95 ≤ 8ms（2000 节点夹具，CI 记录数值）；隐私：`Object.defineProperty` 拦截 `value`/`textContent`/`innerText` 读取，整个扫描期间读取次数为 0；变更风暴夹具（每秒 1 万次变更）触发降级并在平息后恢复。

### P1.3 `@pawge/core` 微内核

- 内容：`ElementRegistry`（`WeakRef`、`sweepDisconnected`）；1.4 五步帧管线；槽位管理与 `maxPets`（`ERR_SLOT_LIMIT`）；7.1 六步热切换与 `setVariant` 简化事务；7.2 `SafetyGovernor`（优先级、能力开关、自治宠物 300ms 合规与面纱）；7.3 `SlotCircuitBreaker`（全部入口包裹、异步拒绝捕获、当帧回滚、3s/3 次跳闸、跳闸气泡与“重新召唤”、二次跳闸不再提供）；环形诊断（50 条）；i18n 回退链与底座词典（G8）；标准菜单组装（3.2 表）；技能盘与选目标调用链（5.8）；`PawgeDirector`（7.4）；事件总线（`PawgeEventMap`）。只 import `contracts` 与 `vocab`。
- 验收：全部用 testkit 替身测试：熔断（同步抛错、异步拒绝、`onFlush` 回调抛错）当帧调用 `rollbackSlot('fault-circuit')`、3s 内第 3 次跳闸、宿主 `window.onerror` / `unhandledrejection` 计数为 0、同屏健康槽位帧数不受影响；热切换六步顺序断言（调用序列快照）与 `mount` 失败回滚旧宠；安全裁决优先级真值表全覆盖；`describeRuntimeModulesConformance` 对替身通过。

### P1.4 `@pawge/sdk` 组装根骨架

- 内容：`createPawgeWith(modules, options)`；`PawgeOptions` 解析与默认值（7.4）；浮层合成（部分覆盖沿用默认、`chrome: false` 为静默浮层）；顶层窗口守卫（`ERR_IFRAME_SKIPPED`）；挂载幂等与引用计数（7.5）；`privacy.disabledDomains`。sdk 生产代码不能依赖 testkit（DAG），因此使用官方默认模块的 `createPawge` 推迟到 P3.8 五域齐备后提供，阶段 1、2 的 Studio 与测试经 `createPawgeWith` 注入替身。
- 验收：React StrictMode 式“挂载→卸载→再挂载”只有一个舞台；SSR：Node 中 `import` 全部包不抛错；重复加载两份 SDK 发 `ERR_STAGE_CONFLICT`。

### P1.5 `apps/studio`：复杂拓扑试验场

- 内容：Vite + React 工作台壳（面板布局、宠物选择、调试开关）；9.2 第 1 条试验场页（吸顶栏、`sticky` 分组、双栏独立滚动、Open Shadow 组件、跨域 iframe 拖拽带（本地第二端口模拟跨域）、客服球、敏感框、原生与自定义弹窗、播放中视频、React 高频重渲染区）；分层画布包围盒叠加显示。
- 验收：Playwright 以试验场为夹具跑 P1.1、P1.2 的回归。
- **阶段 1 准出**（在 P1.5 总结中逐条举证）：复杂嵌套滚动、跨域 iframe 拖拽穿越、自定义弹窗幕后退让、严苛 CSP 四类场景三引擎全绿；单次扫描 ≤ 8ms；故障注入当帧回滚、3s 内 3 次跳闸卸载该槽位，宿主 `window.onerror` 为 0。

---

## 5. 阶段 2：DOM 事务沙箱与技能引擎

### P2.1 `@pawge/dom-sandbox`

- 内容：根控制器与槽位门面、`setSlotRestriction`（G3）；互斥租约；`DomFxSession`（每会话 ≤ 4 租约、全页 1 会话、自主 60s 滑窗 ≤ 4、点播排队与 `retryAfterMs`）；T1 `CompositeLease`（WAAPI 保持型效果、`composite: 'add'`、独立变换属性回退 `transform`、`play()`）；T2 `GlyphLease`（`TreeWalker` + `Intl.Segmenter` 字素、活动 `Range`、共享 `Highlight`、`adoptedStyleSheets` 只追加与被挤掉检测、Open Shadow 引用计数、纯色遮罩回退、适用条件判定）；T2 `RegionLease`（画布复绘与样式内联克隆的全部过滤规则）；5.5 全部八条（禁碰名单、六类用户事件抢占、元素级 `MutationObserver`、`!important` 覆盖与 `oncancel`、环境变化、时限、光敏频率校验、复原自检）；`glyph-read.ts` 为唯一隐私白名单模块。
- 实现说明（不改契约，均在蓝图语义之内）：
  - 变换系属性（`translate` / `rotate` / `scale` / `transform`）统一折算成一条 `transform` 函数列表，以 `composite: 'add'` 追加在宿主变换之后；宿主的独立变换属性与自身 transition 原样保留，`transformOrigin` 用一对平移包住自身变换实现，不改写宿主的 `transform-origin`。亮度系属性（`opacity` / `filter` / `clip-path`）以 `replace` 施加。
  - 光敏校验的“大幅翻转”按极值计：亮度相对上一个极值变化 ≥ 0.5 记一次，同向继续变化时极值跟着推进，因此小步慢爬累计的大变化同样计入；超限的值被收拢（不拒绝），大面积目标只能缓变。
  - 含 SVG 图标的简单盒改用样式内联克隆（画布复绘无法在严格 CSP 下安全栅格化 SVG）；克隆体内引用本页符号的 `<use href="#id">` 被换成符号内容的副本，因为 Shadow 中无法跨树解析 `#id`。
  - 工厂选项（非契约）：`selfCheck`（复原自检，残留记入诊断 `DOM_SANDBOX_RESIDUE`）、`onDiagnostic`、`highlightApi: false`（强制走纯色遮罩回退，供 Studio 降级演示与测试）。
- 验收：一致性与零残留：每种租约签发→释放后 `domSnapshot` 与签发前恒等；React 19 / Vue 3 夹具组件每秒 20 次同步重渲染期间签发并持有租约，框架零报错，租约以 `host-mutation` 让位；`Ctrl+C` 复制内容与原文逐字节一致；宿主重设 `adoptedStyleSheets` 后文字租约以 `host-override` 干净释放；`preemptAtPoint` 同步回滚（同一事件回调内断言）；三引擎降级路径（Firefox 无 Highlight 时走遮罩或降级）。

### P2.2 `@pawge/kit-skills`：技能机与 `createModularPet`

- 内容：`SkillRunner`（`AbortController` 五阶段协程、`SkillExecutionContext` 全部成员、`waitForMarker`、渲染层与 16 个 FIFO 印记池、`allowedTier` 计算与降级阶梯）；`createModularPet`（2.2 组装、1.4 第 4 步内部顺序：安全裁决→Mind→技能→运动 120Hz→管线；变体切换；`getSkillStates`、`getTargetCandidates`）；材质反应表与动词过滤（5.7 全部四条规则，含锚定平台规则）；`SkillFrequency` 与静默时机（5.8）；`SkillReadiness` 就绪表；双击招牌技能。
- 验收：`describeSkillConformance`：任意毫秒 abort 后无残留租约、无残留渲染层、协程 Promise 结算；降级阶梯在四档 `domEffects` × 减动效 × 安全模式组合下都走到一个有完整表现的分支（真值表测试）；打扰配额计数测试；`dummy-box` 改为经 `createModularPet` 组装后仍通过阶段 0 全部套件。
- 实现说明：
  - 技能时间只随 `step(dt)` 前进（宠物降帧、暂停时技能同步停住）；中止时效果、道具层、印记释放与 `rollbackMine` 当帧完成，不等协程退栈，新协程要等旧协程结算后才开始；中止后 2s（真实时间）仍未结算按故障交给槽位熔断器。
  - 自主施放只能选就绪表中 `ready` 的技能（频率、静默时机、冷却、安全裁决、配额、适配度、材质过滤全部满足）；外接大脑 `plan()` 的结果同样经就绪表复核，不就绪即丢弃。
  - 点播不受频率与静默时机限制；会话被占时排队并提示“稍等”，10s 内未轮到则摊手放弃。
  - 引擎通用台词与原因文案（`kit.skill.*`、`kit.target.*`）由 `createModularPet` 并入宠物词典，宠物同名键优先。约定台词键 `line.thrown.dizzy`：词典里有就在被用力抛出后说。
  - G13：技能生命周期经 `emitState` 的 `skillEvent` 上报给内核。

### P2.3 `kit-skills` 六大互动组件 + `dummy-box` 每动词最小技能

- 内容：`DomElasticReactor`、`PaperCornerFolder`、`PhysicalGlyphToy`、`RegionLiftActor`、`LensMagnifier`、`PlatformDecalProjector`（8.5），各含完整降级分支与光敏校验；`dummy-box` 新增 8 个最小技能（每动词一个，`trigger: 'both'`）。
- 验收：每个组件在每档 `allowedTier` 下的表现录制像素采样断言；锚定平台上只允许 `press` / `bump` 的规则测试；`effectOffset` 使宠物随按钮下沉不离台。
- 实现说明：
  - 统一入口 `createSkillEffects(ctx)`：一次施放共用一个效果会话（惰性打开，打扰配额在此执行），按“施放许可 × 目标能力 × 材质”裁决每个动词的实际等级；租约被拒或中途让位（用户触碰、策略收紧、宿主改写）时当帧切到下一级分支收尾，绝不空转。
  - 合成层效果全部逐帧 `lease.set()` 驱动（弹簧、翻折量、镜片位置都随宠物物理实时变化），不用一次性 `play()`；材质弹簧取自反应表，振幅再乘体重系数 `heightPx / 72`。
  - 不形变的材质（玻璃、地面）即使允许合成也只在覆盖层表现（流光、印记）。
  - 测试在 Vitest Browser Mode 下跑：覆盖层在真实画布上逐帧采样像素，合成层断言替身沙箱记录的样式，代理体断言每帧位姿（归位最后一帧与原位中心对齐后才释放）。
  - `effectOffset` 让宠物随按钮下沉不离台：需要真实感知 + 沙箱 + 运动三者联动，放到 P2.4 的 Studio 端到端用例里验收。
  - 放大镜原按蓝图对真实元素施加 `scale` + 圆形 `clip-path`，镜片以外的部分在表演期间整块不可见（代码块只剩镜片里一圈字）。2026-12-21 复审定为缺陷：改为只在覆盖层画镜片、镜框和朝向宠物的镜柄，不再动真实元素；镜片缺省在宠物头顶那一段来回扫。

### P2.4 Studio 技能检视台与 Chaos Monkey

- 内容：9.2 第 4、5 条（材质与可用动词逐平台标注、任意技能 × 目标 × 档位一键施放与降级链演示、选目标与键盘选目标走查、混沌注入器）。
- **阶段 2 准出**：Chaos 套件（React 每秒 20 次重渲染被抠字标题 + 随机点击 + `Ctrl+C` + 拎起打断，连续 100 次深度技能）0 框架报错、复制 100% 完整、卸载后 `domSnapshot` 恒等，三引擎跑通。
- 实现说明：
  - Studio 改用真实 `createDomSandbox`（开启自检）与真实感知，宠物为 `dummy-box` 正式配置加一个仅 Studio 使用的混沌抠字技能（`studio-chaos-pluck`，冷却 0，从标题抠一个字再放回）。
  - 技能检视台：技能 / 目标 / 四档策略下拉、一键施放并显示降级结果、降级链逐档演示、选目标走查（含键盘）；调试覆盖层新增“材质”开关，逐平台标注材质、可用动词与能力。
  - 混沌注入器 `runChaos`：每 220ms 随机执行一次复制校验（`execCommand('copy')` 对比 `textContent`）、随机点击或拎起打断；施放被拒（宠物被拎着或在空中）时最多重试 4s，不计为失败。
  - `domSnapshot` 跳过舞台宿主与标记 `data-studio-volatile` 的区域（控制面板、调试层、高频重渲染格子），只比较宿主页面本身。
  - `effectOffset` 端到端用例：把宠物放到 `#pg-press` 按钮上，施放 `press`，逐帧比较脚底与按钮顶边；容差为“当帧按钮位移 + 1px”，因为宠物位姿取自上一帧的感知快照，存在一帧滞后（约 2–3px），留作最终汇报的设计确认项。
  - 隐私规则 `no-host-content-read` 对 `apps/studio/**` 豁免：Studio 是宿主页面本身，混沌校验需要读自己的文字。

---

## 6. 阶段 3：运动、大脑、渲染后端、存储、漫游与音频

各 PR 之间无相互依赖，可并行；每个 PR 都以“替换 `dummy-box` 中对应自带实现后 `dummy-box` 仍通过全部套件”作为集成验收（替换只发生在测试组装中，`dummy-box` 正式代码保持自带实现，供脚手架模板使用）。

| PR | 包 | 内容要点（均以蓝图对应章节为准） | 验收要点 |
| --- | --- | --- | --- |
| P3.1 | `kit-motion` | 8.3：120Hz 累加器与插值、基准参数表、`SmartSpawnSolver`、72px 软排斥与预约栖息点、Verlet 物理链（只旋转不拉伸、情绪耦合）、四段攀爬、滚动感知 A*、2.5s 离屏回归、拖拽钟摆、`effectOffset` 叠加、`peek` | `describeLocomotionConformance`；15/30/60/144/240fps 弹道逐点一致（误差 ≤ 0.5px）；出生不落在 `avoidZones`；多宠不重叠 |
| P3.2 | `kit-brain` | 8.4 全部数值：四维内驱微分、性格、交互响应表、刺激池、作息曲线三模板、离线补算、防往复记忆、`RoutineChain`、10 意图 Utility AI（迟滞、Softmax）、P0–P3 仲裁、社交与久别重逢、可选 `plan()` 的超时与丢弃规则 | `describeMindConformance`；数值表逐项单测；24h 模拟零死循环（同一意图连续占用上限断言）；`plan()` 返回不就绪技能被丢弃 |
| P3.3 | `kit-render-2d`（管线与共享助手） | `Canvas2DPipeline` 五个 Pass、`createFxLayers()`、`GazeAndTurnSolver`、`ExpressionBlender`、`PaletteRemapper`、`SpriteAnimator`、`ParticlePool`（零 GC）、`HitTestHelper` | `describeRenderPipelineConformance`；`destination-out` 遮挡像素采样；静止时只剩 `body` 层 |
| P3.4 | `kit-render-2d`（四种躯体后端） | `ProceduralVectorPuppet`、`RigPuppet` + `RigPack` 格式与校验、`PixelPuppet` + `PixelPack`（位打包、调色板插值、像素吸附）、`AtlasPuppet` + `AtlasPack`（构建期内联、`createImageBitmap`） | 四个后端各通过 `describePuppetConformance`（必备姿态、标记、回退链、`getPaintBounds` 语义）；严格 CSP 下零图片请求 |
| P3.5 | `kit-render-3d` | `WebGLBodyPipeline`（接收 `fx`）、`ToonGltfPuppet`（`.glb` 内联、Toon 着色、法线描边、骨骼、形态键、深度遮挡面片、射线 hitTest、上下文丢失恢复） | `describePuppetConformance`；`webglcontextlost` 注入后恢复；底座与 2D 包零 three 依赖（依赖图断言） |
| P3.6 | `storage` | 6.1 信封、三后端与 `auto` 回退、修订号比较写入与合并、迁移管线、导入校验全部规则、落盘节奏；6.2 `WebLocksPresenceAdapter`、主权规则、同标签接力 `sessionStorage`、bfcache 友好 | `describeStorageBackendConformance`、`describePresenceConformance`；Playwright 多页：强关主权页后 `< 50ms` 接管；bfcache 资格断言（`pageshow.persisted`）；导入畸形包全部拒收且原记忆不变 |
| P3.7 | `audio` | 6.3：单 `AudioContext` 惰性生命周期、九个配方、全局约束（-18 dBFS、4 复音、60ms 间隔、±4% 抖动）、四重静音、宠物音色 | `OfflineAudioContext` 渲染断言峰值与时长；静音信号真值表；`unmount` 后 `close()` |
| P3.8 | `sdk` 接入正式实现 + Studio 美术台与多宠台 | `createPawge` 使用正式五域；Studio 9.2 第 2、3 条（帧率模拟、24h 滑块、缩放模拟、后端对比台、SVG / Aseprite / glTF 导入与 `RigPack` 编辑器） | Studio 对比台能并排展示四种 2D 后端的 `dummy-box` 化身 |

- P3.1 实现说明：
  - 寻路边共四种：走下台沿、跳跃、元素侧壁四段攀爬、爬视口侧壁再侧跃。最后一种是实现中补的：真实页面里常有悬在半空、侧壁底端离地很远的卡片，只靠元素侧壁攀爬与 2.2 倍身高的跳跃够不着；桌面宠物“爬屏幕边”是公认的自然动作，因此把视口侧壁（`walls` 中不带 `platformId` 的两面）作为可攀爬的墙。属于工程补全，不改变产品承诺。
  - 向上跳不从目标台面正下方穿板，而是从目标侧边起跳落到台沿上。
  - 物理链按 G14 经契约注入躯体后端；链的根节点按子步发生时刻在两帧之间插值，使链尖轨迹与帧率无关。
  - 集成验收：`pets/dummy-box/test/kit-integration.test.ts` 维护“正式实现替换表”，每个阶段 3 PR 往表里加一行；dummy-box 换上 `kit-motion` 后通过宠物一致性套件与 600s 自主生活。

- P3.2 实现说明：
  - G15：大脑经 `step` 输出 `say` / `sound`，`createModularPet` 负责显示台词（词典里没有的键静默忽略）与播放音效；`interruptPriority` 明确为 P 级别（0 最紧急），≤ 2 的决策可打断技能（此前 `createModularPet` 的方向与 8.4 相反，已改正，灰盒大脑同步调整）。
  - 熟睡时轻抚与悬停不再叫醒宠物（`createModularPet` 原先任何手势都会叫醒，与 8.4 交互响应表不符）。
  - 首次见面的 `line.hello.first` 在内核引导气泡（6s）之后再说，避免两个气泡互相覆盖；离开 ≥ 4 小时回来说 `line.hello.again`。
  - “同一意图连续占用上限”定为 150s（睡眠除外，睡眠另有 10h 上限）：超过后该意图得分打三折，24h 模拟断言没有任何非睡眠意图连续占用超过上限。
  - 外接大脑的 `plan()` 超时与丢弃规则已在 P2.2 的 `createModularPet` 实现并测试；`LifeMind` 本身不实现 `plan()`（官方宠物不联网，第 11.3 节）。

- P3.3 实现说明：
  - 效果层（`fxUnder` / `fxOver`）独立成 `createFxLayers()`，`Canvas2DPipeline` 与 3D 的 `WebGLBodyPipeline` 共用，保证同一宠物换后端时道具与粒子表现一致。
  - 遮挡终裁顺序：先擦探头目标卡片（只擦 `peek` 指定的那一张），再擦与各层相交的 `alwaysFront` 吸顶元素；均为 `destination-out` 圆角矩形，按元素圆角擦除。
  - 粒子样式字符串在每批发射时预先算好，绘制阶段不拼字符串，保证零分配。
  - 集成验收：替换表新增 `kit-render-2d` 一行（dummy-box 换上 `Canvas2DPipeline` 仍通过宠物套件与 600s 自主生活）。

- P3.4 实现说明：
  - 四个后端共享 `PuppetBase`，契约之外只新增工具包内部的资产格式（`RigPack` / `PixelPack` / `AtlasPack` v1），三者各有完整校验器，Studio 导入（P3.8）复用。
  - 接触标记统一由片段时钟发出：步态类片段（walk / run / climb）的片段时间直接取运动层的 `gaitPhase`，因此落脚标记次数与帧率无关（测试覆盖 30 / 60 / 144fps）。
  - 视线偏移在基类换算到角色局部空间（朝左镜像时水平取反），后端不必关心朝向。
  - 像素后端的像素块边长取 `round(pixelScale × scale)` 屏幕像素，与管线 Pass 1 的原点吸附一致；像素风关闭挤压形变与倾斜，冲量改为整像素弹跳。
  - 图集后端的“构建期内联”在资产层面表现为 `image.data` 只接受 base64 / ArrayBuffer，校验器拒收 URL 与 `data:`；构建插件随 Studio 导出（P3.8）提供。
  - 集成验收：替换表新增“矢量躯体 + kit-motion 物理链”一行。

- P3.5 实现说明：
  - 不引入 three，自带最小 WebGL2 渲染器：顶点在 CPU 上完成蒙皮、形态键与投影，同一组屏幕坐标同时用于绘制、射线拾取（投影三角形）与包围盒，三者天然一致；宠物网格只有几百到几千个顶点，CPU 开销可忽略。依赖图检查新增“全部工作区包零 three 依赖”的断言。
  - 相机：28° FOV，透视中心与地面齐平。这样地面上的点无论前后都恰好落在输入的地面线上，脚底不会因透视浮起或下沉（统一原点约束在 3D 下精确成立）。
  - 接触阴影在躯体之后绘制，深度放在最远处、经深度测试只落在躯体与遮挡框之外，结果与 2D 管线“先画阴影”一致，又不必让躯体后端知道阴影。
  - 视线与转身、表情与眨眼、色板映射三个助手是 `kit-render-2d` 的同源副本（工具包不互引）；依赖图检查逐字比对两边正文，防止漂移。
  - `extras.pawge` 约定（姿态片段、标记秒数、表情三种实现方式、视线节点、物理链骨骼、描边宽度、色阶数）写在 kit-render-3d 的 README；Studio 导入 glTF 时用 `inspectGlb` 一次列出全部结构问题。
  - `buildPlaceholderGlb(character)` 按角色规格生成完整占位角色，供 Studio 对比台（P3.8）与脚手架使用。
  - 集成验收：替换表新增 `kit-render-3d` 一行（dummy-box 加一套 toon3d 皮肤，换上 `ToonGltfPuppet` + `WebGLBodyPipeline({ fx: createFxLayers() })` 仍通过宠物套件与 600s 自主生活）。真实 WebGL2 的绘制、遮挡、阴影、拟态变色与上下文丢失恢复在 kit-render-3d 的浏览器测试里三引擎验证。

- P3.6 实现说明：
  - 合并规则“数值取较新、计数取较大”落实为：字段名以 `count` / `counts` / `total` / `visits` / `times` 结尾的视为计数取较大值，其余取本次写入（本次写入就是较新的一方）。
  - 重置防回写：`clear()` 不删除状态键，而是写入一条空载荷的墓碑，其他标签页仍在运行的旧实例看到墓碑后拒绝写入，避免把旧记忆写回来。
  - 非主权标签页只拦 `writeState`；条目（访客偏好、引导状态）在任何标签页都能写，因为它们由访客当场操作产生。
  - 漫游移交是定向的：交接包带接收方标识。队列里排在请求方之前的标签页拿到锁后若发现交接包不是给自己的，会在 16ms 内让出并排回队尾。
  - 往返缓存：Playwright 下的无头 Chromium 不做往返缓存还原（`notRestoredReasons` 为 `masked`），因此 e2e 断言资格条件本身（无 `unload` / `beforeunload`、`pagehide` 后不持锁不排队），`pageshow.persisted` 的恢复路径由单测覆盖。
  - 内核定期落盘间隔由 60s 改为蓝图 6.1 规定的 15s。正式存储与漫游接入 SDK（含 `onTransferOut` / `onTransferIn` 与整页跳转接力）在 P3.8 完成。
- P3.7 实现说明：
  - -18 dBFS 峰值约束由主输出链保证：主增益 → 压缩器 → 软削波天花板 `C·tanh(x/C)`，任意叠加都不越过天花板；离线渲染逐样本断言。
  - 用户手势激活优先读 `navigator.userActivation.hasBeenActive`，不支持时才挂一次性被动监听，上下文创建后即移除。
  - 呼噜续长：同一槽位在呼噜未进入释放段前再次 `playPreset('purr')` 只延长当前声音（不占新复音），单次封顶 2s，之后的抚摸重新开始一段。
  - `tongue` 在同一槽位上交替伸出与收回；契约无需新增参数。

- P3.8a 实现说明（正式 `createPawge` 与漫游接线）：
  - `createPawge(options)` 组装官方五域：舞台、感知、DOM 沙箱（`debug` 时开自检）、存储与 Web Locks 漫游（共享 `storageNamespace`；roaming 模式下只有主权页写宠物状态）、合成音频，以及 `sessionStorage` 整页跳转接力。`createDefaultModules()` 单独导出，供需要替换个别底座的宿主在其上覆盖。
  - 契约补充（均写回蓝图）：`PresenceAdapter.onPrimaryChange` / `requestPrimary`，`StageController.setSlotParked`，`LocomotionAdapter.exitThroughEdge` / `enterFromEdge`，`MindAdapter.adoptLiveDrives`，`PawgeRuntimeModules.sessionRelay`，`LocomotionSnapshot.roam`。
  - 非主权标签页“零开销”落实为停放：槽位容器 `display: none`、不参与帧调度（全部停放时舞台不跑 rAF）、感知暂停；宠物模块与内存状态保留，拿回主权立即续上。没有改成卸载宠物，因为重新加载会丢掉未落盘的状态并多一次资源加载。主权变化由 `onPrimaryChange` 推送（帧循环停了也能及时恢复），内核推迟一个微任务再决定入场方式，因为后端在交出主权的同一调用里紧接着交付交接包。
  - 离场：页面可见时每只宠物经 `roamExit` 跑出边缘；离边缘太远时提速到 1.8s 内跑完，但不超过奔跑速度 3 倍，保证落在内核 2.5s 的等待之内。页面不可见、隐藏或暂停时没有观众，跳过动画直接打包。
  - 移交没有成行（接收页中途关闭）或主权回到本页却没有交接包时，走出去的宠物从离开的边缘原路走回。
  - 非主权页菜单只有“它在别的标签页 / 叫它过来”与设置；点击“叫它过来”经 `requestPrimary` 发出请求（与焦点请求共用 3s 间隔）。
  - Studio 新增 `roam.html`（正式 `createPawge` + 换上 kit-motion 与 kit-brain 的 dummy-box），e2e 三引擎验证单主权、停放、菜单叫来、关闭接管与整页跳转接力。

- P3.8b/c 实现说明（Studio 多宠与模拟台、美术与后端对比台）：
  - 试验场改用正式 `createDefaultModules({ debug: true })`，只把舞台时钟换成可限帧的模拟时钟；模拟台提供 15 / 30 / 60 / 144fps 上限、24h 本地时刻滑块（经 `localHour` 注入心智层）、`visualViewport` 缩放模拟，以及“同一场景在各帧率下的轨迹偏差”对比（每 1/3s 采样，与 144fps 比较）。
  - `kit-render-2d` 新增并导出占位资产生成器 `buildPlaceholderRigPack` / `buildPlaceholderPixelPack` / `buildPlaceholderAtlasPack`（覆盖全部核心与动作姿态，私有姿态沿用 idle），对比台、脚手架与测试共用；原测试夹具改为薄包装。
  - 对比台 `art.html`：四种 2D 后端并排（80 / 120 / 240px × 亮暗 × 剪影），单后端的全部姿态 / 全部表情矩阵。一个 rAF 驱动全部格子；脚底原点吸附到整设备像素，与渲染管线一致，像素后端无接缝。
  - 导入约定：SVG 部件的图形 id 写成 `附件名@骨骼`（或 `附件名__骨骼`），画板底边中点为脚底、画板高度对应 `heightUnits`，颜色映射到最近的色板令牌并提示不精确的映射；`<style>` 类规则与 `style` 属性改写为演示属性（页面在 `style-src 'self'` 下），脚本、事件属性与外链一律去掉。Aseprite 导出选 Hash / Array 并勾选 Tags：标签名即姿态，`reverse` / `pingpong` 展开，标签 User Data 写接触标记（`footDown:0,2`），名为 `blink` / `expr-<表情>` 的单帧标签作叠加层。glTF 用 `inspectGlb` 做结构检查，通过后可原样导出。
  - 编辑器：骨骼树 + 数值编辑（位置、旋转、长度、缩放），片段时间轴拖动（从头以 1/120s 子步重放，时间驱动片段才能对上），旋转关键帧增删；每次编辑过完整校验器，合格才替换预览，不合格保留上一份合格资产并列出问题。
  - 导出：RigPack / PixelPack / AtlasPack JSON（图集图片内联 base64，与校验器拒收 URL 的约束一致）与 glb 原文件。3D 后端不放进 2D 对比台，3D 预览留给 P4.1 选型对比。

- **阶段 3 准出**：跨刷新率物理一致；24h 自主生活零死循环零卡死；强关漫游主权页 `< 50ms` 接管；跨版本迁移与重置防回写全绿。

---

## 7. 阶段 4：两只旗舰宠物

> 以下是第一版的记录。两只宠物 2026-12 整体重做过，素材、动作和技能以 [`ART_DIRECTION.md`](ART_DIRECTION.md) 为准；`gen-bookmark-design.ts`、`src/art/design.ts`、`src/art/clips.ts` 等文件已不在仓库里。

### P4.1 书签精灵后端选型

- 内容：按蓝图 2.4 第 8 条与第 10 章阶段 4，在 Studio 对比台以同一角色并排做 2D 骨骼、程序化矢量、3D 平面化三套候选，按 2.4 美术底座八条约束自检。
- **需用户拍板**：选定哪套为 `defaultVariant`、哪些保留为皮肤（审美决定）。届时在线程中给出对比截图与录屏并发决策卡。
- 实现说明（P4.1）：
  - 美术来源：旗舰宠物一律沿用旧 main 的原设定（2026-12-16 用户确认），不按蓝图文字重画。原设定（四张设定图与 `petpack.json`）已移入 `pets/bookmark/design/`。`apps/studio/scripts/gen-bookmark-design.ts` 把它换算到角色空间，生成 `src/art/design.ts`，三套候选共用这一份几何。
  - 换算规则：站立高度（地面到纸签顶）为 72，色板取原设定数值。五官、眼皮、眉毛和嘴型按旧渲染器的表情参数预先展开成静态图元；蓝图词表里原设定没有的表情，按同一参数语法补齐。
  - 渲染底座的增量：
    - RigPack 附件颜色可写 `#rrggbb` 固定色，用于眼白、回形针、腮红和口腔，不参与映射。
    - 暗色主题的描边至少提亮 18%，仍不足 3:1 时自适应提亮到达标（蓝图 2.4 第 3、5 条已同步修订）。
    - 配饰不计入碰撞框，只计入绘制包围盒：2D 用 `RigSlot.accessory`，3D 用材质 `extras.pawgeAccessory`。回形针因此不算进 `heightPx`。
    - 3D 后端在 `sleep` 姿态下始终闭眼，与 2D 后端一致。
  - 留给 P4.2：转身视角（3/4、侧面）的多视角附件、私有姿态片段、技能动作。目前私有姿态沿 fallback 回退。

### P4.2 `pets/bookmark` 完整实现

- 内容：2.5 全部角色设定、私有姿态与表情、台词（每键 ≥ 2 条变体，中英）、六个技能（5.9）及降级链、音色、伴读性格。
- 验收：通过全部宠物套件；每个技能在四档 `domEffects` 下都有完整表演；双主题与三档尺寸剪影检查通过。
- 实现说明（P4.2）：
  - 标准是蓝图，旧 main 只作参照（2026-12-16 用户确认）：技能 id、台词键与首条、性格数值按蓝图 2.5 / 5.9；旧包只借用外观与表演灵感（回形针弯成镜环、丝带扫过划线、珊瑚红印泥）。
  - 台词变体：`键`、`键#2`、`键#3`… 存在同一词典；`core` 的气泡在同一语言内随机选一条、不连续重复，并支持插值参数（蓝图 2.1 `bubble.show`、2.5.3 已同步）。
  - 引擎文案的角色化：技能机优先说宠物的 `line.skill.*`，`{verb}` 取 `verb.<动词>`；被拎起打断正在表演的技能时说 `line.skill.interrupted`。`createModularPet` 另按约定说 `line.hint.first` / `line.privacy.cover` / `line.roam.leave`。
  - 组装层增量（蓝图 2.2 已同步）：`ModularPetConfig.poseStyle` 让通用姿态按概率换成私有姿态；`voice` 叠加宠物音色；`createRenderPipeline(variantId)` 换皮时按方案的 renderMode 重建管线。
  - 2D 骨骼：`RigSlot.viewTransform` / `RigChain.viewTransform` 在根空间压窄纸身、移动五官、正侧面裁掉远侧眼，丝带结随转身转到背后；四个私有姿态与技能用到的十个动作姿态手调（`src/art/clips.ts`）。沿 fallback 回退到 `sleep` 的私有姿态在 2D / 3D 后端都闭眼。
  - 修正：朝左时物理链的静止弯曲角不反向，丝带会朝错误一侧卷成一条横线；`PhysicsChainRoot.mirror` 修复。
  - 角色规格校验：描边只要求对白底 >= 3:1，暗色主题由运行时自适应提亮保证（与蓝图 2.4 第 3 条一致）；动作姿态的回退链补到必备姿态。
  - 验收：宠物套件与六个技能的一致性套件；六技能 × 四档 `domEffects` 的单元测试与 Studio 真实 DOM e2e（检视台里书签精灵冷却清零以便逐档走查；荧光划线只自主施放，由单元测试覆盖）；`test/silhouette.test.ts` 在 #fff / #111 两种背景 × 80 / 120 / 240px 下检查全部姿态的轮廓对比度，四个私有姿态的剪影与站立明显不同。
  - 程序化矢量与 3D 平面化两套皮肤的私有姿态沿 fallback 回退（默认方案 2D 骨骼完整实现）。

### P4.3 `pets/chameleon` 完整实现

- 内容：`PixelPuppet` 方案、炮塔眼、调色板插值拟态、六个技能、怕生性格、`tongue` 招牌音。
- 验收：同 P4.2。
- 实现说明（P4.3）：
  - 美术沿用旧 main 的像素变色龙（`drawPixelChameleon`）移植为 TS，写调色板索引；为满足蓝图 `heightPx 64` 整体缩到 0.76 倍，帧 72×72、`pixelScale 2`、8bpp、20 色（14 色随令牌插值，6 色固定）。`accent` 按蓝图取亮绿，不沿用旧稿珊瑚色。
  - `PixelPack` 增量（蓝图 8.1 已同步）：多眼 `eyes`、表情的 `over` / `pupils` / `mouth`、`paletteSweepSec` 扫色拟态，片段逐帧 `look` / `eyes` / `mouth`；`PaletteRemapper.goal()` 公开过渡目标色。
  - 暗色描边自适应提亮留 1% 余量（2D / 3D 同源副本同步），修正 8 位取整后对比度停在 2.99 的情况。
  - 六个技能按蓝图 5.9：拟态（染成脚下表面色，持续 5s 后复原）、舌拉控件、舌摘标题字、背走小徽章（面积 ≤ 160×90）、卡片间跳跃与蜕皮仅自主施放；舌头是宠物自带的前景道具层。
  - 怕生：自定义意图 `hideAndPeek` 取代内置 `peekOccluder`，气头上时 `shyFreeze` 原地缩成一团，气消了才动。
  - 私有姿态 `x-tailHang` 由站姿帧旋转 90° 得到；`x-tongueShot` 用专门的“射舌”嘴形与前冲头部，保证剪影与站立可辨。
  - 验收：宠物套件、六技能一致性、技能 × 四档 `domEffects` 单元测试与 Studio 真实 DOM e2e（四个可点播技能；跳卡与蜕皮由单元测试覆盖），`test/silhouette.test.ts` 双主题 × 三档尺寸。

### P4.4 异构共存与热切换精修

- 内容：双宠同屏并坐与社交、6 步热切换循环 30 次、`img-src 'none'` 纯内存渲染复核、多语言词典构建期对账。
- **阶段 4 准出**：异构共存与高频热切换零串扰、零泄漏（`leakGuard` 30 轮归零）；外观与生命感由用户验收（在线程中提交演示录屏）。
- 实现说明（P4.4）：
  - 夹具：Studio 新增 `strict.html`，在预览 CSP 之上用 meta 再叠一层 `img-src 'none'; media-src 'none'; font-src 'none'; connect-src 'none'; style-src 'self'; require-trusted-types-for 'script'`，页面只有普通内容与两只旗舰宠物，不挂 React 工作台；`?leak=1` 在一切之前装好 `leakGuard`。Studio 运行时增加 `swapPet`（6 步事务）、`setVariant` 与 `bodyInk`（body 层像素自检）。
  - `e2e/coexist.spec.ts`（三引擎）：① 超严苛 CSP 下双宠零违规、零外部请求（只有页面自身的 html / js / css）、Shadow 内零 `<img>` 与 `<style>`，2D 方案都画出像素，3D 方案健康，拿不到 WebGL2 时明确失败并留在原方案；② 两只放到同一张宽卡片的同一点，软排斥错开 ≥ 64px 并互相打招呼（`greetPeer`）；③ 30 轮热切换（每轮 2 次 6 步事务 + 2～3 次换皮，含 canvas2d 与 webgl2 互换），旁边那只的实例、方案、技能表不变，`leakGuard` 回到基线、画布数不增、零故障事件、零 WebGL 上下文告警。
  - 修正（由 ③ 发现）：舞台销毁 WebGL 画布时不撤上下文丢失 / 恢复监听，也不主动交还上下文，每次换到 3D 方案多留 2 个监听，高频换皮会顶到浏览器的活动上下文上限。现在画布监听统一挂在 `AbortController` 上，销毁时撤掉并 `WEBGL_lose_context.loseContext()`；`packages/stage` 补了 30 次分配回收零监听的单测。CI 上 WebKit 仍报“too many active WebGL contexts”：`WEBGL_lose_context` 模拟的丢失可恢复，WebKit 依旧把它算作活动上下文，直到垃圾回收。于是舞台加了 WebGL 画布池（最多留 2 张带上下文的画布），回收的 3D 画布进池、下次换回 3D 方案直接复用，池满或舞台销毁时才交还；30 轮换皮只建 1 个上下文。
  - 修正（同样由 CI 发现）：拿不到 WebGL2 的引擎上，换到 3D 方案原本“成功”但躯体空白。现在舞台分配 webgl2 画布时立即取上下文，拿不到就以 `ERR_SURFACE_UNAVAILABLE` 抛出（契约注释已补）；内核换皮时按旧方案重建并发可恢复的 `ERR_PET_LOAD_FAILED`，`loadPet` 按挂载失败处理、旧宠原样回来。
  - 构建期多语言对账：`tools/i18n`（`pnpm i18n:check`，并入 `pnpm check`，在 `pnpm build` 之后运行）读取 core 与每只宠物的构建产物，检查底座与宠物词典的语言键集合、占位符、台词变体连续性、宠物与底座分域、技能名键可解析（蓝图 7.5 已同步）。
  - `kit-motion` 补了两只完全重合落在同一张卡片上、软排斥 2s 内错开的单测。
  - 外观与生命感的用户验收（演示录屏）随阶段 4 准出一起提交。

---

## 8. 阶段 5：全形态 SDK、站点、扩展与终验

| PR | 内容 | 验收要点 |
| --- | --- | --- |
| P5.1 | `sdk` 全形态：ESM 入口、`<script data-pets>` IIFE、`PawgeDirector` 完整、热键、`appPages`、React / Vue / Svelte / `<pawge-companion>` 封装（引用计数卸载） | 各框架示例应用 Playwright 冒烟；IIFE 在严格 CSP 页挂载 |
| P5.2 | `apps/extension`：引导脚本 + 动态加载运行时、`ExtensionRuntimePresenceAdapter`、扩展存储后端、Popup 全部控制、按站点规则、与站长 SDK 握手（7.6）、三目标构建与 manifest 权限最小化 | Playwright 加载 Chromium 扩展：跨域名标签切换灵魂漫游、`url`/`title` 访问静态规则报错、同页与 SDK 共存只有一个舞台；Firefox 用 `web-ext` 冒烟；Safari 产出包装工程 |
| P5.3 | `apps/site`：9.5 全部页面、严格 CSP 与 Trusted Types、无 JS 可读、WCAG 2.2 AA | axe 自动检查零严重问题；CSP 报告零违规；Lighthouse 无障碍 ≥ 95 |
| P5.4 | `tools/create-pawge-pet` 与 `@pawge/studio` 发布形态（`pawge studio` 命令） | 脚手架生成的宠物开箱通过 testkit 套件 |
| P5.5 | 终验：五种躯体后端同契约回归、三引擎 + 移动设备 Playwright 全量、Chaos & Soak、隐私与零残留审计清单、性能基线（60fps、后台 0 占用） | 第 10 章阶段 5 准出全部举证；真机走查（iOS Safari、Android Chrome）需用户协助 |

实现说明（P5.1）：
- `@pawge/sdk` 增加子路径 `pets` / `react` / `vue` / `svelte` / `element` 与单文件 IIFE（tsdown 第二份配置，官方宠物内联、压缩，约 170KB gzip）；`createPawge` 移到 `create.ts`，避免封装与入口互相引用。页面级共享实例 `acquirePawge` / `currentPawge` 负责引用计数与“归还后按新选项重建”。
- 新增 `apps/examples`（DAG 新元素 `example`：只能依赖 contracts 与 sdk）：ESM、单标签 IIFE（叠加 `img-src 'none'` 与 Trusted Types 的超严苛 CSP）、React StrictMode、Vue（只用渲染函数，CSP 不允许 eval）、Svelte 5、Web Component 各一页；`e2e/smoke.spec.ts` 三引擎冒烟：两只官方宠物健康、单舞台、零违规零错误，框架页卸载 / 重新挂载组件后舞台随之消失 / 恢复，IIFE 只请求页面自身的文件，站长经 `PawgeDirector` 编排。
- 单测：声明式属性解析、官方宠物名解析、页面级实例引用计数与 StrictMode 式再取用、`<pawge-companion>` 与 Svelte action；服务端渲染安全扩展到全部子路径与两只宠物，React / Vue 服务端渲染 `<PawgeCompanion>` 输出空且不取用实例。
- PawgeDirector、热键与 `appPages` 在阶段 1 已随内核实现并有单测，本步只补了经 SDK 的编排冒烟。

实现说明（P5.2）：
- `apps/extension` 是第二个组装根：在官方默认底座上替换存储后端（`ExtensionStorageBackend`，`storage.local`，同一上下文内比较写入经队列串行）、漫游后端（`ExtensionRuntimePresenceAdapter`）与舞台身份（`StageEnv.origin = 'extension'`），其余与站长 SDK 相同；默认启用书签精灵，Popup 可加选变色龙。
- 后台 `PresenceCoordinator` 为纯逻辑：标签激活（所在窗口有焦点时）立即移交、窗口焦点与“叫它过来”受 3s 间隔约束、移交进行中只记最新目标；主权页关闭即交给焦点窗口的活跃标签页，整页跳转（端口断开）留 1.5s 宽限等同一标签页回来；后台被回收后各页带认领标记重新报到。移交方向：不同窗口比较窗口中心，同一窗口比较标签顺序。
- 引导脚本约 8KB：站点规则、meta、握手与端口；取得主权才 `import(runtime.getURL('runtime/runtime.js'))`（运行时打成单个 ES 模块：动态地址下相对导入不可靠；牧羊犬的模型另成 `runtime/sheepdog.js`，页面上真有牧羊犬时同样按扩展地址取），失去主权 60s 后卸载。`pagehide` 断开端口、`pageshow` 重连，保住往返缓存资格。
- 同页共存补了一条让位协议：扩展舞台带 `data-pawge-origin="extension"`，站长舞台挂载时遇到它先发 `pawge:handshake` 的 `evict`，扩展在同一次事件分发里撤下舞台（`stage` 包改动，站长 SDK 无需配置）。1.0 的站长舞台握手答复 `guestPets: false`，扩展在已有站长宠物的页面静默让位。
- 权限：`storage`、`scripting`、`activeTab`，`<all_urls>` 只在 `optional_host_permissions`；清单不声明 `content_scripts`，按已授予的主机权限动态注册引导脚本，授予后补注入已打开的标签页。Lint 规则 `pawge/no-tab-url-title` 静态禁止扩展代码读取 `url` / `pendingUrl` / `title` / `favIconUrl` 或按它们查询标签页（夹具覆盖正反例）。
- 三目标：`dist/chromium`（Service Worker，`use_dynamic_url`）、`dist/firefox`（事件页、gecko 标识，`web-ext lint` 冒烟，唯一允许的警告是按扩展地址动态加载运行时）、`dist/safari`（`pnpm --filter @pawge/extension safari:wrap` 在 macOS 上用 Xcode 转换器生成包装工程，其他系统打印命令）。
- 端到端（Chromium 加载 `dist/chromium-e2e`，仅此构建预授予本机测试主机权限）：127.0.0.1 与 localhost 两站之间切换标签，宠物带交接包漫游且同一时刻只在一个标签页；站长 SDK 先到时扩展让位、站长 SDK 后到时扩展舞台被请走，页面上始终只有一个舞台；meta off 与 Popup 的静音、本站关闭即时生效。

实现说明（P5.3；页面取舍 2026-12 重做过两轮，现状见 [`SITE_DESIGN.md`](SITE_DESIGN.md)）：
- `apps/site` 用 Astro 静态输出（中英各 4 页 + 根路径语言选择 + 旧地址的跳转页），样式与脚本一律外链，代码块在构建时用 Shiki 上色、只写类名；页面在 `<meta>` CSP 下运行，端到端服务器另以响应头下发同一策略并加 `require-trusted-types-for 'script'`，证明宠物在 Trusted Types 下零违规。文档页正文是构建期 HTML，禁用 JS 时完整可读。
- 除配置参考外，每一页都是真实宿主；住哪几只由页面决定，其余设置在宠物自己的菜单里。配置参考页的数据表由单测逐项对账契约源码（选项、编排 API、实例方法、事件、诊断、错误码）、感知 / DOM 沙箱实际读取的 `data-pawge-*` 属性，以及 SDK 从脚本标签读取的 `data-*` 属性。
- 扩展下载：站点构建最后把 `apps/extension/dist` 的三个目标打成 zip（固定时间戳、同输入同字节）并附 `.sha256`；站点不依赖扩展代码，产物缺失时先构建扩展。
- 验收：Chromium 上 axe（WCAG 2.2 AA + best-practice）全部页面零严重问题、深色模式对比度零问题，Lighthouse 无障碍全部页面均 ≥ 95；三引擎跑每页零 CSP 违规零错误、无 JS 可读、首访语言跳转、宠物页点播、手机上的宠物菜单。
- 修正（由验收发现）：① 编排 API 登记新节点后，宠物在同一帧内仍按旧快照校验目标，`castSkill` / `goToElement` 对刚登记的节点一律失败；现在感知登记后作废缓存快照，内核随即换用补测后的快照。② 拿不到所需绘制上下文时，`loadPet` 与换皮原先报 `ERR_PET_LOAD_FAILED`，改按蓝图 11.5 报 `ERR_SURFACE_UNAVAILABLE`（行为不变：旧宠或原方案留下）。③ 首页与图鉴的徽章原为 40px，小于平台最小宽度 48px，`lift` 永远找不到目标，改为 56px。
- `ERR_DOM_LEASE_DENIED` 在 1.0 中保留不发（租约被拒属于正常降级）。默认 3D 宠物无 WebGL2 时改用 2D 方案在 P5.5 补上。

实现说明（P5.4）：
- `tools/create-pawge-pet`（npm 名 `@pawge/create-pet`，`pnpm create @pawge/pet my-pet`）：把 `template/` 复制到目标目录并替换占位符。生成的宠物：角色规格与性格五维、灰盒躯体与渲染管线（就是 `dummy-box` 的那两个文件，依赖检查按同源副本逐字比对）、`kit-motion` 运动、`kit-brain` 大脑、一个示例技能（踩一踩）、中英词典、testkit 六组一致性测试、`package.json` 里的 Studio 预览配置。id 规则与内核一致，`pawge` 保留。DAG 新增元素 `scaffold`（契约、词表、工具包、testkit）。
- 准出测试：在仓库里生成一只宠物，用工作区包源码跑它自带的测试（一致性套件全绿）并以严格选项做类型检查。
- `@pawge/studio` 改为可发布：`bin/pawge.mjs` 提供 `pawge studio [--pet] [--export] [--port] [--host]`，入口与工厂名缺省读 `package.json` 的 `pawge.studio`；在相邻两个端口各起一个 Vite 开发服务器（第二个提供跨源 iframe）。作者宠物经虚拟模块 `virtual:pawge-studio/user-pet` 注入，Studio 新增宠物种类 `user`（`?kind=user` 与“加一只你的宠物”按钮），`@pawge/*` 去重保证内核与作者宠物用同一份包；仓库外运行时不用源码条件。端到端：脚手架生成宠物 → 在它的目录里运行 `pawge studio` → 宠物健康上台、示例技能可点播。

实现说明（P5.5）：
- 逐条审计见 `docs/RELEASE_AUDIT.md`：阶段 5 准出与第 11 章每条红线都对到具体的测试、Lint 规则或依赖图检查；真机走查与真实重型站点实测列为需用户协助的清单。
- 浏览器能力基线补全（蓝图 11.5）：① 默认 3D 的宠物拿不到 WebGL2 时，内核改选它声明的第一套 2D 方案分配画布，经新增的 `PetWorld.variant` 交给宠物（`ModularPet` 按它装配躯体），记 `surface.fallback` 诊断；没有 2D 方案、或宠物没按它装配时仍以 `ERR_SURFACE_UNAVAILABLE` 失败且不留宠。PetModule 一致性套件新增“按内核改选的 2D 方案挂载”。② 没有 WAAPI `composite: 'add'` 时感知不报 T1 / T1.5 能力、DOM 沙箱不签合成与裁剪租约，两边共用同源副本 `waapi.ts`。③ 为 `adoptedStyleSheets`、`visualViewport`、`requestIdleCallback` 的既有回退补了单测。
- 移动设备回归：Studio 新增 `mobile-chrome`（Pixel 7）与 `mobile-safari`（iPhone 15）两个 Playwright 项目，只跑 `e2e/mobile.spec.ts`：触屏静按弹菜单、短按不弹、拖动拎起跟手落回、放大后菜单反向缩放且命中对齐。Chromium 用 CDP 真触摸与 `Emulation.setPageScaleFactor` 真缩放（无头模式下合成捏合不生效）；WebKit 用 `pointerType: 'touch'` 的合成指针事件与 Studio 的 visualViewport 模拟。
- Chaos & Soak：`e2e/soak.spec.ts` 浸泡两只旗舰宠物（默认 2 分钟，`PAWGE_SOAK_MINUTES` 可调），混沌注入器轮流点播两只的最深一档技能，每轮检查健康、零 fault、复制零差异、沙箱零问题，结束后泄漏守卫计数回到基线、每槽位至多 body + 一张效果层、Chromium 强制回收后 JS 堆不线性增长；循环挂载卸载 20 轮，每次卸载后宿主 DOM 逐项恒等、舞台离场、计数回到首次卸载水平。混沌注入器新增 `skillId` 选项。
- 性能基线：`apps/examples/e2e/perf.spec.ts` 在最朴素的 ESM 接入页上量：隐藏页 0 rAF / 0 计时器 / 0 空闲回调，活跃 ≤ 60fps、暂停（睡眠档）≤ 15fps，Chromium 记每帧脚本开销（本地两只宠物约 0.9ms / 帧，上限 4ms）。
- 修正（由验收发现）：帧调度器原先按槽位各自累加相位，两只同在熟睡档的宠物会交错到期，舞台每秒醒 30 次；现在同档槽位锁相（入档或首拍时对齐到同档兄弟的下一拍），唤醒次数不随宠物数成倍增加。

阶段 5 之后：分支改名、默认分支切换与 GitHub Pages 切换已在 2026-12-29 完成（没有打 `legacy-final` 标签），npm 首发 `1.0.0` 在 2027-01-01 完成。以后发新版本的步骤见 [`CONTRIBUTING.md`](../CONTRIBUTING.md#releasing)，旧包怎么处理见蓝图 9.4 第 4 条。

---

## 9. 一致性套件总表（`@pawge/testkit`）

| 套件 | 插拔点 | 核心断言 | 首次可用 | 被谁跑 |
| --- | --- | --- | --- | --- |
| `describePetModuleConformance` | `PetModule` | 生命周期顺序、`dt` 钳制下不 NaN、`hitTest` 覆盖道具、`getPaintBounds ⊇ getBounds`、`emitState` 必填字段、`unmount` 后零残留 | P0.3 | 全部宠物 |
| `describePuppetConformance` | `PuppetAdapter` | 必备姿态全覆盖、回退链终于 `CorePose`、标记按声明时间发出、`capabilities` 与实际一致、`dispose` 零残留 | P0.3 | 五种后端、灰盒 |
| `describeLocomotionConformance` | `LocomotionAdapter` | 跨帧率弹道一致、出生避让、不穿台、拖拽/抛掷/侧壁、离屏回归 ≤ 2.5s | P0.3 | `kit-motion`、灰盒 |
| `describeMindConformance` | `MindAdapter` | 记忆序列化往返、只在 `ready` 技能中选、`plan()` 失败不僵住、长时模拟无死循环 | P0.3 | `kit-brain`、灰盒 |
| `describeSkillConformance` | `SkillDefinition` | 任意时刻 abort 零残留、降级阶梯每级有表现、遵守锚定平台规则 | P0.3（P2.2 加深） | 全部技能 |
| `describeRenderPipelineConformance` | `RenderPipeline` | 层按需申请与回收、阴影由管线绘制、遮挡擦除 | P0.3 | 2D / 3D 管线、灰盒 |
| `describeStorageBackendConformance` | `StorageBackend` | 比较写入语义、`keys` 前缀、并发冲突 | P0.3 | 四种后端 |
| `describePresenceConformance` | `PresenceAdapter` | 单主权、移交间隔 ≥ 3s、隐藏 1s 释放、`dispose` 释放锁 | P0.3 | 两种后端 |
| `describeChromeProviderConformance` | `StageChromeProvider` | 气泡与菜单生命周期、键盘可达、零 `innerHTML` | P0.3 | 默认浮层、站长自定义 |
| `describeRuntimeModulesConformance` | `PawgeRuntimeModules` | 五个工厂的契约行为与释放 | P0.3 | 官方模块、测试替身、扩展组装根 |

---

## 10. 需要用户拍板的点（已知）

1. P4.1：书签精灵的默认美术方案与保留皮肤（已定：只保留矢量纸片一种外观，见 [`ART_DIRECTION.md`](ART_DIRECTION.md) 第 2 节）。
2. P4.4：两只旗舰的外观与生命感验收。
3. P5.5：真机走查需要用户的设备。
4. npm 首发 `1.0.0` 与删除旧包（蓝图 9.4 第 4 条）：用户已同意，`1.0.0` 在 2027-01-01 发布；分支改名已在 2026-12-29 完成。

其余均为工程决定，按本计划与蓝图直接推进。
