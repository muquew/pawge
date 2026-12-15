# Pawge 官网与实时演示 (`apps/site/`)

Pawge 的产品展示站与真实现场验证页，遵循 [Brand Identity](../../docs/BRAND.md) 的暖纸/深墨配色体系，接入统一的多语言核心 [`packages/i18n`](../../packages/i18n/src/index.js)（词库统一维护于根目录 [`locales/`](../../locales/manifest.json)，构建期按需注入 `dist/i18n/`，页面 HTML 不内置静态译文）。

## 页面构成

- **[`index.html`](./index.html) · [`site.css`](./site.css) · [`site.js`](./site.js)**：
  - **宣传首屏与双宠互动控制台**：暖纸网格与粗墨像素描边风格，左侧核心主张与实时感知状态条，右侧集成宠物切换、技能/动作/表情面板与直接点击宠物呼出的快捷浮盘。
  - **真实现场舞台与拟态栖木**（`#playground`）：提供可逆 DOM 技能落脚卡片 `#skillStage`、像素风景插画、4 块拟态变色栖木与三项核心特性卡，并接入统一 `World` (`PerceptionOverlay`) 感知透视。
  - **隐私退让演示区**（`#manners`）：对比普通输入框、密码框与支付/验证码保护区，演示双宠不可关闭的隐私捂眼与模态让位护栏。
  - **一行接入代码卡**（`#install`）：支持 Script / npm / React / Vue / Svelte / Angular / WordPress 一站切换，包名随所选宠物同步更新。
- **共享多语言与样式**：词源 [`../../locales/`](../../locales/manifest.json)、构建产物 `dist/i18n/site.js`、公共样式 [`common.css`](./common.css)。

## 运行方式

```bash
npm run build
```

构建生成 `dist/` 后即可在仓库根目录起静态服务访问 `/apps/site/index.html`（或直接离线打开）。
