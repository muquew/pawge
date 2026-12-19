<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img alt="Pawge：把整张网页，变成它的小世界。右边是一篇真实的网页文章，书签精灵正把标题的第一个字揪出来颠着玩，像素变色龙趴在黄色卡片上。" src=".github/assets/banner-light.png" width="100%">
  </picture>
</p>

<p align="center"><b>住在网页上的小宠物。</b>一行代码装进你的网站，走的时候页面原样奉还。</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="apps/site/src/content/zh/start.md">文档</a> ·
  <a href="#两只宠物">宠物</a> ·
  <a href="#自己做一只">自己做一只</a> ·
  <a href="apps/extension">浏览器扩展</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/muquew/pawge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/muquew/pawge/actions/workflows/ci.yml/badge.svg?branch=next"></a>
  <a href="LICENSE"><img alt="许可：Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-c0432f"></a>
  <img alt="零网络请求" src="https://img.shields.io/badge/network-zero%20requests-2f2a27">
</p>

<p align="center">
  <img alt="30 秒短片：一篇普通的网页文章上，书签精灵把标题的第一个字揪出来颠着玩，像素变色龙吐舌头拽了一下收藏按钮，书签精灵给读完的段落盖章，变色龙趴在黄卡片上变成黄色，书签精灵给卡片折了个角。宠物退场后，页面上留下的改动是 0 处。" src=".github/assets/film-zh.webp" width="800">
</p>

<table>
  <tr>
    <td width="50%"><img alt="书签精灵站在大标题下面，把“夹”字揪出来抛在半空。" src=".github/assets/still-zh-pluck.jpg"><br><b>抠字颠球</b> · 书签精灵</td>
    <td width="50%"><img alt="像素变色龙趴在黄卡片上，舌头勾住上面的收藏按钮往下拽。" src=".github/assets/still-zh-tongue.jpg"><br><b>吐舌拽按钮</b> · 像素变色龙</td>
  </tr>
  <tr>
    <td><img alt="书签精灵站在段落末尾下方，段落尾巴上多了一枚珊瑚红的小印章。" src=".github/assets/still-zh-stamp.jpg"><br><b>读完盖章</b> · 书签精灵</td>
    <td><img alt="像素变色龙趴在黄色卡片上，身上的绿色换成了卡片的黄色。" src=".github/assets/still-zh-camouflage.jpg"><br><b>拟态变色</b> · 像素变色龙</td>
  </tr>
</table>

上面每一帧都是真实网页上的真实效果，但都是借来的：宠物离开时逐项归还，页面与原来逐字节一致。Pawge 不改写你的内容，不发网络请求，也不读页面上的文字。

## 快速开始

一个 script 标签就够了。两只官方宠物已经打包在里面；把文件放在自己的域名下，严格的 `script-src 'self'` CSP 也能用。

```html
<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"
        data-pets="bookmark,chameleon"
        data-locale="zh"
        defer></script>
```

也可以从 npm 装：

```sh
npm install @pawge/sdk
```

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark, OFFICIAL_PETS.chameleon] });
await pawge.mount();

// 想让它在哪儿表演，指给它看就行
pawge.director.castSkill('stamp', { target: 'article p:last-of-type' });
```

React、Vue、Svelte 与 `<pawge-companion>` 组件的写法，以及全部选项，见[快速开始文档](apps/site/src/content/zh/start.md)。

## 放心装

- **不留痕迹。** 每个页面效果都经过事务化的 DOM 沙箱，宠物走时逐项回滚，还有自检证明页面已经复原。
- **不联网，不偷看。** 零网络请求；感知层只读几何与样式，不读文字；遇到密码框会背过身去。
- **懂规矩。** 给弹窗让路，不进 iframe，默认静音。在启用 Trusted Types 的严格 CSP 下测试通过。
- **不拖慢页面。** 看得见时最多 60 帧，闲着时降帧，标签页藏起来就完全停下。

## 两只宠物

<table>
  <tr>
    <td align="center" width="50%">
      <img alt="书签精灵" src=".github/assets/pet-bookmark.png" height="140"><br>
      <b>书签精灵</b> · <code>bookmark</code><br>
      <sub>夹在书页间长大的纸片精灵，爱读、爱整理，偶尔得意。</sub>
    </td>
    <td align="center" width="50%">
      <img alt="像素变色龙" src=".github/assets/pet-chameleon.png" height="140"><br>
      <b>像素变色龙</b> · <code>chameleon</code><br>
      <sub>好奇又有点怕生的像素小龙，爱躲起来看，被发现会害羞。</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">踩键回弹 · 折个书签角 · 抠字颠球 · 荧光划线 · 读完盖章 · 放大镜<br><sub>三套画法：2D 骨骼（默认）、矢量、卡通 3D</sub></td>
    <td valign="top">拟态变色 · 吐舌拽按钮 · 舌卷一个字 · 叼走小徽章 · 跳踩卡片 · 蜕皮<br><sub>逐像素手绘</sub></td>
  </tr>
</table>

还想带着自己的宠物逛别的网站？装上[浏览器扩展](apps/extension)（Chromium、Firefox、Safari），它会跟着你在标签页之间走动。

## 自己做一只

```sh
pnpm create pawge-pet my-pet
cd my-pet && pnpm install
pnpm studio
```

脚手架生成的宠物开箱就能跑，已经通过全部一致性测试。之后逐层换成你自己的：五种躯体（矢量、2D 骨骼、像素、图集、卡通 3D）、运动、带性格的大脑，以及经沙箱施放的技能。Pet Studio 里有刁钻的测试页、逐级技能检视台和混沌注入器。详见[宠物创作指南](apps/site/src/content/zh/create.md)。

<p align="center">
  <img alt="Pet Studio：书签精灵和像素变色龙在拓扑试验场上，右侧面板列出宠物、调试叠加、模拟器与技能检视。" src=".github/assets/studio.png" width="800">
</p>

## 工作原理

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/architecture-dark.png">
    <img alt="架构：感知层读取页面，微内核驱动由躯体、运动、大脑、渲染与技能组成的宠物，每个特效都经 DOM 沙箱借用并回滚；舞台、记忆与音效在内核两侧。" src=".github/assets/architecture-light.png" width="100%">
  </picture>
</p>

内核只认 [`@pawge/contracts`](packages/contracts) 里的契约，实现了这些契约的任何模块都是一只宠物。完整规范见 [`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md)。

<details>
<summary>全部包</summary>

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

另有[官方站点](apps/site)与覆盖全部接入方式的[接入示例](apps/examples)。

</details>

## 开发

需要 Node 22.12+ 与 pnpm 10（`corepack enable`）。

```sh
pnpm install
pnpm check      # 类型、Lint、依赖图、单元测试、构建、多语言、端到端
pnpm --filter @pawge/studio dev   # Pet Studio
pnpm --filter @pawge/site dev     # 官方站点
```

支持当前稳定版的 Chromium、Firefox 与 Safari，桌面与移动端都算；没有 WebGL2 时宠物改用 2D 画法，每条基线怎么验证见[发布审计](docs/RELEASE_AUDIT.md)。提交 PR 前请先读 [CONTRIBUTING.md](CONTRIBUTING.md)，报告安全漏洞请看 [SECURITY.md](SECURITY.md)。

## 许可

[Apache-2.0](LICENSE)
