---
'@pawge/storage': minor
'@pawge/core': patch
---

新增存储与漫游域：IndexedDB / localStorage / 内存三后端与 `auto` 回退、命名空间、信封比较写入与计数取大的合并、迁移管线、重置墓碑防回写、导入导出全部校验规则；Web Locks + BroadcastChannel 同源多标签页漫游（强关接管、定向移交、3s 请求间隔、隐藏 1s 释放、往返缓存友好）与同标签页整页跳转接力。内核定期落盘间隔对齐蓝图 6.1 的 15s。
