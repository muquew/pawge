<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/readme-banner-light.svg" />
    <img alt="Pawge — 通用页面感知网页宠物组件库" src="./assets/readme-banner-light.svg" width="880" />
  </picture>
</p>

<p align="center">
  <strong>通用、懂页面几何与隐私边界的网页宠物底座 —— 一行脚本或一次 npm 引入，让宠物真正住进网页里。</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> · 简体中文
</p>

<p align="center">
  <img alt="版本 0.1.0" src="https://img.shields.io/badge/version-0.1.0-EA6B58?style=flat-square" />
  <img alt="许可证 FSL-1.1-ALv2" src="https://img.shields.io/badge/license-FSL--1.1--ALv2-3C3633?style=flat-square" />
  <img alt="运行包体积 62.24 KB gzip" src="https://img.shields.io/badge/pawge.min.js-62.24_KB_gzip-EA6B58?style=flat-square" />
  <img alt="零运行时依赖" src="https://img.shields.io/badge/dependencies-0_runtime-3C3633?style=flat-square" />
</p>

<p align="center">
  <a href="https://muquew.github.io/pawge/"><strong>在线演示</strong></a> ·
  <a href="https://muquew.github.io/pawge/apps/studio/">Pawge Studio 调试台</a> ·
  <a href="./docs/GUIDE.zh-CN.md">接入指南与 API</a> ·
  <a href="./docs/README.md">全部文档</a>
</p>

> **演示说明：** GitHub Pages 公开站点将在下一个里程碑部署至 [`https://muquew.github.io/pawge/`](https://muquew.github.io/pawge/)；本地执行 `npm run build` 后即可直接打开 [`apps/site/index.html`](./apps/site/index.html) 与 [`apps/studio/index.html`](./apps/studio/index.html) 体验全部现场交互。

---

## 30 秒快速接入

### 方式一：单 `<script>` 标签（零构建）

在任意 HTML 页面加入一行标签 —— 传入短 ID `'bookmark'` 会自动相对脚本目录加载 `packs/bookmark.petpack.json`：

```html
<script
  src="https://unpkg.com/pawge/dist/pawge.min.js"
  data-pawge-pet="bookmark"
  defer
></script>
```

<details>
<summary>编程式挂载或本地自托管 (`dist/pawge.min.js`)</summary>

```html
<script src="./dist/pawge.min.js" defer></script>
<script>
  window.addEventListener('DOMContentLoaded', () => {
    const handle = window.Pawge.mount({
      pet: './dist/packs/bookmark.petpack.json',
      spawn: 'bottom-right',
      autonomy: true,
    });
  });
</script>
```

</details>

### 方式二：npm 核心包（ESM / CommonJS）

```bash
npm install pawge
```

```js
import { mount } from 'pawge';
import bookmark from 'pawge/pets/bookmark';

const handle = mount({
  pet: bookmark,
  autonomy: true,
  spawn: 'bottom-right',
});
```

<details>
<summary>CommonJS 等价写法</summary>

```js
const { mount } = require('pawge');
const bookmark = require('pawge/pets/bookmark');

const handle = mount({ pet: bookmark });
```

</details>

想查看 `<script>` 全部属性、`Pawge.mount(options)` 参数表、`PawgeHandle` 生命周期句柄与排障指南，请阅读 **[接入指南与 API 参考](./docs/GUIDE.zh-CN.md)**。

---

## 核心特性（当前已实现）

- **真实 DOM 页面感知（`PagePerception`）：** 自动识别页面标题、图片、引用块、代码块、卡片与按钮为可落脚平台，完成跳跃、侧爬与边缘下落；绝不篡改正文排版，绝不劫持滚动条（`allowScroll: false`）。
- **隐私礼貌与硬边界纪律（`cover_eyes` 与交互避让）：** 自动识别密码框、支付信息区与验证码标签为 `restrictedZones`；聚焦敏感区域时立刻背转捂眼（`cover_eyes`），普通打字时礼貌让开视线，遇到打开的模态弹窗（`yielding_modal`）会半透明退守弹窗下方，拖拽即刻让位，并完整响应系统 `prefers-reduced-motion: reduce` 无障碍偏好。
- **昼夜节律与 2.5D 骨骼表演（`PetPuppetEngine`）：** 白天（`06:00–23:00`）保持清醒漫游，深夜（`23:00–06:00`）进入较长睡眠周期；底层采用 14 根标准骨骼 + 2.5D 转身透视遮挡 + Verlet 柔性挂件物理链 + 抚摸/戳击叠加反馈。
- **零外部依赖、纯离线运行：** 单文件压缩产物 `dist/pawge.min.js` 仅 `261.25 KB`（`62.24 KB` gzip），无第三方运行时依赖、无外网统计上报，甚至支持双击 `file://` 本地 HTML 自动回退加载 `.petpack.js`。
- **纯数据宠物包（`*.petpack.json`）：** 性能引擎本身不硬编码任何角色。纯矢量 SVG 或透明位图切件皆可打包为单文件，由 [`tools/pack/validate.mjs`](./tools/pack/validate.mjs) 自动校验格式完整性。
- **多框架适配与 WordPress 插件：** 提供与 `PawgeMountOptions` 契约完全一致、且原生兼容 SSR 的 React / Vue 3 / Svelte / Angular 适配包，以及零外链 WordPress 官方插件。

---

## 接入方式总览

| 接入场景 | 包 / 入口 | 典型写法 | 文档 |
|---|---|---|---|
| **HTML `<script>` / CDN** | `dist/pawge.min.js`（`261.25 KB` / `62.24 KB` gzip） | `<script src=".../pawge.min.js" data-pawge-pet="bookmark" defer></script>` | [GUIDE.zh-CN.md](./docs/GUIDE.zh-CN.md#1-script-标签自动挂载与全部属性) |
| **原生 JS / TS（npm）** | [`pawge`](./packages/pawge/README.md) | `mount({ pet: bookmark })`（ESM / CJS + `.d.ts`） | [GUIDE.zh-CN.md](./docs/GUIDE.zh-CN.md#2-编程接口pawgemountoptions) |
| **React (18+)** | [`@pawge/react`](./packages/adapters/react/README.md) | `<PawgePet pet={bookmark} spawn="bottom-right" />` | [packages/adapters/react](./packages/adapters/react/README.md) |
| **Vue 3** | [`@pawge/vue`](./packages/adapters/vue/README.md) | `<PawgePet :pet="bookmark" spawn="bottom-right" />` | [packages/adapters/vue](./packages/adapters/vue/README.md) |
| **Svelte (4+)** | [`@pawge/svelte`](./packages/adapters/svelte/README.md) | `<PawgePet pet={bookmark} spawn="bottom-right" />` | [packages/adapters/svelte](./packages/adapters/svelte/README.md) |
| **Angular (16+)** | [`@pawge/angular`](./packages/adapters/angular/README.md) | `<pawge-pet [pet]="pet" spawn="bottom-right" />` | [packages/adapters/angular](./packages/adapters/angular/README.md) |
| **WordPress (6.0+)** | [`@pawge/wordpress`](./packages/adapters/wordpress/README.md) | 上传插件 `.zip` 后在「设置 → Pawge」启用 | [packages/adapters/wordpress](./packages/adapters/wordpress/README.md) |

---

## 宠物包与创作

每一只宠物都是一个独立的 `*.petpack.json` 纯数据文件（包含部件、骨骼枢轴、柔性挂件参数与表情预设）—— 完整字段规范、35 种内置姿态与最小可用示例详见 [`PET_PUPPET_SPEC.md`](./docs/PET_PUPPET_SPEC.md)（英文权威主文档）及中文原版 [`PET_PUPPET_SPEC.zh-CN.md`](./docs/PET_PUPPET_SPEC.zh-CN.md)。

> **概念区分：** **书签精灵（`bookmark`，JSON `7.66 KB` / `2.18 KB` gzip）**只是随仓内置的第一只默认示例宠物包（[`pets/bookmark/`](./pets/bookmark/petpack.json)），**并不等同于 Pawge 品牌本身** —— Pawge 的通用底座与主徽标代表所有住在网页里的宠物角色。

制作新宠物包的常规流程：
1. 复制 [`pets/_template/petpack.json`](./pets/_template/petpack.json) 作为起点填写部件与枢轴。
2. 运行 `node tools/pack/validate.mjs pets/<id>/petpack.json` 校验，再运行 `node tools/pack/pack.mjs --all` 打包。
3. 打开 Pawge Studio 调试台（[`apps/studio/index.html`](./apps/studio/index.html)），在 `80`/`120`/`240` px 与浅/深/彩三底色下验收并导出。

---

## 现状与路线图

- **当前版本（`v0.1.0`）已落地：** 零依赖通用表演与页面感知引擎、隐私捂眼与弹窗避让硬纪律、默认书签精灵包、Pawge Studio 调试台、双语展示与真实现场验证页（`apps/site/`）、单文件 CDN 运行时、npm 核心包 `pawge`、React/Vue/Svelte/Angular 四个 SSR 适配包以及 WordPress 插件。
- **后续路线图（规划中，尚未实现）：**
  - **宠物工坊与包目录：** 面向社区创作者的 `.petpack.json` 共享、校验索引与在线预览画廊。
  - **可选 AI 大脑与技能扩展：** 基于不可旁路硬纪律边界（[`BRAIN_PLUGIN_SPEC.md`](./docs/BRAIN_PLUGIN_SPEC.md)）接入的语义感知/情境技能插件。
  - **浏览器扩展形态：** 脱离站长页面脚本、由个人访问者随身携带宠物的扩展外壳。

---

## 文档索引与参与贡献

- **文档导航：** 查看 [`docs/README.md`](./docs/README.md) 获取全部文档清单、读物对象及各份文档的语言/权威性标注。
- **参与贡献：** 查阅 [`CONTRIBUTING.md`](./CONTRIBUTING.md)（顶部附英文要点摘要，正文保留中文规范与 commit/PR 模板）。
- **常用仓内开发与校验命令：**

```bash
npm run i18n:check     # 校验多语言词库键对齐与完整性
npm run build          # 生成 dist/ 运行时、i18n 切片、宠物包、npm 包与 WordPress 插件 zip
npm run validate       # 校验 pets/ 下全部宠物包结构
npm test               # 运行无头浏览器回归测试套件（Chromium/Edge）
npm run version:check  # 校验全仓包版本号与根 package.json 单源一致
```

---

## 开源许可证（`FSL-1.1-ALv2`）

Pawge 采用 **Functional Source License 1.1 with Apache 2.0 Future License（`FSL-1.1-ALv2`）**：

- **允许做的事：** 你可以自由查看源码、学习研究、按需修改，并在自己的网站、个人项目、内部系统或**非竞争性**商业服务中免费使用。
- **限制的事：** 在保护期内，不得将 Pawge 本身（或其衍生改版）打包或托管为与 Pawge **构成竞争的商业产品或商业服务**。
- **两年后自动转为 Apache 2.0：** 每一个公开发布的版本，都会在其首次公开发布满 **2 周年** 时自动转为完全宽松的 **Apache License 2.0** 协议。

完整法律条文请参阅根目录 [`LICENSE`](./LICENSE)。
