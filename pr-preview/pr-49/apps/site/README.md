# Pawge 官网与实时演示 (`apps/site/`)

Pawge 的产品展示站与真实现场验证页，遵循 [Brand Identity](../../docs/BRAND.md) 的暖纸/深墨配色体系，接入统一的多语言核心 [`packages/i18n`](../../packages/i18n/src/index.js)（词库统一维护于根目录 [`locales/`](../../locales/manifest.json)，构建期按需注入 `dist/i18n/`，页面 HTML 不内置静态译文）。

## 页面构成

- **[`index.html`](./index.html) · [`site.css`](./site.css) · [`site.js`](./site.js)**：
  - **首屏双宠栖息台与交互控制坞**：非对称首屏直接呈现书签纸灵（SVG 木偶）与像素变色龙（Code Pixel），内含常驻宠物控制台（技能 / 动作 / 表情 / 招回舞台）、实时感知读数、可逆技能体验卡（`#skillStage`）与变色栖木色块；同时点击页面中任意宠物仍可弹出快捷浮盘。
  - **隐私退让演示区**（`#manners`）：对比普通输入框、密码框与支付安全区（`data-pawge-zone="payment"`），演示两只宠物的不可关闭隐私捂眼与动作中止护栏。
  - **一行接入代码卡**（`#install`）：支持 Script / npm / React / Vue / Svelte / Angular / WordPress 一站切换，包名随所选宠物实时同步。
- **共享多语言与样式**：词源 [`../../locales/`](../../locales/manifest.json)、构建产物 `dist/i18n/site.js`、公共样式 [`common.css`](./common.css)。

## 运行方式

```bash
npm run build
```

构建生成 `dist/` 后即可在仓库根目录起静态服务访问 `/apps/site/index.html`（或直接离线打开）。
