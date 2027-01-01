# @pawge/kit-brain

> A living brain for Pawge pets: drives, personality, daily rhythm, habits and utility AI.

Four drives and five personality traits, stimuli, a daily schedule curve, offline catch-up, routine chains, a ten-intent utility AI with priority arbitration, and social behaviour between pets.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/main/packages/sdk).

## Install

```sh
npm install @pawge/kit-brain
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## 设计细节（中文）

灵动大脑与生命包（蓝图 8.4）。只依赖 `@pawge/contracts`，与其他工具包互不引用。

### 用法

```ts
createMind: () => createLifeMind({ personality: { curious: 0.95, shy: 0.65 }, schedule: 'balanced', heightPx: 64 })
```

### 组成

| 部分 | 要点 |
| --- | --- |
| 四维内驱 | energy / mood / affinity / curiosity，初值 78 / 68 / 25 / 55，按蓝图 8.4 的微分式演化；离线 ≥ 20 分钟补体力至少到 72；好感连续 7 天零互动才每日 -0.3，且不低于峰值 60% |
| 刺激池 | arousal / annoyance / warmth，半衰期 12 / 25 / 20s；交互响应表逐项实现（连戳不耐烦、剧烈抛掷晕 2.6s、熟睡轻抚只打呼噜、双击唤醒保护 120s） |
| 作息 | `day` / `night` / `balanced` 三种模板或自定义曲线，C(h) ∈ [0.35, 1.25] |
| 防往复记忆 | 去重衰减（0.02 / 0.14 / 1 / (1 + visits × 1.8)）、语义防乒乓、perch 加权、学出来的长期偏好语义 ×1.25；EntityId 不跨页、不落盘 |
| 决策 | 10 个内置意图 + 3 条内置习惯链（伴读、歇脚、入睡）+ 宠物自定义意图与习惯链；每 12 – 20s 想一次（站进留白区 3s 内就走），当前意图 +0.12 迟滞，前三名 Softmax（T = 0.12）；同一非睡眠意图连续占用超过 150s 打三折 |
| 安静 | 它是陪着看网页的：活动配比默认歇着 .88 / 走动 .06 / 表演 .04 / 社交 .02（`balance`）；动过一次至少歇 25 – 55s（`pauseSec`）；同伴在走、在表演，或刚停下 6s 内，自己不起意。访客碰它、叫它不受这几条限制；网页上出了它等着的事，只等同伴把手上的动作做完；自己犯困睡下至少睡 4 分钟，睡醒后至少 5 分钟不再犯困 |
| 仲裁 | P0 拖拽 > P1 离屏回归 / 安全让路 > P2 手势反馈、hostCue、同伴社交（< 260px 挥手啾鸣）、久别重逢 > P3 日常 |
| 亮相 | 一来就落在站长标了 `data-pawge-cue="peek"` 的台面上，又有 `gestures.peekUp`（姿态叫 `PEEK_UP_POSE`）的，先从上沿后面探出头来再站好，招呼留到站好以后；同伴等它亮完相再开口。刷新、从别的页过来的也算刚来；从屏幕边上跳进来的、睡着的、生气的、“减少动态效果”时都不做 |
| 台词与音效 | 经 `step` 输出的 `say` / `sound`（实施计划 G15），台词键见蓝图 2.5.3，15s 冷却 |

### 记忆

`serializeMemory` 只含数值与宠物种类 id（`MindMemoryV1`），`parseMemory` 遇到畸形的内驱、时间等必填数值就整份拒收并按初次见面处理；到访计数和见过的同伴里，畸形的只丢掉那一条。

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
