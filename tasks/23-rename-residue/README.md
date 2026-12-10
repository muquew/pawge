# 任务 23：改名残留清理（Svelte 已发布包损坏）

## 背景
主包改名 `@pawge/pawge` 时漏了 `.svelte` 扩展名等处。已发布的
`@pawge/svelte@0.1.0` 源码入口 import 不存在的 `pawge`，Svelte 用户构建失败。
2026-12-11 大审核确认以下残留为全仓仅有（tasks/ 历史任务书除外，不要改）。

## 依赖与领地
- 依赖：无，可与 24/25/26 并行。
- 领地：`packages/adapters/`、`packages/pawge/README.md`、`docs/GUIDE.md`、
  `docs/GUIDE.zh-CN.md`、`docs/BRAIN_PLUGIN_SPEC.md`、`docs/BRAIN_PLUGIN_SPEC.zh-CN.md`、
  `tools/README.md`。

## 要做的事
1. `packages/adapters/svelte/src/PawgePet.svelte:3`：`from 'pawge'` → `from '@pawge/pawge'`。
2. `packages/adapters/{react,vue,svelte,angular}/README.md:3` 链接
   `npmjs.com/package/pawge` → `npmjs.com/package/@pawge/pawge`。
3. `docs/GUIDE.md` 与 `GUIDE.zh-CN.md` 导出表（约 :148,152,155）裸名
   `pawge`、`pawge/dist/pawge.min.js` → `@pawge/pawge` 对应写法；
   :93、:141「Pawge / pawge」含糊表述改为只指全局 `window.Pawge`。
4. `docs/BRAIN_PLUGIN_SPEC.zh-CN.md:149` `from '@pawge/core'` → `from '@pawge/pawge'`；
   英文版 :150 裸名 `pawge` exports 改 `@pawge/pawge`。
5. `packages/pawge/README.md:1` 标题 `# pawge` → `# @pawge/pawge`。
6. `tools/README.md`：核心包裸名、`peerDependencies.pawge` 键名改现行名；
   子目录数 5→7（assets/、ci/），目录树补 `build/i18n.mjs`、`lib/i18n.mjs`；
   同步清单补 `packages/i18n`（17 处构成写对）。
7. 全仓 grep 复查：除 tasks/、历史 CHANGELOG、品牌名 Pawge 本身外，
   不得再有指代包名的裸 `pawge`（import/链接/安装命令）。

## 不许动
- 不改版本号（0.1.1 由发布流程统一升）。
- 不改任何运行时代码逻辑（第 1 条 import 改名除外）。

## 验收标准
- 上述每处改前改后在 PR 正文逐条对账。
- `npm run build && npm test` 通过；svelte 包 `npm pack --dry-run` 清单含 src 且
  PawgePet.svelte 内为 `@pawge/pawge`。
- grep 证据贴 PR。
