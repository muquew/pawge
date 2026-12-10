<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/readme-banner-light.svg" />
    <img alt="Pawge" src="./assets/readme-banner-light.svg" width="880" />
  </picture>
</p>

<p align="center">
  <strong>一行脚本，一只宠物住进你的网页。</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> · 简体中文 ·
  <a href="https://muquew.github.io/pawge/">在线演示</a> ·
  <a href="./docs/GUIDE.zh-CN.md">接入指南与 API</a> ·
  <a href="./docs/README.md">文档</a>
</p>

<p align="center">
  <img alt="住在网页里的小生物" src="./assets/social-preview-zh.png" width="880" />
</p>

## 快速接入

```html
<script src="https://unpkg.com/pawge/dist/pawge.min.js" data-pawge-pet="bookmark" defer></script>
```

或用 npm：

```bash
npm install pawge
```

```js
import { mount } from 'pawge';
import bookmark from 'pawge/pets/bookmark';

mount({ pet: bookmark });
```

全部属性、参数与常见问题：[接入指南](./docs/GUIDE.zh-CN.md)。

## 为什么是 Pawge

- **页面感知。** 感知标题、按钮、卡片、图片的真实位置，在其上行走、攀爬，并随页面滚动跟随移动。
- **隐私与不打扰。** 在密码与支付输入前转身避让，填表单时让到一旁，弹窗时退至背景。
- **行为与表情。** 三十余种动作、十一种表情、昼夜作息，并记得自己去过哪里。
- **离线与零依赖。** 无账号、无云服务、无遥测。

## 接入方式

| | 包 | |
|---|---|---|
| 脚本标签 | `dist/pawge.min.js` | [指南](./docs/GUIDE.zh-CN.md) |
| 原生 JS / TS | [`pawge`](./packages/pawge/README.md) | [指南](./docs/GUIDE.zh-CN.md) |
| React 18+ | [`@pawge/react`](./packages/adapters/react/README.md) | |
| Vue 3 | [`@pawge/vue`](./packages/adapters/vue/README.md) | |
| Svelte 4+ | [`@pawge/svelte`](./packages/adapters/svelte/README.md) | |
| Angular 16+ | [`@pawge/angular`](./packages/adapters/angular/README.md) | |
| WordPress | [插件 zip](./packages/adapters/wordpress/README.md) | |

## 宠物包

一只宠物就是一个纯数据文件 `*.petpack.json`——部件、骨骼、表情。引擎不写死任何角色，`bookmark` 只是默认的那只。格式见 [PET_PUPPET_SPEC.md](./docs/PET_PUPPET_SPEC.md)，模板在 [`pets/_template/`](./pets/_template/petpack.json)。

## 路线图

- 创作工坊：分享宠物包
- 技能与可选 AI 大脑插件（[规格](./docs/BRAIN_PLUGIN_SPEC.md)）
- 浏览器扩展

## 参与贡献

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。本地检查：`npm run build && npm test`。

## 许可证

[FSL-1.1-ALv2](./LICENSE)：可自由使用、学习、修改，包括用在商业网站上——但不能作为竞争性商业产品再分发。每个版本在发布两年后自动转为 Apache 2.0。
