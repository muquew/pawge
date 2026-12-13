# 任务 29.4：Studio 技能面板与文档

总规则与契约见 ../README.md。

## 依赖与领地
- 依赖：材质推断查看面板依赖 29.1 的 inferMaterial；技能
  面板与文档依赖 29.3 的配置/API 定稿。合并队列排最后，
  rebase 后以真实 API 定稿文档。
- 领地：`apps/studio/`、`locales/{en,zh-CN}/studio.json`、`docs/GUIDE.md`、`docs/GUIDE.zh-CN.md`、
  `README.md`、`README.zh-CN.md`、`ROADMAP.md`。

## 要做的事
1. Studio 技能面板：技能列表、手动施法、目标材质选择、反应
   预览、平台材质推断查看（材质+置信度，调 29.1 接口）。
   cast 三段在动作面板的分组归本任务决定（29.3 不动
   Studio）：参照 bounce/pounce，主体 cast 进活气预览、
   cast_enter/cast_exit 进 INTERNAL_TRANSITION_KEYS，
   保持现有分区不变。
2. GUIDE 双语技能章节：施法机制、配置（含 skillEffects
   'visual'/'off' opt-out 说明）、API、pack 技能声明、
   本体层红线与降级说明、通用技能池与 cast pose。
3. README 双语特性加技能一条；ROADMAP 技能项更新。
4. 自证：Studio 截图贴 PR；报告本 PR dist gzip 增量
   （如有）。

## 不许动
- 不新增测试；不改版本号。

## 验收标准
- build+test 通过；文档双语镜像；Studio 面板可用。
