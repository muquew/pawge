# 任务 29：技能系统（大块，嵌套子任务）

宠物对页面元素施放技能：推断元素材质 → 选技能 → 喊名施法 →
元素×材质反应 → 可链式触发。四个子任务并行，接口契约见各子任务书，
以本文件的数据定义为准，子任务间不得私自改契约。

## 共享契约

- 元素（10）：fire, water, electric, ice, wind, shadow, light,
  gravity, sound, data。
- 材质（14）：paper, wood, stone, metal, glass, water, ice, plant,
  cloth, plastic, rubber, data, light, shadow。
- 材质属性向量（0–1）：flammable, conductive, fragile, buoyant,
  magnetic, edible, living。
- MaterialGuess = { material, confidence (0–1), props: 属性向量 }
- SkillDef = { id, name: {en, zh-CN}, element, power (0–1),
  cooldownMs, pose, line: {en, zh-CN}, particle: {color, shape, count},
  targetPreference?: { materials?: [], platformKinds?: [] } }
- ReactionRule = { id, element | '*', material | '*',
  when?: (ctx) => boolean, effects: (ctx) => EffectDef[],
  chain?: (ctx) => { element, onNeighbor? } | null }
- EffectDef = { kind, power, durationMs, delayMs? }，kind 取值：
  burst, glow, shake, ripple, bloom, freeze, burn, shock, attract,
  pixelate, shadow-stretch, sparkle, grow。
- 红线：效果全在独立 overlay 层，pointer-events:none，绝不修改页面
  DOM/样式，不拦截交互；禁区元素（隐私/表单/弹窗相关）永不作目标；
  reduced-motion 关闭自主施法与喊名气泡。

## 执行细则（四子任务共同遵守）

- 分支名：`task/29.1-material-inference`、`task/29.2-reactions-effects`、
  `task/29.3-brain-casting`、`task/29.4-studio-docs`；PR 标题英文，
  正文按 CONTRIBUTING 模板，注明子任务号。
- 合并顺序：29.1 → 29.2 → 29.3 → 29.4，后合者 rebase 并重跑验证；
  接口对接以契约为准，合并时发现契约形状与实现不符，在 PR 正文
  声明差异，不得静默改契约。
- 施法 pose：使用 pack 已声明的 supportedPoses（优先 wave/bounce/
  pounce 类），不得要求 pack 新增 pose；技能 pose 字段只能引用
  已有 pose，缺失时回退 stand。
- 技能名称/台词双语写在 pack 的 SkillDef 内，不进 locales/；
  UI 文案（Studio、状态条）进 locales 并保持双语对称（i18n:check）。
- 效果 overlay 层级：高于页面内容、低于宠物本体与气泡；
  气泡高于宠物。粒子与效果同属 29.2 的 effects.js，29.3 只调用。
- 性能红线：效果层单帧粒子上限 300，动画用 rAF，页面隐藏
  （visibilitychange）时暂停；自主施法频率默认档位为活跃时约
  每 2–5 分钟一次，skillFrequency: 'low' | 'normal' | 'high'
  分别约 ×0.5 / ×1 / ×2.5。
- `handle.castSkill(id?, target?)`：target 可选平台标识，缺省选
  宠物所在/最近平台；返回是否成功施放。`onSkill` 回调载荷：
  { skillId, element, targetMaterial, confidence, chained }。
- 29.4 的 Studio 面板在 29.1–29.3 未合并时按契约形状开发，
  合并前 rebase 核对真实 API；文档以合并后的真实 API 为准。
