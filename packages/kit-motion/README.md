# @pawge/kit-motion

> Frame-rate independent motion and pathfinding for Pawge pets.

Fixed-step physics, smart spawning, soft repulsion between pets, climbing, scroll-aware A* pathfinding, off-screen recovery and Verlet chains for ribbons and tails.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/main/packages/sdk).

## Install

```sh
npm install @pawge/kit-motion
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## 设计细节（中文）

帧率无关空间运动与寻路包（蓝图 8.3）。只依赖 `@pawge/contracts`，与其他工具包互不引用。

### 提供什么

| 导出 | 作用 |
| --- | --- |
| `createMotionLocomotion({ heightPx })` | `LocomotionAdapter` 的官方实现，填进 `ModularPetConfig.createLocomotion` |
| `createVerletChain` | `PhysicsChainFactory`：只旋转不拉伸的 Verlet 物理链，宠物包组装时注入躯体后端（实施计划 G14） |
| `SmartSpawnSolver` / `reservePerch` | 智能出生选址与多宠错位栖息点 |
| `planPath` / `solveJump` | 嵌套滚动感知 A* 与受控跳跃弹道（供 Studio 可视化与自定义运动复用） |
| `MOTION_PARAMS` | 蓝图 8.3 的基准手感参数表 |

### 行为要点

- 120Hz 固定子步 + 线性插值：15 – 240fps 下弹道逐点一致；超过 1/15s 的卡顿由内核钳制为慢放。
- 寻路图的节点是台面区段，边有五种：走下台沿、跳跃（没有普通路线时才直上直下穿过台面）、四段攀爬（`approach → latch → climb → crest`，元素侧壁底端要够得着；`climbCards: false` 的宠物不爬）、爬视口侧壁再侧跃、从屏幕侧边走出去再从顶边落回（`climbViewportWalls` 关掉且别无他路时）。跨滚动容器与正在滚动的容器有额外代价；路径坐标相对平台记录，滚动时随平台平移。
- 步子和快慢：`strideRatio` / `runStrideRatio` 是走、跑一个步态周期迈多远（占身高，默认 0.6），照动画里脚掌挪的距离填，脚才不打滑；`accelPx` 是起步、停步的快慢（px/s²，默认 0，一步就到全速），忽然要站住、要掉头时收得更急。
- 出生只在可见区内、避开全部回避区与同伴；导航目标为同台同伴预约 ≥ 72px × scale 的错位点，空闲时软排斥慢慢挪开。
- 所站平台的 `effectOffset` 叠加到输出位置，宠物随按钮一起下沉且不离台。
- 睡着的身子归它的床：`setComposure('asleep')` 后先找躺得下的地方，躺下（`lying`）就只跟着那块内容走（滚动、内层滚动、改窗口、节点重建都跟），不避让、不跳回画面，滚出内层滚动区的部分用 `bodyClip` 裁掉（页头挡住的由渲染管线擦掉）；床真没了（`groundGone`），或者躺的地方冒出了字、同伴要用（`inTheWay`），才经 `disturbed` 报给上层，由上层先叫醒再动。演着把戏时用 `'busy'`，正伸懒腰、刚睁眼时用 `'rooted'`，同样不自己挪地方。醒着站在内层滚动区里的也跟着台面滚出去，再从滚走的那头回来。
- 离屏 0.8s（`offscreenReturnSec`）后回归：从水平方向离开的，从最近侧边跳回；从底边出去的，从底下跳上来；从顶上滚走的，从侧边跳进来或从可见区顶边落回。
- 拖拽时按低通后的水平加速度驱动钟摆（±0.66 rad），松手后余摆衰减。

### 插拔

宠物可以只换掉手感参数（`params`），也可以整体换成自己的 `LocomotionAdapter`；测试用 `@pawge/testkit` 的 `describeLocomotionConformance`。

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
