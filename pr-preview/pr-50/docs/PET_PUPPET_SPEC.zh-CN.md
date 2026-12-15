# 通用网页宠物木偶引擎与标准宠物包规范

> **语言与权威性：** 字段定义与动作清单以英文主文档 [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md) 为准；本文为中文版，覆盖范围与英文版一致。

## 1. 架构与职责边界

双层架构：**通用表演引擎 + 纯数据宠物包**。

1. **木偶运行时引擎（`dist/pet-engine.min.js`）**——零依赖；14 根骨骼正向运动学、2.5D 伪转身与前后遮挡切换、Verlet 柔性物理链（丝带/尾巴/耳朵，带地面约束）、身体/表情/眼睛三层并行状态机。只做表演：何时走、攀爬、睡觉、避让由外部网页运行时（`PageWalker` + `BehaviourBrain`）或宿主代码经标准 API 决定。
2. **宠物包（`*.petpack.json`）**——一只宠物 = 一个独立 JSON 文件（部件、骨骼枢轴、物理链参数、表情预设、支持动作列表）。部件为 SVG 矢量图元（`path`、`rect`、`circle`、`ellipse`）或透明位图切件（`type: "image"`，`.png` / `.webp` / `.svg`）；打包（`tools/pack/pack.mjs`）时本地图片内联为 Data URI。内置 `bookmark` 包（`pets/bookmark/`）是参考宠物，不是 Pawge 品牌本身。
3. **像素渲染器（`packages/puppet/src/renderer-pixel.js`）**——与 SVG 木偶并列的一等渲染器：声明 `renderer: 'pixel'` 的宠物包（如 `pets/chameleon/`）由代码程序绘制，自带感知、步态、变色、大脑与动词技能；`mount()` 按包的 renderer 路由。像素包声明 `species`、`palette`、`expressions`、`supportedPoses` 与 `skills`（每项带渲染器 `verb`），不声明 `rig`/`parts`。

## 2. 标准骨骼、坐标与 2.5D 遮挡

原点 `(0, 0)` 在**脚底地面中心**，方便落地对齐、跳跃缩放与左右镜像（`facing: 1 | -1`）。

```text
root（整体位移、挤压拉伸、左右镜像）
├── shadow（姿态计算的落地阴影 { scaleX, opacity }；内置 SvgPuppetRenderer 不绘制）
└── body（一体化身体/纸骨：倾斜、呼吸、摇摆、2.5D 转身投影）
    ├── legL（步态中按纵深前后排序）
    ├── legR（turn=1 静态时远腿隐藏）
    ├── armL（随姿态与 turn 在前后绘制槽间切换）
    ├── armR（2.5D 侧面转身时藏于身体后）
    ├── face（眼、眼皮、眉、腮红、嘴；随 turn 视差与远眼收拢）
    ├── clip（顶部挂件/回形针；拆为身后 clipBack 与身前 clipFront）
    └── chains.<id>[0..N]（Verlet 物理链，锚于背部上角，永不遮脸）
```

绘制顺序（由后至前，物理纵深）：

`clipBack -> chains -> 双腿（远腿 -> 近腿；turn=1 静态时远腿隐藏） -> 后臂槽 -> body -> 丝带结 -> clipFront -> face -> 前臂槽`

`turn` 由 `0`（正面）经 `0.5`（半转）到 `1.0`（侧面）时，纸面变窄、远侧肢体被 `body` 遮挡、远眼压缩并向侧面单眼收拢、物理链锚点紧贴收窄后的轮廓边线。

## 3. 三层状态机与视线仲裁

### Layer 1：身体层（`PetPuppetEngine.setPose`）

- `stand`：按 `speed` 1D 连续混合（`0` 待机微呼吸 -> `50` 3/4 侧身慢走 -> `100` 前倾快跑）；`sit`：坐姿贴地面线。
- `sleep`：`setPose('sleep')` / `pet.sleep()` 执行 `sleep_enter` -> `sleep`；`pet.wake()` / 切回 `stand` 执行 `sleep_wake` -> `stand`。
- `drag`：围绕顶部挂点单摆悬吊，带拉伸与物理链惯性。
- `cover_eyes`：隐私避让——敏感字段（`password` / `payment` / `captcha`）聚焦时转身（`turn` + 手臂遮挡）。
- 多阶段动作自动衔接 `*_enter` -> `*` -> `*_exit`（`groom`、`eat`、`bounce`、`pounce`、`cast`——后仰蓄力丝带扬起、前倾释放、收势）；移动衔接 `jump` -> `fall` -> `land` -> `stand`。
- 叠加层：`pet.triggerInteract('pet' | 'poke')` 在当前姿态上叠加挤压回弹，不打断主姿态。

### Layer 2：表情层（`PetPuppetEngine.setExpression`）

眼皮、眉毛、眼瞳缩放、腮红以 ~130ms 指数插值过渡，独立于身体动作。合法 `eyeStyle`（由 [`tools/pack/validate.mjs`](../tools/pack/validate.mjs) 强制）：`open` | `closed_sleepy` | `closed_happy` | `dizzy`。内置 `mouth` 嘴型：`smile` | `happy` | `sad` | `surprised` | `angry` | `cat` | `wavy` | `smug` | `thinking`，另可经 `parts.customMouths` 自定义。`bookmark` 包内置 **11 种表情**：`neutral`、`happy`、`sad`、`angry`、`surprised`、`sleepy`、`shy`、`dizzy`、`smug`、`thinking`、`content`。

### Layer 3：眼睛层与视线仲裁（`gazeMode = 'auto'`）

1. **抑制态（最高优先级）：** 睡眠姿态或闭眼表情（`suppressEyes: true`，如 `sleepy`、`shy`、`dizzy`、`cover_eyes`）锁定瞳孔并忽略 `triggerBlink()`。
2. **动作内生视线：** 行走/跑步（`stand` 且 `speed > 8`）目视前方；`read` 左右扫行；`look_around` 左右巡视；`climb` 抬头；`fall` 低头。
3. **空闲跟随：** 待机/坐下/挥手时跟随 `setLook(x, y)`，以椭圆边界钳制瞳孔不出眶。

## 4. 宠物包格式（`*.petpack.json`）

由 [`tools/pack/validate.mjs`](../tools/pack/validate.mjs) 校验。

| 字段 | 必填 | 类型 | 校验与说明 |
|---|---|---|---|
| `formatVersion` | 是 | `number` | 必须为 `1`，其他值被校验器拒绝。 |
| `id` | 是 | `string` | 匹配 `/^[a-z0-9_-]+$/`；用作文件名 `<id>.petpack.json` 与全局包缓存键。 |
| `name` | 是 | `string` | 非空显示名（宿主 UI）。 |
| `description` | 否 | `string` | 简短介绍。 |
| `referenceImage` | 否 | `string` | 设计稿相对路径，供设计稿叠图比对；`pack.mjs` 导出生产包时剥离。 |
| `viewBox` | 是 | `object` | `{ width, height, originX, originY }` 均为有限数字；地面接触点为 SVG 空间 `(originX, originY)`。 |
| `palette` | 是 | `object` | 必填：`body`、`stroke`（字符串）、`strokeWidth`（数字）。可选：`bodyShade`、`accent`、`accentDark`、`blush`。部件可引用 `$body`、`$bodyShade`、`$stroke`、`$accent`、`$accentDark`、`$foldShade`、`$bodyFlat`。 |
| `rig` | 是 | `object` | 必填枢轴 `{ x, y }`：`bodyPivot`（相对地面原点）；`legLPivot`、`legRPivot`、`armLPivot`、`armRPivot`、`facePivot`、`clipPivot`（相对 `bodyPivot`）；正数 `eyeSpan`。可选：`bodyHalfWidth`、`eyeY`、`mouthY`、`ribbonSide`（`1` 或 `-1`）。 |
| `chains` | 否 | `object` | 物理链 ID 映射（`0..N` 条 Verlet 链）。每条必填 `segments`（`1..12`）、`widths`（若提供，`length === segments + 1`）、`restOffsets`（若提供，`length === segments`），以及 `segmentLength`、`anchorX`、`anchorY`、`gravity`、`damping`、`windScale`、`waveAmp`、`waveFreq`、`restStiffness`、`fill`、`shade`。 |
| `parts` | 是 | `object` | 必填非空数组：`body`、`armL`、`armR`、`legL`、`legR`。可选：`clipBack`、`clipFront`、`customMouths`。旧字段 `bodyLower` / `bodyUpper` 被拒绝。每项为 `{ tag: "path" \| "rect" \| "circle" \| "ellipse", attrs: { ... } }` 或 `{ type: "image", src: "./sprite.png", x, y, width, height }`。 |
| `expressions` | 是 | `array` | 非空；必须含 `name: "neutral"`；重名被拒绝。`eyeStyle` 须在 `VALID_EYE_STYLES` 内；`mouth` 须匹配 `BUILTIN_MOUTHS` 或 `parts.customMouths`。 |
| `supportedPoses` | 否 | `string[]` | 非空且必须含 `"stand"`；超出 38 个内置动作的姿态会警告需在运行时经 `registerPose()` 注册。 |
| `skills` | 否 | `SkillDef[]` | 技能集（见下）。不声明则使用引擎通用技能池。互动/属性/原语越界校验失败。 |
| `materialBias` | 否 | `Record<MaterialName, number>` | 材质推断乘数修正（1 为中性，最大 4），体现这只宠物眼中的页面。 |

### 38 个内置动作（`BUILTIN_POSES`）

- **基础与拖拽：** `stand`、`sit`、`sleep_enter`、`sleep`、`sleep_wake`、`drag`
- **物理与移动：** `climb`、`climb_edge`、`climb_hold`、`climb_crest`、`jump`、`fall`、`land`、`toss`
- **日常与性格：** `peek`、`read`、`yawn_stretch`、`look_around`、`flutter`、`happy_hop`、`startle`、`wave`、`cover_eyes`
- **多阶段循环：** `groom_enter`、`groom`、`groom_exit`、`eat_enter`、`eat`、`eat_exit`、`bounce_enter`、`bounce`、`bounce_exit`、`pounce_enter`、`pounce`、`pounce_exit`、`cast_enter`、`cast`、`cast_exit`

### 技能（`SkillDef[]`）

技能是页面互动：宠物对页面内容做一件看得见、能撤销的事——划重点、折页角、盖章、摘字、放大镜、系书签丝带——做完页面原样恢复。作者选择互动与呈现；引擎管目标适配（摘字要有标题、折角要有卡片）、禁区/隐私区排除、snapshot 恢复纪律与时序。自定义互动代码不开放——新互动只能作为引擎原语加入。

```json
{
  "id": "highlight-mark",
  "interaction": "highlight",
  "name": { "en": "Highlight", "zh-CN": "划重点" },
  "element": "light",
  "power": 0.6, "cooldownMs": 80000, "pose": "cast", "weight": 1.15,
  "castPose": { "variant": "sweep", "amplitude": 1, "wind": 1 },
  "description": { "en": "Sweeps its ribbon along a line of text.", "zh-CN": "丝带扫过一行文字。" },
  "line": { "en": "This is the key line.", "zh-CN": "这行是重点。" },
  "particle": { "color": "#EFC65C", "shape": "ribbon", "count": 6 },
  "targetPreference": { "materials": ["paper"], "platformKinds": ["heading", "quote"] }
}
```

- `interaction`：`highlight`、`dog-ear`、`stamp`、`pluck-glyph`、`magnify`、`bookmark-tie`、`tap-ripple`、`underline`、`corner-fold` 之一。自带书签纸灵用前六个，通用池用后三个。
- `element`（声明 `interaction` 时可选）：10 系之一——`fire`、`water`、`electric`、`ice`、`wind`、`shadow`、`light`、`gravity`、`sound`、`data`。决定墨色与选目标时的材质亲和。只声明 `element` + `effects`（13 种原语取 1–3 个）的旧技能仍可校验与运行：引擎按元素映射到页面互动（如 `data` → `pluck-glyph`、`gravity` → `bookmark-tie`）。
- `mark`（可选，双语）：`interaction: "stamp"` 的印章文字（默认已阅 / READ）。
- `pose` 必须在 `supportedPoses` 内声明（通常用 `cast`；运行时缺失回退 `stand`）。`name`/`line` 双语齐全；`weight` 影响自主选择权重，`targetPreference` 影响选目标偏好。
- `castPose`（可选）在 `cast_enter`/`cast`/`cast_exit` 三段时序之上叠加每个技能自己的施法身体语言：`variant` 取 `spin`、`reach`（踮脚伸手）、`sweep`（丝带横扫）、`fling`、`magnet`（身体被吸向前+回形针颤动）、`hop`（小跳+翻页摇摆）、`tap`、`orbit`、`breeze`。`amplitude`（0–1.5）缩放姿态幅度，`wind`（-2–2）缩放丝带风力。`description`（可选，双语）在演示站展示区展示。
- `particle.color` 决定互动的墨色/丝带点缀色；`particle.shape` 是物质母题名：`paper-scrap`、`ribbon`、`dart`、`clip`、`glyph`、`ink-drop`、`ink-bloom`、`ember-scrap`、`frost`、`static-scrap`、`paper-ring`、`ash-scrap`、`paper-petal`。

### 最小合法示例

原样保存即可通过 `node tools/pack/validate.mjs my-pet.petpack.json`：

```json
{
  "formatVersion": 1,
  "id": "paper-blob",
  "name": "Paper Blob",
  "viewBox": { "width": 200, "height": 200, "originX": 100, "originY": 176 },
  "palette": { "body": "#FEF1E9", "stroke": "#3C3633", "strokeWidth": 4 },
  "rig": {
    "bodyPivot": { "x": 0, "y": -30 }, "legLPivot": { "x": -14, "y": -2 }, "legRPivot": { "x": 14, "y": -2 },
    "armLPivot": { "x": -30, "y": -44 }, "armRPivot": { "x": 30, "y": -44 },
    "facePivot": { "x": 0, "y": -72 }, "clipPivot": { "x": 0, "y": -108 }, "eyeSpan": 16, "mouthY": 12
  },
  "parts": {
    "body": [{ "tag": "rect", "attrs": { "x": -30, "y": -100, "width": 60, "height": 100, "rx": 14, "fill": "$body", "stroke": "$stroke", "stroke-width": 4 } }],
    "armL": [{ "tag": "rect", "attrs": { "x": -8, "y": 0, "width": 10, "height": 24, "rx": 5, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "armR": [{ "tag": "rect", "attrs": { "x": -2, "y": 0, "width": 10, "height": 24, "rx": 5, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "legL": [{ "tag": "rect", "attrs": { "x": -6, "y": 0, "width": 12, "height": 28, "rx": 6, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "legR": [{ "tag": "rect", "attrs": { "x": -6, "y": 0, "width": 12, "height": 28, "rx": 6, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }]
  },
  "expressions": [{ "name": "neutral", "label": "Neutral", "eyeStyle": "open", "mouth": "smile" }],
  "supportedPoses": ["stand", "sit", "sleep_enter", "sleep", "sleep_wake", "drag", "cover_eyes"]
}
```

## 5. 新增宠物的流水线

1. 复制 [`pets/_template/`](../pets/_template/petpack.json) 为 `pets/<new_id>/`，填写 `viewBox`、`palette`、`rig`、`parts`、`expressions`。
2. 校验：`node tools/pack/validate.mjs pets/<new_id>/petpack.json`
3. 打包（`dist/packs/<new_id>.petpack.json`、离线 `.petpack.js` 回退、`manifest.js`）：`node tools/pack/pack.mjs --all`
4. 在演示站（`apps/site/` 展示区）或任意页面用 `Pawge.mount({ pet: '<new_id>' })` 挂载，实机验收动作、表情与技能，再发布定型 `.petpack.json`。
