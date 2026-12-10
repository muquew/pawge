# 发布流程

Pawge 的发布已全自动。正常发版不需要手动操作 npm 或 GitHub Release 页面。

## 正常发版（自动化）

1. 改根目录 `package.json` 的 `version`（单一版本源），运行 `npm run version:sync`
   同步到全部 17 处目标，再运行 `npm run version:check` 确认无漂移。
2. 在 `CHANGELOG.md` 顶部按现有格式加一节：`## X.Y.Z — YYYY-MM-DD`，英文条目。
   Release 说明自动取这一节，不要改标题格式。
3. 提交并推送到 `main`。CI（`.github/workflows/ci.yml`）自动跑构建、一致性、测试、包冒烟。
4. 触发发布，二选一：
   - 推 tag `vX.Y.Z`；或
   - GitHub 网页 Actions → Release → Run workflow（`workflow_dispatch`）。
5. `.github/workflows/release.yml` 自动完成：构建 → i18n/版本/测试/包冒烟验证 →
   以 npm Trusted Publishing（OIDC，无 token）发布五个包
   （`@pawge/pawge`、`@pawge/react`、`@pawge/vue`、`@pawge/svelte`、`@pawge/angular`，
   全部 `--access public --provenance`）→ 从 CHANGELOG 对应节创建 GitHub Release `vX.Y.Z`。
6. 发布后验证：`npm view @pawge/pawge version`、其余四包同理；
   `https://unpkg.com/@pawge/pawge/dist/pawge.min.js` 应返回 200。

五个包在 npm 上已逐个绑定 Trusted Publisher（GitHub Actions，
Organization `muquew`、Repository `pawge`、Workflow `release.yml`、Allow npm publish）。
新增包时必须先在 npm 网页为该包做同样绑定（包设置 → Trusted Publisher），
否则自动化发布会被拒。绑定不可修改，只能删除重建。

## 前提与约束

- 五包版本永远锁步一致，只发同一版本号。
- 每包 `package.json` 的 `repository.url` 必须指向 `https://github.com/muquew/pawge.git`，
  Trusted Publishing 与 provenance 都依赖它。
- 工作流会先 `npm install -g npm@latest`，因为 Trusted Publishing 需要 npm ≥ 11.5.1。
- GitHub 账号只用 `muquew`。npm 账号 `muquew`（2FA 开启），组织 `pawge`。
- `.github/workflows/*.yml` 不能经 API/连接器推送（缺 workflows 权限），
  必须用 GitHub 网页 upload-replace 上传本地文件，并核对远程内容一致；
  不要用网页文本编辑器改 workflow YAML（会损坏缩进）。

## 兜底：手动发布

自动化失败时可用 Granular Access Token 手动发（token 需 Read and write、
All packages、勾 Bypass 2FA；包的 Publishing access 保持
"Require two-factor authentication or a granular access token with bypass 2fa enabled"）：

```bash
npm run build
export NODE_AUTH_TOKEN=<token>
for dir in packages/pawge packages/adapters/react packages/adapters/vue \
           packages/adapters/svelte packages/adapters/angular; do
  (cd "$dir" && npm publish --access public --ignore-scripts)
done
```

然后在 GitHub 网页 Releases → Draft a new release，建 tag `vX.Y.Z`，
标题 `Pawge X.Y.Z`，说明粘贴 CHANGELOG 对应节。

注意：npm 对新包有暂存/审核延迟，发布成功后注册表与 CDN 可能几分钟才完全生效；
无作用域名 `pawge` 被 npm 相似名规则拒绝（与 pathe/madge 太像），不要再尝试。

## 相关文件

- `.github/workflows/ci.yml` — push 到 main 触发的四组检查
- `.github/workflows/pages.yml` — 演示站部署到 GitHub Pages
- `.github/workflows/release.yml` — 本流程的自动化实现
- `CHANGELOG.md` — Release 说明的唯一来源
- `tools/version/sync.mjs` — 版本单一源同步/校验
