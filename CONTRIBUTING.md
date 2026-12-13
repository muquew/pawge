# Contributing to Pawge

> **English summary:** The full guide below is in Chinese. Essentials:
> runtime packages (`packages/puppet`, `packages/core`, `packages/cdn`)
> stay zero-dependency and offline; `tools/` scripts are ESM `.mjs`,
> Node built-ins only. Never weaken sensitive-zone protection
> (`cover_eyes` on password/payment/CAPTCHA), form/modal/drag yielding,
> or single-source versioning (root `package.json` `"version"`).
> Before a PR run `npm run i18n:check`, `npm run build`,
> `npm run validate`, `npm test`, `npm run version:check`.
> Commits and PR titles: English Conventional Commits,
> `<type>(<scope>): <subject>` (≤72 chars; `Task: <n>` footer when
> tied to a task). PR bodies: Chinese, 4 sections
> （做了什么 / 超范围部分 / 怎么自证 / 已知遗留）. Language map:
> [`docs/README.md`](./docs/README.md).

---

# 提交与 PR 规范

所有 commit message 与 PR 标题同此规范——squash 合并时 PR 标题就是
合并提交的标题，按"这行字会永久留在历史里"来写。一律英文；
PR 评论、任务书用中文，不受此限。

## 格式

```
<type>(<scope>): <subject>

<body，可选，每行 ≤72 字符>

<footer，可选>
```

- type（小写）：`feat` 新功能 / `fix` 修 bug / `docs` 只改文档 /
  `refactor` 不改外部行为 / `perf` 性能 / `test` 测试 /
  `chore` 杂务 / `build` 构建打包 / `ci` 工作流 /
  `revert` 回滚（正文写明回滚哪一个、为什么）。
- scope：受影响模块，跨模块逗号并列不加空格。常用：`puppet`、
  `core`、`cdn`、`pawge`、`react`、`vue`、`svelte`、`angular`、
  `wordpress`、`studio`、`site`、`pets`、`tools`、`docs`、`repo`；
  文档子域可用 `tasks`、`roadmap` 等。说不清可省略，但优先写。
- subject：祈使句、小写开头、结尾无句号；说清改了什么，不写过程
  （`fix ribbon kink on ground contact`，不是 `fix bug` / `WIP`）。
  一次提交只做一件事，重构与新功能分开。
- body：标题说不清时写**为什么**改、行为变化、取舍，不复述 diff。
  行为变化、破坏性变更、回滚、临时方案、已知遗留必须写正文。
- footer：`Task: 15`（任务编号是正典）；合并提交标题末尾带 `(#16)`；
  破坏性变更标 `BREAKING CHANGE: <说明>`。
- 特殊提交：任务书 `docs(tasks): task 15 brief: brain polish`
  （标题带任务编号）；发版 `release: 0.2.0`，正文列主要变化。

不要提交：构建产物（`dist/` 等 gitignore 目录）、`node_modules/`、
本地临时文件、无关的格式化大改动、密钥/令牌/个人路径。

例子：

```
feat(core): cover eyes while a sensitive field is focused

Pet moves to a visible edge near the form and covers its eyes until
focus leaves; normal inputs only trigger yielding.

Task: 15
```

坏：`更新了一些东西`、`fix bug`、`feat: add stuff and fix things`、`WIP`。

## PR 正文（中文）

按序写，缺项写明"无"，不要省略：

1. **做了什么**：对应任务书哪几条，逐条对账。
2. **超范围部分**：任务书外多做了什么、为什么；没有写"无超范围"。
3. **怎么自证**：`build` / `validate` / `test` / `version:check`
   结果；行为类改动附截图或观察数据（时长、平台数），
   不能只写"已测试通过"。
4. **已知遗留**：没做完、绕过去、需后续跟进的；没有写"无"。

审查评论（中文）：结论先行（能合 / 打回 / 改完再合）；每个问题标
**阻塞**或**建议**；给证据（文件、行号、哈希、截图、观察数据）
不给感觉；留档独立验证了什么、合并依据是什么。
回复逐条对应，改了说改在哪，不改说理由，不要只回"好的""已改"。

## 分支与任务书

- 任务分支 `task/NN-<slug>`（slug 与任务书目录一致）；
  其他 `fix/<slug>`、`docs/<slug>`，英文小写连字符。
- 任务书放 `tasks/NN-<slug>/README.md`，中文，结构固定：
  1. **背景**：为什么做、现状与证据。
  2. **依赖与领地**：依赖的未合并任务（无写"无"）；可改目录范围，
     领地外默认不许动。
  3. **要做的事**：逐条列明，每条带验收方式。
  4. **不许动**：明确禁区；动了就是超范围，须在 PR 说明。
  5. **验收标准**：可亲眼验证的条目（数字、截图、观察时长），
     不写"体验良好"。
- 参考素材放同目录 `assets/`，以 assets 里的为准，仓库外草稿不算数。

## 并行任务协议

任务默认并行，只有真依赖才串行：

- **并行领取**：依赖已合并（或无依赖）且文件领地与进行中任务不重叠的
  任务可同时开工，各自一条 `task/NN-<slug>` 分支；领地重叠或依赖
  未合并的排队等待。
- **main 不冻结**：任务进行期间 main 可继续合并其他 PR、推送文档与
  新任务书。
- **PR 前 rebase**：worker 必须 rebase 到最新 main 并重跑构建与验证；
  分支基于旧 main 且 rebase 后有冲突或回滚风险的，打回重做。
- **合并队列**：多个 PR 按完成顺序逐个审查、逐个合并；后合并的在
  前一个合并后先 rebase 最新 main、重跑验证，再进入审查。
- 审查与最终批准不变：Muse 审查并亲自体验，li 最终批准后合并。

## PR 预览与视觉验收

- 每个同仓库 PR 自动部署预览到
  `https://muquew.github.io/pawge/pr-preview/pr-<号>/`（机器人评论贴链接，
  PR 关闭自动清理）；fork PR 无预览。
- **涉及视觉/行为的 PR，li 看过预览点头后才合并**，不凭描述与测试结果合并。
- Muse 审查时附关键画面截图/GIF，与预览链接一起给 li。

## 代码注释与文档语言

- 注释解释**为什么**，不复述代码；语言跟随所在文件。
  临时方案/已知问题写清原因与后续打算，不要只留 `TODO`。
- **双语镜像**：`README.md` / `README.zh-CN.md`、
  `docs/GUIDE.md` / `docs/GUIDE.zh-CN.md`。
- **英文权威 + 中文存档**：`docs/PET_PUPPET_SPEC.md`、
  `docs/BRAIN_PLUGIN_SPEC.md`（`.zh-CN.md` 为原中文稿对照）。
- **单语中文**：`docs/BRAND.md`、`docs/RELEASING.md`、`tasks/`、
  PR 正文与评论、本文正文。**单语英文**：`CHANGELOG.md`、commit 与 PR 标题。

## 许可证

Pawge 以 [Apache-2.0](./LICENSE) 开源。提交贡献即同意其按相同许可分发（inbound = outbound）。Pawge 名称与 logo 不在授权范围内，fork 不能冒充官方 Pawge。
