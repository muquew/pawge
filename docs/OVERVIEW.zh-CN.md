# 深入了解 Pawge

[README](../README.zh-CN.md) 没写的都在这里：Pawge 擅长什么、所有接入方式、怎样做自己的宠物、它是怎么搭起来的，以及怎样参与开发。[English](OVERVIEW.md)

## 亮点

- **一个标签或一个组件就能接入。** 放一行 `<script data-pets>`，或用 React、Vue、Svelte、`<pawge-companion>` 封装；服务端渲染安全。
- **看得懂页面。** 只读的感知层在 8ms 空闲预算内识别标题、卡片、吸顶栏、嵌套滚动、Shadow DOM 与弹窗，从不读取页面文字。
- **零残留特效。** 页面互动都经过事务化 DOM 沙箱，分三级效果通道；每次租约都会回滚，并有自检证明。
- **默认守礼。** 遇到密码框会自觉不看，遇到弹窗会让路，不进 iframe，除了取自己的文件不发网络请求，默认静音。在启用 Trusted Types 的严格 CSP 下测试通过。
- **不拖累页面。** 可见时最高 60fps，空闲时降帧，标签页隐藏时完全停止。
- **为扩展而生。** 躯体、运动、大脑、渲染管线是四个互相独立的契约。官方工具包可以和你自己的代码混用，并用官方宠物同款的一致性测试套件检验你的宠物。
- **带着宠物上网。** 装上浏览器扩展，就能带着官方宠物逛各个网站，它还会跟着你在标签页之间走动。

## 所有接入方式

每只官方宠物都有一个 id。下面的代码里只写了 `bookmark`：想换一只，就换成别的 id；想一次养几只，就都写上，中间用逗号隔开。

| 宠物 | id |
| --- | --- |
| 书签精灵 | `bookmark` |
| 像素变色龙 | `chameleon` |
| 牧羊犬 | `sheepdog` |

**一个 script 标签。** 一只宠物一个文件（`pawge-bookmark.js`、`pawge-chameleon.js`、`pawge-sheepdog.js`），写了哪只，脚本才从自己所在的文件夹里取哪只。自托管即可在严格的 `script-src 'self'` CSP 下运行，这几个文件要放在一起，出自同一个版本：

```html
<script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js"
        data-pets="bookmark"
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

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark] });
await pawge.mount();
```

**React**（Vue 用 `@pawge/sdk/vue` 里的同名组件，[Svelte](https://muquew.github.io/pawge/zh/install/#svelte) 用 action，Web Component 用 `<pawge-companion>` 标签）：

```tsx
import { PawgeCompanion } from '@pawge/sdk/react';

export function App() {
  return <PawgeCompanion pets="bookmark" />;
}
```

还可以当导演，安排它的表演：

```ts
pawge.director.goToElement('#pricing');
pawge.director.castSkill('stamp', { target: 'article p:last-of-type' });
pawge.director.say('欢迎回来！');
```

脚本标签属性、框架封装、记忆、服务端渲染与 CSP 见[接入细节](https://muquew.github.io/pawge/zh/docs/reference/)。

## 创作你自己的宠物

```sh
pnpm create @pawge/pet my-pet
cd my-pet && pnpm install
pnpm studio
```

脚手架生成的宠物开箱即可运行，并已通过全部一致性测试。接下来逐层替换成你自己的设计：五种躯体后端任选（矢量、2D 骨骼、像素、图集、卡通 3D），再配上运动、带内驱与性格的大脑，以及经沙箱施放的技能。**Pet Studio** 提供刁钻的测试页、后端对比台、逐级技能检视台和混沌注入器。

<p align="center">
  <img alt="Pet Studio：三只官方宠物在一篇示例文章上，右边的面板列出它们，下面还有技能、折腾一下、它眼里的页面、换个环境和运行状况几段。" src="../.github/assets/studio.png" width="800">
</p>

详见[宠物创作指南](CREATE_A_PET.zh-CN.md)。

## 工作原理

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../.github/assets/architecture-zh-dark.png">
    <img alt="架构：感知层只读页面的几何，微内核驱动由躯体、运动、大脑、渲染与技能组成的宠物，每个效果都是经 DOM 沙箱的一次租借，用完回滚；舞台、记忆与声音挂在内核下面。" src="../.github/assets/architecture-zh-light.png" width="100%">
  </picture>
</p>

平台与宠物彻底解耦。内核只认 [`@pawge/contracts`](../packages/contracts) 里的契约，任何实现了这些契约的模块都是一只宠物。完整规范见 [`docs/BLUEPRINT_0_TO_1.md`](BLUEPRINT_0_TO_1.md)；宠物、官网与品牌的视觉见 [`docs/ART_DIRECTION.md`](ART_DIRECTION.md) 与 [`docs/BRAND.md`](BRAND.md)。

## 包一览

| 包 | 说明 |
| --- | --- |
| [`@pawge/sdk`](../packages/sdk) | **从这里开始。** `createPawge`、单标签 IIFE，以及 React、Vue、Svelte、Web Component 封装 |
| [`@pawge/pet-bookmark`](../pets/bookmark) · [`@pawge/pet-chameleon`](../pets/chameleon) · [`@pawge/pet-sheepdog`](../pets/sheepdog) | 三只官方宠物 |
| [`@pawge/create-pet`](../tools/create-pawge-pet) | 新宠物脚手架 |
| [`@pawge/studio`](../apps/studio) | Pet Studio，用 `pawge studio` 启动 |
| [`@pawge/testkit`](../packages/testkit) | 各插拔点的一致性测试套件与测试替身 |
| [`@pawge/kit-render-2d`](../packages/kit-render-2d) · [`@pawge/kit-render-3d`](../packages/kit-render-3d) | 渲染管线与躯体后端 |
| [`@pawge/kit-motion`](../packages/kit-motion) · [`@pawge/kit-brain`](../packages/kit-brain) · [`@pawge/kit-skills`](../packages/kit-skills) | 运动与寻路、大脑与性格、技能与宠物组装 |
| [`@pawge/core`](../packages/core) | 微内核 |
| [`@pawge/stage`](../packages/stage) · [`@pawge/perception`](../packages/perception) · [`@pawge/dom-sandbox`](../packages/dom-sandbox) | 舞台与输入、页面感知、事务化 DOM 特效 |
| [`@pawge/storage`](../packages/storage) · [`@pawge/audio`](../packages/audio) | 版本化记忆与跨标签页漫游、程序化音效 |
| [`@pawge/contracts`](../packages/contracts) · [`@pawge/vocab`](../packages/vocab) | 全部契约的类型，以及对应的运行时词表 |
| [`@pawge/pet-dummy-box`](../pets/dummy-box) | 灰盒参考宠物 |

仓库里还有：支持 Chromium、Firefox、Safari 的[浏览器扩展](../apps/extension)、[官方站点](../apps/site)，以及覆盖全部接入形态的[接入示例](../apps/examples)。

## 浏览器支持

当前稳定版的 Chromium、Firefox 与 Safari，桌面与移动端均支持。Pawge 依赖的每项能力都有明确的最低版本与回退方案：没有 WebGL2 时，三维的宠物改用它的 2D 美术，没有 2D 美术的就不出现（牧羊犬就是这样），别的宠物照常来；不支持合成动画时特效降到覆盖层，宠物照样生活。每条基线如何验证，见[发布审计](RELEASE_AUDIT.md)。

## 开发

需要 Node 22.12+ 与 pnpm 10（`npm install -g pnpm@10`）。

```sh
pnpm install
pnpm exec playwright install   # 只需一次：装好测试用的浏览器
pnpm check      # 类型、Lint、依赖图、单元测试、构建、多语言、端到端
pnpm --filter @pawge/studio dev   # Pet Studio
pnpm --filter @pawge/site dev     # 官方站点
```

提交 PR 前请先读 [CONTRIBUTING.md](../CONTRIBUTING.md)。报告安全漏洞请看 [SECURITY.md](../SECURITY.md)。
