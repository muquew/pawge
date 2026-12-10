# 任务 25：data-pawge-zone 真注册 + 类型与 spawn 修正

## 背景
GUIDE 承诺 `data-pawge-zone="payment"` 包裹非标准支付容器即可注册禁区、
触发 cover_eyes；实际只在内部已有可识别输入时参与分组，自定义组件
什么都不注册。li 决定：改实现，让它真注册（与内置密码/支付/验证码
自动识别禁区并存，手动标记是补充不是替代）。

## 依赖与领地
- 依赖：无，可与 23/24/26 并行（GUIDE 文案若需改，与任务 23 协调：
  本任务只改实现与类型，GUIDE 措辞归 23；如实现语义与 GUIDE 现文案
  不完全一致，在 PR 正文写明差异，由审查决定文案）。
- 领地：`packages/core/src/`、`packages/cdn/src/`、`packages/pawge/types/`。

## 要做的事
1. `data-pawge-zone` 元素独立注册为禁区：`payment`/`password`/`captcha`
   类触发 cover_eyes 隐私礼仪；普通类（如 `input`）触发让位。
   元素内无任何可识别输入也必须生效。焦点进入该元素（含其后代）即触发，
   离开恢复。给出可亲眼验证的演示页或现有站点验证方式。
2. 类型补齐：`platformKind` 加 `table`、`nav`；`BrainStateName` 加
   `yielding_modal`；`BehaviourBrain` 构造参数加 `decisionProvider`；
   `createPageWorld` 透传 `decisionProvider`。
3. `spawn` 对象参数：`{side, x, y, facing}` 全部生效，不再因 side 取值
   忽略 x/y/facing；或若设计上互斥，改类型与 GUIDE 对齐（二选一，
   PR 正文说明选择与理由，倾向全部生效）。
4. mount 错误语义与 GUIDE 对齐二选一：改实现（ready reject）或在 PR
   正文声明以实现为准（同步 throw / destroy 后 resolve）待文案修正。
   倾向不改已发布行为，声明以实现为准。

## 不许动
- 内置禁区识别逻辑不许削弱；occlusion 规则不变。
- 不改版本号；不新增测试文件（测试需 li 批准），用现有 verify 与
  亲眼验证。

## 验收标准
- 自定义容器（无标准输入）标 `data-pawge-zone="payment"`，焦点进入时
  宠物 cover_eyes 的截图/观察记录贴 PR；普通类让位同理。
- 类型与实现逐项对账表贴 PR；`npm run build && npm test` 通过。
