# Pawge 官方站点（`apps/site`）

蓝图 9.5：Pawge 的第一个真实宿主。纯静态、中英双语、严格 CSP 与 Trusted Types、零第三方脚本、禁用 JS 时文档完整可读。

```sh
pnpm --filter @pawge/site dev      # 本地开发
pnpm --filter @pawge/site build    # 输出 dist/（含 /downloads/ 下的扩展构建包）
pnpm --filter @pawge/site e2e      # 构建后跑 Playwright 验收（axe、CSP、无 JS、Lighthouse 等）
```

- 每页给谁看、只做哪一件事，见 [`docs/SITE_DESIGN.md`](../../docs/SITE_DESIGN.md)，改版面前先看。
- 页面在 `src/pages/[lang]/`；`src/content/<lang>/` 里是宠物创作（`create.md`）和配置参考的后半部分（`integration.md`）；接口表的数据在 `src/data/reference.ts`（单测对账契约源码）。
- 不得加入内联脚本或 `style` 属性：站点 CSP 不允许，端到端测试会因违规失败。
- `e2e/server.mjs` 以响应头下发与页面 `<meta>` 相同的 CSP，并加上 `require-trusted-types-for 'script'`。
- 部署在子路径时用 `PAWGE_SITE_BASE=/pawge/next/ pnpm --filter @pawge/site build`：源码里照常写根路径（`/zh/`、`/images/…`），构建后统一加前缀。`.github/workflows/preview.yml` 用它把 next 部署到 gh-pages 的 `next/`，把 PR 预览部署到 `pr-preview/pr-<编号>/`。
