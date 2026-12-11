# 任务 29.3：大脑调度、喊名与 pack 技能格式

## 背景
技能系统第三块（契约见 ../README.md）。大脑低频调度施法，施法喊名
（气泡只出现在施法瞬间，日常不说话），pack 声明技能集。

## 依赖与领地
- 依赖：无（按契约形状开发，29.1/29.2 未合并时用契约接口对接），
  与其余子任务并行。
- 领地：`packages/core/src/brain.js`（调度）、`packages/cdn/src/`
  （配置与 API）、`pets/bookmark/petpack.json`（技能集）、
  `docs/PET_PUPPET_SPEC.md`（格式章节）、气泡渲染（puppet 层最小接入）。

## 要做的事
1. pack 格式：`skills: SkillDef[]`（可选）；书签纸灵首发六技能：
   纸屑旋风(wind)、墨迹点亮(light)、丝带拂尘(wind)、折纸飞镖(shadow)、
   回形针磁吸(gravity)、书页翻涌(data)，双语名称与台词齐全；
   无 pack 技能时引擎通用池兜底。
2. 调度：自主低频（冷却+活跃度+防重复，量级几分钟一次）、情境优先
   （按所在平台材质选契合元素）、连点互动小概率；隐私守护/让位/
   弹窗/睡眠/拖拽中不施法，目标不选禁区。
3. 喊名气泡：施法瞬间显示技能名或台词约 1.5s，跟随宠物，
   不遮挡操作（pointer-events:none）。
4. 配置/API：`skills`（默认开）、`speech`（默认开）、
   `skillFrequency` 档位；`handle.castSkill(id?)`；`onSkill` 回调；
   reduced-motion 关闭自主施法与气泡。类型定义同步。
5. 自证：演示站观察到自主施法+喊名+反应；castSkill 手动触发；
   隐私场景零施法。证据贴 PR。

## 不许动
- 不新增测试文件；不改版本号；昼夜/隐私/occlusion 规则不变。

## 验收标准
- build+test 通过；上述观察证据；GUIDE 配置项先登记（正文由 29.4 写）。
