# Pawge 接入指南与 API 参考

[English](./GUIDE.md) | 简体中文

本文档面向站长与前端开发者，涵盖 `<script>` 单标签接入属性、`Pawge.mount(options)` 参数与句柄 API、框架适配包、隐私标注与常见问题排查。

---

## 1. `<script>` 标签自动挂载与全部属性

在页面 `<head>` 或 `<body>` 引入单文件运行时 `dist/pawge.min.js`（或 CDN 地址）并附带非空 `data-pawge-pet` 属性即可自动挂载；运行时会在 DOM 就绪后自动扫描页面并启动。

```html
<script
  src="https://unpkg.com/pawge/dist/pawge.min.js"
  data-pawge-pet="bookmark"
  data-pawge-spawn="bottom-right"
  data-pawge-autonomy="true"
  data-pawge-size="116"
  defer
></script>
```

### 支持的属性列表

短属性 `data-*` 别名同样受支持；两者同时存在时以标准 `data-pawge-*` 为准。

| 属性名 | 简写别名 | 取值类型 | 默认值 | 说明 |
|---|---|---|---|---|
| `data-pawge-pet` | `data-pet` | `string`（必填） | — | 宠物包短 ID（如 `bookmark`）、相对路径（`./pets/fox.petpack.json`）或 `.petpack.json` HTTPS 地址。 |
| `data-pawge-autonomy` | `data-autonomy` | `'true' \| 'false' \| '0' \| '1'` | `'true'` | 是否开启自主漫游、登台探索、昼夜睡眠与日常动作；仅设为 `'false'` 或 `'0'` 时关闭。 |
| `data-pawge-spawn` | `data-spawn` | `'bottom-right' \| 'bottom-left' \| 'bottom-center' \| 'left' \| 'center'` | `'bottom-right'` | 地面水平初始出生位置预设。 |
| `data-pawge-size` | `data-size` | `number`（`> 20`） | 桌面 `116`（窄屏 `<= 600px` 为 `98`） | 宠物显示槽位正方形宽高（CSS 像素）；非数字或 `<= 20` 时回退 CSS 默认尺寸。 |

### 短 ID 解析与 `file://` 离线行为

- **短 ID 自动定位（`data-pawge-pet="bookmark"`）：** 相对于脚本自身目录解析 `packs/<id>.petpack.json`（例如 `dist/pawge.min.js` 会自动加载 `dist/packs/bookmark.petpack.json`）。
- **仅暴露 `window.Pawge` 而不自动挂载：** 引入脚本时不写 `data-pawge-pet`（即 `<script src="./dist/pawge.min.js" defer></script>`），随后在脚本中手动调用 `window.Pawge.mount(options)`。
- **本地双机直开 `file://` HTML：** 当协议为 `file://` 时，浏览器原生 `fetch()` 会受本地 CORS 限制；Pawge 会自动改用同级 `.petpack.js` 离线包装（由 [`tools/pack/pack.mjs`](../tools/pack/pack.mjs) 一并生成），通过临时 `<script>` 读取 `window.__PET_PACKS__[id]`。

---

## 2. 编程接口：`Pawge.mount(options)`

CDN 全局 `window.Pawge.mount(options)` 与 npm 包 `import { mount } from 'pawge'` 共用完全一致的参数契约与返回值。

```js
import { mount } from 'pawge';
import bookmark from 'pawge/pets/bookmark';

const handle = mount({
  pet: bookmark,
  autonomy: true,
  spawn: 'bottom-right',
  size: 116,
  onStateChange(snapshot) {
    console.log(snapshot.mode, snapshot.brainState, snapshot.platformKind);
  },
});

await handle.ready;
```

### `PawgeMountOptions` 参数表

| 参数 | 必填 | 类型 | 默认值 | 说明 |
|---|---|---|---|---|
| `pet` | 是 | `PetPack \| string` | — | 已解析的宠物包对象（如 `pawge/pets/bookmark`），或宠物包 URL / 短 ID 字符串。 |
| `autonomy` | 否 | `boolean` | `true` | 是否开启 `BehaviourBrain` 自主漫游与作息动作；即使设为 `false`，隐私捂眼（`cover_eyes`）与拖拽交互依然生效。 |
| `spawn` | 否 | `'bottom-right' \| 'bottom-left' \| 'bottom-center' \| 'left' \| 'center' \| { side?, x?, y?, facing? }` | `'bottom-right'` | 出生预设字符串，或精确对象配置（`side?: 'left' \| 'center' \| 'right'`、视口偏移 `x`/`y`、初始朝向 `facing?: -1 \| 1`）。 |
| `container` | 否 | `HTMLElement \| null` | `document.body` | 舞台 `.pawge-pet-stage` 挂载的宿主元素（舞台默认使用视口固定定位）。 |
| `size` | 否 | `number` | CSS 默认值（桌面 `116` / 窄屏 `98`） | 宠物显示槽位像素宽高（仅当数值 `> 20` 时写入内联样式）。 |
| `onStateChange` | 否 | `(snapshot: PawgeStateSnapshot) => void \| null` | `null` | 当行走模式、停留平台或大脑状态变化时触发的回调。 |

---

## 3. 生命周期句柄、状态快照与事件监听

### `PawgeHandle` 实例成员与全局方法

`Pawge.mount(options)` 会同步返回一个 `PawgeHandle` 句柄（底层异步加载宠物包与等待 DOM）：

| 成员 / 方法 | 类型 | 说明 |
|---|---|---|
| `handle.ready` | `Promise<PawgeHandle>` | 宠物包加载完成、SVG 木偶与 `PageWorld` 启动后 resolve；加载/校验失败或提前销毁时 reject。 |
| `handle.pet` | `PetPuppetEngine \| null` | `ready` 后的底层木偶表演引擎实例。 |
| `handle.world` | `PageWorld \| null` | `ready` 后的页面世界对象 `{ perception, walker, brain, overlay, destroy() }`。 |
| `handle.slotEl` | `HTMLElement \| null` | 可拖拽的 `.pawge-pet-slot` 节点（`ready` 前为 `null`）。 |
| `handle.destroyed` | `boolean` | 调用过 `handle.destroy()` 后为 `true`。 |
| `handle.getState()` | `() => WalkerSnapshot \| null` | 获取当前行走器快照；未就绪或已销毁时返回 `null`。 |
| `handle.destroy()` | `() => void` | 停止动画循环、解除 DOM 监听并移除当前实例舞台节点；在 `ready` 完成前调用也可安全中止挂载。 |

全局管理方法（位于 `Pawge` / `pawge` 导出上）：
- `getInstances(): PawgeHandle[]`：返回当前所有活跃实例句柄副本。
- `destroyAll(): void`：销毁全部当前挂载的 Pawge 实例。

### `PawgeStateSnapshot` 状态快照字段

传入 `onStateChange(snapshot)` 回调的对象包含以下字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `mode` | `'ground' \| 'platform' \| 'climb' \| 'drag' \| 'air' \| 'jump'` | `PageWalker` 当前物理运动状态。 |
| `feetX`, `feetY` | `number` | 宠物脚底中心当前在视口坐标系下的 CSS 像素位置。 |
| `platformId` | `string \| null` | 当前所在 DOM 平台 ID（地面状态为 `null`）。 |
| `platformKind` | `'heading' \| 'image' \| 'button' \| 'code' \| 'quote' \| 'card' \| null` | 当前落脚元素的语义平台类型。 |
| `platformLabel` | `string \| null` | 当前平台本地化展示名称。 |
| `walkingOffEdge` | `boolean` | 是否正沿平台边缘走下/准备落地。 |
| `climbPhase` | `string \| null` | 处于 `climb` 态时的攀爬子阶段。 |
| `climbDir` | `number` | 攀爬方向（`-1` 向上、`1` 向下、`0` 无）。 |
| `climbSide` | `'left' \| 'right' \| null` | 正在攀爬平台哪一侧边缘。 |
| `brainState` | `string \| null` | 自主大脑状态：`'paused' \| 'ground_idle' \| 'ground_walk' \| 'visiting_jump' \| 'visiting_climb' \| 'platform_stay' \| 'leaving_plat' \| 'going_to_sleep' \| 'sleeping' \| 'yielding_form' \| 'yielding_modal'`。 |
| `brainDetail` | `string \| null` | 当前状态的人类可读描述文本。 |

### 手动控制动作与订阅内部事件

等待 `handle.ready` 完成后即可操作 `handle.pet` 与 `handle.world`：

```js
await handle.ready;

// 订阅底层引擎事件（返回取消订阅函数）
const off = handle.pet.onEvent((evt) => {
  console.log(evt.ts, evt.layer, evt.action, evt.detail);
});

// 手动触发表情、姿态或抚摸反馈
handle.pet.setExpression('happy');
handle.pet.setPose('wave');
handle.pet.triggerInteract('pet');

// 打开页面感知透视叠加层或读取实时遥测
handle.world.overlay.setVisible(true);
console.log(handle.pet.getTelemetry());

// 卸载清理
off();
handle.destroy();
```

完整 TypeScript 类型声明见 [`packages/pawge/types/index.d.ts`](../packages/pawge/types/index.d.ts)，`pawge` 同时导出以下进阶模块供自定义装配：
`createPetPuppet`、`createPageWorld`、`scanPage`、`PetPuppetEngine`、`SvgPuppetRenderer`、`SpringValue`、`PhysicsChain`、`PagePerception`、`PageWalker`、`BehaviourBrain` 与 `PerceptionOverlay`。

---

## 4. 包导出、框架适配与 WordPress

### `pawge` 核心包子路径

| 导入路径 | 格式 | 内容 |
|---|---|---|
| `pawge` | ESM / CJS | 完整运行时（`mount`、`getInstances`、`destroyAll`、木偶引擎、感知、行走器、大脑）。 |
| `pawge/pets/bookmark` | ESM / CJS | 默认书签精灵宠物包解析后对象（可零网络直接传入 `pet`）。 |
| `pawge/pets/bookmark.petpack.json` | JSON | 标准 `.petpack.json` 原始文件。 |
| `pawge/dist/pawge.min.js` | 浏览器脚本 | 压缩单文件零依赖运行时。 |

### 官方框架适配（均原生兼容 SSR）

React (`@pawge/react`)、Vue 3 (`@pawge/vue`)、Svelte (`@pawge/svelte`)、Angular (`@pawge/angular`) 均在客户端生命周期安全调用 `mount(options)`，支持完全相同的属性表（`pet`、`autonomy`、`spawn`、`container`、`size`、`onStateChange`）：

- **React：** `npm install pawge @pawge/react` -> `<PawgePet pet={bookmark} spawn="bottom-right" />`
- **Vue 3：** `npm install pawge @pawge/vue` -> `<PawgePet :pet="bookmark" spawn="bottom-right" />`
- **Svelte：** `npm install pawge @pawge/svelte` -> `<PawgePet pet={bookmark} spawn="bottom-right" />`
- **Angular（Standalone）：** `npm install pawge @pawge/angular` -> `<pawge-pet [pet]="pet" spawn="bottom-right" />`
- **WordPress：** 详见 [`packages/adapters/wordpress/README.md`](../packages/adapters/wordpress/README.md)。本地内置产物、零外部请求，后台「设置 -> Pawge」开箱配置。

---

## 5. 页面感知与隐私礼貌标注

`PagePerception` 纯本地读取可见 DOM 与几何框，不修改业务内容、不发送任何外网请求：

- **跳过特定节点（`data-pawge-ignore` / `aria-hidden="true"`）：** 给装饰性全屏遮罩、自定义悬浮工具栏或交互画布添加 `data-pawge-ignore`，即可将其从「可落脚平台」与「模态遮罩识别」中排除。
- **显式标记支付/敏感区（`data-pawge-zone="payment"`）：** 密码框、`autocomplete="cc-*"` 卡号关键词与验证码标签会自动归入禁区；若存在自定义支付容器，可加 `data-pawge-zone="payment"` 触发聚焦捂眼避让（`cover_eyes`）并禁止落脚。
- **不可关闭的硬纪律：** 敏感区域捂眼避让、表单输入让位、模态弹窗让位与拖拽即刻让位不暴露关闭开关。

---

## 6. 常见问题排查

### 1. 页面上看不到宠物
- **检查 `data-pawge-pet` / `pet`：** 自动挂载会跳过缺少或为空的 `data-pawge-pet`；调用 `mount({})` 时未传 `pet` 会使 `handle.ready` reject。
- **校验宠物包格式：** 宠物包必须包含合法 `parts`（`body`/`armL`/`armR`/`legL`/`legR`）与含 `neutral` 的 `expressions`。自定义包请先跑 `node tools/pack/validate.mjs <file>`。
- **`file://` 本地直接双击打开：** 该协议会自动尝试加载同级 `.petpack.js`（例如把 `bookmark.petpack.json` 自动替换为 `bookmark.petpack.js`）。确保构建产出的 `.petpack.js` 与 JSON 在同目录，或改用本地静态服务器访问。

### 2. 宠物包报 HTTP 404 或 CORS 跨域失败
- **短 ID 路径不匹配：** `data-pawge-pet="bookmark"` 会在 `pawge.min.js` 同级目录下拼接 `packs/bookmark.petpack.json`。若你将 `pawge.min.js` 单独拷贝到别处而未带 `packs/` 目录，请改为传入显式 URL（如 `data-pawge-pet="/static/bookmark.petpack.json"`）。
- **跨域读取 JSON：** 运行时 `fetch()` 使用 `credentials: 'same-origin'`。跨域名托管 `.petpack.json` 时源站需返回正确的 `Access-Control-Allow-Origin` 响应头，或改用 npm 打包直接 `import bookmark from 'pawge/pets/bookmark'`。

### 3. 宠物被顶栏遮挡或突然变半透明（`opacity: 0.28`）
- **触发模态避让（`yielding_modal`）：** 当页面存在打开的 `<dialog open>`、`[aria-modal="true"]`、`[role="dialog"]` 或覆盖视口面积 `>= 65%` 的 `position: fixed` 元素时，Pawge 会自动降下舞台层级、设为 `opacity: 0.28` 并禁用 `pointer-events: none` 让出操作焦点。若某个全屏装饰背景误用了 `position: fixed`，给它加 `data-pawge-ignore` 即可排除。
- **顶栏层级高于 `z-index: 999`：** 舞台 `.pawge-pet-stage` 默认 `z-index: 999`。如站点常驻顶栏使用了更高层级且希望宠物在非弹窗时段处于其上方，可在站点样式调整基础 `.pawge-pet-stage` 层级（勿用 `!important` 覆盖内联 `style.zIndex`，以免阻断 `yielding_modal` 动态降层）。

### 4. 宠物始终站在角落不动（`prefers-reduced-motion`）
- `PageWalker` 与 `BehaviourBrain` 会实时监听系统 `prefers-reduced-motion: reduce` 偏好。
- 当开启「减少动态效果」时，宠物会按无障碍约定停留在底部地面保持平静姿态（不漫游、不跳跃），同时**依然保留**聚焦密码框/支付区/验证码时的 `cover_eyes` 隐私礼貌与表单让位。
