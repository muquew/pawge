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
| `data-pawge-skills` / `data-pawge-speech` | — | `'true' \| 'false' \| '0'` | `'true'` | 技能系统 / 施法喊名气泡开关（见 §6）。 |
| `data-pawge-skill-frequency` | — | `'low' \| 'normal' \| 'high'` | `'normal'` | 自主施法频率（见 §6）。 |
| `data-pawge-skill-effects` | — | `'real' \| 'visual' \| 'off'` | `'real'` | 命中效果层级（见 §6）。 |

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
| `pet` | 否 | `PetPack \| string` | `'bookmark'` | 已解析的宠物包对象（如 `@pawge/pawge/pets/bookmark`）、宠物包 URL 或短 ID（`'bookmark'` / `'chameleon'`）；省略即书签纸灵。 |
| `autonomy` | 否 | `boolean` | `true` | `BehaviourBrain` 自主漫游与日常动作；设为 `false` 时隐私捂眼（`cover_eyes`）与拖拽依然生效。 |
| `spawn` | 否 | `'bottom-right' \| 'bottom-left' \| 'bottom-center' \| 'left' \| 'center' \| { side?, x?, y?, facing? }` | `'bottom-right'` | 地面出生预设，或对象配置：`side?: 'left' \| 'center' \| 'right'`、视口偏移 `x`/`y`、朝向 `facing?: -1 \| 1`。 |
| `container` | 否 | `HTMLElement \| null` | `document.body` | 舞台 `.pawge-pet-stage` 的宿主元素（舞台默认使用视口固定定位，除非另行覆盖）。 |
| `size` | 否 | `number` | CSS 默认值（桌面 `116` / 窄屏 `98`） | 槽位宽高（CSS 像素），数值且 `> 20` 时生效。 |
| `onStateChange` | 否 | `(snapshot: PawgeStateSnapshot) => void \| null` | `null` | 行走模式、停留平台或大脑状态变化时触发。 |
| `skills` / `speech` | 否 | `boolean` | `true` | 技能系统 / 施法喊名气泡（见 §6）。 |
| `skillFrequency` | 否 | `'low' \| 'normal' \| 'high'` | `'normal'` | 自主施法频率与每小时上限。 |
| `skillEffects` | 否 | `'real' \| 'visual' \| 'off'` | `'real'` | 互动层级：完整互动 / 纯 overlay / 只喊名（见 §6）。 |
| `onSkill` | 否 | `(event: SkillCastEvent) => void \| null` | `null` | 技能落下时触发，载荷 `{ skillId, element, interaction, targetMaterial, confidence, chained }`。 |

## 3. 生命周期句柄、状态快照与事件

`mount(options)` 同步返回 `PawgeHandle`；宠物包加载与 DOM 就绪在后台异步完成。

| 成员 | 类型 | 说明 |
|---|---|---|
| `handle.ready` | `Promise<PawgeHandle>` | 宠物包加载、SVG 木偶渲染与 `PageWorld` 启动后 resolve；加载/校验失败时 reject；提前销毁时以已销毁的 handle resolve。 |
| `handle.pet` | `PetPuppetEngine \| PixelPetHandle \| null` | `ready` 后的木偶引擎（SVG 宠物）或像素宠物句柄（变色龙：`castSkill`/`startAct`/`setMood`/`setDayNight`/`goToElement`）。 |
| `handle.world` | `PageWorld \| null` | SVG 宠物的页面世界 `{ perception, walker, brain, overlay, destroy() }`；像素宠物自带感知与大脑，此项为 `null`。 |
| `handle.slotEl` | `HTMLElement \| null` | `ready` 后可拖拽的 `.pawge-pet-slot` 节点。 |
| `handle.destroyed` | `boolean` | 调用过 `handle.destroy()` 后为 `true`。 |
| `handle.getState()` | `() => WalkerSnapshot \| null` | 当前 `PageWalker` 快照；未就绪或已销毁时为 `null`。 |
| `handle.castSkill(id?, target?)` | `(string \| null, DetectedPlatform \| Element \| null) => boolean` | 立即施放技能（省略时情境挑选）；冷却中或让位时返回 `false`。 |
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
| `brainState` | `string \| null` | `'paused' \| 'ground_idle' \| 'ground_walk' \| 'visiting_jump' \| 'visiting_climb' \| 'platform_stay' \| 'leaving_plat' \| 'going_to_sleep' \| 'sleeping' \| 'yielding_form' \| 'yielding_modal'`。 |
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

`window.Pawge` 进阶导出（完整类型见 [`packages/pawge/types/index.d.ts`](../packages/pawge/types/index.d.ts)）：`createPetPuppet`、`createPageWorld`、`scanPage`、`PetPuppetEngine`、`SvgPuppetRenderer`、`SpringValue`、`PhysicsChain`、`PagePerception`、`PageWalker`、`BehaviourBrain`、`PerceptionOverlay`。

## 4. 包导出、框架适配与 WordPress

| 导入路径 | 格式 | 内容 |
|---|---|---|
| `@pawge/pawge` | ESM / CJS | 完整运行时：`mount`、`getInstances`、`destroyAll`、木偶引擎、感知、行走器、大脑。 |
| `@pawge/pawge/pets/bookmark` | ESM / CJS | 默认书签精灵宠物包解析后对象；可直接传入 `pet`，零网络。 |
| `@pawge/pawge/pets/bookmark.petpack.json` | JSON | 标准 `.petpack.json` 原始文件，供自定义打包/静态托管（别名：`@pawge/pawge/packs/bookmark.petpack.json`）。 |
| `@pawge/pawge/pets/chameleon` | ESM / CJS | 像素变色龙宠物包（`renderer: 'pixel'`）；同一套 `mount` API，变色皮肤，六个动词技能。原始 JSON 在 `@pawge/pawge/pets/chameleon.petpack.json`。 |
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

## 6. 技能

技能是页面互动，不是朝元素扔特效：宠物会偶尔对页面内容本身做一件看得见、读得懂、能撤销的事，做完再把页面原样还回去。自带书签纸灵有六个——**划重点**（丝带扫过标题或一行文字，在字下留下荧光笔划痕）、**折页角**（把卡片一角折下来，停留片刻再抚平）、**盖章**（在元素一角盖下一枚小印章）、**摘字**（从标题里借走一个字，玩一会儿再原样放回）、**放大镜**（回形针弯成镜环缓缓扫过内容，镜下文字放大呈现）、**书签定位**（把丝带系在元素上缘作标记，垂一会儿再解开）。标记会在内容上停留数秒、随页面滚动跟着内容走，然后淡去或展开恢复。技能在宠物包内声明（`skills: SkillDef[]`，带 `interaction` 字段，见 [PET_PUPPET_SPEC](./PET_PUPPET_SPEC.zh-CN.md)）；未声明技能的包使用引擎通用池（轻敲、划线、折角）。材质推断（纸、数据、玻璃、影……）仍在底层作为选目标的物理，但呈现永远是与内容的互动本身。

- **调度：** 自主施法低频——挂载后 45 秒内不施法，之后页面可见且近期有操作时约每 2–5 分钟一次，每小时封顶（`low` 10 / `normal` 20 / `high` 40）。隐私/表单让位、弹窗、睡眠、拖拽中永不施法；禁区、视口外、被悬停或聚焦的目标永不入选，且技能只落在互动成立的内容上（摘字要有标题、折角要有卡片）。连点宠物也可能触发施法。
- **`skillEffects: 'real'`（默认，有意决定）：** 完整互动。个别技能会短暂触碰目标本体——摘字时原行变淡、盖章时轻压、折角时微掀——只写 `transform`/`filter`/`transform-origin`，动前 snapshot、播完逐字恢复，绝不改布局、DOM 与文本。目标被外部动画驱动、含 fixed 后代、面积过大、正被交互，或是宠物所站/所攀/正要跳往的平台时，降级为纯 overlay。`'visual'` 只播 overlay（原内容永不被淡化或按压），`'off'` 只喊名；不想真实互动时改这两档 opt-out。
- **手动施法：** `handle.castSkill(id?, target?)` 返回是否成功起手；目标在禁区/被悬停，或互动对该内容不成立时返回 `false`，不进冷却、不触发 `onSkill`。`speech: false` 关喊名气泡，`skills: false` 完全关闭施法。宠物会先走/爬到目标旁边再施放，绝不隔空施法。所有移动同理：长距离沿地面/台面行走或沿侧边攀爬连续完成，跳跃只跨短间隙且先走近起跳点。
- **减少动态效果：** 不自主施法、无气泡、无丝带旅行；手动 `castSkill` 仍可调用（后果淡入淡出，返回 `true`）。
- **预览：** 演示站的宠物展示区列出两只宠物的技能，点击任意技能即在舞台卡片上表演（若它站的位置施展不开，会先被叫到舞台）。`window.Pawge` 还暴露 `playPageSkill`、`pageSkillSuitability`、`skillTiming`、`PAGE_INTERACTIONS`、`inferMaterial`、`resolveReaction`、`applyEffects`、`project`、`GENERIC_SKILLS` 高级接口。

## 7. 常见问题排查

### 1. 页面上看不到宠物
- **缺少 `pet`：** 自动挂载会跳过 `data-pawge-pet`/`data-pet` 缺失或为空的脚本；编程式 `mount({})` 默认挂载书签纸灵。
- **宠物包不合法：** SVG 包须含 `parts`（`body`、`armL`、`armR`、`legL`、`legR`）与含 `neutral` 的 `expressions`；像素包（`renderer: 'pixel'`）须含 `species`、`expressions` 与动词 `skills`。查看控制台并用 `node tools/pack/validate.mjs <file>` 校验。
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
