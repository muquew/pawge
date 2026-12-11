# 任务 29.3：大脑调度、喊名与 pack 技能格式

总规则与契约见 ../README.md 第二、四、五节。

## 依赖与领地
- 依赖：无（按契约接口对接 29.1/29.2），与其余子任务并行。
- 领地：`packages/core/src/brain.js`（调度）、`packages/cdn/src/`
  （配置/API/类型）、`pets/bookmark/petpack.json`（技能集）、
  `docs/PET_PUPPET_SPEC.md`（格式章节）、气泡渲染最小接入。

## 要做的事
1. pack 格式 `skills: SkillDef[]`（可选）；书签纸灵六技能：
   纸屑旋风(wind)、墨迹点亮(light)、丝带拂尘(wind)、
   折纸飞镖(shadow)、回形针磁吸(gravity)、书页翻涌(data)，
   双语名称与台词齐全，pose 引用已有 supportedPoses；
   无 pack 技能时引擎通用池兜底。
2. 五阶段施法编排（选目标/起手/投射/命中/链式收尾）与中止、
   让路规则，按 README 第四节。
3. 调度：自主低频、情境优先、连点互动；禁施状态齐全
   （隐私/让位/弹窗/睡眠/拖拽）。
4. 喊名气泡：施法瞬间约 1.5s，跟随宠物，pointer-events:none。
5. 配置与 API 按 README 第五节，类型定义同步；GUIDE 配置项
   先登记（正文由 29.4 写）。
6. 自证：演示站自主施法+喊名+反应观察；castSkill 手动触发；
   隐私场景零施法。证据贴 PR。

## 不许动
- 昼夜/隐私/occlusion 规则；不新增测试；不改版本号。

## 验收标准
- build+test 通过；上述观察证据。
