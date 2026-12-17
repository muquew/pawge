## 一句话

Pawge 只看页面的**形状**，不看页面的**内容**；只在你的浏览器里存几个数字，从不把任何东西发往网络。

## Pawge 读什么

- **几何**：元素的位置与大小、滚动容器、吸顶栏、弹窗、可见区，用来决定站在哪里、往哪里走。
- **语义**：元素是标题、按钮、卡片、图片还是代码块，来自标签名、ARIA 角色与站长写的 `data-pawge-*` 地标。
- **材质**：背景与文字的颜色、圆角、边框，用来让宠物的反应贴合页面。
- **信号**：页面是否隐藏、是否在播放音视频、用户是否偏好减少动效、焦点是否落在输入框里（只知道“在输入”，不知道输入了什么）。
- **一个字**：抠字类技能需要把一个可见字符画到画布上，这时会在内存里即时读取那一个字，用完即弃，不存储、不外发。

## Pawge 从不读什么

- 输入框、文本域与可编辑区域的内容，密码、支付信息、验证码；
- `Cookie`、剪贴板、表单内容；
- 页面的整段文字、网址、路径与标题。

这些禁令由代码静态规则在全仓强制执行，任何一行读取它们的代码都无法通过构建。敏感输入框（密码、支付、验证码，以及站长标记的 `[data-pawge-sensitive]`）被聚焦时，宠物会背过身或捂住眼睛，并离开那片区域；任何宠物都不能绕过这条裁决，自己写的宠物也不能。

## Pawge 存什么

每只宠物只存一份带版本号的**数值摘要**：心情与精力等内驱、和你见过几次面、最近做过哪些技能。不存任何网址、页面文字或输入内容。

| 使用方式 | 存在哪里 | 作用域 |
| --- | --- | --- |
| 站长 SDK | 宿主站点的 `localStorage`，键前缀 `pawge:v1:<宠物 id>:` | 每个站点各有一份独立记忆；同源的多个站点可用 `storageNamespace` 区分 |
| 浏览器扩展 | 扩展自己的 `storage.local` | 宠物跨站共享同一份记忆 |

扩展的按站点规则是唯一例外：它保存你**亲手添加**的主机名，单独存放在设置区，不进入宠物记忆，扩展也从不自动记录你浏览过的站点。

## 导出与清零

记忆随时可以导出成 JSON 自己查看，也可以一键清零（内存与存储同步清空，清零后不会被旧标签页写回）：

- **访客**：宠物菜单里的“记忆”一栏，或扩展控制台的“记忆”一栏；
- **站长**：

```ts
const json = await pawge.exportMemory('bookmark'); // 可读的 JSON 文本
await pawge.importMemory('bookmark', json);         // 校验不通过时返回 false
await pawge.clearMemory();                          // 不传 id 时清空全部宠物
```

## 零网络外发

核心运行时与官方宠物不发起任何网络请求：不加载远程脚本、字体、图片或音频，宠物的图像都在内存里绘制，音效由程序实时合成。`fetch`、`XMLHttpRequest`、`WebSocket` 与 `sendBeacon` 在全仓被静态规则禁用。本站自身同样零第三方脚本、零统计、零 Cookie。

## CSP 与 Trusted Types

Pawge 运行时不使用 `innerHTML`、`eval` 或任何字符串注入，在启用 Trusted Types 的页面上零报错；宠物纯 Canvas 绘制，不依赖外部图片，也不依赖 `blob:` 或 `data:` 地址，因此在 `img-src 'none'` 的页面上照常出现。

本站就是证明：它在下面这条 CSP 下运行，并要求所有脚本赋值都经过 Trusted Types：

```text
default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none';
require-trusted-types-for 'script'; trusted-types 'none'
```

如果你在本站的开发者工具里看到任何 CSP 违规，那就是一个缺陷，欢迎到 [GitHub](https://github.com/muquew/pawge/issues) 报告。
