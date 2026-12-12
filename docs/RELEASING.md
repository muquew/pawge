# 发布流程

发布全自动，正常发版不手动操作 npm 或 GitHub Release 页面。当前版本 0.1.6。

## 正常发版

1. 改根 `package.json` 的 `version`（单一版本源），跑 `npm run version:sync`
   同步全部 17 处目标，再 `npm run version:check` 确认无漂移。
2. **发布纪律**：同步更新双语 `README.md` / `README.zh-CN.md` 的特性描述
   （新行为、新渠道），并打勾/更新 `ROADMAP.md`；两项都在清单内，不事后补。
3. `CHANGELOG.md` 顶部加一节 `## X.Y.Z — YYYY-MM-DD`，英文条目。工作流按
   `## X.Y.Z —` 边界精确提取并校验非空，缺节/空节中断发版，勿改标题格式。
4. 提交推送 `main`。CI（`ci.yml`）跑五组：build（Node 20+24）、consistency
   （i18n 对称 + 版本单一源）、test、package smoke、types。
5. 触发二选一：推 tag `vX.Y.Z`（校验 `tag === v$VERSION`，须与根
   `package.json` 一致）；或 Actions → Release → Run workflow
   （`workflow_dispatch` **仅限 `main`**，其他分支跳过）。
6. `release.yml` 自动完成（`concurrency: release` 防并发，幂等可重跑）：
   构建 → 验证（`i18n:check` / `validate` / `version:check` / `test` /
   `pack-smoke.mjs`）→ npm Trusted Publishing（OIDC，无 token）发布五包
   （`@pawge/pawge`、`@pawge/react`、`@pawge/vue`、`@pawge/svelte`、
   `@pawge/angular`；逐包先 `npm view <name>@<version> version`，已存在跳过，
   否则 `--access public --ignore-scripts --provenance` 发布，**失败自动
   重试 3 次、间隔 20s**，应对 provenance 透明日志抖动）→ Release `vX.Y.Z`
   不存在时用 CHANGELOG 对应节创建，并附 WordPress zip。
7. 发布后验证：`npm view @pawge/pawge version`（其余四包同理）、
   `https://unpkg.com/@pawge/pawge/dist/pawge.min.js` 返回 200。
   **注册表传播可滞后数分钟**：查不到先等再查，确认未发布才重跑，
   不要因滞后误判失败而重复触发。

五包已逐个绑定 Trusted Publisher（Organization `muquew`、Repository `pawge`、
Workflow `release.yml`、Allow npm publish）。新增包须先在 npm 网页同样绑定
（包设置 → Trusted Publisher），否则被拒；绑定不可修改，只能删除重建。

## 前提与约束

- 五包版本永远锁步；均配 `"publishConfig": { "access": "public" }` 与
  `"repository.url": "https://github.com/muquew/pawge.git"`
  （Trusted Publishing 与 provenance 依赖此配置）。
- 工作流用 `actions/checkout@v5`、`actions/setup-node@v5` 并
  `npm install -g npm@11`（Trusted Publishing 需 npm ≥ 11.5.1；
  勿用 npm@latest，npm 12 曾两次弄坏 pack-smoke）。
- GitHub 与 npm 账号只用 `muquew`（npm 2FA 开启，组织 `pawge`）。
- `.github/workflows/*.yml` 不能经无 `workflow` 权限的 API/连接器推送：
  被拒时用具备该权限的凭证，或在 GitHub 网页 **upload-replace** 上传本地
  文件并字节级核对 blob SHA。不要用网页文本编辑器改 workflow YAML，
  会损坏缩进。

## 兜底：部分发布恢复与手动发布

npm 版本一经发布不可覆盖/同版本重传。自动化中途失败：先查原因（新包未绑
Trusted Publisher、网络抖动、CHANGELOG 缺节），修复后直接重跑同一
workflow——发布循环自动跳过已成功的包、只补未发布的，Release 已存在也
跳过，无需回滚。须改已发布包内容时禁止删包重发同版本号，升修订号
`X.Y.(Z+1)` 走正常发版。

自动化彻底不可用时用 Granular Access Token 手动发（Read and write、
All packages、勾 Bypass 2FA；包的 Publishing access 保持 "Require
two-factor authentication or a granular access token with bypass 2fa
enabled"）：

```bash
npm run build && npm run validate && npm run version:check
export NODE_AUTH_TOKEN=<redacted>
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
rm -f /tmp/.pawge-npmrc   # 立即清理，切勿提交
```

然后 GitHub 网页 Releases → Draft a new release，tag `vX.Y.Z`（与根
`package.json` 一致），标题 `Pawge X.Y.Z`，说明粘贴 CHANGELOG 对应节。

注：新包有暂存/审核延迟，注册表与 CDN 可能几分钟才生效；无作用域名
`pawge` 被 npm 相似名规则拒绝（与 pathe/madge 太像），不要再尝试。
相关文件：`.github/workflows/{ci,pages,release}.yml`、`CHANGELOG.md`
（Release 说明唯一来源）、`tools/version/sync.mjs`。
