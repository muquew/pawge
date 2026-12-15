<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/readme-banner-light.svg" />
    <img alt="Pawge" src="./assets/readme-banner-light.svg" width="880" />
  </picture>
</p>

<p align="center"><a href="https://www.npmjs.com/package/@pawge/pawge"><img alt="npm" src="https://img.shields.io/npm/v/@pawge/pawge" /></a></p>

<p align="center"><strong>一行脚本，一只宠物住进你的网页。</strong></p>

<p align="center">
  <a href="./README.md">English</a> · 简体中文 ·
  <a href="https://muquew.github.io/pawge/">在线演示</a> ·
  <a href="./docs/GUIDE.zh-CN.md">接入指南与 API</a> ·
  <a href="./docs/README.md">文档</a>
</p>

## 特性

- **页面感知。** 感知标题、按钮、卡片、图片的真实位置并在其上行走、攀爬，探索整个页面不两点往返，台沿滚出视口后自己回来。
- **隐私与不打扰。** 在密码与支付输入前转身避让，填表单时让到一旁，弹窗时退至背景。
- **技能。** 它会偶尔对页面本身做点事：划一行重点、折起卡片一角、盖一枚已阅章、从标题里摘个字再放回去、用回形针放大文字，或把丝带系在元素上作书签。每个标记停留数秒，然后页面原样恢复。全部可配置（`skills`、`speech`、`skillFrequency`、`skillEffects`），默认克制低频。
- **行为与表情。** 三十余种动作、十一种表情、昼夜作息，并记得自己去过哪里；点它会转身打招呼，快速滚动会吓它一跳。
- **两只宠物。** 书签纸灵（默认）与全代码绘制的像素变色龙——施放变色技能后皮肤变成周围元素的颜色并常驻；`mount({ pet: 'chameleon' })` 选变色龙，省略 `pet` 即书签。两只都住在[演示页](https://muquew.github.io/pawge/)上，点宠物可触发各自的技能、动作与表情。
- **离线与零依赖。** 无账号、无云服务、无遥测。

## 快速接入

脚本标签，无需构建：

```html
<script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" data-pawge-pet="bookmark" defer></script>
```

npm，适用于打包项目（`npm install @pawge/pawge`）：

```js
import { mount } from '@pawge/pawge';
import bookmark from '@pawge/pawge/pets/bookmark';

mount({ pet: bookmark }); // 或 mount({ pet: 'chameleon' })；省略 pet 即书签
```

框架适配器封装同一套 mount API：[`@pawge/react`](./packages/adapters/react/README.md) · [`@pawge/vue`](./packages/adapters/vue/README.md) · [`@pawge/svelte`](./packages/adapters/svelte/README.md) · [`@pawge/angular`](./packages/adapters/angular/README.md) · [WordPress 插件](./packages/adapters/wordpress/README.md)（zip 在 [Releases](https://github.com/muquew/pawge/releases) 下载）。全部属性、参数与常见问题见[接入指南](./docs/GUIDE.zh-CN.md)。

## 宠物包

一只宠物就是一个纯数据文件 `*.petpack.json`；引擎不写死任何角色。[`pets/`](./pets/) 内置两只：`bookmark`（SVG 木偶：部件、骨骼、表情）与 `chameleon`（像素渲染器：全代码绘制、变色皮肤）。格式见[规格](./docs/PET_PUPPET_SPEC.md)，模板在 [`pets/_template/`](./pets/_template/petpack.json)。

## 路线图

- 创作工坊：分享宠物包
- 可选 AI 大脑插件（[规格](./docs/BRAIN_PLUGIN_SPEC.md)）
- 浏览器扩展

## 参与贡献

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。本地检查：`npm run build && npm test`。

## 许可证

[Apache-2.0](./LICENSE)：可自由使用、学习、修改、再分发，包括用在商业产品中。Pawge 名称与 logo 不在 Apache-2.0 授权范围内——fork 不能冒充官方 Pawge。
