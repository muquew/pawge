# Pawge 官网主页 (`apps/site/`)

Pawge 产品的官网宣传主页，以精简高对比排版展示**小宠物真正住进网页、踩上台沿、感受滚动风、避开隐私禁区**的核心体验，并完整预备后续「页面感知与物理」所需的标准 HTML 结构与敏感表单样本。

同时，本主页本身即兼作对外公开入口（`Pawge.mount` 与 `data-pawge-pet`）的「陌生页面验证场」，集中覆盖各类 DOM 元素普查与敏感禁区表单样本。

## 页面结构

- **顶部毛玻璃导航栏**（`.site-header`）：品牌标志与锚点链接（探索 / 接入 / 边界）。
- **居中主舞台**（`#top`）：核心大标题、一句话介绍、主行动按钮与主视觉插画（[`assets/hero-stage.svg`](./assets/hero-stage.svg)）。
- **深色画廊带**（`#explore`）：`blockquote` 与三张分层细节 SVG 展板（[`assets/feature-ledge.svg`](./assets/feature-ledge.svg)、[`assets/feature-wind.svg`](./assets/feature-wind.svg)、[`assets/feature-shield.svg`](./assets/feature-shield.svg)）。
- **轻量代码接入区**（`#quickstart`）：三条极简亮点（`<ul>`）与带语法高亮的可切换代码块（`Script 标签` / `npm 引入`）。
- **隐私边界表单区**（`#safety-demo`）：明确标注虚构演示样本，含普通输入、密码框、支付卡号/有效期/CVV 字段以及搭配离线验证码图（[`assets/captcha-sample.svg`](./assets/captcha-sample.svg)）的输入域。
- **页脚与感知入住**：右下角接入通用木偶引擎 (`PetPuppet.createPetPuppet`) 与页面感知模块 (`PawgeCore.createPageWorld`)；页脚内嵌「感知可视化」开关与「跳上低平台 / 站上标题 / 图片 / 按钮 / 代码块 / 走下边缘 / 回地面」指引按钮，开启可视化后也可直接点击任意绿色平台框让宠物跳上活动。

## 运行方法

```bash
npm run build
```

构建（生成 `dist/pet-engine.min.js`、`dist/pawge-core.min.js` 与 `dist/packs/bookmark.petpack.*`）后直接双击打开 `apps/site/index.html`（或通过静态服务器访问 `/apps/site/`）。
