<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-zh-dark.png">
    <img alt="Pawge：给网页养只宠物。右边是短片里的两张真实画面：书签精灵给读完的段落盖章，像素变色龙在黄色卡片上变成了黄色。" src=".github/assets/banner-zh-light.png" width="100%">
  </picture>
</p>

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
  <a href="LICENSE"><img alt="许可：Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-16130f"></a>
  <img alt="TypeScript 严格模式" src="https://img.shields.io/badge/TypeScript-strict-16130f?logo=typescript&logoColor=white">
  <img alt="零网络请求" src="https://img.shields.io/badge/network-zero%20requests-16130f">
  <a href="CONTRIBUTING.md"><img alt="欢迎 PR" src="https://img.shields.io/badge/PRs-welcome-ffe14a?labelColor=16130f"></a>
</p>

<p align="center">
  <img alt="一段用代码做的 30 秒短片：在一篇普通文章上，书签精灵从标题里借一个字颠着玩，给读完的段落盖章；像素变色龙用舌头拽按钮，在黄色卡片上变成黄色；卡片被折了个角。宠物离开后，页面上的改动是 0 处。" src=".github/assets/film-zh.webp" width="800">
</p>

Pawge 让一只小宠物住进任何网页。它在标题上散步、在卡片上打盹，兴致来了还会和页面玩一会儿：给你读完的段落盖个章、折个书角、拽一下按钮、从标题里借一个字。这些效果都是借了要还的：**Pawge 从不改写页面内容**，宠物离开后，页面原样还你。

<table>
  <tr>
    <td width="50%"><img alt="书签精灵把从标题里借来的字母 e 颠在头顶。" src=".github/assets/still-zh-pluck.jpg"></td>
    <td width="50%"><img alt="像素变色龙的舌头粘住了“收藏”按钮。" src=".github/assets/still-zh-tongue.jpg"></td>
  </tr>
  <tr>
    <td><b>抠字颠球。</b>借一个字，颠几下，再放回去。</td>
    <td><b>吐舌拽按钮。</b>舌头粘住按钮，往回一拽。</td>
  </tr>
  <tr>
    <td><img alt="书签精灵刚读完的段落末尾落下一枚带勾的朱红圆章。" src=".github/assets/still-zh-stamp.jpg"></td>
    <td><img alt="像素变色龙变成了黄色，和脚下的黄色卡片一个颜色。" src=".github/assets/still-zh-camouflage.jpg"></td>
  </tr>
  <tr>
    <td><b>读完盖章。</b>给你刚读完的段落盖个章。</td>
    <td><b>拟态变色。</b>变成脚下的颜色，假装自己不在。</td>
  </tr>
</table>

<sub>上面每一帧都是真宠物在真页面上，由代码渲染：<code>apps/studio/scripts/render-film.mjs</code>。</sub>

## 亮点

- **一个标签或一个组件就能接入。** 放一行 `<script data-pets>`，或用 React、Vue、Svelte、`<pawge-companion>` 封装；服务端渲染安全。
- **看得懂页面。** 只读的感知层在 8ms 空闲预算内识别标题、卡片、吸顶栏、嵌套滚动、Shadow DOM 与弹窗，从不读取页面文字。
- **零残留特效。** 页面互动都经过事务化 DOM 沙箱，分四级效果通道；每次租约都会回滚，并有自检证明。
- **默认守礼。** 遇到密码框会背过身去，遇到弹窗会让路，不进 iframe，不发网络请求，默认静音。在启用 Trusted Types 的严格 CSP 下测试通过。
- **不拖累页面。** 可见时最高 60fps，空闲时降帧，标签页隐藏时完全停止。
- **为扩展而生。** 躯体、运动、大脑、渲染管线是四个互相独立的契约。官方工具包可以和你自己的代码混用，并用官方宠物同款的一致性测试套件检验你的宠物。
- **自己的宠物随身带。** 浏览器扩展让访客带着自己的宠物逛各个网站，还会跟着你在标签页之间走动。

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
      <img alt="书签精灵：一张米白纸签，顶上穿一根朱红丝线，墨线小手，微微笑着。" src=".github/assets/pet-bookmark.png" height="150"><br>
      <b>书签精灵</b> · <code>bookmark</code><br>
      <sub>在书页里长大的纸片精灵。爱读书，爱收拾，安静认真，偶尔有点得意。</sub>
    </td>
    <td align="center" width="50%">
      <img alt="像素变色龙：一只绿色像素小龙，头盔冠、卷尾、琥珀色大眼。" src=".github/assets/pet-chameleon.png" height="150"><br>
      <b>像素变色龙</b> · <code>chameleon</code><br>
      <sub>好奇又怕生的像素小龙。爱躲在卡片后面偷看，被发现了就变成脚下的颜色。</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">
      读完盖章 · 折个书签角 · 抠字颠球 · 踩键回弹 · 放大镜 · 荧光划线<br>
      <sub>代码画的矢量纸签。<a href="pets/bookmark/design">设定图</a></sub>
    </td>
    <td valign="top">
      拟态变色 · 吐舌拽按钮 · 舌卷一个字 · 叼走小徽章 · 跳踩卡片 · 蜕皮<br>
      <sub>原生像素画，只做整数倍放大。<a href="pets/chameleon/design">设定图</a></sub>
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
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/architecture-zh-dark.png">
    <img alt="架构：感知层只读页面的几何，微内核驱动由躯体、运动、大脑、渲染与技能组成的宠物，每个效果都是经 DOM 沙箱的一次租借，用完回滚；舞台、记忆与声音挂在内核下面。" src=".github/assets/architecture-zh-light.png" width="100%">
  </picture>
</p>

平台与宠物彻底解耦。内核只认 [`@pawge/contracts`](packages/contracts) 里的契约，任何实现了这些契约的模块都是一只宠物。完整规范见 [`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md)；宠物、官网与品牌的视觉见 [`docs/ART_DIRECTION.md`](docs/ART_DIRECTION.md) 与 [`docs/BRAND.md`](docs/BRAND.md)。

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
