<h1 align="center">Pawge</h1>

<p align="center">在网页上养只宠物</p>

<p align="center">
  <a href="https://muquew.github.io/pawge/zh/"><b>去跟它们玩</b></a> ·
  <a href="https://muquew.github.io/pawge/zh/install/#browser">装到浏览器</a> ·
  <a href="#放到自己的网站上">放到自己的网站上</a> ·
  <a href="docs/CREATE_A_PET.zh-CN.md">自己做一只</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <a href="https://muquew.github.io/pawge/zh/"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/story-zh-still.webp">
    <img alt="一篇讲阳台番茄的文章上待着两只小宠物。鼠标抓起像素变色龙，把它甩出了窗口；趁它不在，书签精灵在文章末尾盖了个“已读”；变色龙气得发紫，从窗口边上探出头来，又跳回卡片上，被摸了好一会儿才变回绿色。" src=".github/assets/story-zh.webp" width="830">
  </picture></a>
</p>

Pawge 让一只小宠物住到你正在看的网页上。平时它自己找地方坐着，困了就睡一会儿，来了兴致还会拿网页上的东西玩。你可以点一点、摸一摸，也可以把它拎到别处去。像上面那样甩出去也行，不过它多半会生气，得哄一哄。

<table>
  <tr>
    <td width="50%" valign="top">
      <b>养在自己的浏览器里</b><br>
      装一个浏览器扩展，看网页的时候叫它出来陪你，只有你自己看得到。<br><br>
      <a href="https://muquew.github.io/pawge/zh/install/#browser"><b>装到浏览器</b></a>
    </td>
    <td width="50%" valign="top">
      <b>养在自己的网站上</b><br>
      以后加一行代码，来你网站的人就都能看到它，也都能逗它。<br><br>
      <a href="#放到自己的网站上"><b>看看怎么加</b></a>
    </td>
  </tr>
</table>

## 现在住着谁

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/stamp-zh-still.webp">
        <img alt="书签精灵坐在一段话上面读完了，站起来在末尾盖了个“已读”，很得意。" src=".github/assets/stamp-zh.webp" width="415">
      </picture><br>
      <b>书签精灵</b><br>
      在书里长大的，安静，爱收拾。你看文章的时候它也跟着看，有时候看完一段，就顺手盖个“已读”。
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/tongue-zh-still.webp">
        <img alt="像素变色龙用舌头拽着“收藏”按钮不放，鼠标一过来，它马上松开，装作没事。" src=".github/assets/tongue-zh.webp" width="415">
      </picture><br>
      <b>像素变色龙</b><br>
      好奇心重，胆子又小。看见按钮总想用舌头拽一下，你的鼠标一靠近，它就赶紧松开，装作没事。
    </td>
  </tr>
</table>

什么时候玩、玩什么，都是它们自己拿主意，所以你明天看到的，可能跟今天不一样。有特别想看的，就右键点一下宠物，从菜单的“技能”里挑，也可以去[宠物页](https://muquew.github.io/pawge/zh/pets/)上挨个试。要是一只都没看中，就[自己做一只](docs/CREATE_A_PET.zh-CN.md)。

## 会不会碍事

宠物会尽量不挡着你要看的东西。它玩过的东西，比如拽歪的按钮、折起来的卡片角，过一会儿都会恢复原样。要是觉得它闹，就右键点它，在“设置”里把“活跃度”调低，或者点“暂时隐藏”，让它先躲一躲。

它看得到网页上的东西摆在哪儿，但不读你在输入框里打的字，也不会把任何东西发到网上。官网上有一份[完整的清单](https://muquew.github.io/pawge/zh/#privacy-list)，写着它看什么、记什么。

## 放到自己的网站上

> `@pawge/sdk` 还没发布到 npm，下面这行代码现在加了也没有效果。想先看看宠物，可以去[官网](https://muquew.github.io/pawge/zh/)，或者装[浏览器扩展](https://muquew.github.io/pawge/zh/install/#browser)。

```html
<script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js"
        data-pets="bookmark,chameleon" data-locale="zh" defer></script>
```

如果你用 npm、React、Vue、Svelte 或 Web Component，写法在[所有接入方式](docs/OVERVIEW.zh-CN.md#所有接入方式)里。

## 接着看

- [深入了解 Pawge](docs/OVERVIEW.zh-CN.md)：它是怎么搭起来的，支持哪些浏览器
- [接入细节](https://muquew.github.io/pawge/zh/docs/reference/)：脚本标签的属性、记忆、服务端渲染与 CSP
- [更新日志](CHANGELOG.md) · [参与贡献](CONTRIBUTING.md) · [安全](SECURITY.md) · [Apache-2.0](LICENSE)

<sub>上面的画面都是真宠物在网页上跑出来的，由 <a href="apps/studio/scripts/render-readme.mjs">render-readme.mjs</a> 逐帧拍下来。</sub>
