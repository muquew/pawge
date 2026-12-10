# 任务 24：发布工作流加固

## 背景
2026-12-11 大审核：release 工作流骨架正确，但首次真实触发前有四个会让
发版失败/发错的缺陷（C2–C5）。

## 依赖与领地
- 依赖：无，可与 23/25/26 并行。
- 领地：`.github/workflows/release.yml`、`.github/workflows/ci.yml`、
  `.github/workflows/pages.yml`、`docs/RELEASING.md`、五包 `package.json`
  的 `publishConfig` 字段。

## 要做的事
1. **可重跑**：发布循环每包先 `npm view <name>@<version> version`，
   已存在则跳过并打印；加 `concurrency: {group: release, cancel-in-progress: false}`。
2. **tag/版本一致**：tag 触发时断言 `GITHUB_REF_NAME == v$VERSION`
   （VERSION 取根 package.json），不符直接失败；`workflow_dispatch`
   限定 main（job 级 `if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'`）。
3. **CHANGELOG 提取**：标题精确匹配（`## X.Y.Z —` 边界，点号转义，
   不得前缀碰撞 0.1.1/0.1.10）；提取为空则 `exit 1`，不建空说明 Release。
   用 0.1.1 与 0.1.10 双节样本自测并贴证据。
4. **RELEASING 兜底认证**：手动发布命令补 `.npmrc` 行
   `//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}` 的创建说明；
   补部分发布恢复办法、tag/版本一致要求、dispatch 仅 main。
5. Verify 步加 `npm run validate`；actions 统一 v5（checkout/setup-node）；
   ci.yml 加最小 `permissions: contents: read`；pages.yml
   `cancel-in-progress: false`。
6. 五包 package.json 加 `publishConfig: {access: public}`。

## 不许动
- 不改 Trusted Publishing 方式、不引入 token Secret。
- 不改版本号。

## 验收标准
- 三个 workflow YAML 合法；awk 提取双节样本与缺失节样本行为贴 PR。
- 发布循环跳过逻辑用已发布 0.1.0 做 dry 模拟（只跑 view 判断，不真发）。
- RELEASING.md 与改后工作流逐条一致。
