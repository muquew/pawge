---
'@pawge/contracts': minor
'@pawge/kit-motion': minor
'@pawge/kit-render-2d': minor
'@pawge/pet-bookmark': patch
---

物理链布带风格：`kit-render-2d` 新增 `ChainRibbonStyle` / `drawRibbon`（墨线描边、翻面背色与折痕、燕尾剪口），`RigChain` 新增 `ribbon`、`wave`、`viewAngle`；`PhysicsChainSpec` 新增可选 `wave` 布料飘动，`VerletChain` 实现且节长恒等。书签精灵 2D 骨骼方案的丝带按设定图改为扁平缎带，转身后从纸背向身后飘出。
