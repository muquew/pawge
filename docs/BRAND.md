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

**对比度规则**：珊瑚原色在纸白上只有约 3:1，所以只用于大字号标题、色块和装饰。正文链接与小字用加深的珊瑚 `#B23F2C`，主按钮用 `#C0432F` 底配白字，都满足 WCAG 2.2 AA。深色模式的对应取值见 `apps/site/src/styles/site.css` 顶部的变量表。

宠物自己的配色属于宠物包（书签精灵 `#FFF3E8 / #EA6B58 / #3C3633`，像素变色龙 `#3F9E56 / #54CA72 / #102214`），不进入品牌色板；变色龙的淡绿 `#E3F3E6` 只用作它自己卡片的底色。

## 3. 字体

零外部字体请求，全部使用系统字体：

- 界面：`"HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- 等宽：`ui-monospace, "Cascadia Code", Consolas, monospace`
- 字标 **Pawge**：字重 700–900，字距 `-0.02em` 至 `-0.035em`。大标题同样用 800–900 的字重和收紧的字距。

## 4. 标语

- 中文：把整张网页，变成它的小世界。
- 英文：Turn any webpage into its little world.

第二行（“变成它的小世界。” / “into its little world.”）用珊瑚色。

## 5. 使用规范

- **最小尺寸**：界面与文档里的徽标不小于 `24×24 px`，页眉 `28–36 px`（官网 `32 px`）；favicon 可到 `16×16`。
- **留白**：四周不小于徽标宽度的 `0.25×`；徽标与字标的间距也不小于 `0.25×`。
- **选版**：浅底用珊瑚版；深底用珊瑚版或奶油版，不要把墨色版贴在接近 `#3C3633` 的暗底上。
- **严禁**：改动几何或纵横比；擅自改色、霓虹、渐变涂抹；重阴影或描边发光（投影最多 `0 2px 6px rgba(60, 54, 51, 0.16)`）；**用书签精灵或任何宠物的剪影冒充品牌 Logo、favicon 或扩展图标**。

## 6. 界面基线（官网）

- 暖纸面画布、`1px` 浅边框、温和圆角（卡片 `14px`，大块 `24px`，与 Logo 的 `rx=23%` 呼应）、柔和的双层投影。
- 首页主视觉沿用 Logo 的构图：书签精灵扒着浏览器窗口上沿探头，像素变色龙趴在窗口一角。
- 宠物立绘取自宠物的真实渲染（`apps/site/public/images/pets/`），不另画；宠物美术本身以宠物包为准。
- 像素宠物放大显示时必须使用 `image-rendering: pixelated`。

## 7. 门面素材

| 文件 | 尺寸 | 用途 |
|---|---|---|
| `.github/assets/banner-{light,dark}.png` | 2560×1280 | README 头图（深浅主题），由 `apps/studio/scripts/render-promo.mjs` 生成 |
| `.github/assets/promo-{highlight,stamp,tongue}.png` | 1600×1120 | 矢量宣传插画：荧光笔、盖章、舌头叼字；画面不放文字说明，说明写在 README |
| `.github/assets/social-preview.png` · `social-preview-zh.png` | 1280×640 | GitHub 社交预览：墨色 Logo、字标和一句标语居中，不加其他元素 |
| `.github/assets/demo.webp` | 800×450，12 fps | README 演示动图，两只宠物在演示文章页（`apps/studio/demo.html`）上表演，由 `apps/studio/scripts/record-demo.mjs` 录制 |
| `.github/assets/architecture-{light,dark}.png` | 2400×1160 | README 架构图 |
| `.github/assets/pet-{bookmark,chameleon}.png` | 透明底 | README 宠物介绍，由 `apps/studio/scripts/render-portraits.mjs` 生成 |
