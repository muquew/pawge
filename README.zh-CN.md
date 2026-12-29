<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-zh-dark.png">
    <img alt="Pawge：给网页养只宠物。右边一扇浏览器窗口里，像素变色龙站在黄色卡片上，朝“收藏”按钮射出舌头；书签精灵站在窗口顶上挥手。" src=".github/assets/banner-zh-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://muquew.github.io/pawge/"><b>在线体验</b></a> ·
  <a href="docs/OVERVIEW.zh-CN.md#所有接入方式">快速开始</a> ·
  <a href="#认识宠物">认识宠物</a> ·
  <a href="docs/CREATE_A_PET.zh-CN.md">创作宠物</a> ·
  <a href="https://muquew.github.io/pawge/zh/install/#browser">浏览器扩展</a> ·
  <a href="docs/OVERVIEW.zh-CN.md">深入了解</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/muquew/pawge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/muquew/pawge/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="许可：Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-16130f"></a>
</p>

Pawge 让一只小宠物住进任何网页。它在卡片边上散步、在按钮上蹦跳、找地方打盹，兴致来了还会和页面玩一会儿：给你读完的段落盖个章、折个书角、拽一下按钮。**它从不改写页面内容。** 走的时候，页面原样还你。

<p align="center">
  <img alt="一段用代码做的 47 秒短片：在一篇普通文章上，像素变色龙在黄色卡片上变成黄色，用舌头拽按钮；书签精灵给读完的段落盖章，折成纸飞机在大标题上面兜一圈，落到一张卡片上，再给它折个角；变色龙又藏回黄色里。宠物离开后页面上的改动是 0 处，黄色漫开铺满全屏。" src=".github/assets/film-zh.webp" width="800">
</p>

## 放到你的网页上

> `@pawge/sdk` 还没发布到 npm，下面这行代码现在加了也没有效果。想先看看宠物，可以去[官网](https://muquew.github.io/pawge/zh/)，或者装[浏览器扩展](https://muquew.github.io/pawge/zh/install/#browser)。

```html
<script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js"
        data-pets="bookmark,chameleon" data-locale="zh" defer></script>
```

这就装好了。用 npm、React、Vue、Svelte 或 Web Component，见[所有接入方式](docs/OVERVIEW.zh-CN.md#所有接入方式)。

## 认识宠物

<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="书签精灵站在文章大标题下方，它脚下那段话的末尾刚落下一枚红色的“已读”章。" src=".github/assets/still-zh-stamp.webp"><br>
      <b>书签精灵</b> · <code>bookmark</code><br>
      在书页里长大的纸片精灵。爱读书，爱收拾，安静认真，偶尔有点得意。<br>
      <sub>读完盖章 · 折个书签角 · 荧光划线 · 放大镜 · 纸飞机 · 翻页 · <a href="pets/bookmark/design">设定图</a></sub>
    </td>
    <td width="50%" valign="top">
      <img alt="像素变色龙站在黄色的“阅读角”卡片上，舌头黏住了上面那张卡片的“收藏”按钮。" src=".github/assets/still-zh-tongue.webp"><br>
      <b>像素变色龙</b> · <code>chameleon</code><br>
      好奇又怕生的像素小龙。爱躲在卡片后面偷看，被发现了就变成脚下的颜色。<br>
      <sub>拟态变色 · 抓光标 · 尾巴倒挂 · 吐舌拽按钮 · 舌卷一个字 · 叼走小徽章 · <a href="pets/chameleon/design">设定图</a></sub>
    </td>
  </tr>
</table>

<sub>这里每一帧都是真宠物在真页面上，由代码渲染：<code>apps/studio/scripts/render-film.mjs</code>。</sub>

## 链接

- [所有接入方式](docs/OVERVIEW.zh-CN.md#所有接入方式)：脚本标签、npm 与框架封装
- [接入细节](apps/site/src/content/zh/integration.md)：脚本标签属性、记忆、服务端渲染与 CSP
- [创作你自己的宠物](docs/CREATE_A_PET.zh-CN.md)：脚手架、五种躯体后端与 Pet Studio
- [浏览器扩展](https://muquew.github.io/pawge/zh/install/#browser)：带着自己的宠物逛任何网站，支持 Chromium、Firefox 与 Safari
- [深入了解 Pawge](docs/OVERVIEW.zh-CN.md)：亮点、架构、包一览、浏览器支持与开发
- [更新日志](CHANGELOG.md) · [参与贡献](CONTRIBUTING.md) · [安全](SECURITY.md) · [Apache-2.0](LICENSE)
