# 任务 29：技能系统（大块，嵌套子任务 29.1–29.4）

宠物对页面目标施放技能：推断目标材质 → 选技能 → 喊名施法 →
粒子投射 → 属性×材质反应 → 可链式扩散。本文件是总规则与共享
契约，四个子任务并行开发，接口以本文件为准。契约允许修改：
发现契约与实现冲突或设计不合理时，可在 PR 中改，但必须在 PR
正文声明改动并同步修订本文件，不许只改代码不改契约。

## 术语

- **属性 / 系**：技能的五行式分类，代码字段名 `element` 不变
  （fire/water/…），文档与 PR 中称"属性"，不称"元素"。
- **目标**：被施法的 DOM 元素，文档中一律称"目标"。
- **本体层 / overlay 层**：EffectDef 的 `layer` 取值
  `'body' | 'overlay'`。

## 一、三层边界（本系统的根本划分）

技能系统分三层，边界不许跨：**作者做编排，不发明物理。**
技能决定"打出去什么"，物理（属性×材质反应表）决定"打中之后
发生什么"；链式行为由物理决定，作者不能改。

### 引擎层（core，所有宠物共享，作者永不触碰）

- 10 系、14 材质、材质属性向量、材质推断（见第二节）。
- 10×14 反应表与兜底反应、13 种效果原语（见第三节）。
- 投射、链式扩散、护栏、调度、安全红线（见第五至八节）。
- 理由：这是"物理定律"。火烧纸在任何宠物身上都必须一样，
  站长与访客才能形成预期；安全红线（不改布局、闪烁限制、
  隐私豁免、不打扰）必须由引擎统一守，不能下放给作者。

### 宠物包层（petpack SkillDef，作者定义）

一个技能 = 系 + 1–3 个效果原语的组合（可调强度/时长）+
双语名字/台词 + 施法 pose + 频率权重。换一只宠物，同一系
可以有完全不同的名字、台词与效果配比，气质由此而来；但
打中目标后发生什么，仍由引擎反应表决定。这一层就是未来
工坊的创作面：选系、配效果、写台词、预览，全部数据化，
不写代码。SkillDef 形状见第三节。

### 不开放

- 自定义材质、自定义反应规则、自定义效果代码，一律不开放。
  理由：任意代码进 core 破坏离线零依赖与不打扰红线；反应表
  膨胀吃体积预算；每只宠物物理规律不同，产品一致性散掉。
- 新效果的唯一通道是向引擎提议新原语：加进 13 原语池后
  所有宠物受益，不许每只宠物一份私货。

## 二、属性与材质（引擎层）

- 属性（10）：fire, water, electric, ice, wind, shadow, light,
  gravity, sound, data。每种有主题色与粒子形态。
- 材质（14）：paper, wood, stone, metal, glass, water, ice, plant,
  cloth, plastic, rubber, data, light, shadow。
- 材质属性向量（0–1）：flammable, conductive, fragile, buoyant,
  magnetic, edible, living。
- 先验诚实原则：现有平台类型（heading/image/button/code/quote/
  card 等）下，water/ice/plant 材质语义先验很弱、几乎推不出来，
  只能靠内容信号（背景图、色相、文本关键词）低置信度命中；
  不许为了凑满 14 种硬编码映射。data/light/shadow 的信号先验：
  data ← code/pre/等宽字体/高链接密度/表格；light ← 高亮度背景/
  发光 box-shadow/渐变高光；shadow ← 深色背景/大面积投影/
  低亮度。推不出的材质低置信度出现是正常结果；只有反应表
  命中后果的强度随 confidence 缩放，作者编排效果不乘
  confidence（见第三节强度语义、第六节）。

## 三、共享数据契约

- MaterialGuess = { material, confidence (0–1), props: 属性向量 }
  （引擎层产物，作者不可见、不可改。）
- SkillDef（宠物包层，作者填写）= { id, name: {en, 'zh-CN'},
  element, effects: [{ kind, power?, durationMs?, delayMs? }]
  （1–3 个效果原语，kind 只能取下表 13 种；power/durationMs
  为作者调的参数，缺省取原语默认值）, power (0–1), cooldownMs,
  pose, weight?（频率权重，缺省 1）, line: {en, 'zh-CN'},
  particle: { color, shape, count },
  targetPreference?: { materials?: [], platformKinds?: [] } }
  校验器强制：effects 长度 1–3、kind 在原语表内、element 在
  10 系内；越界的 pack 校验失败，不静默降级。
- **强度语义（定死，不许各自理解）**：顶层 `power` 是技能
  总强度，单个原语 `power?` 是该原语的相对配比（缺省 1），
  两者**相乘**：作者编排效果实际强度 =
  SkillDef.power × 原语 power。作者编排是技能自身的出手表现，
  与打中什么材质无关，**不乘 confidence**；只有反应表命中
  后果乘 confidence：实际强度 =
  SkillDef.power × ReactionRule 产出 EffectDef.power ×
  confidence。链式每跳再 ×0.7（见第六节）。
- ReactionRule（引擎层，作者不可见）= { id, element | '*',
  material | '*', when?: (ctx) => boolean,
  effects: (ctx) => EffectDef[],
  chain?: (ctx) => { element, onNeighbor? } | null }
- EffectDef = { kind, power, durationMs, delayMs?, layer }，
  kind 与 layer 对照表（固定，改表须同步本文件；新增原语
  走第一节"向引擎提议"通道）：

  | kind | layer | 说明 |
  |---|---|---|
  | shake | body | transform 晃动 |
  | grow | body | transform 缩放 |
  | attract | body | transform 向宠物方向位移 |
  | glow | body | filter 辉光/提亮 |
  | freeze | body | filter 冷色/降饱和 |
  | pixelate | body | filter 对比/色阶化近似 |
  | burst | overlay | 粒子迸发 |
  | ripple | overlay | 涟漪环 |
  | bloom | overlay | 开花/绽放 |
  | burn | overlay | 火焰粒子（不烧本体） |
  | shock | overlay | 电弧 |
  | shadow-stretch | overlay | 影子拉长 |
  | sparkle | overlay | 星点闪烁 |

  SkillDef.effects 是作者的"出手编排"（投射抵达时先播的
  原语组合）；ReactionRule.effects 是物理的"命中后果"。
  两者都只能用这 13 种原语，layer 由表决定，作者不填。

## 四、模块接口契约

并行开发的对接面，函数签名以此为准（改签名走契约修改流程）：

- `packages/core/src/materials.js`（29.1）：
  - `inferMaterial(el, { bias } = {}) → MaterialGuess`
  - `registerMaterial(def)` / `registerSignal(fn)`：引擎内部
    扩展新材质/新信号的注册接口（不向宠物作者开放）。
- `packages/core/src/reactions.js`（29.2）：
  - `resolveReaction(element, guess, ctx) → { effects: EffectDef[],
    chain: { element, onNeighbor? } | null }`
    ctx 至少含 { power, confidence, target, depth }；无专属规则时
    返回属性向量兜底反应，永不返回空 effects。
- `packages/core/src/effects.js`（29.2）：
  - `project(fromPt, toEl, particle, { onArrive, onAbort }) →
    { cancel() }`：粒子投射，目标滚出视口调 onAbort。
  - `applyEffects(el, effects, opts) → { cancel() }`：按 layer
    分发本体/overlay，opts 含 { skillEffects, bodyExempt }；
    bodyExempt 是本体豁免目标集合（所站/所攀/正要跳往的平台，
    见第五节），命中者只播 overlay。cancel 立即淡出并恢复
    本体属性。
- 29.3 在 29.1/29.2 合并前用桩函数开发（签名照上表，桩实现
  返回固定 MaterialGuess / 空 chain / 直接 onArrive），29.1、
  29.2 合并后由 29.3 负责把真实模块接上并联调收口（见第十节）。
- **打包装配（必做，漏了技能代码进不了产物）**：
  `dist/pawge.min.js` 不是按 import 自动打包，而是按
  `tools/lib/pawge-bundle.mjs` 写死的 `CORE_FILES` 列表拼接
  （import/export 语法被剥离后同作用域顺序执行）。新模块必须
  手动加进该列表，最终顺序定死为：
  `materials.js → perception.js → reactions.js → effects.js →
  walker.js → brain.js → overlay.js → index.js`。
  materials 必须在 perception 之前（perception 扫描时给平台
  挂 materialGuess）；reactions/effects 必须在 brain 之前
  （brain 调用）。分工：29.1 把 materials.js 加到列表首位，
  29.2 把 reactions.js、effects.js 加到 perception.js 之后、
  walker.js 之前；`tools/lib/pawge-bundle.mjs` 在两者的领地内
  （含 `CORE_FILES` 列表及 `PawgeCore`/`PUBLIC_EXPORTS` 对外导出），
  同时需同步 `packages/core/src/index.js` 与 `tools/build/core.mjs`
  的模块转发；新模块须使用内联具名导出（`export function`/`export const`），
  禁止末尾 `export { ... }`，以兼容 `stripModuleSyntax`。
  gzip 增量只在模块进打包后才
  有意义（见第九节）；验收须证明 dist 含新模块。

## 五、反应作用方式（分级真实反应）

效果分两层配合：
- **本体层**：只允许改目标的 `transform`（晃动/缩放/位移）与
  `filter`（色温/饱和度/短时辉光）。动前 snapshot 两属性 inline
  原值；新 transform 与原值复合（追加，不覆盖）；播完逐字恢复。
  恢复规则：目标已被移除则放弃；inline 值已被外部改写则以外部
  最新值为准，只撤回我们写入的部分。绝不改布局属性（width/
  height/margin/position 等）、绝不改 DOM 结构与文本。
- **感知自扰防护**：perception 的 MutationObserver 监听了
  `style` 属性（perception.js attributeFilter），本体层逐帧写
  transform/filter 会触发平台重扫与位置抖动。必须让感知忽略
  我们自己的样式写入（例如效果应用期间给目标打标记，mutation
  回调中过滤被标记目标的 style 变化）。此项由 29.2 负责，
  领地含 perception.js 的最小改动。
- **锚定平台豁免**：宠物所站、正在攀爬、以及正起跳/走近
  准备跳往的目标平台，永不做本体层效果（只播 overlay），
  避免宠物随平台晃动漂移、被感知判离台，或落点跟着晃。
  29.3 把这三类平台经 applyEffects 的 bodyExempt 传入。
  反过来：平台上有本体效果在播时，大脑不得选它作为跳跃或
  攀爬目标，等效果结束再选。
- **overlay 层**：宠物自己的透明画布层，粒子/涟漪/开花/电弧等
  在此播放，锚定目标 rect，随滚动/缩放跟随，目标移除即清理。
  pointer-events:none，层级高于页面内容、低于宠物本体；气泡最高。
  打印时 overlay 隐藏。
- **降级规则**（任一命中则该目标只走 overlay）：目标 transform
  正在被外部动画驱动（采样两次变化）；含 fixed 定位后代；目标
  面积超阈值时 filter 降级（transform 可保留）；配置
  `skillEffects: 'visual'` 时全部降级，`'off'` 时无效果只喊名
  （投射粒子也不飞，见第七节）；
  目标是锚定平台（所站/所攀/正要跳往，见上）。
- 禁区目标（隐私/表单/弹窗相关）永不作目标；正在被聚焦/悬停/
  点击的目标不动作本体，效果播放中被聚焦/悬停/点击立即
  淡出让路（与第六节同一规则）。

## 六、施法全过程（五阶段，顺序固定）

1. **选目标**：从感知平台中选（情境优先：所在平台材质与技能属性
   契合/克制优先；防重复：最近施法过的平台降权）。禁区、视口外、
   用户交互中的目标永不入选。
2. **起手（蓄力约 0.5s）**：宠物转向目标，播放技能 pose
   （只能引用 pack 已声明的 supportedPoses，缺失回退 stand；
   cast 为三段式，时序见第八节），喊名气泡自起手开始出现、
   共显示约 1.5s（与蓄力、投射重叠，不是先后串行）。
   隔空施法，宠物不移动到目标处。
3. **投射**：释放帧（蓄力结束、前倾推出那一刻）粒子才射出，
   自宠物位置沿弧线飞向目标中心，400–700ms 按距离缩放。
   期间目标滚出视口则粒子消散、施法中止、无效果、不进冷却。
4. **命中与反应**：抵达瞬间先播技能的 effects 编排（强度 =
   SkillDef.power × 原语 power，不乘 confidence），再按目标
   MaterialGuess 查反应规则表播命中后果（强度 =
   SkillDef.power × 规则 EffectDef.power × confidence）；
   本体层与 overlay 层按第五节执行。
5. **链式与收尾**：规则带 chain 时扩散到邻居（物理决定，作者
   不可改）。邻居由 29.3 从感知平台列表计算：与当前目标中心距
   ≤320px 的平台为候选，按距离升序取；排除已命中过的目标、
   视口外的、禁区的、用户正在交互（聚焦/悬停/点击）的；
   材质直接读平台缓存的 materialGuess（29.1 已挂在平台对象
   上），不重新推断，逐个查表；
   深度 ≤3，每跳强度 ×0.7；**单次施法受影响目标总数 ≤6
   （含主目标）**，超限截断。宠物收尾表情，技能进冷却，
   onSkill 回调触发。
- 全程用户聚焦/悬停/点击目标时效果立即淡出让路（与第五节
  同一规则）：不打扰优先于表演。

## 七、调度与配置

- **活跃**定义：页面 visible，且最近 3 分钟内有 scroll / pointer /
  key 输入，或宠物被点击过。不活跃不自主施法。
- 挂载后 **45 秒内不自主施法**（首次施法延迟）；手动 castSkill
  不受此限。
- 自主施法低频：默认档活跃时约每 2–5 分钟一次；
  `skillFrequency: 'low'|'normal'|'high'` 约 ×0.5/×1/×2.5。
  **每小时上限**：low ≤10 次、normal ≤20 次、high ≤40 次
  （滚动窗口计数，手动施法不计）。情境优先选技能（叠加
  SkillDef.weight）；连点宠物小概率互动施法。
- 隐私守护/表单让位/弹窗退避/睡眠/拖拽中不施法。
- 配置：`skills`（默认开）、`speech`（默认开）、`skillFrequency`、
  `skillEffects: 'real'|'visual'|'off'`。**默认 'real' 是有意
  决定、不是遗漏**：产品就是要真实反应；站长可 opt-out 到
  'visual' 只播 overlay 或 'off' 只喊名，GUIDE 写明。
  `'off'` 时投射粒子也不飞，只有喊名气泡（speech 关时连
  气泡也没有，等于静默无事发生，但 castSkill 仍返回 true
  并进冷却）。
- API：`handle.castSkill(id?, target?)` 返回是否成功；
  `onSkill` 载荷 { skillId, element, targetMaterial, confidence,
  chained }。
- reduced-motion：关闭自主施法、喊名气泡与晃动类本体效果。
  手动 castSkill 仍可调用：只播 overlay（无气泡、无本体
  晃动、投射粒子保留但不闪烁），返回 true 并进冷却；
  不返回 false 拒绝站长显式调用。
- 喊名气泡层级：气泡在宠物 stage 内、位于宠物本体之上，
  但随宠物一起退让——弹窗出现时 stage z-index 降到遮罩
  之下（现有 modal 让位机制），气泡跟着一起退，不许单独
  浮在遮罩上面。
- **防光敏红线**：glow/sparkle/burst 等闪烁类效果闪烁频率
  ≤3 次/秒（WCAG 2.3.1），辉光用平滑渐变不做硬开关。

## 八、通用技能池与施法动作

- pack 未声明 skills 时用引擎通用池兜底，固定 3 个（本身也
  遵守宠物包层格式：系 + effects 编排 + 双语名字/台词）：
  1. 轻敲 / Gentle Tap（sound）：台词「笃、笃。」/ "Tap, tap."
  2. 环绕光点 / Orbiting Sparks（light）：台词「亮起来。」/
     "Light up."
  3. 微风拂过 / Gentle Breeze（wind）：台词「呼——」/ "Whoosh—"
  通用池 pose 用 cast（见下），power/cooldown/effects 取中档
  默认值，细节由 29.3 在代码中定义并在 PR 声明。
- 新增通用施法 pose 三段（packages/puppet poses，29.3 领地，
  与 bounce/pounce 的 enter/主体/exit 模式一致）：
  `cast_enter`（蓄力：身体微后仰、丝带扬起，约 0.5s）→
  `cast`（释放：前倾推出，**投射粒子在进入 cast 的释放帧
  射出**）→ `cast_exit`（收势回 stand）。动作解读：聚力—
  放出—收势，用于一切技能起手。时序总览：起手进
  cast_enter 的同时喊名气泡出现（共约 1.5s，与后续阶段
  重叠）→ 约 0.5s 后进 cast、粒子射出 → 投射 400–700ms
  命中 → cast_exit 收尾。书签包 supportedPoses 声明三段，
  六技能 pose 统一引用 cast（个别技能可仍引用已有 pose）；
  pack 未声明 cast 三段时回退 stand。动作名翻译进
  `locales/{en,zh-CN}/puppet.json`（pose.cast_enter /
  pose.cast / pose.cast_exit，29.3 领地），否则 Studio 只
  显示英文原名。Studio 动作面板的分组归 29.4：29.3 不动
  Studio，cast 三段放哪一组（参照 bounce/pounce：主体进
  活气预览、enter/exit 进 INTERNAL_TRANSITION_KEYS）由 29.4
  决定并保持现有分区不变。

## 九、性能、体积与红线

- 效果层单帧粒子上限 300，rAF 驱动，visibilitychange 隐藏时暂停。
- **体积预算**：技能系统新增代码使 `dist/pawge.min.js` 的 gzip
  增量 ≤10KB（以各 PR 报告与 main 的 gzip 差值为准，29.3 合并
  时汇总四子任务总增量）。**gzip 增量只在新模块已加进
  CORE_FILES 打包列表后才计数**（见第四节打包装配）；没进
  打包时增量接近 0 是假象，不许拿来报预算。各 PR 验收须
  证明 dist 含本任务新模块。任务 30 的 gzip ≤50KB 目标在
  技能合并后重新评估，不与本任务互相抵消。
- 不拦截任何页面交互；不改页面 DOM/文本/布局；卸载后零残留
  （overlay 移除、本体属性已恢复）。
- 技能名称/台词双语在 pack SkillDef 内，不进 locales/；
  施法状态等 UI 文案进 locales（29.3 负责 core 命名空间）、
  cast 三段动作名进 locales 的 puppet 命名空间（见第八节），
  均保持双语对称（i18n:check）。
- 不新增测试文件（需 li 批准）；不改版本号。验收用 scratch
  临时页面（不入库）。

## 十、执行细则

- 分支：task/29.1-material-inference、task/29.2-reactions-effects、
  task/29.3-brain-casting、task/29.4-studio-docs。
- PR 标题英文，正文按 CONTRIBUTING 模板并注明子任务号；改契约
  的 PR 必须声明并同步本文件。
- 合并顺序 29.1 → 29.2 → 29.3 → 29.4，后合者 rebase 重跑验证。
- **集成收口归 29.3**：29.1、29.2 合并后，29.3 把桩换成真实
  模块、完成五阶段联调再开 PR；29.4 的材质面板依赖 29.1 的
  inferMaterial（见 29.4 brief 依赖声明）。
- 五类验收页面样本固定为 soak 同款五类：长文章 article、
  仪表盘 dashboard、表单 form、深色 dark、代码文档 code-docs
  （scratch 临时页复刻即可）。
