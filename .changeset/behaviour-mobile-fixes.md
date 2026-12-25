---
'@pawge/perception': minor
'@pawge/kit-motion': patch
'@pawge/kit-brain': minor
'@pawge/pet-bookmark': patch
'@pawge/pet-chameleon': patch
---

宠物和页面的交互跟看得见的样子一致：没有外框的文字块只按字的范围当台面（`PlatformInfo.ink`），不能当墙爬；只有一道横线的条目、`data-pawge-perch="never"` 的元素两侧不是墙；吸顶页头和浮层底下的台面切掉；外层台面上沿下面不到 14px 的子元素不另算台面；入场位移动画结束后整棵子树重测。穿台跳下不再落回起跳那层。大脑新增活动配比（`DEFAULT_BALANCE`：歇着、走动、技能、社交按近 90 秒的占比向目标拉）、意图与习惯链的 `kind` / `cooldownSec`，走在路上不改主意，同伴碰面才打招呼，只挑身子在画面里的去处。书签精灵阅读、走、跑、起跳、爬墙的姿态重调。
