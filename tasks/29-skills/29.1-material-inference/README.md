# 任务 29.1：材质推断引擎

总规则与契约见 ../README.md 第一、二、三节（术语/属性与材质/
数据契约/模块接口）。

## 依赖与领地
- 依赖：无，与 29.2/29.3/29.4 并行。导出接口以总则第四节为准：
  `inferMaterial(el, { bias } = {}) → MaterialGuess`、
  `registerMaterial(def)`、`registerSignal(fn)`。
- 领地：`packages/core/src/materials.js`（新建）；perception 最小
  接入（平台对象挂 materialGuess，链式邻居直接读此缓存）；
  `tools/lib/pawge-bundle.mjs`、`packages/core/src/index.js`、
  `tools/build/core.mjs`（把 materials.js 加到 CORE_FILES 首位
  并转发 inferMaterial/registerMaterial/registerSignal 导出，见总则第四节）。

## 要做的事
1. 14 种材质定义与属性向量（数据表）。
2. 推断三层合成分布：语义先验（标签/role）、计算样式信号
   （背景色/渐变、圆角、阴影、边框、透明度、背景图）、内容信号
   （图片占比、链接密度、文本量、可编辑性、媒体类型）。
   输出 MaterialGuess（主材质+置信度+属性向量）。材质不是写死
   映射，任何一层都只是概率修正。
3. 先验诚实（总则第二节）：water/ice/plant 在现有平台类型下
   先验弱，只靠内容信号低置信度命中，不硬编码凑数；
   data/light/shadow 按总则给定的信号先验实现。
4. pack 偏见接口：materialBias 分布修正（inferMaterial 的
   bias 入参，可选）。
5. 材质与信号规则数据化，注册接口供插件扩展新材质/新信号。
6. 打包装配：materials.js 进 CORE_FILES 首位后重新 build，
   证明 dist 含 materials 模块；此后报告的 dist gzip 增量
   才有效（总则第九节预算）。
7. 自证：五类页面样本（article/dashboard/form/dark/code-docs，
   scratch 临时页）打印主要平台推断结果与置信度，贴 PR
   说明合理性；报告本 PR 的 dist gzip 增量。

## 不许动
- brain/walker 行为；不新增测试；不改版本号。

## 验收标准
- build+test 通过；推断样本证据；平台可读 materialGuess；
  接口签名与总则第四节一致；dist 含 materials 模块
  （CORE_FILES 顺序 materials → perception）。
