---
'@pawge/kit-render-2d': minor
'@pawge/kit-render-3d': minor
'@pawge/pet-bookmark': minor
---

书签精灵三套美术（2D 骨骼 / 程序化矢量 / 3D 平面化）按同一份设定实现（2026-12 重新设计：纸签、墨线四肢、黄铜回形针、朱红丝带与小印）。渲染底座同时补了以下能力：
- RigPack 附件可写 `#rrggbb` 固定色；
- 暗色主题描边自适应提亮到 3:1；
- 配饰槽位 `RigSlot.accessory` 和配饰材质 `extras.pawgeAccessory` 不计入碰撞框；
- 3D 新增 `turnYawScale`；
- 导出软姿态语法 `softPoseParams` / `softPoseTiming` / `SOFT_POSE_NAMES`。
