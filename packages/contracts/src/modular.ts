/** 宠物内部四维正交契约：Puppet ⊥ Locomotion ⊥ Skill ⊥ Mind，以及分层合成管线（蓝图 2.2）。 */
import type { CharacterSpec, ContactMarker } from './character.js';
import type { PageSnapshot } from './perception.js';
import type { PetInspectState, PetMeta, PetPeerInfo, PetSkillMeta, PetWorld, SynthSoundPreset } from './pet.js';
import type { EntityId, Rect2D } from './primitives.js';
import type { InteractionVerb, MaterialResponse } from './skills.js';
import type { StageInteractionEvent } from './stage.js';
import type { SlotSurfaces } from './surface.js';

/** 1. 纯躯体木偶契约：只负责躯体微物理步进与向传入的 2D/WebGL 上下文绘制自身（不自行清屏或抢占全局遮挡） */
export interface PuppetFrameInput {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly facing: -1 | 1;
  readonly turnTarget?: number | undefined; // [-1, 1] 2.5D 转身目标
  readonly pose: string;        // 已由 createModularPet 按 CharacterSpec.fallback 与 capabilities 解析为后端支持的姿态
  readonly gaitPhase: number;
  readonly expression: string;
  readonly gazeTarget: { readonly x: number; readonly y: number } | null;
  readonly blinkMode: 'fast' | 'normal' | 'slow';
  readonly chainMoodScale: { readonly stiffness: number; readonly amplitude: number };
  /** 整体拟态目标色（sRGB 0-255）；后端把它按色板令牌映射混合（第 2.4 节第 5 条），null 表示还原 */
  readonly paletteOverride?: readonly [number, number, number] | null | undefined;
  /** 向 paletteOverride 变过去的程度，0 – 1，缺省 1（整体拟态）；小于 1 时只是带上一层那个颜色（害羞泛粉、睡久了随了台面） */
  readonly paletteStrength?: number | undefined;
  readonly squashStretch: { readonly sx: number; readonly sy: number; readonly tiltRad: number };
  readonly groundDistancePx: number; // 供 RenderPipeline 统一绘制接触阴影（第 2.4 节第 2 条）
  /** 访客松了手的：还有几秒碰到地（可选，见 LocomotionSnapshot.landsInSec）。翻着跟头的身子靠它赶在落地前把脚翻到下面 */
  readonly landsInSec?: number | undefined;
}

/** 躯体后端声明自己实际支持的词表子集（第 2.4 节），技能与大脑据此选择或回退 */
export interface PuppetCapabilities {
  readonly poses: ReadonlyArray<string>;
  readonly expressions: ReadonlyArray<string>;
  readonly markers: ReadonlyArray<ContactMarker>;
  readonly turn: 'flip' | 'views' | 'continuous'; // 镜像翻转 / 多视角切换 / 3D 连续转身
  readonly paletteOverride: boolean;
}

export interface PuppetAdapter {
  readonly capabilities: PuppetCapabilities;
  /** 躯体不持有画布：绘制上下文由 RenderPipeline 逐帧传入；WebGL2 后端在 mount 时拿到 gl 以上传网格与纹理 */
  mount(viewport: PetWorld['viewport'], gl?: WebGL2RenderingContext): void;
  resize(viewport: PetWorld['viewport']): void;
  triggerImpulse(kind: 'poke' | 'pet' | 'land' | 'startle', intensity?: number): void;
  step(dt: number, input: PuppetFrameInput): void;
  /** 2D 木偶向槽位 body 层绘制躯体（ctx 已预置视口坐标变换，纳入分层遮挡合成）；3D 木偶向 body 层 WebGL2 上下文渲染并接收生效遮挡框 */
  render2D?(ctx: CanvasRenderingContext2D, viewport: PetWorld['viewport']): void;
  renderWebGL2?(gl: WebGL2RenderingContext, surfaceRect: Rect2D, activeOccluders: ReadonlyArray<{ readonly rect: Rect2D; readonly borderRadius: number }>, viewport: PetWorld['viewport']): void;
  hitTest(x: number, y: number): boolean;
  getBounds(): Rect2D | null;
  getPaintBounds(): Rect2D | null;
  /**
   * 气泡尾巴该指着的点（视口坐标）：头的水平位置、躯体的上沿（头上戴着伸出去的东西，就是那东西的顶）。可选；没有时按碰撞框上沿正中。
   * 横着长的宠物（变色龙、牧羊犬）头在身体一端，正中会指到背上。
   */
  getHeadAnchor?(): { readonly x: number; readonly y: number } | null;
  /**
   * 正在播的姿态片段与片段内的帧序号（从 0 数）。可选；技能要让道具对准某个身体部位时用
   * （例如变色龙的舌根要跟着弹射那几帧里前冲、后缩的嘴）。mirror：画面这会儿朝哪边；转身要一小会儿，比 facing 晚一点
   */
  getPoseFrame?(): { readonly pose: string; readonly frame: number; readonly mirror?: 1 | -1 | undefined } | null;
  /** 脚这会儿藏在台面后面（从边上探头）：管线不画脚下的影子。没实现就是一直露着 */
  hidesFeet?(): boolean;
  /** 正演着从一个姿势到另一个的过场（坐下去、躺下去、站起来）：这会儿动得大，宠物按满帧画。可选；没实现就是没有过场 */
  inPassage?(): boolean;
  /** 动画接触标记（如 'footDown' / 'handHit' / 'tongueReach'），供技能把宿主效果对齐到躯体动作的确切帧 */
  onMarker?(cb: (marker: ContactMarker) => void): () => void;
  dispose(): void;
}

/** 2. 纯空间运动契约：内置 120Hz 固定子步刚体物理、A* 寻路、实边攀爬、同伴软排斥与智能出生选址 */
export interface LocomotionSnapshot {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly facing: -1 | 1;
  readonly gaitPhase: number;
  readonly stance: 'grounded' | 'climbing' | 'airborne' | 'dragged';
  readonly groundDistancePx: number;
  /** 访客松了手（放下、扔出去）、正在半空：照这条弧线还有几秒碰到台面（可选；撞上窗口两边弹回来也算在内）。落点往往不是此刻正下方那一块，groundDistancePx 说不准。平时缺省 */
  readonly landsInSec?: number | undefined;
  readonly anchorPlatformId: EntityId | null;
  readonly scrollParentId: EntityId | null;
  readonly peekOccluderId: EntityId | null; // 非空时仅对该卡片激活 2.5D 躯体遮挡
  readonly inTransit: boolean;
  readonly offscreenDurationSec: number;
  readonly squashStretch: { readonly sx: number; readonly sy: number; readonly tiltRad: number };
  /** 漫游（第 6.2 节）：'exiting' 正走出视口边缘，'gone' 已完全离开（此后原地静止、不触发离屏回归）；不在漫游时为 null 或缺省 */
  readonly roam?: 'exiting' | 'gone' | null | undefined;
  /** holdGround 期间站着、或正要去的那块台面（经 emitState 报给同伴，见 PetPeerInfo.holding）；平时为 null 或缺省 */
  readonly holding?: EntityId | null | undefined;
  /** 正在半空、正往上爬，要落在哪块台面的哪一点上（经 emitState 报给同伴，见 PetPeerInfo.landing）；站着、不知道落在哪儿时为 null 或缺省 */
  readonly landing?: PetPeerInfo['landing'];
  /** 倒挂在卡片下沿（hangUnder），这会儿只有尾巴搭着：身子摆挂着的姿势（'hang'），不摆贴墙爬的。平时为 false 或缺省 */
  readonly hanging?: boolean | undefined;
  /** setComposure('asleep') 之后真的躺稳了：从这一刻起位置只跟着床走。还在往躺得下的地方挪时为 false，不实现 setComposure 时缺省 */
  readonly lying?: boolean | undefined;
  /**
   * 这一帧身子出了自己没料到的事（可选）：'groundGone' 脚下、身下的台面没了，正往下掉；'inTheWay' 躺着的地方冒出了字、
   * 或同伴要来这儿演访客点的把戏，该起来让开（躺着的不会自己动，得先叫醒）。平时为 null 或缺省
   */
  readonly disturbed?: 'groundGone' | 'inTheWay' | null | undefined;
  /**
   * 身子这就要自己挪地方了（可选）：脚边冒出了字、被菜单盖住了、和同伴挤着了、在压着字的地方站够了。x、y 是惹它挪的那样东西在哪儿。
   * 从报出来到动身隔大约一秒，大脑趁这会儿看过去一眼，再走就不是没来由地拔腿就跑。平时为 null 或缺省
   */
  readonly stirring?: { readonly x: number; readonly y: number } | null | undefined;
  /** 站着的这儿不能久待（压着字、在窗口底边上，访客放它来的）：还有多久（秒）就得自己走开（可选）。大脑拿它估量值不值得坐下。能久待时为 null 或缺省 */
  readonly leavingInSec?: number | null | undefined;
  /**
   * 被访客用力扔了出去、或者脚下没了从窗口底边掉出去，这一趟走到了哪一步（可选）：'flying' 飞着、掉着，落了地还在弹；
   * 'out' 出了窗口，在外面缓着；'peeking' 从出去的那条边上探出头来看；'back' 正跳回来。落稳了、没有这回事时为 null 或缺省。
   * 大脑靠它知道是就地摔了一跤，还是出去了、自己又回来的：被扔的前一种要晕，后一种该记仇；自己掉的回来先四下看看
   */
  readonly flung?: 'flying' | 'out' | 'peeking' | 'back' | null | undefined;
  /**
   * 身子只画在这个框里、也只在这个框里点得着（可选）：躺在内层滚动区里睡着、随内容滚出那块区域的部分不露在外面；
   * 蹲在卡片上沿后面偷看时，上沿以下的部分。平时为 null 或缺省
   */
  readonly bodyClip?: Rect2D | null | undefined;
  /** 身子放大了几倍（PetWorld.viewport.scale）：技能挑目标时拿不到 world，靠它知道自己多高、够得着多远。缺省即 1 */
  readonly scale?: number | undefined;
}

/**
 * 身子这会儿由谁说了算（见 LocomotionAdapter.setComposure）：
 * - 'free'：醒着、闲着。运动层可以自己挪它：压着字就让开、被滚出画面就回来、和同伴挤着就走开
 * - 'busy'：正演着把戏。运动层不自己挪它（只跟着脚下的台面走），移动指令照办
 * - 'rooted'：刚被叫醒、正伸懒腰。和 'busy' 一样，另外移动指令先记着，等换到别的状态再动身
 * - 'asleep'：睡着。先走到躺得下的地方，躺稳以后位置只跟着床走：滚动、改窗口大小都不换地方，滚出画面就留在那儿
 */
export type LocomotionComposure = 'free' | 'busy' | 'rooted' | 'asleep';

export interface LocomotionAdapter {
  spawn(snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void;
  getState(): LocomotionSnapshot;
  /** opts.backwards：不转身，脸还朝着原来那边倒着走过去（盯着什么东西退开几步）；不支持的实现照常转身走 */
  /** least：真走得成的不到这么远（px）就不动身，返回 false（台面到了头、同伴挡着，说好的一段路可能只剩几步）。省略就多近都走 */
  moveToPoint(x: number, opts?: { readonly speed?: 'walk' | 'run' | undefined; readonly backwards?: boolean | undefined; readonly least?: number | undefined }): boolean;
  /**
   * 走到目标台面。opts.speed 为 'run' 时一定跑；缺省（或 'walk'）时由运动实现按距离自动选：远了就跑，
   * 但 viaOffscreen 为 false（大脑自己闲逛）时总是走着去，再远也不跑。
   * 点名去也不想自动跑的宠物（变色龙、牧羊犬只在受惊时跑）把运动参数里的跑步距离阈值设成无穷大。
   * viaOffscreen（默认 true）：别无他路时可以走出画、再从顶上落回；大脑闲逛时传 false，到不了就换个去处。
   * overContent（默认 false）：站上去身子会压住字的台面也肯去。只给访客点名要的技能，在一处不压字的都没有时用；不支持的实现忽略它
   * x：站到这块台面上离这个横坐标（视口像素）最近、站得下的地方。一块台面可能只有几截能站，anchorRatio 说的是其中最长那一截上的几成；
   * 要挨着某样东西站的给 x，不然会跑到台面的另一头去。不支持的实现照 anchorRatio 走
   */
  navigateToPlatform(
    platformId: EntityId,
    opts?: { readonly preferClimb?: boolean | undefined; readonly anchorRatio?: number | undefined; readonly speed?: 'walk' | 'run' | undefined; readonly viaOffscreen?: boolean | undefined; readonly overContent?: boolean | undefined; readonly x?: number | undefined },
  ): boolean;
  /**
   * 这一刻它站得下的地方（可选）：快照里每块台面只留身子不压字的那几截。“过来”照着它挑离指针最近的一处；
   * 照着整条边挑，人走到了，身子却压着字，两秒后又得自己走开。还没有快照时为 null
   */
  clearGround?(): PageSnapshot | null;
  /**
   * 告诉运动层这会儿能不能自己挪这个身子（可选，见 LocomotionComposure；默认 'free'，每帧重复设同一个值不算变化）。
   * 躺着时收到任何移动指令都会先起身。不实现时由 createModularPet 兜底：睡着的身子一动就叫醒它
   */
  setComposure?(composure: LocomotionComposure): void;
  /** 访客点名的技能开演了（可选）：到 endOverContent 为止站定不让位，和同伴挤在一起时由同伴走开（不然戏会演到别的台面上去） */
  holdGround?(): void;
  /** 访客点名的技能演完了（可选）：holdGround 到此为止，overContent 的许可也到此为止，还站在压着字的地方就自己挪开。没有许可时什么也不做 */
  endOverContent?(): void;
  enterPeek(occluderId: EntityId): boolean;
  exitPeek(): void;
  hop(impulseVy?: number, vx?: number): void;
  beginDrag(x: number, y: number): void;
  moveDrag(x: number, y: number, dx: number, dy: number): void;
  releaseDrag(vx: number, vy: number): void;
  abortTransit(): void;
  step(dt: number, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): LocomotionSnapshot;
  /** 漫游离场（roamExit）：走出指定视口边缘，期间暂停离屏回归；拖拽或任何新的移动指令取消离场。未实现时宠物原地淡出 */
  exitThroughEdge?(edge: 'left' | 'right'): boolean;
  /**
   * 滑翔（可选）：从当前台面起飞，以远低于跳跃的重力飘向目标台面并落在上面（书签精灵折成纸飞机）。
   * 不在台面上、目标不可站或够不着时返回 false；飞行中任何新的移动指令或拖拽都会取消滑翔、改为自由下落。
   * airSec：想在空中待多久（秒）。比直接滑过去长的话先在空中兜一圈再落下；地方不够时照旧直接滑过去。
   * facing：兜圈时只朝这一边起飞（用 glideFacing 问过、已经转过身的）。
   * overContent（默认 false）：落下去身子会压住字的台面也肯去，同 navigateToPlatform。只给访客点名要的技能，在一处不压字的都没有时用。
   * leastSec：兜不成圈、直接滑过去又待不到这么久（秒）的就不飞，返回 false。
   * clearOfPeers（默认 false）：落下来要从站在那儿、睡在那儿的同伴身上穿过去的不飞，返回 false。
   */
  glideTo?(platformId: EntityId, opts?: { readonly anchorRatio?: number | undefined; readonly airSec?: number | undefined; readonly facing?: -1 | 1 | undefined; readonly overContent?: boolean | undefined; readonly leastSec?: number | undefined; readonly clearOfPeers?: boolean | undefined }): boolean;
  /**
   * 照这样滑翔的话，起飞时朝哪一边（可选；兜圈时不一定朝着目标）；飞不了返回 null。起飞前先转过去用。
   * from：不从脚下，从那块台面上的那一处（视口像素）起飞的话：脚下空不出地方时，先问问走几步行不行。不支持的实现照脚下答
   */
  glideFacing?(platformId: EntityId, opts?: { readonly anchorRatio?: number | undefined; readonly airSec?: number | undefined; readonly facing?: -1 | 1 | undefined; readonly overContent?: boolean | undefined; readonly leastSec?: number | undefined; readonly clearOfPeers?: boolean | undefined; readonly from?: { readonly platformId: EntityId; readonly x: number } | undefined }): -1 | 1 | null;
  /** 停掉还在飞的滑翔、改为自由下落（可选）：折成纸飞机的技能半路被打断，身子已经展开了，不能照着航线接着飞。没在滑翔时什么也不做 */
  endGlide?(): void;
  /**
   * 倒挂（可选）：从站着的台面翻到它的底边下面挂住（变色龙用尾巴勾住卡片下沿），x 为挂的位置。
   * 挂着时 stance 为 climbing、位置跟着台面滚动；任何新的移动指令都会让它先原路爬回台面，台面消失时才松开落下。
   */
  hangUnder?(platformId: EntityId, x: number): boolean;
  /** 漫游入场（roamEnter）：从指定边缘外侧进入，优先跳上与 yRatio 高度最接近的台面，否则沿地面走入。未实现时按 spawn 出生 */
  enterFromEdge?(edge: 'left' | 'right', yRatio: number, vxSign: -1 | 1, snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void;
}

/**
 * 物理链（第 2.3 节）：丝带、尾巴、耳朵的“只旋转不拉伸”二级运动统一由 kit-motion 的 Verlet 链提供，
 * 躯体后端只负责把链节画出来。工具包彼此不互引，宠物包组装时把 PhysicsChainFactory 注入躯体后端（实施计划 G14）。
 */
export interface PhysicsChainSpec {
  readonly segments: number;          // 链节数（不含根节点）
  readonly segmentLengthPx: number;   // 每节长度（已按 viewport.scale 换算）
  readonly restAngleRad: number;      // 静止时每节相对上一节的弯曲角（首节相对根方向）
  readonly stiffness: number;         // 回复静止形状的角刚度，[0, 1]，每 120Hz 子步回复的比例
  readonly damping: number;           // 速度保留率，[0, 1]
  readonly gravityScale: number;      // 受重力比例（重力基准 1800 px/s²，调用方按 viewport.scale 换算后传入）
  readonly maxBendRad: number;        // 相邻两节的最大弯折角
  /** 布料飘动（可选）：在每节静止弯曲角上叠加沿链向尾端传播的正弦，幅度随情绪 amplitude 放大；缺省不飘 */
  readonly wave?: { readonly ampRad: number; readonly freqHz: number; readonly phasePerSeg: number } | undefined;
}

export interface PhysicsChainRoot {
  readonly x: number;
  readonly y: number;
  readonly angleRad: number; // 根节点朝向（首节静止方向的基准）
  /** 躯体镜像（朝左）时为 -1：静止弯曲角随之反向，丝带不会朝错误的一侧卷起。缺省为 1 */
  readonly mirror?: -1 | 1 | undefined;
}

export interface PhysicsChain {
  reset(root: PhysicsChainRoot): void;
  /** 以 120Hz 固定子步推进；mood 即 PuppetFrameInput.chainMoodScale（情绪耦合，第 8.4 节） */
  step(dt: number, root: PhysicsChainRoot, mood: { readonly stiffness: number; readonly amplitude: number }): void;
  /** 给链节施加一次速度冲量（被戳、落地） */
  impulse(vx: number, vy: number): void;
  /** 含根节点的链节坐标，长度为 segments + 1 */
  readonly nodes: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  /** 每节的绝对朝向角，长度为 segments */
  readonly angles: ReadonlyArray<number>;
}

export type PhysicsChainFactory = (spec: PhysicsChainSpec) => PhysicsChain;

/** 3. 五阶段可打断技能协程契约：严格分离“施法在途瞬态道具”与“施法后驻留世界的随页印记” */
export interface WorldDecalSpec {
  readonly id?: string | undefined;
  readonly platformId: EntityId;
  readonly ttlSec: number; // 技能协程结束后继续在目标平台上驻留并渐隐的时长（上限池 16 个 FIFO，unmount/关闭特效即刻清空）
  /** 绘制于 fxUnder 层，ctx 已预置视口坐标并裁剪到 platformRect（随嵌套滚动实时更新） */
  render(ctx: CanvasRenderingContext2D, platformRect: Rect2D, ageSec: number, alpha: number): void;
}

export interface SkillRenderLayer {
  /** 绘制于 fxOver 层（躯体之上）；返回本帧内容包围盒，供画布按需扩缩，返回 null 表示本帧无内容 */
  renderForegroundProps?(ctx: CanvasRenderingContext2D, snapshot: PageSnapshot, viewport: PetWorld['viewport']): Rect2D | null;
  hitTestProp?(x: number, y: number): boolean; // 允许用户点击/拍打正在把玩的刚体字块或长舌头
}

/** 技能使用的效果通道等级（第 5.2 节）；声明所需最高等级，环境不允许时协程自动走更低等级分支 */
export type EffectTier = 'overlay' | 'composite' | 'proxy';

export interface SkillExecutionContext {
  readonly signal: AbortSignal;
  readonly world: PetWorld;
  readonly locomotion: LocomotionAdapter;
  readonly puppet: PuppetAdapter;
  readonly targetPlatformId: EntityId | null;
  /** 本次施放来源：自主或用户点播（第 5.8 节） */
  readonly origin: 'auto' | 'user';
  /** 起手那一刻脸上是什么表情：因为害怕、生气才演的，收尾就别欢呼 */
  readonly mood?: string | undefined;
  /** 目标平台的材质反应（弹性上限、音色、印记风格），由引擎查表给出 */
  readonly response: MaterialResponse | null;
  setStage(stage: 'approach' | 'windup' | 'sustain' | 'resolve'): void;
  setPoseAndExpr(pose: string, expression?: string): void;
  setPaletteOverride(rgb: readonly [number, number, number] | null): void;
  /** 注册施法期间瞬态前景道具（长舌头/手中字块），协程结束或 abort 自动销毁 */
  registerRenderLayer(layer: SkillRenderLayer): () => void;
  /** 投射施法完成后继续驻留平台表面的随页印记（荧光划线/印章/蜕皮），独立按 ttlSec 渐隐消散 */
  spawnDecal(decal: WorldDecalSpec): () => void;
  /** 当前允许的最高效果等级（受 domEffects 策略、减动效、目标能力与安全裁决共同决定） */
  readonly allowedTier: EffectTier;
  waitSeconds(sec: number): Promise<void>;
  waitUntilArrived(timeoutSec: number): Promise<boolean>;
  /** 等待躯体动画发出指定接触标记，使“脚落下的那一帧”按钮才下沉 */
  waitForMarker(marker: ContactMarker, timeoutSec: number): Promise<boolean>;
}

export interface SkillDefinition {
  readonly meta: PetSkillMeta;          // meta.maxTier 即该技能最高效果等级
  /** 用到的互动动词（第 5.7 节）；引擎据材质反应表判断某个平台能否作为目标 */
  readonly verbs: ReadonlyArray<InteractionVerb>;
  /** 自主施放或自动选目标时调用：返回最佳目标与效用分 */
  scoreSuitability(snapshot: PageSnapshot, loco: LocomotionSnapshot): { readonly targetId: EntityId | null; readonly score: number };
  /**
   * 选目标模式下逐个过滤候选（在材质反应表过滤之后），返回 false 时附带给用户看的原因键。
   * picking：访客正在挑目标、要给候选画框时，附上宠物这会儿的状态，好只框这会儿真做得到的；按 id 直接点名施放时缺省
   * （那一块可能正滚进画面，先接下来再说）。linesOf 同时附上，和技能自己动手时问的 DomSandbox.textLines 是同一个：
   * 快照里的 lines 只是个大概，哪些字真认得出一行行来要问它
   */
  canTarget?(platformId: EntityId, snapshot: PageSnapshot, picking?: LocomotionSnapshot, linesOf?: (id: EntityId) => ReadonlyArray<Rect2D>): true | { readonly reasonKey: string };
  /**
   * 动手之前会先从目标上走下来（隔着一段距离吐舌头够它这类）：访客点名的目标正好是它脚下那块时也接，
   * 不按“我正站在它上面”挡回去。实现者要自己保证：没走下来就不动目标
   */
  readonly leavesTarget?: boolean | undefined;
  /**
   * 自主施放时答的是访客做的一件事（换了一页、离开又回来），不是读着读着停下来。这样的事难得一回，错过就没了：
   * 回应的间隔只和上一件事比，不因为刚划过一行重点就不理
   */
  readonly answersEvent?: boolean | undefined;
  execute(ctx: SkillExecutionContext): Promise<void>;
}

export interface SkillReadiness {
  readonly meta: PetSkillMeta;
  readonly ready: boolean;
  readonly bestTargetId: EntityId | null;
  readonly score: number; // scoreSuitability 结果，[0, 1]
  /**
   * 正好能回应访客刚做的事（适合度 ≥ 0.8，回应的间隔也够了）。ready 为 false 时也能施放：
   * 它刚自己耍过把戏，不耽误回应访客。只给触发型意图用；自己想耍的仍看 ready
   */
  readonly answers?: boolean | undefined;
}

/** 4. 纯大脑决策契约 */
export type BrainDecision =
  /**
   * gaze：冲着哪一点做，眼睛也看着那儿。挥手（wave）、欢呼（cheer）的，和写了 turn 的，背对着那一点会先转过身来再做。
   * once：只从头演一遍，演到一半被别的姿势打断就作罢，不从头再来
   */
  | { readonly type: 'pose'; readonly pose: string; readonly expression: string; readonly gaze: { readonly x: number; readonly y: number } | null; readonly durationSec: number; readonly turn?: boolean | undefined; readonly once?: boolean | undefined }
  | {
      readonly type: 'navigate';
      readonly targetPlatformId: EntityId;
      readonly speed?: 'walk' | 'run' | undefined;
      readonly expression?: string | undefined;
      /** 非去不可（躲开留白区、站长点名）：别无他路时可以走出画、再从顶上落回。闲逛默认不这么走，到不了就换个去处 */
      readonly viaOffscreen?: boolean | undefined;
      /** 停在台面的哪一处（0 – 1，从左到右）；缺省是中间 */
      readonly anchorRatio?: number | undefined;
      /** 停在离这个横坐标（视口像素）最近、站得下的地方。例如去找同伴时停在它跟前（见 LocomotionAdapter.navigateToPlatform 的 x） */
      readonly x?: number | undefined;
    }
  | { readonly type: 'wanderPlatform'; readonly offsetRatio: number; readonly speed?: 'walk' | 'run' | undefined }
  | { readonly type: 'peek'; readonly occluderId: EntityId; readonly durationSec: number }
  | { readonly type: 'castSkill'; readonly skillId: string; readonly targetPlatformId: EntityId | null }
  | { readonly type: 'sleep' };

/**
 * 大脑只产出“想做什么”。隐私禁区回避、弹窗退让、拖拽等不可绕过行为由内核 SafetyGovernor 裁决（第 7.2 节），
 * 在 Mind 之前执行并可覆盖其决策——任何自定义或 AI 大脑都无法绕过。
 */
export interface MindAdapter {
  restoreMemory(data: unknown, nowMs: number): void;
  /** 漫游入场时接上另一个标签页的实时内驱（第 6.2 节交接包 liveDrives，已钳制到 0..100）；未实现时沿用本页记忆 */
  adoptLiveDrives?(drives: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number }, annoyance?: number): void;
  /** 这一页安排了亮相（站长标的 hostCue）：从上一页、别的标签页过来的，也在页面上出场，不从屏幕边上跳进来。不实现就是没有 */
  staged?(snapshot: PageSnapshot, scale?: number): boolean;
  /** 停着的这段时间，记忆在别处变过：换成新的，手上正做的事不打断。不实现时改用 restoreMemory */
  refreshMemory?(data: unknown, nowMs: number): void;
  serializeMemory(nowMs: number): unknown;
  resetMemory(): void;
  onInteraction(event: StageInteractionEvent, loco: LocomotionSnapshot): void;
  onHostCue(cue: string, platformId: EntityId | null): void;
  /**
   * 被点名演技能（访客点播、导演）：睡着的话醒过来，接着就演；不伸懒腰、不说起床的话（技能马上要用身子和嘴）。
   * 不实现时由 createModularPet 只收起睡姿，大脑的睡眠状态照旧。
   * `stay`：就是有人要它醒着（菜单“醒醒”、“过来”），接下来一阵子不再自己睡下，夜里也一样
   */
  wake?(stay?: boolean): void;
  /**
   * 访客、站长叫它睡（菜单“睡觉”）：当作自己睡下了，睡到被碰醒、被点名，或睡够一小觉。
   * 不实现时只摆出睡姿，大脑下一个决定就会把它叫起来
   */
  sleep?(): void;
  /**
   * 刚才那个决定身子没照办：没有路过去、没有地方躲、要去的地方就在脚边。身子一动没动，还摆着原来的姿势；
   * 大脑该当没起过这个念头，不接着以为自己在路上。不实现时大脑自己从运动快照里看出来
   */
  refused?(decision: BrainDecision): void;
  /**
   * 这会儿肯不肯应访客的双击去演把戏：刚被叫醒还没醒透、摔得正晕、正生着气的不肯，双击就只当又戳了它一下。
   * 菜单里点名要的不问，照演。不实现时一律肯
   */
  receptive?(): boolean;
  step(dt: number, ctx: {
    readonly snapshot: PageSnapshot;
    readonly loco: LocomotionSnapshot;
    readonly peers: ReadonlyArray<PetPeerInfo>;
    readonly localHour: number;
    readonly reducedMotion: boolean;
    /** 技能就绪表：由 SkillRunner 综合冷却、SkillFrequency、静默时机、打扰配额与安全裁决算好（第 5.8 节）；大脑只选不执行 */
    readonly availableSkills: ReadonlyArray<SkillReadiness>;
    /**
     * 头顶这会儿放得下这句台词（词典键）吗：放不下的气泡不会显示，免得压着网页上的字。给了 x，就是沿脚下这块台面走到那儿时放不放得下。
     * 只说一次的话先问一声；没给这一项就当放得下
     */
    readonly roomToSpeak?: ((key: string, x?: number) => boolean) | undefined;
    /** 身子这会儿正演着把戏（走过去的那一段也算）：想打的招呼等它演完。没给这一项时大脑按自己施放的时刻估 */
    readonly performing?: boolean | undefined;
    /** 刚好好演完一出（这一帧才报一次）：收尾时脸上是什么表情。大脑让那股得意、害羞再留一会儿，不当场若无其事 */
    readonly acted?: string | null | undefined;
    /** 访客正开着它的菜单、正替它挑地方（PetWorld.choosing）：别起走开、表演、打招呼的念头，起了身子也不照办 */
    readonly choosing?: boolean | undefined;
  }): {
    readonly decision: BrainDecision | null;
    /** 本次决策所属的打断级别（第 8.4 节）：0 = P0 拖拽抛掷 … 3 = P3 习惯链 / 巡逻 / 睡眠 / 专属技能；数字越小越紧急，≤ 2 的决策可以打断正在进行的技能 */
    readonly interruptPriority: 0 | 1 | 2 | 3;
    readonly expression: string;
    /** 正对访客刚做的事作出反应（摸它、点它）：这会儿的表情盖过姿势自带的那张脸，坐着、读着时也看得出来 */
    readonly reacting?: boolean | undefined;
    readonly blinkMode: 'fast' | 'normal' | 'slow';
    readonly chainMoodScale: { readonly stiffness: number; readonly amplitude: number };
    /** 想说的台词（宠物词典键，第 2.5.3 节）；词典里没有该键时 createModularPet 静默忽略 */
    readonly say?: { readonly key: string; readonly durationMs?: number | undefined } | null | undefined;
    /** 想发出的微音效（如熟睡被轻抚的呼噜、社交挥手的啾鸣），经 AudioBus 的四重静音礼仪 */
    readonly sound?: SynthSoundPreset | null | undefined;
    readonly inspect: Omit<PetInspectState, 'position' | 'stance'>;
  };
  /**
   * 可选异步规划（外接 AI 大脑等）：由 createModularPet 按节奏调用，结果在后续 step 中被采纳；
   * 超时、断网、非法输出或 signal 中止时一律忽略，宠物继续按同步 step 生活，绝不僵住。
   * 隐私由构造保证：传入的快照只有几何、语义、材质与信号，不含任何页面文字、URL 或输入内容，外接大脑即使把它发往网络也泄露不了页面内容。
   * 外接大脑的网络请求属于宠物作者与站长的选择，官方宠物不使用（第 11.3 节）。
   */
  plan?(ctx: {
    readonly snapshot: PageSnapshot;
    readonly loco: LocomotionSnapshot;
    /** 与 step 相同的技能就绪表：外接大脑同样只能在 ready 的技能中挑选，返回不就绪技能的决策会被丢弃 */
    readonly availableSkills: ReadonlyArray<SkillReadiness>;
    readonly signal: AbortSignal;
  }): Promise<BrainDecision | null>;
}

/**
 * 5. 分层合成管线契约：把躯体、印记池与技能道具按 fxUnder / body / fxOver 落到槽位画布（第 8.1 节）。
 * 由 kit-render-2d 提供 Canvas2DPipeline，kit-render-3d 提供 WebGLBodyPipeline（body 用 WebGL2，fx 层仍走 2D）。
 */
export interface RenderPipeline {
  /** 返回 body 层的 WebGL2 上下文（2D 管线为 null），createModularPet 随后把它交给 PuppetAdapter.mount */
  mount(surfaces: SlotSurfaces, viewport: PetWorld['viewport']): { readonly gl: WebGL2RenderingContext | null };
  render(frame: {
    readonly puppet: PuppetAdapter;
    readonly loco: LocomotionSnapshot;
    readonly snapshot: PageSnapshot;
    readonly decals: ReadonlyArray<{ readonly spec: WorldDecalSpec; readonly ageSec: number; readonly alpha: number }>;
    readonly props: ReadonlyArray<SkillRenderLayer>;
    readonly viewport: PetWorld['viewport'];
  }): void; // 隐私面纱由舞台以槽位容器 opacity 统一施加（第 7.2 节），管线无需感知
  dispose(): void;
}

/** 四维正交零耦合组装配置：由 @pawge/kit-skills 的 createModularPet(config) 粘合为标准 PetModule */
/** 宠物音色：pitch 音高倍率、brightness 明亮度倍率（第 6.3 节，例如书签精灵 1.0 / 1.2） */
export interface PetVoice {
  readonly pitch: number;
  readonly brightness: number;
}

/** 碰它时的一声：音色与响度（0 – 1） */
export interface PetTouchSound {
  readonly preset: SynthSoundPreset;
  readonly volume?: number | undefined;
}

export interface ModularPetConfig {
  readonly meta: PetMeta;
  readonly character: CharacterSpec; // 第 2.4 节
  readonly createPuppet: (variantId: string) => PuppetAdapter;
  readonly createLocomotion: () => LocomotionAdapter;
  readonly createMind: () => MindAdapter;
  readonly createRenderPipeline: (variantId: string) => RenderPipeline; // 按方案的 renderMode 返回 2D 或 WebGL2 管线（换皮时重建）
  readonly skills?: ReadonlyArray<SkillDefinition> | undefined;
  /**
   * 姿态个性化（第 2.5.2 节）：大脑或引擎要求某个通用姿态时，按概率换成宠物的私有姿态，
   * 例如 `{ sleep: [['x-curlSleep', 0.7]] }`。每条决策只抽一次；概率和不足 1 的部分保留原姿态。
   */
  readonly poseStyle?: Readonly<Record<string, ReadonlyArray<readonly [string, number]>>> | undefined;
  /**
   * 按场合挑姿态（可选，先于 poseStyle）：返回私有姿态名，或 null 交给 poseStyle。
   * 例如书签精灵睡觉时站在卡片上就插进卡片里睡，脚下没有卡片就坐在地上歪着睡着。
   */
  readonly stylePose?: ((pose: string, ctx: { readonly snapshot: PageSnapshot; readonly loco: LocomotionSnapshot }) => string | null) | undefined;
  /**
   * 有头有尾的姿势演完一遍要多久（秒，可选）：大脑给的时长比这短的，照这个摆满，不演到一半就收。
   * 例如书签精灵从卡片里钻出来要 3 秒，大脑只当它伸个 1.6 秒的懒腰
   */
  readonly poseSec?: Readonly<Record<string, number>> | undefined;
  /**
   * 从这个姿势站起来要多久（秒，可选）：坐着、趴着时要去别处，先站起来（姿势换回 'idle'），这么久以后才迈步。
   * 缺省时直接就走。四条腿的宠物坐下、起来都要挪脚，边起边走就成了贴着地滑
   */
  readonly riseSec?: Readonly<Record<string, number>> | undefined;
  /**
   * 没有特别要看的时，眼睛跟着指针（可选，缺省 true）。眼睛看不见、只能转头转身的宠物关掉它，不然像被鼠标牵着转；
   * 点它、朝它挥手这些时候，照样看过来
   */
  readonly watchesPointer?: boolean | undefined;
  /** 被用力扔出去、摔在画面里：先照这个姿势趴这么久（秒），再爬起来晕（可选；缺省时直接站着晕） */
  readonly knockedDown?: { readonly pose: string; readonly sec: number } | undefined;
  /** 访客碰它时身子发出的声音（可选）：点一下、摸一下。缺省时点着不响，摸着打呼噜 */
  readonly touchSounds?: { readonly tap?: PetTouchSound | undefined; readonly pet?: PetTouchSound | undefined } | undefined;
  /**
   * 随了脚下台面的颜色（可选，变色龙）：睡着后 sleepSec 秒内拟态强度从 0 升到 sleepMax，醒来时颜色退回；
   * poses 里的姿态（例如捂眼）一摆出来就按给定强度变成台面的颜色。技能自己的拟态优先。
   */
  readonly surfaceTint?: { readonly sleepSec: number; readonly sleepMax: number; readonly poses?: Readonly<Record<string, number>> | undefined } | undefined;
  /** 宠物音色（第 6.3 节）：叠加到大脑微音效与技能音效的 playPreset 参数上 */
  readonly voice?: PetVoice | undefined;
  readonly preload?: (() => Promise<void>) | undefined;
  readonly migrateMemory?: ((raw: unknown, fromSchemaVersion: number) => unknown) | undefined;
}
