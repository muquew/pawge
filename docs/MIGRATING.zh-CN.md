# 从 0.1.x 换到 1.0

Pawge 1.0 是重写的，包名也换成了 `@pawge/sdk`。还在用 0.1.x 的网站不受影响：`@pawge/pawge` 一直留在 npm 上，不会自己变成新版，只是不再更新。[English](MIGRATING.md)

## 一行代码

```diff
- <script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" data-pawge-pet="bookmark" defer></script>
+ <script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js" data-pets="bookmark" defer></script>
```

地址和属性都要改。新脚本不认 `data-pawge-pet`，只改地址的话宠物不会出现。

## npm

```sh
npm uninstall @pawge/pawge @pawge/react @pawge/vue @pawge/svelte @pawge/angular
npm install @pawge/sdk
```

```diff
- import { mount } from '@pawge/pawge';
- import bookmark from '@pawge/pawge/pets/bookmark';
- const handle = mount({ pet: bookmark });
- await handle.ready;
+ import { createPawge } from '@pawge/sdk';
+ import { OFFICIAL_PETS } from '@pawge/sdk/pets';
+ const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark] });
+ await pawge.mount();
```

新包只有 ESM，不能再 `require`：改用 `import`，CommonJS 文件里用 `await import('@pawge/sdk')`。

| 框架 | 0.1.x | 1.0 |
| --- | --- | --- |
| React | `@pawge/react` 的 `<PawgePet pet={bookmark} />` | `@pawge/sdk/react` 的 `<PawgeCompanion pets="bookmark" />` |
| Vue | `@pawge/vue` 的 `<PawgePet :pet="bookmark" />` | `@pawge/sdk/vue` 的 `<PawgeCompanion pets="bookmark" />` |
| Svelte | `@pawge/svelte` 的 `<PawgePet pet={bookmark} />` | `<div use:pawge={{ pets: 'bookmark' }} />`，`pawge` 来自 `@pawge/sdk/svelte` |
| Angular | `@pawge/angular` 的 `<pawge-pet [pet]="pet" />` | `<pawge-companion pets="bookmark">`：先调用一次 `@pawge/sdk/element` 的 `definePawgeCompanion()`，再给组件加上 `CUSTOM_ELEMENTS_SCHEMA` |
| WordPress | 0.1.x 的插件 | 插件还能用，里面是 0.1.x。要用 1.0，就把上面那一行代码加进主题 |

## 选项

| 0.1.x | 1.0 |
| --- | --- |
| `pet` | `pets`，要哪几只都写上：不写不再默认是书签精灵 |
| `size`（像素） | `scale`（0.5 到 2，按宠物原本的大小放大或缩小） |
| `skills: false` | `skillFrequency: 'off'` |
| `skillFrequency: 'low' / 'normal' / 'high'` | `skillFrequency: 'rare' / 'normal' / 'lively'` |
| `skillEffects: 'real' / 'visual' / 'off'` | `domEffects: 'full' / 'overlay-only' / 'off'` |
| `onSkill`、`onStateChange` | `pawge.on('skill', …)`、`pawge.on('stateChange', …)` |
| `autonomy`、`spawn`、`container`、`speech` | 没有了，宠物自己决定去哪儿 |
| `handle.castSkill(id, target)` | `pawge.director.castSkill(id, { target })`，技能和它们的 id 都换了新的 |
| `handle.destroy()` | `pawge.unmount()` |

## 网页上的标记

| 0.1.x | 1.0 |
| --- | --- |
| `data-pawge-zone="payment"`（或 `password`、`captcha`） | `data-pawge-sensitive` |
| `data-pawge-ignore` | 不变 |

## 自己做的宠物

1.0 不能载入 `.petpack.json`。现在一只宠物就是一个小包：用 `pnpm create pawge-pet my-pet` 开头，再看[宠物创作指南](CREATE_A_PET.zh-CN.md)。
