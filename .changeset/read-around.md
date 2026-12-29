---
'@pawge/contracts': minor
'@pawge/perception': minor
'@pawge/kit-skills': minor
'@pawge/pet-bookmark': patch
'@pawge/pet-chameleon': patch
---

页面一下跳到别处、马上点名：周围有什么还没认全时，宠物等认全了再挑站的地方，不再当成“附近没地方站”就放弃。快照的 `signals` 新增可选的 `stillReading`（刚打开、刚滚到别处，画面里的东西还没认全）；`kit-skills` 新增 `readAround`，`goToStand` 等台面看清时也用它，慢机器上多等一会儿，看完了就不再等。
