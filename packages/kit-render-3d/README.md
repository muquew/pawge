# @pawge/kit-render-3d

> Flat-shaded 3D render pipeline for Pawge pets, with a built-in minimal WebGL2 renderer and toon glTF puppets.

A toon-shaded 3D body backend and pipeline with its own minimal WebGL2 renderer (no three.js): inline `.glb`, outlines, skinning, morph targets, depth occlusion, ray picking and context-loss recovery.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install @pawge/kit-render-3d
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## 设计细节（中文）

3D 平面化渲染包（蓝图 8.2）。只依赖 `@pawge/contracts`，与其他工具包互不引用，也不依赖 three：自带一个最小的 WebGL2 渲染器。

### 用法

```ts
import { createFxLayers } from '@pawge/kit-render-2d';
import { createToonGltfPuppet, createWebGLBodyPipeline, loadToonModel } from '@pawge/kit-render-3d';
import { createVerletChain } from '@pawge/kit-motion';
import glb from './bookmark.glb?inline'; // 构建期内联为 Uint8Array

const model = loadToonModel(glb); // 同一宠物的所有实例共享

createPuppet: () => createToonGltfPuppet({ character, model, chainFactory: createVerletChain }),
createRenderPipeline: () => createWebGLBodyPipeline({ fx: createFxLayers() }),
```

`meta.renderMode` 与该皮肤的 `variants[].renderMode` 须为 `'webgl2'`。

### 组成

| 部分 | 要点 |
| --- | --- |
| `.glb` 解析 | 只接受单文件 `.glb`；外部缓冲区、URI 图片与 Draco / meshopt 等压缩扩展一律拒绝。支持交错 `byteStride`、`normalized`、稀疏访问器 |
| `ToonModel` | 不可变运行时模型：节点层级、蒙皮、形态键、动画（`LINEAR` / `STEP` / `CUBICSPLINE`）、材质令牌、平滑法线。结构问题汇总成 `ToonModelError.problems` 一次给出，Studio 导入可直接展示 |
| `ToonGltfPuppet` | CPU 蒙皮与形态键；28° 低 FOV 相机，视线与地面齐平（地面上的点无论前后都落在输入的地面线上），原点吸附到设备像素；2 / 3 阶 Toon 着色；平滑法线背面外扩描边；姿态切换 0.12s 交叉淡化；连续转身（`turn: 'continuous'`）；视线驱动头部节点；物理链节映射到骨骼；深度遮挡面片；投影三角形射线拾取；`webglcontextlost` 后按需重建全部 GPU 资源 |
| `WebGLBodyPipeline` | `fxUnder` → body（WebGL2）→ `fxOver`。效果层由宠物包传入（结构类型 `BodyFxLayers`，即 kit-render-2d 的 `createFxLayers()`）；接触阴影画在躯体之后并经深度测试只落在躯体之外；上下文丢失期间跳过 body、fx 照常 |
| 占位模型 | `buildPlaceholderGlb(character)` 按角色规格程序生成一只“胶囊 + 尾巴 + 眼睛”的完整角色，覆盖全部姿态与接触标记，供 Studio 对比台与脚手架使用 |

### Pawge 约定（`extras.pawge`）

写在场景（`scenes[scene].extras.pawge`，Blender 场景自定义属性可直接导出）或根对象的 `extras.pawge` 上：

```jsonc
{
  "version": 1,
  "heightUnits": 1.8,                // 站立高度（模型单位），映射到 heightPx × scale
  "forwardYaw": 0,                   // 正面朝向修正（弧度），默认正面朝 +Z
  "clips": {
    "idle": { "animation": "Idle" },
    "walk": { "animation": "Walk", "drive": "gait", "markers": [{ "at": 0, "marker": "footDown" }, { "at": 0.5, "marker": "footDown" }] },
    "land": { "animation": "Land", "loop": false, "markers": [{ "at": 0, "marker": "landImpact" }] }
  },
  "expressions": {
    "happy": { "morphs": { "Smile": 1 } },             // 形态键
    "sleepy": { "show": ["EyesClosed"], "hide": ["Eyes"] }, // 部件显隐
    "shy": { "materials": { "Cheek": "CheekBlush" } }       // 贴图 / 材质切换
  },
  "blink": { "morphs": { "Blink": 1 } },
  "gaze": { "node": "Head", "maxYawRad": 0.45, "maxPitchRad": 0.3 },
  "chains": [{ "id": "ribbon", "bones": ["Ribbon0", "Ribbon1", "Ribbon2", "Ribbon3"] }],
  "outlineWidthPx": 1.5,
  "bands": 3
}
```

- 模型单位任意；脚底中心在原点，+Y 朝上。
- 标记时间 `at` 为片段内秒数；`walk` / `run` / `climb` 默认按步态相位驱动（片段时间 = 相位 × 时长）。
- 材质 `extras.pawgeToken` ∈ `base` / `accent` / `outline` / `shade`：按色板令牌取色并参与拟态变色；没有令牌的材质（眼睛、嘴）保持固定色。
- 物理链第 i 节是 `bones[i] → bones[i + 1]`；链骨骼驱动的顶点不计入碰撞盒。

### 与 2D 包共用的助手

视线与转身、表情与眨眼、色板映射是与 `kit-render-2d` 逐字一致的同源副本（`src/shared/`），因为工具包之间不互引。`pnpm deps:check` 会比对两边正文，改动须同步。

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
