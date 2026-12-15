# @pawge/kit-render-2d

2D 渲染包（蓝图 8.1）。只依赖 `@pawge/contracts`，与其他工具包互不引用。本 PR（P3.3）交付管线与共享助手，四种躯体后端在 P3.4 加入。

## 用法

```ts
const particles = new ParticlePool();
createRenderPipeline: () => createCanvas2DPipeline({ particles, pixelScale: 3 /* 像素风才给 */ })
```

3D 宠物把 `createFxLayers({ particles })` 交给 `kit-render-3d` 的 `WebGLBodyPipeline`，两种管线共用同一套效果层。

## 组成

| 部分 | 要点 |
| --- | --- |
| `Canvas2DPipeline` | 五个 Pass：各层按内容包围盒扩缩并预置视口变换、像素风原点按 `round(pixelScale × scale)` 吸附；`fxUnder` 驻留印记；`body` 先画接触阴影（离地 240px 渐隐）再画躯体，探头时只擦目标卡片；`fxOver` 前景道具与粒子；最后对相交的吸顶元素 `destination-out` 终裁 |
| `createFxLayers` | 效果层独立实现，2D / 3D 管线共享；静止且无粒子时 `fxUnder` / `fxOver` 收缩为空，只剩 `body` 层 |
| `ParticlePool` | 120 粒子，全部状态在定长 TypedArray 中，发射、步进、绘制零分配；满了覆盖最老的 |
| `GazeAndTurnSolver` | 注视目标、朝向、侧转的平滑，按后端转身方式（flip / views / continuous）给出可用结果；无目标时小幅扫视 |
| `ExpressionBlender` | 表情交叉淡化与眨眼（快 / 常 / 慢三档节奏，闭眼 0.12s） |
| `PaletteRemapper` | 设计令牌到颜色的映射与主题插值 |
| `SpriteAnimator` | 帧序列播放（循环、单次、停在末帧） |
| `HitTestHelper` | 128×128 离屏缓冲，alpha > 16 视为命中 |

## 测试

`vitest` Browser Mode（真实 Chromium Canvas）：管线一致性套件、遮挡擦除像素采样、静止时只剩 `body` 层、粒子池零分配与覆盖、各助手数值。
