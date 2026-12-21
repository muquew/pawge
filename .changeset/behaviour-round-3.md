---
'@pawge/contracts': minor
'@pawge/core': patch
'@pawge/kit-motion': minor
'@pawge/kit-brain': patch
'@pawge/kit-skills': minor
'@pawge/perception': patch
'@pawge/pet-bookmark': patch
'@pawge/pet-dummy-box': patch
---
宠物不再站到、走过、落过看不见的地方。滚动后台面滑到吸顶页头下面或视口上沿外时，宠物跟着台面一起滑走，在画外等着落回，不从上面穿过一屏内容掉下来；落回时挑头顶一路空着的那一列（有字、卡片挡着就从挡着的最低那一样底下出来），离屏幕左右边留出半个身子再加 24px。视口底边的地面只是退路：落回、躲猫猫、寻路中途都先找看得见的台面，页面上没有别的台面或在画外等了 30 秒才用它；躲猫猫只在卡片自己坐在视口底边上时才站地面。寻路：走下台沿、穿台往下落时不从字前面掉过去（落到目标那一行字、从卡片里跳回顶边照走）；不爬离屏幕边不到一个身宽的竖边；不经过视口外的台面。新选项 `navigateToPlatform(id, { viaOffscreen })` 与导航决策的 `viaOffscreen`（`PlanRequest.viaOffscreen`）：大脑闲逛默认 false，到不了就换个去处，不再从屏幕底边走出画再落回；躲开留白区和站长点名照旧可以。站在被切掉的那截台面上（落下来、上面冒出了字）时就近挪到能站的地方。感知：有底色或描边的框里自己带的字（地址栏、便签、按钮条）也记进 `bareText`，只有一行字的条整条记下；字块的顶边按字形的墨迹算（往下收 6.5% 行高），不再在大标题上面悬空；`perch: never` 的插图也算身子和气泡要让开的东西。放大镜改成只画镜片（`LensMagnifier` 不再借用宿主元素、不再缩放页面；去掉 `lensStyle` 与 `zoom` 选项），镜片跟着宠物在它身边扫。
