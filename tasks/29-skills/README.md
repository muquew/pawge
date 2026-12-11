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
