# 任务 20：README 与 docs 重写（中英双语）

## 背景

仓库准备公开。README 是第一印象，按顶端开源仓库的标准结构重写；
docs 补齐到站长和开发者能自助接入的程度。全仓 i18n 已统一
（任务 19），文档同样中英双语。

## 要做的事

1. **README 重写**（`README.md` 英文 + `README.zh-CN.md` 中文，结构镜像）
   - 头图横幅（`assets/readme-banner-*.svg`，深浅按 GitHub 主题自适应
     `<picture>`）+ 一句话主张 + 徽章行（版本/许可证/包体积/离线，
     只用真实数据，不许编造下载量之类）。
   - 演示链接（GitHub Pages 地址，任务 21 部署，先写最终 URL）。
   - 30 秒接入：一行脚本 + npm 两种写法，代码可直接复制运行。
   - 特性列表：页面感知、隐私礼貌、昼夜作息、离线零依赖、任意宠物包、
     框架适配——只写已实现的，工坊/技能标为路线图。
   - 接入方式总览表（脚本/npm/React/Vue/Svelte/Angular/WordPress）。
   - 宠物包与创作：格式一句话 + 链到 docs；书签精灵是默认宠物，
     不是品牌本身，措辞注意。
   - 路线图（工坊、技能、扩展）与现状诚实标注；贡献入口链
     CONTRIBUTING；许可证一节用人话讲清 FSL：能看能学能自用、
     不能做竞争性商用、两年后转 Apache，并链 LICENSE 原文。

2. **docs 补齐**（中英双语，`docs/` 下按语言分目录或后缀，二选一并统一）
   - 接入指南：脚本标签全部属性、mount API 参数表、事件/句柄、
     常见问题（宠物不出现、包 404、遮挡、reduced-motion）。
   - 宠物包格式：以现有 `docs/PET_PUPPET_SPEC.md` 为准整理成双语，
     字段表 + 最小示例。
   - 大脑插件接口：现有 `docs/BRAIN_PLUGIN_SPEC.md` 双语化。
   - BRAND.md 已有，双语化或注明英文版为准。
   - docs 索引页串联全部文档。

3. **CONTRIBUTING 双语**：现有中文版保留，新增英文版
   `CONTRIBUTING.en.md`（或按 docs 的语言约定统一），内容镜像。

4. **包元信息**：五个公开包的 package.json 补 description（英文）、
   keywords、homepage、repository、license 字段；npm 页面即门面。

## 不许动

- 代码行为、公开 API、宠物美术、纪律规则、`tools/test/verify.mjs`。
- Logo 与品牌基准；不编造数据（下载量、用户数、性能数字要可复现
  或不写）。
- 不新增测试、不引入第三方依赖。

## 验收标准（审查者亲自验证）

- 构建四件套 + i18n:check 通过。
- README 中英结构镜像、链接全部有效（逐个点验）、代码示例照抄能跑。
- docs 双语齐全、索引可达；CONTRIBUTING 双语镜像。
- 五个包元信息齐全，`npm pack --dry-run` 文件清单合理。
- PR 正文按 CONTRIBUTING 模板，超范围明说。
