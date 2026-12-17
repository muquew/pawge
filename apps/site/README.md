# Pawge 官方站点（`apps/site`）

蓝图 9.5：Pawge 的第一个真实宿主。纯静态、中英双语、严格 CSP 与 Trusted Types、零第三方脚本、禁用 JS 时文档完整可读。

```sh
pnpm --filter @pawge/site dev      # 本地开发
pnpm --filter @pawge/site build    # 输出 dist/（含 /downloads/ 下的扩展构建包）
pnpm --filter @pawge/site e2e      # 构建后跑 Playwright 验收（axe、CSP、无 JS、Lighthouse 等）
```

- 页面在 `src/pages/[lang]/`，长文在 `src/content/<lang>/*.md`，配置参考的数据在 `src/data/reference.ts`（单测对账契约源码）。
- 不得加入内联脚本或 `style` 属性：站点 CSP 不允许，端到端测试会因违规失败。
- `e2e/server.mjs` 以响应头下发与页面 `<meta>` 相同的 CSP，并加上 `require-trusted-types-for 'script'`。
