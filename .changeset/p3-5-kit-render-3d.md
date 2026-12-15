---
'@pawge/kit-render-3d': minor
'@pawge/pet-dummy-box': patch
---

新增 kit-render-3d：自带最小 WebGL2 渲染器（不依赖 three）的 ToonGltfPuppet 与 WebGLBodyPipeline。内联 .glb 解析、CPU 蒙皮与形态键、三种关键帧插值、28° 低 FOV 地面对齐相机、Toon 色阶与平滑法线描边、连续转身、视线、物理链映射骨骼、深度遮挡面片、投影三角形拾取、上下文丢失自动恢复，以及按角色规格生成的占位模型。
