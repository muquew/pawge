<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img alt="Pawge：住在网页上的小伙伴。把整张网页，变成它的小世界。书签精灵扒着浏览器窗口探头，像素变色龙趴在窗口一角。" src=".github/assets/banner-light.png" width="100%">
  </picture>
</p>

<h3 align="center">住在网页上的小伙伴，会和它在页面上找到的东西一起玩。</h3>

<p align="center">
  <a href="#快速开始"><b>快速开始</b></a> ·
  <a href="apps/site/src/content/zh/start.md">文档</a> ·
  <a href="#认识宠物">宠物</a> ·
  <a href="apps/site/src/content/zh/create.md">创作宠物</a> ·
  <a href="apps/extension">浏览器扩展</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/muquew/pawge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/muquew/pawge/actions/workflows/ci.yml/badge.svg?branch=next"></a>
  <a href="LICENSE"><img alt="许可：Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-c0432f"></a>
  <img alt="TypeScript 严格模式" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="零网络请求" src="https://img.shields.io/badge/network-zero%20requests-2f2a27">
  <a href="CONTRIBUTING.md"><img alt="欢迎 PR" src="https://img.shields.io/badge/PRs-welcome-1f9d55"></a>
</p>

<p align="center">
  <img alt="像素变色龙用舌头从标题里卷走一个字母；书签精灵给读完的卡片盖章，举起放大镜凑近看代码，借一个字母颠着玩，再折个书角。" src=".github/assets/demo.webp" width="800">
</p>

Pawge 让一只小宠物住进任何网页。它在标题上散步、在卡片边上打盹、顺着窗口边缘往上爬，兴致来了还会和页面互动：踩一下按钮、折个书角、给你读完的段落盖章、从标题里抠一个字出来玩。这些效果都是“借了要还”的：**Pawge 从不改写页面内容**，宠物离开后，页面与原来逐字节一致。

<p align="center">
  <img alt="书签精灵坐在卡片边上，旁边是它刚划好的两行荧光笔。" src=".github/assets/promo-highlight.png" width="32%">
  <img alt="书签精灵给卡片盖完 DONE 章，在旁边挥手。" src=".github/assets/promo-stamp.png" width="32%">
  <img alt="像素变色龙用舌头把 Hello, world 里的字母 o 卷走了。" src=".github/assets/promo-tongue.png" width="32%">
</p>

## 亮点

- 🐾 **一个标签或一个组件就能接入。** 放一行 `<script data-pets>`，或用 React、Vue、Svelte、`<pawge-companion>` 封装；服务端渲染安全。
- 🧭 **看得懂页面。** 只读的感知层在 8ms 空闲预算内识别标题、卡片、吸顶栏、嵌套滚动、Shadow DOM 与弹窗，从不读取页面文字。
- 🫧 **零残留特效。** 页面互动都经过事务化 DOM 沙箱，分四级效果通道；每次租约都会回滚，并有自检证明。
- 🔒 **默认守礼。** 遇到密码框会背过身去，遇到弹窗会让路，不进 iframe，不发网络请求，默认静音。在启用 Trusted Types 的严格 CSP 下测试通过。
- 🔋 **不拖累页面。** 可见时最高 60fps，空闲时降帧，标签页隐藏时完全停止。
- 🧩 **为扩展而生。** 躯体、运动、大脑、渲染管线是四个互相独立的契约。官方工具包可以和你自己的代码混用，并用官方宠物同款的一致性测试套件检验你的宠物。
- 🧳 **自己的宠物随身带。** 浏览器扩展让访客带着自己的宠物逛各个网站，还会跟着你在标签页之间走动。

## 快速开始

**一个 script 标签。** 两只官方宠物已内联，自托管这个文件即可在严格的 `script-src 'self'` CSP 下运行：

```html
<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"
        data-pets="bookmark,chameleon"
        data-locale="zh"
        defer></script>
```

**npm：**

```sh
npm install @pawge/sdk
```

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark, OFFICIAL_PETS.chameleon] });
await pawge.mount();
```

**React**（Vue、Svelte 与 Web Component 用法相同）：

```tsx
import { PawgeCompanion } from '@pawge/sdk/react';

export function App() {
  return <PawgeCompanion pets="bookmark,chameleon" />;
}
```

还可以当导演，安排它的表演：

```ts
pawge.director.goToElement('#pricing');
pawge.director.castSkill('stamp', { target: 'article p:last-of-type' });
pawge.director.say('欢迎回来！');
```

全部选项、框架封装与常见问题见[快速开始文档](apps/site/src/content/zh/start.md)。

## 认识宠物

<table>
  <tr>
    <td align="center" width="50%">
      <img alt="书签精灵" src=".github/assets/pet-bookmark.png" height="120"><br>
      <b>书签精灵</b> · <code>bookmark</code><br>
      <sub>夹在书页间长大的纸片精灵，爱读、爱整理，安静而认真，偶尔得意。</sub>
    </td>
    <td align="center" width="50%">
      <img alt="像素变色龙" src=".github/assets/pet-chameleon.png" height="120"><br>
      <b>像素变色龙</b> · <code>chameleon</code><br>
      <sub>好奇心旺盛又有点怕生的像素小龙，喜欢躲起来观察，被发现会害羞。</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">
      踩键回弹 · 折个书签角 · 抠字颠球 · 荧光划线 · 读完盖章 · 放大镜<br>
      <sub>三套美术方案：2D 骨骼（默认）、程序化矢量、卡通 3D</sub>
    </td>
    <td valign="top">
      拟态变色 · 吐舌拽按钮 · 舌卷一个字 · 叼走小徽章 · 跳踩卡片 · 蜕皮<br>
      <sub>位打包像素美术</sub>
    </td>
  </tr>
</table>

## 创作你自己的宠物

```sh
pnpm create pawge-pet my-pet
cd my-pet && pnpm install
pnpm studio
```

脚手架生成的宠物开箱即可运行，并已通过全部一致性测试。接下来逐层替换成你自己的设计：五种躯体后端任选（矢量、2D 骨骼、像素、图集、卡通 3D），再配上运动、带内驱与性格的大脑，以及经沙箱施放的技能。**Pet Studio** 提供刁钻的测试页、后端对比台、逐级技能检视台和混沌注入器。

<p align="center">
  <img alt="Pet Studio：两只官方宠物在拓扑试验场上，右侧面板列出宠物、调试叠加、模拟器与技能检视。" src=".github/assets/studio.png" width="800">
</p>

详见[宠物创作指南](apps/site/src/content/zh/create.md)。

## 工作原理

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/architecture-dark.png">
    <img alt="架构：感知层读取页面，微内核驱动由躯体、运动、大脑、渲染与技能组成的宠物，每个特效都经 DOM 沙箱借用并回滚；舞台、记忆与音效在内核两侧。" src=".github/assets/architecture-light.png" width="100%">
  </picture>
</p>

平台与宠物彻底解耦。内核只认 [`@pawge/contracts`](packages/contracts) 里的契约，任何实现了这些契约的模块都是一只宠物。完整规范见 [`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md)。

## 包一览

| 包 | 说明 |
| --- | --- |
| [`@pawge/sdk`](packages/sdk) | **从这里开始。** `createPawge`、单标签 IIFE，以及 React、Vue、Svelte、Web Component 封装 |
| [`@pawge/pet-bookmark`](pets/bookmark) · [`@pawge/pet-chameleon`](pets/chameleon) | 两只官方宠物 |
| [`create-pawge-pet`](tools/create-pawge-pet) | 新宠物脚手架 |
| [`@pawge/studio`](apps/studio) | Pet Studio，用 `pawge studio` 启动 |
| [`@pawge/testkit`](packages/testkit) | 各插拔点的一致性测试套件与测试替身 |
| [`@pawge/kit-render-2d`](packages/kit-render-2d) · [`@pawge/kit-render-3d`](packages/kit-render-3d) | 渲染管线与躯体后端 |
| [`@pawge/kit-motion`](packages/kit-motion) · [`@pawge/kit-brain`](packages/kit-brain) · [`@pawge/kit-skills`](packages/kit-skills) | 运动与寻路、大脑与性格、技能与宠物组装 |
| [`@pawge/core`](packages/core) | 微内核 |
| [`@pawge/stage`](packages/stage) · [`@pawge/perception`](packages/perception) · [`@pawge/dom-sandbox`](packages/dom-sandbox) | 舞台与输入、页面感知、事务化 DOM 特效 |
| [`@pawge/storage`](packages/storage) · [`@pawge/audio`](packages/audio) | 版本化记忆与跨标签页漫游、程序化音效 |
| [`@pawge/contracts`](packages/contracts) · [`@pawge/vocab`](packages/vocab) | 全部契约的类型，以及对应的运行时词表 |
| [`@pawge/pet-dummy-box`](pets/dummy-box) | 灰盒参考宠物 |

仓库里还有：支持 Chromium、Firefox、Safari 的[浏览器扩展](apps/extension)、[官方站点](apps/site)，以及覆盖全部接入形态的[接入示例](apps/examples)。

## 浏览器支持

当前稳定版的 Chromium、Firefox 与 Safari，桌面与移动端均支持。Pawge 依赖的每项能力都有明确的最低版本与回退方案：没有 WebGL2 时宠物改用 2D 美术，不支持合成动画时特效降到覆盖层，宠物都照常生活。每条基线如何验证，见[发布审计](docs/RELEASE_AUDIT.md)。

## 开发

需要 Node 22.12+ 与 pnpm 10（`corepack enable`）。

```sh
pnpm install
pnpm check      # 类型、Lint、依赖图、单元测试、构建、多语言、端到端
pnpm --filter @pawge/studio dev   # Pet Studio
pnpm --filter @pawge/site dev     # 官方站点
```

提交 PR 前请先读 [CONTRIBUTING.md](CONTRIBUTING.md)。报告安全漏洞请看 [SECURITY.md](SECURITY.md)。

## 许可

[Apache-2.0](LICENSE)
