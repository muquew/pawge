# Pawge 路线图

做完一项打一个勾。顺序与取舍由 li 决定；细节设计先商量再写。
当前版本 **0.1.7**（2026-12-13）。

## 产品本体

- [x] 技能系统（任务 29）：材质推断 + 属性×材质反应 + 五阶段施法 + 书签六技能
- [ ] 包体积优化（任务 30 已排队，gzip 66KB → 目标 ≤50KB）
- [x] 第二只宠物：像素变色龙（`pets/chameleon/`，像素渲染器与 SVG 木偶并列，`mount({ pet: 'chameleon' })`）
- [ ] AI 大脑插件（接口已定义，见 docs/BRAIN_PLUGIN_SPEC.md；暂缓）
- [ ] 创作侧 AI 生成插件：工坊内置生成 + BYO-AI 规格（插件形态）
- [ ] 摄影级 ML 抠图插件

## 创意工坊（step 6，暂缓）

- [ ] 工坊页面：画廊 + 编辑器（GitHub Pages /workshop/）
- [ ] 宠物生产流程定义：图片集 → petpack 流水线
- [ ] 创作者提交流程（PR 制）与审核标准
- [ ] AI 生成规格发布（状态/构图/命名/提示词模板）
- [ ] 站长宠物管理页

## 分发渠道

- [ ] 浏览器扩展（Manifest V3 单代码库；Chrome 上架 $5，li 暂缓）

## 站点与文档

- [x] GUIDE 精简（2026-12-12 与全仓文档精简一并进行）
- [ ] 推广：Show HN / Product Hunt / 社区（暂缓）

## 已完成

- [x] 核心引擎：感知 + 物理 + 行为大脑（昼夜节律、隐私礼仪、可见让位）
- [x] 书签纸灵宠物（31 动作、11 表情）；petpack formatVersion=1
- [x] 五个 npm 包发布（@pawge/pawge + react/vue/svelte/angular），
  现 0.1.7；WordPress zip 挂 GitHub Release（不上 wordpress.org）
- [x] 演示站上线 GitHub Pages（单页文章：双宠同住，点宠技能盘含技能/动作/表情，透视/昼夜）
- [x] CI 五组检查（含类型检查）；Release 全自动（Trusted Publishing）
- [x] 并行任务协议
- [x] 真实体验打磨第一轮（0.1.2）；全天 soak（2026-12-11 启动，
  抓出并修复离屏回归、攀爬卡死、离屏硬期限三缺陷，12-12 li 叫停）
