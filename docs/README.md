# Pawge Documentation Index

Welcome to the Pawge documentation hub. Each document's language and authoritative status are explicitly marked below so contributors and integrators know which file is the source of truth.

---

## Reader & Integrator Guides (Bilingual)

| Document | Language | Authority | Audience | Summary |
|---|---|---|---|---|
| [README.md](../README.md) | English | Mirrored | Everyone | Repository overview, live demo, 30s quickstart, features, roadmap, license summary. |
| [README.zh-CN.md](../README.zh-CN.md) | 简体中文 | Mirrored | 中文用户 | 仓库总览、在线演示、30 秒上手、现状与路线图、许可证白话说明。 |
| [GUIDE.md](./GUIDE.md) | English | Mirrored | Site owners & JS devs | `<script>` attributes, `Pawge.mount(options)`, handles, events, adapters, troubleshooting. |
| [GUIDE.zh-CN.md](./GUIDE.zh-CN.md) | 简体中文 | Mirrored | 站长与前端开发者 | `<script>` 全部属性、`Pawge.mount` 参数表、句柄/事件、框架适配与排查指南。 |

---

## Technical Specifications (English Primary + Preserved Chinese)

| Document | Language | Authority | Audience | Summary |
|---|---|---|---|---|
| [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md) | English | **Authoritative** | Pet pack authors & engine devs | 14-bone rig, 2.5D draw order, 3-layer state machine, `.petpack.json` schema, 35 built-in poses, minimal valid example. |
| [PET_PUPPET_SPEC.zh-CN.md](./PET_PUPPET_SPEC.zh-CN.md) | 简体中文 | Archived original | 中文读者参考 | 通用木偶引擎与标准宠物包规范原版中文稿（细节以英文主文档为准）。 |
| [BRAIN_PLUGIN_SPEC.md](./BRAIN_PLUGIN_SPEC.md) | English | **Authoritative** | Brain/skill authors | Non-bypassable privacy/modal discipline boundary, `BrainDecisionContext`, `BrainDecisionIntent`, clock hooks. |
| [BRAIN_PLUGIN_SPEC.zh-CN.md](./BRAIN_PLUGIN_SPEC.zh-CN.md) | 简体中文 | Archived original | 中文读者参考 | 自主行为大脑与外置决策插件边界规范原版中文稿（接口以英文主文档为准）。 |

---

## Project Conventions, Brand & Tooling (Single Language)

| Document | Language | Audience | Summary |
|---|---|---|---|
| [BRAND.md](./BRAND.md) | 简体中文 | 品牌与视觉维护者 | Logo 设计含义、四色视觉体系、资产清单与 [`tools/assets/generate.mjs`](../tools/assets/generate.mjs) 导出入口。 |
| [RELEASING.md](./RELEASING.md) | 简体中文 | 仓库维护者 / 发布者 | 自动（Trusted Publishing / OIDC）与手动发版流程、CHANGELOG 提取、部分发布恢复及验证检查。 |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | 简体中文 + English summary | Contributors | English summary at top + Chinese contributor guide covering workspace rules, parallel tasks, and commit/PR conventions. |
| [CHANGELOG.md](../CHANGELOG.md) | English | Everyone | Version release history and GitHub Release notes source of truth. |
| [tools/README.md](../tools/README.md) | 简体中文 | 仓库维护者 | `tools/` 分层架构、`.mjs` 工具目录规矩与单版本源同步（`version:check` / `version:sync`）。 |
| [apps/site/README.md](../apps/site/README.md) | 简体中文 | 站点开发者 | 官网演示与真实现场验证页（`apps/site/`）构成与 i18n 构建说明。 |
| [packages/adapters/wordpress/README.md](../packages/adapters/wordpress/README.md) | 简体中文 | WordPress 站点维护者 | 零外链 WordPress 官方薄壳插件构建与后台设置说明。 |
| [LICENSE](../LICENSE) | English | Legal / Everyone | Functional Source License, Version 1.1, Apache 2.0 Future License (`FSL-1.1-ALv2`). |
