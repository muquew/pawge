# 任务 26：文档 EDGE 批量清理

## 背景
2026-12-11 大审核 EDGE 项：文档陈旧/自相矛盾/断链，不挡功能但伤可信度。

## 依赖与领地
- 依赖：无，可与 23/24/25 并行。领地与 23 不重叠（GUIDE/BRAIN/tools
  README 归 23，不要碰）。
- 领地：`docs/BRAND.md`、`docs/README.md`、`CONTRIBUTING.md`、
  `apps/site/README.md`、`CHANGELOG.md`（仅 Studio 路径表述）、
  `docs/PET_PUPPET_SPEC.md`。

## 要做的事
1. `docs/BRAND.md:50-53` 四个不存在的 PNG 资产：补齐资产或删行并改
   表述；og:image 说法与站点实际对齐（站点无 og:image 就删说法，
   或给站点加 og:image——二选一说明理由；加 og:image 需动 apps/site，
   超领地则只删说法并在 PR 标注）。
2. `CONTRIBUTING.md`：语言节与英文摘要统一（规格英文为主+中文存档；
   GUIDE 双语、BRAND/RELEASING 中文、CHANGELOG 英文补进清单）；
   PR 模板摘要与中文正文统一为一套；type 表补 `ci`。
   注意：并行任务协议一节刚加入，不要动它。
3. `docs/README.md` 索引补 RELEASING.md；删「verified facts」不实表述。
4. `apps/site/README.md:73` 删已移除的调试按钮描述。
5. `CHANGELOG.md` Studio 路径改 `/apps/studio/` 精确表述（历史节只改
   这一处事实错误）。
6. `docs/PET_PUPPET_SPEC.md:26-27` shadow 骨说明与渲染器实际对齐
   （不绘制地面阴影就写明仅 pose 参数）。

## 不许动
- 不改版本号、不改代码、不碰任务 23 领地文件。

## 验收标准
- 每处改动 PR 正文逐条对账；全仓相对链接复查零断链（贴脚本或结果）。
