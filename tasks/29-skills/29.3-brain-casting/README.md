# 任务 29.3：大脑调度、喊名、pack 技能格式与集成收口

总规则与契约见 ../README.md 第二、三、五、六、七节。

## 依赖与领地
- 依赖：开发期无（对 29.1/29.2 用总则第四节签名的桩函数）；
  **集成收口归本任务**：29.1、29.2 合并后换真实模块联调，
  再开 PR（合并顺序第三）。
- 领地：`packages/core/src/brain.js`（调度与五阶段编排）、
  `packages/core/src/index.js`（配置与 castSkill/onSkill 透传）、
  `packages/cdn/src/`（配置/API 与 data-pawge-skill* 属性）、
  `packages/pawge/types/index.d.ts`（及 .d.cts）与四个适配器
  `packages/adapters/{react,vue,svelte,angular}/types/` +
  适配器 props 透传新配置与 onSkill（CI 有类型检查，须全绿）、
  `packages/puppet/src/poses.js` + `packages/puppet/src/core.js`（新增 cast 三段 pose 与 THREE_STAGE_POSES 映射）、
  `pets/bookmark/petpack.json`（技能集 + supportedPoses 加 cast）、
  `tools/pack/validate.mjs`（skills 字段校验）、
  `docs/PET_PUPPET_SPEC.md`（格式章节）、
  `docs/BRAIN_PLUGIN_SPEC.md`（intent 新增 cast_skill）、
  `locales/{en,zh-CN}/core.json`（施法状态文案，双语对称）、
  `locales/{en,zh-CN}/puppet.json`（pose.cast_enter /
  pose.cast / pose.cast_exit 动作名，双语对称）、
  气泡渲染最小接入。不动 Studio（cast 在 Studio 动作面板
  的分组归 29.4，见总则第八节）。

## 要做的事
1. pack 格式 `skills: SkillDef[]`（可选）；校验器同步认识，并强制 effects 1–3 个原语、kind/element 越界即校验失败不静默降级（见总则三层边界与共享数据契约）
   skills：字段形状、element 取值、pose 必须在 supportedPoses
   内、双语 name/line 齐全，不合格报错。书签纸灵六技能：
   纸屑旋风(wind)、墨迹点亮(light)、丝带拂尘(wind)、
   折纸飞镖(shadow)、回形针磁吸(gravity)、书页翻涌(data)，
   双语名称与台词齐全。
2. cast 三段 pose（总则第八节：cast_enter 蓄力约 0.5s →
   cast 释放 → cast_exit 收势，与 bounce/pounce 模式一致）；
   书签包 supportedPoses 声明三段，六技能 pose 引用 cast；
   puppet.json 补三段动作名双语。投射粒子在进入 cast 的
   释放帧射出，不在喊名开始时射。
3. 无 pack 技能时引擎通用池兜底：轻敲/环绕光点/微风拂过
   （名称台词见总则第八节），power/cooldown 中档默认。
4. 五阶段施法编排（选目标/起手/投射/命中/链式收尾）与中止、
   让路规则，按总则第六节时序：起手蓄力约 0.5s、气泡自
   起手显示共约 1.5s 与投射重叠、释放帧射出粒子。链式
   邻居由本任务从感知平台列表计算（中心距 ≤320px、距离
   升序、深度 ≤3、每跳 ×0.7、单次受影响目标总数 ≤6；
   排除已命中/视口外/禁区/用户交互中；材质读平台缓存
   materialGuess 不重推）；所站/所攀/正要跳往的平台经
   bodyExempt 传给 applyEffects（只走 overlay）；平台有
   本体效果在播时不选它作跳跃/攀爬目标。聚焦/悬停/点击
   目标立即淡出让路。强度语义按总则第三节（编排不乘
   confidence、命中后果乘）。
5. 调度按总则第七节：活跃定义、挂载后 45 秒首施延迟、
   每小时上限（low 10/normal 20/high 40）、情境优先、连点
   互动；禁施状态齐全（隐私/让位/弹窗/睡眠/拖拽）。
6. 喊名气泡：起手瞬间出现、共约 1.5s（与蓄力/投射重叠），
   跟随宠物，pointer-events:none；位于宠物 stage 内本体
   之上，弹窗时随 stage z-index 一起退到遮罩之下，不单独
   浮在遮罩上面。
7. 配置与 API 按总则第七节（默认 skills/speech 开、
   skillEffects 'real' 是有意决定；'off' 只喊名且投射粒子
   不飞；reduced-motion 手动 castSkill 只播 overlay、
   返回 true 进冷却）；类型定义与适配器 props 同步；
   BRAIN_PLUGIN_SPEC intent 增加 cast_skill（含 skillId 字段
   说明，安全让位仍不可绕过）；locales 施法文案双语；
   GUIDE 配置项先登记（正文由 29.4 写）。
8. 集成收口：29.1/29.2 合并后 rebase、桩换真实模块、
   五阶段全链路联调；汇总四子任务 dist gzip 总增量
   （预算 ≤10KB，总则第九节）贴 PR。
9. 自证：演示站自主施法+喊名+反应观察；castSkill 手动触发；
   隐私场景零施法；链式 ≤6 目标与锚定平台豁免（所站/所攀/
   跳往各一例）；'off' 无投射、reduced-motion 手动施法、
   弹窗时气泡随宠物退让各一例。证据贴 PR。

## 不许动
- 昼夜/隐私/occlusion 规则；不新增测试；不改版本号。

## 验收标准
- build+test+类型检查+i18n:check 通过；上述观察证据；
  gzip 总增量在预算内或 PR 声明超支原因。
