# 自主行为大脑与外置决策插件边界规范（Brain Plugin Interface）

> **语言与权威性：** 接口字段与行为约定以英文主文档 [BRAIN_PLUGIN_SPEC.md](./BRAIN_PLUGIN_SPEC.md) 为准；本文为中文版，覆盖范围与英文版一致。木偶与宠物包契约见 [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md)。

本文定义 `BehaviourBrain` 的**决策输入（Input）/ 高层意图输出（Output）**契约，使可选外置决策器（后续技能或 AI 插件）能在不旁路页面纪律的前提下接入。仓库仅运行确定性、零依赖的本地规则大脑——不含 AI 模型，无外部运行时网络调用。

## 1. 不可旁路的纪律边界

决策源（内置规则大脑或可选外置决策器）读取 `getDecisionContext()` 并返回 `BrainDecisionIntent | null`；硬纪律层经 `applyDecisionIntent` 校验并执行，强制：

- `restrictedZones`（密码 / 支付 / 验证码禁区：永不在其上站立或跳跃）
- `inputExclusions`（普通输入避让区：让开并保持外层容器清晰）
- 表单聚焦避让 + 隐私姿态（`cover_eyes`）
- 模态弹窗避让（`yielding_modal`：降低 z-index 并暂停）
- 指针拖拽即刻让位；`prefers-reduced-motion` 时安静收敛
- 绝不劫持滚动条（`allowScroll: false`）；越屏回收上限

**不可旁路：** 外置 `decisionProvider` 返回或手动传入 `brain.applyDecisionIntent(intent)` 的每个意图，都经 `BehaviourBrain` 与 `PagePerception` / `PageWalker` 双重校验。表单聚焦、敏感字段交互、模态弹窗打开（`yielding_modal`）、`prefers-reduced-motion: reduce` 或指针拖拽期间，外置意图被忽略，安全避让优先。

**确定性回退：** 未挂载 `decisionProvider`，或其抛异常、返回 `null`、目标落入禁区/避让区或平台不可达时，`BehaviourBrain` 回退内置规则引擎。

## 2. 决策输入：`BrainDecisionContext`

经 `brain.getDecisionContext()` 获取，或同步传入 `decisionProvider(context)`：

```ts
interface BrainDecisionContext {
  perception: {
    viewport: { vw: number; vh: number; scrollX: number; scrollY: number;
                minGroundX: number; maxGroundX: number; groundY: number };
    platforms: Array<{
      id: string;
      kind: 'heading' | 'button' | 'image' | 'code' | 'quote' | 'card' | string;
      kindLabel: string;  // 中文类别标签
      docTop: number;
      rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
      inViewport: boolean; climbable: boolean;
      material: string | null; materialConfidence: number | null;
      recentVisits: number;
    }>;
    restrictedZones: Array<{ id: string; kind: 'password' | 'payment' | 'captcha';
                             docLeft: number; docTop: number; width: number; height: number }>;
    inputExclusions: Array<{ docLeft: number; docTop: number; width: number; height: number }>;
  };
  pet: {
    mode: 'ground' | 'platform' | 'jump' | 'climb' | 'air' | 'drag';
    feetX: number; feetY: number; facing: 1 | -1;
    pose: string; expression: string;
    energy: number;            // 作息活力值 [0, 1]
    recentPlatforms: string[]; // 最近访问平台 ID，最新在末尾
    recentActions: string[];   // 最近动作名
  };
  skills: Array<{ id: string; element?: string; interaction: string; cooldownReady: boolean }>;
  userActivity: {
    idleSec: number;           // 距上次点击/滚动/按键/指针移动的秒数
    formActive: boolean;       // 可编辑输入框处于聚焦态
    formSensitive: boolean;    // 聚焦控件命中敏感区域
    sensitiveKind: 'password' | 'payment' | 'captcha' | 'input' | null;
    localHour: number;         // 有效本地小时 [0, 24)，支持覆盖
  };
}
```

## 3. 决策输出：`BrainDecisionIntent`

决策器只返回声明式高层意图，不直接操纵 DOM、坐标或骨骼：

```ts
type BrainDecisionIntent =
  | { type: 'walk_ground';   // targetX 钳制在 [minGroundX, maxGroundX]，并检查障碍与聚焦表单
      targetX: number; speed?: number; /* 钳制 [20, 75] */ expression?: string; reason?: string }
  | { type: 'walk_platform'; // offsetX 钳制在 [standMinOffset, standMaxOffset]
      offsetX: number; speed?: number; /* 钳制 [18, 48] */ expression?: string }
  | { type: 'jump_platform'; // platformId 须存在于 perception.platforms 且通过可达/安全检查
      platformId: string; preferClimb?: boolean; /* 可达时优先侧边攀爬 */ reason?: string }
  | { type: 'leave_platform'; reason?: string }
  | { type: 'idle_action';   // pose 为 pet.poseRegistry 中已注册的动作名，如 'sit' | 'groom' | 'eat' | 'read' | 'peek' |
                              // 'look_around' | 'bounce' | 'pounce' | 'wave' | 'yawn_stretch'
      pose: string; expression?: string; durationSec?: number; /* 钳制 [1.5, 7] */ reason?: string }
  | { type: 'cast_skill';   // skillId 取自 context.skills（省略 = 情境挑选）；
      skillId?: string;     // platformId 取自 context.perception.platforms（省略 = 情境挑选）
      platformId?: string; reason?: string };
```

> 受控姿态（`sleep`、`drag`、`cover_eyes`）只由昼夜节律、指针拖拽处理与隐私纪律层调度；意图直接调用会被 `applyDecisionIntent` 拒绝。
>
> `cast_skill` 走与自主施法相同的护栏：技能冷却、意图施法至少间隔 30 秒、按 `skillFrequency` 配置的每小时上限，以及全部安全让位（表单/隐私聚焦、弹窗、睡眠、拖拽；自主路径的减少动态效果）——意图永不能对禁区、视口外、被悬停或聚焦的目标施法，也不能绕过 `skills: false` 或 `skillEffects` 配置。

## 4. 自定义 `decisionProvider` 示例

直接组装核心运行时（`@pawge/pawge` 导出、`createPageWorld` / `BehaviourBrain`）时挂载同步 `decisionProvider`：

```js
import { BehaviourBrain } from '@pawge/pawge';

const brain = new BehaviourBrain({
  perception, walker, pet,
  // 返回意图，或返回 null 交由内置规则大脑决策。
  decisionProvider(ctx) {
    if (ctx.userActivity.formActive || ctx.userActivity.idleSec > 120) return null;
    const unvisitedHeading = ctx.perception.platforms.find(
      (p) => p.inViewport && p.kind === 'heading' && p.recentVisits === 0
    );
    if (unvisitedHeading && ctx.pet.mode === 'ground') {
      return { type: 'jump_platform', platformId: unvisitedHeading.id, reason: '浏览未去过的标题' };
    }
    return null;
  },
});
```

## 5. 昼夜节律与时钟覆盖钩子

- **白天（`06:00–23:00`）：** 保持清醒漫游；仅在长时间无交互后允许短暂小憩（`8–12s`；`DAYTIME_IDLE_FOR_NAP_SEC = 480`，8 分钟）。
- **夜晚（`23:00–06:00`）：** 活力消耗更快，睡眠周期更长（`24–38s`）。
- **越屏看门狗：** 视口上方/下方的探索有上限（`OFFSCREEN_WATCHDOG_SEC = 3.0s`），超时回到视口内。

小时解析优先级（由高到低），便于不改系统时钟复现昼夜行为：

1. `brain.setLocalHourOverride(hourOrNull)`——实例覆盖，`[0, 24)`（`2` 代表 `02:00`；`null` 恢复正常解析）。
2. `window.__PAWGE_LOCAL_HOUR__`——页面级数值覆盖（自动检查、Studio 开关）。
3. 构造函数回调 `getLocalHour()`——自定义时钟。
4. `new Date().getHours()`——系统本地小时。
