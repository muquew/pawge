# 任务 29.4：Studio 技能面板与文档

## 背景
技能系统第四块（契约见 ../README.md）。Studio 可视化调试技能，
文档双语同步。

## 依赖与领地
- 依赖：无（按契约与 29.3 登记的配置项写文档），与其余子任务并行；
  合并队列中排最后，rebase 后核对实际 API 再定稿。
- 领地：`apps/studio/`、`docs/GUIDE.md`、`docs/GUIDE.zh-CN.md`、
  `README.md`、`README.zh-CN.md`、`ROADMAP.md`。

## 要做的事
1. Studio 技能面板：技能列表、手动施法、目标材质选择、反应预览、
   材质推断结果查看（平台列表带材质与置信度）。
2. GUIDE 双语技能章节：配置、API、pack 技能声明、红线说明。
3. README 双语特性加技能一条；ROADMAP 技能项打勾更新。
4. 自证：Studio 截图贴 PR。

## 不许动
- 不新增测试文件；不改版本号。

## 验收标准
- build+test 通过；文档双语镜像；Studio 面板可用截图。
