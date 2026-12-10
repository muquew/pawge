> 语言与权威性说明：本文档为保留的中文原版。标准字段定义与最新动作清单请以英文主文档 [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md) 为准。

# 通用网页宠物木偶引擎与标准宠物包规范

## 1. 架构与职责边界

系统采用**「通用表演引擎 + 纯数据宠物包」**彻底解耦的双层架构：

1. **通用木偶运行时引擎（`dist/pet-engine.min.js`）**
   - 零第三方依赖，包含 14 根标准骨骼正向运动学、2.5D 伪转身与前后遮挡切换、Verlet 柔性挂件物理链（丝带/尾巴/耳朵，带地面碰撞约束）、以及身体/表情/眼睛三层并行状态机。
   - **只做表演，不做业务决策**：何时走、往哪走、何时睡觉、何时切换心情均由外部网页主程序通过标准 API 控制。
2. **标准宠物包（`*.petpack.json`）**
   - **一只宠物 = 一个独立 JSON 文件**（部件定义 + 骨骼枢轴 + 物理挂件参数 + 表情参数 + 支持动作列表）。
   - 支持纯矢量 SVG 图元，也支持混合透明 WebP/PNG 切件（`tools/pack/pack.mjs` 打包时自动内联为单文件 Data URI）。
3. **通用宠物调试与验收台（`apps/studio/`）**
   - 与任何具体宠物解耦，用于导入任意 `.petpack.json` 进行多尺寸（80/120/240）、多底色（浅/深/彩）、慢放与单步帧检、参数热调、设计稿叠图比对、骨骼节点检查及一键导出定型包。

---

## 2. 标准 14 根骨骼与 2.5D 遮挡机制

坐标系原点 `(0, 0)` 固定在角色**脚底地面中心**，方便落地对齐、跳跃阴影缩放与左右镜像翻转：

```text
root (01. 根节点：整体位移、挤压拉伸、左右镜像)
├── shadow (02. 落地柔边阴影：贴地独立缩放)
└── body (03. 一体化身体骨：控制整体倾斜、呼吸、摇摆与 2.5D 转身透视缩放)
    ├── legL (04. 左腿骨，地面落地与步态前后层)
    ├── legR (05. 右腿骨，turn=1 静态时远侧自动隐藏)
    ├── armL (06. 左臂骨，随真实物理前后层级动态切槽)
    ├── armR (07. 右臂骨，半转/侧面时远侧自动隐藏)
    ├── face (08. 脸部骨，受 2.5D 转身视差、远眼收拢隐去与视线驱动)
    ├── clip (09. 顶部挂件/回形针骨，前后双层夹在纸正反两面)
    └── chains.<id>[0..N] (10~13. 柔性物理挂件链，随身体角点透视缩放，永不遮脸或压臂)
```

- **真实物理层级与 2.5D 遮挡（Draw Order）**：
  - 绘制层级按物理前后纵深排列：`clipBack（纸后） → 物理挂件链（体侧/纸后） → 双腿（远腿→近腿，turn=1 静态时远腿隐藏） → 后景手臂槽（远臂及待机贴边手臂） → body 整纸本体 → 丝带结 → clipFront（纸前） → face（五官） → 前景手臂槽（转身近臂及前伸抬臂动作）`。
  - 随着 2.5D `turn` 从 `0`（正面）转向 `0.5`（半转）与 `1.0`（真侧面），纸面宽度线性收缩、远侧手臂与远侧腿依物理透视隐去、远眼缩窄并向近眼收拢至侧面单眼、丝带结与物理锚点紧贴收窄后的背部边线。

---

## 3. 三层并行状态机与视线仲裁

### Layer 1：身体层（Body Layer）
- **基础姿态**：
  - `stand`：根据 `speed (0~100)` 进行 **1D 连续混合**（`0` 待机微呼吸 → `50` 3/4 侧身慢走 → `100` 前倾快跑）。
  - `sit`：坐姿轻晃，稳贴地面线。
  - `sleep`：对外统一调用 `setPose('sleep')` 或 `sleep()`，内部自动执行 `sleep_enter`（平滑躺下）→ `sleep`（慢呼吸睡眠循环）；调用 `wake()` 或切回 `stand` 时自动执行 `sleep_wake`（伸懒腰起身）→ `stand`。
  - `drag`：围绕顶部挂点单摆悬吊，身体纵向微拉长、四肢垂晃、挂件受拖拽速度惯性甩动。
- **单次与日常动作**：`jump`（蓄力→腾空→自动衔接 `land` 缓冲→`stand`）、`fall`、`land`、`peek`、`read`、`yawn_stretch`（联动张嘴打哈欠→自动回 `stand`）、`look_around`、`wave`、`startle`（受惊弹起→自动回 `stand`）等。
- **叠加互动层（Additive）**：`triggerInteract('pet' | 'poke')` 在当前任意姿态上叠加挤压回弹反馈，不打断主姿态。

### Layer 2：表情层（Expression Layer）
- 所有眼皮开合、眉毛位移/角度、眼瞳缩放、腮红浓度均以 **~130ms 指数平滑插值**过渡，嘴型切换附带微弹性缩放，行走或运动中可随时独立变脸。
- 标杆宠物「书签精灵」内置 10 种表情：`neutral`（平静）、`happy`（开心）、`sad`（难过）、`angry`（生气）、`surprised`（惊讶）、`sleepy`（困）、`shy`（害羞）、`dizzy`（晕眩）、`smug`（得意）、`thinking`（思考）。

### Layer 3：眼睛层与视线优先级仲裁（Eye Layer）
自动模式下（`gazeMode = 'auto'`）严格按以下优先级平滑弹簧过渡：
1. **抑制态（最高优先级）**：处于睡眠或闭眼类表情（`sleepy` / `shy` / `dizzy`）时，自动锁定瞳孔并忽略外部 `triggerBlink()`，杜绝闭眼穿帮。
2. **动作内生视线**：`stand` 且 `speed > 8` 行走/跑步时**自动目视行进前方**（不回头盯鼠标）；`read` 左右匀速扫行阅读；`look_around` 左右巡视；`climb` 抬头；`fall` 低头看地。
3. **外部空闲视线**：待机、坐下、挥手等空闲状态下平滑跟随外部传入的 `setLook(x, y)`，并通过椭圆边界归一化保证四角极限位置瞳孔不出眶。

---

## 4. 标准宠物包格式（`*.petpack.json`）

```json
{
  "id": "pet_slug",
  "name": "宠物显示名",
  "description": "简介",
  "viewBox": { "width": 260, "height": 260, "originX": 130, "originY": 224 },
  "palette": {
    "body": "#FEF1E9",
    "bodyShade": "#F2DDD0",
    "stroke": "#3C3633",
    "strokeWidth": 4.6,
    "accent": "#EA6B58",
    "accentDark": "#C84B3C",
    "blush": "#F6A096"
  },
  "rig": {
    "bodyPivot": { "x": 0, "y": -32 },
    "legLPivot": { "x": -20, "y": -4 },
    "legRPivot": { "x": 20, "y": -4 },
    "armLPivot": { "x": -43, "y": -56 },
    "armRPivot": { "x": 43, "y": -56 },
    "facePivot": { "x": 0, "y": -88 },
    "clipPivot": { "x": 10.5, "y": -123 },
    "eyeSpan": 19.5,
    "eyeY": 0,
    "mouthY": 14.5,
    "ribbonSide": 1
  },
  "chains": {},
  "parts": {
    "body": [],
    "clipBack": [],
    "clipFront": [],
    "armL": [],
    "armR": [],
    "legL": [],
    "legR": []
  },
  "expressions": [
    { "name": "neutral", "label": "平静", "eyeStyle": "open", "mouth": "smile" }
  ],
  "supportedPoses": ["stand", "sit", "sleep_enter", "sleep", "sleep_wake", "drag"]
}
```

---

## 5. 新增一只宠物的标准流水线

1. 复制 `pets/_template/` 为 `pets/<new_id>/`，按设计稿填写 `petpack.json` 的配色、枢轴、部件路径与表情。
2. 运行 `node tools/pack/validate.mjs pets/<new_id>/petpack.json` 校验完整性。
3. 运行 `node tools/pack/pack.mjs --all` 生成 `dist/packs/<new_id>.petpack.json` 并更新调试台清单。
4. 打开 `apps/studio/index.html`（或直接将 `.petpack.json` 拖入调试台窗口），在 80/120/240 尺寸与三底色下验收动作、调优物理手感，点击「导出包」定型交付。
