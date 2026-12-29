# Pawge 品牌与视觉基准

官网、README、扩展、Studio 与社区分发共用的视觉语言。2026-12 整体升级时重定：**纸白、墨色、一支荧光笔**。页面本身保持安静，颜色留给宠物；官网更放得开：首页整片荧光黄，别的页是一面贴着纸的墙（见 [`SITE_DESIGN.md`](SITE_DESIGN.md) 第 3 节）。

## 1. 标志

一只宠物从一页纸后面探出头，两只爪子搭在纸边：宠物住在网页里，不绑定任何一只角色（书签精灵与像素变色龙都只是宠物包）。只用三种形状（一块墨色的头、两只竖椭圆的白眼睛、一页白纸），所以缩到 16 px 仍然认得出。手写 SVG，`viewBox="0 0 100 100"`，`rx="23"` 圆角底板。

| 文件 | 特点 | 适用 |
|---|---|---|
| [`brand/pawge-logo.svg`](../brand/pawge-logo.svg) | 荧光黄底、墨色宠物、白纸墨边、墨色爪子 | **主标**：页眉、扩展图标、社交卡片（官网另存一份 `apps/site/public/logo.svg`，Studio 一份 `apps/studio/src/assets/pawge-logo.svg`） |
| [`brand/pawge-logo-ink.svg`](../brand/pawge-logo-ink.svg) | 墨底、白色宠物、黄色纸页 | 黄色背景上（官网首页的页眉，副本 `apps/site/public/logo-ink.svg`；短片片尾），或需要压暗的场合 |
| [`brand/pawge-logo-paper.svg`](../brand/pawge-logo-paper.svg) | 浅灰纸底、墨色宠物 | 单色印刷、极克制的版面 |
| [`brand/favicon.svg`](../brand/favicon.svg) · `favicon-16x16.png` · `favicon-32x32.png` | **小尺寸专用版**：眼睛放大、纸边加粗、去掉爪子 | 浏览器标签页、16 / 32 px 扩展图标 |
| `brand/pawge-logo-180.png` · `pawge-logo-512.png` | 主标栅格 | 需要位图的场合 |

全部 PNG（含 `apps/site/public/favicon-32x32.png` 与扩展图标 `apps/extension/build/icons/icon-{16,32,48,128}.png`）由 `node apps/studio/scripts/render-brand.mjs` 栅格化：32 px 及以下用 `favicon.svg`（爪子在 32 px 下会糊成一团），其余用主标；SVG 副本也由它同步。改了 SVG 就重跑，不要手改位图。

## 2. 色彩

| 角色 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| 纸 | `#FFFFFF` | `#0F0E0C` | 画布 |
| 纸 2 / 纸 3 | `#F4F3F0` / `#EBE9E4` | `#171512` / `#201E1A` | 分段、代码块、控件底 |
| 墨 | `#16130F` | `#F3F0EA` | 标题、正文、主按钮 |
| 墨 2 / 墨 3 | `#48423B` / `#736C62` | `#C9C2B7` / `#9B9488` | 正文段落 / 说明与标签 |
| 发丝线 | `#E6E2DB` / `#CFC9BF` | `#2A2723` / `#3D3934` | 分隔线、卡片描边 |
| 荧光黄 | `#FFE14A` | `#F2D33A` | **唯一的品牌强调色**：主标底、标题里的一处高亮、选中态、便签 |
| 夜 | `#16130F` | `#16130F` | 官网首页最下面讲隐私的那一片，全站只此一处 |

- 荧光黄只做底色，上面的字永远是墨色 `#16130F`（对比度 14:1，深色模式 12:1）；不要把黄色当文字色用在白底上。
- 朱红 `#C8361F` 与叶绿 `#2F7F3D` 只出现在演示内容里（印章、徽章），不做界面强调。
- 深色模式取值以 `apps/site/src/styles/site.css` 顶部变量为准，站点测试用 axe 逐页检查对比度。
- 宠物自己的配色属于宠物包（见各自的 `design/README.md`），不进入品牌色板；官网上只有它自己的海报用（`apps/site/src/pets/<id>.ts`）。
- 官网贴东西的墙：`#E8E5DD`（深色 `#1A1814`），海报投在墙上的影子 `#CDC8BC`（深色 `#0A0908`）。

## 3. 字体

零第三方字体请求，全部自托管（SIL OFL 1.1）：

| 用途 | 字体 | 说明 |
|---|---|---|
| 拉丁展示与界面 | **Bricolage Grotesque** 400–800 | `apps/site/public/fonts/bricolage-latin.woff2`；标题用 700、`opsz 96`，字距 `-0.022em`（大字）到 `-0.01em`（小标题）。不要用 800 配更紧的字距：字腔会糊成一团 |
| 中文展示 | **得意黑 Smiley Sans** | 中文展示字只用这一款（官网、短片、头图、社交卡片都一样），只有一个字重，自带斜势，字距 `0`；源字体在 `apps/site/fonts/`，官网构建时按用字裁成子集（`apps/site/build/display-font.mjs`），缺字直接构建失败 |
| 正文 | 系统字体 | `system-ui, -apple-system, "Segoe UI", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei"` |
| 代码 | 系统等宽 | `ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace` |

展示字只用在标题与少量大字上；正文、按钮说明、表单都用系统字体，保证长文可读。

## 4. 标语

- 官网、社交预览图：在网页上养只宠物。（首屏排成两行：“在网页上 / 养只**宠物**。”）英文：Keep a pet in your browser.（“Keep a **pet** / in your browser.”）
- README 头图、宣传短片：给网页养只宠物。英文：Keep a pet on your page.

加粗处是荧光笔高亮的那个词，全站只此一处。官网首屏整片就是荧光黄，这个词反过来印在一张白纸上。旧标语“把整张网页，变成它的小世界”已退役。

## 5. 使用规范

- **最小尺寸**：界面里的主标不小于 `24×24 px`，页眉 `28–32 px`；更小就换 `favicon.svg`。
- **留白**：四周不小于徽标宽度的 `0.25×`；徽标与字标“Pawge”（Bricolage 750，字距 `-0.025em`）的间距同样不小于 `0.25×`。
- **选版**：白底、墨底都用主标；黄色底上用墨底版。
- **严禁**：改几何或纵横比；改色、渐变、霓虹、发光；重阴影；**用书签精灵、变色龙或任何宠物的剪影冒充 Logo、favicon 或扩展图标**。

## 6. 界面基线

- 白纸画布、发丝线分隔、少用卡片；圆角：控件 `10px`，卡片 `16px`，官网的窗口 `18px`（首页那扇 `24px`），按钮全圆角。
- **层次只有一种说法：墨线描边 + 向右下的硬投影**，像一张印好的卡片从纸面上抬起来。`--lift-1` = `0 0 0 1.5px 墨, 3px 3px 0 1.5px 墨`（按钮、气泡、菜单），`--lift-2` 把偏移加到 `6px`（卡片、浮层、Studio 面板）；深色模式偏移用纯黑。官网（海报例外：没有墨线，影子落在墙上）、运行时气泡与菜单、Studio（面板与卡片同为 `--lift-2`，悬浮聊天球 `--lift-1`）、扩展弹窗、短片窗口、README 图都用这一种，不用灰色模糊阴影。贴着页面的东西（宠物脚下）才用接触阴影：一块扁平、硬边、单色的椭圆，宽不超过身体，只落在脚下那块平台的范围里，不会伸出卡片边缘。
- **气泡尾巴是一截书签丝带**：宽 20 px、伸出 20 px，墨线描边 + 纸色，下端剪出 7 px 深的燕尾缺口，1 倍屏上也认得出；尾尖对准宠物的头（不是身体中心），跟着宠物左右移动；不用通用三角。宠物吐舌时起手那句话收起，气泡不挡舌头。
- 一页只有一处荧光笔高亮；官网的宠物页例外，句子里能点的字都涂了黄。不用眉标、药丸标签、`›` 箭头、渐变背景、大号数字行这类模板套路。
- 宠物立绘、截图、动图全部来自真实渲染，不另画；像素宠物放大一律 `image-rendering: pixelated`。
- 运行时的气泡、菜单、目标选择器与官网共用这套颜色（`packages/stage/src/host.ts` 的 `CHROME_CSS`），扩展弹窗与 Studio 也一样。

## 7. 门面素材

全部可重跑，先 `pnpm --filter @pawge/studio build`：

| 文件 | 尺寸 | 由谁生成 |
|---|---|---|
| `apps/studio/dist/film/pawge-film-{en,zh}.mp4` | 1920×1080，30 fps，约 47 秒 | `render-film.mjs [en\|zh]`：宣传短片，见下 |
| `.github/assets/film-{en,zh}.webp` | 800×450，15 fps | 同上，README 里的循环动图 |
| `.github/assets/still-{en,zh}-{tongue,stamp}.webp` | 6:5，2 倍像素 | 同上，短片布景里按 2 倍像素直接截 PNG 再存成无损 WebP（像素画不能有压缩噪点）；每张框住一整栏（左栏：眉题到引文；右栏：两张卡片），不切字 |
| `.github/assets/banner{,-zh}-{light,dark}.png` | 2560×1280 | `render-promo.mjs`：README 头图，专门排的一张：左边字标、标语、一句话，右边一扇浏览器窗口，里面两张卡片按短片布景的样式排出来，变色龙（原生像素画 3 倍整数放大、`image-rendering: pixelated`）站在黄色卡片上朝“收藏”按钮吐舌，书签精灵站在窗口顶边上；中文正文设 `PAWGE_FILM_SANS_ZH` 用 Noto Sans SC 顶替苹方 |
| `.github/assets/social-preview{,-zh}.png` | 1280×640 | 同上，转发官网和仓库链接时带出来的图：标语和说明跟官网首屏一样，最下面写官网地址。官网自动用新的，GitHub 用英文那张，要在仓库设置里手动上传 |
| `.github/assets/architecture{,-zh}-{light,dark}.png` | 2400×1252 | 同上，README 架构图 |
| `.github/assets/studio.png` | 2560×1760 | 同上，Pet Studio 截图（只展开宠物、技能两段，面板整块收得住） |
| `.github/assets/pet-*.png`、`apps/site/src/pets/*.webp` | 透明底 | `render-portraits.mjs`：README 的宠物立绘、官网海报上的那张大的（404 页也用） |
| `apps/site/public/images/moments/*.{mp4,webm,webp}` | 960×600，30 fps，不到 5 秒 | `apps/site/build/moment-shots.mjs`（先 `pnpm --filter @pawge/sdk build`，不用 Studio）：官网首页的两段真实小短片（半夜点醒它、捂眼睛）和各自的定格 |
| `pets/<pet>/design/*.png` | 1600 宽 | `render-design-sheets.mjs`：宠物设定图 |
| 上面第 1 节的位图 | — | `render-brand.mjs` |

**宣传短片**：布景 `apps/studio/film.html` 是一篇普通文章，两只宠物用真实运行时在上面表演，没有一帧是手绘或录屏。Playwright 假时钟逐帧推进（安装后立刻 `pauseAt`，时钟定在下午，`Math.random` 固定种子），每次渲染结果一样。结构按 HyperFrames 的短片写法，围绕变色龙在黄色上藏身：冷开场贴着黄色阅读角，变色龙一点点变黄 → 拉开成整页，字标与标语 → 吐舌拽按钮、读完盖章 → 回到整页看纸飞机兜一圈 → 推近看它落下、折书角 → 变色龙再藏进黄色一次 → “页面原样还你”并现场量出改动数 0 → 黄色从阅读角漫出铺满全屏、标语 → 片尾。镜头全部满屏，画面边缘只落在空白处。顺序：`render-film.mjs en`、`render-film.mjs zh`，然后 `render-promo.mjs`。`PAWGE_FILM_DRY=1` 只跑布景、每半秒存一张小图并打印技能起止，用来对排期。
