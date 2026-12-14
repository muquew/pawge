# Pawge Documentation Index

Language and authority are marked per document; **Authoritative** files are the source of truth where editions differ.

## Reader & Integrator Guides (Bilingual, Mirrored)

| Document | Summary |
|---|---|
| [README.md](../README.md) / [README.zh-CN.md](../README.zh-CN.md) | Repository overview, live demo, quickstart, features, roadmap, license. |
| [GUIDE.md](./GUIDE.md) / [GUIDE.zh-CN.md](./GUIDE.zh-CN.md) | `<script>` attributes, `Pawge.mount(options)`, handles, events, adapters, troubleshooting. |

## Technical Specifications (English Authoritative, Chinese Edition)

| Document | Summary |
|---|---|
| [PET_PACK_SPEC.md](./PET_PACK_SPEC.md) / [PET_PACK_SPEC.zh-CN.md](./PET_PACK_SPEC.zh-CN.md) | **v2 (replacing v1):** generic 2D skeletal runtime — pack-defined bones, slots, skinned paths, keyframe tracks, IK, physics chains, behaviour contract. |
| [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md) / [PET_PUPPET_SPEC.zh-CN.md](./PET_PUPPET_SPEC.zh-CN.md) | v1 (being retired): 14-bone rig, 2.5D draw order, 3-layer state machine, `.petpack.json` schema, 35 built-in poses. |
| [BRAIN_PLUGIN_SPEC.md](./BRAIN_PLUGIN_SPEC.md) / [BRAIN_PLUGIN_SPEC.zh-CN.md](./BRAIN_PLUGIN_SPEC.zh-CN.md) | Non-bypassable privacy/modal discipline boundary, `BrainDecisionContext`, `BrainDecisionIntent`, clock hooks. |

## Project Conventions, Brand & Tooling (Single Language)

| Document | Language | Summary |
|---|---|---|
| [BRAND.md](./BRAND.md) | 简体中文 | Logo 含义、四色视觉体系、资产清单与 [`tools/assets/generate.mjs`](../tools/assets/generate.mjs) 导出入口。 |
| [RELEASING.md](./RELEASING.md) | 简体中文 | 自动（Trusted Publishing / OIDC）与手动发版、CHANGELOG 提取、部分发布恢复与验证。 |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | 简体中文 + English summary | Workspace rules, parallel tasks, commit/PR conventions. |
| [CHANGELOG.md](../CHANGELOG.md) | English | Release history; GitHub Release notes source. |
| [tools/README.md](../tools/README.md) | 简体中文 | `tools/` 分层、`.mjs` 工具规矩、单版本源同步（`version:check` / `version:sync`）。 |
| [apps/site/README.md](../apps/site/README.md) | 简体中文 | 官网演示与真实现场验证页构成、i18n 构建。 |
| [packages/adapters/wordpress/README.md](../packages/adapters/wordpress/README.md) | 简体中文 | 零外链 WordPress 薄壳插件构建与后台设置。 |
| [LICENSE](../LICENSE) | English | Apache License 2.0 (`Apache-2.0`). |
