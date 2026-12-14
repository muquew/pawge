# Pawge 品牌与视觉基准

对外视觉语言，供官网、Studio、README 与社区分发使用。
资产以仓库根 [`assets/`](../assets/) 为准。

## 1. 标志含义

通用宠物扒着浏览器上沿探头的剪影：宠物真正住在网页里，不绑定
单一角色（书签精灵只是数据宠物包）。维护者定版手写 SVG
（`viewBox="0 0 100 100"`，`rx="23"` 圆角底板 + 头部双爪 +
带三颗控制点的浏览器窗框条）。

## 2. 色彩

| 角色 | 名称 | Hex | 用途 |
|---|---|---|---|
| 主字与线条 | 墨 Ink | `#3C3633` | 正文主墨色、深色徽标底、高对比轮廓 |
| 主强调 | 珊瑚 Coral | `#EA6B58` | 主识别色、珊瑚版底、首个活跃圆点、CTA 点缀 |
| 次表面 | 奶油 Cream | `#FEF1E9` | 浅色卡片/标志底、标签底 |
| 画布 | 纸白 Paper | `#FFF9F2` | 主背景、反白宠物主体与窗框底 |

辅点色（非活跃圆点）：珊瑚版 `#E8D9CF`、奶油版 `#CFC8C0`、
深色版 `#6B6560`。

## 3. 资产清单

| 文件 | 特点 | 适用 |
|---|---|---|
| [`pawge-logo-coral.svg`](../assets/pawge-logo-coral.svg) | 珊瑚底 + 纸白宠物 | **首选主标**：浅色页眉、应用图标、页签 |
| [`pawge-logo-cream.svg`](../assets/pawge-logo-cream.svg) | 奶油底 + 墨色宠物 | 深底、珊瑚/高饱和背景 |
| [`pawge-logo-dark.svg`](../assets/pawge-logo-dark.svg) | 墨底 + 纸白宠物 | 社交卡片、暖色文档画布的视觉锚点 |
| [`favicon.svg`](../assets/favicon.svg) | 同珊瑚版 | 现代浏览器标签页 |
| [`favicon-32x32.png`](../assets/favicon-32x32.png) / [`favicon-16x16.png`](../assets/favicon-16x16.png) | PNG 圆角透明底 | 桌面/紧凑标签栏兜底 |
| [`social-preview-en.png`](../assets/social-preview-en.png) / [`social-preview-zh.png`](../assets/social-preview-zh.png) | `1280×640`，纸白点阵底 + 深色 Logo + 单行标语 | GitHub Social Preview 与社区分享 |
| [`readme-banner-light.svg`](../assets/readme-banner-light.svg) / [`readme-banner-dark.svg`](../assets/readme-banner-dark.svg) | 横版 `880×180` | GitHub 浅/深主题 README 头图 |

全部资产由 [`tools/assets/generate.mjs`](../tools/assets/generate.mjs)
统一生成（零第三方依赖；SVG 纯 Node，PNG 复用本地 Chrome/Edge
无头渲染；不依赖 `tasks/`）：

```bash
node tools/assets/generate.mjs            # 全套 SVG + PNG 到 assets/
node tools/assets/generate.mjs --svg-only # 仅矢量
```

社交分享图规范：只保留深色 Logo（`224×224`）+ `Pawge` 字标 +
一句单行标语居中；不套外层浏览器边框、不堆小号代码条，
避免与 Logo 自身窗框符号重影。

## 4. 使用规范

- **最小尺寸**：UI/文档徽标 ≥`24×24 px`，页眉推荐 `28–36 px`
  （site `32 px`，studio `28 px`）；favicon 可到 `16×16`。
- **安全留白**：四周 ≥徽标宽度 `0.25×`；横版组合中徽标与字标
  间距 ≥`0.25×`（头图 `104 px` 徽标配 `28 px` 间距）。
- **选版**：浅底（`#FFF9F2`/`#FEF1E9`/`#FFFFFF`）用 coral，
  克制黑白/编辑风卡片用 dark；深底（`#3C3633`/`#181615`/`#0D1117`）
  用 cream 或 coral，勿把 dark 直接贴近 `#3C3633` 的暗底；
  珊瑚高饱和背景用 cream 或 dark。
- **严禁**：改几何/纵横比（保持 `1:1`，不增删耳/眼/爪/窗框路径）；
  擅自改色（霓虹色、渐变涂抹）；重阴影/描边发光（微投影不超
  `0 2px 6px rgba(60, 54, 51, 0.16)`）；用书签精灵剪影冒充
  品牌 Logo 或 favicon。

## 5. 字体与界面基线

零外部字体请求、纯离线原生排版：

- UI 栈：`"HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB",
  "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- 等宽栈：`ui-monospace, "Cascadia Code", Consolas, monospace`
- 字标：**`Pawge`**，字重 `700–900`，字距 `-0.02em` 至 `-0.035em`。
- 质感：暖纸面画布 + `1px` 轻边框 + 温和圆角（呼应 `rx=23%`），
  交互克制、无多余装饰。
