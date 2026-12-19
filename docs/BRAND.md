# Pawge 品牌与视觉基准

官网、README、扩展图标与社区分发共用的视觉语言。Logo 与色板沿用旧 main 分支已定版的设计，本文件在此基础上补充了官网的界面规范。

## 1. 标志

标志是一只通用宠物扒着浏览器上沿探头：宠物真正住在网页里，不绑定任何单一角色（书签精灵与像素变色龙都只是宠物包）。

定版为手写 SVG：`viewBox="0 0 100 100"`，`rx="23"` 圆角底板，加上头部、双爪和带三颗控制点的浏览器窗框条。

| 文件 | 特点 | 适用 |
|---|---|---|
| [`brand/pawge-logo-coral.svg`](../brand/pawge-logo-coral.svg) | 珊瑚底、纸白宠物 | **首选主标**：浅色页眉、应用与扩展图标、页签 |
| [`brand/pawge-logo-cream.svg`](../brand/pawge-logo-cream.svg) | 奶油底、墨色宠物 | 深底，或珊瑚等高饱和背景 |
| [`brand/pawge-logo-dark.svg`](../brand/pawge-logo-dark.svg) | 墨底、纸白宠物 | 社交分享卡片、克制的编辑风版面 |
| [`brand/favicon.svg`](../brand/favicon.svg) · `favicon-32x32.png` · `favicon-16x16.png` | 同珊瑚版 | 浏览器标签页 |
| `brand/pawge-logo-180.png` · `pawge-logo-512.png` | 珊瑚版栅格 | 需要位图的场合 |

扩展图标 `apps/extension/build/icons/icon-{16,32,48,128}.png` 由珊瑚版栅格化得到，随仓库提交。

## 2. 色彩

| 角色 | 名称 | Hex | 用途 |
|---|---|---|---|
| 主字与线条 | 墨 Ink | `#3C3633` | 正文、深色徽标底、高对比轮廓 |
| 主强调 | 珊瑚 Coral | `#EA6B58` | 主识别色、Logo 底、大面积色块与装饰 |
| 次表面 | 奶油 Cream | `#FEF1E9` | 分段底色、卡片与标签底 |
| 画布 | 纸白 Paper | `#FFF9F2` | 主背景 |

辅点色（窗框上非活跃的圆点）：珊瑚版 `#E8D9CF`，奶油版 `#CFC8C0`，深色版 `#6B6560`。

上表是 **Logo 色板**，只用于标志本身。界面另有一套更中性的色板（2026-12 第三轮重做，方案见 [`docs/SITE_DESIGN.md`](SITE_DESIGN.md)），让宠物成为页面上唯一的彩色主角：

| 角色 | Hex | 用途 |
|---|---|---|
| 画布 | `#FFFFFF` | 主背景 |
| 分段 | `#F7F6F4` | 交替分段、卡片底 |
| 墨 | `#1C1A19` | 标题、正文、主按钮底 |
| 次文字 | `#4F4A46` / `#6B6560` | 正文段落 / 说明与标签 |
| 发丝线 | `#E7E4E0` | 分隔线、卡片描边 |
| 珊瑚 | `#E8553E` | 图标与小面积强调 |
| 深珊瑚 | `#C0412B` | 链接与眉标文字（AA 对比度） |

**对比度规则**：珊瑚原色只做图标和装饰，文字一律用深珊瑚或墨色，都满足 WCAG 2.2 AA。深色模式的对应取值见 `apps/site/src/styles/site.css` 顶部的变量表，并由站点测试用 axe 逐页检查。

宠物自己的配色属于宠物包（书签精灵 `#FBF6EE / #DF4A2F / #2A2420`，像素变色龙 `#52B068 / #D9E56B / #173837`），不进入品牌色板；变色龙的淡绿 `#E3F3E6` 只用作它自己卡片的底色。

## 3. 字体

零第三方字体请求：

- 展示标题（首屏、页面标题、分段标题、宠物名）：中文 **思源宋体 Heavy**（Noto Serif SC 900），拉丁 **Source Serif 4 Display Black**，均自托管、SIL OFL 1.1。中文按站上实际用字裁子集，流程见 `apps/site/fonts/README.md` 与 `docs/SITE_DESIGN.md` 第 7 节。
- 正文与界面：拉丁字母与数字用 **Inter**（可变字重，自托管在 `apps/site/public/fonts/`，SIL OFL 1.1）；中文用系统字体 `"PingFang SC", "HarmonyOS Sans SC", "Hiragino Sans GB", "Microsoft YaHei"`。
- 宋体只给展示标题；小标题、正文、按钮、表格一律黑体。
- 等宽：`ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace`。
- 字号层级：展示 136（`clamp` 到手机 10.4vw）/ 页面标题 76 / 分段标题 56 / 小标题 21 / 正文 17 / 说明 14。宋体标题字重 900，字距 `-0.02em` 到 `-0.028em`。

## 4. 标语

- 中文：把整张网页，变成它的小世界。
- 英文：Turn any webpage into its little world.

官网首屏与 README 头图的标语整句用墨色宋体，不再给第二行上珊瑚色。

## 5. 使用规范

- **最小尺寸**：界面与文档里的徽标不小于 `24×24 px`，页眉 `28–36 px`（官网 `28 px`）；favicon 可到 `16×16`。
- **留白**：四周不小于徽标宽度的 `0.25×`；徽标与字标的间距也不小于 `0.25×`。
- **选版**：浅底用珊瑚版；深底用珊瑚版或奶油版，不要把墨色版贴在接近 `#3C3633` 的暗底上。
- **严禁**：改动几何或纵横比；擅自改色、霓虹、渐变涂抹；重阴影或描边发光（投影最多 `0 2px 6px rgba(60, 54, 51, 0.16)`）；**用书签精灵或任何宠物的剪影冒充品牌 Logo、favicon 或扩展图标**。

## 6. 界面基线（官网）

- 白色画布配暖灰分段，`1px` 发丝线，圆角：卡片 `16–24px`，展板 `28px`，按钮全圆角；只有窗口和浮层用投影。
- 首页主视觉是一扇真实的浏览器窗口，地址栏就是宠物控制栏，两只宠物在窗口里的文章上活动。
- 宠物立绘取自宠物的真实渲染（`apps/site/public/images/pets/`），不另画；宠物美术本身以宠物包为准。
- 像素宠物放大显示时必须使用 `image-rendering: pixelated`。

## 7. 门面素材

| 文件 | 尺寸 | 用途 |
|---|---|---|
| `.github/assets/banner-{light,dark}.png` | 2560×1280 | README 头图（深浅主题）：左边字标与标语，右边两张短片静帧，由 `apps/studio/scripts/render-promo.mjs` 生成 |
| `.github/assets/film-{en,zh}.webp` | 800×450，15 fps，29.6 秒循环 | README 宣传短片的动图版；同一条片子的 1920×1080 MP4 用于社交平台与发布页，两者都由 `apps/studio/scripts/render-film.mjs` 生成 |
| `.github/assets/still-{en,zh}-{pluck,tongue,stamp,camouflage}.jpg` | 1440×900 | README 静帧：从短片布景帧里截出的四个动作瞬间，同样由 `render-film.mjs` 生成 |
| `.github/assets/studio.png` | 2560×1600 | README 的 Pet Studio 截图，由 `render-promo.mjs` 生成 |
| `.github/assets/social-preview.png` · `social-preview-zh.png` | 1280×640 | GitHub 社交预览：墨色 Logo、字标和一句标语居中，不加其他元素 |
| `.github/assets/architecture-{light,dark}.png` | 2400×1160 | README 架构图 |
| `.github/assets/pet-{bookmark,chameleon}.png` | 透明底 | README 宠物介绍，由 `apps/studio/scripts/render-portraits.mjs` 生成 |
