---
'@pawge/kit-render-2d': minor
'@pawge/pet-dummy-box': patch
---

kit-render-2d 新增四种可互换的 2D 躯体后端：ProceduralVectorPuppet（内置软团子 createSoftBody）、RigPuppet（RigPack：骨骼、插槽、蒙皮路径、关键帧交叉淡化、两骨 IK、多视角）、PixelPuppet（PixelPack：位打包索引色、调色板插值、整像素）、AtlasPuppet（AtlasPack：内联图集 createImageBitmap 解码）；共享 PuppetBase 处理姿态回退、接触标记、视线表情调色板、包围盒、物理链注入与像素级拾取；三种资产格式附完整校验器。
