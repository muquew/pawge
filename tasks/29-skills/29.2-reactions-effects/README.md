# 任务 29.2：反应规则表与效果原语层

## 背景
技能系统第二块（契约见 ../README.md）。元素×材质反应是数据规则表，
效果是装饰 overlay 原语，绝不污染页面。

## 依赖与领地
- 依赖：无（按契约的 MaterialGuess/SkillDef/EffectDef 形状开发，
  不等 29.1 合并），与 29.1/29.3/29.4 并行。
- 领地：`packages/core/src/reactions.js`、`packages/core/src/effects.js`
  （均新建）。

## 要做的事
1. 反应引擎：按规则表匹配（专属规则优先），when 条件、chain 链式
   （深度 ≤3，邻居目标由调用方传入候选列表）。
2. 内置规则表：覆盖有戏剧性的组合（如电×导电传导、火×可燃、
   水×植物生长、光×玻璃折射、重力×磁性吸引、数据×数据像素化），
   并有属性向量兜底反应——10×14 任意组合都有可见反馈。
3. 效果层：13 种 EffectDef kind 全部实现于独立 overlay
   （canvas 或 DOM 均可，说明选择），pointer-events:none，
   动画结束自动清理，reduced-motion 时降级为静态微光或跳过。
4. 置信度缩放：效果强度 = power × confidence。
5. 自证：演示页或等价样本逐个触发效果截图贴 PR。

## 不许动
- 不新增测试文件；不改版本号；不修改页面元素样式/DOM。

## 验收标准
- build+test 通过；效果截图证据；链式触发演示（电传导邻居）。
