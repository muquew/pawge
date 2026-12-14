# Pawge 工具链布局、架构分层与版本规范

本文件约束 `tools/` 目录结构、脚本命名规矩、模块分层关系及版本号单一源规则。

---

## 1. 运行时与分发分层架构

仓库严格遵守自底向上的单向依赖，不同分发形态共用同一门面装配，绝不各写一套逻辑：

```text
packages/puppet/ + packages/core/       (运行时地基：骨骼木偶引擎 + 页面感知/物理/自主大脑)
        │
        ▼
packages/cdn/src/index.js               (统一门面源码：Pawge.mount(options) 与脚本标签自动挂载)
        │
        ├──▶ dist/pawge(.min).js        (单文件 Script 标签 / CDN 直链产物)
        ├──▶ packages/pawge/            (npm 核心包 `@pawge/pawge`：ESM / CJS / .d.ts / 默认宠物包)
        │       └──▶ packages/adapters/{react,vue,svelte,angular}/   (框架薄适配，peer 依赖 `@pawge/pawge`)
        └──▶ packages/adapters/wordpress/                            (WordPress 插件 zip，内置本地副本)
```

---

## 2. `tools/` 目录结构与脚本放置规范

`tools/` 按职责划分为 7 个固定子目录，禁止新增脚本直接平铺在 `tools/` 根目录：

```text
tools/
├── README.md                  # 本规范说明
├── assets/                    # 品牌视觉资产生成（基于统一设计参数）
│   └── generate.mjs           # Logo / Favicon / Banner / 社交预览图生成
├── build/                     # 所有构建与打包产物生成脚本
│   ├── i18n.mjs               # 多语言校验与网站/调试台切片 -> dist/i18n/
│   ├── engine.mjs             # 通用木偶引擎（v1）-> dist/pet-engine(.min).js
│   ├── rig.mjs                # 通用 2D 骨骼内核（v2）-> dist/pawge-rig(.min).js
│   ├── core.mjs               # 页面感知与大脑 -> dist/pawge-core(.min).js
│   ├── cdn.mjs                # 单文件门面 -> dist/pawge(.min).js
│   ├── npm.mjs                # npm 核心包 -> packages/pawge/dist/
│   ├── adapters.mjs           # 四框架适配包 -> packages/adapters/*/dist/
│   └── wordpress.mjs          # WordPress 插件目录与 zip -> packages/adapters/wordpress/dist/
├── ci/                        # CI 打包清单与发布前置校验脚本
│   └── pack-smoke.mjs         # 五个公开包 npm pack --dry-run 与 WordPress zip 冒烟检查
├── pack/                      # 标准宠物包 (*.petpack.json) 工具
│   ├── pack.mjs               # 校验并内联贴图 -> dist/packs/
│   ├── validate.mjs           # 按 formatVersion 分派；v1 Schema、骨骼枢轴、表情嘴型与资源完整性校验
│   └── validate-rig.mjs       # v2：骨骼/插槽/附件/动画/约束引用自洽 + 行为契约（必需动作、表情）
├── test/                      # 回归验证脚本
│   └── verify.mjs             # 交付级回归断言（npm test 入口）
├── version/                   # 版本单一源管理
│   └── sync.mjs               # 版本同步（默认/--sync）与漂移检查（--check）
└── lib/                       # 供 tools 内部复用的纯无副作用辅助模块
    ├── paths.mjs              # 仓库根目录 ROOT_DIR / DIST_DIR 路径解析
    ├── i18n.mjs               # 集中式 locales/ 校验与各端词典切片编译器
    ├── pawge-bundle.mjs       # 公共运行时模块装配（CDN 与 npm 包共用源码来源）
    └── zip.mjs                # 零外部依赖跨平台 PKZIP 归档器
```

**命名与新脚本规矩：**
1. 所有脚本统一使用 `.mjs`（ESM），仅依赖 Node.js 内置标准库（`node:*`），零第三方构建依赖。
2. 新脚本按职责放入对应子目录，文件名采用**简短动/名词小写短横线**，且不再重复子目录前缀（例如放进 `tools/build/` 叫 `cdn.mjs`，不再叫 `build-cdn.mjs`）。
3. 需要被两个及以上工具脚本复用的路径/装配/归档逻辑，抽入 `tools/lib/`。
4. 通过 `ROOT_DIR`（来自 `../lib/paths.mjs`）定位仓库根目录，避免手算 `..` 层级出错。

---

## 3. 版本号单一源与同号齐升规范

- **唯一权威版本号定义点**：仓库根目录 `package.json` 的 `"version"` 字段（例如 `"0.1.0"`）。仓内不另设第二份权威版本文件，避免源头分叉。
- **五个发布包同号齐升**：`@pawge/pawge`、`@pawge/react`、`@pawge/vue`、`@pawge/svelte`、`@pawge/angular` 始终保持完全一致的主/次/修订版本号，且四个适配包的 `peerDependencies['@pawge/pawge']` 同步锁定为 `^<x.y.z>`。
- **同步清单**（运行 `npm run version:sync`，共核对 17 处目标：10 份 `package.json` 的 `version` + 4 份 `peerDependencies['@pawge/pawge']` + 3 处 WordPress 版本标记）：
  1. 五个 npm 发布包 `package.json` 的 `version`（5 处）
  2. 四个适配包 `package.json` 的 `peerDependencies['@pawge/pawge']`（`^x.y.z`，4 处）
  3. 内部基础包 `packages/{i18n,puppet,core,cdn}/package.json` 的 `version`（4 处）
  4. WordPress 插件 `packages/adapters/wordpress/package.json` 的 `version`（1 处）、`src/pawge.php` 头信息 `Version:` 与常量 `PAWGE_VERSION`（2 处），以及 `src/readme.txt` 的 `Stable tag:`（1 处）
- **漂移校验**：运行 `npm run version:check`（即 `node tools/version/sync.mjs --check`），逐处核对上述全部位置；任一处偏离根 `package.json` 版本号将直接报错退出（非零）。
