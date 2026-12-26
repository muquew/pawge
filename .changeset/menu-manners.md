---
"@pawge/contracts": patch
"@pawge/core": patch
"@pawge/stage": patch
"@pawge/perception": patch
"@pawge/kit-skills": patch
"@pawge/sdk": patch
---

宠物的菜单和系统自带的一样听话，访客玩宠物时网页照常：

- 右键点它说话的气泡、点正在走的它，都打开它的菜单，不再冒出浏览器的菜单；正挑地方时按右键就不挑了
- 网页滚开、窗口变了、点到别处的框架，菜单自己收起来；菜单开着时可省的话不说，按键也不漏给网页
- 打开过菜单就不再说“右键点我”；说“长按”还是“右键”只看是不是触屏，不看窗口多窄
- 按在宠物上的手指，网页从头到尾听不见，底下的轮播不会跟着翻；网页自己的脚本点的按钮照样管用
- 手指连点两下更好认：两下之间最多 260ms，落点可以差到 40px；两根手指放大网页时不再被宠物挡住
- 手指点菜单外面只收菜单，不会顺带按到底下的按钮
- 弹层（popover）盖在宠物上时，点到的是弹层；全屏看视频时宠物马上让开

自己写舞台外壳的：`StageChromeProvider` 多了可选的 `bubbleAt`，`openContextMenu` 多了可选的最后一个参数 `via`；`StageHooks` 多了可选的 `hitTestTrail`。都可以不实现。
