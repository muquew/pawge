---
'@pawge/contracts': minor
'@pawge/core': minor
'@pawge/stage': minor
'@pawge/storage': minor
'@pawge/kit-motion': minor
'@pawge/kit-brain': minor
'@pawge/kit-skills': minor
'@pawge/testkit': minor
'@pawge/sdk': minor
---

跨标签页漫游接线（蓝图 6.2）：内核收到移交请求后让每只宠物经 `roamExit` 走出边缘，全部离开或满 2.5s 后组装交接包；接收方拿到主权后按 `petId` 交给 `roamEnter`，宠物经 `enterFromEdge` 从对侧进入并经 `adoptLiveDrives` 接上内驱。非主权标签页停放全部槽位（`StageController.setSlotParked`：不显示、不参与帧调度、感知暂停），菜单提供“叫它过来”（`PresenceAdapter.requestPrimary`）。同标签页整页跳转经 `sessionRelay` 从同侧边缘续接。契约新增 `PresenceAdapter.onPrimaryChange` / `requestPrimary`、`StageController.setSlotParked`、`LocomotionAdapter.exitThroughEdge` / `enterFromEdge`、`MindAdapter.adoptLiveDrives`、`PawgeRuntimeModules.sessionRelay`。

`@pawge/sdk` 新增 `createPawge(options)`：使用官方五域（舞台、感知、DOM 沙箱、存储与 Web Locks 漫游、合成音频）与整页跳转接力；`createDefaultModules()` 单独导出。
