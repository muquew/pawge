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

## 施法全过程（整体机制，四子任务共同遵守）

一次施法是五个阶段，顺序固定：

1. **选目标**：大脑从当前感知到的平台中选一个（情境优先：所在平台
   材质与技能元素契合/克制者优先；防重复：最近施法过的平台降权）。
   禁区元素、视口外平台、正在被用户交互的元素永不入选。
2. **起手**：宠物转向目标，播放技能 pose，喊名气泡出现（1.5s）。
   宠物不移动到目标处——隔空施法，距离即舞台。
3. **投射**：粒子从宠物位置沿弧线飞向目标元素中心（约 400–700ms，
   按距离缩放）。投射期间目标滚动出视口则粒子消散、施法中止，
   不产生效果、不进冷却惩罚。
4. **命中与反应**：粒子抵达瞬间，按目标的 MaterialGuess 查反应
   规则表，效果在目标元素的矩形范围内播放（锚定元素 rect，
   随滚动/缩放跟随，元素被移除则效果立即清理）。效果只存在于
   overlay 层：看起来作用在元素上（辉光贴合轮廓、涟漪在表面
   扩散、晃动是 overlay 描边/影子的晃动），页面元素本身的 DOM、
   样式、布局、事件零改动。
5. **链式与收尾**：规则带 chain 时，效果从目标扩散到相邻平台
   （感知邻居，距离阈值内），新元素材质重新查表，深度 ≤3，
   每跳强度衰减 0.7。宠物播放收尾表情（得意/开心），技能进冷却，
   onSkill 回调触发。

目标元素在施法全程被用户聚焦/点击时，效果立即淡出让路——
不打扰优先于表演完整。
