---
'@pawge/contracts': minor
'@pawge/perception': minor
'@pawge/kit-skills': minor
'@pawge/pet-bookmark': patch
'@pawge/pet-chameleon': patch
'@pawge/pet-dummy-box': patch
---

页面一下跳到别处、马上点名：周围有什么还没认全时，宠物等认出能站的地方、或者认全了再决定，不再当成“附近没地方站”就放弃。快照的 `signals` 新增可选的 `stillReading`（换过来的这一屏还没看完，或者画面里有东西的边还没核对过）；`kit-skills` 新增 `readAround`，`goToStand` 等台面看清时，慢机器上多等一会儿，看完了就不再多等。变色龙找地方站时网页正在滚，按滚完以后的位置找，不跑到隔壁卡片上。灰盒参考宠物从侧边爬上台面的那一帧，不再把自己报在台面外面。
