# Pawge 官网主页 (`apps/site/`)

Pawge 产品的正式官网主页，同时也是后续「页面感知与物理」阶段的真实网页元素试验场。

## 页面构成

- **顶部导航栏**（`.site-header`）：品牌标志与产品锚点链接（设计理念、一行接入、标准宠物包、隐私安全演示）。
- **首屏介绍区**（`#top`）：Pawge 一句话定位、核心特性摘要、引导操作与页面世界观矢量示意图（[`assets/page-world-map.svg`](./assets/page-world-map.svg)）。
- **设计理念与三层架构区**（`#philosophy`）：手绘代码木偶理念、引用块（`blockquote`）、五项核心原则（`<ol>`）、三层并发示意图（[`assets/puppet-layers.svg`](./assets/puppet-layers.svg)）及内置互动介绍（`<ul>`）。
- **快速接入示例区**（`#quickstart`）：Script 标签与 npm 接入代码展示（`<pre><code>`），带一键复制按钮。
- **标准宠物包生态区**（`#petpack`）：纯数据 `.petpack.json` 理念图解（[`assets/pack-blueprint.svg`](./assets/pack-blueprint.svg)）及角色扩展、框架适配与创意工坊规划。
- **隐私安全与禁区演示表单区**（`#sandbox-form`）：明确声明为纯前端离线演示样本，包含普通文本、邮箱、`type="password"` 密码框、`autocomplete="cc-number" / "cc-exp" / "cc-csc"` 支付卡号字段，以及搭配离线示例图 [`assets/captcha-sample.svg`](./assets/captcha-sample.svg) 的验证码输入域。
- **页脚与宠物入住层**（`.site-footer` + `.pawge-pet-stage`）：右下角接入真实运行的书签精灵，仅调用通用木偶引擎公开 API（`PetPuppet.createPetPuppet`），支持底边巡逻行走、闲置眨眼/视线跟随、点击摸头/戳身反馈、拖拽悬吊与松手物理坠落。

## 如何打开运行

本主页**零前端构建依赖**、100% 离线运行（无任何外部链接或网络字体），仅引用仓库构建产物：

1. 先在仓库根目录运行一次构建，生成 `dist/pet-engine.min.js` 与 `dist/packs/bookmark.petpack.json`：

   ```bash
   npm run build
   ```

2. 之后可以用任意方式打开：
   - 直接用浏览器双击打开 `apps/site/index.html`（`file://` 协议下自动回退读取 `dist/packs/bookmark.petpack.js`）；
   - 或在仓库根目录启任意静态服务器（例如 `npx serve .`），访问 `/apps/site/`。
