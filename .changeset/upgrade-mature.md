---
'@pawge/contracts': minor
'@pawge/core': minor
'@pawge/stage': minor
'@pawge/sdk': minor
'@pawge/testkit': minor
'@pawge/kit-render-2d': minor
'@pawge/pet-bookmark': major
'@pawge/pet-chameleon': minor
'@pawge/studio': minor
---

整体升级：两只宠物从零重画，运行时与 SDK 收口。

- 书签精灵改为一张代码画的矢量纸签（`createBookmarkPaperBody`），只保留这一种外观；删除 2D 骨骼、旧矢量与 toon 3D 三套皮肤（`buildBookmarkRigPack`、`createBookmarkVectorBody`、`buildBookmarkGlb`），不再依赖 `@pawge/kit-render-3d`。
- 像素变色龙改为原生分辨率的程序化像素画；像素躯体按设备像素对齐，放大不再发糊。
- `kit-render-2d` 给宠物脚下画柔和的接触阴影（像素宠物用两阶像素椭圆）。
- 气泡跟着宠物走：`StageChromeProvider.moveBubble` 与 `StageController.moveBubble`（都可选），内核每帧按显示时的偏移挪动锚点。自绘气泡的站长可实现 `moveBubble`，不实现时行为不变。
- 运行时气泡、右键菜单与目标选择器换成纸墨配色，修好气泡尾巴的颜色。
- 内核把 `ready` 补发给晚到的订阅者。
- SDK：`OFFICIAL_PETS` 带类型的名字（`OfficialPetName`、`isOfficialPetName`）；React、Vue、Svelte 封装在选项变化时就地应用（`applyLiveOptions`、`LiveOptions`），不再重建实例。
- Studio：宣传短片布景 `film.html` 与渲染脚本、设定图脚本、品牌位图脚本。
