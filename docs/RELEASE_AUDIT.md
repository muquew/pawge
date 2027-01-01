# Pawge 1.0 上线审计清单（实施计划 P5.5）

本清单把蓝图第 10 章阶段 5 准出红线与第 11 章全局红线逐条对到仓库里的证据。
- “自动”：由 `pnpm check` 在 CI 上跑（Chromium / Firefox / WebKit 三引擎，另有移动设备项目）。
- “静态”：类型、Lint 规则或依赖图检查，每个 PR 和每次推到 main 都在 CI 上跑。
- “需真机”：容器与 CI 做不到，要在用户的设备上走查。

状态：✅ 已有自动或静态证据　🧑‍💻 需用户协助（真机或真实站点）

## 阶段 5 准出（第 10 章）

| 红线 | 证据 | 状态 |
| --- | --- | --- |
| 五种躯体后端同一 `PuppetAdapter` 契约回归 | `@pawge/testkit` `describePuppetConformance`：`packages/kit-render-2d/test/puppets.test.ts`（程序化矢量、2D 骨骼、图集、位打包像素）与 `packages/kit-render-3d/test/puppet.test.ts`（glTF 平面化） | ✅ 自动 |
| 三引擎 Playwright 全绿 | 各包 `e2e`：`packages/stage`、`packages/storage`、`apps/studio`、`apps/examples`、`apps/extension`（Chromium）、`apps/site` | ✅ 自动 |
| 移动设备回归 | `apps/studio/e2e/mobile.spec.ts`，在 `mobile-chrome`（Pixel 7）与 `mobile-safari`（iPhone 15）两个项目里跑：触屏静按弹菜单、拖动拎起、双指放大后菜单反向缩放且命中对齐 | ✅ 自动 |
| Chaos & Soak | `apps/studio/e2e/skills.spec.ts` 混沌套件（连续 100 次深度技能）；`apps/studio/e2e/soak.spec.ts` 浸泡（两只旗舰宠物，默认 2 分钟，`PAWGE_SOAK_MINUTES` 可调）与循环挂载卸载 20 轮 | ✅ 自动 |
| iOS Safari 与 Android Chrome 真机走查 | 见下文“真机走查清单” | 🧑‍💻 需真机 |
| 主流重型生产网站实测稳定 60fps、后台 0 占用 | 自动部分：`apps/examples/e2e/perf.spec.ts`（隐藏页 0 rAF / 0 计时器 / 0 空闲回调；活跃 ≤ 60fps、睡眠 ≤ 15fps；Chromium 记每帧脚本开销基线 ≤ 4ms）。真实站点要装上扩展实测 | ✅ 自动 + 🧑‍💻 真实站点 |
| 隐私与零残留审计 100% | 本清单第 11.2、11.3 节各条 | ✅ |

## 11.1 性能、帧率无关物理与资源生命周期

| 红线 | 证据 | 状态 |
| --- | --- | --- |
| 活跃 60 / 静置 30 / 熟睡 15fps，隐藏 0 rAF / 0 CPU | `apps/examples/e2e/perf.spec.ts`；`apps/studio/e2e/bench.spec.ts` 帧率上限 15 / 30；`packages/stage/e2e/stage.spec.ts` `setVisible(false)` 后零 rAF | ✅ 自动 |
| 120Hz 固定物理子步，不同刷新率行为一致 | `apps/studio/e2e/bench.spec.ts` 步长一致性对比（15 / 30 / 60 与 144fps 轨迹偏差 < 0.5px） | ✅ 自动 |
| 底座与 2D 包零 three 依赖 | `tools/dag/dag.mjs` `FORBIDDEN_THIRD_PARTY`，`pnpm deps:check` | ✅ 静态 |
| 单次空闲扫描 ≤ 8ms（候选上限 600） | `packages/perception/test/budget.timing.ts` 2000 节点夹具 P95；`apps/studio/e2e/playground.spec.ts` React 高频重渲染下 P95 ≤ 8ms | ✅ 自动 |
| 按包围盒分层分配画布，不分配全视口画布 | `packages/stage/test/stage.test.ts`；`apps/studio/e2e/mobile.spec.ts`（躯体画布远小于视口）；`soak.spec.ts`（每槽位至多 body + 一张效果层） | ✅ 自动 |
| 卸载后 100% 释放，循环挂载卸载零增长 | `@pawge/testkit` 泄漏守卫（各一致性套件）；`apps/studio/e2e/coexist.spec.ts` 热切换 30 轮；`soak.spec.ts` 循环挂载卸载 20 轮（DOM 逐项恒等、计数回到首次卸载水平、Chromium 堆不增长） | ✅ 自动 |
| 不让宿主失去 bfcache 资格 | Lint 规则 `pawge/no-unload`；`packages/storage/e2e/presence.spec.ts` 与 `packages/stage/test/stage.test.ts` 的 `pagehide` 释放 | ✅ 静态 + 自动 |

## 11.2 宿主零破坏与故障自熔断

| 红线 | 证据 | 状态 |
| --- | --- | --- |
| 空白区指针穿透，拖拽横跨跨域 iframe 不丢事件 | `packages/stage/e2e/stage.spec.ts`；`apps/studio/e2e/playground.spec.ts` 拖拽横穿跨域 iframe | ✅ 自动 |
| 对宿主的视觉联动只经 `SlotDomSandbox` 四级效果通道 | `packages/dom-sandbox/test/*.test.ts`；`apps/studio/e2e/skills.spec.ts` 任意技能 × 四档 domEffects 结束后零残留 | ✅ 自动 |
| 打扰配额（同时至多 1 个会话、自主每分钟至多 4 个）与光敏限制 | `packages/dom-sandbox/test/sandbox.test.ts`、`packages/dom-sandbox/test/composite.test.ts`、`packages/kit-skills/test/runner.test.ts` | ✅ 自动 |
| 用户点击 / 聚焦 / 选字复制 0ms 抢占，卸载后字节级复原 | 混沌套件：复制 100% 完整、卸载后 `domDiff` 恒等；`soak.spec.ts` 每轮复制零差异 | ✅ 自动 |
| 异常当帧回滚，3s 内 3 次跳闸，不向宿主抛错 | `packages/core/test/kernel.test.ts` 槽位熔断；`apps/studio/e2e/playground.spec.ts` 故障注入（宿主 onerror 为 0） | ✅ 自动 |

## 11.3 隐私绝对禁区

| 红线 | 证据 | 状态 |
| --- | --- | --- |
| 不读输入值、可编辑内容、Cookie、剪贴板 | Lint 规则 `pawge/no-host-content-read`（`tools/lint-fixtures` 正反例）；`packages/perception/test/perception.test.ts` 扫描期间读取 `value` / `textContent` 等次数为 0 | ✅ 静态 + 自动 |
| 不持久化 URL / 页面文本（扩展站点规则主机名除外） | `@pawge/testkit` 存储与 PetModule 一致性套件“持久化记忆只含脱敏数值与短枚举”；Lint 规则 `pawge/no-tab-url-title`（扩展） | ✅ 静态 + 自动 |
| 不对输入控件与 `[data-pawge-sensitive]` 签发租约 | `packages/dom-sandbox/test/sandbox.test.ts`；`apps/studio/e2e/playground.spec.ts` 敏感框聚焦 | ✅ 自动 |
| 隐私礼仪由 `SafetyGovernor` 统一裁决 | `packages/core/test/safety.test.ts` | ✅ 自动 |
| 默认零网络外发 | Lint 规则 `pawge/no-network`；`apps/examples/e2e/smoke.spec.ts` IIFE 页只请求自身文件；`apps/examples/e2e/sheepdog.spec.ts` 页面上有牧羊犬时只多取脚本旁边的 `pawge-sheepdog.js`；`apps/studio/e2e/coexist.spec.ts` 只有页面自身资源 | ✅ 静态 + 自动 |
| 一键 JSON 导出与彻底清零 | `packages/storage/test/scoped.test.ts` 导出再导入；`packages/core/test/kernel.test.ts` 重置记忆 | ✅ 自动 |

## 11.4 严苛 CSP、无障碍与降级

| 红线 | 证据 | 状态 |
| --- | --- | --- |
| 零字符串注入，Trusted Types 站点零报错 | Lint 规则 `pawge/no-unsafe-html`；`apps/site/e2e/site.spec.ts`（响应头 `require-trusted-types-for 'script'`）；`apps/examples` IIFE 页 | ✅ 静态 + 自动 |
| `img-src 'none'` 下纯 Canvas 内存绘制 | `apps/studio/e2e/coexist.spec.ts` 超严苛 CSP 零外部资源；`apps/examples` IIFE 页 | ✅ 自动 |
| 减少动态效果、默认静音、宿主音视频避让、弹窗退让、domEffects 四档 | `packages/kit-skills/test/tier.test.ts`、`packages/audio/test/audio.test.ts`、`apps/studio/e2e/playground.spec.ts`（两类弹窗） | ✅ 自动 |
| 舞台不进可访问性树，菜单键盘可达 | `packages/stage/test/stage.test.ts`（宿主结构与无障碍属性、菜单方向键与 Enter）；`apps/site/e2e/site.spec.ts` axe 全部页面零严重问题；`apps/studio/e2e/roaming.spec.ts` 热键开菜单 | ✅ 自动 |

## 11.5 浏览器支持基线

| 能力缺失时 | 证据 | 状态 |
| --- | --- | --- |
| Highlight API 缺失：纯色遮罩回退，否则抠字降级 | `packages/dom-sandbox/test/glyph.test.ts`（无 Highlight 回退） | ✅ 自动 |
| WAAPI `composite: 'add'` 缺失：降到 T0 覆盖层 | 感知不报 T1 / T1.5 能力：`packages/perception/test/perception.test.ts`；沙箱不签合成与裁剪租约：`packages/dom-sandbox/test/composite.test.ts`（两边共用同源副本 `waapi.ts`，`pnpm deps:check` 比对） | ✅ 自动 |
| 独立变换属性缺失：用 `transform` 简写叠加 | 合成租约本就把 translate / rotate / scale 折算成一条 `transform` 以 add 叠加（`packages/dom-sandbox/src/transform.ts`），不依赖独立变换属性 | ✅ 设计即满足 |
| `adoptedStyleSheets` 缺失：带 nonce 的 `<style>` | `packages/stage/test/stage.test.ts`（拿掉后回退为两条带 `styleNonce` 的 `<style>`，模态退让照常改层级） | ✅ 自动 |
| Web Locks 缺失：按主权处理 / `independent` | `packages/storage/test/presence.test.ts`、`packages/core/test/kernel.test.ts` | ✅ 自动 |
| `visualViewport` 缺失：按布局视口计算 | `packages/stage/test/viewport.test.ts` | ✅ 自动 |
| `requestIdleCallback` 缺失：rAF 后 `setTimeout(0)`，同样受 8ms 预算 | `packages/perception/test/idle.test.ts` | ✅ 自动 |
| WebGL2 缺失：3D 宠物改用 2D 方案，无 2D 方案时不出现，发 `ERR_SURFACE_UNAVAILABLE`（牧羊犬就是这样，别的宠物照常） | `packages/core/test/kernel.test.ts`（改选 2D 方案上台、无 2D 方案或宠物不理会时失败不留宠、换皮失败按原方案重建）；`@pawge/testkit` PetModule 一致性“按内核改选的 2D 方案挂载” | ✅ 自动 |
| 移动端触屏手势、长按菜单、双指缩放对齐 | `apps/studio/e2e/mobile.spec.ts` | ✅ 自动 |

## 真机走查清单（需用户协助）

在 iOS Safari（iPhone）与 Android Chrome 上各走一遍，任一条不符请记下机型、系统版本与页面：

1. 打开官方站首页：宠物在 3 秒内出现，页面滚动顺滑，宠物不挡正文的点击与选字。
2. 轻点宠物有反应；按住宠物约半秒弹出菜单；按住拖动能拎起，松手后落回平台。
3. 双指放大页面后再按住宠物：菜单字号不随页面放大，菜单出现在手指旁边。
4. 在电脑上运行 `pnpm --filter @pawge/studio dev --host`，手机连同一个 Wi-Fi，打开它打印的 Network 地址（Pet Studio 的试验场）：两种弹窗打开时宠物退到后面；点密码框时宠物移开视线。
5. 切到别的应用一分钟再回来：宠物照常，耗电与发热无异常（iOS 设置的电池页、Android 的电池用量里 Safari / Chrome 没有异常增长）。
6. 打开官方站的宠物页，翻到牧羊犬：它出得来，坐下、站起来、慢慢走都不卡；摸摸它、把它甩出去，再切到别的应用一分钟回来，它还在。
7. 重型生产网站（这一条在电脑上做，手机装不了扩展）：装好扩展，任选两三个常用的大站，滚动与操作不掉帧，宠物不破坏页面功能。
