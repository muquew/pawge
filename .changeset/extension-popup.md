---
'@pawge/contracts': minor
'@pawge/core': minor
'@pawge/sdk': minor
---

宿主可以自己保管访客的设置：`PawgeRuntimeModules.visitorSettings` 接上以后，宠物菜单里改的活跃度、效果深度、静音和技能名都存进宿主那一份，宿主那边改了，宠物也立刻照办。浏览器扩展用它让小窗和宠物菜单改的是同一份设置，以前在菜单里改过以后，小窗里再改就不管用了。没接的话照旧存在宠物自己的存储里。

`getStatus()` 多了 `appHidden`：宠物因为网页是应用型页面而先藏起来时为 `true`。
