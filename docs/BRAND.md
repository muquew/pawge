# Pawge 品牌与视觉基准（Brand Identity）

本文档定义 Pawge 对外展示的统一视觉语言，供官网演示站、Studio 调试台、README 文档与社区分发使用。所有资产以仓库根目录 [`assets/`](../assets/) 下文件为准。

---

## 1. 品牌标志含义

Pawge 主标志刻画了一只**通用宠物扒着浏览器上沿探头**的剪影：代表「宠物真正住在网页里」，不绑定任何单一具体宠物角色（书签精灵等只是数据宠物包）。

标志几何为维护者定版手写 SVG（`viewBox="0 0 100 100"`，`rx="23"` 圆角矩形底板 + 宠物头部与双爪 + 带三颗控制点的浏览器窗框条）。

---

## 2. 色彩系统

基准四色与宠物包底层画风保持一致：

| 角色 | 名称 | Hex | 用途 |
|---|---|---|---|
| 主字与线条 | 墨（Ink） | `#3C3633` | 标题/正文主墨色、深色模式徽标底色、高对比轮廓与宠物眼部 |
| 主强调色 | 珊瑚（Coral） | `#EA6B58` | 品牌主识别色、珊瑚版徽标底色、浏览器首个活跃圆点、关键 CTA 点缀 |
| 次表面与浅底 | 奶油（Cream） | `#FEF1E9` | 浅色卡片底板、浅色标志底色、标签底色 |
| 画布与反白 | 纸白（Paper） | `#FFF9F2` | 主背景画布、反白宠物主体与浏览器窗框底色 |

标志细节辅色（随徽标版本适配边框/非活跃圆点对比度）：
- 珊瑚版辅点：`#E8D9CF`
- 奶油版辅点：`#CFC8C0`
- 深色版辅点：`#6B6560`

---

## 3. Logo 资产清单与背景适配

仓库根目录 [`assets/`](../assets/) 存放全套正式视觉资产：

### 3.1 基础徽标（SVG）

| 文件 | 视觉特点 | 适用背景 |
|---|---|---|
| [`assets/pawge-logo-coral.svg`](../assets/pawge-logo-coral.svg) | 珊瑚红底 `#EA6B58` + 纸白宠物 `#FFF9F2` | **首选主标**：浅色纸白/奶油网页页眉、应用图标、多数中性桌面环境与浅/深通用页签 |
| [`assets/pawge-logo-cream.svg`](../assets/pawge-logo-cream.svg) | 奶油底 `#FEF1E9` + 墨色宠物 `#3C3633` | **深底专属**：深色网页（`#3C3633` / `#181615`）、珊瑚色/高饱和色块背景下保持清晰边界 |
| [`assets/pawge-logo-dark.svg`](../assets/pawge-logo-dark.svg) | 墨色底 `#3C3633` + 纸白宠物 `#FFF9F2` | **卡片与展板焦点**：社交分享卡片、纸白/奶油暖色文档画布上建立强视觉锚点 |

### 3.2 站点 Favicon 与导出大图

| 文件 | 规格 | 用途 |
|---|---|---|
| [`assets/favicon.svg`](../assets/favicon.svg) | SVG 矢量（与珊瑚版一致） | 现代浏览器高精度标签页图标 |
| [`assets/favicon-32x32.png`](../assets/favicon-32x32.png) | `32×32` PNG（圆角透明底） | 常规桌面端 PNG 兜底 |
| [`assets/favicon-16x16.png`](../assets/favicon-16x16.png) | `16×16` PNG（圆角透明底） | 紧凑浏览器标签栏 PNG 兜底 |
| [`assets/social-preview-en.png`](../assets/social-preview-en.png) | `1280×640` PNG（纸白点阵底 + 顶部珊瑚线 + 深色 Logo + 英文标语） | GitHub 仓库 Social Preview 与英文 OpenGraph / 海外社区分享封面 |
| [`assets/social-preview-zh.png`](../assets/social-preview-zh.png) | `1280×640` PNG（纸白点阵底 + 顶部珊瑚线 + 深色 Logo + 中文标语） | 中文站点 `og:image` 与中文社区分享封面 |
| [`assets/readme-banner-light.svg`](../assets/readme-banner-light.svg) | 横版 `880×180` SVG（浅色卡片 + 珊瑚 Logo + Pawge 字标） | GitHub 浅色主题 README 头图 |
| [`assets/readme-banner-dark.svg`](../assets/readme-banner-dark.svg) | 横版 `880×180` SVG（深色墨底 + 珊瑚 Logo + 纸白字标） | GitHub 深色主题 README 头图 |

### 3.3 资产唯一生成源与重新导出

全部 SVG 与 PNG 品牌资产由仓库常驻工具 [`tools/assets/generate.mjs`](../tools/assets/generate.mjs) 统一生成（不依赖 `tasks/` 目录，后续清理任务书目录也不受影响；零第三方依赖，SVG 纯 Node 生成，PNG 复用本地 Chrome/Edge 无头协议渲染）：

```bash
# 重新生成全套 SVG 与 PNG 到根目录 assets/
node tools/assets/generate.mjs

# 仅生成纯矢量 SVG（无浏览器环境适用）
node tools/assets/generate.mjs --svg-only
```

> 社交分享图设计规范：保持高缩略图可读性，仅保留**深色版 Logo（`224×224`，1:1）+ `Pawge` 字标 + 一句单行标语**并居于画布视觉中心；不再套用外层浏览器边框或堆叠小号代码条，避免与 Logo 自身的浏览器窗框符号重影竞争。

---

## 4. Logo 使用规范

### 4.1 最小尺寸
- **UI 页眉与文档徽标**：不小于 `24×24 px`；页眉标准推荐尺寸为 `28–36 px`（`apps/site` 采用 `32 px`，`apps/studio` 采用 `28 px`）。
- **浏览器标签栏 Favicon**：可用到 `16×16 px` 与 `32×32 px`，需通过 `favicon-16x16.png` 与 `favicon-32x32.png` 兜底。

### 4.2 安全留白（Clear Space）
- 徽标四周应保留不少于徽标宽度 `0.25×`（四分之一边长）的净空区域，不让相邻文字、分割线或角标紧贴甚至侵入圆角边缘。
- 横版组合（如 README 头图）中，徽标与「**Pawge**」字标之间的水平间距不少于徽标宽度的 `0.25×`（`880×180` 头图中为 `104 px` 徽标配 `28 px` 间距）。

### 4.3 深浅背景选版规则
1. **浅底（`#FFF9F2` / `#FEF1E9` / `#FFFFFF`）**：优先使用 `pawge-logo-coral.svg`；需要克制黑白排版感或编辑风大片卡片（如社交分享图）时用 `pawge-logo-dark.svg`。
2. **深底（`#3C3633` / `#181615` / `#0D1117`）**：使用 `pawge-logo-cream.svg` 或 `pawge-logo-coral.svg`。避免将无外框的 `pawge-logo-dark.svg` 直接贴在接近 `#3C3633` 的暗底上。
3. **珊瑚高饱和背景**：使用 `pawge-logo-cream.svg` 或 `pawge-logo-dark.svg`。

### 4.4 严禁事项（Don'ts）
- **禁止改变几何路径与纵横比**：保持 `1:1` 等比缩放，不许拉扁、拉长或增删耳朵、眼睛、爪子、浏览器控制条路径。
- **禁止擅自改色**：不许替换品牌基准之外的高饱和霓虹色或渐变涂抹主徽标。
- **禁止附加重阴影/描边发光**：不在 SVG 上叠加霓虹外发光或厚重斜阴影；微弱自然投影不超过页眉规范（如 `0 2px 6px rgba(60, 54, 51, 0.16)`）。
- **禁止混用旧版占位图标**：不再以「书签精灵」单体剪影作为 Pawge 品牌 Logo 或站点 Favicon。

---

## 5. 字体倾向与界面基线

Pawge 坚持**零外部字体请求、纯离线 Crisp 原生排版**，中文优先调用系统现代无衬线字族，英文与数字保持紧凑字重与负字距张力：

- **UI 与展示字体栈（Sans-Serif）**：
  `"HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- **字标展示**：英文项目名统一写作 **`Pawge`**（首字母大写、加粗字重 `700–900`，微负字距 `-0.02em` 至 `-0.035em`），中文混排时保留适度呼吸感。
- **代码与配置等宽栈（Monospace）**：
  `ui-monospace, "Cascadia Code", Consolas, monospace`
- **质感方向**：暖纸面画布 + 清晰 `1px` 轻边框 + 温和圆角呼应主标志圆角（`rx=23%`），交互克制、无多余装饰噪音。
