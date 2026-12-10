# Pawge 官网与实时演示 (`apps/site/`)

Pawge 的产品展示站与真实现场验证页，遵循 [Brand Identity](../../docs/BRAND.md) 的暖纸/深墨配色体系，接入统一的多语言核心 [`packages/i18n`](../../packages/i18n/src/index.js)（词库统一维护于根目录 [`locales/`](../../locales/manifest.json)，构建期按需注入 `dist/i18n/`，页面 HTML 不内置静态译文）。

## 页面构成

- **[`index.html`](./index.html) · [`site.css`](./site.css) · [`site.js`](./site.js)**：
  - **首屏即时感知与唯一多栈接入卡**：主主张 + 「跳上台沿 / 透视台沿 / 回地面」现场交互，配 Script / npm / React / Vue / Svelte / Angular / WordPress 一站切换代码卡与实时感知条。
  - **隐私避让与引文落脚**：围绕可落脚引用框与本地样本表单（普通输入 / 密码框 / 卡号 / 离线验证码图 [`captcha-sample.svg`](./assets/captcha-sample.svg)）演示 `cover_eyes` 隐私避让。
- **共享多语言与样式**：词源 [`../../locales/`](../../locales/manifest.json)、构建产物 `dist/i18n/site.js`、公共样式 [`common.css`](./common.css)。

## 运行方式

```bash
npm run build
```

构建生成 `dist/` 后即可在仓库根目录起静态服务访问 `/apps/site/index.html`（或直接离线打开）。
