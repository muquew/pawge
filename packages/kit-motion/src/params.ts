/**
 * 基准手感参数（蓝图 8.3 表格）。位移类量在使用时乘以 viewport.scale；
 * 全局视口坐标本身从不乘除 scale（蓝图第 2 章坐标不变量）。
 */
export interface MotionParams {
  /** 跳跃与自由落体重力加速度，px/s² */
  readonly gravityPx: number;
  readonly walkSpeedPx: number;
  readonly runSpeedPx: number;
  readonly climbSpeedPx: number;
  /**
   * 倒挂时身子整个往下垂多少（占身高）：0 = 站立时头顶那条线对齐卡片下沿。
   * 尾巴画在头顶线上面一截的宠物用它把尾巴的弯钩放到下沿上，不然钩子浮在卡片里面、没勾着东西
   */
  readonly hangDropRatio: number;
  /** 单次常规起跳最大垂直高度 = 该倍数 × heightPx × scale */
  readonly maxJumpHeightRatio: number;
  /** 抛掷空阻：每个 120Hz 子步的水平速度衰减比例（只作用于被抛出的飞行，受控跳跃不受影响） */
  readonly airDrag: number;
  readonly wallBounce: number;
  readonly floorBounce: number;
  /** 落地速度超过该值（px/s）才触发二次小弹跳 */
  readonly floorBounceMinVy: number;
  readonly squashStiffness: number;
  readonly dragSwingGain: number;
  readonly dragSwingMaxRad: number;
  /** 多宠软排斥距离 = 该值 × scale */
  readonly peerSpacingPx: number;
  /** 离屏超过该秒数后回归 */
  readonly offscreenReturnSec: number;
  /** 步行 / 奔跑的自动选择阈值：访客、站长、技能让它去的地方，直线距离超过它就跑（设成 Infinity 则只在指令要求时跑）。自己闲逛总是走着去 */
  readonly runDistancePx: number;
  /**
   * 视口左右两边算不算平常的路。视口边上什么也没画，在真实页面上贴着它爬像是扒着空气：
   * 官方宠物关掉，只爬元素自己看得见的侧边（底色、描边）；别无他路时（落在视口底边、页面内容够不着）从屏幕侧边走出去、再从顶上落到目标台面。
   */
  readonly climbViewportWalls: boolean;
  /** 爬不爬卡片的侧边；不会爬的宠物（狗）设成 false：够不着的地方从屏幕侧边走出去、再从顶上落下来 */
  readonly climbCards: boolean;
  /** 走、跑一个步态周期迈出多远（占身高）：按动画里脚掌贴地时挪的距离填，脚才不打滑 */
  readonly strideRatio: number;
  readonly runStrideRatio: number;
  /** 起步、停步的快慢，px/s²：慢慢提起速度，到站前慢慢收住。0 = 一步就到全速、一步就站住 */
  readonly accelPx: number;
  /**
   * 页面一下跳了老远（滚轮、翻页键、页内链接）、把它站的台面连同它一起带出画面时：留在原来的屏幕位置上往下掉（true），
   * 还是跟着台面出画、由离屏回归把它落回来（false）
   */
  readonly dropOnJumpScroll: boolean;
  /**
   * 页面还在滚（台面这么多秒内还在动）时，站着的宠物跟着脚下的台面走（像站在纸上），不往下掉、不提前跳开；
   * 滚停了再看要不要挪回画面。被带出画的从屏幕边跳回来。0 = 不等，台面一被带走就处理（dropOnJumpScroll 等照旧）
   */
  readonly scrollSettleSec: number;
}

export const MOTION_PARAMS: MotionParams = {
  gravityPx: 1800,
  walkSpeedPx: 95,
  runSpeedPx: 220,
  climbSpeedPx: 80,
  hangDropRatio: 0,
  maxJumpHeightRatio: 2.2,
  airDrag: 0.015,
  wallBounce: 0.42,
  floorBounce: 0.25,
  floorBounceMinVy: 650,
  squashStiffness: 180,
  dragSwingGain: 0.00045,
  dragSwingMaxRad: 0.66,
  peerSpacingPx: 72,
  offscreenReturnSec: 0.8,
  climbViewportWalls: true,
  climbCards: true,
  strideRatio: 0.6,
  runStrideRatio: 0.6,
  accelPx: 0,
  runDistancePx: 400,
  dropOnJumpScroll: true,
  scrollSettleSec: 0.25,
};

/** 固定物理子步（蓝图 8.3）：内核已把 dt 钳制到 ≤ 1/15s，故单帧至多 8 子步 */
export const FIXED_DT: number = 1 / 120;

/** 抛掷速度上限，防止异常指针采样把宠物甩出数千像素 */
export const MAX_THROW_SPEED: number = 2400;

/** 四段攀爬中“扣住”与“翻上”两段的时长（秒） */
export const CLIMB_LATCH_SEC: number = 0.18;
export const CLIMB_CREST_SEC: number = 0.32;

/** 跳跃弧线在必需高度之上额外留出的净空（× heightPx × scale） */
export const JUMP_CLEARANCE_RATIO: number = 0.35;
/** 单次跳跃的最大水平距离（× heightPx × scale） */
export const MAX_JUMP_DISTANCE_RATIO: number = 6;
/** 攀爬时元素侧壁底端离起点台面的最大悬空（× heightPx × scale），超过就够不着 */
export const CLIMB_REACH_RATIO: number = 0.6;
