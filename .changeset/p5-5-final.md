---
'@pawge/contracts': minor
'@pawge/core': minor
'@pawge/kit-skills': patch
'@pawge/testkit': minor
'@pawge/dom-sandbox': minor
'@pawge/perception': patch
'@pawge/studio': patch
'@pawge/stage': patch
---

浏览器能力基线（蓝图 11.5）补全：默认 3D 的宠物在拿不到 WebGL2 时改用它的 2D 方案上台（新增 `PetWorld.variant`，`ModularPet` 按它装配躯体，PetModule 一致性套件新增对应用例）；没有 WAAPI `composite: 'add'` 的引擎上感知不报 T1 / T1.5 能力、DOM 沙箱不签合成与裁剪租约（新增 `supportsCompositeAdd` 与沙箱选项 `compositeAdd`）。Studio 混沌注入器可指定技能。帧调度器让同档槽位锁相：多只宠物同在静置或熟睡档时在同一拍更新，舞台唤醒次数不再随宠物数成倍增加。
