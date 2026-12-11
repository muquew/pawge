> 语言与权威性说明：本文档为保留的中文原版。接口字段与行为约定请以英文主文档 [BRAIN_PLUGIN_SPEC.md](./BRAIN_PLUGIN_SPEC.md) 为准。

# 自主行为大脑与外置决策插件边界规范（Brain Plugin Interface）

> 与 [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md) 的「通用表演引擎 + 纯数据宠物包」解耦思想一致，本文档定义网页行为大脑（`BehaviourBrain`）的**决策输入（Input）/ 高层意图输出（Output）**标准边界，为后续接入可选外置 AI 大脑插件预留清晰接口。当前仓库仅运行纯本地规则大脑，不包含任何 AI 模型代码或外部运行时依赖。

---

## 1. 分层与硬纪律外置边界

```text
┌────────────────────────────────────────────────────────────────┐
│                  硬性礼貌与安全纪律层（不可旁路）                  │
│  · restrictedZones（密码 / 支付 / 验证码禁区）                   │
│  · inputExclusions（普通输入避让区）                             │
│  · 表单聚焦避让与隐私捂眼（cover_eyes） / 拖拽即刻让位           │
│  · 绝不劫持滚动条（allowScroll: false）与越屏防丢失回收          │
└───────────────────────────────▲────────────────────────────────┘
                                │ 过滤并执行合规意图（applyDecisionIntent）
┌───────────────────────────────┴────────────────────────────────┐
│               行为决策器（内置规则大脑 / 可选 AI 插件）            │
│   读取 getDecisionContext()  ──▶  返回单次高层意图 DecisionIntent  │
└────────────────────────────────────────────────────────────────┘
```

- **不可旁路原则**：无论由内置规则大脑还是外置 `decisionProvider` 产出意图，都会经过 `BehaviourBrain.applyDecisionIntent(intent)` 与页面物理层的双重校验；若页面当前处于表单聚焦、敏感输入保护或用户拖拽期间，外置意图会被自动忽略，立即执行规则避让或 `cover_eyes` 隐私礼貌。
- **零外部依赖回退**：若未挂载 `decisionProvider`、插件抛出异常或返回不合规目标（如落点进入禁区或平台不可达），自动无缝回退到内置规则大脑继续漫游。

---

## 2. 标准决策输入：`BrainDecisionContext`

通过 `brain.getDecisionContext()` 导出或直接传入 `decisionProvider(context)`：

```ts
interface BrainDecisionContext {
  perception: {
    viewport: {
      vw: number;
      vh: number;
      scrollX: number;
      scrollY: number;
      minGroundX: number;
      maxGroundX: number;
      groundY: number;
    };
    platforms: Array<{
      id: string;
      kind: string;       // 'heading' | 'button' | 'image' | 'code' | 'quote' | 'card' | ...
      kindLabel: string;  // 中文类别标签
      docTop: number;
      rect: {
        left: number;
        top: number;
        right: number;
        bottom: number;
        width: number;
        height: number;
      };
      inViewport: boolean;
      climbable: boolean;
      recentVisits: number;
    }>;
    restrictedZones: Array<{
      id: string;
      kind: 'password' | 'payment' | 'captcha';
      docLeft: number;
      docTop: number;
      width: number;
      height: number;
    }>;
    inputExclusions: Array<{
      docLeft: number;
      docTop: number;
      width: number;
      height: number;
    }>;
  };

  pet: {
    mode: 'ground' | 'platform' | 'jump' | 'climb' | 'air' | 'drag';
    feetX: number;
    feetY: number;
    facing: 1 | -1;
    pose: string;
    expression: string;
    energy: number;            // 内部作息活力值 [0, 1]
    recentPlatforms: string[]; // 最近访问平台 ID 滑动窗口（最新在末尾）
    recentActions: string[];   // 最近执行的动作名滑动窗口
  };

  userActivity: {
    idleSec: number;           // 距上次用户交互（点击/滚动/按键/移动）秒数
    formActive: boolean;       // 当前是否有可编辑输入框处于聚焦态
    formSensitive: boolean;    // 聚焦控件是否命中敏感隐私区域
    sensitiveKind: 'password' | 'payment' | 'captcha' | 'input' | null;
    localHour: number;         // 当前本地小时 [0, 24)（支持测试覆盖）
  };
}
```

---

## 3. 标准行为输出：`BrainDecisionIntent`

决策器只需返回声明式高层行为意图（不直接操纵 DOM、坐标插值或物理骨骼）：

```ts
type BrainDecisionIntent =
  | {
      type: 'walk_ground';
      targetX: number;       // 期望地面落点（将自动钳制在安全可视地面且绕开禁区）
      speed?: number;        // 行走速度 [20, 75]
      expression?: string;
      reason?: string;
    }
  | {
      type: 'walk_platform';
      offsetX: number;       // 当前平台内目标偏移（自动钳制在 standMinOffset..standMaxOffset）
      speed?: number;        // 行走速度 [18, 48]
      expression?: string;
    }
  | {
      type: 'jump_platform';
      platformId: string;    // 目标平台 ID（需存在于 perception.platforms 且通过安全检查）
      preferClimb?: boolean; // 是否优先侧边攀爬上台
      reason?: string;
    }
  | {
      type: 'leave_platform';
      reason?: string;
    }
  | {
      type: 'idle_action';
      pose: string;          // 需在 pet.poseRegistry 中已注册，如 'sit' | 'groom' | 'eat' | 'read' | 'peek' | 'look_around' | 'bounce' | 'pounce' | 'wave' | 'yawn_stretch'（支持地面与平台态）
      expression?: string;
      durationSec?: number;  // 持续时长 [1.5, 7]
      reason?: string;
    };
```

> 注：`sleep` 与 `cover_eyes` 等作息/隐私姿态由内置昼夜节律与外层硬纪律层统一调度与约束，外部决策插件返回 `sleep`/`drag` 等受控姿态时会被 `applyDecisionIntent` 自动拒绝。

---

## 4. 轻量挂载示例（可选扩展方式）

```js
import { BehaviourBrain } from '@pawge/pawge';

const brain = new BehaviourBrain({
  perception,
  walker,
  pet,
  // 可选：同步返回决策意图或返回 null 交由内置规则大脑决策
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

---

## 5. 作息时钟与行为验证钩子说明

为便于复现白天与深夜节律行为而无需修改系统时钟，`BehaviourBrain` 提供轻量时间读取钩子（优先级从高到低）：
1. `brain.setLocalHourOverride(hourOrNull)`：覆盖当前小时（如 `2` 代表凌晨 02:00，`null` 恢复实时系统时间）。
2. `window.__PAWGE_LOCAL_HOUR__`：页面级调试小时覆盖值（例如设为 `23` 或 `2`）。
3. 构造函数可选参数 `getLocalHour: () => number`。
4. 默认回退至 `new Date().getHours()`。
