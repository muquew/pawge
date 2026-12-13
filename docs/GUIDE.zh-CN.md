# Pawge 接入指南与 API 参考

[English](./GUIDE.md) | 简体中文

## 1. `<script>` 标签自动挂载与属性

引入 `dist/pawge.min.js`（或其 CDN 地址）并附带非空 `data-pawge-pet` 即可自动挂载；挂载会等待 `DOMContentLoaded`，标签可放在 `<head>` 或 `<body>`，带不带 `defer` 均可。

```html
<script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" defer
  data-pawge-pet="bookmark" data-pawge-spawn="bottom-right"
  data-pawge-autonomy="true" data-pawge-size="116"></script>
```

短属性 `data-*` 别名同样受支持；两者同时存在时以标准 `data-pawge-*` 为准。

| 属性名 | 简写别名 | 取值类型 | 默认值 | 说明 |
|---|---|---|---|---|
| `data-pawge-pet` | `data-pet` | `string`（必填） | — | 宠物包短 ID（如 `bookmark`）、相对路径（`./pets/fox.petpack.json`）或 `.petpack.json` HTTPS 地址。 |
| `data-pawge-autonomy` | `data-autonomy` | `'true' \| 'false' \| '0' \| '1'` | `'true'` | 自主漫游、跳跃、昼夜睡眠与日常动作；仅 `'false'`/`'0'` 时关闭。 |
| `data-pawge-spawn` | `data-spawn` | `'bottom-right' \| 'bottom-left' \| 'bottom-center' \| 'left' \| 'center'` | `'bottom-right'` | 地面水平初始出生位置预设。 |
| `data-pawge-size` | `data-size` | `number`（`> 20`） | `116`（视口 `<= 600px` 为 `98`） | 槽位正方形宽高（CSS 像素）；`<= 20` 或非数字时回退 CSS 默认尺寸。 |
| `data-pawge-skills` | `data-skills` | `'true' \| 'false' \| '0' \| '1'` | `'true'` | 是否开启自主与交互技能施放。 |
| `data-pawge-speech` | `data-speech` | `'true' \| 'false' \| '0' \| '1'` | `'true'` | 施法瞬间是否展示约 1.5s 喊名气泡（reduced-motion 下关闭）。 |
| `data-pawge-skill-frequency` | `data-skill-frequency` | `'low' \| 'normal' \| 'high'` | `'normal'` | 自主施法频率（`low: 10/h`，`normal: 20/h`，`high: 40/h`）。 |
| `data-pawge-skill-effects` | `data-skill-effects` | `'real' \| 'visual' \| 'off'` | `'real'` | 宿主特效分级：`'real'`（本体+overlay）、`'visual'`（仅 overlay）、`'off'`（仅气泡与回调）。 |

- **短 ID 解析：** 按 `packs/<id>.petpack.json` 相对于脚本自身目录定位（`dist/pawge.min.js` → `dist/packs/bookmark.petpack.json`）。
- **不自动挂载：** 不写 `data-pawge-pet`（`<script src="./dist/pawge.min.js" defer></script>`）时仅暴露 `window.Pawge`，随后手动调用 `window.Pawge.mount(options)`。
- **`file://` 页面：** 本地 JSON 的 `fetch()` 受 CORS 限制时，Pawge 改用同级 `.petpack.js` 离线包装（由 [`tools/pack/pack.mjs`](../tools/pack/pack.mjs) 生成），经临时 `<script>` 读取 `window.__PET_PACKS__[id]`。

## 2. 编程接口：`Pawge.mount(options)`

CDN 全局 `window.Pawge.mount(options)` 与 npm `import { mount } from '@pawge/pawge'`（ESM/CJS）共用同一参数契约与返回值。

```js
import { mount } from '@pawge/pawge';
import bookmark from '@pawge/pawge/pets/bookmark';

const handle = mount({
  pet: bookmark, autonomy: true, spawn: 'bottom-right', size: 116,
  onStateChange(snapshot) {
    console.log(snapshot.mode, snapshot.brainState, snapshot.platformKind);
  },
});
await handle.ready;
```

| 参数 | 必填 | 类型 | 默认值 | 说明 |
|---|---|---|---|---|
| `pet` | 是 | `PetPack \| string` | — | 已解析的宠物包对象（如 `@pawge/pawge/pets/bookmark`）、宠物包 URL 或短 ID。 |
| `autonomy` | 否 | `boolean` | `true` | `BehaviourBrain` 自主漫游与日常动作；设为 `false` 时隐私捂眼（`cover_eyes`）与拖拽依然生效。 |
| `spawn` | 否 | `'bottom-right' \| 'bottom-left' \| 'bottom-center' \| 'left' \| 'center' \| { side?, x?, y?, facing? }` | `'bottom-right'` | 地面出生预设，或对象配置：`side?: 'left' \| 'center' \| 'right'`、视口偏移 `x`/`y`、朝向 `facing?: -1 \| 1`。 |
| `container` | 否 | `HTMLElement \| null` | `document.body` | 舞台 `.pawge-pet-stage` 的宿主元素（舞台默认使用视口固定定位，除非另行覆盖）。 |
| `size` | 否 | `number` | CSS 默认值（桌面 `116` / 窄屏 `98`） | 槽位宽高（CSS 像素），数值且 `> 20` 时生效。 |
| `skills` | 否 | `boolean` | `true` | 是否开启自主与交互技能施放，默认开启。 |
| `speech` | 否 | `boolean` | `true` | 施法瞬间是否展示约 1.5s 喊名气泡（reduced-motion 下关闭）。 |
| `skillFrequency` | 否 | `'low' \| 'normal' \| 'high'` | `'normal'` | 自主施法频率（`×0.5 / ×1 / ×2.5`；每小时上限 10 / 20 / 40）。 |
| `skillEffects` | 否 | `'real' \| 'visual' \| 'off'` | `'real'` | `'real'` 为本体+overlay 分级反应，`'visual'` 仅 overlay，`'off'` 仅喊名。 |
| `materialBias` | 否 | `Record<string, number> \| null` | `null` | 叠加至 `inferMaterial()` 的材质先验权重，与 `pack.materialBias` 合并生效。 |
| `onSkill` | 否 | `(payload: OnSkillPayload) => void \| null` | `null` | 技能命中回调（`{ skillId, element, targetMaterial, confidence, chained }`）。 |
| `onStateChange` | 否 | `(snapshot: PawgeStateSnapshot) => void \| null` | `null` | 行走模式、停留平台或大脑状态变化时触发。 |

## 3. 生命周期句柄、状态快照与事件

`mount(options)` 同步返回 `PawgeHandle`；宠物包加载与 DOM 就绪在后台异步完成。

| 成员 | 类型 | 说明 |
|---|---|---|
| `handle.ready` | `Promise<PawgeHandle>` | 宠物包加载、SVG 木偶渲染与 `PageWorld` 启动后 resolve；加载/校验失败时 reject；提前销毁时以已销毁的 handle resolve。 |
| `handle.pet` | `PetPuppetEngine \| null` | `ready` 后的木偶表演引擎实例。 |
| `handle.world` | `PageWorld \| null` | `ready` 后的页面世界对象 `{ perception, walker, brain, overlay, destroy() }`。 |
| `handle.slotEl` | `HTMLElement \| null` | `ready` 后可拖拽的 `.pawge-pet-slot` 节点。 |
| `handle.destroyed` | `boolean` | 调用过 `handle.destroy()` 后为 `true`。 |
| `handle.getState()` | `() => WalkerSnapshot \| null` | 当前 `PageWalker` 快照；未就绪或已销毁时为 `null`。 |
| `handle.castSkill(id?, target?)` | `(skillId?: string, target?: Element \| string) => boolean` | 手动触发一次施法（不受 45 秒冷启动与频率上限约束，但仍严格服从隐私/弹窗保护）。 |
| `handle.destroy()` | `() => void` | 停止动画循环与 DOM 监听，移除舞台节点；在 `ready` 前调用亦安全。 |

`window.Pawge` 全局方法：`getInstances(): PawgeHandle[]`（当前活跃句柄的浅拷贝）与 `destroyAll(): void`（销毁全部活跃实例）。

`onStateChange(snapshot)` 收到 `PawgeStateSnapshot`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `mode` | `'ground' \| 'platform' \| 'climb' \| 'drag' \| 'air' \| 'jump'` | `PageWalker` 当前物理运动状态。 |
| `feetX`, `feetY` | `number` | 脚底落点在视口坐标系下的 CSS 像素位置。 |
| `platformId` | `string \| null` | 当前所在 DOM 平台 ID（无则为 `null`）。 |
| `platformKind` | `'heading' \| 'image' \| 'button' \| 'code' \| 'quote' \| 'card' \| 'table' \| 'nav' \| null` | 当前落脚元素的语义平台类型。 |
| `platformLabel` | `string \| null` | 当前平台的本地化名称。 |
| `walkingOffEdge` | `boolean` | 正沿平台边缘走下、准备落地。 |
| `climbPhase` | `string \| null` | `mode === 'climb'` 时的攀爬子阶段。 |
| `climbDir` | `number` | `-1` 向上、`1` 向下、`0` 无。 |
| `climbSide` | `'left' \| 'right' \| null` | 攀爬所用平台边缘侧。 |
| `brainState` | `string \| null` | `'paused' \| 'ground_idle' \| 'ground_walk' \| 'visiting_jump' \| 'visiting_climb' \| 'platform_stay' \| 'leaving_plat' \| 'going_to_sleep' \| 'sleeping' \| 'casting_skill' \| 'yielding_form' \| 'yielding_modal'`。 |
| `brainDetail` | `string \| null` | 当前状态的人类可读描述。 |

`handle.ready` 完成后，可经 `handle.pet` / `handle.world` 手动控制与订阅事件：

```js
await handle.ready;
const off = handle.pet.onEvent((evt) => // 返回取消订阅函数
  console.log(evt.ts, evt.layer, evt.action, evt.detail));
handle.pet.setExpression('happy');
handle.pet.setPose('wave');
handle.pet.triggerInteract('pet');
handle.world.overlay.setVisible(true); // 页面感知透视叠加层
console.log(handle.pet.getTelemetry());
off();
handle.destroy();
```

`window.Pawge` 进阶导出（完整类型见 [`packages/pawge/types/index.d.ts`](../packages/pawge/types/index.d.ts)）：`createPetPuppet`、`createPageWorld`、`scanPage`、`inferMaterial`、`registerMaterial`、`registerSignal`、`resolveReaction`、`project`、`applyEffects`、`PetPuppetEngine`、`SvgPuppetRenderer`、`SpringValue`、`PhysicsChain`、`PagePerception`、`PageWalker`、`BehaviourBrain`、`PerceptionOverlay`。

## 4. 包导出、框架适配与 WordPress

| 导入路径 | 格式 | 内容 |
|---|---|---|
| `@pawge/pawge` | ESM / CJS | 完整运行时：`mount`、`getInstances`、`destroyAll`、木偶引擎、感知、行走器、大脑。 |
| `@pawge/pawge/pets/bookmark` | ESM / CJS | 默认书签精灵宠物包解析后对象；可直接传入 `pet`，零网络。 |
| `@pawge/pawge/pets/bookmark.petpack.json` | JSON | 标准 `.petpack.json` 原始文件，供自定义打包/静态托管（别名：`@pawge/pawge/packs/bookmark.petpack.json`）。 |
| `@pawge/pawge/dist/pawge.min.js` | 浏览器脚本 | 压缩单文件零依赖运行时（未压缩版：`@pawge/pawge/dist/pawge.js`；另有 `@pawge/pawge/package.json`）。 |

框架适配（均兼容 SSR）在客户端生命周期内调用 `mount(options)`——React `useEffect`、Vue 3 `onMounted`、Svelte `onMount`、Angular `ngOnInit`/`ngOnChanges`/`ngOnDestroy`——并支持相同参数（`pet`、`autonomy`、`spawn`、`container`、`size`、`onStateChange`）：

- **React：** `npm install @pawge/pawge @pawge/react` → `<PawgePet pet={bookmark} spawn="bottom-right" />`
- **Vue 3：** `npm install @pawge/pawge @pawge/vue` → `<PawgePet :pet="bookmark" spawn="bottom-right" />`
- **Svelte：** `npm install @pawge/pawge @pawge/svelte` → `<PawgePet pet={bookmark} spawn="bottom-right" />`
- **Angular（standalone）：** `npm install @pawge/pawge @pawge/angular` → `<pawge-pet [pet]="pet" spawn="bottom-right" />`
- **WordPress：** 详见 [`packages/adapters/wordpress/README.md`](../packages/adapters/wordpress/README.md)；零外部请求，后台「设置 -> Pawge」配置。

## 5. 页面感知与隐私标注

感知完全在浏览器本地进行：不发送请求，不修改页面内容。

- **跳过节点（`data-pawge-ignore` / `aria-hidden="true"`）：** 给装饰性全屏遮罩、自定义悬浮工具栏或交互画布添加后，不再被视为可落脚平台或模态遮罩。
- **敏感区（`data-pawge-zone="payment"`，另支持 `"password"` / `"captcha"`）：** 密码框、`autocomplete="cc-*"` / 账单关键词与验证码标签会自动识别；自定义容器加此标注即可注册为 `restrictedZones`（聚焦时 `cover_eyes`，且禁止落脚）。
- **不可关闭：** 敏感区捂眼避让（`cover_eyes`）、表单输入让位、模态弹窗让位与拖拽让位均不暴露关闭开关。

## 6. 技能系统与元素-材质反应

Pawge 的技能体系在 `packages/core` 内严格拆分为三层，彼此解耦：

1. **材质推断层（`inferMaterial`）：** 结合标签语义、边框阴影、表面明度、毛玻璃过滤、背景渐变及宠包 `materialBias`，在本地纯前端为每个感知平台推断 14 种材质（`paper`、`wood`、`stone`、`metal`、`glass`、`water`、`ice`、`plant`、`cloth`、`plastic`、`rubber`、`data`、`light`、`shadow`）与 7 维物理向量（`flammable`、`conductive`、`fragile`、`buoyant`、`magnetic`、`edible`、`living`）。宿主可通过 `registerMaterial()` / `registerSignal()` 运行时扩展。
2. **纯反应矩阵层（`resolveReaction`）：** 10 种元素（`fire`、`water`、`wind`、`electric`、`ice`、`light`、`dark`、`physical`、`nature`、`magnet`）× 14 种材质的零副作用纯计算引擎，返回分级特效与连锁条件（读取平台缓存 `materialGuess`，中心距 `<= 320px` 升序、深度 `<= 3`、总数 `<= 6`）。
3. **Canvas 与安全执行层（`project` / `applyEffects`）：** 负责抛物线弹道飞行、粒子/波纹/柔光叠加画布（标有 `data-pawge-ignore`、`@media print` 自动隐藏、同屏粒子 `<= 300`、闪烁 `<= 2.5Hz`）及分级宿主 DOM 效果与精确样式还原。

### 五阶段施法与自主节流

1. **决策与选靶：** 自主施法需满足页面启动满 45 秒、最近 3 分钟内有用户交互、单技能冷却结束且未达小时上限（`low: 10/h`、`normal: 20/h`、`high: 40/h`）；点击宠物也有小概率触发。调用 `handle.castSkill(skillId?, target?)` 可绕过冷启动与配额限制手动施法，但依然严格服从隐私聚焦、模态弹窗、拖拽与睡眠护栏。
2. **前摇蓄力（`cast_enter`）：** 转向目标并在 `.pawge-pet-stage` 内弹出约 1.5 秒台词气泡（`speech: true`）。
3. **弹道飞行（`cast`）：** 发射带元素主题粒子的抛物线投射物（`skillEffects: 'off'` 时跳过）。
4. **命中与连锁：** 计算反应矩阵、执行分级特效与邻近平台连锁，并触发 `onSkill({ skillId, element, targetMaterial, confidence, chained })`。
5. **收招归位（`cast_exit`）：** 平滑切回 `stand` 或继续平台停留。

### 宿主降级开关、减少动态与本体红线

- **`skillEffects` 宿主避让：** 设为 `'visual'`（`data-pawge-skill-effects="visual"`）时保留弹道与 Canvas overlay，禁止对任何页面元素做样式改动；设为 `'off'` 时仅喊名与回调，不挂载任何粒子与 overlay。
- **`prefers-reduced-motion: reduce`：** 自动禁用自主施法；手动 `castSkill()` 仅走 overlay 视觉反馈，不弹出气泡、不动宿主元素。
- **本体层安全红线与自动降级：** 绝不修改宿主几何盒模型（`width`、`height`、`margin`、`padding`）；禁止对可交互控件（`input`、`textarea`、`select`、`button`、`a[href]`、`[contenteditable]`）、正在运行动画的节点、CSSOM 不可达节点、宠物当前站立/攀爬/接近/跳跃平台（`bodyExempt`）施加 `transform`/`filter`，不具备精确快照还原条件的节点会自动降级为 overlay 表现；特效期间大脑会避开带有 `data-pawge-fx-active` 的平台，结束或取消时精确还原内联样式。

### 宠物包 `skills` 声明与通用保底池

宠物包可在 `.petpack.json` 中声明 `skills` 数组（含 `id`、双语 `name`/`line`、`element`、`power`、`cooldownMs`、`pose`、可选 `targetPreference` / `particle` 与 1–3 条 `effects`），由 `tools/pack/validate.mjs` 强校验；未声明专属技能的宠物包自动启用通用 3 技能保底池（`generic_tap`、`generic_sparks`、`generic_breeze`）。`supportedPoses` 含 `cast_enter`/`cast`/`cast_exit` 时播放完整三段施法动画，否则平滑回退至 `stand` 或指定姿态。

## 7. 常见问题排查

### 1. 页面上看不到宠物
- **缺少 `pet`：** 自动挂载会跳过 `data-pawge-pet`/`data-pet` 缺失或为空的脚本；`mount({})` 未传 `pet` 会同步 throw。
- **宠物包不合法：** 须含 `parts`（`body`、`armL`、`armR`、`legL`、`legR`）与含 `neutral` 的 `expressions`；查看控制台并用 `node tools/pack/validate.mjs <file>` 校验。
- **`file://` 回退：** 本地直开会加载同级 `.petpack.js`（`bookmark.petpack.json` → `bookmark.petpack.js`）；确保其与 JSON 同目录，或改用 HTTP/HTTPS 静态服务（如 `npx serve`、VS Code Live Server）。

### 2. 宠物包报 404 或 CORS 失败
- **短 ID 路径：** `data-pawge-pet="bookmark"` 在 `pawge.min.js` 同级目录下拼接 `packs/bookmark.petpack.json`；若脚本单独托管而未带 `packs/`，请传入显式 URL（如 `data-pawge-pet="/assets/bookmark.petpack.json"`）。
- **跨域读取：** 请求使用 `credentials: 'same-origin'`；跨域名托管时源站须返回 `Access-Control-Allow-Origin`，或改用 npm 直接导入（`import bookmark from '@pawge/pawge/pets/bookmark'`）。

### 3. 宠物被顶栏遮挡或变半透明（28% 不透明度）
- **模态让位（`yielding_modal`）：** 存在打开的 `<dialog open>`、`[aria-modal="true"]` 或 `[role="dialog"]`（≥120×80），或带背景/模糊、覆盖视口宽高均 ≥65% 的 `position: fixed` 可交互遮罩时，Pawge 会主动让位（`opacity: 0.28`、`pointer-events: none`、舞台 `z-index` 降至遮罩之下）。装饰性全屏背景被误判时，给它加 `data-pawge-ignore`。
- **顶栏层级高于 `z-index: 999`：** `.pawge-pet-stage` 默认 `z-index: 999`；如需调整可在站点样式中覆盖，但勿用 `!important`，以免阻断 `yielding_modal` 动态降低内联 `style.zIndex`。

### 4. 宠物站在角落不动（`prefers-reduced-motion`）
- `PageWalker` 与 `BehaviourBrain` 监听 `window.matchMedia('(prefers-reduced-motion: reduce)')`，含系统设置的实时变化。
- 开启减少动态效果后，漫游、跳跃与攀爬按设计停用，宠物安静停留在地面；聚焦密码/支付/验证码时的 `cover_eyes` 与表单让位依然保留。
