---
'@pawge/pet-sheepdog': minor
'@pawge/sdk': minor
'@pawge/contracts': minor
'@pawge/kit-render-3d': minor
'@pawge/kit-motion': minor
'@pawge/kit-skills': minor
'@pawge/testkit': minor
'@pawge/core': patch
'@pawge/kit-render-2d': patch
---

第三只官方宠物：牧羊犬（`sheepdog`）。三维的，不会把戏，只是安静陪着：多半坐着或趴着，看到新鲜的东西歪歪头，摸它就蹲下来蹭你的手，睡醒先伸个大懒腰。身子和动作改自 Blender Studio 的游戏 DOGWALK（(CC) Blender Foundation | studio.blender.org，CC BY 4.0），谢谢他们。它的模型约 490 KB，只有用到它的网页才下载；单标签接入时从 `pawge.iife.js` 旁边的 `pawge-sheepdog.js` 取，自己放脚本的网站要把两个文件放在一起。

`kit-render-3d`：姿态可以有进出的过场（坐下、站起来），表情可以转动部位、摇尾巴、盖一段循环动画；新增镂空贴图、不分阶的明暗、抬高的镜头、慢慢跟上视线的头，以及柔和起步的转身。脚下的影子和 2D 的宠物一样了：硬边，只落在脚下那块台面上，不淌到卡片正面；睡在网页里的小滚动区时，滚出框的部分不画。贴图没解码好之前先不画，不再闪一下白身子；蒙皮快了三分之一。`kit-motion`：新增步幅（`strideRatio`、`runStrideRatio`）、起步停步的快慢（`accelPx`），以及不爬卡片（`climbCards: false`）；跨平台的最后一段路也会慢慢停，跑着忽然被叫住、要掉头时几步之内收住脚。`contracts` 与 `kit-skills`：`ModularPetConfig.riseSec`，坐着、趴着时先站起来再走；`watchesPointer: false`，给不该跟着鼠标转头的宠物用；`PuppetAdapter.inPassage`，身子正在坐下、站起来时保持满帧。这些默认都不开，已有的宠物不变。`testkit`：行为一致性套件的 `hides: false`，给从不躲到卡片后面的宠物用。 `core`：天生没有技能的宠物，右键菜单里不再列“技能”，场上只有它们时，设置里也只留静音；第一次的操作提示不再说“看看我会什么”。
