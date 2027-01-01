# 做一只自己的宠物

从脚手架起步，写下角色设定，用工具包拼出身体和技能，在 Studio 里打磨，最后发布到 npm。[English](CREATE_A_PET.md)

## 用脚手架起步

```sh
pnpm create @pawge/pet my-pet
cd my-pet
pnpm install
pnpm studio
```

脚手架生成一只基于灰盒的新宠物：角色规格、灰盒躯体、默认运动与大脑、一个示例技能，以及 Studio 预览配置。生成的宠物开箱就能通过全部一致性测试；之后你只需要一层层把灰盒换成自己的设计。

## 角色规格与标准词表

每只宠物都有一份 `CharacterSpec`：身高、脚底锚点、色板、支持的姿态、表情与接触标记、私有词汇的回退链，以及美术方案列表。

- **姿态**：必备姿态（`idle`、`walk`、`sit`、`sleep`、`jump`、`fall` 等）每只宠物都要有；动作姿态（`stomp`、`grab`、`lick` 等）按技能需要实现。
- **私有词汇**以 `x-` 开头，例如书签精灵的 `x-curlSleep`（坐在地上歪着睡着）。每个私有词都必须写明回退目标，链条最终落到必备姿态，第三方躯体后端因此总能演出来。
- **接触标记**（`footDown`、`handHit` 等）让技能与躯体在同一时刻发生：踩键的那一帧按钮才下沉。

## 用工具包组装

宠物内部有四个正交维度：躯体（`PuppetAdapter`）、运动（`LocomotionAdapter`）、大脑（`MindAdapter`）与渲染管线（`RenderPipeline`），再加上技能。`createModularPet` 把它们装在一起：

```ts
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createRigPuppet } from '@pawge/kit-render-2d';
import { createModularPet } from '@pawge/kit-skills';

export const createMyPet = () =>
  createModularPet({
    meta: MY_META,
    character: MY_CHARACTER,
    createPuppet: () => createRigPuppet({ pack: MY_RIG_PACK, character: MY_CHARACTER }),
    createLocomotion: () => createMotionLocomotion({ heightPx: MY_CHARACTER.heightPx }),
    createMind: () =>
      createLifeMind({
        personality: MY_PERSONALITY,
        schedule: 'balanced',
        heightPx: MY_CHARACTER.heightPx,
      }),
    createRenderPipeline: () => createCanvas2DPipeline(),
    skills: [myFirstSkill()],
  });
```

工具包彼此独立，可以只用其中几个，其余自己实现。四种 2D 躯体后端（程序化矢量、2D 骨骼、位打包像素、图集）与 3D 平面化后端都实现同一个 `PuppetAdapter` 契约，换后端不影响运动、大脑与技能。

不是每只宠物都会爬、会把戏。`pets/sheepdog` 是一只四条腿、只陪着你的三维宠物，它用到的这几样，别的宠物也能用，不写就跟平常一样：

| 写在哪儿 | 选项 | 做什么 |
| --- | --- | --- |
| `createMotionLocomotion` 的 `params` | `climbCards: false` | 不爬卡片，够不着的地方从屏幕侧边走出去，再从上面落下来 |
| | `strideRatio`、`runStrideRatio` | 走、跑一个步子迈多远（占身高），照动画里脚掌挪的距离填，脚才不打滑 |
| | `accelPx` | 起步、停步的快慢（px/s²）；0 是一步就到全速 |
| `createModularPet` | `riseSec` | 坐着、趴着时要去别处，先站起来这么多秒再迈步 |
| | `watchesPointer: false` | 不跟着鼠标转头；点它、叫它时照样看过来 |
| | 不写 `skills` | 没有技能，右键菜单里也不列“技能” |
| `createLifeMind` | `disableIntents` | 关掉不合它性子的念头，例如 `'peekOccluder'`（躲到卡片后面偷看）、`'followPointer'`（跟着鼠标走） |
| 自己写的 `PuppetAdapter` | `inPassage()` | 正在坐下、站起来时返回 `true`，宠物按满帧画 |
| `describeBehaviourConformance` | `hides: false` | 从来不躲的宠物：不等它躲，改查它真的不躲 |

只有三维画法的宠物，在没有 WebGL2 的浏览器里不会出现；想让它出现，就再给它一套 2D 的画法。

## 写一个技能

技能是一份 `SkillDefinition`：元数据（名字、冷却、最高效果等级、触发方式）、用到的互动动词、给目标打分的函数，以及一个可随时被打断的 `execute`。所有对页面的影响都必须经 DOM 沙箱租约完成：

- **T0 覆盖层**：只在宠物自己的画布上画，永远可用；
- **T1 合成**：借用元素的合成层动画（位移、旋转、缩放），结束即复原；
- **T2 代理**：把一个字或一块区域临时换成画布代理。

站长把 `domEffects` 降级时，技能必须能以更低一级完整演完，`off` 时也要有一段完整表演。

## 在 Studio 里打磨

```sh
pnpm studio
```

Studio 提供与官方相同的复杂拓扑试验场（嵌套滚动、吸顶栏、跨域 iframe、自定义弹窗）、后端对比台（同一角色并排比较不同躯体后端）、技能检视台（逐级点播并检查零残留）与混沌注入器。

## 一致性测试

`@pawge/testkit` 为每个插拔点提供一致性套件，在你自己的仓库里直接运行：

```ts
import { describeBehaviourConformance, describeMotionConformance, describePetModuleConformance, describeSkillConformance } from '@pawge/testkit';

describePetModuleConformance('my-pet', { create: createMyPet });
describeBehaviourConformance('my-pet', { create: createMyPet });
describeMotionConformance('my-pet', { create: createMyPet, heightPx: MY_CHARACTER.heightPx });
describeSkillConformance('my-first-skill', { create: myFirstSkill });
```

套件覆盖生命周期顺序、低帧率下不出 NaN、命中测试覆盖道具、任意时刻打断零残留、降级阶梯每级都有表现等。行为套件把宠物放到一张模拟的网页上，在它睡着、站着、走着、演着把戏时各出一次状况（页面滚动、脚下那块收起来、改窗口大小、被点一下、同伴走过来……），只要有说不通的举动就报错：睡着了换地方、闭着眼走路、坐着平移、在画面外对着空气演。发现别的怪举动，用 `createSimStage` 和 `behaviourFaults` 录下来，加进你的测试。

动作套件让宠物把十几个平常的场面演一遍（被拎起来、被抛出去、走到一半被点……），一帧一帧量画出来的身子：哪一块都不能跳开、闪一下，也不能跑着跑着一下定住。它读的是 2D 宠物画的东西；3D 宠物画在 WebGL 画布上，读不回来，测试里就改用 2D 画布把关节画出来，照 `pets/sheepdog/test/motion.test.ts` 写。

## 发布到 npm

宠物就是一个普通的 ESM 包：美术资产在构建期内联，`PetMeta.apiVersion` 写明所依据的契约主版本。站长 `import` 你的包并传给 `pets` 即可。宠物 id `pawge` 与存储键前缀 `pawge:` 保留给内核。
