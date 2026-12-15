---
'@pawge/sdk': minor
'@pawge/core': minor
'@pawge/contracts': minor
'@pawge/testkit': patch
---

新增组装根 sdk 骨架：`createPawgeWith(modules, options)`、PawgeOptions 解析与默认值、浮层合成（部分覆盖 / 静默）、顶层窗口守卫、`privacy.disabledDomains`、挂载幂等与引用计数句柄。契约补丁 G12：`PawgeRuntimeModules.createStorageBackend(preference, namespace)`，内核在拿不到所选后端时发 `ERR_STORAGE_FALLBACK`。
