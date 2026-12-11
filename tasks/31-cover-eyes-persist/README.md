# 任务 31：cover_eyes 持续性修复

## 背景
2026-12-11 fresh-eyes 实测演示站：密码框聚焦后 1s 进入
cover_eyes，但 2–3.5s 掉回 stand（睁眼站立），4s 才重新捂眼，
全程密码框保持聚焦。隐私礼仪是招牌行为，捂眼中途松开是 CORE。
疑似 yielding_form 状态与 idle pose 仲裁冲突（pose 被 idle
动作抢占而状态未退出）。

## 依赖与领地
- 依赖：无，可与任务 29/30 并行；与 29.3 同动 brain.js 时
  合并队列 rebase 处理。
- 领地：`packages/core/src/brain.js`、`packages/core/src/walker.js`
  （pose 仲裁相关）。

## 要做的事
1. 复现并定位：敏感字段聚焦期间 pose 掉落的仲裁路径。
2. 修复：敏感聚焦持续期间 cover_eyes 不得被任何 idle/自主
   动作抢占；blur 或切换到普通字段后正常恢复。举一反三：
   同类持续状态（yielding_modal 退避、sleeping）一并审计
   pose 抢占路径，有同类问题一并修。
3. 顺带评估：捂眼位置贴视口底边被裁切（地面 y≈944/960）——
   让位目标位置上移至完整可见，如属同一机制一并修，否则
   PR 正文说明。
4. 自证：密码聚焦 10s 采样 pose 全程 cover_eyes；blur 恢复；
   普通输入让位不捂眼。证据贴 PR。

## 不许动
- 不新增测试文件；不改版本号；隐私规则本身不变。

## 验收标准
- build+test 通过；采样证据无掉落。
