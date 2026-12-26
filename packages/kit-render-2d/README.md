# @pawge/kit-render-2d

> 2D render pipeline and four body backends for Pawge pets: procedural vector, 2D rig, pixel and atlas.

The layered Canvas 2D pipeline, shared effect layers and particles, gaze and expression helpers, and four interchangeable body backends.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install @pawge/kit-render-2d
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## 设计细节（中文）

2D 渲染包（蓝图 8.1）。只依赖 `@pawge/contracts`，与其他工具包互不引用。包含分层合成管线、共享助手与四种可互换的 2D 躯体后端。

### 用法

```ts
const particles = new ParticlePool();
createRenderPipeline: () => createCanvas2DPipeline({ particles, pixelScale: 3 /* 像素风才给 */ })
```

3D 宠物把 `createFxLayers({ particles })` 交给 `kit-render-3d` 的 `WebGLBodyPipeline`，两种管线共用同一套效果层。

### 组成

| 部分 | 要点 |
| --- | --- |
| `Canvas2DPipeline` | 五个 Pass：各层按内容包围盒扩缩并预置视口变换、像素风原点按 `round(pixelScale × scale)` 吸附；`fxUnder` 驻留印记；`body` 先画接触阴影（离地 240px 渐隐）再画躯体，探头时只擦目标卡片；`fxOver` 前景道具与粒子；最后对相交的吸顶元素 `destination-out` 终裁；拎在访客手里时身子画在它们前面，松手后 160ms 里退到后面 |
| `createFxLayers` | 效果层独立实现，2D / 3D 管线共享；静止且无粒子时 `fxUnder` / `fxOver` 收缩为空，只剩 `body` 层 |
| `ParticlePool` | 120 粒子，全部状态在定长 TypedArray 中，发射、步进、绘制零分配；满了覆盖最老的 |
| `GazeAndTurnSolver` | 注视目标、朝向、侧转的平滑，按后端转身方式（flip / views / continuous）给出可用结果；无目标时小幅扫视 |
| `ExpressionBlender` | 表情交叉淡化与眨眼（快 / 常 / 慢三档节奏，闭眼 0.12s） |
| `PaletteRemapper` | 设计令牌到颜色的映射与主题插值 |
| `SpriteAnimator` | 帧序列播放（循环、单次、停在末帧） |
| `HitTestHelper` | 128×128 离屏缓冲，alpha > 16 视为命中，轮廓外放宽 3px；轮廓照屏幕上实际的大小画，不照缓冲自己的像素格凑整 |

### 四种躯体后端

全部实现 `PuppetAdapter`，共享 `PuppetBase`：姿态回退、片段时钟与接触标记、冲量弹簧、视线 / 表情 / 调色板三助手、世界变换、包围盒、物理链与像素级拾取都在基类，后端只负责“在局部坐标里怎么画”（脚底中心为原点、默认朝右）。

| 后端 | 资产 | 要点 |
| --- | --- | --- |
| `ProceduralVectorPuppet` | 纯代码 `VectorBody` | 不传 `body` 时用内置的 `createSoftBody()`（软团子），实现全部必备与动作姿态、12 种表情 |
| `RigPuppet` | `RigPack` JSON | 骨骼树、插槽、刚性路径 / 椭圆 / 蒙皮路径附件、关键帧轨道（线性 / 阶跃 / 平滑）与交叉淡化、按片段切换弯向的两骨 IK、多视角附件（`turn: 'views'`）、表情与眨眼的插槽替换、视线骨骼 |
| `PixelPuppet` | `PixelPack` | 位打包索引色帧（1 / 2 / 4 / 8 位）、令牌色 + 明暗偏移或固定色、表情 / 眨眼 / 瞳孔叠加层；加载时预编成按颜色分组的横向像素段，绘制零分配、整像素对齐 |
| `AtlasPuppet` | `AtlasPack` | 内联图集经 `createImageBitmap(Blob)` 解码（零 URL），解码前画剪影占位；可选 `source-atop` 着色拟态 |

物理链（丝带、尾巴）按契约 `PhysicsChainFactory` 注入：宠物包组装时传 `kit-motion` 的 `createVerletChain`，不传则用静止链 `createRestChain`。三种资产格式各有 `validate*` / `load*`，返回或抛出全部问题，Studio 导入与运行时加载共用。

```ts
createPuppet: () => createRigPuppet({ character, pack: RIG_PACK, chainFactory: createVerletChain })
```

### 测试

`vitest` Browser Mode（真实 Canvas）：管线一致性套件、遮挡擦除像素采样、静止时只剩 `body` 层、粒子池零分配与覆盖、各助手数值；四个后端各过 `describePuppetConformance`，另测标记次数与帧率无关、姿态回退、镜像、像素级拾取、IK 到达与弯向、蒙皮连续变形、多视角、交叉淡化、像素整格与调色板插值、图集零网络请求，以及三种资产格式的校验。

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
