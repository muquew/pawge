# 发布流程

Pawge 的发布已全自动。正常发版不需要手动操作 npm 或 GitHub Release 页面。

## 正常发版（自动化）

1. 改根目录 `package.json` 的 `version`（单一版本源），运行 `npm run version:sync`
   同步到全部 17 处目标，再运行 `npm run version:check` 确认无漂移。
2. 同步更新 `README.md` 与 `README.zh-CN.md` 的特性描述（新行为、新渠道），双语镜像。
3. 在 `CHANGELOG.md` 顶部按现有格式加一节：`## X.Y.Z — YYYY-MM-DD`，英文条目。
   Release 工作流会精确按 `## X.Y.Z —` 边界提取这一节并校验非空，节缺失或为空会直接中断发版，不要改标题格式。
4. 提交并推送到 `main`。CI（`.github/workflows/ci.yml`）自动跑构建、一致性、测试、包冒烟。
5. 触发发布，二选一：
   - 推 tag `vX.Y.Z`（工作流会校验 `tag === v$VERSION`，必须与根 `package.json` 完全一致）；或
   - GitHub 网页 Actions → Release → Run workflow（`workflow_dispatch` **仅限在 `main` 分支触发**，其他分支会被 job 条件跳过）。
6. `.github/workflows/release.yml` 自动完成（自带 `concurrency: release` 排队防并发且幂等可重跑）：
   - 构建 → 验证（`i18n:check` / `validate` / `version:check` / `test` / `pack-smoke.mjs`）→
   - 以 npm Trusted Publishing（OIDC，无 token）发布五个包
     （`@pawge/pawge`、`@pawge/react`、`@pawge/vue`、`@pawge/svelte`、`@pawge/angular`，
     逐包先查 `npm view <name>@<version> version`，已存在则跳过，未发布则以 `--access public --ignore-scripts --provenance` 发布）→
   - 若 GitHub Release `vX.Y.Z` 尚未存在，则用 `CHANGELOG.md` 对应节创建 Release。
7. 发布后验证：`npm view @pawge/pawge version`、其余四包同理；
   `https://unpkg.com/@pawge/pawge/dist/pawge.min.js` 应返回 200。

五个包在 npm 上已逐个绑定 Trusted Publisher（GitHub Actions，
Organization `muquew`、Repository `pawge`、Workflow `release.yml`、Allow npm publish）。
新增包时必须先在 npm 网页为该包做同样绑定（包设置 → Trusted Publisher），
否则自动化发布会被拒。绑定不可修改，只能删除重建。

## 前提与约束

- 五包版本永远锁步一致，只发同一版本号。
- 五包 `package.json` 均配置 `"publishConfig": { "access": "public" }` 与 `"repository.url": "https://github.com/muquew/pawge.git"`，Trusted Publishing 与 provenance 均依赖此配置。
- 工作流使用 `actions/checkout@v5`、`actions/setup-node@v5` 并先 `npm install -g npm@11`，因为 Trusted Publishing 需要 npm ≥ 11.5.1。
- GitHub 账号只用 `muquew`。npm 账号 `muquew`（2FA 开启），组织 `pawge`。
- `.github/workflows/*.yml` 不能经无 `workflow` 权限的 API/连接器推送，
  若遇拒绝推送须通过具备 `workflow` 权限的凭证或在 GitHub 网页 upload-replace 上传本地文件并核对一致；
  不要用网页文本编辑器改 workflow YAML（会损坏缩进）。

## 兜底：部分发布恢复与手动发布

### 部分发布恢复

npm 版本一经发布不可覆盖或同版本重传。若自动化流程在发布第 2~5 个包或创建 Release 时中途失败：

1. 先查失败原因（如新包未绑 Trusted Publisher、网络抖动、CHANGELOG 缺节）；修复后再重跑同一 workflow。
2. `release.yml` 支持直接重跑（Re-run）：发布循环会通过 `npm view <name>@<version> version` 自动跳过已成功的包，只补发未发布的包；Release 若已存在也会跳过，无需手动回滚。
3. 若确实需要修改已发布包的源码内容，禁止删包重发同版本号，应按单一源升修订号（如 `X.Y.(Z+1)`）重新走正常发版。

### 手动发布

自动化彻底不可用时，可用 Granular Access Token 手动发（token 需 Read and write、
All packages、勾 Bypass 2FA；包的 Publishing access 保持
"Require two-factor authentication or a granular access token with bypass 2fa enabled"）：

```bash
npm run build
npm run validate
npm run version:check
export NODE_AUTH_TOKEN=<token>

# 创建临时认证配置（发布完毕立即清理，切勿提交到仓库）
printf '//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}\n' > /tmp/.pawge-npmrc

for dir in packages/pawge packages/adapters/react packages/adapters/vue \
           packages/adapters/svelte packages/adapters/angular; do
  PKG_NAME=$(node -p "require('./' + process.argv[1] + '/package.json').name" "$dir")
  PKG_VER=$(node -p "require('./' + process.argv[1] + '/package.json').version" "$dir")
  if [ "$(npm --userconfig /tmp/.pawge-npmrc view "${PKG_NAME}@${PKG_VER}" version 2>/dev/null || true)" = "$PKG_VER" ]; then
    echo "Skipping ${PKG_NAME}@${PKG_VER} (already published)"
  else
    (cd "$dir" && npm --userconfig /tmp/.pawge-npmrc publish --access public --ignore-scripts)
  fi
done

rm -f /tmp/.pawge-npmrc
```

然后在 GitHub 网页 Releases → Draft a new release，建 tag `vX.Y.Z`（必须与根 `package.json` 一致），
标题 `Pawge X.Y.Z`，说明粘贴 `CHANGELOG.md` 对应 `## X.Y.Z —` 节正文。

注意：npm 对新包有暂存/审核延迟，发布成功后注册表与 CDN 可能几分钟才完全生效；
无作用域名 `pawge` 被 npm 相似名规则拒绝（与 pathe/madge 太像），不要再尝试。

## 相关文件

- `.github/workflows/ci.yml` — push 到 main 触发的四组检查
- `.github/workflows/pages.yml` — 演示站部署到 GitHub Pages
- `.github/workflows/release.yml` — 本流程的自动化实现
- `CHANGELOG.md` — Release 说明的唯一来源
- `tools/version/sync.mjs` — 版本单一源同步/校验
