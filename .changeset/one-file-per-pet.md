---
'@pawge/sdk': minor
---

单标签接入改成一只宠物一个文件：`pawge.iife.js` 里只有宠物们共用的那份，`data-pets` 写了哪只，才从它旁边取哪只的 `pawge-<id>.js`。只养书签精灵的网页少下载约 50 KB，以后再加宠物也不会变重。从 unpkg、jsDelivr 引用的不用改；自己放脚本的网站，要把用到的宠物文件也放在 `pawge.iife.js` 旁边，几个文件出自同一个版本。
