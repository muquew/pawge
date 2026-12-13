# 任务 29.2：反应规则表与效果层（分级真实反应）

总规则与契约见 ../README.md 第二、三、四、八节。

## 依赖与领地
- 依赖：无（按契约形状与接口签名开发，不等 29.1），与其余
  子任务并行。导出接口以总则第四节为准：
  `resolveReaction(element, guess, ctx) → { effects, chain }`、
  `project(fromPt, toEl, particle, { onArrive, onAbort })`、
  `applyEffects(el, effects, opts) → { cancel() }`。
- 领地：`packages/core/src/reactions.js`、
  `packages/core/src/effects.js`（均新建）；
  `packages/core/src/perception.js` 最小改动（感知自扰防护，
  见下第 4 条）；
  `tools/lib/pawge-bundle.mjs`、`packages/core/src/index.js`、`tools/build/core.mjs`
  （把 reactions.js、effects.js 加到 CORE_FILES 的 perception 之后、walker 之前并转发导出，
  见总则第四节打包装配）。

## 要做的事
1. 反应引擎：规则表匹配（专属优先）、when 条件、chain 返回
   （深度 ≤3、每跳 ×0.7 由调用方 29.3 执行；邻居候选与
   总数上限 6 由 29.3 计算，本模块只返回 chain 意图）。
2. 内置规则表：覆盖有戏剧性的组合（电×导电传导、火×可燃、
   水×植物生长、光×玻璃折射、重力×磁性吸引、数据×数据像素化、
   冰×水冻结、风×纸纷飞等），加属性向量兜底反应——10×14 任意
   组合都有可见反馈，resolveReaction 永不返回空 effects。
   EffectDef 的 layer 按总则第三节对照表（body/overlay）。
3. 本体层执行器：transform/filter snapshot、复合、恢复，含
   总则第五节全部降级规则（外部动画采样、fixed 后代、面积
   阈值、skillEffects 配置、锚定平台只走 overlay——
   applyEffects 的 opts.bodyExempt 传入所站/所攀/正要跳往
   的平台集合时，命中者本体效果跳过）。强度语义按总则
   第三节：作者编排 = SkillDef.power × 原语 power、不乘
   confidence；命中后果再乘 confidence。聚焦/悬停/点击
   目标立即淡出让路（总则第五、六节同一规则）。
4. **感知自扰防护**：perception 的 MutationObserver 监听
   `style`，本体层逐帧写样式会触发平台重扫。让感知忽略我们
   自己的写入（效果期间标记目标，mutation 回调过滤被标记
   目标的 style 变化，或等效机制）；perception.js 只做这一处
   最小改动。自证：效果播放期间平台列表不重扫/不抖动。
5. overlay 层：对照表中 7 种 overlay kind 全部实现，锚定 rect
   跟随滚动/缩放，粒子上限 300，隐藏暂停，打印隐藏，结束清理。
   闪烁类 ≤3 次/秒（WCAG 2.3.1，总则第七节）。
6. 投射粒子：project 接口，自宠物位置弧线飞向目标，目标滚出
   视口调 onAbort。
7. 打包装配：reactions.js、effects.js 进 CORE_FILES
   （perception 之后、walker 之前）后重新 build，证明 dist
   含两模块；此后报告的 gzip 增量才有效。
8. 自证：scratch 样本页逐个触发效果截图；链式传导演示；
   本体恢复前后 inline 样式对比贴 PR；**10×14 矩阵报告**
   （每组合命中的规则/effects 列表）贴 PR；报告 dist gzip 增量。

## 不许动
- 页面 DOM/文本/布局属性；perception 除自扰防护外的行为；
  不新增测试；不改版本号。

## 验收标准
- build+test 通过；效果与恢复证据；降级规则各一例验证；
  10×14 矩阵报告齐全；感知自扰防护证据；dist 含
  reactions/effects 模块（CORE_FILES 顺序正确）。
