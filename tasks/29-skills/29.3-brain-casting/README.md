# 任务 29.3：大脑调度、喊名、pack 技能格式与集成收口

总规则与契约见 ../README.md 第二、三、五、六、七节。

## 依赖与领地
- 依赖：开发期无（对 29.1/29.2 用总则第四节签名的桩函数）；
  **集成收口归本任务**：29.1、29.2 合并后换真实模块联调，
  再开 PR（合并顺序第三）。
- 领地：`packages/core/src/brain.js`（调度与五阶段编排）、
  `packages/cdn/src/`（配置/API）、
  `packages/pawge/types/index.d.ts`（及 .d.cts）与四个适配器
  `packages/adapters/{react,vue,svelte,angular}/types/` +
  适配器 props 透传新配置与 onSkill（CI 有类型检查，须全绿）、
  `packages/puppet/src/poses.js`（新增 cast pose）、
  `pets/bookmark/petpack.json`（技能集 + supportedPoses 加 cast）、
  `tools/pack/validate.mjs`（skills 字段校验）、
  `docs/PET_PUPPET_SPEC.md`（格式章节）、
  `docs/BRAIN_PLUGIN_SPEC.md`（intent 新增 cast_skill）、
  `locales/{en,zh-CN}/core.json`（施法状态文案，双语对称）、
  气泡渲染最小接入。

## 要做的事
1. pack 格式 `skills: SkillDef[]`（可选）；校验器同步认识，并强制 effects 1–3 个原语、kind/element 越界即校验失败不静默降级（见总则三层边界与共享数据契约）
   skills：字段形状、element 取值、pose 必须在 supportedPoses
   内、双语 name/line 齐全，不合格报错。书签纸灵六技能：
   纸屑旋风(wind)、墨迹点亮(light)、丝带拂尘(wind)、
   折纸飞镖(shadow)、回形针磁吸(gravity)、书页翻涌(data)，
   双语名称与台词齐全。
2. cast pose（总则第八节动作解读：蓄力后仰/丝带扬起→前倾
   推出）；书签包声明 cast，六技能 pose 引用 cast。
3. 无 pack 技能时引擎通用池兜底：轻敲/环绕光点/微风拂过
   （名称台词见总则第八节），power/cooldown 中档默认。
4. 五阶段施法编排（选目标/起手/投射/命中/链式收尾）与中止、
   让路规则，按总则第六节。链式邻居由本任务从感知平台列表
   计算（中心距 ≤320px、距离升序、深度 ≤3、每跳 ×0.7、
   单次受影响目标总数 ≤6）；宠物所站平台传
   standingPlatform 给 applyEffects（只走 overlay）。
5. 调度按总则第七节：活跃定义、挂载后 45 秒首施延迟、
   每小时上限（low 10/normal 20/high 40）、情境优先、连点
   互动；禁施状态齐全（隐私/让位/弹窗/睡眠/拖拽）。
6. 喊名气泡：施法瞬间约 1.5s，跟随宠物，pointer-events:none。
7. 配置与 API 按总则第七节（默认 skills/speech 开、
   skillEffects 'real'）；类型定义与适配器 props 同步；
   BRAIN_PLUGIN_SPEC intent 增加 cast_skill（含 skillId 字段
   说明，安全让位仍不可绕过）；locales 施法文案双语；
   GUIDE 配置项先登记（正文由 29.4 写）。
8. 集成收口：29.1/29.2 合并后 rebase、桩换真实模块、
   五阶段全链路联调；汇总四子任务 dist gzip 总增量
   （预算 ≤10KB，总则第九节）贴 PR。
9. 自证：演示站自主施法+喊名+反应观察；castSkill 手动触发；
   隐私场景零施法；链式 ≤6 目标与脚下平台豁免各一例。
   证据贴 PR。

## 不许动
- 昼夜/隐私/occlusion 规则；不新增测试；不改版本号。

## 验收标准
- build+test+类型检查+i18n:check 通过；上述观察证据；
  gzip 总增量在预算内或 PR 声明超支原因。
