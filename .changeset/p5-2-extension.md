---
"@pawge/stage": minor
---

P5.2：舞台来源标记与让位协议（蓝图 7.6 第 2 条）。`StageEnv.origin = 'extension'` 时宿主带 `data-pawge-origin="extension"`；
站长舞台挂载前遇到扩展舞台，经 `pawge:handshake` 发出 `evict` 请它让位后照常挂载。新增导出 `STAGE_ORIGIN_ATTR` 与 `HandshakeEvict`。
