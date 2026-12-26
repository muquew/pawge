## 脚本标签的 data-* 属性 {#script-tag-attributes}

`<script>` 标签上写 `data-` 加名字，`<pawge-companion>` 元素上直接写名字。不合法的值回到默认值，不认识的宠物名会被忽略。

| 属性 | 作用 |
| --- | --- |
| `data-pets` | 逗号分隔的官方宠物名，如 `bookmark`。全部名字在[安装页](/zh/install/#site) |
| `data-locale` | 界面与台词语言，缺省跟随浏览器 |
| `data-muted` | `false` 时默认发声（默认静音） |
| `data-scale` | 宠物缩放，0.5 – 2.0 |
| `data-skill-frequency` | 活跃度：`off`、`rare`、`normal`、`lively` |
| `data-dom-effects` | 效果深度：`full`、`composite-only`、`overlay-only`、`off` |
| `data-presence` | `roaming`（同一浏览器只在一个标签页，对应 `presenceMode`）或 `independent` |
| `data-app-pages` | 应用型页面上的表现：`normal`、`edge`、`hide` |
| `data-allow-iframe` | 写上就允许在 iframe 里出现 |
| `data-hotkeys` | `切换显示键,打开菜单键`，如 `Alt+P,Alt+M` |
| `data-max-pets` | 同屏宠物上限 |
| `data-z-index` | 舞台层级 |
| `data-storage` | 记忆放哪里：`auto`、`indexeddb`、`localstorage`、`memory` |
| `data-storage-namespace` | 同源的几个站点各记各的 |
| `data-debug` | 写上就开调试：不认识的 `data-pawge-*` 会告警 |

挂载后，页面上可以用 `window.Pawge.instance` 拿到实例，`window.Pawge.ready` 在宠物就位后兑现。

## 框架组件与 Web Component {#framework-components-and-the-web-component}

同一页面上的全部框架组件与 `<pawge-companion>` 共享一个实例：第一个的选项生效，最后一个离开时卸载。组件本身不渲染任何 DOM。

React 用 `usePawge` 或 `onReady` 拿到实例，`StrictMode` 下也只有一个舞台：

```tsx
import { PawgeCompanion, usePawge } from '@pawge/sdk/react';

const pawge = usePawge({ pets: 'bookmark' });
// 或者
<PawgeCompanion pets="bookmark" onReady={(p) => p.on('skill', (e) => console.log(e.skillId, e.stage))} />
```

Vue 监听 `@ready`，Svelte 传 `onReady`。不用框架也可以用元素：

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';

definePawgeCompanion();
// <pawge-companion pets="bookmark" locale="zh"></pawge-companion>
```

元素会派发 `pawge-ready` 与 `pawge-unknown-pets` 事件，`element.pawge` 返回实例。

## 服务端渲染 {#server-side-rendering}

所有包在模块顶层都不访问 `window` 与 `document`，可以在 Node 与边缘运行时里安全 `import`。只有 `mount()` 会碰浏览器 API，框架组件只在客户端挂载时调用它，服务端渲染的输出为空。

## 记忆存在哪里 {#where-memory-is-kept}

每只宠物只存一份带版本号的数值摘要，键以 `pawge:v1:` 开头，留在访客自己的浏览器里：先试 IndexedDB，再试 `localStorage`，都不可用就只留在内存。每个站点各有一份，同源的几个站点用 `storageNamespace` 分开。

```ts
const json = await pawge.exportMemory('bookmark'); // 可读的 JSON 文本
await pawge.importMemory('bookmark', json);         // 校验不通过时返回 false
await pawge.clearMemory();                          // 不传 id 时清空全部宠物
```

访客自己带着 Pawge 扩展来时，你网站上的宠物优先，扩展会让位。想让扩展也别放宠物，加 `<meta name="pawge" content="off">`。

## CSP 与 Trusted Types {#csp-and-trusted-types}

Pawge 运行时不使用 `innerHTML`、`eval` 或任何字符串注入，在启用 Trusted Types 的页面上零报错；宠物全部画在 Canvas 上，不依赖外部图片，也不依赖 `blob:` 或 `data:` 地址，在 `img-src 'none'` 的页面上照常出现。脚本来源只允许 `'self'` 时，把 `pawge.iife.js` 放到自己的域名下就行。

本站就在下面这条策略下运行：

```csp
default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none';
require-trusted-types-for 'script'; trusted-types 'none'
```

如果你在本站的开发者工具里看到任何 CSP 违规，那就是一个缺陷，欢迎到 [GitHub](https://github.com/muquew/pawge/issues) 报告。
