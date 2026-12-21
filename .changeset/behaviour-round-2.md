---
'@pawge/contracts': minor
'@pawge/core': patch
'@pawge/stage': minor
'@pawge/kit-motion': minor
'@pawge/kit-brain': patch
'@pawge/kit-skills': patch
'@pawge/kit-render-2d': patch
'@pawge/kit-render-3d': patch
'@pawge/perception': patch
'@pawge/dom-sandbox': patch
'@pawge/testkit': minor
'@pawge/pet-bookmark': patch
'@pawge/pet-chameleon': patch
---
宠物和页面的交互继续向看得见的样子对齐。寻路：矮卡片只从顶边进出，不从侧面跳进跳出，下落途中先碰到的台面算拦截；`MotionParams.climbViewportWalls` 关掉时不爬视口两边，别无他路时从屏幕侧边出画、再从顶上落到目标台面（新路径步 `reenter`，官方宠物关掉）；站上去身子会压住上面字的那几截台面不站；贴着屏幕边的卡片侧墙照样能爬，身子收在屏幕里；停在伸到视口边的台面一头时整个身子留在画面里。感知：元素侧墙从吸顶页头下沿往下算；视口底边地面在贴着底边的字、标题、按钮、代码下面断开。沙箱：两栏里同一高度的字按两行给出。大脑：闲逛不挑身子会压住文字、标题、按钮的去处；习惯链失败后 20 秒再试。气泡：`BubbleRenderPayload` 新增 `keepOff`（尽量让开的文字矩形）与 `optional`（压字超过三分之一就不说），`world.bubble.show` 新增 `optional`，宠物自发的闲话和技能台词都是可省的；`moveBubble` 新增 `keepOff`，跟着走到字上时可省的收起、必说的重新挑位置。接触阴影离台面 40px 内就淡完，不再在半空留灰影。书签精灵阅读改成托腮、另一手指着脚下的字，爬墙侧身两手贴墙。testkit 新增 `drivePetAsync`：逐帧让出宏任务，技能协程像在真实页面里一样逐帧推进。
