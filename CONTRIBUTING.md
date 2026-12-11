# Contributing to Pawge

> **English Summary:** The full contributor guide below is written in Chinese. Key repository rules, build checks, and commit/PR conventions are summarized here for English-first contributors.

- **Architecture & Dependencies:** Keep runtime packages (`packages/puppet`, `packages/core`, `packages/cdn`) zero-dependency and strictly offline. All scripts under `tools/` use ESM `.mjs` with Node built-ins only.
- **Non-Bypassable Discipline:** Sensitive-zone protection (`cover_eyes` on password / payment / CAPTCHA), active-form yielding, modal yielding, pointer-drag yielding, and single-source versioning (`package.json` `"version"`) must never be weakened or bypassed.
- **Documentation Language:** Bilingual (`README*.md`, `docs/GUIDE*.md`); English authoritative with preserved Chinese archive (`docs/PET_PUPPET_SPEC*.md`, `docs/BRAIN_PLUGIN_SPEC*.md`); Chinese-only (`docs/BRAND.md`, `docs/RELEASING.md`, `tasks/`, PR bodies, and the full guide below); English-only (`CHANGELOG.md`, commits, PR titles). See [`docs/README.md`](./docs/README.md).
- **Pre-PR Verification:** Run `npm run i18n:check`, `npm run build`, `npm run validate`, `npm test`, and `npm run version:check` before opening a PR.
- **Commit & PR Format:**
  - **Commit message & PR title:** English Conventional Commits — `<type>(<scope>): <subject>` (subject line `<= 72` chars, lowercase type such as `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `chore`, `build`, `ci`, `revert`; include `Task: <n>` footer when tied to a task).
  - **PR body:** Chinese 4-section template (做了什么 / 超范围部分 / 怎么自证 / 已知遗留).

---

# 提交与 PR 规范

本仓库所有 commit message 的格式约定。PR 标题同此规范——squash 合并时
PR 标题就是合并提交的标题。

## 语言

提交信息一律英文。（PR 评论、任务书用中文，不受此限。）

## 格式

```
<type>(<scope>): <subject>

<body，可选>

<footer，可选>
```

- 第一行是标题，必填；与正文之间空一行。
- 标题不超过 72 个字符。

## type：这次提交的性质

| type | 用途 |
|---|---|
| `feat` | 新功能、新行为 |
| `fix` | 修 bug |
| `docs` | 只改文档 |
| `refactor` | 重构，不改变外部行为 |
| `perf` | 性能改进 |
| `test` | 测试相关 |
| `chore` | 杂务：目录规范化、版本同步、工具调整 |
| `build` | 构建脚本、打包配置 |
| `ci` | CI 与 GitHub Actions 工作流改动 |
| `revert` | 回滚某次提交，正文写明回滚哪一个、为什么 |

## scope：影响的区域

写受影响的模块，跨模块可并列（逗号分隔，不加空格）：

`puppet`、`core`、`cdn`、`pawge`、`react`、`vue`、`svelte`、`angular`、
`wordpress`、`studio`、`site`、`pets`、`tools`、`docs`、`repo`

影响面太广、说不清时可省略 scope，但优先写。

## subject：标题怎么写

- 祈使句、小写开头、结尾不加句号：`add cover-eyes pose`，不是
  `Added cover-eyes pose.`。
- 说清**改了什么**，不写过程：`fix ribbon kink on ground contact`，
  不是 `fix bug`、`update code`、`WIP`。
- 一次提交只做一件事。重构和新功能分开提交，方便审查与回滚。

## body：正文什么时候写

标题说不清时写正文，解释**为什么**改、行为有什么变化、有什么取舍，
不复述 diff。正文每行不超过 72 字符，可用 `-` 列要点。

以下情况必须写正文：

- 行为变化（用户或站长能感知到的改变）
- 破坏性变更（同时在 footer 标注 `BREAKING CHANGE: ...`）
- 回滚、临时方案、已知遗留问题

## footer：关联引用

- 关联任务：`Task: 15`（任务编号是正典）
- 合并提交在标题末尾带 PR 号：`... (#16)`
- 破坏性变更：`BREAKING CHANGE: <说明>`

## 特殊提交

- 任务书：`docs(tasks): task 15 brief: brain polish` 或
  `Task 15 brief: brain polish (diversity, sleep rhythm, ...)`，
  标题里带任务编号。
- 版本发布类：`chore(repo): release 0.2.0`，正文列主要变化。

## 不要提交

- 构建产物（`dist/` 等已 gitignore 的目录）、`node_modules/`、本地临时文件。
- 与本次提交无关的格式化大改动（会淹没真正的 diff）。
- 密钥、令牌、个人路径等敏感信息。

## 例子

好：

```
feat(core): cover eyes while a sensitive field is focused

Pet moves to a visible edge near the form and covers its eyes until
focus leaves; normal inputs only trigger yielding. Forbidden-zone
rules unchanged.

Task: 15
```

```
fix(puppet): spread ribbon outward after ground contact
```

```
chore(repo): single-source versioning for the five public packages
```

坏：

```
更新了一些东西
fix bug
feat: add stuff and fix things and update docs
WIP
```

## PR 怎么写

### 标题

与提交信息同格式、同语言（英文）：`type(scope): subject`。
squash 合并时它就是合并提交的标题，写的时候按"这行字会永久留在历史里"来写。

### 正文（中文）

按这个顺序写，缺项就写明"无"，不要省略：

1. **做了什么**：对应任务书的哪几条，逐条对账。
2. **超范围部分**：任务书外多做了什么、为什么。没有就写"无超范围"。
3. **怎么自证**：`build` / `validate` / `test` / `version:check` 结果；
   行为类改动附截图或观察数据（观察时长、访问了几个平台之类），
   不能只写"已测试通过"。
4. **已知遗留**：没做完的、绕过去的、需要后续任务跟进的。没有就写"无"。

### 审查评论（中文）

- 结论先行：能合 / 打回 / 改完再合，第一句说清。
- 每个问题标级别：**阻塞**（不改不能合）或**建议**（可合，后续再说）。
- 给证据不给感觉：文件、行号、哈希、截图、观察数据。
- 审查记录留档：独立验证了什么、结果如何、合并依据是什么。

### 回复评论

- 逐条回复，改了就说改在哪（提交或文件），不改就说理由。
- 不要只回"好的""已改"——审查者要能对着回复复查。

## 分支命名

- 任务分支：`task/NN-<slug>`，NN 是任务编号，slug 与任务书目录一致。
- 其他分支：`fix/<slug>`、`docs/<slug>`，slug 用英文小写连字符。

## 任务书格式

任务书放 `tasks/NN-<slug>/README.md`，中文，正文结构固定：

1. **背景**：为什么做这个任务，现状和证据。
2. **依赖与领地**：依赖哪些未合并任务（无依赖写"无"）；本任务可改的
   目录范围（文件领地）。领地之外的文件默认不许动。
3. **要做的事**：逐条列明，每条带验收方式。
4. **不许动**：明确的禁区（接口、文件、规则），没写的默认可动，
   写了的动了就是超范围，必须在 PR 里说明。
5. **验收标准**：可亲眼验证的条目（数字、截图、观察时长），
   不写"体验良好"这类无法对账的话。

## 并行任务协议

任务默认并行，只有真依赖才串行：

- **并行领取**：依赖已合并（或无依赖）、且文件领地与进行中任务不重叠的
  任务，可同时开工，各自一条 `task/NN-<slug>` 分支。领地重叠或依赖
  未合并的任务排队等待。
- **main 不冻结**：任务进行期间 main 可以继续合并其他 PR、推送文档与
  新任务书，不需要等 worker 完成。
- **PR 前 rebase**：提交 PR 前，worker 必须 rebase 到最新 main 并重跑
  构建与验证；过期分支靠 rebase 解决，不靠冻结 main。审查时发现分支
  基于旧 main 且 rebase 后有冲突或回滚风险的，打回重做。
- **合并队列**：多个 PR 待审时按完成顺序逐个审查、逐个合并；后合并的
  PR 在前一个合并后先 rebase 最新 main、重跑验证，再进入审查。
- 审查与最终批准不变：Muse 审查并亲自体验，li 最终批准后合并。

参考素材放同目录 `assets/`；任务书里引用的图片以 assets 里的为准，
仓库外的草稿不算数。

## 代码注释

- 注释解释**为什么**，不复述代码在做什么。
- 语言跟随所在文件现有注释，不强制中英。
- 临时方案、已知问题写清原因和后续打算，不要只留一个 `TODO`。

## 文档语言

- **双语镜像**：`README.md` / `README.zh-CN.md`、`docs/GUIDE.md` / `docs/GUIDE.zh-CN.md`。
- **英文权威 + 中文存档**：`docs/PET_PUPPET_SPEC.md`、`docs/BRAIN_PLUGIN_SPEC.md`（以英文主文档为准，对应 `.zh-CN.md` 保留原中文稿供对照）。
- **单语中文**：`docs/BRAND.md`、`docs/RELEASING.md`、`tasks/` 任务书、PR 正文与评论、本文正文。
- **单语英文**：`CHANGELOG.md`、commit 提交信息与 PR 标题。
