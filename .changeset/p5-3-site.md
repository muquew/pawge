---
'@pawge/core': patch
'@pawge/perception': patch
---

编排 API 登记的新节点在同一帧内即进入宠物看到的快照（`castSkill` / `goToElement` 对刚登记的节点不再失败）；拿不到所需绘制上下文时 `loadPet` 与换皮改报 `ERR_SURFACE_UNAVAILABLE`（蓝图 11.5）。
