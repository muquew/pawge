## 单标签接入

把下面这一行放进页面的 `<head>` 或 `<body>` 末尾即可。宠物默认静音，第一次出现时会带访客认识一下菜单。

```html
<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"
        data-pets="bookmark,chameleon"
        data-locale="zh"
        defer></script>
```

`pawge.iife.js` 内联了两只官方宠物，不再请求任何其他文件，可以直接放进 `script-src 'self'` 的严格 CSP 站点（把文件放到自己的域名下即可）。挂载后，页面上可以用 `window.Pawge.instance` 拿到实例，`window.Pawge.ready` 在宠物就位后兑现。

常用的 `data-*` 属性与 `<pawge-companion>` 元素的属性同名：

| 属性 | 作用 |
| --- | --- |
| `data-pets` | 逗号分隔的官方宠物名：`bookmark`、`chameleon` |
| `data-locale` | 界面与台词语言，缺省跟随浏览器 |
| `data-muted` | `false` 时默认发声（默认静音） |
| `data-dom-effects` | 效果深度：`full`、`composite-only`、`overlay-only`、`off` |
| `data-skill-frequency` | 活跃度：`off`、`rare`、`normal`、`lively` |
| `data-max-pets`、`data-scale`、`data-z-index` | 同屏上限、缩放、层级 |
| `data-presence` | `roaming`（同一浏览器只在一个标签页）或 `independent` |
| `data-app-pages` | 应用型页面上的表现：`normal`、`edge`、`hide` |
| `data-hotkeys` | `切换显示键,打开菜单键`，如 `Alt+P,Alt+M` |

不合法的值回到默认值；不认识的宠物名会被忽略。完整列表见[配置参考](../reference/)。

## npm 接入

```sh
npm install @pawge/sdk
```

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({
  pets: [OFFICIAL_PETS.bookmark, OFFICIAL_PETS.chameleon],
  locale: 'zh',
});
await pawge.mount();
```

官方宠物按需加载：只用到哪只，就只下载哪只。`mount()` 与 `unmount()` 可以重复调用，结果一致。

## 框架组件

同一页面上的全部框架组件与 `<pawge-companion>` 共享一个页面级实例：第一个取用者的选项生效，最后一个离开时卸载。组件本身不渲染任何 DOM。

**React**（18+，`StrictMode` 安全）：

```tsx
import { PawgeCompanion } from '@pawge/sdk/react';

export function App() {
  return <PawgeCompanion pets="bookmark,chameleon" onReady={(p) => p.director.say('你好')} />;
}
```

也可以用 `usePawge({ pets: 'bookmark' })` 拿到实例。

**Vue**（3.3+）：

```ts
import { PawgeCompanion } from '@pawge/sdk/vue';
// 模板里：<PawgeCompanion pets="bookmark,chameleon" @ready="onReady" />
```

**Svelte**（不依赖 svelte 包本身）：

```svelte
<script>
  import { pawge } from '@pawge/sdk/svelte';
</script>
<div use:pawge={{ pets: 'bookmark,chameleon' }}></div>
```

**Web Component**：

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';
definePawgeCompanion();
// <pawge-companion pets="bookmark,chameleon" locale="zh"></pawge-companion>
```

元素会派发 `pawge-ready` 与 `pawge-unknown-pets` 事件，`element.pawge` 返回实例。

## 服务端渲染

所有包在模块顶层都不访问 `window` 与 `document`，可以在 Node 与边缘运行时里安全 `import`。只有 `mount()` 会碰浏览器 API，框架组件只在客户端挂载阶段调用它，服务端渲染输出为空。

## 常见问题

**宠物会不会改坏我的页面？** 不会。宠物从不改写页面内容；需要“碰”页面时，只借用合成层动画与覆盖层画布，结束后逐字节复原。站长可以用 `domEffects` 限制它能做到哪一步，也可以给某块区域加 `data-pawge-no-fx`。

**在密码框、支付表单旁边呢？** 感知层会把它们识别为敏感区，宠物移开视线，任何效果都不作用在那里。也可以用 `data-pawge-sensitive` 手动标注。

**会拖慢页面吗？** 宠物只在可见时以最高 60fps 运行，空闲时降帧，标签页隐藏时完全停止。

**能在 iframe 里用吗？** 默认不在子框架中挂载，避免第三方嵌入出现第二只宠物；需要时设 `allowIframe: true`。
