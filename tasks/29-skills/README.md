# 任务 29：技能系统（大块，嵌套子任务 29.1–29.4）

宠物对页面元素施放技能：推断元素材质 → 选技能 → 喊名施法 →
粒子投射 → 元素×材质反应 → 可链式扩散。本文件是总规则与共享
契约，四个子任务并行开发，接口以本文件为准，不得私自改契约；
发现契约与实现冲突时在 PR 正文声明差异。

## 一、元素与材质

- 元素（10）：fire, water, electric, ice, wind, shadow, light,
  gravity, sound, data。每种有主题色与粒子形态。
- 材质（14）：paper, wood, stone, metal, glass, water, ice, plant,
  cloth, plastic, rubber, data, light, shadow。
- 材质属性向量（0–1）：flammable, conductive, fragile, buoyant,
  magnetic, edible, living。

## 二、共享数据契约

- MaterialGuess = { material, confidence (0–1), props: 属性向量 }
- SkillDef = { id, name: {en, 'zh-CN'}, element, power (0–1),
  cooldownMs, pose, line: {en, 'zh-CN'},
  particle: { color, shape, count },
  targetPreference?: { materials?: [], platformKinds?: [] } }
- ReactionRule = { id, element | '*', material | '*',
  when?: (ctx) => boolean, effects: (ctx) => EffectDef[],
  chain?: (ctx) => { element, onNeighbor? } | null }
- EffectDef = { kind, power, durationMs, delayMs?, layer }，
  kind 取值：burst, glow, shake, ripple, bloom, freeze, burn,
  shock, attract, pixelate, shadow-stretch, sparkle, grow；
  layer 取值：'element'（作用于元素本体）| 'overlay'（视觉层）。

## 三、反应作用方式（分级真实反应）

效果分两层配合：
- **本体层**：只允许改目标元素的 `transform`（晃动/缩放/位移）与
  `filter`（色温/饱和度/短时辉光）。动前 snapshot 两属性 inline
  原值；新 transform 与原值复合（追加，不覆盖）；播完逐字恢复。
  恢复规则：元素已被移除则放弃；inline 值已被外部改写则以外部
  最新值为准，只撤回我们写入的部分。绝不改布局属性（width/
  height/margin/position 等）、绝不改 DOM 结构与文本。
- **overlay 层**：宠物自己的透明画布层，粒子/涟漪/开花/电弧等
  在此播放，锚定目标元素 rect，随滚动/缩放跟随，元素移除即清理。
  pointer-events:none，层级高于页面内容、低于宠物本体；气泡最高。
  打印时 overlay 隐藏。
- **降级规则**（任一命中则该目标只走 overlay）：元素 transform
  正在被外部动画驱动（采样两次变化）；含 fixed 定位后代；元素
  面积超阈值时 filter 降级（transform 可保留）；配置
  `skillEffects: 'visual'` 时全部降级，`'off'` 时无效果只喊名。
- 禁区元素（隐私/表单/弹窗相关）永不作目标；正在被聚焦/悬停/
  点击的元素不动作本体。

## 四、施法全过程（五阶段，顺序固定）

1. **选目标**：从感知平台中选（情境优先：所在平台材质与技能元素
   契合/克制优先；防重复：最近施法过的平台降权）。禁区、视口外、
   用户交互中的元素永不入选。
2. **起手**：宠物转向目标，播放技能 pose（只能引用 pack 已声明的
   supportedPoses，缺失回退 stand），喊名气泡出现约 1.5s。
   隔空施法，宠物不移动到目标处。
3. **投射**：粒子自宠物位置沿弧线飞向目标中心，400–700ms 按距离
   缩放。期间目标滚出视口则粒子消散、施法中止、无效果、不进冷却。
4. **命中与反应**：抵达瞬间按目标 MaterialGuess 查反应规则表，
   效果强度 = power × confidence；本体层与 overlay 层按第三节执行。
5. **链式与收尾**：规则带 chain 时扩散到感知邻居（距离阈值内），
   新目标材质重新查表，深度 ≤3，每跳强度 ×0.7。宠物收尾表情，
   技能进冷却，onSkill 回调触发。
- 全程用户聚焦/点击目标时效果立即淡出让路：不打扰优先于表演。

## 五、调度与配置

- 自主施法低频：默认档活跃时约每 2–5 分钟一次；
  `skillFrequency: 'low'|'normal'|'high'` 约 ×0.5/×1/×2.5。
  情境优先选技能；连点宠物小概率互动施法。
- 隐私守护/表单让位/弹窗退避/睡眠/拖拽中不施法。
- 配置：`skills`（默认开）、`speech`（默认开）、`skillFrequency`、
  `skillEffects: 'real'|'visual'|'off'`（默认 'real'）。
- API：`handle.castSkill(id?, target?)` 返回是否成功；
  `onSkill` 载荷 { skillId, element, targetMaterial, confidence,
  chained }。
- reduced-motion：关闭自主施法、喊名气泡与晃动类本体效果。

## 六、性能与红线

- 效果层单帧粒子上限 300，rAF 驱动，visibilitychange 隐藏时暂停。
- 不拦截任何页面交互；不改页面 DOM/文本/布局；卸载后零残留
  （overlay 移除、本体属性已恢复）。
- 技能名称/台词双语在 pack SkillDef 内，不进 locales/；
  UI 文案进 locales 并保持双语对称（i18n:check）。
- 不新增测试文件（需 li 批准）；不改版本号。

## 七、执行细则

- 分支：task/29.1-material-inference、task/29.2-reactions-effects、
  task/29.3-brain-casting、task/29.4-studio-docs。
- PR 标题英文，正文按 CONTRIBUTING 模板并注明子任务号。
- 合并顺序 29.1 → 29.2 → 29.3 → 29.4，后合者 rebase 重跑验证。
