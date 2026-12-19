# Pawge 品牌与视觉基准

官网、README、扩展、Studio 与社区分发共用的视觉语言。2026-12 整体升级时重定：**纸白、墨色、一支荧光笔**。页面本身保持安静，颜色留给宠物。

## 1. 标志

一只通用宠物扒着浏览器窗框探头：宠物住在网页里，不绑定任何一只角色（书签精灵与像素变色龙都只是宠物包）。手写 SVG，`viewBox="0 0 100 100"`，`rx="23"` 圆角底板。

| 文件 | 特点 | 适用 |
|---|---|---|
| [`brand/pawge-logo.svg`](../brand/pawge-logo.svg) | 荧光黄底、墨色宠物、白色窗框 | **主标**：页眉、扩展图标、页签、社交卡片 |
| [`brand/pawge-logo-ink.svg`](../brand/pawge-logo-ink.svg) | 墨底、白色宠物、黄色活动点 | 黄色背景上，或需要压暗的场合 |
| [`brand/pawge-logo-paper.svg`](../brand/pawge-logo-paper.svg) | 浅灰纸底、墨色宠物 | 单色印刷、极克制的版面 |
| [`brand/favicon.svg`](../brand/favicon.svg) · `favicon-32x32.png` · `favicon-16x16.png` | 同主标 | 浏览器标签页 |
| `brand/pawge-logo-180.png` · `pawge-logo-512.png` | 主标栅格 | 需要位图的场合 |

全部 PNG（含 `apps/site/public/favicon-32x32.png` 与扩展图标 `apps/extension/build/icons/icon-{16,32,48,128}.png`）由 `node apps/studio/scripts/render-brand.mjs` 从 `brand/pawge-logo.svg` 栅格化，改了 SVG 就重跑，不要手改位图。

## 2. 色彩

| 角色 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| 纸 | `#FFFFFF` | `#0F0E0C` | 画布 |
| 纸 2 / 纸 3 | `#F4F3F0` / `#EBE9E4` | `#171512` / `#201E1A` | 分段、代码块、控件底 |
| 墨 | `#16130F` | `#F3F0EA` | 标题、正文、主按钮 |
| 墨 2 / 墨 3 | `#48423B` / `#736C62` | `#C9C2B7` / `#9B9488` | 正文段落 / 说明与标签 |
| 发丝线 | `#E6E2DB` / `#CFC9BF` | `#2A2723` / `#3D3934` | 分隔线、卡片描边 |
| 荧光黄 | `#FFE14A` | `#F2D33A` | **唯一的品牌强调色**：主标底、标题里的一处高亮、选中态、便签 |
| 舞台 | `#11100E` | `#000000` | 首页“两位住客”与宠物页的暗色展台 |

- 荧光黄只做底色，上面的字永远是墨色 `#16130F`（对比度 15:1）；不要把黄色当文字色用在白底上。
- 朱红 `#C8361F` 与叶绿 `#2F7F3D` 只出现在演示内容里（印章、徽章），不做界面强调。
- 深色模式取值以 `apps/site/src/styles/site.css` 顶部变量为准，站点测试用 axe 逐页检查对比度。
- 宠物自己的配色属于宠物包（见各自的 `design/README.md`），不进入品牌色板。

## 3. 字体

零第三方字体请求，全部自托管（SIL OFL 1.1）：

| 用途 | 字体 | 说明 |
|---|---|---|
| 拉丁展示与界面 | **Bricolage Grotesque** 400–800 | `apps/site/public/fonts/bricolage-latin.woff2`；标题用 800、`opsz 96`，字距收到 `-0.035em` 左右 |
| 中文展示 | **得意黑 Smiley Sans** | 只有一个字重，自带斜势；源字体在 `apps/site/fonts/`，官网构建时按用字裁成子集（`apps/site/build/display-font.mjs`），缺字直接构建失败 |
| 正文 | 系统字体 | `system-ui, -apple-system, "Segoe UI", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei"` |
| 代码 | 系统等宽 | `ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace` |

展示字只用在标题与少量大字上；正文、按钮说明、表单都用系统字体，保证长文可读。

## 4. 标语

- 中文：给网页养只宠物。（首屏排成两行：“给网页，/ 养只**宠物**。”）
- 英文：Keep a pet on your page.（“Keep a **pet** on your page.”）

加粗处是荧光笔高亮的那个词，全站只此一处。旧标语“把整张网页，变成它的小世界”已退役。

## 5. 使用规范

- **最小尺寸**：界面里的徽标不小于 `24×24 px`，页眉 `28–32 px`；favicon 可到 `16×16`。
- **留白**：四周不小于徽标宽度的 `0.25×`；徽标与字标“Pawge”（Bricolage 800）的间距同样不小于 `0.25×`。
- **选版**：白底、墨底都用主标；黄色底上用墨底版。
- **严禁**：改几何或纵横比；改色、渐变、霓虹、发光；重阴影；**用书签精灵、变色龙或任何宠物的剪影冒充 Logo、favicon 或扩展图标**。

## 6. 界面基线

- 白纸画布、发丝线分隔、少用卡片；圆角：控件 `10px`，卡片 `16px`，展板 `26px`，按钮全圆角。只有浮层与窗口用投影。
- 一页只有一处荧光笔高亮。不用眉标、药丸标签、`›` 箭头、渐变背景、大号数字行这类模板套路。
- 宠物立绘、截图、动图全部来自真实渲染，不另画；像素宠物放大一律 `image-rendering: pixelated`。
- 运行时的气泡、菜单、目标选择器与官网共用这套颜色（`packages/stage/src/host.ts` 的 `CHROME_CSS`），扩展弹窗与 Studio 也一样。

## 7. 门面素材

全部可重跑，先 `pnpm --filter @pawge/studio build`：

| 文件 | 尺寸 | 由谁生成 |
|---|---|---|
| `apps/studio/dist/film/pawge-film-{en,zh}.mp4` | 1920×1080，30 fps，约 30 秒 | `render-film.mjs [en\|zh]`：宣传短片，见下 |
| `.github/assets/film-{en,zh}.webp` | 800×450，15 fps | 同上，README 里的循环动图 |
| `.github/assets/still-{en,zh}-{pluck,tongue,stamp,camouflage}.jpg` | 1440×900 | 同上，短片布景里截下的真实静帧 |
| `.github/assets/banner{,-zh}-{light,dark}.png` | 2560×1280 | `render-promo.mjs`：README 头图，右边是两张静帧 |
| `.github/assets/social-preview{,-zh}.png` | 1280×640 | 同上，GitHub 社交预览（需在仓库设置里手动上传） |
| `.github/assets/architecture{,-zh}-{light,dark}.png` | 2400×1252 | 同上，README 架构图 |
| `.github/assets/studio.png` | 2560×1600 | 同上，Pet Studio 截图 |
| `.github/assets/pet-{bookmark,chameleon}.png`、`apps/site/public/images/pets/*.png` | 透明底 | `render-portraits.mjs`：宠物立绘与姿态 |
| `pets/<pet>/design/*.png` | 1600 宽 | `render-design-sheets.mjs`：宠物设定图 |
| 上面第 1 节的位图 | — | `render-brand.mjs` |

**宣传短片**：布景 `apps/studio/film.html` 是一篇普通文章，两只宠物用真实运行时在上面表演，没有一帧是手绘或录屏。Playwright 假时钟逐帧推进（安装后立刻 `pauseAt`，时钟定在下午，`Math.random` 固定种子），每次渲染结果一样。结构按 HyperFrames 的短片写法：开场揪字 → 字标与标语 → 四段技能（吐舌拽按钮、读完盖章、拟态变色、折书角）→ “页面原样还你”并现场量出改动数 0 → 墨色铺满、标语 → 片尾。顺序：`render-film.mjs en`、`render-film.mjs zh`，然后 `render-promo.mjs`。`PAWGE_FILM_DRY=1` 只跑布景、每半秒存一张小图并打印技能起止，用来对排期。
