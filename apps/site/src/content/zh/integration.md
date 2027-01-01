## 脚本标签的 data-* 属性 {#script-tag-attributes}

写在 `<script>` 标签上，名字前面要加 `data-`；写在 `<pawge-companion>` 元素上，直接写名字就行。值不合法的时候，就用默认值；不认识的宠物名会直接忽略。

| 属性 | 作用 |
| --- | --- |
| `data-pets` | 逗号分隔的官方宠物名，如 `bookmark`。全部名字在[下面](#pet-names) |
| `data-locale` | 界面与台词语言，缺省跟随浏览器 |
| `data-muted` | `false` 时默认发声（默认静音） |
| `data-scale` | 宠物缩放，0.5 – 2.0 |
| `data-skill-frequency` | 活跃度：`off`、`rare`、`normal`、`lively` |
| `data-dom-effects` | 效果深度：`full`、`composite-only`、`overlay-only`、`off` |
| `data-presence` | `roaming`（同一浏览器只在一个标签页）或 `independent`（每个标签页各有一只），对应 `presenceMode` 选项 |
| `data-app-pages` | 应用型页面上的表现：`normal`、`edge`、`hide` |
| `data-allow-iframe` | 写上就允许在 iframe 里出现 |
| `data-hotkeys` | `切换显示键,打开菜单键`，如 `Alt+P,Alt+M` |
| `data-max-pets` | 同屏宠物上限 |
| `data-z-index` | 舞台层级 |
| `data-storage` | 记忆放哪里：`auto`、`indexeddb`、`localstorage`、`memory` |
| `data-storage-namespace` | 同源的几个站点各记各的。只能用英文字母、数字、`.`、`_`、`-`，最多 64 个字符；写了别的字符，宠物就不会出现 |
| `data-debug` | 只给开发 Pawge 的人用：页面效果结束后多做一次内部自检 |

挂载以后，可以在页面上用 `window.Pawge.instance` 拿到实例，`window.Pawge.ready` 会在宠物就位以后兑现。

## 框架组件与 Web Component {#framework-components-and-the-web-component}

同一页面上的全部框架组件与 `<pawge-companion>` 共享同一个实例。这个实例用的是第一个组件的选项，等最后一个组件移除了才会卸载。在框架组件里，之后再改 `options` 里的 `muted`、`domEffects`、`scale`、`skillFrequency`、`locale`，也会马上生效。组件本身不渲染任何 DOM。

在 React 里，可以用 `usePawge` 或者 `onReady` 拿到实例，开了 `StrictMode` 也只会有一个舞台：

```tsx
import { PawgeCompanion, usePawge } from '@pawge/sdk/react';

const pawge = usePawge({ pets: 'bookmark' });
// 或者
<PawgeCompanion pets="bookmark" onReady={(p) => p.on('skill', (e) => console.log(e.skillId, e.stage))} />
```

在 Vue 里监听 `@ready`，在 Svelte 里传 `onReady`，也能拿到实例。不用框架的话，可以直接用 `<pawge-companion>` 元素：

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';

definePawgeCompanion();
// <pawge-companion pets="bookmark" locale="zh"></pawge-companion>
```

这个元素会派发 `pawge-ready` 与 `pawge-unknown-pets` 事件，用 `element.pawge` 可以拿到实例。

## 服务端渲染 {#server-side-rendering}

包里的代码在模块顶层都不访问 `window` 与 `document`，可以在 Node 与边缘运行时里安全 `import`。只有 `mount()` 会用到浏览器 API，而框架组件只在客户端挂载的时候才调用它，所以服务端渲染出来的是空的。

## 记忆存在哪里 {#where-memory-is-kept}

每只宠物只存一份带版本号的数值摘要，键以 `pawge:v1:` 开头（设了 `storageNamespace` 就是 `<命名空间>/pawge:v1:`），留在访客自己的浏览器里。会先存到 IndexedDB，存不了就存到 `localStorage`，两个都用不了的话，就只留在内存里，网页一刷新或者关掉就没了。每个站点各有一份，同源的几个站点可以用 `storageNamespace` 分开。

```ts
const json = await pawge.exportMemory('bookmark'); // 可读的 JSON 文本
await pawge.importMemory('bookmark', json);         // 校验不通过时返回 false
await pawge.clearMemory();                          // 不传 id 时清空全部宠物
```

如果访客自己装了 Pawge 扩展，打开你的网站时只会看到你放的宠物，扩展不会再放。要是你的网站没放宠物，也不想让扩展来放，可以加一行 `<meta name="pawge" content="off">`。

## CSP 与 Trusted Types {#csp-and-trusted-types}

Pawge 运行时不使用 `innerHTML`、`eval` 或任何字符串注入，在启用 Trusted Types 的页面上零报错；宠物全部画在 Canvas 上，不依赖外部图片，也不依赖 `blob:` 或 `data:` 地址，在 `img-src 'none'` 的页面上照常出现。脚本来源只允许 `'self'` 时，把 `pawge.iife.js` 放到自己的域名下，你要养的宠物的文件也放在它旁边：`pawge-bookmark.js`、`pawge-chameleon.js`、`pawge-sheepdog.js`。这几个文件要出自同一个版本。

牧羊犬的身子和动作改自 Blender Studio 的游戏 DOGWALK，许可是 CC BY 4.0。你的网站上有牧羊犬的话，请在合适的地方（比如致谢页）留一句出处：(CC) Blender Foundation | studio.blender.org。

这个官网就在下面这条策略下运行：

```csp
default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none';
require-trusted-types-for 'script'; trusted-types 'none'
```
