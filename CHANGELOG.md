# Changelog

Every package, and the browser extension, is released together under one version number.

## 1.1.0

- **A third pet, the Sheepdog (`sheepdog`).** It's in 3D and has no tricks. It keeps you quiet company: mostly sitting or lying down, tilting its head at something new, and leaning into your hand when you stroke it. Its body and moves are adapted from DOGWALK, a game by Blender Studio ((CC) Blender Foundation | [studio.blender.org](https://studio.blender.org), [CC BY 4.0](https://github.com/muquew/pawge/blob/main/pets/sheepdog/art/CREDITS.md)). Thank you! The browser needs WebGL2, which nearly all current ones have. The model, about 490 KB, is downloaded only on pages that call the Sheepdog.
- **The one-line script downloads only the pets you name.** Each pet is now a file of its own, next to `pawge.iife.js`. Nothing changes if you load the script from unpkg or jsDelivr. If you host it yourself, put the files of the pets you use next to it, all from the same version.
- **For pet makers.** `@pawge/kit-render-3d` can move a pet in and out of a pose, turn its head smoothly and draw cut-out textures. `@pawge/kit-motion` can start and stop gently. All of this is off by default. A pet with no skills no longer shows an empty “Skills” entry in its menu.

**中文**

- **第三只宠物：牧羊犬（`sheepdog`）。** 它是三维的，不会把戏，只是安静陪着你：多半坐着或趴着，看到新鲜的东西歪歪头，摸它就蹭蹭你的手。身子和动作改自 Blender Studio 的游戏 DOGWALK（(CC) Blender Foundation | [studio.blender.org](https://studio.blender.org)，[CC BY 4.0](https://github.com/muquew/pawge/blob/main/pets/sheepdog/art/CREDITS.md)），谢谢他们。浏览器要有 WebGL2，现在的大多都有。它的模型约 490 KB，只有叫了牧羊犬的网页才下载。
- **一行代码里写了哪只，才下载哪只。** 每只宠物现在是单独一个文件，放在 `pawge.iife.js` 旁边。从 unpkg、jsDelivr 引用的什么都不用改；自己放脚本的网站，要把用到的宠物文件也放过去，几个文件用同一个版本的。
- **做宠物的人看这里。** `@pawge/kit-render-3d` 的姿势可以有进出的过场，头能慢慢转过去，也能画镂空的贴图；`@pawge/kit-motion` 可以柔和地起步和停下。这些默认都不开。没有技能的宠物，菜单里不再有一个空的“技能”。

## 1.0.0

Pawge, rewritten from scratch.

- **Two redrawn pets.** The bookmark sprite and the pixel chameleon walk along what's on the page, nap, and now and then play with what they find, with six tricks each. When they leave, the page is exactly as it was.
- **One package.** `@pawge/sdk` brings the one-line script tag and the React, Vue, Svelte and Web Component wrappers.
- **A pet on any site.** With the browser extension you can call a pet to the page you're on, or let it show up on every site. It works in Chrome, Edge, Firefox and Safari. It isn't in the extension stores yet, so [download it and install it yourself](https://muquew.github.io/pawge/en/install/#browser).
- **Make a pet.** `pnpm create @pawge/pet my-pet`, with Pet Studio to try it out.

**中文**

Pawge 从头重写了一遍。

- **两只重新画过的宠物。** 书签精灵和像素变色龙会沿着网页上的东西散步、打盹，偶尔和网页玩一会儿，各有六个把戏。走的时候，网页还是原来的样子。
- **只要一个包。** 一行代码、React、Vue、Svelte 和 Web Component，都在 `@pawge/sdk` 里。
- **带着宠物上网。** 装上浏览器扩展，就能把宠物叫到你正在看的网页上，也可以让它在所有网站都出现。Chrome、Edge、Firefox 和 Safari 都能用。还没上架扩展商店，要到[官网](https://muquew.github.io/pawge/zh/install/#browser)下载，再照着步骤自己装。
- **自己做一只。** `pnpm create @pawge/pet my-pet`，做的时候用 Pet Studio 看效果。
