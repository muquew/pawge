# Pawge 路线图

做完一项打一个勾。顺序与取舍由 li 决定；细节设计先商量再写。

## 产品本体

- [x] 真实体验打磨第一轮（0.1.2：访问多样性、慢滚回归、存在感、点击/快滚反馈）；持续访客体验迭代
- [ ] 第二只宠物：验证外观解耦与 petpack 流程通用性
- [ ] 技能系统：宠物与页面元素互动的技能
- [ ] AI 大脑插件（接口已定义，见 docs/BRAIN_PLUGIN_SPEC.md）
- [ ] 创作侧 AI 生成插件：工坊内置生成 + BYO-AI 规格
- [ ] 摄影级 ML 抠图插件
- [x] petpack formatVersion 字段（=1，校验器强制）

## 创意工坊（step 6）

- [ ] 工坊页面：画廊 + 编辑器（GitHub Pages /workshop/）
- [ ] 宠物生产流程定义：图片集 → petpack 流水线
- [ ] 创作者提交流程（PR 制）与审核标准
- [ ] AI 生成规格发布（状态/构图/命名/提示词模板）
- [ ] 站长宠物管理页

## 分发渠道

- [ ] 浏览器扩展（Manifest V3 单代码库；Chrome 上架 $5，li 暂缓）
- [x] WordPress 插件手动分发（zip 挂 GitHub Release；FSL 非 GPL 兼容，不上 wordpress.org）
- [ ] 包体积优化（任务 30 已发，gzip 66KB → 目标 ≤50KB）

## 站点与文档

- [ ] GUIDE 精简（技能章节并入后统一做，避免改两遍）
- [x] 类型检查进 CI（.d.ts tsc --noEmit）

## 运营

- [ ] 推广：Show HN / Product Hunt / 社区
- [x] 全天 soak（2026-12-11 启动，四路采样；抓出离屏回归、攀爬卡死、离屏硬期限三缺陷并修复，2026-12-12 li 叫停）

## 已完成

- [x] 核心引擎：感知 + 物理 + 行为大脑（昼夜节律、隐私礼仪、可见让位）
- [x] 书签纸灵宠物（31 动作、11 表情）
- [x] 五个 npm 包发布（@pawge/pawge + react/vue/svelte/angular）
- [x] 演示站 + Studio 上线 GitHub Pages
- [x] CI 四组检查；Release 全自动（Trusted Publishing）
- [x] 并行任务协议
