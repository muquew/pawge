import type { EntityId, LocomotionAdapter, LocomotionComposure, LocomotionSnapshot, PageSnapshot, PetPeerInfo, PetWorld, Rect2D } from '@pawge/contracts';
import { planAirTour, planLanding, type AirTour } from './air-tour.js';
import { Bed, carryX, clipOf, spanOf, type Span } from './bed.js';
import { arcAt, headFits, inFrontOf, peekSpot, type PeekBody } from './den.js';
import { clamp } from './math.js';
import { CLIMB_CREST_SEC, CLIMB_LATCH_SEC, FIXED_DT, JUMP_CLEARANCE_RATIO, MAX_THROW_SPEED, MOTION_PARAMS, type MotionParams } from './params.js';
import { planPath, solveJump, THROUGH_HOP_RATIO, VIEWPORT_WALL_HUG, WALL_LEAP_CLEARANCE_RATIO, WALL_LEAP_RISE_RATIO, type PathStep } from './planner.js';
import { reservePerch, SmartSpawnSolver, type SpawnPoint } from './spawn.js';
import { footing, overrides, reshuffled } from './reshuffle.js';
import { bottomBars, findPlatform, HAIRLINE_PX, hasLedge, HEAD_CUT_PX, headerStack, isBox, isWords, levelAt, nearestStandX, pastBackdrops, roomBeside, segmentAt, standable, surfaceBelow, surfacesOf, topAt, withHeadroom, wordRects, type Platform } from './surfaces.js';

/** 手捏在身上哪儿（相对 heightPx） */
export interface HoldAt {
  readonly up: number;
  readonly side: number;
}

export interface MotionLocomotionOptions {
  /** CharacterSpec.heightPx（scale = 1 时的站立高度） */
  readonly heightPx: number;
  /** 碰撞身宽 / 身高，默认 0.75 */
  readonly widthRatio?: number | undefined;
  /** 覆盖基准手感参数（宠物个性化调手感用；默认即蓝图 8.3 表格） */
  readonly params?: Partial<MotionParams> | undefined;
  /** 随机源（出生选址、软排斥抖动）；测试可注入种子随机 */
  readonly random?: (() => number) | undefined;
  /**
   * 步行时的速度节奏：按步态相位（0–1）给出速度倍数，例如变色龙迈一步、晃两下再迈下一步。
   * 只作用于步行（奔跑、离场冲刺不受影响）；结果钳在 0.15–2 之间，保证不会停住不走
   */
  readonly walkPulse?: ((gaitPhase: number) => number) | undefined;
  /**
   * 画出来的身体有多大（相对 heightPx）：above 从脚底往上多高、halfWidth 左右各多宽（书签精灵连回形针比身高高三成）。
   * 只用来挑“站上去身子不压字、不跨在卡片边上”的台面（withHeadroom）；碰撞、间距仍按 heightPx / widthRatio。
   * 默认与碰撞框相同（1、widthRatio / 2）
   */
  readonly paintBox?: { readonly above: number; readonly halfWidth: number } | undefined;
  /**
   * 会从卡片上沿后面探头偷看（相对 heightPx）：sink 是探头时脚比上沿低多少，show 是 'peek' 姿态从上沿露出来多高。
   * 给了它，enterPeek 就跳到卡片后面、扒着上沿露个头：上面空得下一个头就行，不必站得下整个身子，普通网页上的卡片多半都行。
   * 不给就只从卡片侧边探头，那得有另一块台面正好从卡片后面穿过，普通网页上很少见
   */
  readonly peekOver?: { readonly sink: number; readonly show: number } | undefined;
  /**
   * 被拎起来时手捏着身上的哪儿（相对 heightPx）：up 从脚底往上多高，side 朝它面对的方向偏多少（负的偏向身后）。
   * 画成被捏着尾巴尖倒吊着的，给尾巴尖的位置，指针就落在尾巴尖上。只管拎着时身子吊在指针下面多低；落地仍按脚算。
   * 默认 { up: 0.5, side: 0 }：捏着身子正中。画出来的大小不跟着 scale 一点点变的（像素画每格取整）给一个按 scale 算的函数
   */
  readonly holdAt?: HoldAt | ((scale: number) => HoldAt) | undefined;
}

type Stance = LocomotionSnapshot['stance'];

/** 躲在卡片后面（#den）：t 是蹲下来多久了；look 是多久没看头挡没挡着字了；sunk 是身子沉下去了几成，0 站在上沿上，1 整个藏住 */
interface Den {
  readonly id: EntityId;
  t: number;
  look: number;
  sunk: number;
  /** 正跳进去（to 为 null）、正从后面跳出来到 to 上：dx 是落点离那块台面左边多远，u 是跳了几成 */
  leap: { readonly from: { readonly x: number; readonly y: number }; readonly to: EntityId | null; readonly dx: number; readonly rise: number; readonly sec: number; u: number } | null;
}

/** 被用力扔出去、或者从窗口底边掉出去的这一趟（见 LocomotionSnapshot.flung） */
interface Fling {
  phase: 'flying' | 'out' | 'peeking' | 'back';
  /** 被用力扔的；false 是脚下没了、松手时底下什么也没有，自己掉出去的 */
  readonly thrown: boolean;
  /** 这一步过了多久（秒） */
  t: number;
  /** 从哪条边出去的 */
  edge: 'left' | 'right' | 'bottom';
  /** 在外面缓多久（秒） */
  away: number;
  /** 从哪儿探头、跳到哪块台面的哪一点（dx 离台面左边多远）；raw：那一点压着字，照原样的台面认 */
  entry: { readonly edge: Fling['edge']; readonly id: EntityId; readonly dx: number; readonly raw?: boolean } | null;
  /** 头探出来几成 */
  shown: number;
  /** 看见访客的手在旁边，缩回去过几回 */
  ducks: number;
  /** 正从哪儿探头：对着的那块忽然去了别处，还在原处缩回去 */
  at?: { readonly x: number; readonly y: number } | undefined;
}

/** 是访客弄出去的：扔的，或者拎到窗口左右边外面松的手。自己掉出去的都从底边走 */
const byVisitor = (f: Fling): boolean => f.thrown || f.edge !== 'bottom';

interface Phys {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: -1 | 1;
  gait: number;
  stance: Stance;
  anchor: EntityId | null;
  squash: number;
  squashV: number;
  tilt: number;
  tiltV: number;
}

/** 站在台面的哪一处：最长那一截上的几成（anchorRatio），或离某一点最近、站得下的地方（离台面左边多远，台面挪了跟着挪） */
type Spot = number | { readonly dx: number };

type Nav =
  /** back：脸还朝着原来那边，倒着走 */
  | { readonly kind: 'point'; readonly x: number; readonly speed: number; readonly back?: boolean }
  | {
      readonly kind: 'platform';
      readonly id: EntityId;
      readonly anchorRatio: Spot;
      readonly preferClimb: boolean;
      readonly speed: number;
      readonly exactX: number | null;
      /** 别无他路时可以走出画再从顶上落回（PathStep 'reenter'） */
      readonly viaOffscreen: boolean;
      /** 自己闲逛（大脑挑的去处）：同伴挡在路上、又跳不过去，就不去了 */
      stroll?: boolean;
      /** 只是换个看得见的地方站（被滚走、被页头盖住）：跳上那块台面就算到了，落点站得下就不再走到原定的那一点 */
      anywhere?: boolean;
      replans: number;
      /** 在画外（或只探出半截、脚不在可见区里）时规划不通：原地等着，看门狗把它直接落进画面、落到目标上，落地后再规划 */
      enter?: boolean;
    };

interface Flight {
  /** 受控跳跃的目标平台；被抛出或自由下落时为 null，目标半路没了也清成 null */
  targetId: EntityId | null;
  /** 上一步目标台面顶边在哪儿：页面滚动时弧线跟着它挪 */
  targetTop?: number | undefined;
  /** 被用户抛出：受空阻、可高速落地二次弹跳 */
  readonly thrown: boolean;
  /** 滑翔：重力打折（默认 1） */
  readonly gravityScale?: number | undefined;
  /** 滑翔途中只落在目标台面上，飞过别的卡片不停；越过目标下沿后恢复正常落地 */
  onlyTarget?: boolean | undefined;
  /** 穿台下落：不再落回刚离开的这张台面 */
  readonly passThroughId?: EntityId | undefined;
  /**
   * 穿台下落只落在这条线以下：起跳前那一下轻跳会越过离开的台面上方几像素的另一层（窗口顶边下面紧挨着的地址栏），
   * 落回去就成了两层之间来回弹
   */
  readonly landBelowY?: number | undefined;
  /** 正从屏幕侧边跳出画面（#hopOut）：不被视口两边弹回来 */
  readonly leaving?: boolean | undefined;
  /** 从顶上离开：往上蹦到这个高度（页头下沿、窗口顶边），整个身子都看不见了就停在上面等着回来（见 #leaveByTop） */
  readonly upTo?: number | undefined;
  /** 在顶边上面等着：不往下掉 */
  readonly still?: boolean | undefined;
  /** 自由下落也只按宽敞视图接住（身子会压字、跨卡片边的那截不落），接不住就落在窗口下沿上 */
  readonly roomy?: boolean | undefined;
  /** 预定落点按原样台面接住：宽敞视图里那块台面被切掉了（站上去身子会压到字），但访客刚把它放下，总得有个地方落 */
  readonly raw?: boolean | undefined;
  /** 滑翔（glideTo）：别的移动指令、endGlide 能叫停它 */
  readonly glide?: boolean | undefined;
  /** 滑翔要停在哪儿（离目标台面左边多远）：挨着台面时还差的那一点滑过去 */
  restDx?: number | undefined;
  /** 滑翔时先在空中兜一圈：飞到第几秒、随页面滚动挪了多少、落在台面的哪一处（glideTo 的 anchorRatio）、
   * 照着什么样的窗口和卡片排的航线（tourFrame） */
  tour?: { path: AirTour; t: number; shift: number; readonly ratio: number; frame: TourFrame; landing?: boolean } | undefined;
}

/** 排航线时窗口和要落的卡片在哪儿：有一样变了，就再看看剩下的航线还行不行 */
interface TourFrame {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly goalX: number;
  readonly goalWidth: number;
}
const tourFrame = (vis: Rect2D, goal: Rect2D): TourFrame => ({ left: vis.x, right: vis.x + vis.width, top: vis.y, goalX: goal.x, goalWidth: goal.width });

/**
 * 倒挂在台面下沿：从上沿一端扣住侧边 → 爬下侧边 → 沿下沿挪到挂点 → 挂住（随页面滚动）；
 * 收到别的移动指令时原路返回：沿下沿挪回侧边，再按普通攀爬翻上台面
 */
/** 从画外回来的落点：从哪儿（x、y）进、有没有起跳速度（从侧边、底边跳进来），从顶上落的给出要落的台面 */
interface Entry {
  readonly x: number;
  readonly y: number;
  readonly cost: number;
  readonly side: { readonly sx: number; readonly vx: number; readonly vy: number; readonly id: EntityId } | null;
  readonly id?: EntityId;
}

interface Hang {
  readonly id: EntityId;
  /** 从哪一侧下去：-1 左侧边，1 右侧边 */
  readonly side: -1 | 1;
  /** round / unround：在底角上绕过去，身子从侧边荡到下沿底下、再荡回来 */
  phase: 'latch' | 'down' | 'round' | 'under' | 'hold' | 'back' | 'unround';
  t: number;
  /** 挂点相对台面左缘的横向偏移 */
  readonly dx: number;
  /** 翻过边沿要多久：离边沿还远（同伴挡着、没走到头）就照走路的快慢过去，不一眨眼平移过去 */
  readonly latchSec: number;
  /** 上一子步台面的顶边：页面滚动时身子跟着上下走（爬下侧边途中也是） */
  lastTop?: number;
}

interface Climb {
  phase: 'latch' | 'climb' | 'crest';
  t: number;
  readonly toId: EntityId;
  /** 元素侧壁：-1 爬左壁（人在墙左侧），1 爬右壁 */
  readonly side: -1 | 1;
  /** 爬视口侧壁时：墙在哪边、侧跃落点相对目标 rect.x 的偏移；crest 段换成侧跃 */
  readonly wall: { readonly which: 'left' | 'right'; readonly landDx: number } | null;
  /** 上一子步目标台面的顶边：页面滚动时宠物跟着墙一起移动 */
  lastTop?: number;
  /** 翻上台面（crest）开始时脚的高度：身子从侧边上慢慢翻到台面上，不一下跳上去 */
  crestY?: number;
}

/** 有人在等它（技能、点名要它去某块台面）时，出了画多久（秒）就落回来：不让访客干等离屏回归的那 2.5 秒 */
const WANTED_RETURN_SEC = 0.4;

/** 从底边下面跳上来，一路空着就算近的台面最多离底边几个身高（再高也能跳，只是算远一些） */
const BELOW_ENTRY_REACH = 2.6;
/** 从可见区顶边掉下来落回的额外代价（px）：同样近时先从侧边、底下跳进来 */
const TOP_DROP_COST = 400;
/** 被吸顶页头盖住（只露出脚）多久就挪出来（秒） */
const COVERED_RETURN_SEC = 0.8;
/** 网页重新摆过，原地换上来的那张和原来的位置、大小差在这么多以内（px），就接着爬那张、挂在那张下面 */
const REPLACED_PX = 4;
/** 站的台面滚到页头底下（或可见区上面）多久就挪出来（秒）：比滚动的一帧长一点，滚动来回抖一下不算 */
const CARRIED_DROP_SEC = 0.12;
/**
 * 脚被带到可见区顶边上面不超过这么多个身高、或可见区高的这么多比例，才算“刚被滚走”（手机上平滑滚一下半屏，
 * 一眨眼就出去两三百像素）；再远是一下跳滚了老远，按出画再落回处理
 */
const CARRIED_MAX_RISE = 2;
const CARRIED_MAX_RISE_VIEW = 0.35;
/** 站的台面一子步就挪了可见区高的这么多：是跳着滚过去的（锚点链接、翻页键），不算“刚被滚走” */
const CARRIED_JUMP_VIEW = 0.4;
/** 脚露着、只有头顶伸进吸顶页头底下（页面停在那儿）：站多久就挪到别处（秒） */
const HEAD_UNDER_SEC = 1.1;
/** 访客把它放在头顶伸出窗口顶边、伸进页头底下的地方：切掉的不到身高的这么多，就还看得见它的脸 */
const PUT_HEAD_CUT = 0.25;
/** 闲着回画面前再随机多等 0–RETURN_JITTER_SEC 秒：两只一起被滚走时不同一帧回来、落在同一处叠成一团 */
const RETURN_JITTER_SEC = 0.6;
/** 躲在卡片上沿后面（#den）：从站着到整个藏住用多久；藏多久才探头；探头出来比缩回去慢（都按整个身高算） */
const DEN_SINK_SEC = 0.35;
const DEN_HIDE_SEC = 0.8;
const DEN_RISE_SEC = 1.1;
/** 探着头时每隔多久看一眼头有没有挡着字 */
const DEN_LOOK_SEC = 0.5;
/** 往卡片后面跳：最远横着、竖着几个身高；弧线多高（横着跳多远的倍数）；离得远的先走过去，最多走几个身高 */
const DEN_LEAP_DX = 6;
const DEN_LEAP_DY = 10;
const DEN_LEAP_ARC = 0.22;
const DEN_WALK_MAX = 8;
/** 从后面出来：最远横着跳几个身高 */
const DEN_OUT_MAX = 10;
/** 同伴挡在路上、离它不到这么多个间距时跳过去 */
const PEER_HOP_START = 0.9;
/** 同伴朝同一边走、快过这么多（px/s，× scale）：跟在它后面走，不追上去、也不从会动的身上跳。只是挪开一步让路的（REPEL_SPEED）不算 */
const PEER_GOING_PX = 55;
/** 同伴走得多快，按这么久（秒）的平均算：有的宠物一步一停 */
const PEER_PACE_SEC = 0.25;
/** 从同伴头上越过时，脚至少离它的脚这么高（占它的身高）；一跳最多拱这么高（身高的倍数），从低到高试 */
const PEER_CLEAR = 0.6;
const PEER_HOP_RISES = [JUMP_CLEARANCE_RATIO, 0.6, 0.9, 1.2] as const;
/** 穿过脚下的台面往下落时，为了避开同伴，最多横着挪几个身高 */
const DROP_ASIDE = 1.5;
/** 同伴挡在路上，跳不过去、也没有别的走法：在它跟前最多等这么久（秒），它不让开就不去了 */
const PEER_WAIT_SEC = 1.5;
/**
 * 闲着的两只近到应有间距的这么多才开始挪开，一挪就挪到应有的间距。比停在同伴跟前的距离（PEER_HOP_START）近：
 * 同伴只是走到旁边、或换了个宽一点的姿势，坐着的不用起身
 */
const EDGE_AWAY_RATIO = 0.8;
/** 刚走到、刚给同伴让过一步，先站住这么久（秒）再让：不然同伴一挪它就跟着挪一步，看着像在抽动 */
const EDGE_PAUSE_SEC = 0.6;
/** 在脚下这块台面上从一头滑翔到另一头，至少要隔这么多个身高 */
const GLIDE_SAME_MIN = 2;
/** 直接滑过去时横着至少走落差的这么多倍：往上、往下（往下俯冲可以陡一些，窗口最窄的手机上横着就这么点地方） */
const GLIDE_SLOPE_MIN = { up: 0.5, down: 0.33 } as const;
/** 纸飞机的机身（× 身高）：从中间往两边多宽、多高 */
const PLANE = { half: 0.6, tall: 0.65 } as const;
/** 横着竖着都和同伴叠了它的这么大一块，就算从它身上穿过去 */
const PLANE_PAST = 0.35;
/**
 * 大跳（#leapTo）最远横跳几个身高、最高往上跳几个身高；弧顶至少高出起点 / 目标几个身高，横跳每像素再抬高多少。
 * 往上可以跳得很高（从窗口下沿跳回半屏高的卡片上）：看得见的一大跳总比掉出画面、再从别处冒出来好懂
 */
const LEAP_MAX_DX = 10;
const LEAP_MAX_RISE = 10;
const LEAP_MIN_RISE = 0.8;
const LEAP_ARC = 0.3;
/** 别的自己起的跳至少拱这么高 */
const FLAT_ARC = 0.22;
/** 睡下时离台面两头至少这么远（身高的倍数）：整个身子都在台面里，不半个身子悬在角外 */
const SLEEP_INSIDE = 0.5;
/** 让它睡、却一直站不到躺得下的地方：最多挪这么久（秒），之后只要站着就在脚下躺下 */
const LIE_WITHIN_SEC = 6;
/** 躺着时隔多久看一次身上有没有冒出字（秒）；连着这么久都压着，就该起来让开 */
const LIE_CHECK_SEC = 0.25;
const LIE_IN_WAY_SEC = 0.75;
/** 躺着的身子露在外面不到这么多，就算滚出了画面 */
const LIE_SEEN = 0.35;
/** 醒来时床已经滑到滚动区上沿外面：蹦这么一下（px/s，向上） */
const WAKE_HOP_VY = -220;
/** 内层滚动区占到画面的这么多，就当是这一页的主内容区 */
const MAIN_PANE_VIEW = 1 / 3;
/** 台面还在、身子也在它的范围里，只是这一刻没量出能站的那截（页面刚改了大小、边还没重新核对）：等这么久再当踩空（秒） */
const REFLOW_SEC = 0.4;
/** 回画面前同伴正在半空时，最多再等它这么久（秒） */
const PEER_LANDING_WAIT_SEC = 2.5;
/** 同伴落定之后再过这么久（秒）自己才动身：不前脚接后脚 */
const PEER_LANDED_SEC = 0.2;
/** 大跳的弧顶至少比起点高这么多个身高（贴着视口顶、往下跳时） */
const LEAP_MIN_HOP = 0.25;
/** 被页头盖住、又走不出来时，先挑左右这么多个身高以内的台面跳下去（差不多是正下方） */
const LEAP_BACK_SIDE = 3;
/** 回画面、跳回内容上时，落点那截台面已经站着同伴、容不下两只并排：算远这么多（px），先挑别处 */
const PEER_TAKEN_COST = 500;
/** 访客点名的技能让它站到压着字的台面上：到了以后最多待这么久（秒），够把技能演完 */
const CROWD_STAY_SEC = 14;
/** 访客亲手放的：在上面这样的时间里随便多待一会儿（秒），不到点就走 */
const CROWD_STAY_MORE_SEC = 10;
/** 访客放下的地方压着字、旁边一两步就有空地：待这么久、再随便多待这么久（秒），然后才挪过去 */
const PUT_BESIDE_SEC = [2.5, 2] as const;
/** 访客把它放在窗口底边上：像站在任务栏上一样待这么久（秒，[最短, 最长]），再自己跳回内容上 */
const FLOOR_PUT_SEC = [8, 14] as const;
/** 自己要挪地方：先看过去一眼（LocomotionSnapshot.stirring），这么久（秒）以后才动身 */
const NOTICE_SEC = 0.9;
/** 菜单在脚下弹开：看一眼（秒）就让开，几个身高以内跑过去、以内跳过去（再远就换一块台面） */
const LID_LOOK_SEC = 0.35;
const LID_RUN = 0.9;
const LID_LEAP = 5;
/** 刚落下来的：落地那一下站稳了（秒）就挪，不另外看一眼 */
const LANDED_SETTLE_SEC = 0.25;
/** 要动身时同伴正走着、跳着：等它停下，最多等这么久（秒）。一次只动一只 */
const TAKE_TURNS_SEC = 2;
/** 刚回来又被赶走，这么久（秒）以内的都算“接连”：每多一回，多等一会儿才回来，至多多等这么久（秒） */
const RETURNED_LATELY_SEC = 40;
const RETURN_MORE_SEC = 0.9;
const RETURN_MORE_MAX_SEC = 4;
/** 同伴的身子变宽了（趴下来），每秒按宽这么多跟上（px） */
const PEER_WIDEN_PX = 8;
/** 站着起跳以前先蹲一下（秒） */
const GATHER_SEC = 0.18;
/** 往窗口底边跳，最多跳下这么多个身高：再高就从近处的屏幕边走 */
const FLOOR_JUMP_MAX = 4;
/** 松手落下的地方压着字：同一块台面上这么多个身高以内有宽敞的地方，就照样落下去再挪 */
const DROP_SETTLE_REACH = 2.5;
/** 离同伴不到应有间距的这么多：不是挨着，是叠着 */
const ON_PEER_RATIO = 0.8;
/**
 * 站在一起的两只，近到应有间距的这么多才算叠着、要走开一只。比 ON_PEER_RATIO 松一大截：同伴的身子随姿势时宽时窄（丝带飘起来），
 * 两条线一样的话，刚按“站得下”进来的，下一拍就按“叠着”走，走了又回来
 */
const STACKED_RATIO = 0.6;
/** 没处去、要离开画面时：屏幕边在这么多个身高以内就从侧边跳出去 */
const SIDE_EXIT_REACH = 5;
/** 那样往下跳，最多跳下可见区高的这么多 */
const LEAP_BACK_DROP_VIEW = 0.45;
/** 从页头底下往下掉、从可见区顶边落回：最多落这么深（可见区高的比例）。再深就像从半空掉过半个屏幕，改从屏幕边、底边跳进来 */
const TOP_DROP_VIEW = 0.35;
/** 从顶边落得比 TOP_DROP_VIEW 还深时另加的代价：只要能从屏幕边、底边跳进来就不这么落 */
const DEEP_DROP_COST = 2000;
/** 从顶边落要掉过可见区高的这么多：宁可从另一头的底边跳上来（代价 OTHER_EDGE_COST），也不这么落 */
const LONG_DROP_VIEW = 0.6;
const LONG_DROP_COST = 5000;
const OTHER_EDGE_COST = 3000;
/** 出画再落回时沿视口底边最多走几个身高去屏幕边；再远就直接从底边掉出画 */
const REENTER_WALK_MAX = 2;
/** 松手后改跳的台面最远在几个身高之外（横向） */
const DROP_REDIRECT_REACH = 3;
/** 松手后改跳的台面最高比松手处高几个身高 */
const DROP_REDIRECT_RISE = 3;
/** 松手后往下掉超过这么多个身高、一路还要穿过字和卡片的边，就先看看身边有没有能跳上去的 */
const DROP_THROUGH_MIN = 2;
/** 比这（px/s）快的算扔出去的：照抛物线飞，不替访客改落点 */
const DROP_THROWN_SPEED = 500;
/** 比这（px/s）快的是用力扔：飞到哪儿算哪儿，窗口边拦不住它。和内置大脑的 HARD_THROW_SPEED、createModularPet 的 THROWN_DIZZY_SPEED 一致 */
export const FLING_SPEED = 1100;
/** 用力扔下来的，落地弹得高一点，每弹一下横着的速度剩这么多；最后停下以前再贴着台面滑这么久（秒）的路，至多这么多个身高 */
const FLING_BOUNCE = 0.38;
const FLING_KEEP = 0.55;
const FLING_SLIDE_SEC = 0.16;
const FLING_SLIDE_MAX = 0.9;
/**
 * 飞出了窗口：在外面缓这么久（秒，[最短, 最长]）才敢回来看。这么久（秒）以内又被扔出去的，每多一回多躲一会儿，至多躲到 FLING_AWAY_MAX_SEC。
 * 一扔出去就跳回来，等于没扔出去过
 */
const FLING_AWAY_SEC = [3.5, 5.5] as const;
/** 不是扔的、自己从底边掉出去的：定定神就回来，探头也只看一眼 */
const FELL_AWAY_SEC = [0.5, 1] as const;
const FELL_LOOK_SEC = 0.75;
const FLING_AGAIN_SEC = 90;
const FLING_MORE_SEC = 1.6;
const FLING_AWAY_MAX_SEC = 8;
/** 从窗口边探出头来要多久、缩回去要多久、看多久再跳进来（秒） */
const FLING_LEAN_SEC = 0.55;
const FLING_DUCK_SEC = 0.16;
const FLING_LOOK_SEC = 1.7;
/** 探头时访客的手就在这么近（身高的倍数）的地方动着：缩回去，过这么久（秒）再看；至多缩这么多回 */
const FLING_WARY = 2.2;
const FLING_WARY_PX_PER_SEC = 30;
const FLING_WAIT_AGAIN_SEC = 2.2;
const FLING_DUCKS = 2;
/** 从窗口左右边探头时，身子正中离窗口边多远（以画出来的半个身宽计，正的在窗口里面）；从底边探头没说露多少的，露这么多（× 身高，头上戴的另算：不只露个回形针、半只眼睛） */
const FLING_SIDE_SHOW = -0.02;
const FLING_FOOT_SHOW = 0.62;
/** 从窗口边跳回来最远跳几个身高 */
const FLING_ENTRY_REACH = 8;
/** 回来的地方离出去的地方几个身高以内算近；换了一条边的，算远这么多（px） */
const FLING_NEAR = 4;
const FLING_OTHER_EDGE = 5000;
/** 访客刚放下、从窗口底边弹回来时：站上去身子会压到字的、头会伸到页头底下的，各算远这么多（px） */
const OVER_WORDS_COST = 250;
const HEAD_UNDER_COST = 400;
/** 只露出一截、却正在往别处走：给它这么久走出来（秒），走不出来（去处也在页头下面）就照样挪出来 */
const COVERED_WALKING_SEC = 1.2;
/** 落在窗口下沿上（松手落在空处、站的台面被滚走）站这么久（秒）就跳回内容上 */
const FLOOR_LEAVE_SEC = 0.3;
/** 落回、挪回时，台面顶边至少要在视口底边上面这么多（px），脚才看得见 */
const VISIBLE_FEET_PX = 6;
/** 扔出去以后往前推这么多步看落在哪儿（3 秒，比哪一次扔都长） */
const THROW_AHEAD_STEPS = 3 / FIXED_DT;
/** 站上去才认出这块台面整条都压着字：这么久还没有别的安排就换个地方 */
const OFF_WORDS_SEC = 1.2;
/** 身子只擦着字这么一点（按身子的面积算）不算挡着字：没有完全空的地方时可以站 */
const COVER_OK = 0.06;
/** 在画外等了这么久（秒）还没有一处好地方：退一步，身子跨着卡片的边、离窗口底边老远的也站（一样不压字） */
const NOWHERE_SEC = 5;
/**
 * 站在两段字当中的窄缝里：两边的字都只伸进身子外侧这么多（占半个身宽），碰得到的只有胳膊、丝带，压到的就放宽到 COVER_GAP。
 * 两边各擦一点，比靠着一边、把那边几个字母整个挡住好
 */
const ARMS_ONLY = 0.55;
const COVER_GAP = 0.14;
/** 字伸进身子外侧不到这么多（占半个身宽）：碰着的只是胳膊边上的空隙，看不出挡住了什么 */
const BARELY_IN = 0.25;
/** 一小块字（标签、图标按钮）被挡住一半以上就算整个挡住了，占身子再小也不行 */
const HIDDEN_WORD = 0.5;
/** 和同伴叠在一起让不开，等这么久到两倍这么久，其中一只走开 */
const STACKED_SEC = 0.8;
/** 同伴要来脚下这一小截上演访客点名的技能：这么快就让开（秒），不等它落到自己头上 */
const YIELD_SEC = 0.15;
/** 两只都等在画外时，另一只晚这么久再回来 */
const GIVE_WAY_SEC = 0.5;
/** 可见区里没处站、站在窗口下沿上时，隔多久看一次有没有能跳上去的 */
const FLOOR_RETRY_SEC = 1;
/** 出生时页面还没扫完：最多在画外等这么久（秒），一认出能站的地方就直接在那儿出生（#arrive） */
const ARRIVE_WAIT_SEC = 3;
/** 没有标明偏爱的台面时，认出的台面数稳住这么久（秒）才挑 */
const ARRIVE_STEADY_SEC = 0.35;

/** 从屏幕侧边跳进来的落点离屏幕边最远多少个身高：再远就像凭空飞过半个屏幕 */
const SIDE_ENTRY_REACH = 2.6;

/** 停下的地方离屏幕左右边至少再留这么多（画出来的身子之外）：只留几像素，宠物就像贴着屏幕边站着 */
const SCREEN_EDGE_GAP_PX = 24;

/** 台面顶边在吸顶栏下沿往下这么多以内，就算滑到吸顶栏后面了（感知在那儿切掉台面段，见 perception 吸顶带） */
const UNDER_FRONT_PX = 48;

/** 底边离窗口底边这么近的条，算贴在窗口底部的（悬浮标签栏常留一点缝） */
const BAR_FOOT_PX = 24;
/** 台面顶边和底部条的上沿差这么一点，还算露在外面 */
const BAR_SLACK_PX = 4;

/** 导航失败后最多重新规划的次数（目标被滚走、落到意外台面等） */
const MAX_REPLANS = 4;
/**
 * roamExit 的跑出时限（秒）：内核最多等 2.5s 组装交接包（蓝图 6.2），留出余量。
 * 离边缘太远时提速冲出去，但不超过奔跑速度的 3 倍，避免看起来像瞬移。
 */
const ROAM_EXIT_RUN_SEC = 1.8;
const ROAM_EXIT_MAX_SPEEDUP = 3;
/** 软排斥推开同伴的速度（px/s，× scale） */
const REPEL_SPEED = 40;
/** 同台同伴身体之间至少留出的缝隙（× scale） */
const PEER_GAP_PX = 8;
/** 拖拽跟手：每个 120Hz 子步向指针收敛的比例 */
const DRAG_FOLLOW = 0.7;
/** 拎起来先捏着身子正中（× 身高），再这么快（τ，秒）滑到它该被捏着的那一处（holdAt）：不猛地一沉 */
const HOLD_MID = 0.5;
const HOLD_SMOOTH = 1 - Math.exp(-FIXED_DT / 0.07);
/** 手对着卡片、身子垂在它上沿下面时松手：蹬上去越过上沿多高（× 身高） */
const HOLD_HOP_RISE = 0.12;
/** 手伸到卡片上沿下面不超过这么多（× 身高，宠物再小也有这么多 px），还算对着这张卡片；从这张上拎起来的、不超过后面这么多，只是手抖了一下 */
const AIM_BELOW = 0.5;
const AIM_BELOW_PX = 32;
const AIM_SLIP = 0.25;
/** 放下时脚离一条上沿不到这么多（× 身高）：就是要放在它上面 */
const AIM_FEET = 1 / 6;
/** 套在卡片里、离卡片上沿不到这么多（px，常见的内边距）的图：放在它那儿就是放在卡片上 */
const AIM_INSIDE_PX = 32;
/** 套在里面的是按钮、输入框：访客看得出是两样东西，离外框的上沿不到这么多（工具栏里的按钮）才算放在外框上 */
const AIM_INSIDE_CONTROL_PX = 12;
/** 拖拽钟摆的弹簧（欠阻尼，松手后余摆） */
const SWING_K = 90;
const SWING_C = 2 * Math.sqrt(SWING_K) * 0.35;
const DRAG_SMOOTH = 1 - Math.exp(-FIXED_DT / 0.1);
/** 滑翔落下来，离落点这么远（× 身高）先挨着台面，再贴着台面滑过去、越滑越慢：不在挨着的那一下钉住 */
const SKID = 0.4;
/** 比这慢（px/s，× scale）就不滑了，直接停住 */
const SKID_MIN_VX = 60;
/** 滑翔的水平速度（px/s，× scale）与起飞时抬起的高度（× 身高） */
const GLIDE_SPEED_PX = 320;
const GLIDE_RISE_RATIO = 0.3;
/** 兜圈时目标半路没了（卡片合上、滚走）：按这么轻的重力飘下去 */
const TOUR_DROP_GRAVITY = 0.2;
/** 兜完圈挨着台面时往下的速度（px/s，× scale）：轻轻一碰 */
const TOUCHDOWN_VY = 30;
/** 滑翔半路叫停时最多还剩多少横着的速度（px/s，× scale） */
const GLIDE_CUT_VX = 90;
/** 航线剩下的一段离可见区顶边、侧边近到这个份上（× 身高）就不照着飞了 */
const TOUR_TOP_ROOM = 0.7;
const TOUR_SIDE_ROOM = 0.5;
/** 看剩下的航线在不在画面里时取几个点 */
const TOUR_LOOKAHEAD = 24;
/** 倒挂：沿下沿横挪的速度 = 攀爬速度 × 该倍数 */
const HANG_SHUFFLE_RATIO = 0.8;
/** 倒挂时翻下卡片顶角、绕过底角各要多久（秒）：身子往下荡一个身高，不一帧就换过去 */
const HANG_ROUND_SEC = 0.24;
/** 近的那一头让同伴挡着，另一头不超过几个身高就从那边爬下去：不贴着卡片上沿一路横着挪过去 */
const HANG_WALK_MAX = 4;
/** 贴着侧边爬时，前爪在脚底往上这么多个身高：脚落到底边下面这么远，前爪就没有墙可抓了，换尾巴挂着 */
const PAWS_UP_RATIO = 0.4;
/** 提速、收步时最慢走多快（px/s）：再慢就成了原地踏步 */
const EASE_MIN_PX = 16;
/** 忽然要站住、要掉头时，收得比平常（accelPx）急这么多倍：跑着的狗让人叫住，三四步就停稳 */
const BRAKE_TIMES = 4;
/** 叫它停在“这儿”：给的是它上一帧在的地方，差这么几个像素也算这儿 */
const HERE_PX = 4;

/**
 * 帧率无关空间运动（蓝图 8.3）：120Hz 固定子步 + 线性插值；智能出生、多宠 72px 软排斥与预约栖息点、
 * 四段攀爬（approach → latch → climb → crest）、嵌套滚动感知 A*、受控跳跃弹道、拖拽钟摆、
 * 抛掷空阻与侧壁 / 地面反弹、effectOffset 叠加、探头与 2.5s 离屏双模回归（从侧边跳回 / 从上方落回）。
 */
export class MotionLocomotion implements LocomotionAdapter {
  readonly #heightPx: number;
  readonly #widthRatio: number;
  readonly #paintBox: { readonly above: number; readonly halfWidth: number };
  readonly #p: MotionParams;
  readonly #random: () => number;
  readonly #walkPulse: ((gaitPhase: number) => number) | null;
  readonly #spawner = new SmartSpawnSolver();
  #cur: Phys = blank();
  #prev: Phys = blank();
  #acc = 0;
  #scale = 1;
  #snap: PageSnapshot | null = null;
  /** 感知给的原样台面（#snap 是按身子挑过的“宽敞”视图）：自由下落按它接住，脚下还踩不踩得住也按它判断 */
  #page: PageSnapshot | null = null;
  /** 上一帧感知给的那一页，没并进 ledges 的：看网页重新摆过没有，拿这两份比 */
  #seen: PageSnapshot | null = null;
  /** 上一次 spawn / step 的可见区（视口减去页头等遮挡后的那块） */
  #vis: Rect2D | null = null;
  #peers: ReadonlyArray<PetPeerInfo> = [];
  /** 每个同伴上一帧在哪儿、最近横着走多快（px/s） */
  readonly #peerPace = new Map<string, { x: number; v: number }>();
  /** 在同伴跟前等它让路多久了（#pastPeers） */
  #blocked = 0;
  #nav: Nav | null = null;
  #path: PathStep[] = [];
  #flight: Flight | null = null;
  /** 滑翔刚落下来，贴着台面滑向落点：dx 是离台面左边多远，brake 是减速度（px/s²） */
  #skid: { readonly dx: number; readonly brake: number } | null = null;
  #climb: Climb | null = null;
  #hang: Hang | null = null;
  #pendingHop: { vy: number; vx: number } | null = null;
  /** 拎着它的指针在哪儿；手从身子正中滑到 holdAt 滑了几成 */
  #dragTarget: { x: number; y: number } | null = null;
  #heldAt = 0;
  /** 松手那一刻：手在多高，身子比捏着正中时多垂下去多少 px（hung） */
  #hand: { readonly y: number; readonly hung: number } | null = null;
  /** 是从哪块台面上拎起来的，手那时在多高 */
  #lifted: { readonly id: EntityId; readonly x: number; readonly y: number } | null = null;
  #dragVx = 0;
  #peek: EntityId | null = null;
  #pendingPeek: EntityId | null = null;
  readonly #peekOver: { readonly sink: number; readonly show: number } | null;
  readonly #holdAt: (scale: number) => HoldAt;
  /** 躲在这张卡片的上沿后面（peekOver）：正跳进去、藏着、探着头、正出来，都算；出来站稳了才没有 */
  #den: Den | null = null;
  #offscreen = 0;
  #returnLag = 0;
  /** 这一回在画外一共多久了（秒）。#offscreen 每找一轮就从头数，这个不会 */
  #homeless = 0;
  /**
   * 出生时页面还没扫完、先在画外等着（#waitForPage）：落到真实台面上才算等完。窗口下沿只是过渡的宠物踩到下沿不算：
   * 那时页面多半还没扫完，字一认出来那截下沿就站不了了，得记得它还没找到过地方
   */
  #waiting = false;
  /** 出生时还没认出能站的地方，在画外等页面扫完（#arrive）：left 还等多久，known 认出的台面数，steady 这个数多久没变 */
  #arriving: { left: number; known: number; steady: number } | null = null;
  /**
   * 访客刚把它放下、还没在真实台面上落稳：这段时间绝不能把它弄丢。照样先挑宽敞、够得着的地方，
   * 都没有时放宽（跳得更远、站上去身子会压到字的也行），再不行就站在窗口下沿上，不从访客手里掉出画去
   */
  #dropped = false;
  /** 被用力扔出去、还没回来站稳；flungAt 是最近几回扔出窗口的时刻（按 #clock） */
  #fling: Fling | null = null;
  #flungAt: number[] = [];
  /** 走了多久（秒） */
  #clock = 0;
  /** 访客放下后落在的那块台面：站上去压着字也只挪去画面里别的地方，没有就留着，不当着访客的面走掉。页面一滚就不算了 */
  #placedOn: EntityId | null = null;
  /** 站在一截不压字的地方都没有的台面上多久了（#offWords） */
  #overWords = 0;
  /** 只擦着一点字、挤着站的那块台面（#squeezeIn）：在上面不来回走，一走就走到字前面 */
  #squeezedOn: EntityId | null = null;
  /** 和同伴叠在一起、让不开多久了，这回等多久就走开（#makeRoom） */
  #stacked = 0;
  #patience = 0;
  /** 刚因为和同伴挤着走开：页面滚动之前，只回两只并排站得宽松的地方（#onPeer），不回到原处再挤一遍 */
  #crowdedOut = false;
  /** 等正在半空的同伴落定，等了多久（秒）；它落定之后是负的，数到 0 才轮到自己（见 #awaitLanding） */
  #landingWait = 0;
  /** 同伴也在画外等着回来时，这一回已经让它先走过了（#giveWay） */
  #gaveWay = false;
  #yieldSec = 0;
  /** 页面上看得见的字（wordRects），按快照的台面数组缓存 */
  #words: { readonly of: PageSnapshot['platforms']; readonly rects: ReturnType<typeof wordRects> } | null = null;
  /** 可见区里没有别的地方，就站在窗口下沿上：不算在画外，大脑照常活动 */
  #floorStay = false;
  /** 访客点名的技能要去的那块台面：站上去身子会压住字，但一处不压字的都没有。left 是还能在上面站几秒 */
  #crowd: { readonly id: EntityId; left: number } | null = null;
  /** 访客把它放在窗口底边上，还要在那儿待多久（秒） */
  #floorPut = 0;
  /** 身子这就要自己挪了，是什么惹的（LocomotionSnapshot.stirring） */
  #stirring: { readonly x: number; readonly y: number } | null = null;
  /** 决定要挪的那一刻看到的那样东西 */
  #noticed: { readonly x: number; readonly y: number } | null = null;
  /** 想挪、却没处可去的地方：站在这儿不再一次次东张西望 */
  #stuckAt: { readonly id: EntityId; readonly x: number } | null = null;
  /** 站着的那一点该往旁边挪（#settle），有多久了 */
  #unsettled = 0;
  /** 上一次落到台面上是什么时候（#clock） */
  #landedAt = -Infinity;
  /** 最近几回被带回画面里是什么时候（#clock） */
  #returns: number[] = [];
  /** 每个同伴平常多宽（#gapTo）：变窄马上跟，变宽慢慢跟 */
  readonly #peerWidth = new Map<PetPeerInfo['slotId'], number>();
  /** 站着蹲下、就要起跳：蹲了多久 */
  #gather = 0;
  /** 拼上了访客放它上去的那几样东西的台面（#withLedges）：没变就给同一个数组 */
  #ledged: { readonly platforms: PageSnapshot['platforms']; readonly ledges: ReadonlyArray<Platform>; readonly out: PageSnapshot['platforms'] } | null = null;
  /** 上沿歪着的那几样，上一帧照多高算的（#level） */
  readonly #leveled = new WeakMap<Platform, Platform>();
  /** 站着的是访客放它上去才算台面的那样东西：从上面原地蹦起来时记着它 */
  #hopLedge: EntityId | null = null;
  /** 正演着访客点名的技能（holdGround）：挤在一起也由同伴让 */
  #holding = false;
  /** 站定多久了（秒）：刚走到、刚让过一步的，不马上又让 */
  #stood = Infinity;
  /** 正从同伴身边挪开（#repel） */
  #edging = false;
  /** 站的台面被滚到页头底下、可见区上面多久了（#carriedOff） */
  #carried = 0;
  /** 站的台面是一下跳着滚走的：回到画面里之前不算“刚被滚走” */
  #jumpedAway = false;
  /** 被台面带到窗口底边下面、下沿那截压着字站不了也跳不回去：这一趟不再重试，交给看门狗 */
  #downRefused = false;
  /** 页面滚动：上一帧各台面的顶边，和离上一次看到页面在动过了多久（秒） */
  #lastTops = new Map<EntityId, number>();
  #sinceScroll = Infinity;
  /** 上一帧页面滚到哪儿了，和离上一次访客真的在滚过了多久（秒）。网页自己挪地方（内容顶上来）不算，见 #trackScroll */
  #lastScroll: number | null = null;
  #sinceTurned = Infinity;
  /** 脚下这一截上一次被菜单、浮窗盖着是什么时候，盖着多久了（秒）、看的是哪儿 */
  #lidded: { readonly id: EntityId; at: number } | null = null;
  #lidFor = 0;
  /** 上一帧的整页滚动位置（老快照没有就是 null） */
  #scrollY: number | null = null;
  /** 刚被松手：下一子步看一眼会落到哪儿（落出画、从字前面掉过去就改跳到近处看得见的台面上） */
  #checkLanding = false;
  /** 漫游离场：朝哪条边走出去；gone 表示已完全离开视口 */
  #roam: { readonly edge: 'left' | 'right'; gone: boolean } | null = null;
  #anchorRect: Span | null = null;
  #lastOut: LocomotionSnapshot | null = null;
  /** 这会儿能不能自己挪这个身子（setComposure） */
  #composure: LocomotionComposure = 'free';
  /** 躺稳了的床；让它睡了、还在往躺得下的地方挪时为 null */
  #bed: Bed | null = null;
  /** 滚不走的整张画面这会儿当不当背景（#pastBackdrops），和这么定时的页面：没变就不重算 */
  #backdrop: (Pick<PageSnapshot, 'platforms' | 'bareText'> & { readonly zones: PageSnapshot['avoidZones']; readonly peers: number; readonly scale: number; readonly vis: PetWorld['viewport']['visible']; readonly past: boolean }) | null = null;
  /** 还没躺稳：挪了多久，有没有往台面里面挪过那一步 */
  #lying = { t: 0, nudged: false, sought: false };
  /** 醒着站在内层滚动区里：脚下那一点（滚动区怎么滚都算得出它在哪儿）。riding 表示它滚出了框、人还跟着它走（#ride） */
  #perch: Bed | null = null;
  #riding = false;
  /** 上一帧各个滚动区滚到了哪儿 */
  #lastPanes = new Map<EntityId, number>();
  /** 睡在同一块台面上的同伴在不在右边（见 #lieApart） */
  readonly #bedOrder = new Map<string, { readonly right: boolean; readonly gap: number }>();
  /** 躺下那一刻身上就擦着多少字；之后多出来的才算冒出来的。over 是连着压了多久，next 是离下一次看还有多久 */
  #bedCover = { base: 0, over: 0, next: 0 };
  #disturbed: LocomotionSnapshot['disturbed'] = null;
  /** 脚下的台面还在、却没有一截能站，多久了（REFLOW_SEC） */
  #footless = 0;
  /** 上一帧的视口：起身时要马上重算一遍宽敞视图 */
  #vp: PetWorld['viewport'] | null = null;

  constructor(opts: MotionLocomotionOptions) {
    this.#heightPx = opts.heightPx;
    this.#widthRatio = opts.widthRatio ?? 0.75;
    this.#paintBox = opts.paintBox ?? { above: 1, halfWidth: this.#widthRatio / 2 };
    this.#p = { ...MOTION_PARAMS, ...opts.params };
    this.#random = opts.random ?? Math.random;
    this.#walkPulse = opts.walkPulse ?? null;
    this.#peekOver = opts.peekOver ?? null;
    const hold = opts.holdAt ?? { up: HOLD_MID, side: 0 };
    this.#holdAt = typeof hold === 'function' ? hold : () => hold;
  }

  // ───────────── 尺寸换算 ─────────────

  #h(): number {
    return this.#heightPx * this.#scale;
  }

  #hw(): number {
    return (this.#heightPx * this.#widthRatio * this.#scale) / 2;
  }

  #spacing(): number {
    return this.#p.peerSpacingPx * this.#scale;
  }

  /**
   * 与某个同伴的最小间距：至少 72px × scale；同伴或自己体型宽（如横着趴的变色龙）时，
   * 再保证两个身体的半宽之和加一点缝隙，否则中心隔开了身体仍会叠在一起
   */
  /**
   * 需要互相让开的同伴：同一台面上的，以及站在别的台面上、但站得低的那只的身子伸到另一只脚下那么高的
   * （例如标题顶边与紧贴它的导航栏底边、叠着的两行条目：台面不同，两个身体却画在同一处）
   */
  #crowds(peer: PetPeerInfo, platformId: EntityId, y: number): boolean {
    if (peer.anchorPlatformId === platformId) return true;
    if (peer.anchorPlatformId === null) return false;
    const lower = y >= peer.y ? this.#heightPx * this.#scale * this.#paintBox.above : peer.bounds ? peer.bounds.height : this.#h();
    return Math.abs(peer.y - y) < lower * 0.9;
  }

  #gapTo(peer: PetPeerInfo): number {
    // 同伴挥一下手、甩一下丝带，身子一下子宽了又窄：按它平常站着、坐着那么宽算，不为这一下起身挪开
    const peerHalf = peer.bounds ? Math.min(peer.bounds.width, this.#peerWidth.get(peer.slotId) ?? Infinity) * 0.5 : this.#hw();
    // 按画出来的身子（书签精灵的丝带、变色龙的尾巴）算，不只按碰撞宽：不然两只并排站着身子还是叠在一起
    const ownHalf = Math.max(this.#hw(), this.#heightPx * this.#scale * this.#paintBox.halfWidth);
    return Math.max(this.#spacing(), ownHalf + peerHalf + PEER_GAP_PX * this.#scale);
  }

  /**
   * 同伴在高度 y 的这块台面上占着哪一点：站在这儿（或站得和这儿差不多高）的是脚下，正在半空、正往上爬、说了要落在这儿的是那个落点。
   * 不在这儿、也不往这儿落的是 null；半空里没说落在哪儿的（自由下落、被扔出去的）也是 null，另见 #comingIn
   */
  #peerAt(p: PetPeerInfo, platformId: EntityId, y: number): number | null {
    if (p.stance !== 'airborne' && !(p.stance === 'climbing' && p.landing)) return this.#crowds(p, platformId, y) ? p.x : null;
    const to = p.landing;
    if (!to) return null;
    if (to.platformId === platformId) return to.x;
    const top = findPlatform(this.#page, to.platformId)?.rect.y;
    return top !== undefined && this.#crowds({ ...p, y: top, bounds: null, anchorPlatformId: to.platformId }, platformId, y) ? to.x : null;
  }

  /** 站到 (x, y) 那块台面上会和已经站在那儿、正要落在那儿的同伴挤在一起（那截台面容不下两只并排） */
  #peerTaken(platformId: EntityId, y: number, x: number): boolean {
    return this.#peers.some((p) => {
      const at = p.stance === 'airborne' ? (p.landing?.platformId === platformId ? p.landing.x : null) : p.anchorPlatformId === platformId || Math.abs(p.y - y) < 4 ? p.x : null;
      return at !== null && Math.abs(at - x) < this.#gapTo(p);
    });
  }

  /** 站到那儿等于叠在同伴身上（不只是挨得近），或占了同伴正要来演技能的小地方：自己挑地方时宁可先不来，也不叠上去 */
  #onPeer(platformId: EntityId, y: number, x: number, except: PetPeerInfo | null = null): boolean {
    const page = this.#page;
    if (page && this.#peers.some((p) => p.holding === platformId) && !this.#holding) {
      const to = findPlatform(page, platformId);
      if (to && this.#wantedByPeer(to, x)) return true;
    }
    return this.#peers.some((p) => {
      if (p === except) return false;
      const at = this.#peerAt(p, platformId, y) ?? (p.stance === 'airborne' && !p.landing && this.#comingIn(p) ? p.x : null);
      return at !== null && Math.abs(at - x) < this.#gapTo(p) * (this.#crowdedOut ? 1 : ON_PEER_RATIO);
    });
  }

  /** 在半空、看得见的同伴（刚从窗口底边跳上来、正落下来的）：多半就落在它正下方。藏在画外等着的不算 */
  #comingIn(p: PetPeerInfo): boolean {
    const vis = this.#vis;
    return vis !== null && p.y >= vis.y && p.y <= vis.y + vis.height + this.#heightPx * this.#scale * this.#paintBox.above;
  }

  /** 同台同伴（正要落在这儿的也算）里挡在 x0 → x 这段路上的：停在它跟前，不从它身上穿过去（已经叠在一起时往外走不拦） */
  #stopShortOfPeers(anchorId: EntityId, y: number, x0: number, x: number): number {
    let out = x;
    for (const { x: at, gap } of this.#taken(anchorId, y)) {
      if (out > x0 && at > x0 && at - gap < out) out = Math.max(x0, at - gap);
      else if (out < x0 && at < x0 && at + gap > out) out = Math.min(x0, at + gap);
    }
    return out;
  }

  /**
   * 从同伴头顶越过去落在哪儿：它另一边一个间距处（它正挪着，就按落下来那时候它在哪儿算）。要去的地方就在它脚边、
   * 那边不在脚下这一截上（open：走出台面也行，正往屏幕外走）、那边又站着别的同伴、它不在这儿站着：越不过去，返回 null
   */
  #overPeer(peer: PetPeerInfo, anchor: Platform, seg: readonly [number, number], targetX: number, dir: number, open = false): number | null {
    // 睡着的同伴也站在那儿（大脑把它报成 sleeping）：一样从头顶跳过去，不从睡着的身上踩过去。
    // 正在半空、说了要落在这儿的（原地蹦一下的）按落点算：等它落了地再跳
    const lands = peer.landing !== null && peer.landing !== undefined && peer.stance === 'airborne';
    const at = peer.stance === 'grounded' || peer.stance === 'sleeping' || lands ? this.#peerAt(peer, anchor.id, anchor.rect.y) : null;
    if (at === null) return null;
    const gap = this.#gapTo(peer);
    const time = Math.sqrt((8 * this.#hopRise(peer)) / (this.#p.gravityPx * this.#scale));
    const landX = at + (lands ? 0 : (this.#peerPace.get(peer.slotId)?.v ?? 0) * time) + dir * gap;
    const inset = this.#hw() * 0.5;
    if ((targetX - at) * dir < gap * 0.5 || (!open && (landX < seg[0] + inset || landX > seg[1] - inset))) return null;
    return this.#onPeer(anchor.id, anchor.rect.y, landX, peer) ? null : landX;
  }

  /** 从同伴头顶越过去跳多高 */
  #hopRise(peer: PetPeerInfo): number {
    const h = this.#h();
    return clamp((peer.bounds ? peer.bounds.height : h) * 0.75, h * 0.5, h * 1.2);
  }

  /** 沿脚下这块台面走到 x 处：挡在路上最近的那只同伴，从头顶越得过去、那边还有地方落（见 #pastPeers） */
  #canPassPeers(anchor: Platform, seg: readonly [number, number], x: number): boolean {
    const s = this.#cur;
    const dir = Math.sign(x - s.x);
    if (dir === 0) return false;
    let first: { readonly peer: PetPeerInfo; readonly x: number } | null = null;
    for (const peer of this.#peers) {
      const at = this.#peerAt(peer, anchor.id, s.y);
      if (at !== null && (at - s.x) * dir > 0 && (first === null || (at - first.x) * dir < 0)) first = { peer, x: at };
    }
    return first !== null && this.#overPeer(first.peer, anchor, seg, x, dir) !== null;
  }

  /** 沿脚下这块台面去 x 的路上，已经走到跟前（reach 个间距以内）的那只同伴（站着的、正要落在前面的）。要停的地方离它够远的不算挡路 */
  #peerAhead(anchor: Platform, x: number, reach: number): { readonly peer: PetPeerInfo; readonly x: number; readonly ahead: number; readonly gap: number } | null {
    const s = this.#cur;
    const dir = Math.sign(x - s.x);
    let best: { peer: PetPeerInfo; x: number; ahead: number; gap: number } | null = null;
    for (const peer of this.#peers) {
      const at = dir === 0 ? null : this.#peerAt(peer, anchor.id, s.y);
      if (at === null) continue;
      const ahead = (at - s.x) * dir;
      const gap = this.#gapTo(peer);
      if (ahead <= 0 || ahead > gap * reach || (at - x) * dir >= gap * reach) continue;
      if (best === null || ahead < best.ahead) best = { peer, x: at, ahead, gap };
    }
    return best;
  }

  /**
   * 沿台面赶路、同伴挡在跟前：不管是闲逛、演把戏、回画面还是访客叫的，都不从它身上穿过去叠成一团。
   * 能越就从它头顶轻轻一跳越过去；要从它脚边跳到、落到别处的，在这儿就起跳、就往下落；自己闲逛的不去了；
   * 都不行就在它跟前停住，过一会儿它还不让开就算了。它也在往那边走的，跟在后面。
   * 返回这一步走多快（px/s，未乘 scale）；null 表示这一步已经安排好了（跳了、停了、不去了）
   */
  #pastPeers(snap: PageSnapshot, anchor: Platform, target: { readonly x: number; readonly speed: number }): number | null {
    const s = this.#cur;
    // 要在这块上站下来的，隔开整整一个间距；只是路过、去它脚边起跳的，走到跟前再说
    const stays = this.#nav?.kind === 'platform' && this.#nav.id === anchor.id && this.#path.every((p) => p.kind === 'walk');
    const hit = this.#peerAhead(anchor, target.x, stays ? 1 : PEER_HOP_START);
    if (!hit) {
      this.#blocked = 0;
      return target.speed;
    }
    const { peer, gap } = hit;
    const dir = target.x < s.x ? -1 : 1;
    const stop = (): null => {
      s.vx = 0;
      s.facing = dir;
      return null;
    };
    const pace = peer.stance === 'airborne' ? 0 : ((this.#peerPace.get(peer.slotId)?.v ?? 0) * dir) / this.#scale;
    if (pace > PEER_GOING_PX) {
      this.#blocked = 0;
      return hit.ahead < gap * ON_PEER_RATIO ? stop() : Math.min(target.speed, pace);
    }
    // 起跳点就在它脚边（要从它站的那头跳到别处）、本来就是要穿过脚下落到下面去：在这儿就动身，不先挤到它身上
    const early = (target.x - hit.x) * dir < gap * PEER_HOP_START || this.#path.some((p) => p.kind === 'jump' && p.fromId === anchor.id && p.drop && p.through === true);
    if ((early && this.#earlyTakeoff(anchor, hit)) || this.#hopOverPeer(peer, anchor, target.x, dir) || this.#turnBack()) {
      this.#blocked = 0;
      return null;
    }
    const nav = this.#nav;
    if (nav?.kind === 'platform') {
      // 已经在要去的那块上了，只是想站的那一点让它占着：就停在它旁边，算到了
      if (stays) {
        this.#dropRoute();
        return stop();
      }
      if (this.#leapToGoal(snap, anchor.id)) return null;
    }
    this.#blocked += FIXED_DT;
    if (this.#blocked >= PEER_WAIT_SEC && this.#roam === null) this.#dropRoute();
    return stop();
  }

  /** 同伴挡着走不过去，但要去的地方（不是 here 这块）看得见、一个大跳够得着：直接跳过去。自己闲逛的不跳 */
  #leapToGoal(snap: PageSnapshot, here: EntityId): boolean {
    const nav = this.#nav;
    if (nav?.kind !== 'platform' || nav.id === here || !(nav.viaOffscreen || nav.anywhere === true)) return false;
    const goal = findPlatform(snap, nav.id);
    if (!goal) return false;
    const goalX = nav.exactX ?? this.#perchX(goal, nav.anchorRatio);
    return this.#leapTo(goal, goalX) || (nav.viaOffscreen && this.#floorIsTransit() && this.#leapTo(goal, goalX, { far: true }));
  }

  /** 不去了：就站在这儿 */
  #dropRoute(): void {
    this.#blocked = 0;
    this.#nav = null;
    this.#path = [];
    this.#pendingPeek = null;
    this.#cur.vx = 0;
  }

  /**
   * 轻轻一跳从同伴头顶越过去，落在它另一边。跳起来扫过的那一片有字、小字、卡片边时，自己闲逛的不跳；
   * 访客点了名的照样跳（从字前面一晃而过，总比从同伴身上慢慢穿过去好）
   */
  #hopOverPeer(peer: PetPeerInfo, anchor: Platform, targetX: number, dir: number): boolean {
    const s = this.#cur;
    const roam = this.#roam !== null;
    if (!(this.#nav?.kind === 'platform' || (this.#nav?.kind === 'point' && (this.#holding || roam))) || peer.stance === 'airborne') return false;
    // 脚下这一截站着身子会伸进页头、压着字（宽敞视图里切掉了）：正从这儿走开，照原样台面算
    const seg = anchor.walkableSegments[segmentAt(anchor, s.x, 1)] ?? this.#rawSeg(anchor, s.x);
    const landX = seg ? this.#overPeer(peer, anchor, seg, targetX, dir, roam) : null;
    if (landX === null) return false;
    const hw = this.#hw();
    const rise = this.#hopRise(peer);
    const bodyAbove = this.#heightPx * this.#scale * this.#paintBox.above;
    const band = { x: Math.min(s.x, landX) - hw, y: anchor.rect.y - rise - bodyAbove, width: Math.abs(landX - s.x) + hw * 2, height: rise + bodyAbove - 1 };
    if (this.#strolling() && this.#crowded(band, anchor.id)) return false;
    const sol = solveJump(s.x, s.y, landX, anchor.rect.y, this.#p.gravityPx * this.#scale, rise, Infinity);
    if (!sol) return false;
    s.facing = dir < 0 ? -1 : 1;
    this.#launch(sol.vx, sol.vy, anchor.id, false);
    // 落点压着字的（脚下整截都压着字，正从这儿走开）：照原样台面接住，不从这张卡片上穿过去。
    // 正离开这一页、落点已经在卡片外头的不算：那儿没有东西接它，照平常飞出去
    if (this.#flight) this.#flight = { ...this.#flight, onlyTarget: true, raw: segmentAt(anchor, landX, 1) < 0 && this.#rawSeg(anchor, landX) !== undefined };
    return true;
  }

  /** 原样台面里 x 处那一截 */
  #rawSeg(p: Platform, x: number): readonly [number, number] | undefined {
    const raw = findPlatform(this.#page, p.id);
    return raw?.walkableSegments[segmentAt(raw, x, 1)];
  }

  #strolling(): boolean {
    return this.#nav?.kind === 'platform' && this.#nav.stroll === true;
  }

  /** 自己闲逛时路让同伴挡住了：停下，不去了（返回 true）。访客点名的去处不能算了（返回 false） */
  #turnBack(): boolean {
    if (!this.#strolling()) return false;
    this.#dropRoute();
    return true;
  }

  /** 路线下一步是从这块台面跳到、落到别处，起跳点被同伴占着：从脚下直接跳过去、落下去。自己闲逛的，扫过的那一片挤着字就不跳 */
  #earlyTakeoff(anchor: Platform, hit: { readonly peer: PetPeerInfo; readonly x: number }): boolean {
    const s = this.#cur;
    // 规划出来的路线常是“先沿台面走到起跳点、再跳”：跳过前面那段走
    const lead = this.#path[0]?.kind === 'walk' && this.#path[0].platformId === anchor.id ? 1 : 0;
    const step = this.#path[lead];
    const snap = this.#snap;
    if (step?.kind !== 'jump' || step.fromId !== anchor.id || !snap) return false;
    const to = findPlatform(snap, step.toId);
    if (!to) return false;
    if (step.drop && step.through === true) {
      // 换了一处往下落：路过那儿的字前面不行，直接落在要去的那块上的除外（同 planner）
      const goes = this.#nav?.kind === 'platform' ? this.#nav.id : null;
      if ((to.id !== goes || to.semantic === 'edge') && this.#wordsBetween(anchor, to)) return false;
      if (!this.#dropThrough(snap, anchor, to)) return false;
      this.#path.splice(0, lead + 1);
      return true;
    }
    const seg = this.#nearestSeg(to, to.rect.x + step.landDx);
    const landX = this.#clearOfPeers(to.id, to.rect.y, to.rect.x + step.landDx, ...this.#aside(seg, to.rect.x + step.landDx, this.#h()));
    const h = this.#h();
    const hw = this.#hw();
    // 要跳上去的那块就在头顶上：得绕到它旁边才跳得上去，从这儿会撞着它的底
    if (to.rect.y < s.y - 4 && (landX - s.x) * (hit.x - s.x) <= 0 && s.x > to.rect.x - hw && s.x < to.rect.x + to.rect.width + hw) return false;
    if (this.#strolling() && this.#onPeer(to.id, to.rect.y, landX)) return false;
    const g = this.#p.gravityPx * this.#scale;
    if (!solveJump(s.x, s.y, landX, to.rect.y, g, JUMP_CLEARANCE_RATIO * h, this.#p.maxJumpHeightRatio * h)) return false;
    const sol = this.#arcOver(landX, to.rect.y, hit.x, hit.peer.bounds?.height ?? h);
    if (!sol) return false;
    // 原定那一跳反正要从起跳点飞过去：只看提前起跳多扫过的那一段（这儿到原起跳点）上面挤不挤字。
    // 整条弧都算的话，往标题上方跳的路线一律不提前，只好从睡着的同伴身上走过去
    const tx = anchor.rect.x + step.takeoffDx;
    const top = Math.min(s.y, to.rect.y) - JUMP_CLEARANCE_RATIO * h - this.#heightPx * this.#scale * this.#paintBox.above;
    const band = { x: Math.min(s.x, tx) - hw, y: top, width: Math.abs(tx - s.x) + hw * 2, height: Math.min(s.y, to.rect.y) - top - 1 };
    if (this.#strolling() && this.#crowded(band, null)) return false;
    s.facing = sol.vx < 0 ? -1 : 1;
    const caught = this.#caughtOnTheWay(snap, sol.vx, sol.vy, to);
    this.#launch(sol.vx, sol.vy, step.toId, false);
    if (caught && this.#flight) this.#flight.onlyTarget = true;
    s.squashV += 3;
    this.#path.splice(0, lead + 1);
    return true;
  }

  /** 从 from 正往下落到 to，身子这么宽的一竖条里有没有字 */
  #wordsBetween(from: Platform, to: Platform): boolean {
    const { x } = this.#cur;
    const hw = this.#hw();
    const rects = this.#page ? wordRects(this.#page) : [];
    return rects.some((r) => r.x < x + hw && r.x + r.width > x - hw && r.y + r.height > from.rect.y + 0.5 && r.y + r.height <= to.rect.y);
  }

  /** 从脚下跳到 (x, y)，路上从站在 px 处的同伴头上过去：弧线拱到够高；拱不到那么高就用最高的那条 */
  #arcOver(x: number, y: number, px: number, tall: number): { vx: number; vy: number; time: number } | null {
    const s = this.#cur;
    const g = this.#p.gravityPx * this.#scale;
    let sol: { vx: number; vy: number; time: number } | null = null;
    for (const k of PEER_HOP_RISES) {
      sol = solveJump(s.x, s.y, x, y, g, k * this.#h(), Infinity) ?? sol;
      if (!sol || (px - s.x) * (px - x) >= 0) break;
      const t = (px - s.x) / sol.vx;
      if (-(sol.vy * t + (g * t * t) / 2) >= tall * PEER_CLEAR) break;
    }
    return sol;
  }

  /** seg 里离 x 至多 reach 的那一段，两头各留半只脚：落点往旁边挪多远都在这里面 */
  #aside(seg: readonly [number, number] | null, x: number, reach: number): readonly [number, number] {
    if (!seg) return [x, x];
    const inset = Math.min(this.#hw() * 0.5, (seg[1] - seg[0]) / 2);
    return [Math.max(seg[0] + inset, x - reach), Math.min(seg[1] - inset, x + reach)];
  }

  /**
   * 轻跳一下、穿过脚下的台面落到下面那块上：就落在正下方；正下方站着同伴、或者不是那块台面，就往旁边挪一点（DROP_ASIDE）。
   * 半路上隔着别的台面、挪不开、自己闲逛却要落在同伴身上的，返回 false
   */
  #dropThrough(snap: PageSnapshot, anchor: Platform, to: Platform): boolean {
    const s = this.#cur;
    const h = this.#h();
    const g = this.#p.gravityPx * this.#scale;
    const seg = this.#nearestSeg(to, s.x);
    const [lo, hi] = this.#aside(seg, s.x, h * DROP_ASIDE);
    if (!seg || hi < lo) return false;
    const landX = this.#clearOfPeers(to.id, to.rect.y, clamp(s.x, lo, hi), lo, hi);
    if (this.#onPeer(to.id, to.rect.y, landX) && (this.#strolling() || (this.#nav?.kind === 'platform' && this.#nav.anywhere === true))) return false;
    const straight = Math.abs(landX - s.x) < 1;
    const sol = straight ? { vx: 0, vy: -Math.sqrt(2 * g * THROUGH_HOP_RATIO * h) } : solveJump(s.x, s.y, landX, to.rect.y, g, THROUGH_HOP_RATIO * h, Infinity);
    if (!sol) return false;
    if (this.#caughtOnTheWay(snap, sol.vx, sol.vy, to, anchor.id)) return false;
    if (!straight) s.facing = landX < s.x ? -1 : 1;
    this.#launch(sol.vx, sol.vy, to.id, false, anchor.id);
    s.squashV += 2;
    return true;
  }

  /** 落到 platformId 上 x 处：同台（或几乎同高）的同伴占着就在 [lo, hi] 里挪开，不落在它身上 */
  #clearOfPeers(platformId: EntityId, y: number, x: number, lo: number, hi: number): number {
    // 正在半空的同伴也算（落回画面的、从页头底下掉下来的都差不多落在它正下方）：两只前后脚回画面时，
    // 后一只不落到前一只要落的地方。它这会儿可能还在画外老高的地方，所以不按高度筛
    // 说了要落在哪儿的只按那个落点算
    return this.#spaced(this.#taken(platformId, y, (p) => p.x), x, lo, hi);
  }

  /** 高度 y 的这块台面上同伴占着的那几点，和各自该隔多远。loose：半空里没说落在哪儿的算在哪一点 */
  #taken(platformId: EntityId, y: number, loose: (p: PetPeerInfo) => number | null = () => null): Array<{ readonly x: number; readonly gap: number }> {
    return this.#peers.flatMap((p) => {
      const at = this.#peerAt(p, platformId, y) ?? (p.stance === 'airborne' && !p.landing ? loose(p) : null);
      return at === null ? [] : [{ x: at, gap: this.#gapTo(p) }];
    });
  }

  #spaced(taken: ReadonlyArray<{ readonly x: number; readonly gap: number }>, x: number, lo: number, hi: number): number {
    if (taken.length === 0 || hi < lo) return x;
    const at = reservePerch(x, lo, hi, taken.map((p) => p.x), this.#spacing(), taken.map((p) => p.gap));
    // 整段排不下应有的间距：去离同伴远的那一头，不留在原来想去的地方挤着
    const room = (q: number): number => Math.min(...taken.map((p) => Math.abs(p.x - q) / p.gap));
    if (room(at) >= 1) return at;
    return [lo, hi].reduce((best, q) => (room(q) > room(best) + 0.01 ? q : best), at);
  }

  /**
   * 宠物眼里的页面：站上去身子会压住字、跨在卡片边上的那几截台面去掉（见 withHeadroom），按画出来的整个身体算。
   * 刚被访客放下时（fallback）可见区里一截不压字的台面都没有（手机上一屏全是字、卡片挨着卡片）就照原样用整页台面，总得有个地方站；
   * 平时不退回去：自由下落本来就按原样台面接住，不会穿过去一直往下掉。
   * 可见区里连窗口下沿都整条贴着字（手机上卡片挨着卡片）时退一步：身子可以跨在卡片边上，但还是一个字也不压
   */
  #roomy(page: PageSnapshot, vp: PetWorld['viewport'], fallback = true): PageSnapshot {
    const k = this.#heightPx * this.#scale;
    const above = k * this.#paintBox.above;
    const half = k * this.#paintBox.halfWidth;
    const roomy = withHeadroom(page, above, half);
    if (roomy === page) return roomy;
    // 不把视口边当路的宠物：窗口下沿不算“有地方站”，要退到压着字的台面上之前才看它
    if (this.#hasRoom(roomy, vp, !this.#floorIsTransit() || !fallback)) return roomy;
    if (fallback) return page;
    const loose = withHeadroom(page, above, half, true);
    return this.#hasRoom(loose, vp, false) ? loose : roomy;
  }

  /**
   * 整块画布的单屏应用（画图、表格、地图）：画布滚不走，让开它窗口里就没处可站，宠物会掉到窗口下沿外面，一直等不到地方。
   * 这时当它是背景，站在窗口下沿上。别处的地方够页面上每只都站下（图表旁边的卡片、侧栏底下的空地），才照样让开。
   * 躺着时不改主意：旁边冒出一张卡片、收起一条侧栏，都不该把它弄醒
   */
  #pastBackdrops(page: PageSnapshot, vp: PetWorld['viewport'], peers: ReadonlyArray<PetPeerInfo>): PageSnapshot {
    if ((page.backdrops?.length ?? 0) === 0) {
      this.#backdrop = null;
      return page;
    }
    const vis = vp.visible;
    const was = this.#backdrop;
    const same = was !== null && was.platforms === page.platforms && was.bareText === page.bareText && was.peers === peers.length && was.scale === this.#scale
      && was.vis.x === vis.x && was.vis.y === vis.y && was.vis.width === vis.width && was.vis.height === vis.height && sameZones(was.zones, page.avoidZones);
    if (!same && !(was !== null && this.#bed)) {
      const k = this.#heightPx * this.#scale;
      const spots = (overBoxes: boolean): number => this.#countSpots(withHeadroom(page, k * this.#paintBox.above, k * this.#paintBox.halfWidth, overBoxes), vis, peers);
      const past = spots(false) <= peers.length && spots(true) <= peers.length;
      this.#backdrop = { platforms: page.platforms, bareText: page.bareText, zones: page.avoidZones, peers: peers.length, scale: this.#scale, vis, past };
    }
    return this.#backdrop?.past === true ? pastBackdrops(page) : page;
  }

  /** 可见区里一共站得下几只：和从画外回来时挑落点（#pickEntry、#floorPick）一样，离屏幕左右边、台面两头都要留够 */
  #countSpots(snap: PageSnapshot, vis: PetWorld['viewport']['visible'], peers: ReadonlyArray<PetPeerInfo>): number {
    const inset = Math.max(this.#hw(), this.#edgeInset());
    const gap = Math.max(this.#spacing(), ...peers.map((p) => this.#gapTo(p)));
    let n = 0;
    for (const { platform, x0, x1, y } of surfacesOf(snap)) {
      const edge = platform.semantic === 'edge';
      if (y - this.#h() < vis.y || y > vis.y + vis.height + (edge ? 1 : -VISIBLE_FEET_PX)) continue;
      const end = edge ? this.#hw() * 0.6 : 0;
      const room = Math.min(x1 - end, vis.x + vis.width - inset) - Math.max(x0 + end, vis.x + inset);
      if (room >= 0) n += 1 + Math.floor(room / gap);
    }
    return n;
  }

  /** 可见区里有没有整个身子都露着的站处（floor：窗口下沿算不算） */
  #hasRoom(snap: PageSnapshot, vp: PetWorld['viewport'], floor: boolean): boolean {
    const vis = vp.visible;
    const hw = this.#hw();
    const bottom = vis.y + vis.height;
    return surfacesOf(snap).some((surf) => {
      const edge = surf.platform.semantic === 'edge';
      if (edge && !floor) return false;
      return surf.y - this.#h() >= vis.y && surf.y <= bottom + (edge ? 1 : -VISIBLE_FEET_PX) && surf.x1 > vis.x + hw && surf.x0 < vis.x + vis.width - hw;
    });
  }

  /**
   * 实在没有宽敞的地方时，肯不肯站到会压住字的台面上：访客刚放下的肯（总得站在哪儿）。
   * 官方宠物自己不去：窗口下沿有空就站那儿（#floorEntry），也没有就在画外等页面滚到有地方。
   * （只擦着一点字的地方见 #squeezeIn）
   */
  #settleForWords(): boolean {
    return this.#dropped || (this.#waiting && !this.#floorIsTransit());
  }

  /** 官方宠物来到的是页面中段（刷新、返回、页内链接）：访客正在读这儿 */
  #midPage(page: PageSnapshot, vp: PetWorld['viewport']): boolean {
    return this.#floorIsTransit() && this.#scrolledTo(page, vp) > vp.visible.height * 0.5;
  }

  /** 页面滚到哪儿了：内容比手机屏幕宽的页面上，手指滚的那一段先是看得见的窗口在布局视口里平移，scrollY 不变 */
  #scrolledTo(page: PageSnapshot, vp: PetWorld['viewport']): number {
    return (page.scrollY ?? 0) + vp.visible.y;
  }

  // ───────────── 指令 ─────────────

  spawn(snap: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void {
    this.#scale = viewport.scale;
    this.#bed = null;
    const page = this.#pastBackdrops(snap, viewport, peers);
    const snapshot = this.#roomy(page, viewport, !this.#floorIsTransit());
    this.#snap = snapshot;
    this.#seen = null;
    this.#page = page;
    this.#vis = viewport.visible;
    this.#peers = peers;
    const pt = this.#spawnSpot(snapshot, peers, viewport);
    this.#cur = { ...blank(), x: pt.x, y: pt.y, facing: this.#random() < 0.5 ? -1 : 1, stance: 'grounded', anchor: pt.platformId };
    this.#prev = { ...this.#cur };
    this.#acc = 0;
    this.#nav = null;
    this.#path = [];
    this.#flight = null;
    this.#climb = null;
    this.#hang = null;
    this.#skid = null;
    this.#pendingHop = null;
    this.#dragTarget = null;
    this.#peek = null;
    this.#pendingPeek = null;
    this.#den = null;
    this.#offscreen = 0;
    this.#roam = null;
    this.#anchorRect = null;
    this.#waiting = false;
    this.#arriving = null;
    this.#dropped = false;
    this.#fling = null;
    this.#floorStay = false;
    this.#overWords = 0;
    this.#squeezedOn = null;
    this.#stacked = 0;
    this.#gaveWay = false;
    this.#crowd = null;
    this.#vp = viewport;
    this.#perch = null;
    this.#riding = false;
    this.#lying = { t: 0, nudged: false, sought: false };
    this.#disturbed = null;
    this.#footless = 0;
    const waiting = this.#waitForPage(page, viewport.visible);
    // 出生点落在窗口下沿上、那一截贴着字（可见区里别无可站，手机上一屏全是字）：不站在字上，先在画外等着，
    // 等滚到有地方的时候由看门狗落进来
    const floor = waiting ? null : findPlatform(snapshot, this.#cur.anchor);
    if (floor?.semantic === 'edge' && (this.#midPage(page, viewport) || this.#floorSpot(floor, this.#cur.x) === null)) this.#waitOffscreen(viewport.visible);
    // 台面都认出来了，却连窗口下沿都整条贴着字（手机上一屏全是字）：没有出生点，不站在屏幕底边正中的字上
    else if (!waiting && this.#cur.anchor === null && page.platforms.some((p) => p.semantic === 'edge')) this.#waitOffscreen(viewport.visible);
    // 不把视口边当路的宠物，挑中的只是窗口下沿（或者什么都还没认出来）也算没找到地方：页面多半没扫完。
    // 不先站在屏幕底边的字上、过一会儿再跳上去
    if (this.#floorIsTransit() && (this.#cur.anchor === null || floor?.semantic === 'edge')) {
      this.#waitOffscreen(viewport.visible);
      this.#arriving = { left: ARRIVE_WAIT_SEC, known: 0, steady: 0 };
    }
    this.#lastOut = this.#output(1);
  }

  /** 在哪儿出生。不把视口边当路的宠物先不看窗口下沿：内容上有地方就在内容上，不先站在屏幕底边、过一会儿再跳上去 */
  #spawnSpot(snapshot: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): SpawnPoint {
    // 同伴可能也刚落位，画出来的外框还是上一帧画外的：按它报的位置算；正要落到哪儿的，按落脚的那一点算
    const settled = peers.map((p): PetPeerInfo => {
      const to = p.landing ? findPlatform(snapshot, p.landing.platformId) : null;
      return { ...p, bounds: null, ...(p.landing && to ? { x: p.landing.x, y: to.rect.y } : {}) };
    });
    const solve = (snap: PageSnapshot): SpawnPoint =>
      this.#spawner.solve({ snapshot: snap, peers: settled, viewport, bodyWidth: this.#hw() * 2, bodyHeight: this.#h(), spacing: this.#spacing(), random: this.#random });
    if (this.#floorIsTransit()) {
      const pt = solve({ ...snapshot, platforms: snapshot.platforms.filter((p) => p.semantic !== 'edge') });
      if (pt.platformId !== null) return pt;
    }
    return solve(snapshot);
  }

  /**
   * 还没露过面、在画外等页面扫完：一认出能站的地方就直接在那儿出生，和页面早就扫完了一样。
   * 不从屏幕底下一路跳上来（慢设备上两只会一起从字前面飞过去）。页面标了偏爱栖息的台面认出来就去，
   * 别的等台面数稳住了再挑，免得挑中扫到一半时仅有的那块。等久了还没有，才交给看门狗从屏幕边进来
   */
  #arrive(dt: number, page: PageSnapshot, vp: PetWorld['viewport']): void {
    const a = this.#arriving;
    const s = this.#cur;
    const snap = this.#snap;
    if (!a || !snap) return;
    a.left -= dt;
    if (a.left <= 0 || s.stance !== 'airborne' || this.#roam) {
      this.#arriving = null;
      // 等到头了页面上还是一块台面都没有（连窗口下沿也没有）：站在屏幕底边正中，不一直不露面
      if (page.platforms.length === 0 && s.stance === 'airborne' && !this.#roam) {
        this.#flight = null;
        this.#cur = { ...blank(), x: vp.visible.x + vp.visible.width / 2, y: Math.min(vp.height, vp.visible.y + vp.visible.height), facing: s.facing, stance: 'grounded', anchor: null };
        this.#prev = { ...this.#cur };
      }
      return;
    }
    const known = page.platforms.length;
    a.steady = known === a.known ? a.steady + dt : 0;
    a.known = known;
    this.#offscreen += dt;
    const pt = this.#spawnSpot(snap, this.#peers, vp);
    const on = findPlatform(snap, pt.platformId);
    if (!on || on.semantic === 'edge' || (on.perch !== 'preferred' && a.steady < ARRIVE_STEADY_SEC)) return;
    this.#arriving = null;
    this.#waiting = false;
    this.#offscreen = 0;
    this.#flight = null;
    this.#cur = { ...blank(), x: pt.x, y: pt.y, facing: s.facing, stance: 'grounded', anchor: on.id };
    this.#prev = { ...this.#cur };
  }

  /**
   * 出生时页面上还一块真实台面都没认出来（慢设备上第一轮扫描还没扫完）：先待在画外底下，
   * 认出台面后由看门狗从侧边、底边或顶上落进来；一直没有就照旧落到视口底边的地面上。不先站在窗口下沿上干等
   */
  #waitForPage(page: PageSnapshot, vis: PetWorld['viewport']['visible']): boolean {
    const s = this.#cur;
    const anchor = s.anchor === null ? null : findPlatform(page, s.anchor);
    if (anchor !== null && anchor.semantic !== 'edge') return false;
    if (page.platforms.length === 0 || page.platforms.some((p) => p.semantic !== 'edge' && !p.isFixed)) return false;
    this.#waitOffscreen(vis);
    return true;
  }

  /** 先待在画外（底边下面；above：顶边上面）：认出能站的地方后由看门狗从侧边、底边或顶上落进来 */
  #waitOffscreen(vis: PetWorld['viewport']['visible'], above = false): void {
    const s = this.#cur;
    s.y = above ? vis.y - 1 : vis.y + vis.height + this.#h() * 2;
    s.stance = 'airborne';
    s.anchor = null;
    s.vx = 0;
    s.vy = 0;
    this.#prev = { ...s };
    this.#flight = { targetId: null, thrown: false, landBelowY: Infinity, still: above };
    this.#waiting = true;
  }

  /** roamExit：朝边缘外侧奔跑，台面尽头直接走下去；完全离开视口后原地静止 */
  exitThroughEdge(edge: 'left' | 'right'): boolean {
    if (this.#cur.stance === 'dragged') return false;
    this.#getUp();
    this.#clearPeek();
    this.#path = [];
    if (this.#cur.stance === 'climbing') this.#fall(false);
    this.#climb = null;
    this.#hang = null;
    // 被扔在窗口外面缓着、正探着头：本来就在外面了，不用再走出去
    if (this.#fling?.phase === 'out' || this.#fling?.phase === 'peeking') {
      this.#fling = null;
      if (this.#vis) this.#park(this.#cur.x, this.#vis);
      this.#nav = null;
      this.#roam = { edge, gone: true };
      return true;
    }
    this.#fling = null;
    this.#roam = { edge, gone: false };
    this.#nav = { kind: 'point', x: this.#exitX(edge), speed: this.#exitSpeed(edge) };
    this.#refreshRoam();
    return true;
  }

  /** roamEnter：从边缘外侧进入；靠边处有接近 yRatio 高度的台面就跳上去，否则沿地面走进来 */
  enterFromEdge(edge: 'left' | 'right', yRatio: number, vxSign: -1 | 1, page: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void {
    this.spawn(page, peers, viewport);
    this.#arriving = null;
    const snapshot = this.#snap ?? page;
    const s = this.#cur;
    const vis = viewport.visible;
    const hw = this.#hw();
    const h = this.#h();
    const inward = edge === 'left' ? 1 : -1;
    const edgeX = edge === 'left' ? vis.x : vis.x + vis.width;
    const landX = edgeX + inward * hw * 3;
    const wantY = vis.y + clamp(yRatio, 0, 1) * vis.height;
    let target: Platform | null = null;
    let best = Infinity;
    for (const surf of surfacesOf(snapshot)) {
      if (landX < surf.x0 || landX > surf.x1) continue;
      if (surf.y - h < vis.y || surf.y > vis.y + vis.height - (surf.platform.semantic === 'edge' ? 0 : VISIBLE_FEET_PX)) continue;
      const d = Math.abs(surf.y - wantY);
      if (d < best) {
        best = d;
        target = surf.platform;
      }
    }
    const startX = edgeX - inward * (hw + 1);
    s.facing = inward > 0 ? 1 : -1;
    // 不把视口边当路的宠物不沿着窗口下沿走进来（什么也没画，还压着那一截的字）：直接跳上靠边的台面；
    // 靠边没有、或者页面还没扫完，就在那一侧画外等着，看门狗一认出能站的地方就让它进来
    if (this.#floorIsTransit()) {
      this.#waitOffscreen(vis);
      s.x = startX;
      this.#prev = { ...s };
      // 同伴正在半空（两只一起接过来，前一只刚起跳）：等它落定再进，不落在同一处叠着
      if (!peers.some((p) => p.stance === 'airborne')) this.#hopBackIn(snapshot, viewport, false);
      this.#lastOut = this.#output(1);
      return;
    }
    // 地面比任何台面都更贴近目标高度时走进来
    const floorY = viewport.height;
    if (target && Math.abs(floorY - wantY) >= best) {
      const g = this.#p.gravityPx * this.#scale;
      const sol = solveJump(startX, target.rect.y, landX, target.rect.y, g, h * 0.9, Infinity);
      if (sol) {
        s.x = startX;
        s.y = target.rect.y;
        this.#prev = { ...s };
        this.#launch(sol.vx, sol.vy, target.id, false);
        this.#lastOut = this.#output(1);
        return;
      }
    }
    s.x = startX;
    s.y = floorY;
    s.stance = 'grounded';
    s.anchor = null;
    s.vx = vxSign * this.#p.walkSpeedPx * this.#scale;
    this.#prev = { ...s };
    this.#nav = { kind: 'point', x: landX, speed: this.#p.walkSpeedPx };
    this.#lastOut = this.#output(1);
  }

  /** 指令即时反映到 getState() 的漫游字段（位置等到下一次 step 才更新） */
  #refreshRoam(): void {
    const out = this.#lastOut;
    if (!out) return;
    const roam = this.#roam ? (this.#roam.gone ? 'gone' : 'exiting') : null;
    if ((out.roam ?? null) !== roam) this.#lastOut = { ...out, roam };
  }

  /** 跑出边缘的速度（缩放前的像素 / 秒）：至少奔跑速度，路远时提速到 ROAM_EXIT_RUN_SEC 内跑完 */
  #exitSpeed(edge: 'left' | 'right'): number {
    const run = this.#p.runSpeedPx;
    const need = Math.abs(this.#exitX(edge) - this.#cur.x) / (ROAM_EXIT_RUN_SEC * this.#scale);
    return Math.min(run * ROAM_EXIT_MAX_SPEEDUP, Math.max(run, need));
  }

  #exitX(edge: 'left' | 'right'): number {
    const w = this.#snap?.viewport.width ?? 0;
    const out = this.#hw() * 3;
    return edge === 'left' ? -out : w + out;
  }

  getState(): LocomotionSnapshot {
    return this.#lastOut ?? this.#output(1);
  }

  /** least：真走得成的不到这么远（px）就不动身（返回 false）。台面到了头、同伴挡在前面，说好的一段路常常只剩几步 */
  moveToPoint(x: number, opts?: { readonly speed?: 'walk' | 'run' | undefined; readonly backwards?: boolean | undefined; readonly least?: number | undefined }): boolean {
    if (this.#cur.stance === 'dragged') return false;
    if (opts?.least !== undefined && this.#wayTo(x) < opts.least) return false;
    this.#getUp();
    this.#roam = null;
    this.#clearPeek();
    this.#releaseHang();
    this.endGlide();
    this.#path = [];
    // 就停在这儿：收得住脚的最近一处，不冲过头再退回来
    const { x: from, vx } = this.#cur;
    const slide = this.#cur.stance === 'grounded' ? Math.sign(vx) * this.#brakingPx() : 0;
    const ahead = (x - from) * Math.sign(vx);
    const to = slide !== 0 && ahead > -HERE_PX && ahead < Math.abs(slide) ? from + slide : x;
    this.#nav = { kind: 'point', x: to, speed: opts?.speed === 'run' ? this.#p.runSpeedPx : this.#p.walkSpeedPx, ...(opts?.backwards === true ? { back: true } : {}) };
    return true;
  }

  navigateToPlatform(
    platformId: EntityId,
    opts?: { readonly preferClimb?: boolean | undefined; readonly anchorRatio?: number | undefined; readonly speed?: 'walk' | 'run' | undefined; readonly viaOffscreen?: boolean | undefined; readonly overContent?: boolean | undefined; readonly x?: number | undefined },
  ): boolean {
    if (this.#cur.stance === 'dragged') return false;
    this.#getUp();
    const crowd = this.#crowd;
    if (opts?.overContent === true && this.#snap && this.#page) {
      this.#crowd = { id: platformId, left: CROWD_STAY_SEC };
      this.#snap = this.#withCrowd(this.#snap, this.#page, platformId);
    }
    const target = findPlatform(this.#snap, platformId);
    if (!target || !standable(target) || this.#topAbove(target)) {
      this.#crowd = crowd;
      return false;
    }
    const at: Spot = opts?.x === undefined ? opts?.anchorRatio ?? 0.5 : { dx: opts.x - target.rect.x };
    // 自己闲逛：不专程去踩窗口下沿（找站在那儿的同伴打招呼）。那儿只是没处可站时的落脚处，落上去马上又跳回内容上，
    // 去处还在就再去一趟，没完没了
    if (opts?.viaOffscreen === false && target.semantic === 'edge' && this.#floorIsTransit() && this.#cur.anchor !== target.id) return false;
    // 自己闲逛：同伴已经站满的一小截不去。挤上去只会叠在一起，再把原来站着的那只挤走
    if (opts?.viaOffscreen === false && this.#floorIsTransit() && target.id !== this.#cur.anchor && this.#onPeer(target.id, target.rect.y, this.#perchX(target, at))) return false;
    this.#roam = null;
    this.#clearPeek();
    this.#releaseHang();
    this.endGlide();
    const going = this.#beginNav(target, at, opts?.preferClimb ?? false, null, opts?.speed === 'run', opts?.viaOffscreen ?? true);
    if (going && this.#nav?.kind === 'platform') this.#nav.stroll = opts?.viaOffscreen === false;
    return going;
  }

  /**
   * 滑翔到目标台面（纸飞机）：轻轻抬起，再以约 320px/s 的水平速度、打折的重力缓缓落到目标上；
   * 途中飞过别的卡片不停。必须站在台面上才能起飞。
   * airSec：想在空中待多久，比直接滑过去长的话就先兜一圈（见 air-tour.ts）；空不出地方时照旧直接滑过去
   * facing：兜圈时只朝这一边起飞（先问过 glideFacing、已经转过身瞄好了的）
   * overContent：落下去身子会压住字的也肯去，同 navigateToPlatform
   * leastSec：兜不成圈、直接滑过去又待不到这么久的就不飞
   * clearOfPeers：落下来要从站在那儿、睡在那儿的同伴身上穿过去的不飞
   */
  glideTo(platformId: EntityId, opts?: { readonly anchorRatio?: number | undefined; readonly airSec?: number | undefined; readonly facing?: -1 | 1 | undefined; readonly overContent?: boolean | undefined; readonly leastSec?: number | undefined; readonly clearOfPeers?: boolean | undefined }): boolean {
    this.#getUp();
    const s = this.#cur;
    const plan = this.#planGlide(platformId, opts);
    if (!plan) return false;
    const { target, path, vis, vx, vy, gravityScale } = plan;
    if (opts?.overContent === true && this.#snap && this.#page) {
      this.#crowd = { id: platformId, left: CROWD_STAY_SEC };
      this.#snap = this.#withCrowd(this.#snap, this.#page, platformId);
    }
    this.#roam = null;
    this.#clearPeek();
    this.#nav = null;
    this.#path = [];
    s.facing = plan.facing;
    this.#launch(vx, vy, target.id, false);
    this.#flight =
      path && vis
        ? { targetId: target.id, targetTop: target.rect.y, thrown: false, gravityScale, onlyTarget: true, glide: true, restDx: plan.goalX - target.rect.x, tour: { path, t: 0, shift: 0, ratio: opts?.anchorRatio ?? 0.5, frame: tourFrame(vis, target.rect) } }
        : { targetId: target.id, targetTop: target.rect.y, thrown: false, gravityScale, onlyTarget: true, glide: true, restDx: plan.goalX - target.rect.x };
    return true;
  }

  /**
   * 照 glideTo 的样子起飞的话，先朝哪一边飞（兜圈时不一定朝着目标）；飞不了返回 null。折纸飞机的技能先转过去，不瞄着一边、往另一边飞。
   * from：不从脚下，从那块台面上的那一处起飞的话（脚下飞不起来，先问问走几步行不行；同伴占着的地方不行）
   */
  glideFacing(platformId: EntityId, opts?: { readonly anchorRatio?: number | undefined; readonly airSec?: number | undefined; readonly facing?: -1 | 1 | undefined; readonly overContent?: boolean | undefined; readonly leastSec?: number | undefined; readonly clearOfPeers?: boolean | undefined; readonly from?: { readonly platformId: EntityId; readonly x: number } | undefined }): -1 | 1 | null {
    return this.#planGlide(platformId, opts)?.facing ?? null;
  }

  /** 滑翔朝 dir 那边落到 goalX：先在离它多远的地方挨着台面。台面从那一头到落点没那么长的，少滑一点、不滑 */
  #skidRoom(target: Platform, goalX: number): (dir: -1 | 1) => number {
    const seg = this.#nearestSeg(target, goalX) ?? ([target.rect.x, target.rect.x + target.rect.width] as const);
    return (dir) => clamp((dir > 0 ? goalX - seg[0] : seg[1] - goalX) - this.#hw(), 0, SKID * this.#h());
  }

  #planGlide(platformId: EntityId, opts: { readonly anchorRatio?: number | undefined; readonly airSec?: number | undefined; readonly facing?: -1 | 1 | undefined; readonly overContent?: boolean | undefined; readonly leastSec?: number | undefined; readonly clearOfPeers?: boolean | undefined; readonly from?: { readonly platformId: EntityId; readonly x: number } | undefined } | undefined): { readonly target: Platform; readonly goalX: number; readonly facing: -1 | 1; readonly vx: number; readonly vy: number; readonly gravityScale: number; readonly path: AirTour | null; readonly vis: Rect2D | null } | null {
    const { from } = opts ?? {};
    const ground = from ? findPlatform(this.#page, from.platformId) : null;
    const s = from && ground ? { x: from.x, y: ground.rect.y, anchor: ground.id } : this.#cur;
    const target = findPlatform(opts?.overContent === true && this.#snap && this.#page ? this.#withCrowd(this.#snap, this.#page, platformId) : this.#snap, platformId);
    if (!target || !standable(target) || (from && !ground) || this.#cur.stance !== 'grounded' || this.#den) return null;
    // 那儿站着同伴，走不到跟前
    if (from && ground && this.#taken(ground.id, ground.rect.y).some((q) => Math.abs(q.x - from.x) < q.gap)) return null;
    const goalX = this.#perchX(target, opts?.anchorRatio ?? 0.5);
    const skid = this.#skidRoom(target, goalX);
    const far = goalX - s.x;
    const dx = Math.abs(far) > this.#h() ? far - Math.sign(far) * skid(far < 0 ? -1 : 1) : far;
    const drop = target.rect.y - s.y; // 正数 = 目标更低
    const h = this.#h();
    const rise = Math.max(GLIDE_RISE_RATIO * h, -drop + GLIDE_RISE_RATIO * h);
    const time = Math.max(0.6, Math.abs(dx) / (GLIDE_SPEED_PX * this.#scale));
    // 已知飞行时间与弧顶高度，反解等效重力：y(T) = vy·T + ½gT² = drop，vy = −√(2g·rise)
    const u = (Math.sqrt(2 * rise) + Math.sqrt(2 * (rise + drop))) / time;
    const g = this.#p.gravityPx * this.#scale;
    const gEff = clamp(u * u, g * 0.04, g);
    const vy = -Math.sqrt(2 * gEff * rise);
    const tUp = -vy / gEff;
    const tDown = Math.sqrt((2 * (rise + drop)) / gEff);
    const vis = this.#vis;
    // 窗口窄、空不出滑的那一段：少滑一点、不滑，圈照兜
    const tour = (share: number): AirTour | null =>
      opts?.airSec !== undefined && opts.airSec > tUp + tDown + 1 && vis !== null
        ? planAirTour({ x: s.x, y: s.y, goalX, goalY: target.rect.y, h, within: { left: vis.x, right: vis.x + vis.width, top: vis.y }, speed: GLIDE_SPEED_PX * this.#scale, sec: opts.airSec, dir: opts.facing, skid: (dir) => skid(dir) * share })
        : null;
    // 落下去的那块上站着、睡着同伴：飞机的机身和它叠上一大块，就是从它身上穿过去
    const met = opts?.clearOfPeers === true ? this.#peers.flatMap((p) => (p.stance !== 'airborne' && p.bounds && this.#crowds(p, target.id, target.rect.y) ? [p.bounds] : [])) : [];
    const through = (sec: number, at: (t: number) => { readonly x: number; readonly y: number }): boolean => {
      for (let t = 0; met.length > 0 && t <= sec; t += 0.04) {
        const { x, y } = at(t);
        if (met.some((b) => Math.min(x + PLANE.half * h, b.x + b.width) - Math.max(x - PLANE.half * h, b.x) > PLANE_PAST * b.width && Math.min(y, b.y + b.height) - Math.max(y - PLANE.tall * h, b.y) > PLANE_PAST * b.height)) return true;
      }
      return false;
    };
    const tourClear = (share: number): AirTour | null => {
      const t = tour(share);
      return t && !through(t.sec, (sec) => t.at(sec)) ? t : null;
    };
    const path = tourClear(1) ?? tourClear(0.5) ?? tourClear(0);
    if (path && vis) {
      const p = path.at(0);
      return { target, goalX, facing: p.facing, vx: p.vx, vy: p.vy, gravityScale: TOUR_DROP_GRAVITY, path, vis };
    }
    // 折了半天、嗖一下就到了的不算飞
    if (opts?.leastSec !== undefined && tUp + tDown < opts.leastSec) return null;
    // 兜不成圈、直接滑过去：就站在这块上的，要飞过去的那一头够远才飞，不然原地不动；目标差不多在头顶上、脚底下的不去，那是坐电梯
    if (Math.abs(far) < (target.id === s.anchor ? h * GLIDE_SAME_MIN : Math.abs(drop) * GLIDE_SLOPE_MIN[drop < 0 ? 'up' : 'down'])) return null;
    const vx = dx / (tUp + tDown);
    if (through(tUp + tDown, (t) => ({ x: s.x + vx * t, y: s.y + vy * t + (gEff * t * t) / 2 }))) return null;
    return { target, goalX, facing: dx < 0 ? -1 : 1, vx, vy, gravityScale: gEff / g, path: null, vis };
  }

  /** 滑翔到一半不飞了：从这会儿的位置自由下落，下面有什么接什么。没在滑翔时什么也不做 */
  endGlide(): void {
    if (this.#flight?.glide !== true) return;
    // 页面一下滚走，人在窗口上面：在画外等着回来，不从顶上一路掉过整屏
    const vis = this.#vis;
    if (vis !== null && this.#cur.y < vis.y) {
      this.#waitOffscreen(vis, true);
      this.#waiting = false;
      return;
    }
    this.#flight = { targetId: null, thrown: false };
    // 飞机展开成一张纸，兜不住风了：不带着巡航的速度横着冲出去
    this.#cur.vx = clamp(this.#cur.vx, -GLIDE_CUT_VX * this.#scale, GLIDE_CUT_VX * this.#scale);
    this.#cur.vy = Math.max(0, this.#cur.vy);
  }

  /**
   * 倒挂在所站台面的下沿，挂点横坐标 x。从离自己近的一侧爬下去。去那个角的路上站着同伴：
   * - 访客点了名的（holdGround 期间）：哪一头、压不压字，点的时候已经挑过了。就从 x 那一头下去，从同伴身边一晃而过，不能不演
   * - 自己起意的：另一头不远、外头空得下身子就走另一侧，也不行返回 false
   * 哪一头底下有字由 hangSpots 挑地方时避开。挂住后 inTransit 为 false。
   * 之后任何移动指令（moveToPoint、navigateToPlatform、glideTo、abortTransit 等）都会先原路爬回台面
   */
  hangUnder(platformId: EntityId, x: number): boolean {
    this.#getUp();
    const s = this.#cur;
    const page = this.#page;
    const p = findPlatform(this.#snap, platformId);
    if (!page || !p || s.stance !== 'grounded' || s.anchor !== platformId || this.#den) return false;
    const hw = this.#hw();
    const lo = p.rect.x + hw;
    const hi = p.rect.x + p.rect.width - hw;
    if (lo > hi) return false;
    const hx = clamp(x, lo, hi);
    const mid = p.rect.x + p.rect.width / 2;
    const edge = (d: -1 | 1): number => (d < 0 ? p.rect.x : p.rect.x + p.rect.width);
    const close = (d: -1 | 1): boolean => Math.abs(edge(d) - s.x) <= this.#h() * HANG_WALK_MAX;
    // 从同伴身上穿过去才走得到那个角
    const inTheWay = (d: -1 | 1): boolean => this.#taken(p.id, p.rect.y).some((q) => (q.x - s.x) * d > 0 && q.x > p.rect.x && q.x < p.rect.x + p.rect.width);
    const near: -1 | 1 = s.x < mid ? -1 : 1;
    const far: -1 | 1 = near < 0 ? 1 : -1;
    const asked: -1 | 1 = hx < mid ? -1 : 1;
    const side = this.#holding ? (close(asked) ? asked : near) : !inTheWay(near) ? near : close(far) && !inTheWay(far) && roomBeside(page, p, far, this.#h()) ? far : null;
    if (side === null) return false;
    const sideX = edge(side);
    this.#roam = null;
    this.#clearPeek();
    this.#nav = null;
    this.#path = [];
    this.#climb = null;
    s.vx = 0;
    s.stance = 'climbing';
    s.anchor = null;
    this.#anchorRect = spanOf(this.#page, p);
    this.#hang = { id: p.id, side, phase: 'latch', t: 0, dx: hx - p.rect.x, latchSec: Math.max(HANG_ROUND_SEC, Math.abs(this.#hugX(sideX, side) - s.x) / (this.#p.runSpeedPx * this.#scale)) };
    return true;
  }

  enterPeek(occluderId: EntityId): boolean {
    this.#getUp();
    const snap = this.#snap;
    const occ = snap?.occluders.find((o) => o.id === occluderId);
    if (!snap || !occ || this.#cur.stance === 'dragged' || this.#hang || this.#leans(occluderId)) return false;
    if (this.#peekOver && this.#enterDen(snap, occ)) return true;
    const h = this.#h();
    const hw = this.#hw();
    // 站位：身体约七成藏在卡片后、头从侧边探出；脚下台面必须让卡片挡住至少 35% 身高
    // 视口底边的地面只是退路：躲在卡片后面也要站在看得见的台面上（站在屏幕下沿上探头像踩着空气）
    let best = null as { p: Platform; x: number; d: number } | null;
    for (const pass of ['real', 'ground'] as const) {
      for (const p of snap.platforms) {
        if (!standable(p) || (p.semantic === 'edge') !== (pass === 'ground')) continue;
        const y = p.rect.y;
        if (y - occ.rect.y < h * 0.35 || y > occ.rect.y + occ.rect.height + 2) continue;
        // 地面只在卡片自己就坐在视口底边上时用：卡片伸出底边外，站在底边上就是踩着屏幕边、挡在卡片前面
        if (pass === 'ground' && y < occ.rect.y + occ.rect.height - 2) continue;
        for (const x of [occ.rect.x + hw * 0.4, occ.rect.x + occ.rect.width - hw * 0.4]) {
          // 卡片边就是屏幕边（通栏的页脚、深色区块）：从那儿探头等于挂在屏幕边上
          if (segmentAt(p, x) < 0 || x < this.#edgeInset() || x > snap.viewport.width - this.#edgeInset()) continue;
          // 同伴站着的地方不去挤：两只叠在一起，一只把另一只整个挡住
          if (this.#peers.some((peer) => this.#crowds(peer, p.id, y) && Math.abs(peer.x - x) < this.#gapTo(peer))) continue;
          const d = Math.abs(x - this.#cur.x) + Math.abs(y - this.#cur.y);
          if (!best || d < best.d) best = { p, x, d };
        }
      }
      if (best) break;
    }
    if (!best) return false;
    if (best.p.id === this.#cur.anchor && Math.abs(best.x - this.#cur.x) < 1 && this.#cur.stance === 'grounded') {
      this.#peek = occluderId;
      this.#cur.facing = best.x < occ.rect.x + occ.rect.width / 2 ? -1 : 1;
      return true;
    }
    // 躲猫猫是闲着时的事：到不了就不躲，不为它从屏幕底边走出画再落回来
    if (!this.#beginNav(best.p, 0.5, false, best.x, false, false)) return false;
    this.#pendingPeek = occluderId;
    return true;
  }

  #peekBody(): PeekBody {
    const px = this.#heightPx * this.#scale;
    return { tall: px * this.#paintBox.above, half: Math.max(this.#hw(), px * this.#paintBox.halfWidth), show: px * (this.#peekOver?.show ?? 0) };
  }

  /**
   * 躲到这张卡片的上沿后面去：就站在上沿上的，原地蹲下去；别处的，跳到卡片后面（身子一到卡片那儿就被它挡住）。
   * 正站在卡片前面、或者离得太远的，先沿着脚下走到它旁边。没有能探头的地方、走不过去就是 false。
   * walk 为 false：已经走过一趟了，还是跳不过去（路上站着同伴，页面又滚了）就算了，不一趟趟往同一处走
   */
  #enterDen(snap: PageSnapshot, occ: PageSnapshot['occluders'][number], walk = true): boolean {
    const s = this.#cur;
    const page = this.#page;
    const vis = this.#vis;
    if (!page || !vis || s.stance !== 'grounded' || this.#roam || this.#den?.leap || this.#feetUnseen()) return false;
    const body = this.#peekBody();
    const taken = (x: number): boolean => this.#peers.some((p) => Math.abs(p.x - x) < this.#gapTo(p) && p.y > occ.rect.y - body.tall * 1.5 && (p.bounds?.y ?? p.y) < occ.rect.y + body.tall);
    const spot = peekSpot(page, occ, body, s.x, vis, (x) => !taken(x));
    if (!spot) return false;
    if (s.anchor === occ.id && Math.abs(spot.x - s.x) < 1) {
      this.#nav = null;
      this.#path = [];
      s.vx = 0;
      this.#den = { id: occ.id, t: 0, look: 0, sunk: this.#den?.sunk ?? 0, leap: null };
      this.#hideBehind(occ);
      return true;
    }
    if (this.#den) return false;
    const y = spot.p.rect.y + body.tall;
    const near = (x: number): boolean => Math.abs(spot.x - x) <= this.#h() * DEN_LEAP_DX && !inFrontOf(occ.rect, x, s.y, body);
    if (Math.abs(y - s.y) > this.#h() * DEN_LEAP_DY) return false;
    if (!near(s.x)) {
      if (!walk) return false;
      const seg = findPlatform(snap, s.anchor)?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
      if (!seg) return false;
      const reach = this.#h() * DEN_LEAP_DX * 0.95;
      const [x] = [occ.rect.x - body.half - 2, occ.rect.x + occ.rect.width + body.half + 2, spot.x - reach, spot.x + reach]
        .filter((q) => q >= seg[0] && q <= seg[1] && near(q) && Math.abs(q - s.x) > 2 && Math.abs(q - s.x) <= this.#h() * DEN_WALK_MAX)
        .sort((a, b) => Math.abs(a - s.x) - Math.abs(b - s.x));
      if (x === undefined || !this.moveToPoint(x)) return false;
      this.#pendingPeek = occ.id;
      return true;
    }
    this.#den = { id: occ.id, t: 0, look: 0, sunk: 0, leap: null };
    this.#hideBehind(occ);
    this.#denLeap(this.#den, null, spot.x - spot.p.rect.x, { x: spot.x, y });
    return true;
  }

  /** 脸朝卡片宽的那边 */
  #hideBehind(occ: PageSnapshot['occluders'][number]): void {
    this.#peek = occ.id;
    this.#pendingPeek = null;
    this.#cur.facing = this.#cur.x < occ.rect.x + occ.rect.width / 2 ? 1 : -1;
  }

  /** 起跳：弧顶和用时按重力算，往高处跳正好在落点上停住 */
  #denLeap(den: Den, to: EntityId | null, dx: number, goal: { readonly x: number; readonly y: number }): void {
    const s = this.#cur;
    const rise = Math.max(Math.abs(goal.y - s.y) / 4 + this.#h() * 0.15, Math.abs(goal.x - s.x) * DEN_LEAP_ARC);
    den.leap = { from: { x: s.x, y: s.y }, to, dx, rise, sec: Math.sqrt((8 * rise) / (this.#p.gravityPx * this.#scale)), u: 0 };
    this.#squeezedOn = null;
    this.#nav = to === null ? null : this.#nav;
    this.#path = [];
    s.facing = goal.x < s.x ? -1 : 1;
    s.stance = 'airborne';
    s.anchor = null;
    this.#anchorRect = null;
    this.#flight = null;
    s.squashV += 3;
  }

  /** 正跳进去、跳出来的一小步：落点跟着那块台面走，页面滚着也落得准。那块没了就照常往下掉 */
  #denLeapStep(den: Den, leap: NonNullable<Den['leap']>): void {
    const s = this.#cur;
    const to = findPlatform(this.#page, leap.to ?? den.id);
    if (!to) {
      this.#den = null;
      this.#clearPeek();
      this.#flight = { targetId: null, thrown: false };
      return;
    }
    leap.u = Math.min(1, leap.u + FIXED_DT / leap.sec);
    const at = arcAt(leap.from, { x: to.rect.x + leap.dx, y: to.rect.y + (leap.to === null ? this.#peekBody().tall : 0) }, leap.rise, leap.u);
    s.vx = (at.x - s.x) / FIXED_DT;
    s.vy = (at.y - s.y) / FIXED_DT;
    s.x = at.x;
    s.y = at.y;
    if (leap.u < 1) return;
    s.vx = 0;
    s.vy = 0;
    s.stance = 'grounded';
    s.anchor = to.id;
    s.y = to.rect.y;
    this.#anchorRect = spanOf(this.#page, to);
    this.#prev = { ...s };
    if (leap.to !== null) {
      this.#den = null;
      s.squashV -= 3;
      return;
    }
    // 落在卡片后面：已经整个藏住了，停一停就探头
    den.leap = null;
    den.sunk = 1;
    den.t = DEN_SINK_SEC;
    const card = this.#snap?.occluders.find((o) => o.id === den.id);
    if (card && this.#peek === den.id) this.#hideBehind(card);
  }

  /**
   * 躲着的一小步：先整个藏住，停一停，再慢慢探出头来。不看了，上沿上站得下就站上去；站不下（上面紧挨着字）就缩回去，
   * 从卡片后面跳出来，落到近处站得下的地方
   */
  #denStep(vp: PetWorld['viewport']): void {
    const den = this.#den;
    if (!den || den.leap) return;
    const s = this.#cur;
    // 脚下的卡片没了
    if (s.stance !== 'grounded' || s.anchor !== den.id) {
      this.#quitDen();
      return;
    }
    const top = findPlatform(this.#snap, den.id);
    const body = this.#peekBody();
    const pane = (top && clipOf(this.#page, top)?.y) ?? -Infinity;
    // 上沿都快贴着内层滚动区的上边了：站起来整个身子都露在区外面，也算站不下
    const roomy = top !== null && segmentAt(top, s.x, 1) >= 0 && s.y - pane >= body.show / 2;
    const vis = vp.visible;
    const bottom = vis.y + vis.height;
    // 卡片的上沿滚出了画面（放大网页以后，也可能是画面挪到了旁边），站起来也看不见了：不接着躲
    if (s.y < vis.y || s.y - body.tall > bottom || s.x + body.half < vis.x || s.x - body.half > vis.x + vis.width) {
      this.#den = null;
      this.#clearPeek();
      if (!roomy) this.#waitOffscreen(vis, s.y < vis.y);
      return;
    }
    // 站起来还看得见，露出来的那点头却看不见了：不蹲在画面外面看
    if (this.#peek !== null && (s.y - body.show >= bottom || s.x < vis.x || s.x > vis.x + vis.width)) this.#clearPeek();
    // 探出来的头被页头、内层滚动区的上边挡掉了一半：页面滚过去了，不看了
    const lid = Math.max(this.#frontBottom(s.x) ?? -Infinity, pane);
    // 鼠标放上去卡片歪了起来，也不看了
    if (this.#peek !== null && (lid > s.y - body.show / 2 || this.#leans(den.id))) this.#clearPeek();
    // 头那儿又冒出一行字来：不挡着，不看了
    den.look += FIXED_DT;
    if (this.#peek !== null && den.look >= DEN_LOOK_SEC) {
      den.look = 0;
      if (this.#page && !headFits(this.#page, den.id, body, s.x)) this.#clearPeek();
    }
    const peeking = this.#peek === den.id;
    den.t += FIXED_DT;
    const hiding = den.t < DEN_SINK_SEC + DEN_HIDE_SEC;
    const goal = peeking ? (hiding ? 1 : this.#peekSunk()) : roomy ? 0 : 1;
    const step = FIXED_DT / (peeking && !hiding ? DEN_RISE_SEC : DEN_SINK_SEC);
    den.sunk = den.sunk < goal ? Math.min(goal, den.sunk + step) : Math.max(goal, den.sunk - step);
    if (peeking || den.sunk !== goal) return;
    if (roomy) this.#den = null;
    else this.#leaveDen(den, vp, body);
  }

  /** 从卡片后面跳出来：落到近处站得下、不挡在这张卡片前面的地方；要去的那块台面优先。一处也没有就从后面悄悄离场，等着从屏幕边回来 */
  #leaveDen(den: Den, vp: PetWorld['viewport'], body: PeekBody): void {
    const s = this.#cur;
    const snap = this.#snap;
    const card = findPlatform(this.#page, den.id)?.rect;
    const vis = vp.visible;
    const y0 = s.y + body.tall;
    let best = null as { p: Platform; x: number; d: number } | null;
    for (const surf of snap && card ? surfacesOf(snap) : []) {
      const p = surf.platform;
      if (!card || p.id === den.id || surf.y - body.tall < vis.y || surf.y > vis.y + vis.height + 0.5) continue;
      const inset = Math.min(this.#hw(), (surf.x1 - surf.x0) / 2);
      for (const want of [s.x, card.x - body.half - 2, card.x + card.width + body.half + 2]) {
        const x = clamp(want, surf.x0 + inset, surf.x1 - inset);
        if (x < vis.x + this.#edgeInset() || x > vis.x + vis.width - this.#edgeInset() || inFrontOf(card, x, surf.y, body) || this.#onPeer(p.id, surf.y, x)) continue;
        if (Math.abs(x - s.x) > this.#h() * DEN_OUT_MAX || Math.abs(surf.y - y0) > this.#h() * DEN_LEAP_DY) continue;
        const d = Math.hypot(x - s.x, surf.y - y0) + (p.semantic === 'edge' ? this.#h() * 2 : 0) - (this.#nav?.kind === 'platform' && this.#nav.id === p.id ? this.#h() * DEN_OUT_MAX : 0);
        if (!best || d < best.d) best = { p, x, d };
      }
    }
    if (!best) {
      this.#den = null;
      this.#waitOffscreen(vis);
      return;
    }
    s.y = y0;
    this.#prev = { ...this.#prev, y: y0 };
    den.sunk = 0;
    this.#denLeap(den, best.p.id, best.x - best.p.rect.x, { x: best.x, y: best.p.rect.y });
  }

  /** 不躲了，身子归别的动作管：从这会儿画出来的高度接着动，不先弹回上沿上；跳到一半的那一跳也作废 */
  #quitDen(): void {
    if (!this.#den) return;
    const dy = this.#den.leap ? 0 : this.#sunkPx();
    this.#cur.y += dy;
    this.#prev = { ...this.#prev, y: this.#prev.y + dy };
    this.#den = null;
    this.#clearPeek();
  }

  /** 卡片的上沿滚出了内层滚动区：探着的头跟着看不见了。和滚出窗口一样，在画外等着回来，不留半个头在滚动区外面 */
  #denOutOfPane(dt: number, page: PageSnapshot, vp: PetWorld['viewport']): void {
    const perch = this.#perch;
    const s = this.#cur;
    if (!this.#den || this.#den.leap || !perch || s.stance !== 'grounded' || s.anchor !== perch.id) return;
    perch.follow(page, dt, vp.visible, this.#hw() * 0.5);
    const clip = perch.clip(page);
    if (clip === null || (perch.y >= clip.y - 1 && perch.y - this.#peekBody().tall <= clip.y + clip.height)) return;
    this.#den = null;
    this.#clearPeek();
    this.#nav = null;
    this.#path = [];
    this.#anchorRect = null;
    this.#waitOffscreen(vp.visible, perch.y < clip.y);
  }

  /** 探着头的时候身子沉下去几成（den.sunk） */
  #peekSunk(): number {
    return clamp((this.#peekOver?.sink ?? 1) / this.#paintBox.above, 0, 1);
  }

  /** 蹲下去以后，画出来的脚比卡片上沿低多少 */
  #sunkPx(): number {
    return (this.#den?.sunk ?? 0) * this.#heightPx * this.#scale * this.#paintBox.above;
  }

  exitPeek(): void {
    // 躲在上沿后面的：自己站起来、跳出来（#denStep）
    if (this.#den) {
      this.#clearPeek();
      return;
    }
    const occ = this.#snap?.occluders.find((o) => o.id === this.#peek);
    this.#clearPeek();
    if (occ && this.#cur.stance === 'grounded') {
      const outward = this.#cur.x < occ.rect.x + occ.rect.width / 2 ? -1 : 1;
      this.moveToPoint(this.#cur.x + outward * this.#hw() * 1.6);
    }
  }

  clearGround(): PageSnapshot | null {
    // 躺着时每帧不挑台面，有人问起再挑
    return this.#bed && this.#page && this.#vp ? this.#roomy(this.#page, this.#vp, this.#settleForWords()) : this.#snap;
  }

  hop(impulseVy?: number, vx?: number): void {
    this.#getUp();
    if (this.#den) this.#clearPeek();
    this.#pendingHop = { vy: impulseVy ?? -560 * Math.sqrt(this.#scale), vx: vx ?? this.#cur.vx };
  }

  beginDrag(x: number, y: number): void {
    this.#getUp();
    // 离场途中被拎起：取消离场（拎回视口内的宠物照常生活）
    this.#roam = null;
    this.#refreshRoam();
    this.#nav = null;
    this.#path = [];
    this.#climb = null;
    this.#hang = null;
    this.#flight = null;
    this.#skid = null;
    this.#quitDen();
    this.#clearPeek();
    if (this.#cur.stance !== 'dragged') this.#lifted = this.#cur.stance === 'grounded' && this.#cur.anchor !== null ? { id: this.#cur.anchor, x: this.#cur.x, y } : null;
    this.#fling = null;
    this.#floorPut = 0;
    this.#cur.stance = 'dragged';
    this.#cur.anchor = null;
    this.#anchorRect = null;
    this.#dragTarget = { x, y };
    this.#heldAt = 0;
    this.#dragVx = 0;
  }

  moveDrag(x: number, y: number, _dx?: number, _dy?: number): void {
    if (this.#cur.stance !== 'dragged') return;
    this.#dragTarget = { x, y };
  }

  releaseDrag(vx: number, vy: number): void {
    if (this.#cur.stance !== 'dragged') return;
    const t = this.#dragTarget;
    this.#hand = t && { y: t.y, hung: Math.max(0, this.#cur.y - (t.y + this.#h() * HOLD_MID)) };
    this.#dragTarget = null;
    this.#cur.stance = 'airborne';
    this.#cur.vx = clamp(vx, -MAX_THROW_SPEED, MAX_THROW_SPEED);
    this.#cur.vy = clamp(vy, -MAX_THROW_SPEED, MAX_THROW_SPEED);
    this.#flight = { targetId: null, thrown: true };
    this.#dropped = true;
    // 用力扔的飞到哪儿算哪儿，不替它挑落点；把窗口边当墙的宠物照旧在里面弹
    if (this.#floorIsTransit() && Math.hypot(vx, vy) >= FLING_SPEED) this.#fling = { phase: 'flying', thrown: true, t: 0, edge: 'bottom', away: 0, entry: null, shown: 0, ducks: 0 };
    // 大半个身子已经在窗口左右边外面才松的手：就从这边出去，过一会儿从同一边探头回来，不从老远的另一头冒出来
    else if (this.#floorIsTransit() && this.#vis !== null && (this.#cur.x < this.#vis.x || this.#cur.x > this.#vis.x + this.#vis.width)) {
      this.#cur.vx = this.#cur.x < this.#vis.x ? -FLING_SPEED : FLING_SPEED;
      this.#fling = { phase: 'flying', thrown: false, t: 0, edge: 'bottom', away: 0, entry: null, shown: 0, ducks: 0 };
    } else this.#checkLanding = true;
  }

  abortTransit(): void {
    this.#nav = null;
    this.#path = [];
    this.#pendingPeek = null;
    if (this.#hang) {
      // 倒挂中被打断：原路爬回台面，不从半空掉下去
      this.#releaseHang();
      return;
    }
    if (this.#cur.stance === 'climbing') this.#fall(false);
    this.#climb = null;
    if (this.#flight) this.#flight = { targetId: null, thrown: this.#flight.thrown };
  }

  // ───────────── 睡觉：身子归床管 ─────────────

  /**
   * 睡着的身子不自己动：躺稳以后不走寻路、让位、离屏回归那一套，每帧只跟着床（Bed）走。要它动，得先叫醒它（回到 'free'）。
   * 演着把戏的（'busy'）照样走物理，只是不再自己换地方
   */
  setComposure(composure: LocomotionComposure): void {
    if (composure === this.#composure) return;
    if (this.#composure === 'asleep') this.#getUp();
    // 倒挂着被叫停（让它睡、弹出了对话框）：先爬回台面，不留在卡片下沿外面挂着
    if (this.#composure === 'busy') this.#releaseHang();
    this.#composure = composure;
    if (composure !== 'asleep') return;
    this.#lying = { t: 0, nudged: false, sought: false };
    // 正躲在卡片后面探头：先走出来再睡
    if (this.#peek !== null) {
      this.exitPeek();
      return;
    }
    // 走着走着让它睡：就地躺下，不走完剩下的路。半空、爬墙的先落稳
    this.#pendingPeek = null;
    this.#pendingHop = null;
    if (this.#roam) return;
    this.#nav = null;
    if (this.#cur.stance === 'grounded') {
      this.#path = [];
      this.#cur.vx = 0;
    }
  }

  /** 正演着、正伸着懒腰：不自己给它换地方 */
  #put(): boolean {
    return this.#composure === 'busy' || this.#composure === 'rooted';
  }

  /** 从床上起来：之后的走动、让位、回画面照常，从它躺的地方接着算 */
  #getUp(): void {
    const bed = this.#bed;
    if (!bed) return;
    this.#bed = null;
    this.#perch = null;
    this.#riding = false;
    this.#lying = { t: 0, nudged: false, sought: false };
    const s = this.#cur;
    const page = this.#page;
    const vp = this.#vp;
    if (!page || !vp) return;
    this.#snap = this.#roomy(page, vp, this.#settleForWords());
    s.anchor = bed.id;
    this.#anchorRect = findPlatform(page, bed.id) ? bed.span : null;
    this.#overWords = 0;
    this.#stacked = 0;
    const seen = this.#seenLying(bed, vp);
    // 还看得见一截（大半藏在页头后面、底边下面）：先在床上醒过来，再自己走开；睡着时露得少的那段时间不算出画，
    // 不然一睁眼就给挪到屏幕另一头去了
    if (seen > 0) this.#offscreen = 0;
    // 床滚出了画面（或者滚出了内层滚动区，藏在框外面）：人就在画外，等看门狗从屏幕边带回来，不从看不见的地方掉进画面中间
    if (this.#offscreen > 0 && seen === 0 && inView(s.x, s.y, vp.visible)) {
      const left = this.#offscreen;
      // 从哪头滚没的就从哪头回来：藏在上半屏（页头后面、滚动区上沿外）的等在顶上，藏在下半屏的等在底下
      this.#waitOffscreen(vp.visible, s.y < vp.visible.y + vp.visible.height / 2);
      this.#waiting = false;
      this.#offscreen = left;
      return;
    }
    const on = findPlatform(page, bed.id);
    // 脚下那块滑到了滚动区的底边下面、只露着上半身：蹦到窗口下沿上醒过来（滚动区底边在窗口中间的，直接跳到看得见的台面上），
    // 不踩空掉下去
    if (on === null && bed.id !== null && !bed.gone && seen > 0 && s.stance === 'grounded') {
      const bottom = vp.visible.y + vp.visible.height;
      const floor = s.y > bottom ? this.#floorUnder(this.#snap, vp) : null;
      const sol = floor && solveJump(s.x, s.y, s.x, bottom, this.#p.gravityPx * this.#scale, this.#h() * 0.15, Infinity);
      if (floor && sol) this.#launch(0, sol.vy, floor.id, false);
      else this.#leapUpFromBottom(this.#snap, vp, Math.min(bottom, s.y));
      return;
    }
    // 脚下那块滑到了内层滚动区的上沿外面、身子还露着一截：蹦一下，落回看得见的那截上
    if (on !== null && s.y < on.rect.y - 1 && s.stance === 'grounded') this.#launch(0, WAKE_HOP_VY * Math.sqrt(this.#scale), bed.id, false);
  }

  /** 让它睡了、还没躺稳：站在躺得下的地方就躺下（先往台面里挪半步，整个身子都在台面上），不然照常走过去、落稳。返回躺下了没有 */
  #lieDown(page: PageSnapshot, vp: PetWorld['viewport'], dt: number): boolean {
    this.#stirring = null;
    const s = this.#cur;
    const l = this.#lying;
    l.t += dt;
    if (s.stance !== 'grounded' || this.#roam || this.#pendingHop || this.#den) return false;
    const late = l.t >= LIE_WITHIN_SEC;
    const on = findPlatform(page, s.anchor);
    if (!late) {
      if (this.#nav !== null || this.#path.length > 0 || Math.abs(s.vx) > 1 || (on === null && page.platforms.length > 0)) return false;
      const edge = on?.semantic === 'edge' && this.#floorIsTransit();
      if (this.#offscreen > 0 && !edge) return false;
      // 站在窗口下沿上、压着字：马上去近处找个好地方躺；找不到就在这儿躺下，不睁着眼站上好几秒，像没听见一样
      if (!l.sought && (edge || this.#overWords > 0)) {
        l.sought = true;
        const snap = this.#snap;
        if (snap && (edge ? this.#leapOffFloor(snap, vp) : this.#walkBackIn(snap, vp, false))) return false;
      }
      if (on !== null && !l.nudged) {
        l.nudged = true;
        const x = this.#insideX(on, s.x);
        if (Math.abs(x - s.x) > 3 && !this.#onPeer(on.id, s.y, x)) {
          this.#nav = { kind: 'point', x, speed: this.#p.walkSpeedPx };
          return false;
        }
      }
    }
    this.#nav = null;
    this.#path = [];
    this.#flight = null;
    s.vx = 0;
    s.vy = 0;
    this.#bed = new Bed(page, s.anchor, s.x, s.y);
    this.#bedOrder.clear();
    this.#bedCover = { base: this.#coverLying(s.x, s.y), over: 0, next: LIE_CHECK_SEC };
    this.#prev = { ...s };
    this.#offscreen = this.#seenLying(this.#bed, vp) < LIE_SEEN ? this.#offscreen : 0;
    return true;
  }

  /** 台面上离 x 最近、整个身子都在台面里的地方；台面太窄就原地 */
  #insideX(on: Platform, x: number): number {
    const half = this.#h() * SLEEP_INSIDE;
    if (on.semantic === 'edge' || on.rect.width < half * 3) return x;
    return clamp(x, on.rect.x + half, on.rect.x + on.rect.width - half);
  }

  /**
   * 躺在哪儿：床上那一点。台面变窄、把两只都往里推的，左边那只再让开一点，不叠成一堆；台面宽回来各回各处。
   * 谁左谁右按还没挤到一起时算（#bedOrder）
   */
  #lieApart(bed: Bed, page: PageSnapshot): number {
    const on = bed.resized ? findPlatform(page, bed.id) : null;
    let x = bed.x;
    for (const p of this.#peers) {
      if (p.stance !== 'sleeping' || p.anchorPlatformId !== bed.id) continue;
      // 间距只在躺下时量一次：身子随呼吸起伏，跟着量就会一直来回挪
      if (!this.#bedOrder.has(p.slotId) && Math.abs(p.x - this.#cur.x) > 4) this.#bedOrder.set(p.slotId, { right: p.x > this.#cur.x, gap: this.#gapTo(p) });
      const beside = this.#bedOrder.get(p.slotId);
      if (on !== null && beside?.right === true) x = Math.min(x, p.x - beside.gap);
    }
    return on === null ? x : Math.max(x, Math.min(bed.x, on.rect.x + this.#h() * SLEEP_INSIDE));
  }

  /** 躺着的一帧：跟着床走；床没了就往下掉（报 groundGone）；身上冒出了字、同伴要用这块地方就报 inTheWay，等着被叫醒 */
  #lieStep(bed: Bed, dt: number, page: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    // 床自己去了别处（#reshuffle）：不跟过去
    if (!bed.gone) {
      bed.follow(page, dt, vp.visible, this.#h() * SLEEP_INSIDE);
      s.x = this.#lieApart(bed, page);
      s.y = bed.id === null ? Math.min(bed.y, vp.height) : bed.y;
    }
    s.anchor = bed.id;
    this.#acc += dt;
    for (; this.#acc >= FIXED_DT - 1e-9; this.#acc -= FIXED_DT) this.#springs();
    this.#prev = { ...s };
    const seen = this.#seenLying(bed, vp);
    this.#offscreen = seen < LIE_SEEN ? this.#offscreen + dt : 0;
    if (bed.gone) {
      this.#getUp();
      if (this.#cur.stance === 'grounded') this.#loseGround();
      // 没看见它的时候没的（从画外滚回来才发现）：不吓一跳，醒过来从屏幕边回来
      this.#disturbed = 'groundGone';
      return;
    }
    if (seen < LIE_SEEN || this.#scrolling()) return;
    const at = findPlatform(page, bed.id);
    const wanted = at !== null && this.#floorIsTransit() && this.#wantedByPeer(at);
    const c = this.#bedCover;
    c.next -= dt;
    if (c.next <= 0) {
      const cover = this.#coverLying(s.x, s.y);
      c.over = cover > c.base + COVER_OK ? c.over + LIE_CHECK_SEC - c.next : 0;
      c.next = LIE_CHECK_SEC;
    }
    if (wanted || c.over >= LIE_IN_WAY_SEC) this.#disturbed = 'inTheWay';
  }

  /** 躺在 (x, y) 压住多少字；吸顶页头、底部条上的字不算：床滚到它们底下时身子本来就藏在后面 */
  #coverLying(x: number, y: number): number {
    const fronts = (this.#page?.occluders ?? []).filter((o) => o.alwaysFront).map((o) => o.rect);
    const near = this.#wordsNear(y).filter((r) => !fronts.some((f) => r.x >= f.x - 1 && r.y >= f.y - 1 && r.x + r.width <= f.x + f.width + 1 && r.y + r.height <= f.y + f.height + 1));
    return this.#wordCover(x, y, near);
  }

  /** 躺着的身子露在外面多少（0–1）：窗口外、吸顶页头后面、内层滚动区框外没画出来的都看不见 */
  #seenLying(bed: Bed, vp: PetWorld['viewport']): number {
    const { x, y } = this.#cur;
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    const half = this.#heightPx * this.#scale * this.#paintBox.halfWidth;
    const drawn = this.#page ? bed.window(this.#page, above, half) : null;
    let left = x - half;
    let right = x + half;
    let top = Math.max(y - above, this.#frontBottom(x) ?? -Infinity);
    let bottom = Math.min(y, this.#barTop(x) ?? Infinity);
    for (const r of [vp.visible, drawn]) {
      if (!r) continue;
      left = Math.max(left, r.x);
      right = Math.min(right, r.x + r.width);
      top = Math.max(top, r.y);
      bottom = Math.min(bottom, r.y + r.height);
    }
    return (Math.max(0, right - left) * Math.max(0, bottom - top)) / (2 * half * above);
  }

  // ───────────── 帧推进 ─────────────

  step(dt: number, snap: PageSnapshot, peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): LocomotionSnapshot {
    this.#scale = viewport.scale;
    const seen = this.#pastBackdrops(snap, viewport, peers);
    if (dt > 0) this.#disturbed = null;
    this.#reshuffle(seen);
    const page = this.#withLedges(seen);
    this.#vp = viewport;
    this.#clock += Math.max(0, dt);
    this.#trackPeers(dt, peers);
    if (this.#bed) {
      // 躺着：不用挑台面、不寻路，只跟着床
      this.#page = page;
      this.#snap = page;
      this.#vis = viewport.visible;
      this.#peers = peers;
      this.#scrollY = page.scrollY ?? null;
      this.#trackScroll(page, Math.max(0, dt));
      this.#lieStep(this.#bed, Math.max(0, dt), page, viewport);
      this.#lastOut = this.#output(1);
      return this.#lastOut;
    }
    // 走动只认宽敞视图（可见区里一处都没有就哪儿也不去、不落回）；掉下来按原样台面接住，不会穿过去一直往下掉
    // 出生还没落过地（出生时页面没扫完，在画外等着）、刚被访客放下的例外：可见区里一处宽敞的都没有（手机上一屏全是字）
    // 就和出生时一样照原样用整页台面，不然它永远等在画外
    const clear = this.#roomy(page, viewport, this.#settleForWords());
    const snapshot = this.#keepsCrowd() && this.#crowd ? this.#withCrowd(clear, page, this.#crowd.id) : clear;
    this.#snap = snapshot;
    this.#page = page;
    this.#vis = viewport.visible;
    this.#peers = peers;
    if (this.#roam?.gone === true) {
      // 已离开视口：原地静止，等内核交出交接包
      this.#acc = 0;
      this.#prev = { ...this.#cur };
      this.#lastOut = this.#output(1);
      return this.#lastOut;
    }
    this.#rideTeleport(page, viewport);
    this.#trackScroll(page, Math.max(0, dt));
    this.#arrive(Math.max(0, dt), page, viewport);
    if (this.#arriving) {
      this.#acc = 0;
      this.#lastOut = this.#output(1);
      return this.#lastOut;
    }
    this.#denOutOfPane(Math.max(0, dt), page, viewport);
    if (this.#ride(Math.max(0, dt), page, viewport)) return (this.#lastOut = this.#output(1));
    this.#acc += Math.max(0, dt);
    while (this.#acc >= FIXED_DT - 1e-9) {
      this.#prev = { ...this.#cur };
      this.#substep(snapshot, viewport);
      this.#acc -= FIXED_DT;
    }
    const under = this.#cur.stance === 'grounded' ? findPlatform(page, this.#cur.anchor) : null;
    this.#perch = under !== null && under.scrollParentId !== null && !under.isFixed ? new Bed(page, under.id, this.#cur.x, this.#cur.y) : null;
    this.#trackCrowd(Math.max(0, dt));
    if (this.#composure === 'asleep' && this.#lieDown(page, viewport, Math.max(0, dt))) return (this.#lastOut = this.#output(1));
    // 拖拽是直接操控：输出最新子步，不插值，避免跟手慢一个子步
    const alpha = this.#cur.stance === 'dragged' ? 1 : clamp(this.#acc / FIXED_DT, 0, 1);
    this.#lastOut = this.#output(alpha);
    return this.#lastOut;
  }

  /**
   * 网页换了排序、把卡片挪进另一列，它靠着的那块一帧就到了老远：只看眼前的，不跟着它凭空搬过去。
   * 站着躺着的，原地还站得住（还是那块、或者换上了另一块）就站着不动，睡着的接着睡；只有那块自己走了、原地空了，就是脚下没了。
   * 整页一起往下、往旁边让的照旧跟着走。跳到半空、爬着、挂着、躲在卡片后面的同一个理
   */
  #reshuffle(now: PageSnapshot): void {
    const s = this.#cur;
    const bed = this.#bed;
    const was = this.#seen;
    this.#seen = now;
    if (was === null || was.platforms === now.platforms) return;
    if (this.#climb !== null || this.#hang !== null) {
      this.#reshuffleWall(was, now);
      return;
    }
    if (s.stance === 'airborne') {
      this.#reshuffleAhead(was, now);
      return;
    }
    const on = bed ? bed.id : s.stance === 'grounded' ? s.anchor : null;
    if (on === null) return;
    const den = this.#den;
    // 站在一旁、从那张卡片侧面探头：卡片走了，没什么可躲的
    if (!den && this.#peek !== null && this.#peek !== on) {
      const card = findPlatform(was, this.#peek)?.rect;
      if (card && reshuffled(was, now, this.#peek, clamp(s.x, card.x, card.x + card.width), card.y, this.#h() / 2) !== null) this.#clearPeek();
    }
    const moved = reshuffled(was, now, on, s.x, s.y, this.#h() / 2);
    if (moved === null || (moved.to === null && !moved.alone)) return;
    const { to } = moved;
    // 正演着的把戏是冲着原来那块去的：那块走了就算脚下没了，整页一起挪的接着演。躲在后面的：换上来的那张也得挡得住、探得出头
    const hides = den !== null && to !== null && to.id !== on && now.occluders.some((o) => o.id === to.id) && headFits(now, to.id, this.#peekBody(), s.x);
    if (to !== null && (to.id === on || hides || (!den && !this.#put() && !this.#holding))) {
      const { id } = to;
      if (den && hides) {
        this.#den = { ...den, id };
        if (this.#peek === on) this.#peek = id;
      }
      if (bed) this.#bed = new Bed(now, id, s.x, to.rect.y, to);
      else [s.anchor, this.#anchorRect] = [id, spanOf(now, to)];
      if (this.#crowd?.id === on) this.#crowd = { ...this.#crowd, id };
      if (this.#placedOn === on) this.#placedOn = id;
      return;
    }
    if (!moved.alone) return;
    if (bed) {
      [bed.id, bed.gone] = [null, true];
      return;
    }
    this.#quitDen();
    this.#footless = 0;
    this.#loseGround();
  }

  /** 正爬着、挂着的那张卡片重新摆过了：原地换上了一样大的就接着爬那张；它自己走了、抓着的那条侧边挪开了，就抓空了掉下去 */
  #reshuffleWall(was: PageSnapshot, now: PageSnapshot): void {
    const held = this.#hang ?? (this.#climb?.wall ? null : this.#climb);
    const on = this.#hang?.id ?? this.#climb?.toId;
    const from = held && on !== undefined ? footing(was, on, this.#cur.x)?.rect : undefined;
    if (!held || on === undefined || !from) return;
    const { x } = this.#cur;
    const hang = this.#hang;
    // 吊在下沿底下的，抓的是头顶那条下沿；还没绕过去、往回爬的，抓的是侧边
    const below = hang?.phase === 'under' || hang?.phase === 'hold' || hang?.phase === 'back';
    const side = held.side < 0 ? from.x : from.x + from.width;
    const moved = reshuffled(was, now, on, below ? x : side, null, this.#h() / 2);
    if (moved === null) return;
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= REPLACED_PX;
    if (hang && below) {
      const over = ({ semantic, rect: r }: Platform): boolean => semantic !== 'edge' && near(r.y + r.height, from.y + from.height) && x >= r.x + this.#hw() && x <= r.x + r.width - this.#hw() && r.height >= this.#h() / 3;
      const own = findPlatform(now, on);
      const p = own && over(own) ? own : now.platforms.find((q) => q.id !== on && isBox(q) && over(q));
      if (p) {
        this.#hang = { ...hang, id: p.id, dx: clamp(from.x + hang.dx - p.rect.x, this.#hw(), p.rect.width - this.#hw()), lastTop: p.rect.y };
        this.#anchorRect = spanOf(now, p);
        return;
      }
    }
    const twin = now.platforms.find(({ id, rect: r }) => id !== on && near(r.x, from.x) && near(r.y, from.y) && near(r.width, from.width) && near(r.height, from.height));
    if (twin) {
      if (this.#hang) this.#hang = { ...this.#hang, id: twin.id };
      if (this.#climb) this.#climb = { ...this.#climb, toId: twin.id };
      return;
    }
    if (!moved.alone) return;
    this.#hang = null;
    this.#climb = null;
    this.#loseGround();
  }

  /** 跳到半空，要落的那块重新摆过了：落点上换了一块就落在那块上；自己走了，就当落点没了，下面有什么接什么，不跟着它凭空挪过去 */
  #reshuffleAhead(was: PageSnapshot, now: PageSnapshot): void {
    const s = this.#cur;
    const leap = this.#den?.leap;
    const flight = this.#flight;
    const on = leap ? leap.to ?? this.#den?.id : flight?.targetId;
    const from = on === undefined || on === null ? null : footing(was, on, s.x)?.rect ?? null;
    if (on === undefined || on === null || from === null) return;
    const landX = this.#landsAt(from.x, from.y, leap ? leap.dx : flight?.restDx);
    const moved = reshuffled(was, now, on, clamp(landX, from.x, from.x + from.width), from.y, this.#h() / 2);
    if (moved === null || moved.to?.id === on || (moved.to === null && !moved.alone)) return;
    if (flight && !leap && !flight.tour && moved.to !== null) {
      flight.targetId = moved.to.id;
      flight.targetTop = moved.to.rect.y;
      return;
    }
    if (leap) {
      this.#den = null;
      this.#clearPeek();
      this.#flight = { targetId: null, thrown: false };
    } else if (flight) this.#flight = { ...flight, targetId: null, onlyTarget: false, tour: undefined };
  }

  /**
   * 只有访客放它上去才站得住的东西（PageSnapshot.ledges：输入框、视频、小按钮……）：正从访客手里落下来时样样都接得住；
   * 站着的、正往上落的那一样一直算台面。它自己挑地方、找路时一样也看不见，不会自己跑去站在输入框上
   */
  #withLedges(page: PageSnapshot): PageSnapshot {
    const s = this.#cur;
    const to = this.#flight?.targetId ?? null;
    // 在上面原地蹦一下的，还落回它上面。起跳时它还是平的（算台面，不在 ledges 里），蹦到一半歪了才进来：先记着
    if (s.stance !== 'airborne' || to !== null) this.#hopLedge = s.anchor;
    const all = page.ledges;
    if (!all || all.length === 0) return page;
    // 总在最前的页头的下沿不算：身子画在页头后面，站上去就整个看不见了。跟着页面走的那种页头照算；歪着的不会是页头的下沿，滚到页头后面也还是它自己
    const fronts = page.occluders.filter((o) => o.alwaysFront);
    const usable = (q: Platform): boolean => q.topLine !== undefined || !fronts.some((o) => q.rect.y > o.rect.y + 1 && q.rect.y <= o.rect.y + o.rect.height + 1 && q.rect.x + q.rect.width > o.rect.x && q.rect.x < o.rect.x + o.rect.width);
    // 一屏能有几百样：先挑出用得上的那一两样，再看是不是在页头底下
    const held = [s.anchor, to, this.#bed?.id, this.#hopLedge, this.#hang?.id, this.#climb?.toId];
    const wanted = this.#dropped || s.stance === 'dragged' ? all : all.filter((q) => held.includes(q.id));
    const ledges = wanted.map((q) => this.#level(q)).filter(usable);
    if (ledges.length === 0) return page;
    const was = this.#ledged;
    if (was === null || was.platforms !== page.platforms || was.ledges.length !== ledges.length || was.ledges.some((q, i) => q !== ledges[i])) {
      // 同一样东西那边一截能站的都没有、这边有，或者它歪着、那边只认得出最高的一头：用这边的；那边本来就站得住的照旧
      const known = new Map(page.platforms.map((p) => [p.id, p]));
      const add = new Map(ledges.filter((q) => overrides(q, known.get(q.id))).map((q) => [q.id, q]));
      const out = [...page.platforms.map((p) => add.get(p.id) ?? p), ...[...add.values()].filter((q) => !known.has(q.id))];
      this.#ledged = { platforms: page.platforms, ledges, out };
    }
    return { ...page, platforms: this.#ledged?.out ?? page.platforms };
  }

  /** 上沿歪着的（Platform.topLine）照它这会儿站的、要落的那一点有多高算，当成平的；没挪、没变的给同一个对象 */
  #level(q: Platform): Platform {
    if (!q.topLine) return q;
    const f = this.#flight;
    const at = levelAt(q, this.#bed?.id === q.id ? this.#bed.x : f?.targetId === q.id ? this.#landsAt(q.rect.x, f.targetTop ?? q.rect.y, f.restDx) : this.#cur.x);
    const was = this.#leveled.get(q);
    if (was?.rect.y === at.rect.y) return was;
    this.#leveled.set(q, at);
    return at;
  }

  /** 跳到半空，会落在哪儿（x）：说好了落点的（离那块台面左边 restDx）照说好的，没说的照这会儿的速度落到 top 那么高时算 */
  #landsAt(left: number, top: number, restDx: number | undefined): number {
    if (restDx !== undefined) return left + restDx;
    const s = this.#cur;
    const g = this.#p.gravityPx * this.#scale * (this.#flight?.gravityScale ?? 1);
    return s.x + (s.vx * Math.max(0, Math.sqrt(Math.max(0, s.vy * s.vy + 2 * g * (top - s.y))) - s.vy)) / g;
  }

  /** 上沿歪着的那样东西。身子藏在后面是照外框裁的，框和歪着的上沿之间空着一条，露出来的头和卡片接不上：不往后面躲 */
  #leans(id: EntityId): boolean {
    return this.#page?.ledges?.some((q) => q.id === id && q.topLine !== undefined) === true;
  }

  /** 访客亲手放它上去才算台面的那样东西 */
  #isLedge(id: EntityId): boolean {
    return this.#page?.ledges?.some((q) => q.id === id) === true;
  }

  /** 记下每个同伴横着走多快 */
  #trackPeers(dt: number, peers: ReadonlyArray<PetPeerInfo>): void {
    if (dt <= 0) return;
    for (const p of peers) {
      const wide = p.bounds?.width;
      const known = this.#peerWidth.get(p.slotId);
      if (wide !== undefined) this.#peerWidth.set(p.slotId, known === undefined ? wide : Math.min(wide, known + PEER_WIDEN_PX * dt));
      const was = this.#peerPace.get(p.slotId);
      const v = was && p.stance === 'grounded' ? (p.x - was.x) / dt : 0;
      this.#peerPace.set(p.slotId, { x: p.x, v: (was?.v ?? 0) + (v - (was?.v ?? 0)) * Math.min(1, dt / PEER_PACE_SEC) });
    }
  }

  /**
   * 页面在不在滚：跟着文档走的台面（不固定、不在内层滚动区里）这一帧整体挪了（中位数超过半像素），
   * 或者上一帧记着的台面一下全不见了（一下跳滚出了扫描范围），就算在滚
   */
  #trackScroll(page: PageSnapshot, dt: number): void {
    const next = new Map<EntityId, number>();
    const deltas: number[] = [];
    for (const p of page.platforms) {
      if (p.isFixed || p.semantic === 'edge' || p.scrollParentId !== null) continue;
      const was = this.#lastTops.get(p.id);
      if (was !== undefined) deltas.push(p.rect.y - was);
      next.set(p.id, p.rect.y);
    }
    deltas.sort((a, b) => a - b);
    const mid = deltas.length > 0 ? (deltas[deltas.length >> 1] ?? 0) : 0;
    const jumped = deltas.length === 0 && this.#lastTops.size >= 3 && next.size > 0;
    const pane = this.#paneScrolled(page);
    this.#sinceScroll = Math.abs(mid) > 0.5 || jumped || pane ? 0 : this.#sinceScroll + dt;
    // 真是访客在滚，还是网页自己挪了地方（上面插进一条、删掉一块，下面的顶上来）：看页面滚到哪儿了，没给滚动位置的才靠台面猜
    const vis = this.#vis;
    const at = page.scrollY === undefined || vis === null ? null : page.scrollY + vis.y;
    const was = this.#lastScroll;
    this.#lastScroll = at;
    const turned = pane || (at !== null && was !== null ? Math.abs(at - was) > 0.5 : this.#sinceScroll === 0);
    this.#sinceTurned = turned ? 0 : this.#sinceTurned + dt;
    if (this.#sinceScroll === 0) this.#crowdedOut = false;
    if (turned) this.#placedOn = null;
    this.#lastTops = next;
  }

  /** 它站在里面的内层滚动区在滚；没站着的时候（正等着回来），占了大半个画面的滚动区也算 */
  #paneScrolled(page: PageSnapshot): boolean {
    const { width, height } = page.viewport;
    let moved = false;
    const panes = new Map<EntityId, number>();
    for (const c of page.scrollContainers) {
      const was = this.#lastPanes.get(c.id);
      panes.set(c.id, c.scrollTop);
      if (was === undefined || Math.abs(c.scrollTop - was) <= 0.5) continue;
      const main = c.clipRect.width * c.clipRect.height > width * height * MAIN_PANE_VIEW;
      if (this.#perch ? this.#perch.isIn(c.id) : main && this.#cur.stance !== 'grounded') moved = true;
    }
    this.#lastPanes = panes;
    return moved;
  }

  /**
   * 脚下的台面滚出了内层滚动区的框（聊天窗口、应用外壳的主内容区）：和整页滚动一样，人跟着台面走，出了框就看不见，
   * 滚停了再从屏幕边回来；不停在框边上原地打滑，也不等台面没了再吓一跳、一路掉下去。返回这一帧是不是由它管
   */
  #ride(dt: number, page: PageSnapshot, vp: PetWorld['viewport']): boolean {
    const perch = this.#perch;
    const s = this.#cur;
    if (!perch || s.stance !== 'grounded' || s.anchor !== perch.id || this.#roam !== null || this.#den !== null || this.#peek !== null || this.#pendingPeek !== null) {
      this.#riding = false;
      return false;
    }
    perch.follow(page, dt, vp.visible, this.#hw() * 0.5);
    const clip = perch.clip(page);
    if (clip === null || (perch.y >= clip.y - 1 && perch.y <= clip.y + clip.height + 1)) {
      // 又滚回来了：还站在原来的地方
      if (this.#riding) {
        s.x = perch.x;
        s.y = perch.y;
        this.#prev = { ...s };
        this.#anchorRect = perch.span;
        this.#offscreen = 0;
      }
      this.#riding = false;
      return false;
    }
    this.#riding = true;
    this.#path = [];
    s.x = perch.x;
    s.y = perch.y;
    s.vx = 0;
    s.anchor = perch.id;
    this.#acc += dt;
    for (; this.#acc >= FIXED_DT - 1e-9; this.#acc -= FIXED_DT) this.#springs();
    this.#prev = { ...s };
    // 脚踩的那条边看不见了，就算不在画面里（正演着的把戏过一会儿会自己收）
    if (this.#offscreen === 0) this.#returnLag = this.#peers.length > 0 ? this.#random() * RETURN_JITTER_SEC : 0;
    this.#offscreen += dt;
    // 还在滚、把戏还没收：先跟着
    if (this.#scrolling() || this.#put()) return true;
    this.#riding = false;
    this.#perch = null;
    this.#anchorRect = null;
    this.#abandonRoute();
    const snap = this.#snap ?? page;
    const above = perch.y < clip.y;
    const left = this.#offscreen;
    this.#offscreen = 0;
    if (this.#seenLying(perch, vp) === 0) {
      this.#waitOffscreen(vp.visible, above);
      this.#waiting = false;
      this.#offscreen = left;
    } else if (above) {
      // 身子还露着一截：贴着窗口顶边的蹦上去藏好，再从那儿回来；不然落到正下方不远的地方（宽敞的优先），下面没有就跳出去
      if (this.#leaveByTop(vp)) return true;
      if (this.#shortDropBelow(snap, vp)) this.#dropDown();
      else if (this.#shortDropBelow(page, vp)) this.#fall(false);
      else this.#hopOut(snap, vp);
    } else if (!this.#leapUpFromBottom(snap, vp, Math.min(vp.visible.y + vp.visible.height, s.y))) this.#fall(false);
    return true;
  }

  /**
   * 一下跳滚很远（点页内链接、回到顶部）：站着的、正在爬的那块台面当场就出了扫描范围，快照里已经没有它了。
   * 它是跟着页面走的，宠物也该跟着走：按页面滚过的距离挪出画，再由看门狗带回来，
   * 不留在屏幕原处、当成踩空往下掉，压在新滚过来的那一屏字上。
   * 挪完还在画里的不算：那是台面自己没了，照常往下落
   */
  #rideTeleport(page: PageSnapshot, vp: PetWorld['viewport']): void {
    const was = this.#scrollY;
    this.#scrollY = page.scrollY ?? null;
    if (was === null || this.#scrollY === null || was === this.#scrollY || !this.#floorIsTransit()) return;
    const s = this.#cur;
    const wall = this.#hang?.id ?? (this.#climb !== null && this.#climb.wall === null ? this.#climb.toId : null);
    const held = s.stance === 'grounded' ? s.anchor : s.stance === 'climbing' ? wall : null;
    if (held === null || !this.#lastTops.has(held) || findPlatform(page, held) !== null) return;
    const y = s.y - (this.#scrollY - was);
    const vis = vp.visible;
    if (y >= vis.y && y - this.#h() <= vis.y + vis.height) return;
    s.y = y;
    s.vx = 0;
    s.vy = 0;
    if (s.stance === 'climbing') {
      this.#climb = null;
      this.#hang = null;
      s.stance = 'grounded';
      s.anchor = held;
    }
    this.#path = [];
    this.#prev = { ...s };
    this.#sinceScroll = 0;
  }

  holdGround(): void {
    this.#holding = true;
  }

  /** 把戏演完了：不再赖在压着字的台面上，过一会儿（OFF_WORDS_SEC）就挪开 */
  endOverContent(): void {
    this.#holding = false;
    if (this.#crowd) this.#crowd.left = 0;
  }

  /** 访客点名去的那块压着字的台面：站在上面的时间一点点用掉 */
  #trackCrowd(dt: number): void {
    const s = this.#cur;
    const crowd = this.#crowd;
    if (crowd && s.stance === 'grounded' && s.anchor === crowd.id) crowd.left -= dt;
  }

  /** 访客点名要去的那块压着字的台面还算不算数：正在去、站在上面还没待够；去了别处、待够了就作废，照常只认不压字的 */
  #keepsCrowd(): boolean {
    const c = this.#crowd;
    if (!c) return false;
    const s = this.#cur;
    const going = (this.#nav?.kind === 'platform' && this.#nav.id === c.id) || this.#flight?.targetId === c.id;
    const there = (s.stance === 'grounded' && s.anchor === c.id && c.left > 0) || (s.stance === 'climbing' && (this.#hang?.id === c.id || this.#climb?.toId === c.id));
    if (going || there) return true;
    this.#crowd = null;
    return false;
  }

  /** 宽敞视图里把这一块换回原样的台面 */
  #withCrowd(clear: PageSnapshot, page: PageSnapshot, id: EntityId): PageSnapshot {
    const raw = findPlatform(page, id);
    // 顶上不够高的照样不去：访客点了也只看得见两条腿。亲手放上去的，脸看得见就行
    const x = raw === null ? 0 : raw.rect.x + raw.rect.width / 2;
    if (raw === null || clear === page || (this.#placedOn === id ? this.#faceUnder(x, raw.rect.y) : this.#headUnder(x, raw.rect.y))) return clear;
    return { ...clear, platforms: clear.platforms.map((p) => (p.id === id ? raw : p)) };
  }

  /** 页面正在滚（或刚滚完、还没停稳） */
  #scrolling(): boolean {
    return this.#sinceScroll < this.#p.scrollSettleSec;
  }

  #substep(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    this.#stirring = null;
    if (s.stance !== 'grounded') this.#gather = 0;
    if (this.#fling && this.#flingStep(this.#fling, snap, vp)) return;
    if (this.#den?.leap) {
      if (s.stance === 'airborne') {
        this.#denLeapStep(this.#den, this.#den.leap);
        this.#springs();
        return;
      }
      this.#quitDen();
    }
    if (this.#checkLanding) {
      this.#checkLanding = false;
      const floor = vp.visible.y + vp.visible.height;
      // 对着的是一行字、顶上露不出头，照原样落下去、身边别处也都没有好地方：还是上对着的那儿，不从它前面掉到更下面去
      if (s.stance === 'airborne' && this.#flight?.thrown === true && !this.#hopOntoAimed(snap) && !this.#safeLanding(snap, vp) && !this.#hopOntoAimed(snap, true) && !this.#hopBeside(snap, vp) && this.#dropped && this.#floorIsTransit() && s.y >= floor)
        // 手指离窗口底边很近时松手，脚已经在底边下面了：从那儿蹦回底边上，不然它一直掉出画、什么也接不住
        s.vy = Math.min(s.vy, -this.#upTo(s.y - floor));
    }
    if (this.#pendingHop && this.#composure !== 'rooted' && !this.#den) {
      if (s.stance === 'grounded') {
        this.#launch(this.#pendingHop.vx, this.#pendingHop.vy, null, false);
        this.#path = [];
      }
      this.#pendingHop = null;
    }

    switch (s.stance) {
      case 'dragged':
        this.#dragStep();
        break;
      case 'climbing':
        if (this.#hang) this.#hangStep(snap);
        else this.#climbStep(snap);
        break;
      case 'grounded':
        this.#groundStep(snap, vp);
        break;
      case 'airborne':
        this.#flyStep(snap, vp);
        break;
    }

    const flying = this.#fling?.phase === 'flying';
    if (s.stance === 'airborne' && !this.#roam && this.#flight?.leaving !== true && !flying) this.#walls(vp);
    this.#denStep(vp);
    this.#springs();
    if (this.#roam) this.#roamStep(vp);
    // 飞着的随它飞：从窗口顶上出去的自己会掉回来，不半路换个地方冒出来
    else if (flying && s.stance === 'airborne') this.#flungOut(vp);
    // 躲在卡片后面的本来就只露个头：看没看得见由 #denStep 管
    else if (this.#den) this.#offscreen = 0;
    else this.#watchdog(snap, vp);
  }

  #roamStep(vp: PetWorld['viewport']): void {
    const roam = this.#roam;
    if (!roam) return;
    const s = this.#cur;
    // 按画出来的身子算（尾巴、丝带比脚下宽）：只按脚下那么宽，停下时还露着几像素，交接的那边等不到它走完
    const half = Math.max(this.#hw(), this.#heightPx * this.#scale * this.#paintBox.halfWidth);
    if (roam.edge === 'left' ? s.x + half < 0 : s.x - half > vp.width) {
      roam.gone = true;
      s.vx = 0;
      s.vy = 0;
      this.#nav = null;
      this.#path = [];
      this.#flight = null;
      return;
    }
    // 从台面走下、落地后继续朝边缘跑（落地会结束飞行，但不清除导航）
    if (s.stance === 'grounded' && this.#nav === null) this.#nav = { kind: 'point', x: this.#exitX(roam.edge), speed: this.#exitSpeed(roam.edge) };
  }

  // ───────────── 地面：步行、路径执行、软排斥 ─────────────

  #groundStep(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const anchor = findPlatform(snap, s.anchor);
    // 出画再落回的路上会走过地面那一头、走出屏幕：这段不算踩空
    const leaving = this.#path[0]?.kind === 'reenter';
    // 平台随页面、嵌套容器滚动平移，或者窗口改了大小、它换了宽窄：宠物跟着一起走，站在台面上原来的地方
    if (anchor !== null && !leaving) this.#carry(anchor);
    // 窗口下沿（视口底边的地面）整条都托得住：被切掉的那截只是不让它在那儿闲逛，不是踩空
    const onSeg = anchor !== null && (anchor.semantic === 'edge' || segmentAt(anchor, s.x, 1) >= 0);
    if (s.anchor !== null) {
      // 宽敞视图把脚下这一截切掉了（上面冒出了字）但台面实打实还在：照样站着，不凭空掉下去。
      // 感知自己切掉的（滑到吸顶栏下面、被滚出裁剪框）才算踩空，落到下面第一块真实台面上
      // 页面正在滚：脚下的台面还在（只是被页头那一带、裁剪框切掉了一截）就跟着它走，不在滚动中途松手往下掉
      const riding = anchor !== null && anchor.semantic !== 'edge' && !anchor.isFixed && this.#scrolling() && s.x >= anchor.rect.x - 1 && s.x <= anchor.rect.x + anchor.rect.width + 1;
      if (!anchor || (!onSeg && !leaving && !riding && !this.#onRawSeg(anchor.id, s.x))) {
        // 已经跟着台面滚出了视口上沿、台面这才不见了：就停在画外等着落回，不从上面掉下来穿过一屏内容
        if (s.y < vp.visible.y) {
          s.vx = 0;
          return;
        }
        // 台面还在脚下，只是这一刻没量出能站的那截（窗口刚改了大小、边还没重新核对）：站着等一下，不凭空掉下去
        if (anchor && this.#reflowing(anchor, s.x)) {
          s.y = anchor.rect.y;
          s.vx = 0;
          return;
        }
        // 躲在卡片后面，上沿这一截让弹出来的东西盖住了：卡片还在，身子就还在它后面。缩回去，再从后面出来，不一下子冒到卡片前面往下掉
        const card = this.#den && s.anchor === this.#den.id ? findPlatform(this.#page, s.anchor) : null;
        if (card) {
          if (!anchor) this.#carry(card);
          this.#clearPeek();
          s.y = card.rect.y;
          s.vx = 0;
          return;
        }
        // 脚下的台面消失或被滚出裁剪框：自然下落
        this.#footless = 0;
        this.#anchorRect = null;
        this.#loseGround();
        return;
      }
      this.#footless = 0;
      s.y = anchor.rect.y;
      // 往回滚页面、站的台面沉到了窗口下沿下面：留在窗口下沿上，不跟着沉出画面；看门狗随即让它走、跳回内容上。
      // 躲在卡片后面探头的不算（本来就站得低）
      // 不把视口边当路的宠物（官方宠物）跟着台面出画，看门狗等可见区里有地方了再从底边跳回来，不站在什么也没画的窗口下沿上
      if (anchor.semantic !== 'edge' && !this.#floorIsTransit() && this.#peek === null && this.#pendingPeek === null && !leaving && s.y > vp.visible.y + vp.visible.height + 0.5) {
        const floor = this.#floorUnder(snap, vp);
        const fx = floor ? this.#floorSpot(floor, s.x) : null;
        if (floor && fx !== null) {
          s.x = fx;
          s.anchor = floor.id;
          s.y = floor.rect.y;
          this.#anchorRect = spanOf(this.#page, floor);
          this.#path = [];
          return;
        }
      }
    } else {
      s.y = Math.min(s.y, vp.height);
      // 出生时页面还一块台面都没认出来，先站在屏幕底边正中；现在认出来了：脚边有不压字的窗口下沿就站到那儿，
      // 整条都贴着字就去画外等，不一直站在字上一动不动（两只都这样出生时还会叠在同一处）
      const floor = this.#floorUnder(snap, vp);
      if (floor !== null) {
        const x = this.#floorSpot(floor, s.x);
        if (x === null) {
          this.#waitOffscreen(vp.visible);
          return;
        }
        s.x = x;
        s.y = floor.rect.y;
        s.anchor = floor.id;
        this.#anchorRect = spanOf(this.#page, floor);
        return;
      }
    }

    if (this.#skid && this.#skidStep(this.#skid, anchor)) return;
    this.#dropLostGoal(snap);
    // 刚被叫醒还没站稳、还躲在卡片后面没出来：要去哪儿先记着，起了身再走
    if (this.#composure === 'rooted' || this.#den) {
      s.vx = 0;
      return;
    }
    // 跟着台面滚出了视口上沿、或闲着藏在吸顶栏后面：原地等着落回（离屏回归会重新安排），
    // 不在画外按路线起跳、走出台面头从上面落过一屏。从画外走不过去、等着直接落进画面的也一样。
    // 藏在吸顶栏后面、正要去哪儿（离屏回归给它找的看得见的台面）的照常走出来
    const nav = this.#nav;
    // 页面滚动把它带进了画面：照常规划
    if (nav?.kind === 'platform' && nav.enter === true && !this.#feetUnseen()) nav.enter = false;
    const entering = nav?.kind === 'platform' && nav.enter === true;
    if ((s.y < vp.visible.y || (this.#underFront(s.x, s.y) && nav === null) || entering) && !leaving) {
      s.vx = 0;
      return;
    }
    // 闲着站在被切掉的那截上（落下来、台面上面冒出了字）：就近挪到这块台面上宽敞的地方
    if (anchor && !leaving) {
      if (this.#duckLid(snap, vp, anchor)) return;
      const idle = this.#nav === null;
      if (idle) this.#settle(snap, anchor);
      if (this.#offWords(snap, vp, anchor) || (idle && this.#makeRoom(snap, vp, anchor))) return;
    }
    const target = this.#walkTarget(snap, anchor, vp);
    if (s.stance !== 'grounded') return; // 路径执行中起跳或开始攀爬
    if (this.#brake(anchor, target === null ? 0 : target.x - s.x)) return;
    if (target === null) {
      s.vx = 0;
      this.#repel(anchor);
    } else {
      const pace = anchor ? this.#pastPeers(snap, anchor, target) : target.speed;
      if (pace === null) return;
      this.#stood = 0;
      const d = target.x - s.x;
      const pulse = this.#walkPulse && target.speed <= this.#p.walkSpeedPx + 1e-6 ? clamp(this.#walkPulse(s.gait), 0.15, 2) : 1;
      const speed = this.#eased(pace * pulse, d);
      const stepPx = speed * this.#scale * FIXED_DT;
      const back = this.#nav?.kind === 'point' && this.#nav.back === true;
      if (Math.abs(d) <= stepPx) {
        s.x = target.x;
        s.vx = 0;
        // 脚下这截太窄，一步也迈不出去：也朝要去的那边转过身来，不背对着它
        const want = this.#nav?.kind === 'point' ? this.#nav.x - s.x : 0;
        if (Math.abs(want) > 1 && !back) s.facing = want < 0 ? -1 : 1;
        this.#arrived(snap, anchor);
      } else {
        s.vx = Math.sign(d) * speed * this.#scale;
        if (!back) s.facing = d < 0 ? -1 : 1;
        s.x += s.vx * FIXED_DT;
        this.#advanceGait(back ? -stepPx : stepPx);
      }
    }
    // 走出了台面的一头才掉下去；本来就站在被切掉的那截上的，走回能站的地方不算踩空
    if (anchor && anchor.semantic !== 'edge' && this.#path[0]?.kind !== 'reenter' && segmentAt(anchor, s.x, 1) < 0 && (onSeg || !this.#onRawSeg(anchor.id, s.x))) this.#fall(false);
  }

  /** 跟着脚下的台面横着挪；正要走到台面上某一点的，那一点也跟着挪 */
  #carry(anchor: Platform): void {
    const s = this.#cur;
    const was = this.#anchorRect;
    this.#anchorRect = spanOf(this.#page, anchor);
    if (!was || anchor.semantic === 'edge') return;
    const x = carryX(s.x, was, anchor, this.#page, this.#hw() * 0.5);
    if (x === s.x) return;
    if (this.#nav?.kind === 'point' && this.#roam === null) this.#nav = { ...this.#nav, x: this.#nav.x + x - s.x };
    this.#prev = { ...this.#prev, x: this.#prev.x + x - s.x };
    s.x = x;
  }

  /** 脚下的台面还在、身子也在它的范围里，只是一截能站的都没有：刚这样不久，多半是页面正在重排 */
  #reflowing(anchor: Platform, x: number): boolean {
    if (anchor.walkableSegments.length > 0 || x < anchor.rect.x - 1 || x > anchor.rect.x + anchor.rect.width + 1) return false;
    this.#footless += FIXED_DT;
    return this.#footless < REFLOW_SEC;
  }

  /**
   * 原样台面里这块在 x 处还托得住脚。台面滑到吸顶栏后面（感知把吸顶栏下面一截切掉了）也算：宠物跟着台面一起滑进去，
   * 被吸顶栏挡住（渲染时擦掉），不在半空松手掉下去、从一整屏内容前面落过
   */
  #onRawSeg(id: EntityId, x: number): boolean {
    const raw = findPlatform(this.#page, id);
    if (raw === null) return false;
    if (segmentAt(raw, x, 1) >= 0) return true;
    if (x < raw.rect.x - 1 || x > raw.rect.x + raw.rect.width + 1) return false;
    const top = raw.rect.y;
    // 弹出来的菜单、浮窗盖住了这一截：台面还在底下。先站着，看它一眼，再自己走开（#settle、#offWords）
    const pane = clipOf(this.#page, raw);
    if (pane === null || (top >= pane.y - 1 && top <= pane.y + pane.height + 1)) {
      if (this.#lidOver(raw, x) !== null) {
        this.#lidded = { id, at: this.#clock };
        return true;
      }
      // 菜单刚收起来，被它切掉的那截上沿晚一点才量回来：先站着
      if (this.#lidded?.id === id && this.#clock - this.#lidded.at < REFLOW_SEC) return true;
    }
    // 滑进了吸顶页头那一带、底部条后面：裁剪框里的台面（演示卡片的舞台这类 overflow 裁切的盒子）也一样，是页头把它切掉的，不是它没了
    if ((this.#page?.occluders ?? []).some((o) => o.alwaysFront && x >= o.rect.x && x <= o.rect.x + o.rect.width && top <= o.rect.y + o.rect.height + UNDER_FRONT_PX && (o.rect.y <= (this.#page?.viewport.top ?? 0) + 1 || top >= o.rect.y - BAR_SLACK_PX))) return true;
    return raw.scrollParentId === null && top < 0;
  }

  /**
   * x 这一列里吸顶的一叠（总在最前、从窗口顶边一层接一层贴下来的浮层：页头，页头下面再贴一条工具栏）的下沿；没有就是 null。
   * 只认贴着窗口顶边的那一条的话，站的卡片滑到第二条后面，宠物会一直躲在那儿不出来
   */
  #frontBottom(x: number): number | null {
    let bottom: number | null = null;
    for (const h of this.#page ? headerStack(this.#page) : []) if (x >= h.x0 && x <= h.x1) bottom = Math.max(bottom ?? h.bottom, h.bottom);
    return bottom;
  }

  /**
   * 身子大半藏在吸顶栏（总在最前的浮层）后面：露在下面的不到画出来身高的四成（只剩一截脚）。
   * 这样站着、走着都像被页头夹住，算出了画，原地等着落回别处
   */
  #underFront(x: number, y: number): boolean {
    const front = this.#frontBottom(x);
    return front !== null && y < front + this.#heightPx * this.#scale * this.#paintBox.above * 0.4;
  }

  /** 脚在吸顶页头的下沿上面：整个身子都藏在页头后面，看不见 */
  #behindHeader(x: number, y: number): boolean {
    const front = this.#frontBottom(x);
    return front !== null && y <= front;
  }

  /** x 这一列里贴在窗口底部、总在最前的条的上沿（标签栏、Cookie 条）；没有就是 null */
  #barTop(x: number): number | null {
    let top: number | null = null;
    const foot = (this.#page?.viewport.bottom ?? this.#page?.viewport.height ?? 0) - BAR_FOOT_PX;
    for (const { rect: r, alwaysFront } of this.#page?.occluders ?? []) {
      if (alwaysFront && x >= r.x && x <= r.x + r.width && r.y + r.height >= foot && r.y > (this.#frontBottom(x) ?? 0)) top = Math.min(top ?? r.y, r.y);
    }
    return top;
  }

  /** 站在 (x, y) 时画出来的身子顶上伸进了吸顶页头（总在前、贴着视口顶边的遮挡物）底下，或伸出了窗口顶边：看不见脸 */
  #headUnder(x: number, y: number): boolean {
    const ceiling = Math.max(this.#page?.viewport.top ?? 0, this.#frontBottom(x) ?? -Infinity);
    return y - this.#heightPx * this.#scale * this.#paintBox.above + HEAD_CUT_PX < ceiling;
  }

  /** 切掉的不止头顶一点，连脸也看不全了 */
  #faceUnder(x: number, y: number): boolean {
    return this.#headUnder(x, y + this.#heightPx * this.#scale * this.#paintBox.above * PUT_HEAD_CUT - HEAD_CUT_PX);
  }

  /** x 差一点没落在台面的可走区段上（半个身宽以内）：挪进去之后的 x；差得远就是 null */
  #nearSeg(p: Platform, x: number): number | null {
    const seg = this.#nearestSeg(p, x);
    if (!seg) return null;
    const tol = this.#hw() * 0.5;
    if (x < seg[0] - tol || x > seg[1] + tol) return null;
    return clamp(x, seg[0] + Math.min(2, (seg[1] - seg[0]) / 2), seg[1] - Math.min(2, (seg[1] - seg[0]) / 2));
  }

  /** 离 x 最近的一截可走区段 */
  #nearestSeg(p: Platform, x: number): readonly [number, number] | null {
    let best: readonly [number, number] | null = null;
    let bd = Infinity;
    for (const seg of p.walkableSegments) {
      const d = x < seg[0] ? seg[0] - x : x > seg[1] ? x - seg[1] : 0;
      if (d < bd) {
        bd = d;
        best = seg;
      }
    }
    return best;
  }

  /** 沿台面往 x 走，走得到哪儿：台面的头、屏幕边、挡在前面越不过去的同伴 */
  #pointOn(anchor: Platform, seg: readonly [number, number] | null | undefined, to: number, vp: PetWorld['viewport']): number {
    const s = this.#cur;
    const [lo, hi] = this.#onScreen(seg ? seg[0] : anchor.rect.x, seg ? seg[1] : anchor.rect.x + anchor.rect.width, vp.width);
    const x = clamp(to, lo, hi);
    // 演着访客点名的技能时才越过去，不在它跟前停下
    return seg && this.#holding && this.#canPassPeers(anchor, seg, x) ? x : this.#stopShortOfPeers(anchor.id, s.y, s.x, x);
  }

  /** 从这儿沿脚下的台面往 x 走，真能走出多远 */
  #wayTo(x: number): number {
    const s = this.#cur;
    const on = s.stance === 'grounded' ? findPlatform(this.#snap, s.anchor) : null;
    const seg = on?.walkableSegments[segmentAt(on, s.x, 1)];
    if (!on || !seg || this.#vp === null) return Math.abs(x - s.x);
    return Math.abs(this.#pointOn(on, seg, x, this.#vp) - s.x);
  }

  /** 当前子步的步行目标；路径到了起跳 / 攀爬点时直接切换姿态并返回 null */
  #walkTarget(snap: PageSnapshot, anchor: Platform | null, vp: PetWorld['viewport']): { x: number; speed: number } | null {
    const s = this.#cur;
    const nav = this.#nav;
    if (!nav) return null;
    if (nav.kind === 'point') {
      // 离场时不夹在视口与台面之内：一路走出边缘（走到台面尽头就自然掉下去）
      if (this.#roam) return { x: nav.x, speed: nav.speed };
      if (!anchor) return { x: clamp(nav.x, this.#hw(), vp.width - this.#hw()), speed: nav.speed };
      const on = segmentAt(anchor, s.x, 1);
      const seg = on >= 0 ? anchor.walkableSegments[on] : this.#nearestSeg(anchor, nav.x);
      // 这块上没有一截不压字的（站上去之后才认出上面的字）、挤着站的：站着不动，不在字前面走来走去
      if ((!seg && this.#floorIsTransit()) || (on < 0 && this.#squeezedOn === anchor.id)) return { x: s.x, speed: nav.speed };
      return { x: this.#pointOn(anchor, seg, nav.x, vp), speed: nav.speed };
    }
    if (this.#path.length === 0 && !this.#replan(snap)) return null;
    if (anchor && this.#dropOut(anchor, vp)) return null;
    const step = this.#path[0];
    if (!step || !anchor) {
      if (!anchor) this.#replan(snap);
      return null;
    }
    const speed = nav.speed;
    switch (step.kind) {
      case 'walk': {
        if (step.platformId !== anchor.id) return this.#replan(snap) ? this.#walkTarget(snap, anchor, vp) : null;
        return { x: anchor.rect.x + step.dx, speed };
      }
      case 'jump': {
        if (step.fromId !== anchor.id) return this.#replan(snap) ? this.#walkTarget(snap, anchor, vp) : null;
        const tx = anchor.rect.x + step.takeoffDx;
        if (Math.abs(tx - s.x) > speed * this.#scale * FIXED_DT + 0.01) return { x: tx, speed };
        this.#takeoff(snap, step);
        return null;
      }
      case 'climb': {
        if (step.fromId !== anchor.id) return this.#replan(snap) ? this.#walkTarget(snap, anchor, vp) : null;
        const to = findPlatform(snap, step.toId);
        // 走到墙脚的工夫里页面滚过去，墙顶出了窗口：不爬了
        if (!to || this.#topAbove(to)) return this.#replan(snap) ? this.#walkTarget(snap, anchor, vp) : null;
        const wallX = step.side < 0 ? to.rect.x : to.rect.x + to.rect.width;
        // 与 planner 一致：墙脚落脚点收进屏幕、也收在脚下台面里
        const seg = anchor.walkableSegments[segmentAt(anchor, s.x, 1)] ?? this.#nearestSeg(anchor, s.x);
        const ends = [seg ? seg[0] : anchor.rect.x, seg ? seg[1] : anchor.rect.x + anchor.rect.width] as const;
        // 贴着屏幕边的墙脚站得多近，与 planner 一致
        const rim = this.#hw() * 0.9;
        const [lo, hi] = this.#floorIsTransit() ? this.#onScreen(ends[0], ends[1], vp.width) : [Math.max(ends[0], rim), Math.max(ends[0], rim, Math.min(ends[1], vp.width - rim))];
        const foot = wallX + step.side * this.#hw() * 0.6;
        const baseX = clamp(foot, lo, hi);
        // 走过来的工夫里地上多出一截站不得的（冒出了字），走不到墙脚了：不隔着老远扑过去
        if (Math.abs(baseX - foot) > this.#hw() * 1.5) return this.#replan(snap) && this.#path[0]?.kind !== 'climb' ? this.#walkTarget(snap, anchor, vp) : null;
        if (Math.abs(baseX - s.x) > speed * this.#scale * FIXED_DT + 0.01) return { x: baseX, speed };
        // 翻上去的那个角上正站着同伴：自己闲逛的不爬了，不翻到它身上去
        if (this.#strolling() && this.#onPeer(to.id, to.rect.y, this.#crestX(to, step.side))) {
          this.#dropRoute();
          return null;
        }
        s.x = baseX;
        s.vx = 0;
        s.facing = step.side < 0 ? 1 : -1;
        s.stance = 'climbing';
        s.anchor = null;
        this.#anchorRect = null;
        this.#climb = { phase: 'latch', t: 0, toId: step.toId, side: step.side, wall: null };
        return null;
      }
      case 'wallClimb': {
        if (step.fromId !== anchor.id || !findPlatform(snap, step.toId)) return this.#replan(snap) ? this.#walkTarget(snap, anchor, vp) : null;
        const inward = step.wall === 'left' ? 1 : -1;
        const baseX = this.#wallX(snap, step.wall, vp) + inward * this.#hw() * VIEWPORT_WALL_HUG;
        if (Math.abs(baseX - s.x) > speed * this.#scale * FIXED_DT + 0.01) return { x: baseX, speed };
        s.x = baseX;
        s.vx = 0;
        s.facing = inward > 0 ? -1 : 1;
        s.stance = 'climbing';
        s.anchor = null;
        this.#anchorRect = null;
        // side 记成“墙在宠物哪一侧”的反方向，使贴墙位置公式与元素侧壁一致
        this.#climb = { phase: 'latch', t: 0, toId: step.toId, side: inward > 0 ? 1 : -1, wall: { which: step.wall, landDx: step.landDx } };
        return null;
      }
      case 'reenter': {
        const to = findPlatform(snap, step.toId);
        if (step.fromId !== anchor.id || !to) return this.#replan(snap) ? this.#walkTarget(snap, anchor, vp) : null;
        // 一直走到整个身子都出了屏幕（只走到地面那一头就换位置，最后一帧半个身子还挂在屏幕边上）
        const out = this.#heightPx * this.#scale * this.#paintBox.halfWidth + speed * this.#scale * FIXED_DT + 2;
        const tx = step.side === 'left' ? Math.min(anchor.rect.x + step.takeoffDx, 0) - out : Math.max(anchor.rect.x + step.takeoffDx, vp.width) + out;
        if (Math.abs(tx - s.x) > speed * this.#scale * FIXED_DT + 0.01) return { x: tx, speed };
        // 出画了：落到目标台面上（途中别的台面不停）。头顶一路空着就从可见区顶边落，不然从挡着的东西底下落出来
        this.#path.shift();
        s.x = to.rect.x + step.landDx;
        s.y = this.#entryY(s.x, to.rect.y, vp.visible.y);
        s.facing = step.side === 'left' ? 1 : -1;
        this.#launch(0, 0, to.id, false);
        if (this.#flight) this.#flight.onlyTarget = true;
        this.#prev = { ...s };
        return null;
      }
    }
  }

  /**
   * 路线要沿视口底边的地面走出屏幕边、再从顶上落回，可离屏幕边还远：不沿着窗口下沿（脚被裁掉）走上好几秒，
   * 直接从下沿掉出画。去处还记着，看门狗随即把它落到目标上
   */
  #dropOut(anchor: Platform, vp: PetWorld['viewport']): boolean {
    if (anchor.semantic !== 'edge') return false;
    const i = this.#path.findIndex((p) => p.kind === 'reenter');
    const step = this.#path[i];
    if (step?.kind !== 'reenter' || step.fromId !== anchor.id) return false;
    const s = this.#cur;
    const exit = step.side === 'left' ? Math.min(anchor.rect.x + step.takeoffDx, 0) : Math.max(anchor.rect.x + step.takeoffDx, vp.width);
    if (Math.abs(exit - s.x) <= this.#h() * REENTER_WALK_MAX) return false;
    this.#path.splice(0, i + 1);
    s.vx = 0;
    s.stance = 'airborne';
    s.anchor = null;
    this.#anchorRect = null;
    // 掉出画之前谁也不接（底边下面一点的卡片也不踩：踩上去又会被挪回窗口下沿）：出了画由看门狗落回去
    this.#flight = { targetId: null, thrown: false, landBelowY: Infinity };
    return true;
  }

  #arrived(snap: PageSnapshot, anchor: Platform | null): void {
    const nav = this.#nav;
    if (!nav) return;
    if (nav.kind === 'point') {
      this.#nav = null;
      // 走到了卡片旁边：跳到它后面去（#enterDen）
      const card = this.#pendingPeek;
      this.#pendingPeek = null;
      const occ = card === null ? undefined : snap.occluders.find((o) => o.id === card);
      if (occ) this.#enterDen(snap, occ, false);
      return;
    }
    const step = this.#path[0];
    if (step?.kind === 'walk') this.#path.shift();
    if (this.#path.length === 0 && anchor?.id === nav.id) {
      this.#nav = null;
      if (this.#pendingPeek !== null) {
        const occ = snap.occluders.find((o) => o.id === this.#pendingPeek);
        this.#peek = occ ? this.#pendingPeek : null;
        if (occ) this.#cur.facing = this.#cur.x < occ.rect.x + occ.rect.width / 2 ? -1 : 1;
        this.#pendingPeek = null;
      }
    }
  }

  /**
   * 这一跳往下落的半路上会不会先碰到别的台面（表格里同一行左右两格的线：从右边一格跳到下一行，要从左边那格的线上掠过）。
   * 会的话只落在目标上；让半路那条线接住，它从那儿又得绕回右边再跳，一遍遍来回蹦
   */
  #caughtOnTheWay(snap: PageSnapshot, vx: number, vy: number, to: Platform, through: EntityId | null = null): boolean {
    const s = this.#cur;
    const g = this.#p.gravityPx * this.#scale;
    const apex = s.y - (vy * vy) / (2 * g);
    return snap.platforms.some((p) => {
      if (p.id === to.id || p.id === through || p.rect.y < apex || p.rect.y >= to.rect.y - 1) return false;
      const t = (-vy + Math.sqrt(vy * vy + 2 * g * (p.rect.y - s.y))) / g;
      return segmentAt(p, s.x + vx * t, 1) >= 0;
    });
  }

  #takeoff(snap: PageSnapshot, step: Extract<PathStep, { kind: 'jump' }>): void {
    const s = this.#cur;
    const to = findPlatform(snap, step.toId);
    if (!to) {
      this.#replan(snap);
      return;
    }
    if (step.drop && step.through === true) {
      // 先轻跳一下，再穿过脚下的台面落到正下方
      const from = findPlatform(snap, step.fromId);
      if (from && this.#dropThrough(snap, from, to)) this.#path.shift();
      else if (this.#strolling() || (this.#nav?.kind === 'platform' && this.#nav.anywhere === true)) this.#dropRoute();
      else {
        this.#launch(0, -Math.sqrt(2 * this.#p.gravityPx * this.#scale * THROUGH_HOP_RATIO * this.#h()), step.toId, false, step.fromId);
        s.squashV += 2;
        this.#path.shift();
      }
      return;
    }
    // 站着、走着到了起跳的地方：朝那边蹲一下再跳。跑着来的一口气跳过去
    if (this.#floorIsTransit() && Math.abs(s.vx) <= this.#p.walkSpeedPx * this.#scale * 1.3 && this.#gather < GATHER_SEC) {
      if (this.#gather === 0) s.squashV -= 2.4;
      const ahead = to.rect.x + step.landDx - s.x;
      if (Math.abs(ahead) > 1) s.facing = ahead < 0 ? -1 : 1;
      this.#gather += FIXED_DT;
      return;
    }
    this.#gather = 0;
    // 同伴站在（正要落在）落点上：落点在那块台面上往旁边挪开（最多一个身高），不跳到、不落到它身上
    const want = to.rect.x + step.landDx;
    const landX = this.#clearOfPeers(to.id, to.rect.y, want, ...this.#aside(this.#nearestSeg(to, want), want, this.#h()));
    if (this.#strolling() && this.#onPeer(to.id, to.rect.y, landX)) {
      this.#dropRoute();
      return;
    }
    // 只剩同伴另一边落得下，得从它那儿飞过去：要去的那块一个大跳够得着就直接去，不拿它脚边当中转、在它头上来回跳；
    // 非得落在这块上的，拱得高高的从它头顶过去，不贴着它身子擦过去
    const over = this.#peers.map((p) => ({ x: this.#peerAt(p, to.id, to.rect.y) ?? s.x, tall: p.bounds?.height ?? this.#h() })).find((p) => (p.x - s.x) * (p.x - landX) < 0);
    if (over && this.#leapToGoal(snap, to.id)) return;
    if (step.drop && Math.abs(landX - want) < 1 && !over) {
      const dir = landX < s.x ? -1 : 1;
      s.facing = dir;
      this.#launch(dir * this.#p.walkSpeedPx * this.#scale, 0, step.toId, false);
    } else {
      const g = this.#p.gravityPx * this.#scale;
      const low = solveJump(s.x, s.y, landX, to.rect.y, g, JUMP_CLEARANCE_RATIO * this.#h(), this.#p.maxJumpHeightRatio * this.#h());
      const sol = low && over ? this.#arcOver(landX, to.rect.y, over.x, over.tall) : low;
      if (!sol) {
        this.#replan(snap);
        return;
      }
      s.facing = sol.vx < 0 ? -1 : 1;
      const caught = this.#caughtOnTheWay(snap, sol.vx, sol.vy, to);
      this.#launch(sol.vx, sol.vy, step.toId, false);
      if (caught && this.#flight) this.#flight.onlyTarget = true;
      s.squashV += 3; // 起跳拉伸
    }
    this.#path.shift();
  }

  /** 横着跳这么远，弧顶至少拱多高：不贴着地面平平地射过去 */
  #arch(x: number): number {
    return Math.abs(x - this.#cur.x) * FLAT_ARC;
  }

  #launch(vx: number, vy: number, targetId: EntityId | null, thrown: boolean, passThroughId?: EntityId): void {
    this.#squeezedOn = null;
    const s = this.#cur;
    const fromY = s.y;
    s.stance = 'airborne';
    s.anchor = null;
    this.#anchorRect = null;
    s.vx = vx;
    s.vy = vy;
    const targetTop = targetId === null ? undefined : findPlatform(this.#snap, targetId)?.rect.y;
    this.#flight = passThroughId === undefined ? { targetId, targetTop, thrown } : { targetId, targetTop, thrown, passThroughId, landBelowY: fromY };
  }

  /**
   * 访客松了手的还有几秒碰到台面：照 #flyStep、#walls 往前推，碰到第一块就算（会不会再弹一下不管）。
   * 改成落到近处台面上的那种弧线也算；自己跳的、看不到落点的不说
   */
  #landsIn(): number | undefined {
    const s = this.#cur;
    const flight = this.#flight;
    const vp = this.#vp;
    if (s.stance !== 'airborne' || !this.#dropped || !flight || flight.still === true || flight.tour || !vp || !this.#snap) return undefined;
    const g = this.#p.gravityPx * this.#scale * (flight.gravityScale ?? 1);
    const drag = flight.thrown ? 1 - this.#p.airDrag : 1;
    const hw = this.#hw();
    const bottom = vp.visible.y + vp.visible.height;
    const goal = findPlatform(this.#snap, flight.targetId);
    const free = flight.targetId === null && flight.roomy !== true;
    const pool = (free && this.#page ? this.#page : this.#snap).platforms.filter((p) => p !== goal && standable(p) && p.id !== flight.passThroughId && (p.semantic === 'edge' ? this.#fling === null : !free || p.rect.y <= bottom - VISIBLE_FEET_PX));
    let { x, y, vx, vy } = s;
    for (let i = 1; i <= THROW_AHEAD_STEPS; i++) {
      const crosses = (p: Platform): boolean => p.rect.y >= y - vy * FIXED_DT - 0.001 && p.rect.y <= y;
      vy += g * FIXED_DT;
      vx *= drag;
      x += vx * FIXED_DT;
      y += vy * FIXED_DT;
      // 用力扔的，窗口下沿接不住
      if (this.#fling !== null && y >= bottom) return undefined;
      if (vy > 0 && (y >= bottom || (goal && crosses(goal) && this.#nearSeg(goal, x) !== null) || pool.some((p) => crosses(p) && segmentAt(p, x) >= 0))) return i * FIXED_DT;
      if (this.#fling === null && ((x - hw < 0 && vx < 0) || (x + hw > vp.width && vx > 0))) {
        x = clamp(x, hw, vp.width - hw);
        vx *= -this.#p.wallBounce;
      }
    }
    return undefined;
  }

  /**
   * 松手后照原样会落到哪儿：落在看得见的真实台面上就照落；要是落出可见区、落到视口底边的地面上
   * （松在留白区、空白处上方，下面没有接得住的台面），就改成一跳落到离松手处最近的看得见的台面上。
   * 照落不好、近处又没有能跳的，返回 false
   */
  #safeLanding(snap: PageSnapshot, vp: PetWorld['viewport'], pool: ReadonlyArray<Platform> = this.#page?.platforms ?? [], wide = false): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const g = this.#p.gravityPx * this.#scale;
    const h = this.#h();
    const hw = this.#hw();
    const bodyAbove = this.#heightPx * this.#scale * this.#paintBox.above;
    let x = s.x;
    let y = s.y;
    let vx = s.vx;
    let vy = s.vy;
    let land: Platform | null = null;
    for (let i = 0; i < 900 && land === null; i++) {
      const py = y;
      vy += g * FIXED_DT;
      vx *= 1 - this.#p.airDrag;
      x += vx * FIXED_DT;
      // 撞上窗口两边会弹回来（同 #walls），不当成飞出了画面
      if (x - hw < 0 && vx < 0) {
        x = hw;
        vx *= -this.#p.wallBounce;
      } else if (x + hw > vp.width && vx > 0) {
        x = vp.width - hw;
        vx *= -this.#p.wallBounce;
      }
      y += vy * FIXED_DT;
      if (vy > 0) {
        for (const p of pool) {
          if (p.rect.y < py - 0.001 || p.rect.y > y || !standable(p) || segmentAt(p, x) < 0) continue;
          if (!land || p.rect.y < land.rect.y) land = p;
        }
      }
      if (y > vis.y + vis.height + h) break;
    }
    // 照原样会落到看得见的真实台面上：就落在那儿（访客把它放在哪儿就是哪儿；落下后脚下要是压字，#settle 就近挪开）。
    // 除非一路要穿过字、穿过卡片的边掉老远（松在卡片标题上，掉过正文和按钮、落到下一张卡片上）：身边就有能站的先跳上去
    const caught = land && land.semantic !== 'edge' && land.rect.y <= vis.y + vis.height - 4 ? land : null;
    if (caught) {
      const fall = caught.rect.y - s.y;
      if (wide || Math.hypot(s.vx, s.vy) > DROP_THROWN_SPEED * this.#scale) return true;
      // 落点压着字，那块台面近处也没有宽敞的一截可挪：不落在那儿盖着字和按钮，同样先找身边能站的
      const settles = this.#roomNear(snap, caught, x);
      if (settles && fall <= h * DROP_THROUGH_MIN && !this.#leavesAtOnce(caught, x)) return true;
      // 就举在这张卡片上面不高的地方松的手：压着上面那张的字也落在它上面
      if (fall <= h * DROP_THROUGH_MIN && this.#canPut(snap, caught, x) && this.#putOn(snap, caught, x)) return true;
      if (settles && !this.#crowded({ x: s.x - hw, y: s.y + 1, width: hw * 2, height: fall - 2 }, caught.id)) return true;
    }
    const lo = vis.x + Math.max(hw, this.#edgeInset());
    const hi = vis.x + vis.width - Math.max(hw, this.#edgeInset());
    if (!wide && caught === null && Math.hypot(s.vx, s.vy) > DROP_THROWN_SPEED * this.#scale && this.#throwOnto(snap, vis, clamp(x, lo, hi), lo, hi)) return true;
    const reach = h * (wide ? LEAP_MAX_DX : DROP_REDIRECT_REACH);
    const rise = h * (wide ? LEAP_MAX_RISE : DROP_REDIRECT_RISE);
    let best = null as { id: EntityId; x: number; y: number; cost: number; clean: boolean } | null;
    for (const surf of surfacesOf(snap)) {
      if (surf.platform.semantic === 'edge' || surf.y - h < vis.y || surf.y > vis.y + vis.height - VISIBLE_FEET_PX) continue;
      const a = Math.max(surf.x0, lo);
      const b = Math.min(surf.x1, hi);
      if (b < a) continue;
      const inset = Math.min(hw, (b - a) / 2);
      const lx = clamp(s.x, a + inset, b - inset);
      const up = surf.y < s.y - 4;
      // 只就近改跳：横向、往上都在三个身高以内。再远就照原样落下去，
      // 落到视口底边再像平常一样走回、跳回台面上，不从半屏外飞回来、从一整片字和按钮前面掠过
      // wide：站的台面被页面带走（不是访客松手）：可见区里接不住就跳到一个定向跳够得着的地方（同 #leapTo 的上限），
      // 不掉出画、在画外干等几秒
      if (Math.abs(lx - s.x) > reach || (up && s.y - surf.y > rise)) continue;
      const lift = up ? h * 0.6 : 0;
      const band = { x: Math.min(s.x, lx) - hw, y: Math.min(s.y, surf.y) - lift - bodyAbove, width: Math.abs(lx - s.x) + hw * 2, height: Math.abs(surf.y - s.y) + lift + bodyAbove - 1 };
      const clean = !this.#crowded(band, surf.platform.id);
      // 离松手的地方横向越近越好（差不多是往下落）；往上跳、从字前面跳过去都算远一些
      // 捏着尾巴尖拎的，脚垂得比手低一大截：远近按捏着身子正中时脚在哪儿算，不因为吊得长就往下挑
      const feet = Math.max(surf.y, s.y - (this.#dropped ? (this.#hand?.hung ?? 0) : 0));
      const cost = Math.abs(lx - s.x) + (up ? (feet - surf.y) * 1.5 : (surf.y - s.y) * 0.3) + (clean ? 0 : 400);
      if (!best || cost < best.cost) best = { id: surf.platform.id, x: lx, y: surf.y, cost, clean };
    }
    // 底下就有一块看得见的卡片、按钮接着，别处能去的又都比它还低：落在它上面，不从它前面穿过去
    if (caught && !wide && (!best || best.y > caught.rect.y) && this.#canPut(snap, caught, x) && this.#putOn(snap, caught, x)) return true;
    if (!best) return false;
    const sol = solveJump(s.x, s.y, best.x, best.y, g, Math.max(best.y < s.y - 4 ? h * 0.6 : 6, this.#arch(best.x)), Infinity);
    if (!sol) return false;
    s.facing = sol.vx < 0 ? -1 : 1;
    this.#launch(sol.vx, sol.vy, best.id, false);
    return true;
  }

  /**
   * 用力扔了出去，照原样却没有台面接得住：还是朝扔的方向飞，只是弧线改成落在离原来落点最近的看得见的台面上。
   * 不把它收住、直直掉在手底下。没有合适的返回 false
   */
  #throwOnto(snap: PageSnapshot, vis: PetWorld['viewport']['visible'], toward: number, lo: number, hi: number): boolean {
    const s = this.#cur;
    const h = this.#h();
    const hw = this.#hw();
    const g = this.#p.gravityPx * this.#scale;
    let best = null as { id: EntityId; x: number; y: number; cost: number } | null;
    for (const surf of surfacesOf(snap)) {
      if (surf.platform.semantic === 'edge' || surf.y - h < vis.y || surf.y > vis.y + vis.height - VISIBLE_FEET_PX) continue;
      const a = Math.max(surf.x0, lo);
      const b = Math.min(surf.x1, hi);
      if (b < a) continue;
      const inset = Math.min(hw, (b - a) / 2);
      const x = clamp(toward, a + inset, b - inset);
      const cost = Math.abs(x - toward) + Math.abs(surf.y - s.y) * 0.3;
      if (!best || cost < best.cost) best = { id: surf.platform.id, x, y: surf.y, cost };
    }
    if (!best) return false;
    // 往上扔得多高，弧线就拱多高（有个限度，不飞出窗口顶上去）
    const thrownUp = s.vy < 0 ? (s.vy * s.vy) / (2 * g) : 0;
    const climb = Math.max(0, s.y - best.y);
    const rise = Math.max(climb + h * 0.3, h * 0.6, Math.min(thrownUp, h * 2.5));
    const sol = solveJump(s.x, s.y, best.x, best.y, g, rise - climb, Infinity);
    if (!sol) return false;
    s.facing = sol.vx < 0 ? -1 : 1;
    this.#launch(sol.vx, sol.vy, best.id, false);
    return true;
  }

  /** 脚下的台面忽然没了：往下掉。看得见的时候报一声（disturbed），让它吃一惊，不一脸没事地直直掉下去 */
  #loseGround(): void {
    const vis = this.#vis;
    const { x, y } = this.#cur;
    // 是滚动把它带走的：那是访客在翻页，不吓一跳。网页自己把它脚下那块拿走、下面的顶了上来，不算翻页
    if (vis !== null && inView(x, y, vis) && !this.#behindHeader(x, y) && this.#sinceTurned >= this.#p.scrollSettleSec) this.#disturbed = 'groundGone';
    this.#fall(false);
  }

  #fall(thrown: boolean): void {
    const s = this.#cur;
    s.stance = 'airborne';
    s.anchor = null;
    this.#anchorRect = null;
    if (s.vy < 0) s.vy = 0;
    this.#flight = { targetId: null, thrown };
  }

  /** 空闲时与同台同伴保持 72px × scale：近到 EDGE_AWAY_RATIO 就慢慢走开，不越出台面。vx 照实报：腿跟着迈，不坐着平移 */
  #repel(anchor: Platform | null): void {
    const s = this.#cur;
    const edging = this.#edging;
    const near = edging ? 1 : EDGE_AWAY_RATIO;
    this.#edging = false;
    this.#stood += FIXED_DT;
    if (!edging && this.#stood < EDGE_PAUSE_SEC) return;
    // 页面正滚着：脚下时有时无，停稳了再让
    if (!anchor || this.#holding || this.#put() || this.#scrolling()) return;
    let push = 0;
    for (const peer of this.#peers) {
      // 正往这个角上爬的，等它翻上来就挤着了：趁它还在爬就让开
      const at = peer.stance === 'airborne' ? null : this.#peerAt(peer, anchor.id, s.y);
      if (at === null) continue;
      const d = s.x - at;
      const spacing = this.#gapTo(peer);
      if (Math.abs(d) >= spacing * near) continue;
      // 完全重合时用随机方向打破对称
      const dir = d === 0 ? (this.#random() < 0.5 ? -1 : 1) : Math.sign(d);
      push += dir * (1 - Math.abs(d) / spacing);
    }
    if (push === 0) return;
    // 脚下这一截刚被切掉（冒出了字、页面正滚着）：不为了让同伴一下子挪到别的那截上去
    const seg = anchor.walkableSegments[segmentAt(anchor, s.x, 1)];
    if (!seg) return;
    const v = Math.sign(push) * REPEL_SPEED * this.#scale;
    const nx = s.x + v * FIXED_DT;
    // 让到这一截的头、让到屏幕边就不再让了
    const rim = this.#rim();
    const width = this.#page?.viewport.width ?? Infinity;
    if (v < 0 ? nx < Math.max(seg[0] + this.#hw() * 0.5, rim) : nx > Math.min(seg[1] - this.#hw() * 0.5, width - rim)) return;
    this.#advanceGait(Math.abs(nx - s.x));
    s.facing = v < 0 ? -1 : 1;
    s.x = nx;
    s.vx = v;
    this.#stood = 0;
    this.#edging = true;
  }

  // ───────────── 导航 ─────────────

  #beginNav(target: Platform, anchorRatio: Spot, preferClimb: boolean, exactX: number | null, forceRun = false, viaOffscreen = true): boolean {
    const s = this.#cur;
    const goalX = exactX ?? this.#perchX(target, anchorRatio);
    const dist = Math.hypot(goalX - s.x, target.rect.y - s.y);
    // 路远就跑着去；自己闲逛（viaOffscreen false）不赶时间，多远都走着去
    const speed = forceRun || (viaOffscreen && dist > this.#p.runDistancePx * this.#scale) ? this.#p.runSpeedPx : this.#p.walkSpeedPx;
    this.#nav = { kind: 'platform', id: target.id, anchorRatio, preferClimb, speed, exactX, viaOffscreen, replans: 0 };
    this.#path = [];
    if (s.stance !== 'grounded' || this.#den) return true; // 落地 / 爬完 / 从卡片后面出来后再规划
    if (this.#snap && this.#plan(this.#snap)) {
      // 只能走出画再落回、可它和目标都在画面里（隔壁那张卡片，中间隔着卡片的边）：一个大跳直接跳过去，
      // 不先掉出画面再从别处冒出来
      if (viaOffscreen && this.#path.some((p) => p.kind === 'reenter')) this.#leapTo(target, goalX);
      return true;
    }
    if (viaOffscreen && this.#leapTo(target, goalX)) return true;
    // 在画外、或躲在底边后面只探出个头（脚不在可见区里）：从那儿走不过去也记下去处，
    // 看门狗把它直接落进画面、落到目标上，落地后接着规划。不然访客点了演示，宠物在画外一动不动
    if (this.#feetUnseen()) {
      this.#nav.enter = true;
      return true;
    }
    // 站在窗口下沿上、走不过去（目标在高处，一路没有能跳的台面，那截地面又走不到屏幕边）：从下沿掉出画，出了画由
    // 看门狗落到目标上，和“走出屏幕边再落回”同一条规矩（爬视口两边的宠物爬上去，不走这条）。
    // 不然点了演示的宠物在窗口下沿上干站着，技能只好在原地、离目标老远地演
    if (viaOffscreen && !this.#p.climbViewportWalls && this.#snap !== null && findPlatform(this.#snap, s.anchor)?.semantic === 'edge' && this.#seenFrom(target)) {
      this.#sinkOut();
      return true;
    }
    // 点了名的去处就在画面里、只是比平常的大跳还远（隔壁那张演示卡片）：也跳过去，不在原地干站着。
    // 把视口当桌面的宠物有墙可爬、有地面可走，还到不了就是到不了
    if (viaOffscreen && this.#floorIsTransit() && this.#leapTo(target, goalX, { far: true })) return true;
    this.#nav = null;
    return false;
  }

  /**
   * 一个大跳直接落到目标上（飞过中间的卡片、卡片的边，只落在目标上）：点名去的地方走不过去、只能出画再落回，
   * 而它和目标都在画面里、离得不太远时用。弧顶留在画面里；去处（#nav）留着，落地就算到了
   */
  #leapTo(target: Platform, goalX: number, opts: { readonly far?: boolean; readonly raw?: boolean; readonly unseen?: boolean } = {}): boolean {
    const s = this.#cur;
    const v = this.#vis;
    const h = this.#h();
    if (!v || s.stance !== 'grounded' || (opts.unseen !== true && this.#feetUnseen()) || !this.#seenFrom(target)) return false;
    // 目标这会儿没有一截站得住（页面滚过去，头会伸进页头底下）：跳上去也接不住，会从它面前掉下来，再规划、再跳，在半空来回弹好几秒
    if (opts.raw !== true && !standable(target)) return false;
    // 这会儿同伴已经站在（正要落在）那一点上：落在它旁边
    const landX = this.#clearOfPeers(target.id, target.rect.y, goalX, ...this.#aside(this.#nearestSeg(target, goalX), goalX, this.#h() * DROP_ASIDE));
    const dx = landX - s.x;
    const drop = target.rect.y - s.y; // 正数 = 目标更低
    // far：不这么跳就只能掉出画、或者点了名却一动不动，画面里再远也跳
    if (opts.far !== true && (Math.abs(dx) > LEAP_MAX_DX * h || -drop > LEAP_MAX_RISE * h)) return false;
    const g = this.#p.gravityPx * this.#scale;
    // 跳得越远弧越高；弧顶不出画面（至少比目标高半个身子）
    const want = Math.max(LEAP_MIN_RISE * h, -drop + LEAP_MIN_RISE * h, Math.abs(dx) * LEAP_ARC);
    // 贴着视口顶（刚被页头盖住）时弧顶压低，但总得往上跳一点（不然弧顶算成负的）
    const rise = Math.max(-drop + h * 0.5, LEAP_MIN_HOP * h, Math.min(want, s.y - v.y - h * 1.3));
    const vy = -Math.sqrt(2 * g * rise);
    const time = -vy / g + Math.sqrt((2 * (rise + drop)) / g);
    this.#roam = null;
    this.#clearPeek();
    this.#path = [];
    s.facing = dx < 0 ? -1 : 1;
    this.#launch(dx / time, vy, target.id, false);
    this.#flight = { targetId: target.id, targetTop: target.rect.y, thrown: false, onlyTarget: true, raw: opts.raw };
    return true;
  }

  /** 目标有一截在可见区里，落下去看得见 */
  #seenFrom(target: Platform): boolean {
    const v = this.#vis;
    return v !== null && target.rect.y > v.y && target.rect.y < v.y + v.height && target.rect.x < v.x + v.width && target.rect.x + target.rect.width > v.x;
  }

  /**
   * 站点范围再收进屏幕里：台面伸到视口边（页脚分隔线、视口底边）时，停在那一头的宠物半个身子在屏幕外。
   * 按画出来的身子（书签精灵的丝带、变色龙的尾巴比碰撞宽）再离屏幕边留几像素，不贴着屏幕边、不被裁掉半截。
   * 台面本身整段都在屏幕边上、收不进来时，停在它最靠里的那一头
   */
  #onScreen(lo: number, hi: number, viewportWidth: number): readonly [number, number] {
    const inset = this.#edgeInset();
    const l = Math.max(lo, inset);
    const h = Math.min(hi, viewportWidth - inset);
    if (l <= h || lo > hi) return l <= h ? [l, h] : [lo, hi];
    return lo > h ? [lo, lo] : [hi, hi];
  }

  /** 停下的地方离屏幕左右边至少多远：画出来的半个身子再留出 SCREEN_EDGE_GAP_PX */
  #edgeInset(): number {
    return Math.max(this.#hw() * 0.9, this.#heightPx * this.#scale * this.#paintBox.halfWidth + SCREEN_EDGE_GAP_PX);
  }

  /** 站着离屏幕边至少多远。把窗口侧边当墙爬的宠物，贴着墙脚站是常事 */
  #rim(): number {
    return this.#floorIsTransit() ? this.#edgeInset() : this.#hw() * VIEWPORT_WALL_HUG - 0.5;
  }

  /** 脚不在可见区里：在画外，或躲在底边（页头）后面只露出一截 */
  #feetUnseen(): boolean {
    const v = this.#vis;
    if (!v) return false;
    const s = this.#cur;
    // 站在视口底边的地面上：脚就踩着底边，算看得见
    const onGround = this.#snap !== null && findPlatform(this.#snap, s.anchor)?.semantic === 'edge';
    return s.x < v.x || s.x > v.x + v.width || s.y < v.y || s.y > v.y + v.height - (onGround ? -0.5 : VISIBLE_FEET_PX);
  }

  /** 下落这一帧越过了可见区底边、又在可见区左右之内：视口底边的地面（窗口下沿）接住它 */
  #windowFloor(snap: PageSnapshot, vp: PetWorld['viewport'], prevY: number): Platform | null {
    const floorY = vp.visible.y + vp.visible.height;
    if (prevY > floorY + 0.5 || this.#cur.y < floorY) return null;
    return this.#floorUnder(snap, vp);
  }

  /** 宠物在可见区左右之内时，正好贴着可见区底边的那块视口底边地面 */
  #floorUnder(snap: PageSnapshot, vp: PetWorld['viewport']): Platform | null {
    const s = this.#cur;
    const vis = vp.visible;
    if (s.x < vis.x || s.x > vis.x + vis.width) return null;
    const floorY = vis.y + vis.height;
    return snap.platforms.find((p) => p.semantic === 'edge' && Math.abs(p.rect.y - floorY) < 1) ?? null;
  }

  /** 按 anchorRatio（或点名的那一点）取目标点，再为同台同伴预约错位栖息点 */
  #perchX(target: Platform, at: Spot): number {
    const hw = this.#hw();
    const wanted = typeof at === 'number' ? null : target.rect.x + at.dx;
    const fit = (seg: readonly [number, number]): number => (wanted === null ? seg[1] - seg[0] : -Math.max(0, seg[0] - wanted, wanted - seg[1]));
    let best: readonly [number, number] | null = null;
    for (const seg of target.walkableSegments) if (!best || fit(seg) > fit(best)) best = seg;
    const [a, b] = best ?? [target.rect.x, target.rect.x + target.rect.width];
    const [lo, hi] = this.#onScreen(a + hw * 0.5, b - hw * 0.5, this.#snap?.viewport.width ?? Infinity);
    const desired = lo > hi ? (a + b) / 2 : typeof at === 'number' ? lo + (hi - lo) * clamp(at, 0, 1) : clamp(target.rect.x + at.dx, lo, hi);
    return this.#spaced(this.#taken(target.id, target.rect.y), desired, lo, hi);
  }

  #plan(snap: PageSnapshot): boolean {
    const nav = this.#nav;
    const s = this.#cur;
    if (nav?.kind !== 'platform') return false;
    const target = findPlatform(snap, nav.id);
    if (!target || !standable(target)) return false;
    const goalX = nav.exactX ?? this.#perchX(target, nav.anchorRatio);
    if (s.anchor === null) {
      // 站在虚拟地面（快照里没有任何台面）：只能原地等
      return false;
    }
    // 站在被切掉的那截上（刚落下、台面滑到吸顶栏下）：起点那块按原样台面算，先走回能站的地方再出发
    const here = findPlatform(snap, s.anchor);
    // 落在窗口下沿被切掉的那截上（松手、踩空落下来）：脚下这一小段算数，从这儿跳回内容上
    const patch = here?.semantic === 'edge' && segmentAt(here, s.x, 1) < 0 ? { ...here, walkableSegments: [...here.walkableSegments, [Math.max(here.rect.x, s.x - this.#hw() * 1.5), Math.min(here.rect.x + here.rect.width, s.x + this.#hw() * 1.5)] as const] } : null;
    const raw = patch ?? (here && segmentAt(here, s.x, 1) < 0 ? findPlatform(this.#page, s.anchor) : null);
    const base = raw ? { ...snap, platforms: snap.platforms.map((p) => (p.id === raw.id ? raw : p)) } : snap;
    const path = planPath({
      snapshot: this.#viewOnly(base, s.anchor, target),
      startPlatformId: s.anchor,
      startX: s.x,
      goalPlatformId: nav.id,
      goalX,
      halfWidth: this.#hw(),
      heightPx: this.#h(),
      scale: this.#scale,
      params: this.#p,
      preferClimb: nav.preferClimb,
      viaOffscreen: nav.viaOffscreen,
      exact: typeof nav.anchorRatio !== 'number',
    });
    if (!path) return false;
    this.#path = path;
    return true;
  }

  /**
   * 去画面里的一处，路上不经过画面外的台面：窗口下面那一块版面接得住它，它却看不见了，刚落到就得跳回来，
   * 再规划又走那儿，在窗口底边一遍遍跳进跳出
   */
  #viewOnly(snap: PageSnapshot, start: EntityId, goal: Platform): PageSnapshot {
    const v = this.#vis;
    if (!v || !this.#floorIsTransit()) return snap;
    if (!this.#inView(goal)) return snap;
    return { ...snap, platforms: snap.platforms.map((p) => (this.#inView(p) || p.id === start || p.walkableSegments.length === 0 ? p : { ...p, walkableSegments: [] })) };
  }

  /**
   * 身子还在画面里、顶上已经在窗口上沿外面的台面（滚过一屏的侧栏、长长的版块）：站上去就出了画。爬上去也一样，
   * 从底边回来又接着爬，没完没了。把视口当桌面的宠物本来就爬进爬出，不管
   */
  #topAbove(p: Platform): boolean {
    const v = this.#vis;
    return v !== null && this.#floorIsTransit() && p.semantic !== 'edge' && p.rect.y < v.y && p.rect.y + p.rect.height > v.y;
  }

  #inView(p: Platform): boolean {
    const v = this.#vis;
    return !v || (p.rect.y >= v.y && p.rect.y <= v.y + v.height + 0.5);
  }

  /**
   * 闲逛的去处被页面滚出了画面：作罢。照旧去的话要跳到窗口外面，一落地又被拉回来，再去、再拉回来，没完没了。
   * 访客点名的（viaOffscreen）照去
   */
  #dropLostGoal(snap: PageSnapshot): void {
    const nav = this.#nav;
    if (nav?.kind !== 'platform' || nav.viaOffscreen || !this.#floorIsTransit()) return;
    const goal = findPlatform(snap, nav.id);
    if (!goal || this.#inView(goal)) return;
    this.#nav = null;
    this.#path = [];
    this.#pendingPeek = null;
  }

  /**
   * 刚从窗口底边、从画外回到了画面里，手上却还记着一个画面外的去处：再去也还是看不见、还得被拉回来，在窗口底边
   * 一遍遍跳进跳出。到此为止，就在回来的这块上站住（那边看得见的地方里最近的一处）
   */
  #broughtBack(snap: PageSnapshot): void {
    // 接连几回被赶出画面的，回来以前多等一会儿（#watchdog）
    this.#returns = [...this.#returns.filter((t) => this.#clock - t < RETURNED_LATELY_SEC), this.#clock];
    const nav = this.#nav;
    if (nav?.kind !== 'platform') return;
    const goal = findPlatform(snap, nav.id);
    if (!goal || this.#inView(goal)) return;
    this.#nav = null;
    this.#path = [];
    this.#pendingPeek = null;
  }

  #replan(snap: PageSnapshot): boolean {
    const nav = this.#nav;
    if (nav?.kind !== 'platform') return false;
    nav.replans++;
    if (nav.replans > MAX_REPLANS || !this.#plan(snap)) {
      // 技能、点名要去的地方（可以出画再落回的那种）：从落下的地方规划不通，但它和目标都在画面里，就一个大跳直接跳过去，
      // 和刚出发时一样（#beginNav）。不然从屏幕边跳进来落在了目标旁边，演示就在原地不了了之
      const target = nav.viaOffscreen && nav.replans <= MAX_REPLANS ? findPlatform(snap, nav.id) : null;
      const goalX = target ? nav.exactX ?? this.#perchX(target, nav.anchorRatio) : 0;
      // 比平常的大跳还远也跳（同 #beginNav）：从屏幕边进来落在了画面另一头的线上
      if (target && (this.#leapTo(target, goalX) || (this.#floorIsTransit() && this.#leapTo(target, goalX, { far: true })))) return true;
      this.#nav = null;
      this.#path = [];
      this.#pendingPeek = null;
      return false;
    }
    return true;
  }

  // ───────────── 攀爬：latch → climb → crest ─────────────

  /** 贴着元素侧壁时身子的横坐标。离屏幕边不到一个身宽的（手机上通栏卡片的外侧）：整个画出来的身子都收进屏幕，搭在卡片边上，不让半个身子露在屏幕外 */
  #hugX(sideX: number, side: -1 | 1): number {
    const x = sideX + side * this.#hw() * 0.35;
    const inset = Math.max(this.#hw(), this.#heightPx * this.#scale * this.#paintBox.halfWidth);
    const width = this.#page?.viewport.width ?? 0;
    return width > 2 * inset ? clamp(x, inset, width - inset) : x;
  }

  #climbStep(snap: PageSnapshot): void {
    const s = this.#cur;
    const c = this.#climb;
    const to = c ? findPlatform(snap, c.toId) : null;
    if (!c || !to) {
      this.#climb = null;
      // 爬的是窗口侧边：墙还在，只是要去的那块没了，松手下来就是，不吓一跳
      if (c?.wall) this.#fall(false);
      else this.#loseGround();
      return;
    }
    const wallX = c.wall ? this.#wallX(snap, c.wall.which, null) : c.side < 0 ? to.rect.x : to.rect.x + to.rect.width;
    // 元素侧壁贴得很近（身子搭在元素边上）；视口侧壁外面是浏览器边框，脸朝墙时整个身子都要留在视口里
    const hugX = c.wall ? wallX + c.side * this.#hw() * VIEWPORT_WALL_HUG : this.#hugX(wallX, c.side);
    // 元素侧壁：爬到头顶齐着台面顶边就翻上去（爬的姿势是竖着贴在墙上的，脚再往上爬，整个身子就在墙顶上面贴着空气）
    const topY = c.wall ? to.rect.y - WALL_LEAP_RISE_RATIO * this.#h() : to.rect.y + Math.min(this.#h(), Math.max(0, to.rect.height));
    if (!c.wall) {
      // 贴在元素墙上：页面滚动时跟着墙走，不留在原处对着空气爬
      if (c.lastTop !== undefined) s.y += to.rect.y - c.lastTop;
      c.lastTop = to.rect.y;
      // 爬到一半页面滚过去，墙顶出了窗口：停稳后松手落到正下方不远的地方；下面没有就接着爬上去、出了画再从屏幕边回来，
      // 不从半空一路掉过大半屏
      if (this.#topAbove(to) && !this.#scrolling() && this.#vp !== null && this.#shortDropBelow(snap, this.#vp)) {
        this.#climb = null;
        this.#nav = null;
        this.#path = [];
        this.#fall(false);
        return;
      }
    }
    c.t += FIXED_DT;
    s.vx = 0;
    s.facing = c.side < 0 ? 1 : -1;
    switch (c.phase) {
      case 'latch': {
        const u = Math.min(1, c.t / CLIMB_LATCH_SEC);
        s.x += (hugX - s.x) * u;
        s.vy = 0;
        if (c.t >= CLIMB_LATCH_SEC) {
          c.phase = 'climb';
          c.t = 0;
        }
        break;
      }
      case 'climb': {
        const v = this.#p.climbSpeedPx * this.#scale;
        s.x = hugX;
        s.vy = -v;
        s.y -= v * FIXED_DT;
        this.#advanceGait(v * FIXED_DT);
        if (s.y <= topY) {
          // 台阶比身子矮：一贴上去头就过了顶，从脚下这儿翻上去，不先往下沉到地面以下
          if (c.wall) s.y = topY;
          s.vy = 0;
          if (c.wall) {
            this.#leapFromWall(snap, c, to);
            return;
          }
          c.phase = 'crest';
          c.t = 0;
          c.crestY = s.y - to.rect.y;
        }
        break;
      }
      case 'crest': {
        const crestX = this.#crestX(to, c.side);
        const u = Math.min(1, c.t / CLIMB_CREST_SEC);
        const e = u * u * (3 - 2 * u);
        s.x = hugX + (crestX - hugX) * e;
        s.y = to.rect.y + (c.crestY ?? 0) * (1 - e);
        if (u >= 1) {
          s.stance = 'grounded';
          s.anchor = to.id;
          this.#anchorRect = spanOf(this.#page, to);
          this.#climb = null;
          s.facing = c.side < 0 ? 1 : -1;
          const step = this.#path[0];
          if (step?.kind === 'climb') this.#path.shift();
        }
        break;
      }
    }
  }

  // ───────────── 倒挂：latch → down → round → under → hold，返回时 back → unround → 普通攀爬 ─────────────

  #hangStep(snap: PageSnapshot): void {
    const s = this.#cur;
    const hang = this.#hang;
    const p = hang ? findPlatform(snap, hang.id) : null;
    if (!hang || !p) {
      this.#hang = null;
      this.#loseGround();
      return;
    }
    // 台面随页面滚动平移、换了宽窄：身体跟着走
    if (this.#anchorRect) s.x = carryX(s.x, this.#anchorRect, p, this.#page, this.#hw());
    this.#anchorRect = spanOf(this.#page, p);
    if (hang.lastTop !== undefined) s.y += p.rect.y - hang.lastTop;
    hang.lastTop = p.rect.y;
    const hw = this.#hw();
    const h = this.#h();
    const sideX = hang.side < 0 ? p.rect.x : p.rect.x + p.rect.width;
    const hugX = this.#hugX(sideX, hang.side);
    const bottom = p.rect.y + p.rect.height;
    const under = h * (1 + this.#p.hangDropRatio);
    const hangY = bottom + under;
    const v = this.#p.climbSpeedPx * this.#scale;
    hang.t += FIXED_DT;
    s.vx = 0;
    s.vy = 0;
    switch (hang.phase) {
      case 'latch': {
        // 翻过台面边沿、贴到侧边上：爬的姿势竖着贴墙，脚落到顶边下面一个身高（侧边没那么高就到底边），身子才贴着侧边
        // 先横着到边沿，最后那一下再翻下去
        const over = hang.latchSec - HANG_ROUND_SEC;
        if (hang.t < over) {
          const left = hugX - s.x;
          const by = left * Math.min(1, FIXED_DT / Math.max(FIXED_DT, hang.latchSec - hang.t));
          s.x += by;
          this.#advanceGait(Math.abs(by));
          s.facing = hang.side;
          break;
        }
        const u = Math.min(1, (hang.t - over) / HANG_ROUND_SEC);
        s.x += (hugX - s.x) * Math.min(1, FIXED_DT / Math.max(FIXED_DT, hang.latchSec - hang.t));
        s.y = p.rect.y + Math.min(h, p.rect.height) * u * u * (3 - 2 * u);
        s.facing = hang.side < 0 ? 1 : -1;
        if (hang.t >= hang.latchSec) {
          hang.phase = 'down';
          hang.t = 0;
        }
        break;
      }
      case 'down': {
        // 沿侧边往下爬到脚齐底边，就绕到下沿倒挂（不接着往下爬到底边下面、贴着空气）
        s.x = hugX;
        s.facing = hang.side < 0 ? 1 : -1;
        s.vy = v;
        s.y = Math.min(bottom, s.y + v * FIXED_DT);
        this.#advanceGait(v * FIXED_DT);
        if (s.y >= bottom) {
          hang.phase = 'round';
          hang.t = 0;
        }
        break;
      }
      case 'round':
      case 'unround': {
        const u = Math.min(1, hang.t / HANG_ROUND_SEC);
        const e = u * u * (3 - 2 * u);
        s.x = hugX;
        s.y = hang.phase === 'round' ? bottom + under * e : hangY - under * e;
        s.facing = hang.side < 0 ? 1 : -1;
        if (u < 1) break;
        if (hang.phase === 'round') {
          hang.phase = 'under';
          hang.t = 0;
        } else {
          // 回到侧边（脚齐底边）：交给普通攀爬（climb → crest）翻上台面
          this.#hang = null;
          s.y = bottom;
          this.#climb = { phase: 'climb', t: 0, toId: p.id, side: hang.side, wall: null };
        }
        break;
      }
      case 'under':
      case 'back': {
        s.y = hangY;
        const goal = hang.phase === 'under' ? Math.min(p.rect.x + hang.dx, p.rect.x + p.rect.width - hw) : hugX;
        const d = goal - s.x;
        const stepPx = v * HANG_SHUFFLE_RATIO * FIXED_DT;
        if (Math.abs(d) <= stepPx) {
          s.x = goal;
          if (hang.phase === 'under') {
            hang.phase = 'hold';
            hang.t = 0;
          } else {
            hang.phase = 'unround';
            hang.t = 0;
          }
        } else {
          s.x += Math.sign(d) * stepPx;
          s.vx = Math.sign(d) * v * HANG_SHUFFLE_RATIO;
          // 往回挪时脸照样朝着卡片里面（到了边角正好对着要爬的侧边），不在下沿倒挂着左右翻两回身
          if (hang.phase === 'under') s.facing = d < 0 ? -1 : 1;
          this.#advanceGait(stepPx);
        }
        break;
      }
      case 'hold':
        s.y = hangY;
        break;
    }
  }

  /** 脚在 y 处时是不是只靠尾巴挂着：绕过了底角、前爪再没有墙可抓（去时回时都一样），一直到爬回侧边 */
  #byTail(y: number): boolean {
    const p = this.#hang ? findPlatform(this.#snap, this.#hang.id) : null;
    return p !== null && y >= p.rect.y + p.rect.height + this.#h() * PAWS_UP_RATIO;
  }

  /** 倒挂中收到移动指令：在下沿的原路挪回侧边再爬上去，还在下侧边途中的直接转成向上攀爬 */
  #releaseHang(): void {
    const hang = this.#hang;
    if (!hang) return;
    const p = findPlatform(this.#snap, hang.id);
    if (!p) {
      this.#hang = null;
      this.#fall(false);
      return;
    }
    if (hang.phase === 'under' || hang.phase === 'hold') {
      hang.phase = 'back';
      hang.t = 0;
      return;
    }
    if (hang.phase === 'round') {
      // 正荡到一半：倒着荡回去
      hang.phase = 'unround';
      hang.t = Math.max(0, HANG_ROUND_SEC - hang.t);
      return;
    }
    if (hang.phase === 'back' || hang.phase === 'unround') return;
    this.#hang = null;
    if (hang.phase === 'latch') {
      const s = this.#cur;
      const down = s.y - p.rect.y;
      if (down < 1) {
        // 还没翻下去：就地站住
        s.stance = 'grounded';
        s.anchor = p.id;
        this.#anchorRect = spanOf(this.#page, p);
        return;
      }
      // 翻到一半：照原样翻回来，从这会儿的位置接上
      const sideX = hang.side < 0 ? p.rect.x : p.rect.x + p.rect.width;
      const hugX = this.#hugX(sideX, hang.side);
      const standX = nearestStandX(p, sideX - hang.side * this.#hw(), this.#hw() * 0.5);
      const e = clamp((s.x - hugX) / (standX - hugX || 1), 0, 0.9);
      const u = 0.5 - Math.sin(Math.asin(1 - 2 * e) / 3);
      this.#climb = { phase: 'crest', t: u * CLIMB_CREST_SEC, toId: p.id, side: hang.side, wall: null, crestY: down / (1 - e) };
      return;
    }
    // down：直接接着往上爬
    this.#climb = { phase: 'climb', t: 0, toId: p.id, side: hang.side, wall: null };
  }

  /** 视口侧壁的横坐标：优先取快照里的墙，没有时退回布局视口边 */
  #wallX(snap: PageSnapshot, which: 'left' | 'right', vp: PetWorld['viewport'] | null): number {
    const w = snap.walls.find((q) => q.platformId === undefined && q.side === which);
    if (w) return w.x;
    return which === 'left' ? 0 : (vp?.width ?? snap.viewport.width);
  }

  #leapFromWall(snap: PageSnapshot, c: Climb, to: Platform): void {
    const s = this.#cur;
    this.#climb = null;
    const landX = to.rect.x + (c.wall?.landDx ?? 0);
    const sol = solveJump(s.x, s.y, landX, to.rect.y, this.#p.gravityPx * this.#scale, WALL_LEAP_CLEARANCE_RATIO * this.#h(), Infinity);
    const step = this.#path[0];
    if (step?.kind === 'wallClimb') this.#path.shift();
    if (!sol) {
      this.#fall(false);
      return;
    }
    s.facing = sol.vx < 0 ? -1 : 1;
    this.#launch(sol.vx, sol.vy, to.id, false);
    if (!findPlatform(snap, to.id)) this.#path = [];
  }

  // ───────────── 空中：受控跳跃、自由下落、抛掷 ─────────────

  /**
   * 跳到半空时页面滚了：要落的那块台面随页面挪了多少，整条弧线就跟着挪多少（它是在页面里跳，不是在屏幕上跳），
   * 不然落点跑掉、从台面旁边一路掉出画。落点半路没了（卡片合上、滚出了扫描范围）就当自由下落，下面有什么接什么
   */
  #flyWithPage(snap: PageSnapshot, flight: Flight): void {
    const s = this.#cur;
    const goal = findPlatform(snap, flight.targetId);
    if (!goal) {
      flight.targetId = null;
      flight.onlyTarget = false;
      flight.tour = undefined;
      // 半空中页面滚走了一大截，要去的那块、连同它自己都出了画面：在画外等着回来，不从顶上一路掉过整屏
      const vis = this.#vis;
      if (vis !== null && s.y < vis.y) {
        this.#waitOffscreen(vis, true);
        this.#waiting = false;
      }
      return;
    }
    const by = flight.targetTop === undefined ? 0 : goal.rect.y - flight.targetTop;
    flight.targetTop = goal.rect.y;
    if (by !== 0) {
      s.y += by;
      this.#prev = { ...this.#prev, y: this.#prev.y + by };
      if (flight.tour) flight.tour.shift += by;
    }
    if (flight.tour) this.#keepTourInView(goal, flight.tour, by !== 0);
  }

  /**
   * 兜圈时页面滚了、窗口窄了、卡片横着挪了：剩下的航线还在画面里、还落得到卡片上就照飞；
   * 不然从这儿直接滑到卡片上，不跟着页面飞出窗口，也不落在卡片外面
   */
  #keepTourInView(goal: Platform, tour: NonNullable<Flight['tour']>, scrolled: boolean): void {
    const vis = this.#vis;
    if (vis === null) return;
    const now = tourFrame(vis, goal.rect);
    const was = tour.frame;
    const resized = now.left !== was.left || now.right !== was.right;
    if (!scrolled && !resized && now.top === was.top && now.goalX === was.goalX && now.goalWidth === was.goalWidth) return;
    tour.frame = now;
    const s = this.#cur;
    const h = this.#h();
    const roof = vis.y + TOUR_TOP_ROOM * h;
    // 卡片自己都到了窗口顶上：跟着页面走，落上去以后再从画外回来
    if (goal.rect.y < roof) return;
    const left = vis.x + TOUR_SIDE_ROOM * h;
    const right = vis.x + vis.width - TOUR_SIDE_ROOM * h;
    const { path } = tour;
    const end = path.at(path.sec).x;
    // 卡片贴近窗口顶、或上面多了一行字，整条都不宜久站：照样落得上去，落稳了再自己挪
    let fits = goal.walkableSegments.length === 0 ? end >= goal.rect.x && end <= goal.rect.x + goal.rect.width : this.#nearSeg(goal, end) !== null;
    for (let i = 0; fits && i <= TOUR_LOOKAHEAD; i++) {
      const p = path.at(tour.t + ((path.sec - tour.t) * i) / TOUR_LOOKAHEAD);
      // 窗口没变宽窄：起飞的那头本来就挨着窗口边，不算飞出去
      fits = p.y + tour.shift >= roof - 1 && p.x >= (resized ? left : Math.min(left, s.x)) - 1 && p.x <= (resized ? right : Math.max(right, s.x)) + 1;
    }
    if (fits) return;
    const x = clamp(s.x, left, right);
    const y = Math.max(s.y, roof);
    this.#prev = { ...this.#prev, x: this.#prev.x + x - s.x, y: this.#prev.y + y - s.y };
    s.x = x;
    s.y = y;
    const goalX = this.#perchX(goal, tour.ratio);
    if (this.#flight) this.#flight.restDx = goalX - goal.rect.x;
    tour.path = planLanding({ x, y, vx: s.vx, vy: s.vy, goalX, skid: this.#skidRoom(goal, goalX), goalY: goal.rect.y, left, right, h, speed: GLIDE_SPEED_PX * this.#scale, touchdown: TOUCHDOWN_VY * this.#scale, ...(tour.landing === true ? { remaining: Math.max(FIXED_DT, path.sec - tour.t) } : {}) });
    tour.landing = true;
    tour.t = 0;
    tour.shift = 0;
  }

  /** 兜圈：照航线走一步。飞完时几乎挨着台面了，最后那几像素按弹道落下去，和普通滑翔一样落地 */
  #tourStep(flight: Flight, tour: NonNullable<Flight['tour']>): void {
    const s = this.#cur;
    tour.t += FIXED_DT;
    const p = tour.path.at(tour.t);
    s.x = p.x;
    s.y = p.y + tour.shift;
    s.vx = p.vx;
    s.vy = p.vy;
    s.facing = p.facing;
    if (tour.t < tour.path.sec) return;
    s.vy = Math.max(s.vy, TOUCHDOWN_VY * this.#scale);
    flight.tour = undefined;
  }

  /** 滑翔挨着了台面，离该停的地方 x 还差一小段：匀匀地慢下来，正好停在那儿（路上有同伴的停在它跟前）。不用滑的返回 null */
  #skidOver(on: Platform, x: number): { readonly dx: number; readonly brake: number } | null {
    const s = this.#cur;
    const to = this.#stopShortOfPeers(on.id, on.rect.y, s.x, x);
    const left = (to - s.x) * Math.sign(s.vx);
    if (Math.abs(s.vx) < SKID_MIN_VX * this.#scale || left < 1 || left > this.#h()) return null;
    return { dx: to - on.rect.x, brake: (s.vx * s.vx) / (2 * left) };
  }

  /** 摔下来以后还往前滑一小段：滑不出脚下这一截 */
  #slide(on: Platform): { readonly dx: number; readonly brake: number } | null {
    const s = this.#cur;
    const seg = on.walkableSegments[segmentAt(on, s.x, 1)];
    if (!seg) return null;
    const inset = Math.min(this.#hw() * 0.5, (seg[1] - seg[0]) / 2);
    const most = this.#h() * FLING_SLIDE_MAX;
    return this.#skidOver(on, clamp(s.x + clamp(s.vx * FLING_SLIDE_SEC, -most, most), seg[0] + inset, seg[1] - inset));
  }

  /** 贴着台面滑一步；有了别的安排、滑到了就不滑了，返回 false */
  #skidStep(skid: { readonly dx: number; readonly brake: number }, on: Platform | null): boolean {
    const s = this.#cur;
    const left = on === null ? 0 : on.rect.x + skid.dx - s.x;
    if (on === null || this.#nav !== null || this.#path.length > 0 || this.#roam !== null || this.#pendingHop !== null || left * s.vx <= 0) {
      this.#skid = null;
      s.vx = 0;
      return false;
    }
    const v = Math.sqrt(2 * skid.brake * Math.abs(left));
    const by = v * FIXED_DT;
    s.vx = Math.sign(left) * v;
    s.x = by >= Math.abs(left) || Math.abs(left) < 0.5 ? on.rect.x + skid.dx : s.x + Math.sign(left) * by;
    return true;
  }

  #flyStep(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const flight = this.#flight;
    if (flight?.still === true) return;
    if (flight && flight.targetId !== null) this.#flyWithPage(snap, flight);
    if (this.#flight?.still === true) return;
    if (flight?.tour) {
      this.#tourStep(flight, flight.tour);
      return;
    }
    const prevX = s.x;
    const prevY = s.y;
    s.vy += this.#p.gravityPx * this.#scale * (flight?.gravityScale ?? 1) * FIXED_DT;
    if (flight?.thrown) s.vx *= 1 - this.#p.airDrag;
    s.x += s.vx * FIXED_DT;
    s.y += s.vy * FIXED_DT;
    if (s.vy <= 0) return;
    if (flight?.onlyTarget) {
      const goal = findPlatform(snap, flight.targetId);
      // 目标没了，或已经落过了它的下沿：恢复正常落地
      if (!goal || s.y > goal.rect.y + Math.max(goal.rect.height, this.#h())) flight.onlyTarget = false;
    }
    const flung = this.#fling?.phase === 'flying';
    // 自由下落（踩空、被扔、落回画面）按真实台面接住：宽敞视图里被切掉的那截也是实打实的卡片，不能从它前面穿过去。
    // 有预定落点的跳跃仍只认宽敞视图
    const free = !flight || (flight.targetId === null && !flight.onlyTarget);
    const surfaces = ((free && flight?.roomy !== true) || flight.raw === true) && this.#page ? this.#page : snap;
    let best: Platform | null = null;
    let landY = Infinity;
    for (const p of surfaces.platforms) {
      // 上沿歪着的，迎着高的那头飞，这一步里它自己也往上抬：起步那一点、落脚那一点各算各的高低，才不会从它中间穿过去
      const top = topAt(p, s.x);
      // 半空中页面一滚，要去的那块滚到了页头后面、窗口外面（那儿不让站）：照样落在上面，再从画外回来，不穿过它一直往下掉
      // 半路上那块台面上面多了一行字、弹开了菜单、挪到了页头跟前也一样：不宜久站，也先落上去，再看一眼、让开
      const aimed = p.id === flight?.targetId && (flight.raw === true || (s.x >= p.rect.x && s.x <= p.rect.x + p.rect.width));
      if (topAt(p, prevX) < prevY - 0.001 || top > s.y || (!standable(p) && !aimed)) continue;
      if (flight?.onlyTarget && p.id !== flight.targetId) continue;
      if (p.id === flight?.passThroughId) continue;
      if (flight?.landBelowY !== undefined && top <= flight.landBelowY + 0.5) continue;
      // 自由下落不落在窗口底边上下那一截（脚看不见，像腿被屏幕边切掉）：窗口下沿接住
      if (free && p.semantic !== 'edge' && top > vp.visible.y + vp.visible.height - VISIBLE_FEET_PX) continue;
      // 用力扔的：窗口上面看不见的卡片不接，窗口下沿也接不住它，一直掉出去
      if (flung && (p.semantic === 'edge' || top < vp.visible.y)) continue;
      if (segmentAt(p, s.x) < 0 && !aimed) {
        // 瞄着这块跳的：逐帧积分比解析弧线落得早一点点，差在半个身宽以内就算落到了，脚挪进台面那一截
        if (p.id !== flight?.targetId || this.#nearSeg(p, s.x) === null) continue;
      }
      if (top < landY) [best, landY] = [p, top];
    }
    // 自由下落、可见区里什么也接不住：落在窗口下沿（视口底边的地面）上，再自己走、跳回内容上，不掉出画面消失。
    // 那一截下沿贴着字（站上去身子压字）就不接：掉出画，等可见区里有地方了由看门狗落回来
    if ((best === null || best.semantic === 'edge') && free && !flung && flight?.landBelowY === undefined) {
      const floor = best ?? this.#windowFloor(snap, vp, prevY);
      // 掉到窗口底边、底下什么也接不住：掉出去，缓一缓，从底边探头看看，再爬上来。不在窗口边上一弹就回去，像什么也没发生
      // 访客正等着看它演的不磨蹭，照旧一弹就回来
      if (floor && this.#floorIsTransit() && this.#roam === null && !this.#holding && !this.#put() && this.#fallOut(snap, vp)) return;
      // 探头的地方都没有：试一跳弹回到看得见的台面上（不站在什么也没画的窗口下沿上，也不掉出画再从别处冒出来）
      if (floor && this.#floorIsTransit() && this.#bounceOffFloor(snap, vp, floor)) return;
      // 弹不回去：可见区里还有别的台面（只是一跳够不着）的就接着往下掉出画，等看门狗从底边、侧边跳回来；
      // 可见区里压根没有别的（或刚出生）才站到窗口下沿上，不从访客手里掉出画、半天不回来
      // 访客刚放下的也站在下沿上：宁可踩着窗口边，也不从访客手里掉没了
      const passThrough = this.#floorIsTransit() && !this.#waiting && !this.#dropped && this.#standInView(snap, vp);
      if (passThrough) best = null;
      const fx = floor && !best && !passThrough ? (this.#floorSpot(floor, s.x) ?? (this.#dropped && this.#floorIsTransit() ? s.x : null)) : null;
      if (floor && fx !== null) {
        s.x = fx;
        best = floor;
        landY = floor.rect.y;
      }
    }
    if (best) {
      const impact = s.vy;
      s.y = landY;
      if (segmentAt(best, s.x) < 0) s.x = this.#nearSeg(best, s.x) ?? s.x;
      s.squashV -= Math.min(6, impact / 150);
      if (flight?.thrown && impact > this.#p.floorBounceMinVy) {
        s.vy = -impact * (flung ? FLING_BOUNCE : this.#p.floorBounce);
        if (flung) s.vx *= FLING_KEEP;
        return;
      }
      s.vy = 0;
      s.stance = 'grounded';
      s.anchor = best.id;
      this.#anchorRect = spanOf(this.#page, best);
      this.#flight = null;
      this.#skid = flung ? this.#slide(best) : flight?.glide === true && flight.targetId === best.id && flight.restDx !== undefined ? this.#skidOver(best, best.rect.x + flight.restDx) : null;
      this.#fling = null;
      if (this.#skid === null) s.vx = 0;
      if (best.semantic !== 'edge') {
        if (this.#dropped) {
          this.#placedOn = best.id;
          this.#stayPut(snap, best, flung);
        }
        this.#dropped = false;
      }
      if (best.semantic !== 'edge' || !this.#floorIsTransit()) this.#waiting = false;
      this.#landedAt = this.#clock;
      const nav = this.#nav;
      if (nav?.kind === 'platform' && nav.anywhere === true && nav.id === best.id && segmentAt(best, s.x, 1) >= 0 && !this.#onPeer(best.id, s.y, s.x) && !this.#headUnder(s.x, s.y)) {
        this.#nav = null;
        this.#path = [];
      } else if (nav?.kind === 'platform') {
        // 受控跳跃落到预定台面就继续路径，否则（被挡、被滚走、刚被抛下）重新规划
        if (!(flight?.targetId === best.id && this.#path.length > 0)) {
          this.#path = [];
          // 没落在说好的那块上：算一次，落空几回就不去了，不在两块台面之间没完没了地跳
          if (flight?.targetId != null && flight.targetId !== best.id) nav.replans++;
          if (nav.replans > MAX_REPLANS || !this.#plan(snap)) this.#replan(snap);
        }
      }
      return;
    }
    if (snap.platforms.length === 0 && s.y >= vp.height) {
      // 快照里没有任何台面（页面尚未扫描完等异常）：落在视口底边的虚拟地面
      s.y = vp.height;
      s.vy = 0;
      s.vx = 0;
      s.stance = 'grounded';
      s.anchor = null;
      this.#flight = null;
      this.#fling = null;
    }
  }

  /**
   * 脚下这截站着会压字、半个身子在屏幕外：没有别的安排时就近挪到这块台面上宽敞的地方（这块上没有就留给大脑另找去处）。
   * 刚落下来的站稳了就挪；好好站着、旁边冒出了字或菜单的，先看过去一眼再走
   */
  #settle(snap: PageSnapshot, roomy: Platform): void {
    // 访客放在窗口底边上的，待够了自己会走（#floorPut）
    const put = this.#floorPut > 0 && roomy.semantic === 'edge';
    const x = this.#nav !== null || this.#roam || put || this.#put() || this.#scrolling() ? null : this.#settleTo(snap, roomy);
    if (x === null) {
      this.#unsettled = 0;
      return;
    }
    if (this.#unsettled === 0) this.#noticed = this.#inWay(roomy);
    this.#unsettled += FIXED_DT;
    const fresh = this.#clock - this.#landedAt < LANDED_SETTLE_SEC * 2;
    if (this.#unsettled < (fresh ? LANDED_SETTLE_SEC : NOTICE_SEC)) {
      if (!fresh) this.#stirring = this.#noticed;
      return;
    }
    this.#unsettled = 0;
    this.#nav = { kind: 'point', x, speed: this.#p.walkSpeedPx };
  }

  /** 挡着的是什么：身子压着最多的那行字，盖住脚下这一截的菜单；都不是就是身子伸出去的那条屏幕边 */
  #inWay(anchor: Platform): { readonly x: number; readonly y: number } {
    const s = this.#cur;
    const k = this.#heightPx * this.#scale;
    const [half, above] = [k * this.#paintBox.halfWidth, k * this.#paintBox.above];
    const lid = this.#lidOver(anchor, s.x)?.rect;
    let most = 0;
    let what: Rect2D | null = lid ?? null;
    for (const r of lid ? [] : this.#wordsNear(s.y)) {
      const over = Math.max(0, Math.min(r.x + r.width, s.x + half) - Math.max(r.x, s.x - half)) * Math.max(0, Math.min(r.y + r.height, s.y) - Math.max(r.y, s.y - above));
      if (over <= most) continue;
      most = over;
      what = r;
    }
    if (what === null) return { x: s.x + (s.x < (this.#page?.viewport.width ?? 0) / 2 ? half * 2 : -half * 2), y: s.y - above * 0.6 };
    return { x: what.x + what.width / 2, y: what.y + what.height / 2 };
  }

  /** 弹出来盖住这块台面 x 处的那样东西（菜单、浮窗、提示）：台面还在底下。套着这块台面的外框不算 */
  #lidOver(anchor: Platform, x: number): { readonly rect: Rect2D } | null {
    const page = this.#page;
    if (!page || anchor.semantic === 'edge') return null;
    const { rect: r } = anchor;
    const on = anchor.covered?.find((c) => x >= c.x0 - 1 && x <= c.x1 + 1);
    // 整个窗口都换成了别的：原来的卡片算没了，照那上面新的来
    if (on) return fills(on.by, page.viewport) ? null : { rect: on.by };
    const own = page.occluders.find((o) => o.id === anchor.id)?.zOrder;
    return page.occluders.find(({ id, rect: o, zOrder }) =>
      id !== anchor.id && o.x <= x && o.x + o.width >= x && o.y < r.y - 2 && o.y + o.height > r.y + 2 &&
      (own !== undefined ? zOrder > own : o.x > r.x + 1 || o.x + o.width < r.x + r.width - 1)) ?? null;
  }

  /**
   * 菜单、浮窗在脚下弹开：访客马上就要点它，不挡在选项前面。看一眼就让开：一两步的跑过去，远的一跳，这块台面上没地方就换一块。
   * 返回这一步是不是由它管
   */
  #duckLid(snap: PageSnapshot, vp: PetWorld['viewport'], anchor: Platform): boolean {
    const s = this.#cur;
    const free = this.#nav === null && !this.#roam && !this.#holding && !this.#put() && this.#peek === null && this.#floorIsTransit() && !this.#scrolling();
    // 感知也说这一截让它盖住了才算：卡片角上探出去的小按钮，本来就和卡片叠着一半
    const over = free && this.#rawSeg(anchor, s.x) === undefined ? this.#lidOver(anchor, s.x) : null;
    if (over === null) {
      this.#lidFor = 0;
      return false;
    }
    const lid = over.rect;
    s.vx = 0;
    this.#lidFor += FIXED_DT;
    if (this.#lidFor < LID_LOOK_SEC) {
      this.#stirring = { x: lid.x + lid.width / 2, y: lid.y + lid.height / 2 };
      return true;
    }
    this.#lidFor = 0;
    const spot = this.#settleTo(snap, anchor);
    const seg = spot === null ? null : anchor.walkableSegments[segmentAt(anchor, spot, 1)];
    // 整个身子都让到菜单外面去，不留半个肩膀压着选项
    const x = spot === null || !seg ? spot : spot < s.x ? Math.max(seg[0], Math.min(spot, lid.x - this.#hw())) : Math.min(seg[1], Math.max(spot, lid.x + lid.width + this.#hw()));
    const far = x === null ? Infinity : Math.abs(x - s.x);
    if (x !== null && far > this.#h() * LID_RUN && far < this.#h() * LID_LEAP) {
      const sol = solveJump(s.x, s.y, x, anchor.rect.y, this.#p.gravityPx * this.#scale, Math.max(this.#h() * 0.3, this.#arch(x)), Infinity);
      if (sol) {
        s.facing = sol.vx < 0 ? -1 : 1;
        this.#launch(sol.vx, sol.vy, anchor.id, false);
        if (this.#flight) this.#flight = { ...this.#flight, onlyTarget: true };
        return true;
      }
    }
    // 换一块台面：不跳到这个菜单自己的上沿、它里面的东西上去，它说收就收
    if (x === null || far >= this.#h() * LID_LEAP) return this.#moveAway({ ...snap, platforms: snap.platforms.filter(({ rect: q }) => q.x < lid.x - 1 || q.y < lid.y - 1 || q.x + q.width > lid.x + lid.width + 1 || q.y + q.height > lid.y + lid.height + 1) }, vp);
    this.#nav = { kind: 'point', x, speed: this.#p.runSpeedPx };
    return false;
  }

  /** 该挪到这块台面上的哪一点；不用挪、没处挪是 null */
  #settleTo(snap: PageSnapshot, roomy: Platform): number | null {
    const s = this.#cur;
    const id = roomy.id;
    const on = segmentAt(roomy, s.x, 1);
    const vw = snap.viewport.width;
    // 站处离屏幕边太近（落点、探头点贴着通栏台面的一头）也挪回来。把窗口侧边当墙爬的宠物，贴着墙脚站是常事
    // 访客亲手放在边上的，只要身子大半看得见就留在那儿
    const inset = this.#placedOn === id ? Math.min(this.#rim(), this.#hw()) : this.#rim();
    const offEdge = vw > inset * 2 && (s.x < inset - 0.5 || s.x > vw - inset + 0.5);
    if ((on >= 0 && !offEdge) || (on < 0 && this.#squeezedOn === id && this.#grazing(s.x, s.y))) return null;
    const seg = on >= 0 ? roomy.walkableSegments[on] : this.#nearestSeg(roomy, s.x);
    if (!seg) return null;
    const hw = this.#hw();
    const [lo, hi] = this.#onScreen(Math.min(seg[0] + hw * 0.5, (seg[0] + seg[1]) / 2), Math.max(seg[1] - hw * 0.5, (seg[0] + seg[1]) / 2), vw);
    // 那一截已经站着同伴、挤不进去：不一次次往它身上走（走到就被推回来，等于一直站在字前面），留给 #offWords 换地方
    const x = this.#clearOfPeers(id, s.y, clamp(s.x, lo, hi), lo, hi);
    const reach = this.#stopShortOfPeers(id, s.y, s.x, x);
    if (on < 0 && segmentAt(roomy, reach, 1) < 0) return null;
    // 同伴挡着、只腾出一丁点：等它让开了再一口气走过去，不坐着一点一点跟着平移
    if (reach !== x && Math.abs(reach - s.x) < hw * 0.5) return null;
    return Math.abs(x - s.x) > 0.5 ? x : null;
  }

  /**
   * 脚下压着字，这块台面上又没有一截不压字的（刚打开页面时先站上去，随后才认出上面那行字），或者有、却被同伴占着：
   * 待够 OFF_WORDS_SEC 就换个地方，
   * 哪儿都没有就从窗口底边离开，等滚到有地方再回来，不一直挡着字。只擦着一点边的（COVER_OK）、访客刚放在这儿的、
   * 访客点名要它站的（#crowd）留着；半个身子在屏幕外的也挪进来。动身以前先看一眼是什么挡着（stirring），同伴正动着就等它停下
   */
  #offWords(snap: PageSnapshot, vp: PetWorld['viewport'], anchor: Platform): boolean {
    const s = this.#cur;
    // 没压着字，但半个身子在屏幕外（放在了卡片旁边、屏幕边上露出来的那一小截线上）：近处有地方就挪过去，没有就留着
    const cut = this.#cutByEdge(snap.viewport.width, anchor.id);
    if (!this.#floorIsTransit() || (!cut && segmentAt(anchor, s.x, 1) >= 0) || this.#crowd !== null || this.#dropped || this.#peek !== null || this.#put() || this.#scrolling()) {
      this.#overWords = 0;
      return false;
    }
    if (this.#nav?.kind === 'platform') return false; // 正要离开这儿
    // 正往这块台面上空着的那截走着：让它走完，不走到一半掉头跳去别处。让同伴挡住了、走走停停的，多给一倍时间，接着算
    if (this.#nav !== null && Math.abs(s.vx) > 5) return false;
    const due = OFF_WORDS_SEC * (this.#nav ? 2 : 1);
    const early = this.#overWords < due - NOTICE_SEC;
    this.#overWords += FIXED_DT;
    if (early) {
      if (this.#overWords < due - NOTICE_SEC) return false;
      // 只擦着一点字：特意挤着站的、只碰着胳膊外侧的留着
      if (!cut && this.#grazing(s.x, s.y) && (this.#squeezedOn === anchor.id || this.#reachIn(s.x, s.y) <= BARELY_IN)) {
        this.#overWords = 0;
        return false;
      }
      this.#noticed = this.#inWay(anchor);
    }
    const stuck = this.#stuckAt?.id === anchor.id && Math.abs(this.#stuckAt.x - s.x) < 1;
    if (this.#overWords < due || (this.#peerMoving(vp) && this.#overWords < due + TAKE_TURNS_SEC)) {
      if (!stuck && this.#nav === null) this.#stirring = this.#noticed;
      return false;
    }
    this.#overWords = 0;
    // 挡住了一两个字母的（空着的那截被同伴占着）：别处有空地方才过去
    const barely = !cut && this.#grazing(s.x, s.y);
    const left = (cut && this.#hopInside(vp)) || this.#pastToClear(snap, anchor) || this.#moveAway(snap, vp, cut || barely || this.#placedOn === anchor.id);
    this.#stuckAt = left ? null : { id: anchor.id, x: s.x };
    return left;
  }

  /** 这块台面上就有不压字的地方，只是同伴站在路上：走过去，到它跟前从头顶越过去。不为了绕开它先跳下窗口底边、再跳回同一张卡片 */
  #pastToClear(snap: PageSnapshot, anchor: Platform): boolean {
    const s = this.#cur;
    const seg = segmentAt(anchor, s.x, 1) >= 0 ? undefined : this.#nearestSeg(anchor, s.x);
    if (!seg) return false;
    const mid = (seg[0] + seg[1]) / 2;
    const [lo, hi] = this.#onScreen(Math.min(seg[0] + this.#hw() * 0.5, mid), Math.max(seg[1] - this.#hw() * 0.5, mid), snap.viewport.width);
    const x = this.#clearOfPeers(anchor.id, s.y, clamp(s.x, lo, hi), lo, hi);
    if (this.#onPeer(anchor.id, s.y, x) || this.#stopShortOfPeers(anchor.id, s.y, s.x, x) === x) return false;
    // 它紧挨着台面的头、跳过去没地方落：不走过去停在它跟前，过一会儿又走一遍
    const on = this.#rawSeg(anchor, s.x);
    if (!on || !this.#canPassPeers(anchor, on, x)) return false;
    if (!this.#beginNav(anchor, 0.5, false, x, false, false)) return false;
    if (this.#nav?.kind === 'platform') this.#nav.anywhere = true;
    return true;
  }

  /** 看得见的同伴正走着、跳着 */
  #peerMoving(vp: PetWorld['viewport']): boolean {
    return this.#peers.some((p) => inView(p.x, p.y, vp.visible) && (p.stance === 'airborne' || p.stance === 'climbing' || Math.abs(this.#peerPace.get(p.slotId)?.v ?? 0) > 5));
  }

  /** 半个身子在屏幕外：跳到身边整个身子在画面里、最多只擦着一点字的地方 */
  #hopInside(vp: PetWorld['viewport']): boolean {
    const s = this.#cur;
    const spot = this.#squeezeSpot(vp, s);
    const sol = spot && solveJump(s.x, s.y, spot.x, spot.y, this.#p.gravityPx * this.#scale, Math.max(this.#h() * 0.3, this.#arch(spot.x)), Infinity);
    if (!spot || !sol) return false;
    this.#abandonRoute();
    s.facing = sol.vx < 0 ? -1 : 1;
    this.#launch(sol.vx, sol.vy, spot.id, false);
    if (this.#flight) this.#flight = { ...this.#flight, raw: true, onlyTarget: true };
    this.#squeezedOn = spot.id;
    return true;
  }

  /** 身子被屏幕左右边切掉一大块。访客亲手放在边上的，切掉将近一半才算 */
  #cutByEdge(viewportWidth: number, on: EntityId): boolean {
    const inset = this.#placedOn === on ? Math.min(this.#edgeInset() * 0.7, this.#hw() * 0.6) : this.#edgeInset() * 0.7;
    return viewportWidth > inset * 4 && (this.#cur.x < inset || this.#cur.x > viewportWidth - inset);
  }

  /** 同伴点名要来这块台面上演技能（还没到），x 那一截又容不下两只 */
  #wantedByPeer(anchor: Platform, x = this.#cur.x): boolean {
    const seg = anchor.walkableSegments[segmentAt(anchor, x, 1)];
    const room = seg ? seg[1] - seg[0] : 0;
    return this.#peers.some((p) => p.holding === anchor.id && p.anchorPlatformId !== anchor.id && room < this.#gapTo(p) + this.#hw() * 2);
  }

  /**
   * 和同伴叠在一起、脚下这截台面又窄得让不开（#repel 推不动了）：过一会儿其中一只换个地方，别处也没有就先离开画面，
   * 不两只一直画在同一处。各等各的时间，先等够的那只走，另一只就不用动了。同伴要来演访客点名的技能的，早早让开
   */
  #makeRoom(snap: PageSnapshot, vp: PetWorld['viewport'], anchor: Platform): boolean {
    const s = this.#cur;
    const free = this.#floorIsTransit() && this.#crowd === null && !this.#holding && !this.#put() && !this.#dropped && this.#peek === null && !this.#scrolling();
    const wanted = free && this.#wantedByPeer(anchor);
    const stacked =
      wanted ||
      (free && this.#peers.some((p) => (p.stance === 'grounded' || p.stance === 'sleeping') && this.#crowds(p, anchor.id, s.y) && Math.abs(p.x - s.x) < this.#gapTo(p) * STACKED_RATIO));
    if (!stacked) {
      this.#stacked = 0;
      return false;
    }
    if (this.#stacked === 0) this.#patience = STACKED_SEC * (1 + this.#random());
    this.#stacked += FIXED_DT;
    if (this.#stacked < (wanted ? YIELD_SEC : this.#patience)) {
      const near = wanted || this.#stacked < this.#patience - NOTICE_SEC ? undefined : this.#peers.find((p) => this.#crowds(p, anchor.id, s.y) && Math.abs(p.x - s.x) < this.#gapTo(p) * STACKED_RATIO);
      if (near) this.#stirring = { x: near.x, y: near.y - this.#h() * 0.6 };
      return false;
    }
    this.#stacked = 0;
    // 脚下这截还有让得开的地方：走两步过去就好，不用跳去别处
    const seg = wanted || this.#squeezedOn === anchor.id ? undefined : anchor.walkableSegments[segmentAt(anchor, s.x, 1)];
    if (seg) {
      const inset = Math.min(this.#hw(), (seg[1] - seg[0]) / 2);
      // 只算画面里的那截：卡片伸到窗口外面去的，往外走一步也走不成，等于没让
      const [lo, hi] = this.#onScreen(seg[0] + inset, seg[1] - inset, snap.viewport.width);
      const x = this.#clearOfPeers(anchor.id, s.y, clamp(s.x, lo, hi), lo, hi);
      if (Math.abs(x - s.x) > 2 && !this.#onPeer(anchor.id, s.y, x)) return this.moveToPoint(x);
    }
    this.#crowdedOut = true;
    return this.#moveAway(snap, vp);
  }

  /** 离开脚下这块台面：走、跳到近处宽敞的地方，或窗口下沿不压字的地方；都没有就离开画面（stay：就留着），由看门狗等有地方了再回来 */
  #moveAway(snap: PageSnapshot, vp: PetWorld['viewport'], stay = false): boolean {
    const s = this.#cur;
    if (this.#walkBackIn(snap, vp, false)) return true;
    const floor = this.#floorUnder(snap, vp);
    // 站得老高、近处就是屏幕边：从那边走，不从半空掉过一整屏的字
    const vis = vp.visible;
    const high = floor !== null && floor.rect.y - s.y > FLOOR_JUMP_MAX * this.#h() && Math.min(s.x - vis.x, vis.x + vis.width - s.x) < SIDE_EXIT_REACH * this.#h() && !stay;
    const spot = floor && (floor.id !== s.anchor || segmentAt(floor, s.x, 1) < 0) ? this.#floorPick(floor, vis) : null;
    const sol = floor && spot ? solveJump(s.x, s.y, spot.x, floor.rect.y, this.#p.gravityPx * this.#scale, Math.max(this.#h() * 0.5, this.#arch(spot.x)), Infinity) : null;
    if (stay && !sol) return false;
    this.#abandonRoute();
    // 反正要一路跳到窗口底边了：路上有接得住的卡片就落在它上面，不从它前面穿过去、踩一下底边再跳回来
    if (floor && sol && this.#walkBackIn(snap, vp, false, floor.rect.y - s.y)) return true;
    if (floor && sol && !high) {
      s.facing = sol.vx < 0 ? -1 : 1;
      this.#launch(sol.vx, sol.vy, floor.id, false);
      if (this.#flight) this.#flight = { ...this.#flight, onlyTarget: true };
      return true;
    }
    this.#hopOut(snap, vp);
    return true;
  }

  /**
   * 站在内容上、画面里没处可去：朝近的那条屏幕边跳出去。不从脚下那条线中间漏下去、穿过下面的字，那看着像掉出了页面。
   * 屏幕边太远的往上蹦一下再落下去；站在窗口下沿上的就从下沿缩回去
   */
  #hopOut(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const vis = vp.visible;
    const onFloor = findPlatform(snap, s.anchor)?.semantic === 'edge';
    if (!onFloor && this.#leaveByTop(vp)) return;
    this.#sinkOut();
    if (onFloor) return;
    const h = this.#h();
    const half = this.#heightPx * this.#scale * this.#paintBox.halfWidth + 4;
    const left = s.x - vis.x <= vis.x + vis.width - s.x;
    const x = left ? vis.x - half : vis.x + vis.width + half;
    const near = Math.abs(x - s.x) <= h * SIDE_EXIT_REACH;
    const sol = solveJump(s.x, s.y, near ? x : s.x, s.y, this.#p.gravityPx * this.#scale, h * 0.6, Infinity);
    if (!sol) return;
    s.vx = sol.vx;
    s.vy = sol.vy;
    if (near) s.facing = left ? -1 : 1;
    this.#flight = { targetId: null, thrown: false, landBelowY: Infinity, leaving: true };
  }

  /**
   * 离顶边、页头不到一个身子高：往上一蹦，藏到顶上去（上半身本来就看不见了），等着再回来。
   * 不从那儿往下掉过一整屏，也不露着两条腿凭空没了。返回蹦了没有
   */
  #leaveByTop(vp: PetWorld['viewport']): boolean {
    const s = this.#cur;
    const top = Math.max(vp.visible.y, this.#frontBottom(s.x) ?? -Infinity);
    if (s.stance !== 'grounded' || s.y < top || s.y - top > this.#h()) return false;
    this.#sinkOut();
    s.vy = -Math.sqrt(2 * this.#p.gravityPx * this.#scale * (s.y - top + HEAD_CUT_PX));
    this.#flight = { targetId: null, thrown: false, landBelowY: Infinity, leaving: true, upTo: top };
    return true;
  }

  /** 站在 (x, y) 时身子和窗口底部的条叠在一起：沉在总在最前的条后面（手机标签栏、一行高的 Cookie 条、浮在底边的提示），或挡在应用外壳的标签栏前面 */
  #behindBar(x: number, y: number): boolean {
    const v = this.#vis;
    if (!v || !this.#page) return false;
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    const half = this.#heightPx * this.#scale * this.#paintBox.halfWidth;
    return bottomBars(this.#page).some(
      (r) => r.y > v.y + v.height / 2 && r.y < y - HEAD_CUT_PX && r.y + r.height > y - above + HEAD_CUT_PX && r.x < x + half && r.x + r.width > x - half,
    );
  }

  /** 站在 (x, y) 身子压住多少字（占身子的比例）。整个挡住一小块（一个标签、一个图标按钮）、自己沉在底部的条后面算全压住 */
  #coverAt(x: number, y: number, near?: ReadonlyArray<Rect2D>): number {
    if (this.#behindBar(x, y)) return 1;
    return this.#wordCover(x, y, near ?? this.#wordsNear(y));
  }

  /** 这些字被站（躺）在 (x, y) 的身子压住多少（占身子的比例） */
  #wordCover(x: number, y: number, near: ReadonlyArray<Rect2D>): number {
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    const half = this.#heightPx * this.#scale * this.#paintBox.halfWidth;
    let sum = 0;
    for (const r of near) {
      const over = Math.max(0, Math.min(r.x + r.width, x + half) - Math.max(r.x, x - half)) * Math.max(0, Math.min(r.y + r.height, y) - Math.max(r.y, y - above));
      if (over > r.width * r.height * HIDDEN_WORD) return 1;
      sum += over;
    }
    return sum / (above * half * 2);
  }

  /** 站在 (x, y) 时，字从旁边伸进身子多深（占半个身宽；1 = 伸到了正中） */
  #reachIn(x: number, y: number, near?: ReadonlyArray<Rect2D>): number {
    const half = this.#heightPx * this.#scale * this.#paintBox.halfWidth;
    let deep = 0;
    for (const r of near ?? this.#wordsNear(y)) deep = Math.max(deep, half - Math.max(0, r.x - x, x - (r.x + r.width)));
    return deep / half;
  }

  /** 从 (x, y) 往旁边挪一点（半个身子以内），挪到两边的字伸进来最浅的地方；没字伸进来就不动 */
  #centredIn(x: number, y: number, near: ReadonlyArray<Rect2D>, lo: number, hi: number): number {
    const step = this.#hw() * 0.1;
    let best = x;
    let deep = this.#reachIn(x, y, near);
    for (let i = -8; i <= 8 && deep > 0; i++) {
      const at = x + i * step;
      if (at < lo || at > hi || !this.#grazing(at, y, near)) continue;
      const d = this.#reachIn(at, y, near);
      if (d >= deep) continue;
      best = at;
      deep = d;
    }
    return best;
  }

  /** 站在 (x, y) 只擦着一点字，不算挡住 */
  #grazing(x: number, y: number, near?: ReadonlyArray<Rect2D>): boolean {
    const cover = this.#coverAt(x, y, near);
    return cover <= COVER_OK || (cover <= COVER_GAP && this.#reachIn(x, y, near) <= ARMS_ONLY);
  }

  /** 站在高度 y 时身子够得着的那些字 */
  #wordsNear(y: number): Rect2D[] {
    const page = this.#page;
    if (!page) return [];
    if (this.#words?.of !== page.platforms) this.#words = { of: page.platforms, rects: wordRects(page) };
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    return this.#words.rects.filter((r) => r.y < y && r.y + r.height > y - above);
  }

  // ───────────── 被用力扔出去 ─────────────

  /** 整个身子飞出了窗口左右边、底边：不再飞了，在外面缓一会儿 */
  #flungOut(vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const fling = this.#fling;
    const vis = vp.visible;
    this.#offscreen = 0;
    // 翻着跟头的身子，哪个方向都按最长的那一头算
    const body = this.#heightPx * this.#scale * this.#paintBox.above;
    const edge = s.x + body < vis.x ? 'left' : s.x - body > vis.x + vis.width ? 'right' : s.y - body > vis.y + vis.height ? 'bottom' : null;
    if (!fling || edge === null) return;
    // 接连被扔的一次比一次待得久；没扔它、自己掉出去的不算
    if (fling.thrown) this.#flungAt = [...this.#flungAt.filter((t) => this.#clock - t < FLING_AGAIN_SEC), this.#clock];
    const [min, max] = fling.thrown ? FLING_AWAY_SEC : FELL_AWAY_SEC;
    const more = fling.thrown ? (this.#flungAt.length - 1) * FLING_MORE_SEC : 0;
    this.#fling = { ...fling, phase: 'out', t: 0, edge, away: Math.min(FLING_AWAY_MAX_SEC, min + this.#random() * (max - min) + more) };
    this.#dropped = false;
    this.#offscreen = FIXED_DT;
    this.#park(s.x, vis);
  }

  /** 从画面里掉到了窗口底边：接着往下掉出去，过一会儿从底边回来。底边没有能探头、跳得上来的地方返回 false */
  #fallOut(snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    if (this.#waiting || this.#flingBack('bottom', false, snap, vp) === null) return false;
    this.#fling = { phase: 'flying', thrown: false, t: 0, edge: 'bottom', away: 0, entry: null, shown: 0, ducks: 0 };
    return true;
  }

  /** 停在窗口外面看不见的地方等着 */
  #park(x: number, vis: PetWorld['viewport']['visible']): void {
    const s = this.#cur;
    this.#waitOffscreen(vis);
    this.#waiting = false;
    s.x = x;
    s.tilt = 0;
    s.tiltV = 0;
    this.#prev = { ...s };
    if (this.#flight) this.#flight = { ...this.#flight, still: true };
  }

  /** 刚才这一阵里被带回画面几回了 */
  #returnedLately(): number {
    return this.#returns.filter((t) => this.#clock - t < RETURNED_LATELY_SEC).length;
  }

  /** 飞出去以后：在外面缓着、探头看、跳回来。返回这一步是不是由它管 */
  #flingStep(fling: Fling, snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    if (fling.phase === 'flying') return false;
    if (fling.phase === 'back') {
      if (this.#cur.stance !== 'airborne') this.#fling = null;
      return false;
    }
    fling.t += FIXED_DT;
    this.#offscreen += FIXED_DT;
    // 访客点名要它去哪儿、要它演什么：不躲了，正探着头的直接跳进来，别的照平常那样马上从画外回来
    if (this.#nav?.kind === 'platform') {
      if (fling.phase === 'peeking' && fling.shown > 0.5 && this.#flingIn(fling, snap)) return true;
      this.#park(this.#cur.x, vp.visible);
      this.#fling = null;
      return false;
    }
    if (fling.phase === 'out') this.#flingWait(fling, snap, vp);
    else this.#flingPeek(fling, snap, vp);
    return true;
  }

  /** 在窗口外面缓够了，页面也没在滚：挑好从哪儿回来，过去探头 */
  #flingWait(fling: Fling, snap: PageSnapshot, vp: PetWorld['viewport']): void {
    // 窗口这会儿变大了（转了屏、收起了地址栏）：跟着挪到新的窗口外面，不停在画面里
    this.#park(this.#cur.x, vp.visible);
    if (fling.t < fling.away || this.#scrolling() || this.#awaitLanding(vp.visible)) return;
    fling.entry = this.#flingBack(fling.edge, byVisitor(fling), snap, vp);
    // 出去的那条边、底边都没有跳得到的地方：照平常从画外回来那样找。访客扔出去的绝不能弄丢（#dropped）
    if (fling.entry === null) {
      this.#dropped = byVisitor(fling);
      this.#fling = null;
      return;
    }
    fling.phase = 'peeking';
    fling.t = 0;
    fling.shown = 0;
    fling.at = undefined;
  }

  /** 从窗口边探出头来，看一会儿再跳进来；访客的手就在旁边动，缩回去过一会儿再看 */
  #flingPeek(fling: Fling, snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const vis = vp.visible;
    const entry = fling.entry;
    const to = entry && findPlatform(entry.raw === true ? this.#page : snap, entry.id);
    const pointer = snap.signals.pointer;
    const back = (): void => {
      fling.phase = 'out';
      fling.t = fling.away - FLING_WAIT_AGAIN_SEC;
      this.#park(s.x, vis);
    };
    const next = entry && to && standable(to) ? { x: to.rect.x + entry.dx, y: to.rect.y } : null;
    fling.at ??= next ?? undefined;
    if (!entry || !fling.at || this.#scrolling()) { back(); return; }
    // 对着的那块没了、忽然去了别处：先缩回去，另挑地方再探头，不带着脑袋沿窗口边一下滑过去
    if (next === null || Math.abs(entry.edge === 'bottom' ? next.x - fling.at.x : next.y - fling.at.y) > this.#h() / 2) fling.t = -Infinity;
    else if (fling.t !== -Infinity) fling.at = next;
    const wary = fling.shown > 0.6 && fling.ducks < FLING_DUCKS && pointer.insideViewport && pointer.speed > FLING_WARY_PX_PER_SEC && Math.hypot(pointer.x - s.x, pointer.y - (s.y - this.#h() * 0.5)) < this.#h() * FLING_WARY;
    if (wary) {
      fling.ducks++;
      fling.t = -Infinity;
    }
    const ducking = fling.t === -Infinity;
    fling.shown = clamp(fling.shown + FIXED_DT / (ducking ? -FLING_DUCK_SEC : FLING_LEAN_SEC), 0, 1);
    if (ducking && fling.shown === 0) { back(); return; }
    const px = this.#heightPx * this.#scale;
    const half = Math.max(this.#hw(), px * this.#paintBox.halfWidth);
    const out = (1 - fling.shown) ** 3;
    const inward = entry.edge === 'left' ? 1 : -1;
    if (entry.edge === 'bottom') {
      const above = px * this.#paintBox.above;
      const show = px * Math.max(this.#peekOver?.show ?? 0, this.#paintBox.above - 1 + FLING_FOOT_SHOW);
      s.x = fling.at.x;
      s.y = vis.y + vis.height + above - show * (1 - out) + 2 * out;
      s.facing = pointer.insideViewport && pointer.x < s.x ? -1 : 1;
    } else {
      const edgeX = entry.edge === 'left' ? vis.x : vis.x + vis.width;
      s.x = edgeX + inward * half * (FLING_SIDE_SHOW * (1 - out) - 1.2 * out);
      s.y = fling.at.y;
      s.facing = inward;
    }
    this.#prev = { ...s };
    if (ducking || fling.t < FLING_LEAN_SEC + (fling.thrown ? FLING_LOOK_SEC : FELL_LOOK_SEC)) return;
    if (!this.#flingIn(fling, snap)) back();
  }

  /** 从窗口边跳进来，落在挑好的地方；那儿没了、被同伴占了、跳不到的返回 false */
  #flingIn(fling: Fling, snap: PageSnapshot): boolean {
    const s = this.#cur;
    const { entry } = fling;
    const to = entry && findPlatform(entry.raw === true ? this.#page : snap, entry.id);
    if (!entry || !to || !standable(to)) return false;
    const landX = to.rect.x + entry.dx;
    const dist = Math.abs(landX - s.x);
    const sol = this.#onPeer(to.id, to.rect.y, landX) ? null : solveJump(s.x, s.y, landX, to.rect.y, this.#p.gravityPx * this.#scale, Math.max(this.#h() * 0.3, dist * LEAP_ARC), Infinity);
    if (!sol) return false;
    if (Math.abs(sol.vx) > 1) s.facing = sol.vx < 0 ? -1 : 1;
    this.#launch(sol.vx, sol.vy, to.id, false);
    if (entry.raw === true) {
      if (this.#flight) this.#flight = { ...this.#flight, raw: true, onlyTarget: true };
      this.#dropped = byVisitor(fling); // 是访客扔的：满屏都是字时就留在这儿，不又自己跳出画去
      // 站稳了、气也撒了，再看一眼挪开。访客点名要它去别处的，放行的是那一处
      if (this.#nav === null) this.#crowd = { id: to.id, left: PUT_BESIDE_SEC[0] + this.#random() * PUT_BESIDE_SEC[1] };
    }
    fling.phase = 'back';
    fling.t = 0;
    return true;
  }

  /**
   * 从哪儿回来：先挑不压字的；那样得换一条边、或者离出去的地方老远（标题铺满了这一片），就在近处照原样的台面挑。
   * 从屏幕这头出去、那头冒出来，看着像换了一只；在字上面站一小会儿不要紧。
   * 没人扔它、自己掉出去的，到处都压着字就不回这儿来：站一会儿又得自己走掉
   */
  #flingBack(edge: Fling['edge'], thrown: boolean, snap: PageSnapshot, vp: PetWorld['viewport']): Fling['entry'] {
    const page = this.#page;
    const off = (e: Fling['entry'], of: PageSnapshot): number => {
      const p = e && findPlatform(of, e.id);
      if (!e || !p) return Infinity;
      return (e.edge === 'bottom' ? Math.abs(p.rect.x + e.dx - this.#cur.x) : 0) + (e.edge === edge ? 0 : FLING_OTHER_EDGE);
    };
    const clear = this.#flingEntry(edge, snap, vp);
    const far = off(clear, snap);
    if (page === null || !this.#floorIsTransit() || (clear === null && !thrown) || far <= FLING_NEAR * this.#h()) return clear;
    const near = this.#flingEntry(edge, page, vp);
    return near !== null && off(near, page) < far - this.#h() ? { ...near, raw: true } : clear;
  }

  /** 站在这儿头会伸到总在最前的页头后面，或者身子挡着留白区、输入框：自己挑地方时不去（照原样台面挑的，这些没替它裁掉） */
  #offLimits(x: number, y: number): boolean {
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    const half = this.#heightPx * this.#scale * this.#paintBox.halfWidth;
    return this.#headUnder(x, y) || this.#keepClear().some((r) => r.x < x + half && r.x + r.width > x - half && r.y < y && r.y + r.height > y - above);
  }

  /** 站在这条线上，身子横跨着外面那个框的上沿（窗口标题栏的底线、卡片里头一行的分隔线）：看着像半截插在框里，框的上沿就在头顶不远 */
  #straddles(on: Platform, x: number): boolean {
    const y = on.rect.y;
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    return (this.#page?.platforms ?? []).some((q) => q.id !== on.id && q.rect.y < y - 2 && q.rect.y > y - above && q.rect.y + q.rect.height > y + 1 && x > q.rect.x && x < q.rect.x + q.rect.width && hasLedge(q));
  }

  /** 从 edge 那条边回来落在哪儿：离那条边、离出去时的高度近的先挑；那条边够不着的改从底边上来 */
  #flingEntry(edge: Fling['edge'], snap: PageSnapshot, vp: PetWorld['viewport']): Fling['entry'] {
    const vis = vp.visible;
    const hw = this.#hw();
    const h = this.#h();
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    const lo = vis.x + Math.max(hw, this.#edgeInset());
    const hi = vis.x + vis.width - Math.max(hw, this.#edgeInset());
    let best: { readonly entry: NonNullable<Fling['entry']>; readonly cost: number } | null = null;
    for (const surf of surfacesOf(snap)) {
      if (surf.platform.semantic === 'edge' || surf.y - above < vis.y || surf.y > vis.y + vis.height - VISIBLE_FEET_PX) continue;
      const a = Math.max(surf.x0, lo);
      const b = Math.min(surf.x1, hi);
      if (b < a) continue;
      const inset = Math.min(hw, (b - a) / 2);
      if (edge === 'bottom') {
        const from = this.#belowEntry(surf, a, b, vis);
        const cost = from ? from.cost + (this.#straddles(surf.platform, from.x) ? h * 4 : 0) : Infinity;
        if (from && !this.#offLimits(from.x, surf.y) && (!best || cost < best.cost)) best = { entry: { edge, id: surf.platform.id, dx: from.x - surf.platform.rect.x }, cost };
        continue;
      }
      const edgeX = edge === 'left' ? vis.x : vis.x + vis.width;
      const x = this.#clearOfPeers(surf.platform.id, surf.y, edge === 'left' ? a + inset : b - inset, a + inset, b - inset);
      const dist = Math.abs(x - edgeX);
      const rise = Math.max(h * 0.3, dist * LEAP_ARC);
      if (dist > FLING_ENTRY_REACH * h || surf.y - rise - above < vis.y || this.#onPeer(surf.platform.id, surf.y, x) || this.#offLimits(x, surf.y)) continue;
      const band = { x: Math.min(edgeX, x) - hw, y: surf.y - rise - above, width: dist + hw * 2, height: rise + above - 1 };
      const cost = dist + (this.#crowded(band, surf.platform.id) ? h * 4 : 0) + (this.#peerTaken(surf.platform.id, surf.y, x) ? PEER_TAKEN_COST : 0) + (this.#straddles(surf.platform, x) ? h * 4 : 0) + (vis.y + vis.height - surf.y) * 0.2;
      if (!best || cost < best.cost) best = { entry: { edge, id: surf.platform.id, dx: x - surf.platform.rect.x }, cost };
    }
    return best?.entry ?? (edge === 'bottom' ? null : this.#flingEntry('bottom', snap, vp));
  }

  #walls(vp: PetWorld['viewport']): void {
    // 侧壁只约束视口内的身体；已经飞出视口的交给离屏回归
    const s = this.#cur;
    const half = this.#hw();
    const bounce = this.#p.wallBounce;
    if (s.x - half < 0 && s.x > -half && s.vx < 0) {
      s.x = half;
      s.vx = -s.vx * bounce;
    } else if (s.x + half > vp.width && s.x < vp.width + half && s.vx > 0) {
      s.x = vp.width - half;
      s.vx = -s.vx * bounce;
    }
  }

  // ───────────── 拖拽与弹簧 ─────────────

  #dragStep(): void {
    const s = this.#cur;
    const t = this.#dragTarget;
    if (!t) return;
    this.#heldAt += (1 - this.#heldAt) * HOLD_SMOOTH;
    const h = this.#h();
    const { up, side } = this.#holdAt(this.#scale);
    const x = t.x - side * this.#heldAt * s.facing * h;
    // 拎到窗口底边跟前：脚碰到底边就不再往下，手往身子正中滑，不把整个身子拎出画去
    const mid = t.y + Math.min(HOLD_MID, up) * h;
    const hang = HOLD_MID + (up - HOLD_MID) * this.#heldAt;
    const y = Math.max(mid, Math.min(t.y + hang * h, this.#vis ? this.#vis.y + this.#vis.height : Infinity));
    const nx = s.x + (x - s.x) * DRAG_FOLLOW;
    const ny = s.y + (y - s.y) * DRAG_FOLLOW;
    const vx = (nx - s.x) / FIXED_DT;
    // 指针采样是阶跃的：先把拖拽速度低通（τ = 0.1s），再取加速度驱动钟摆
    const smoothed = this.#dragVx + (vx - this.#dragVx) * DRAG_SMOOTH;
    const ax = (smoothed - this.#dragVx) / FIXED_DT;
    this.#dragVx = smoothed;
    s.vx = vx;
    s.vy = (ny - s.y) / FIXED_DT;
    s.x = nx;
    s.y = ny;
    // 钟摆：手向右加速，身体向后荡（蓝图 8.3 dragSwingGain，钳制 ±0.66 rad）
    const target = clamp(ax * this.#p.dragSwingGain, -this.#p.dragSwingMaxRad, this.#p.dragSwingMaxRad);
    s.tiltV += (SWING_K * (target - s.tilt) - SWING_C * s.tiltV) * FIXED_DT;
  }

  /** 站在这块台面上 x 附近，有没有不压字的一截（把视口边当路的宠物不讲究这个） */
  #roomNear(snap: PageSnapshot, p: Platform, x: number): boolean {
    const reach = this.#h() * DROP_SETTLE_REACH;
    return !this.#floorIsTransit() || (findPlatform(snap, p.id)?.walkableSegments ?? []).some(([a, b]) => b > a && a - x < reach && x - b < reach);
  }

  /**
   * 刚放下那一刻画面里一处不压字的都没有，会先照原样用整页台面（#roomy）；落了地就不算了，它会马上跳走。
   * 半个身子在屏幕外的不算：本来就要挪进来
   */
  #leavesAtOnce(p: Platform, x: number): boolean {
    const [page, vp] = [this.#page, this.#vp];
    if (!page || !vp || x < vp.visible.x + this.#hw() || x > vp.visible.x + vp.visible.width - this.#hw()) return false;
    return !this.#roomNear(this.#roomy(page, vp, false), p, x);
  }

  /**
   * 访客能不能把它放在这块上：不压字的，或者是有上沿的东西（卡片、图片、按钮），身子盖着上面的字也行（访客说了算）。
   * 顶上露不出头的不行；套在卡片里、紧挨着卡片上沿的那张图不单算一张，还是放在卡片上（按钮、输入框是单另的一样）
   */
  #canPut(snap: PageSnapshot, p: Platform, x: number): boolean {
    const r = p.rect;
    // 画面里一处宽敞的都没有时 snap 就是原样的整页：头伸没伸出去还得另看
    if (this.#roomNear(snap, p, x)) return !this.#faceUnder(x, r.y);
    const near = p.semantic === 'control' ? AIM_INSIDE_CONTROL_PX : AIM_INSIDE_PX;
    const inside = ({ rect: q }: Platform): boolean => q.y < r.y - 2 && q.y >= r.y - near && q.y + q.height >= r.y + r.height - 1 && q.x <= r.x + 1 && q.x + q.width >= r.x + r.width - 1;
    // 细细一道线（分隔线、列表一行行之间的线）看得见上沿，脚放到了它跟前也算
    const line = p.rect.height <= HAIRLINE_PX && Math.abs(r.y - this.#cur.y) <= this.#h() * AIM_FEET;
    return (hasLedge(p) || line || this.#isLedge(p.id)) && !this.#faceUnder(x, r.y) && !(this.#page?.platforms ?? []).some((q) => isBox(q) && inside(q));
  }

  /**
   * 轻轻放下只有一条规矩：放到访客对着的那张卡片上。身子垂在手底下，脚常常已经过了它的上沿，就蹬一下跳上去。
   * 1. 脚边几像素就有一条上沿：就是它，不管手捏在哪儿（手没怎么挪的，还是拎起来的那张）；
   * 2. 不然是身子正挡着的那张：几条上沿里挑离手最近的，盖着上面那张的字也算，站一阵（#crowd）再自己挪；
   * 3. 都没有、扔出去的、手远远伸到了上沿下面的：照原样往下落（#safeLanding）。
   * anyhow：别处都没有好地方，一行字上、露不出头的地方也上去
   */
  #hopOntoAimed(snap: PageSnapshot, anyhow = false): boolean {
    const s = this.#cur;
    const h = this.#h();
    const hand = this.#hand;
    const vis = this.#vis;
    if (!hand || !vis || Math.hypot(s.vx, s.vy) > DROP_THROWN_SPEED * this.#scale) return false;
    const tol = this.#hw() * 0.5;
    const lowest = Math.max(Math.min(s.y, vis.y + vis.height - 1) - 0.001, Math.min(s.y + h * AIM_FEET, vis.y + vis.height - VISIBLE_FEET_PX));
    const near = (this.#page?.platforms ?? []).filter((p) => p.semantic !== 'edge' && p.rect.y <= lowest && p.rect.y >= hand.y - Math.max(h * AIM_BELOW, AIM_BELOW_PX) && standable(p) && segmentAt(p, s.x, tol) >= 0);
    const own = near.find((p) => p.id === this.#lifted?.id && p.rect.y < s.y && p.rect.y >= hand.y - h * AIM_SLIP);
    // 怎么都行，也不为此蹿到窗口顶上去：贴着顶边的页头自己的上沿，站上去头都在窗口外面
    const fits = near.filter((p) => (anyhow ? p.rect.y >= s.y - h * AIM_FEET || !this.#headUnder(s.x, p.rect.y) : this.#canPut(snap, p, s.x)));
    const nearest = (y: number): Platform | undefined => [...fits].sort((a, b) => Math.abs(a.rect.y - y) - Math.abs(b.rect.y - y))[0];
    const atFeet = nearest(s.y);
    const atHand = nearest(hand.y);
    const off = atFeet ? Math.abs(atFeet.rect.y - s.y) : Infinity;
    // 横着挪出去一个身子还多、脚又正贴着另一条：是特意挪过去的
    const still = own && this.#lifted !== null && hand.y - this.#lifted.y <= h * AIM_SLIP && (off > h * AIM_FEET || Math.abs(s.x - this.#lifted.x) <= h);
    // 手已经在那条上沿下面、脚离另一条更近：不往回窜
    const aimed = still ? own : off <= h * AIM_FEET || (!own && atHand && off < hand.y - atHand.rect.y) ? atFeet : own ?? atHand;
    if (aimed === undefined || (off > h * AIM_FEET && vis.y + vis.height - s.y <= h * AIM_FEET)) return this.#putOnFloor();
    return this.#putOn(snap, aimed, s.x);
  }

  /**
   * 对着的那儿站上去脸会藏在页头后面，身边又没有宽敞的地方：跳到近旁看得见脸的一样东西上，压着字也先站着，
   * 不从访客手里一路掉出窗口。明明放在一块面板上、那块自己却没有能站的上沿，底下又什么都没有的，远一些的也去
   */
  #hopBeside(snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    const s = this.#cur;
    const h = this.#h();
    const vis = vp.visible;
    const hand = this.#hand;
    const below = surfaceBelow(this.#page, s.x, s.y);
    const onPanel = hand !== null && (this.#page?.platforms ?? []).some((p) => isBox(p) && s.x >= p.rect.x && s.x <= p.rect.x + p.rect.width && hand.y >= p.rect.y && hand.y <= p.rect.y + p.rect.height);
    const empty = onPanel && (below === null || below.semantic === 'edge' || below.rect.y > vis.y + vis.height - VISIBLE_FEET_PX) && Math.hypot(s.vx, s.vy) <= DROP_THROWN_SPEED * this.#scale;
    const [reach, rise] = empty ? [h * LEAP_MAX_DX, h * LEAP_MAX_RISE] : [h * DROP_REDIRECT_REACH, h * DROP_REDIRECT_RISE];
    const rim = Math.max(this.#hw(), this.#edgeInset());
    let best: { readonly p: Platform; readonly x: number; readonly cost: number } | null = null;
    for (const p of this.#page?.platforms ?? []) {
      const seg = p.semantic === 'edge' || !standable(p) || p.rect.y > vis.y + vis.height - VISIBLE_FEET_PX ? null : this.#nearestSeg(p, s.x);
      if (!seg) continue;
      const inset = Math.min(this.#hw(), (seg[1] - seg[0]) / 2);
      const x = clamp(s.x, Math.max(seg[0] + inset, vis.x + rim), Math.min(seg[1] - inset, vis.x + vis.width - rim));
      const cost = Math.abs(x - s.x) + Math.abs(p.rect.y - s.y);
      if (x < seg[0] || x > seg[1] || Math.abs(x - s.x) > reach || Math.abs(p.rect.y - s.y) > rise || (best && best.cost <= cost) || !this.#canPut(snap, p, x)) continue;
      best = { p, x, cost };
    }
    if (best === null || !this.#putOn(snap, best.p, best.x)) return false;
    // 越过路上别的（页头的上沿）直接过去，不半路落在窗口顶上
    if (this.#flight) this.#flight = { ...this.#flight, onlyTarget: true };
    return true;
  }

  /** 从下面 depth 处蹦上来、刚好站得住要多快：一步步算下来，实际会比算式矮半步，多给一步，不差一线又掉下去 */
  #upTo(depth: number): number {
    const g = this.#p.gravityPx * this.#scale;
    const rise = Math.max(0, depth) + 2;
    return Math.sqrt(2 * g * (rise + Math.sqrt(2 * g * rise) * FIXED_DT));
  }

  /** 脚边就是窗口底边：访客就是要它站在那儿的，站一阵再自己跳回内容上。不在脚边返回 false */
  #putOnFloor(): boolean {
    const s = this.#cur;
    const vis = this.#vis;
    if (!vis || !this.#floorIsTransit() || vis.y + vis.height - s.y > this.#h() * AIM_FEET) return false;
    const floor = this.#page?.platforms.find((p) => p.semantic === 'edge' && Math.abs(p.rect.y - (vis.y + vis.height)) < 1);
    if (!floor) return false;
    this.#launch(0, -this.#upTo(s.y - floor.rect.y), floor.id, false);
    if (this.#flight) this.#flight = { ...this.#flight, raw: true, onlyTarget: true };
    this.#floorPut = FLOOR_PUT_SEC[0] + this.#random() * (FLOOR_PUT_SEC[1] - FLOOR_PUT_SEC[0]);
    return true;
  }

  /**
   * 访客放下的落稳了，身子却压着字：是访客要它站的，先待着。近处就有空地的待一小会儿（落地的反应演完），看一眼再挪；
   * 没有的待久一些。不刚一落地就走开
   */
  #stayPut(snap: PageSnapshot, p: Platform, flung: boolean): void {
    const { x } = this.#cur;
    const leaves = this.#leavesAtOnce(p, x);
    const roomy = findPlatform(snap, p.id);
    if (flung || !this.#floorIsTransit() || this.#crowd !== null || this.#nav !== null || (roomy !== null && segmentAt(roomy, x, 1) >= 0 && !leaves) || this.#faceUnder(x, p.rect.y)) return;
    const [least, more] = this.#roomNear(snap, p, x) && !leaves ? PUT_BESIDE_SEC : [CROWD_STAY_SEC, CROWD_STAY_MORE_SEC];
    this.#crowd = { id: p.id, left: least + this.#random() * more };
  }

  /** 松手后落（蹬一下跳）到这块台面的 x 处。身子盖着字的，是访客要它站的：站一阵再自己挪 */
  #putOn(snap: PageSnapshot, p: Platform, x: number): boolean {
    const s = this.#cur;
    const at = this.#nearSeg(p, x);
    const sol = at === null ? null : solveJump(s.x, s.y, at, p.rect.y, this.#p.gravityPx * this.#scale, Math.max(p.rect.y < s.y ? this.#h() * HOLD_HOP_RISE : 2, this.#arch(at)), Infinity);
    if (!sol) return false;
    if ((!this.#roomNear(snap, p, x) || this.#leavesAtOnce(p, x) || this.#headUnder(x, p.rect.y)) && this.#canPut(snap, p, x)) this.#crowd = { id: p.id, left: CROWD_STAY_SEC + this.#random() * CROWD_STAY_MORE_SEC };
    this.#launch(sol.vx, sol.vy, p.id, false);
    if (this.#flight) this.#flight = { ...this.#flight, raw: true };
    return true;
  }

  #springs(): void {
    const s = this.#cur;
    // 落地挤压拉伸：临界阻尼弹簧（squashStiffness 180，阻尼 2√k）
    const k = this.#p.squashStiffness;
    const c = 2 * Math.sqrt(k);
    s.squashV += (-(s.squash - 1) * k - s.squashV * c) * FIXED_DT;
    s.squash += s.squashV * FIXED_DT;
    if (s.stance !== 'dragged') s.tiltV += (-SWING_K * s.tilt - SWING_C * s.tiltV) * FIXED_DT;
    s.tilt = clamp(s.tilt + s.tiltV * FIXED_DT, -this.#p.dragSwingMaxRad, this.#p.dragSwingMaxRad);
  }

  /** 起步慢慢提速；要站住的地方之前慢慢收住（要从那儿起跳的不收）。accelPx 为 0 时照给定的速度走 */
  #eased(speed: number, d: number): number {
    const a = this.#p.accelPx;
    if (a <= 0 || this.#roam !== null) return speed;
    const now = this.#cur.vx * d > 0 ? Math.abs(this.#cur.vx) / this.#scale : 0;
    // 路上最后一段就是走过去站住的
    const last = this.#path.length === 0 || (this.#path.length === 1 && this.#path[0]?.kind === 'walk');
    const stop = last ? Math.sqrt((2 * a * Math.abs(d)) / this.#scale) : Infinity;
    // 忽然要慢下来的（改走着去、要停的地方就在跟前），也是一步步慢下来
    return Math.max(now - a * BRAKE_TIMES * FIXED_DT, Math.min(speed, Math.max(EASE_MIN_PX, Math.min(now + a * FIXED_DT, stop))));
  }

  /** 这会儿忽然要站住，还得往前冲多远（px） */
  #brakingPx(): number {
    const a = this.#p.accelPx * BRAKE_TIMES * this.#scale;
    return a <= 0 || this.#roam !== null ? 0 : this.#cur.vx ** 2 / (2 * a);
  }

  /** 正走着，忽然不去了、要往回走了：先收住脚，再站定、再转身。d 是要去的地方在哪边；返回 true 表示这一步还在收脚 */
  #brake(anchor: Platform | null, d: number): boolean {
    const s = this.#cur;
    if (s.vx * d > 0 || this.#brakingPx() === 0) return false;
    const dir = Math.sign(s.vx);
    const v = Math.abs(s.vx) - this.#p.accelPx * BRAKE_TIMES * this.#scale * FIXED_DT;
    const x = s.x + dir * v * FIXED_DT;
    // 收稳了；或者前面没有地方了：就停在边上
    if (v <= EASE_MIN_PX * this.#scale || !anchor || segmentAt(anchor, x, 0) < 0) return false;
    s.vx = dir * v;
    s.x = x;
    this.#advanceGait(dir === s.facing ? v * FIXED_DT : -v * FIXED_DT);
    return true;
  }

  #advanceGait(px: number): void {
    const s = this.#cur;
    const stride = Math.abs(s.vx) > this.#p.walkSpeedPx * this.#scale * 1.25 ? this.#p.runStrideRatio : this.#p.strideRatio;
    // 倒着走时 px 是负的，步子倒着迈
    s.gait = (((s.gait + px / (this.#h() * stride)) % 1) + 1) % 1;
  }

  #clearPeek(): void {
    this.#peek = null;
    this.#pendingPeek = null;
  }

  // ───────────── 离屏看门狗与双模回归 ─────────────

  #watchdog(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const vis = vp.visible;
    const upTo = s.stance === 'airborne' ? this.#flight?.upTo : undefined;
    if (upTo !== undefined) {
      if (s.y > upTo && s.vy < 0) return;
      this.#waitOffscreen(vis, true);
      this.#waiting = false;
      this.#offscreen = 0;
    }
    if (this.#carriedOff(snap, vp)) return;
    const h = this.#h();
    const bottom = vis.y + vis.height;
    // 正当着人的面跳着、掉着：等它落下，或者真的出了画，再说带它回来，不在半路上凭空换个地方
    if (s.stance === 'airborne' && s.y > vis.y && s.y - h < bottom && s.x > vis.x && s.x < vis.x + vis.width) {
      this.#offscreen = 0;
      return;
    }
    // 身子露着、脚却在画外：被吸顶页头盖住大半，或者站的台面滑到了视口底边下面、站在视口底边的地面上（看着都像踩在窗口下沿上）。
    // 页面上压根没有别的台面时地面是唯一去处；躲在贴着底边的卡片后面探头也照常
    const real = this.#floorIsTransit() ? this.#standInView(snap, vp) : surfacesOf(snap).some((q) => q.platform.semantic !== 'edge');
    // 不把视口边当路的宠物站在窗口下沿上、那一截贴着字（页面滚过来，字滑到了它身后）：也得挪走，哪怕可见区里别无可站
    const edgeUnder = s.stance === 'grounded' ? findPlatform(snap, s.anchor) : null;
    const floorOverWords = edgeUnder?.semantic === 'edge' && this.#floorIsTransit() && this.#floorSpot(edgeUnder, s.x) === null && !this.#grazing(s.x, s.y);
    const covered =
      s.stance === 'grounded' &&
      s.y >= vis.y &&
      s.x >= vis.x &&
      s.x <= vis.x + vis.width &&
      (this.#underFront(s.x, s.y) || (s.y > bottom - 2 && s.y - h <= bottom && this.#peek === null && this.#pendingPeek === null && (real || floorOverWords)));
    const entering = this.#nav?.kind === 'platform' && this.#nav.enter === true;
    const out = s.x < vis.x || s.x > vis.x + vis.width || s.y - h > bottom || s.y < vis.y || (s.stance === 'climbing' && this.#behindHeader(s.x, s.y)) || covered || entering;
    if (!out || s.stance === 'dragged') {
      this.#floorStay = false;
      this.#offscreen = 0;
      this.#homeless = 0;
      this.#landingWait = 0;
      this.#gaveWay = false;
      return;
    }
    // 访客放它在窗口底边上：站着，站够了看一眼要去的那边再走
    if (this.#floorPut > 0 && s.stance === 'grounded' && edgeUnder?.semantic === 'edge' && this.#nav === null) {
      this.#floorPut -= FIXED_DT;
      this.#offscreen = 0;
      this.#floorStay = true;
      if (this.#floorPut < NOTICE_SEC) this.#stirring = { x: s.x, y: s.y - this.#h() * 2.5 };
      return;
    }
    // 从底边掉出画、下面什么也接不住：停在画外等着落回，不一直加速往下掉（坐标会越来越离谱）
    const below = vis.y + vis.height + this.#h() * 2;
    if (s.stance === 'airborne' && s.y > below) {
      s.y = below;
      s.vy = Math.min(s.vy, 0);
      s.vx = 0; // 从侧边跳出去的也停下，不越漂越远
      this.#prev = { ...this.#prev, y: below };
    }
    // 刚睁眼、正伸懒腰：露着一截也先不算出画，等它伸完了再挪
    if (this.#composure === 'rooted' && s.stance === 'grounded') return;
    if (this.#offscreen === 0) this.#returnLag = this.#peers.length > 0 ? this.#random() * RETURN_JITTER_SEC : 0;
    this.#offscreen += FIXED_DT;
    this.#homeless += FIXED_DT;
    this.#yieldSec -= FIXED_DT;
    if (this.#put() && s.stance !== 'airborne') return;
    const goal = this.#nav?.kind === 'platform' ? this.#nav.id : null;
    // 只露出一截身子：比整个出画更显眼，早点挪出来；已经在往别处走（自己找的路、技能，或者沿视口底边的地面走出画）就让它走完。
    // 被页头盖着的走了一阵还在页头底下（去处也在那儿，例如去找同样被页头盖住的同伴）就照样挪出来
    const underFront = covered && this.#underFront(s.x, s.y);
    // 站在窗口下沿上（什么也没画，脚还被屏幕边切掉一截）：不沿着它走去别处，稍一站稳就跳回内容上
    const onFloor = covered && !underFront && this.#floorIsTransit() && s.stance === 'grounded' && findPlatform(snap, s.anchor)?.semantic === 'edge';
    if (!onFloor) this.#floorStay = false;
    if (covered && !underFront && !onFloor && this.#nav?.kind === 'platform' && !entering) {
      this.#offscreen = 0;
      return;
    }
    const walking = underFront && this.#nav !== null && !entering;
    // 有去处的（大脑、技能要它去哪块台面）也错开一点，只是少错开些：访客点的演示不该多等
    const wait = onFloor ? FLOOR_LEAVE_SEC : walking ? COVERED_WALKING_SEC : goal !== null || (this.#waiting && real) ? WANTED_RETURN_SEC + this.#returnLag * 0.5 : (covered ? COVERED_RETURN_SEC + this.#turnSec(vis) : this.#p.offscreenReturnSec) + this.#returnLag;
    // 刚回来又被赶走，接连几回了：一回比一回多等一会儿。访客点名要它去哪儿的不磨蹭
    const again = goal !== null || onFloor || !this.#floorIsTransit() ? 0 : Math.min(RETURN_MORE_MAX_SEC, Math.max(0, this.#returnedLately() - 1) * RETURN_MORE_SEC);
    if (this.#offscreen < wait + again) return;
    // 页面还在滚：等停稳了再回（滚动中回来，落点马上又被滚走）。两只一起被带出画的，停稳后再各自错开一点回来
    if (this.#sinceScroll < this.#p.scrollSettleSec + this.#returnLag + again * 0.5) return;
    if (onFloor && this.#leapOffFloor(snap, vp)) {
      this.#offscreen = 0;
      this.#broughtBack(snap);
      return;
    }
    if (onFloor && this.#nav?.kind === 'platform' && !entering) {
      this.#offscreen = 0;
      return;
    }
    // 一跳够不着任何内容。可见区里别处明明有地方（只是跳不到）、或脚下这一截压着字：从下沿掉出画，从侧边、顶上进到那儿，
    // 不沿着下沿走过去。一处都没有就站在窗口下沿上（像站在任务栏上），不从画面里消失；隔一会儿再看。访客刚放在这儿的也留着
    if (onFloor) {
      if (!this.#dropped && (floorOverWords || this.#pickEntry(snap, vp, false, goal) !== null)) {
        this.#sinkOut();
        this.#offscreen = 0;
      } else {
        this.#floorStay = true;
        this.#offscreen = wait - FLOOR_RETRY_SEC;
      }
      return;
    }
    // 正数着数、这就要自己从底边跳上来、走出来的（#carriedOff）：让它走那条路，不抢在前面从屏幕另一边跳进来
    if (this.#awaitLanding(vis) || this.#carried > 0) return;
    if (this.#giveWay(vis)) return;
    this.#offscreen = 0;
    // 身子还露着：像平常一样走过去、跳过去，不凭空消失再冒出来。整个藏在页头后面的不往下掉（掉下来要掠过整屏），从屏幕边跳回来
    if (covered && !entering && this.#walkBackIn(snap, vp, !this.#behindHeader(s.x, s.y))) return;
    // 站在贴着窗口底边的台面上、整个身子都看得见，附近又挪不过去：先待着，下一轮再看，不凭空换个地方。
    // 被页头盖得只剩一截脚的照样换地方，不一直夹在那儿
    if (!underFront && s.stance === 'grounded' && s.y > vis.y && s.y - h < bottom && s.x >= vis.x && s.x <= vis.x + vis.width) {
      // 有去处、非得换个地方的：从这儿跳上去；跳不上去就缩到窗口下面，再从画外进来
      if (entering && this.#nav?.kind === 'platform') {
        if (this.#leapUpFromBottom(snap, vp)) this.#nav.enter = false;
        else this.#sinkOut();
      }
      return;
    }
    // 可见区里没有能站的台面：不在内容上空一遍遍往下掉、也不贴着视口边反复跳进跳出。
    // 官方宠物从窗口底边下面跳上来，站在窗口下沿不压字的地方（#floorEntry）；连那儿都贴着字才留在画外，过一阵再看。
    // 访客刚放下、却错过了下沿掉出去的（双指放大的那一刻窗口下沿挪了位置）马上站到下沿上，不等到下一次滚动
    const putDown = this.#dropped && this.#floorIsTransit();
    const lost = putDown || (this.#waiting && !this.#floorIsTransit());
    const ground = !real && !this.#floorIsTransit();
    // 上半身藏在页头后面、还露着两条腿：先蹦上去藏好，再从别处回来。访客点名要它来的先站着
    if (underFront && s.stance === 'grounded' && !this.#behindHeader(s.x, s.y) && this.#floorIsTransit() && this.#crowd === null && this.#leaveByTop(vp)) return;
    if (this.#hopBackIn(snap, vp, ground) || this.#dropBackIn(snap, vp, ground, goal)) {
      this.#broughtBack(snap);
      if (this.#nav?.kind === 'platform') this.#nav.enter = false;
    } else if (lost && s.stance === 'airborne') this.#standOnFloor(snap, vp, putDown);
    else if (this.#floorIsTransit() && (this.#floorEntry(snap, vp) || this.#squeezeIn(vp, this.#homeless >= NOWHERE_SEC))) {
      if (this.#nav?.kind === 'platform') this.#nav.enter = false;
    } else {
      this.#gaveWay = false; // 这回没找到地方：下回照样先让一让
      // 只露着两条腿、画面里又哪儿都去不了：掉出画等着，不一直那样挂在页头下面。访客点名要它来的先站着
      if (underFront && s.stance === 'grounded' && !this.#behindHeader(s.x, s.y) && this.#floorIsTransit() && this.#crowd === null) this.#sinkOut();
    }
  }

  /**
   * 站的台面随页面往上滚、把它带到吸顶页头底下或刚出可见区上沿：不跟着台面出画、不在页头底下只露两条腿。
   * 还在页头底下的（脚在可见区里）像平常一样走过去、跳到近处看得见的台面上（#walkBackIn），走不通就当场往下掉（#dropDown），
   * 落在下面看得见、不压字的台面上，接不住就落在窗口下沿上，再走回内容上；脚已经到可见区上面的从可见区顶边往下掉。
   * 有去处的（技能、点名）直接往下掉，去处留着，落地后接着走
   */
  #carriedOff(snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const anchor = s.stance === 'grounded' && s.anchor !== null ? findPlatform(snap, s.anchor) : null;
    // 页面还在滚：站着的跟着脚下的台面走（像站在纸上），不往下掉、不提前跳开，被带出画也先跟着出去；
    // 滚停了再看：只露出一截的走、跳到看得见的台面上，整个出了画的从屏幕边跳回来
    if (anchor !== null && anchor.semantic !== 'edge' && !anchor.isFixed && this.#scrolling()) {
      this.#carried = 0;
      // 被带出了画（藏到页头后面、滑出底边）：这段时间也算在画外，滚停了就不再干等，马上回来
      const hidden = s.y < vis.y || s.y > vis.y + vis.height || this.#behindHeader(s.x, s.y);
      if (!hidden) this.#offscreen = 0;
      else {
        if (this.#offscreen === 0) this.#returnLag = this.#peers.length > 0 ? this.#random() * RETURN_JITTER_SEC : 0;
        this.#offscreen += FIXED_DT;
      }
      this.#prev = { ...s };
      return true;
    }
    // 正演着把戏：不把它从戏里搬走。戏该不该收，由演戏的那边定（滚出画面一会儿就收）
    if (this.#put()) {
      this.#carried = 0;
      return false;
    }
    const above = s.y < vis.y;
    const feetHidden = above || this.#underFront(s.x, s.y);
    if (anchor !== null && Math.abs(s.y - this.#prev.y) > CARRIED_JUMP_VIEW * vis.height) {
      // 页面一下跳了老远（滚轮、键盘翻页、点了页内链接），把站的台面连同它一起带出了画面：它刚才还在画面里，
      // 就留在原来那个屏幕位置上往下掉（落在下面看得见、不压字的台面上，接不住落在窗口下沿上），
      // 不跟着台面出画、过几秒再从屏幕边冒出来
      const bottomNow = vis.y + vis.height;
      const was = this.#prev.y >= vis.y && this.#prev.y <= bottomNow && !this.#underFront(this.#prev.x, this.#prev.y);
      if (this.#p.dropOnJumpScroll && was && (feetHidden || s.y > bottomNow) && anchor.semantic !== 'edge' && !anchor.isFixed && this.#hang === null) {
        s.y = this.#prev.y;
        this.#climb = null;
        this.#carried = 0;
        this.#offscreen = 0;
        this.#dropDown();
        this.#safeLanding(snap, vp, snap.platforms, true);
        this.#prev = { ...s };
        return true;
      }
      this.#jumpedAway = true;
    } else if (!feetHidden) this.#jumpedAway = false;
    // 只有头顶伸进页头底下：已经在往别处走的让它走完。在同一块台面上来回溜达（走到台面上某一点）不算，
    // 页头横贯整个视口，沿着台面走多远头都还在页头底下
    const strolling = this.#nav === null || (this.#nav.kind === 'point' && this.#roam === null);
    const headOnly = !feetHidden && strolling && this.#headUnder(s.x, s.y);
    const bottom = vis.y + vis.height;
    const reach = Math.max(CARRIED_MAX_RISE * this.#h(), CARRIED_MAX_RISE_VIEW * vis.height);
    const carried = anchor !== null && anchor.semantic !== 'edge' && !anchor.isFixed && !this.#jumpedAway && s.x >= vis.x && s.x <= vis.x + vis.width;
    const up = carried && s.y >= vis.y - reach && (feetHidden || headOnly);
    // 正在爬的那面墙随页面往下滚、把它带到窗口底边下面：跟站着的一样松手，站到窗口下沿上，不贴着看不见的墙在画外接着爬
    const clinging = s.stance === 'climbing' && this.#climb !== null && this.#climb.wall === null && this.#climb.lastTop !== undefined && s.x >= vis.x && s.x <= vis.x + vis.width;
    // 往下滑出窗口底边（脚到了底边下面）：躲在卡片后面探头的不算。窗口下沿站不了、也跳不回去的，交给看门狗（不反复重试）
    if (s.y <= bottom + 1 || s.stance === 'airborne') this.#downRefused = false;
    const down = (carried || clinging) && !up && !this.#downRefused && s.y > bottom + 1 && s.y <= bottom + reach && this.#peek === null && this.#pendingPeek === null;
    // 整个身子已经被带到页头后面、可见区上面：看不见它，不从那儿往下掉（要掠过整屏的字和卡片），
    // 交给看门狗：走得出来就走出来，不然从页头后面、屏幕边跳回来
    if (!up && !down) {
      this.#carried = 0;
      return false;
    }
    if (up && !headOnly && (above || this.#behindHeader(s.x, s.y))) {
      this.#carried = 0;
      return false;
    }
    // 已经自己找好了近处的落脚点、正走过去：让它走完，不半路松手掉过大半个屏幕
    if (up && !above && this.#nav?.kind === 'platform' && this.#nav.anywhere === true) {
      this.#carried = 0;
      return false;
    }
    if (this.#awaitLanding(vis)) {
      this.#carried = 0;
      return true;
    }
    this.#carried += FIXED_DT;
    // 访客亲手放在那儿的（页头的下沿、贴着窗口顶的框），脸还看得见：待够了再走（#crowd），不刚放下就嫌高跳开
    if (headOnly && this.#crowd !== null && this.#crowd.id === anchor?.id && this.#placedOn === anchor.id && !this.#faceUnder(s.x, s.y)) this.#carried = 0;
    if (headOnly && this.#carried >= HEAD_UNDER_SEC - NOTICE_SEC) this.#stirring = { x: s.x, y: s.y - this.#heightPx * this.#scale };
    if (this.#carried < (headOnly ? HEAD_UNDER_SEC : CARRIED_DROP_SEC) + this.#turnSec(vis)) return false;
    this.#carried = 0;
    const waited = this.#offscreen;
    this.#offscreen = 0;
    // 台面随页面往下滚、滑出窗口底边：它留在窗口下沿上（像站在任务栏上），不跟着卡片出画再从别处冒出来；
    // 之后像平常一样从下沿走回、跳回内容上
    if (down) {
      // 脚刚滑过底边：从底边一跳上到近处看得见的台面上（像从卡片上跳开），不站在什么也没画的窗口下沿上；
      // 够不着才站到窗口下沿上（那一截不压字的话），再不行就跟着台面出画，看门狗等可见区里有地方了再跳回来
      if (this.#leapUpFromBottom(snap, vp)) {
        this.#broughtBack(snap);
        return true;
      }
      if (!this.#floorIsTransit() && this.#standOnFloor(snap, vp)) {
        this.#abandonRoute();
        return true;
      }
      this.#downRefused = true;
      return false;
    }
    // 头顶被切掉一截、脚还站得稳：挪到近处整个看得见的台面上；挪不过去就跳到窗口下沿、或先离开画面，
    // 不一直只露着两条腿。访客点名要它来的先站着
    if (headOnly) return this.#floorIsTransit() && this.#crowd === null ? this.#moveAway(snap, vp) : this.#walkBackIn(snap, vp, false);
    if (!above && this.#nav?.kind !== 'platform' && this.#walkBackIn(snap, vp, false)) return true;
    // 有去处的：看得见、一跳够得着就直接跳过去
    const goal = this.#nav?.kind === 'platform' ? findPlatform(snap, this.#nav.id) : null;
    if (goal && this.#nav?.kind === 'platform' && this.#leapTo(goal, this.#nav.exactX ?? this.#perchX(goal, this.#nav.anchorRatio))) return true;
    // 正下方不远处没有接得住的：先跟着台面待在页头底下，等看门狗、大脑挪它，不一路掉过半个屏幕
    if (!this.#shortDropBelow(snap, vp)) {
      // 看门狗的等待时间接着算
      this.#offscreen = waited;
      return false;
    }
    s.y = Math.max(s.y, vis.y);
    this.#dropDown();
    // 正下方接不住（掉过一道缝、一路都是压字的台面）：改一跳落到看得见的台面上，不一路掉到窗口下沿、掉出画
    this.#safeLanding(snap, vp, snap.platforms, true);
    this.#prev = { ...s };
    return true;
  }

  /**
   * 站到窗口下沿上（松手落在空处、站的台面被滚走）。那一截下沿贴着字（字上面站不下、站上去身子压着字）就不站，
   * 返回 false：留在画外，等可见区里有地方了再由看门狗落回来。force：压着字也站（访客刚放下的，不能弄丢）
   */
  #standOnFloor(snap: PageSnapshot, vp: PetWorld['viewport'], force = false): boolean {
    const s = this.#cur;
    const floor = snap.platforms.find((p) => p.semantic === 'edge' && Math.abs(p.rect.y - (vp.visible.y + vp.visible.height)) < 1);
    if (floor) {
      const x = this.#floorSpot(floor, s.x);
      if (x === null && !force) return false;
      s.x = x ?? s.x;
    }
    s.y = floor ? floor.rect.y : vp.visible.y + vp.visible.height;
    s.vx = 0;
    s.vy = 0;
    s.stance = 'grounded';
    s.anchor = floor ? floor.id : null;
    this.#anchorRect = floor ? spanOf(this.#page, floor) : null;
    this.#flight = null;
    this.#prev = { ...s };
    if (!this.#floorIsTransit()) this.#waiting = false;
    this.#offscreen = 0;
    return true;
  }

  /** 窗口下沿上 x 附近（一个身高内）不压字、站得下的地方；没有返回 null */
  #floorSpot(floor: Platform, x: number): number | null {
    if (segmentAt(floor, x) >= 0) return x;
    const seg = this.#nearestSeg(floor, x);
    if (!seg) return null;
    const inset = Math.min(this.#hw() * 0.6, (seg[1] - seg[0]) / 2);
    const at = clamp(x, seg[0] + inset, seg[1] - inset);
    return Math.abs(at - x) <= this.#h() ? at : null;
  }

  /**
   * 窗口下沿只是个落脚的过渡：什么也没画，站上去像踩着屏幕边。和视口左右两边一样，不把视口边当平常的路的宠物
   * （官方宠物，见 MotionParams.climbViewportWalls）落到那儿就尽快跳回内容上；把视口当成桌面的宠物照旧在底边上走、爬
   */
  #floorIsTransit(): boolean {
    return !this.#p.climbViewportWalls;
  }

  /** 可见区里有没有真实的（不是窗口下沿）、站上去露得出大半个身子的台面 */
  #standInView(snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    const vis = vp.visible;
    const hw = this.#hw();
    return surfacesOf(snap).some(
      (q) => q.platform.semantic !== 'edge' && q.y - this.#h() * 0.5 > vis.y && q.y <= vis.y + vis.height - VISIBLE_FEET_PX && q.x1 > vis.x + hw && q.x0 < vis.x + vis.width - hw,
    );
  }

  /**
   * 自由下落到了窗口底边、正下方什么也接不住：落地的这一下就从底边一跳弹回到可见区里一跳够得着的台面上。
   * 一块都够不着返回 false，状态不变（照旧落在窗口下沿上或掉出画）
   */
  #bounceOffFloor(snap: PageSnapshot, vp: PetWorld['viewport'], floor: Platform): boolean {
    // 正往屏幕外走（漫游到别的标签页）：不弹回来，接着走出去
    if (this.#roam) return false;
    const s = this.#cur;
    const was = { ...s };
    const flight = this.#flight;
    const anchorRect = this.#anchorRect;
    s.y = floor.rect.y;
    s.vx = 0;
    s.vy = 0;
    s.stance = 'grounded';
    s.anchor = floor.id;
    this.#flight = null;
    if (this.#leapUpFromBottom(snap, vp)) {
      this.#waiting = false;
      s.squashV -= 2;
      this.#broughtBack(snap);
      return true;
    }
    Object.assign(s, was);
    this.#flight = flight;
    this.#anchorRect = anchorRect;
    return false;
  }

  /**
   * 站在窗口下沿上：一跳回到内容上。有去处（技能、点名的台面）而且一跳够得着就直接跳到去处，
   * 不然跳到最近看得见的台面上（去处留着，落地后接着走）；一块都够不着返回 false
   */
  #leapOffFloor(snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    const nav = this.#nav;
    if (nav?.kind === 'platform') {
      const target = findPlatform(snap, nav.id);
      // 要去的就是窗口下沿（闲逛时脚下的台面被页面收走，落到了这儿）：到了就算到了，跳回内容上以后不再回来
      if (target?.semantic === 'edge' && nav.stroll === true) {
        this.#nav = null;
        this.#path = [];
      } else if (target && target.semantic !== 'edge' && standable(target) && this.#leapTo(target, nav.exactX ?? this.#perchX(target, nav.anchorRatio))) return true;
    }
    return this.#leapUpFromBottom(snap, vp);
  }

  /**
   * 站的台面正往窗口底边下面滑、那截下沿又站不了：从底边（脚的高度按底边算）一跳上到可见区里最近、一跳够得着的台面上。
   * 去处（技能、点名的）留着，落地后接着走；一块都够不着返回 false，位置不变。
   * 访客刚放下的（#dropped）、出生后还没找到过地方的（#waiting）放宽：再远也跳，站上去身子会压到字、头会伸到页头底下的也行，只是都往后排
   */
  #leapUpFromBottom(snap: PageSnapshot, vp: PetWorld['viewport'], bottom = vp.visible.y + vp.visible.height): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const h = this.#h();
    const hw = this.#hw();
    const y0 = s.y;
    const far = this.#dropped || this.#waiting;
    const cands: Array<{ platform: Platform; x: number; d: number; raw: boolean }> = [];
    const collect = (page: PageSnapshot, raw: boolean): void => {
      for (const surf of surfacesOf(page)) {
        const p = surf.platform;
        if (p.semantic === 'edge' || p.id === s.anchor || surf.y - h < vis.y || surf.y > bottom - VISIBLE_FEET_PX) continue;
        const inset = Math.min(hw, (surf.x1 - surf.x0) / 2);
        const x = this.#clearOfPeers(p.id, surf.y, clamp(s.x, surf.x0 + inset, surf.x1 - inset), surf.x0 + inset, surf.x1 - inset);
        if (this.#underFront(x, surf.y) || (!this.#dropped && this.#onPeer(p.id, surf.y, x))) continue;
        const d = Math.hypot(x - s.x, surf.y - bottom) + (this.#peerTaken(p.id, surf.y, x) ? PEER_TAKEN_COST : 0) + (raw ? OVER_WORDS_COST : 0) + (far && this.#headUnder(x, surf.y) ? HEAD_UNDER_COST : 0);
        cands.push({ platform: p, x, d, raw });
      }
    };
    collect(snap, false);
    if (far && this.#page && this.#page !== snap && this.#settleForWords()) collect(this.#page, true);
    cands.sort((a, b) => a.d - b.d);
    // 从它这会儿在的地方起跳；已经整个沉到底边下面的，从底边下面刚好看不见的地方跳出来，不凭空冒在底边上。
    // 这么深跳不上去，才从脚刚好还露在底边上的地方起跳
    for (const from of y0 >= bottom ? [Math.min(y0, bottom + h), bottom - VISIBLE_FEET_PX - 1] : [bottom - VISIBLE_FEET_PX - 1]) {
      s.y = from;
      for (const c of cands.slice(0, 6)) {
        if (this.#leapTo(c.platform, c.x, { far, raw: c.raw, unseen: from >= bottom })) {
          this.#prev = { ...s };
          return true;
        }
      }
    }
    s.y = y0;
    return false;
  }

  /**
   * 只露出一截身子时：挑可见区里最近、整个身子都看得见的真实台面，按普通路线走（跳）过去；走不通返回 false。
   * along：近处没有、反正要往下跳这么远了，只看这一路上接得住的
   */
  #walkBackIn(snap: PageSnapshot, vp: PetWorld['viewport'], drop = true, along?: number): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const deepest = along ?? vis.height * LEAP_BACK_DROP_VIEW;
    const h = this.#h();
    const hw = this.#hw();
    const onFloor = findPlatform(snap, s.anchor)?.semantic === 'edge';
    const cands: Array<{ platform: Platform; x: number; d: number }> = [];
    for (const surf of surfacesOf(snap)) {
      const p = surf.platform;
      if (p.semantic === 'edge' || p.id === s.anchor || surf.y - h < vis.y || surf.y > vis.y + vis.height - VISIBLE_FEET_PX) continue;
      // 往下太远的不去：一路掉过大半屏的字和卡片，不如从屏幕边回来
      if (!onFloor && surf.y - s.y > deepest) continue;
      const inset = Math.min(hw, (surf.x1 - surf.x0) / 2);
      const x = this.#clearOfPeers(p.id, surf.y, clamp(s.x, surf.x0 + inset, surf.x1 - inset), surf.x0 + inset, surf.x1 - inset);
      if (this.#underFront(x, surf.y)) continue;
      if (this.#onPeer(p.id, surf.y, x)) continue;
      cands.push({ platform: p, x, d: Math.hypot(x - s.x, surf.y - s.y) + (this.#peerTaken(p.id, surf.y, x) ? PEER_TAKEN_COST : 0) });
    }
    cands.sort((a, b) => a.d - b.d);
    // 只露着半截身子：跑着去，不在页头底下慢慢踱半分屏。整个身子都看得见的走着去，不到点就拔腿跑
    const hurry = !onFloor && this.#headUnder(s.x, s.y);
    for (const c of along === undefined ? cands.slice(0, 4) : []) {
      if (this.#beginNav(c.platform, 0.5, false, c.x, hurry, false)) {
        if (this.#nav?.kind === 'platform') this.#nav.anywhere = true;
        return true;
      }
    }
    // 规划不通（脚下那截台面被页头那一带切掉了，路线没有起点）：先挑左右三个身高以内的跳下去（差不多是正下方）。
    // 站在窗口下沿上的再挑一跳够得着的
    // 往下跳最多小半屏：再远就像从页头底下一路掉过整屏的字和卡片，宁可从屏幕边、页头后面跳回来
    const near = cands
      .filter((c) => Math.abs(c.x - s.x) <= h * LEAP_BACK_SIDE && c.platform.rect.y - s.y <= deepest)
      .sort((a, b) => a.d - b.d);
    for (const c of onFloor ? [...near, ...cands.slice(0, 4)] : near) {
      if (this.#leapTo(c.platform, c.x)) return true;
    }
    if (!drop) return false;
    // 附近没有能站的：和站的台面被滚走一样，从这儿直接往下掉，落在下面不远处不压字的台面上。
    // 正下方不远处没有接得住的就先不动（不掉过半个屏幕的字和卡片，也不从画面里消失再从屏幕边冒出来）
    if (!onFloor && !this.#shortDropBelow(snap, vp)) return false;
    if (!onFloor) {
      this.#dropDown();
      return true;
    }
    // 站在窗口下沿上、一跳够不着任何内容：走出屏幕边（离得近时）或从下沿掉出画，再从顶上落到最近那块上，
    // 不在窗口下沿上干等着再凭空出现
    const first = cands[0];
    if (!first) return false;
    if (this.#beginNav(first.platform, 0.5, false, first.x, false, true)) return true;
    // 连“走出屏幕边再落回”也走不通（例如站在被切掉的那截地面上，走不到屏幕边）：直接从下沿掉出画，
    // 记下去处，出了画由看门狗落到那块台面上。不在窗口下沿上干等着再凭空换个地方
    this.#nav = { kind: 'platform', id: first.platform.id, anchorRatio: 0.5, preferClimb: false, speed: this.#p.walkSpeedPx, exactX: first.x, viaOffscreen: true, replans: 0 };
    this.#sinkOut();
    return true;
  }

  /** 脚下这一列、可见区高的 TOP_DROP_VIEW 以内有没有接得住（不压字、看得见）的台面 */
  #shortDropBelow(snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const from = Math.max(s.y, vis.y);
    for (const surf of surfacesOf(snap)) {
      const p = surf.platform;
      if (p.semantic === 'edge' || p.id === s.anchor) continue;
      if (surf.y <= from + 1 || surf.y - from > vis.height * TOP_DROP_VIEW || surf.y > vis.y + vis.height - VISIBLE_FEET_PX) continue;
      if (s.x >= surf.x0 && s.x <= surf.x1) return true;
    }
    return false;
  }

  /** 原地往下掉：只落在宽敞视图里不压字的那截台面上，接不住就落在窗口下沿上（去处留着，落地后接着规划） */
  #dropDown(): void {
    const s = this.#cur;
    this.#path = [];
    this.#roam = null;
    this.#clearPeek();
    s.vx = 0;
    s.vy = 0;
    s.stance = 'airborne';
    s.anchor = null;
    this.#anchorRect = null;
    this.#flight = { targetId: null, thrown: false, roomy: true };
  }

  /** 从窗口下沿掉出画；要去的台面记着，出了画由看门狗直接落到那儿 */
  #sinkOut(): void {
    const s = this.#cur;
    if (this.#nav?.kind === 'platform') this.#nav.enter = true;
    this.#path = [];
    s.vx = 0;
    s.stance = 'airborne';
    s.anchor = null;
    this.#anchorRect = null;
    this.#flight = { targetId: null, thrown: false, landBelowY: Infinity };
  }

  /** 回归前清掉原来的路线：回到可见区后由大脑或技能重新安排。要去某块台面的（技能、点名）留着目标，落地后接着规划 */
  #abandonRoute(): void {
    if (this.#nav?.kind !== 'platform') this.#nav = null;
    this.#path = [];
    this.#climb = null;
    this.#hang = null;
    this.#clearPeek();
  }

  /** 模式一：从水平方向离开的，从最近的侧边跳回可见区内的台面 */
  #hopBackIn(snap: PageSnapshot, vp: PetWorld['viewport'], ground: boolean): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const left = s.x < vis.x;
    const right = s.x > vis.x + vis.width;
    if (!left && !right) return false;
    const hw = this.#hw();
    const h = this.#h();
    const edgeX = left ? vis.x : vis.x + vis.width;
    const inward = left ? 1 : -1;
    const edgeLand = edgeX + inward * hw * 3;
    let target: Platform | null = null;
    let span: readonly [number, number] = [edgeLand, edgeLand];
    for (const surf of surfacesOf(snap)) {
      if (edgeLand < surf.x0 || edgeLand > surf.x1) continue;
      if (surf.y - h < vis.y || surf.y > vis.y + vis.height - (surf.platform.semantic === 'edge' ? 0 : VISIBLE_FEET_PX)) continue;
      const edge = surf.platform.semantic === 'edge';
      if (edge && !ground) continue;
      // 真实台面优先于地面，同类里挑最低的
      const better = !target || (target.semantic === 'edge' && !edge) || ((target.semantic === 'edge') === edge && surf.y > target.rect.y);
      if (better) {
        target = surf.platform;
        span = [surf.x0 + hw * 0.5, surf.x1 - hw * 0.5];
      }
    }
    if (!target) return false;
    // 同伴刚从这边进来、站在落点上：往里多跳一点（最多 SIDE_ENTRY_REACH 个身高）
    const far = edgeX + inward * SIDE_ENTRY_REACH * h;
    const landX = this.#clearOfPeers(target.id, target.rect.y, edgeLand, Math.max(span[0], Math.min(edgeLand, far)), Math.min(span[1], Math.max(edgeLand, far)));
    if (this.#onPeer(target.id, target.rect.y, landX)) return false;
    const startX = edgeX - inward * hw;
    const startY = target.rect.y;
    const g = this.#p.gravityPx * this.#scale;
    const sol = solveJump(startX, startY, landX, target.rect.y, g, h * 0.9, Infinity);
    if (!sol) return false;
    this.#abandonRoute();
    s.x = startX;
    s.y = startY;
    s.facing = inward > 0 ? 1 : -1;
    this.#prev = { ...s };
    this.#launch(sol.vx, sol.vy, target.id, false);
    return true;
  }

  /**
   * 模式二：被滚走或掉出底边的，落回可见区里的台面。落点挑离原地近、头顶上一路空着的地方（从可见区顶边落下来不从字、按钮、卡片前面穿过）；
   * 头顶上都有东西时就从挡着的最低那一样底下落出来（看着像从卡片后面钻出来），一点空都没有就直接出现在台面上。
   * 视口底边的地面只在 ground 为真（页面上没有别的台面、或在画外等了 GROUND_RETURN_SEC）且可见区里别无可站时才用；一段能站的台面都没有就不落（返回 false），留在画外等下一轮。
   * 快照里压根没有台面时（页面尚未扫描完）照旧原地落下，落到视口底边的虚拟地面上。
   */
  #dropBackIn(snap: PageSnapshot, vp: PetWorld['viewport'], ground: boolean, goal: EntityId | null = null): boolean {
    const vis = vp.visible;
    const pick = this.#pickEntry(snap, vp, ground, goal);
    if (snap.platforms.length > 0 && !pick) return false;
    this.#enterBy(pick, snap, vis);
    return true;
  }

  /** 按挑好的落点进画面；没有落点（页面还没扫完）就从原地顶上落下来 */
  #enterBy(pick: Entry | null, snap: PageSnapshot, vis: PetWorld['viewport']['visible']): void {
    const s = this.#cur;
    this.#abandonRoute();
    if (pick?.side) {
      s.x = pick.side.sx;
      s.y = pick.y;
      s.facing = pick.side.vx > 0 ? 1 : -1;
      this.#prev = { ...s };
      this.#launch(pick.side.vx, pick.side.vy, pick.side.id, false);
      return;
    }
    const inset = Math.max(this.#hw(), this.#edgeInset());
    s.x = pick?.x ?? clamp(s.x, vis.x + inset, vis.x + vis.width - inset);
    s.y = pick?.y ?? vis.y;
    s.vx = 0;
    s.vy = 0;
    this.#prev = { ...s };
    this.#fall(false);
    // 从顶上落回挑好的那块台面：路过的标题、卡片顶边不接（那些地方站上去压字、头出画，才没挑它们）
    if (pick?.id !== undefined) this.#flight = { targetId: pick.id, targetTop: findPlatform(snap, pick.id)?.rect.y, thrown: false, onlyTarget: true };
  }

  /** 从画外回来挑哪块台面、从哪儿进（见 #dropBackIn）；可见区里一处能站的都没有，或都被同伴占着，返回 null */
  #pickEntry(snap: PageSnapshot, vp: PetWorld['viewport'], ground: boolean, goal: EntityId | null): Entry | null {
    const s = this.#cur;
    const vis = vp.visible;
    const hw = this.#hw();
    const h = this.#h();
    // 落点离屏幕左右边留出 #edgeInset：从屏幕边上掉下来、贴着屏幕边站着，像挂在屏幕边上
    const lo = vis.x + Math.max(hw, this.#edgeInset());
    const hi = vis.x + vis.width - Math.max(hw, this.#edgeInset());
    const x0 = clamp(s.x, lo, hi);
    let pick = null as Entry | null;
    if (snap.platforms.length > 0) {
      const passes: Array<'goal' | 'real' | 'ground'> = [...(goal !== null ? (['goal'] as const) : []), 'real', ...(ground ? (['ground'] as const) : [])];
      for (const pass of passes) {
        for (const surf of surfacesOf(snap)) {
          if (pass === 'goal' ? surf.platform.id !== goal : (surf.platform.semantic === 'edge') !== (pass === 'ground')) continue;
          if (surf.y - h < vis.y || surf.y > vis.y + vis.height - (surf.platform.semantic === 'edge' ? 0 : VISIBLE_FEET_PX)) continue;
          const a = Math.max(surf.x0, lo);
          const b = Math.min(surf.x1, hi);
          if (b < a) continue;
          const inset = Math.min(hw * 0.5, (b - a) / 2);
          for (const raw of [clamp(x0, a + inset, b - inset), a + inset, (a + b) / 2, b - inset]) {
            const px = this.#clearOfPeers(surf.platform.id, surf.y, raw, a + inset, b - inset);
            if (pass === 'real' && this.#onPeer(surf.platform.id, surf.y, px)) continue;
            // 从可见区顶边（吸顶页头后面）落下来，不凭空出现在半空。头顶一路空着的最好；
            // 中间隔着字、卡片的照样从顶上落（一闪而过），只是算远一些，先挑侧边、底下跳进来的
            const blocked = this.#entryY(px, surf.y, vis.y) > vis.y;
            // 落得越远越像凭空掉过半个屏幕：页头下面不远的台面最好
            // 落得太深像从半空掉过半个屏幕：先挑从屏幕边、底边跳进来的，都不行才从顶上落（总比一直不回来好）
            const fall = (surf.y - vis.y) / vis.height;
            const deep = fall > LONG_DROP_VIEW ? LONG_DROP_COST : fall > TOP_DROP_VIEW ? DEEP_DROP_COST : 0;
            const cost = Math.abs(px - x0) + TOP_DROP_COST + (s.y > vis.y + vis.height ? OTHER_EDGE_COST : 0) + deep + (blocked ? 600 : 0) + Math.max(0, surf.y - vis.y) * 0.3 + (this.#peerTaken(surf.platform.id, surf.y, px) ? PEER_TAKEN_COST : 0);
            if (!pick || cost < pick.cost) pick = { x: px, y: vis.y, cost, side: null, ...(surf.platform.semantic === 'edge' ? {} : { id: surf.platform.id }) };
          }
          if (pass !== 'ground') {
            const side = this.#sideEntry(surf, a, b, vis);
            const sideCost = (side?.cost ?? 0) + (s.y > vis.y + vis.height ? OTHER_EDGE_COST : 0);
            if (side && (!pick || sideCost < pick.cost)) pick = { ...side, cost: sideCost };
            // 从哪边出的画就从哪边回：从底边出去的（往上滚走了）从底下跳上来，从顶上走的从顶上、侧边回。
            // 顶上回来要一路掉过大半个屏幕、侧边又没有合适的，才改从底下来
            const fromBelow = s.y > vis.y + vis.height;
            const below = fromBelow || surf.y - vis.y > vis.height * LONG_DROP_VIEW ? this.#belowEntry(surf, a, b, vis) : null;
            const cost = (below?.cost ?? 0) + (fromBelow ? 0 : OTHER_EDGE_COST);
            if (below && (!pick || cost < pick.cost)) pick = { ...below, cost };
          }
        }
        if (pick) break;
      }
    }
    return pick;
  }

  /**
   * 可见区里没有能站的内容：从窗口底边下面跳上来，站在窗口下沿不压字的地方（离出画的地方近、不挨着同伴）。
   * 不从顶上掉过一整屏。下沿整条都贴着字就不来，返回 false
   */
  #floorEntry(snap: PageSnapshot, vp: PetWorld['viewport']): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const h = this.#h();
    const bottom = vis.y + vis.height;
    const floor = snap.platforms.find((p) => p.semantic === 'edge' && Math.abs(p.rect.y - bottom) < 1);
    const best = floor && this.#floorPick(floor, vis);
    if (!floor || !best) return false;
    const from = bottom + this.#heightPx * this.#scale * this.#paintBox.above + 2;
    const sol = solveJump(best.x, from, best.x, floor.rect.y, this.#p.gravityPx * this.#scale, h * 0.3, Infinity);
    if (!sol) return false;
    if (this.#nav?.kind !== 'platform') this.#abandonRoute();
    s.x = best.x;
    s.y = from;
    this.#prev = { ...s };
    this.#launch(0, sol.vy, floor.id, false);
    return true;
  }

  /** 窗口下沿不压字、不挨着同伴的地方里离它最近的一处 */
  #floorPick(floor: Platform, vis: PetWorld['viewport']['visible']): { readonly x: number; readonly d: number } | null {
    const inset = Math.max(this.#hw(), this.#edgeInset());
    const x0 = clamp(this.#cur.x, vis.x + inset, vis.x + vis.width - inset);
    let best: { readonly x: number; readonly d: number } | null = null;
    for (const [a, b] of floor.walkableSegments) {
      const lo = Math.max(a + this.#hw() * 0.6, vis.x + inset);
      const hi = Math.min(b - this.#hw() * 0.6, vis.x + vis.width - inset);
      if (hi < lo) continue;
      const x = this.#clearOfPeers(floor.id, floor.rect.y, clamp(x0, lo, hi), lo, hi);
      const d = Math.abs(x - x0) + (this.#peerTaken(floor.id, floor.rect.y, x) ? PEER_TAKEN_COST : 0);
      if (this.#onPeer(floor.id, floor.rect.y, x) || (best && best.d <= d)) continue;
      best = { x, d };
    }
    return best;
  }

  /**
   * 和同伴一起被带到了页头底下、底边下面（不管是不是站在同一块台面上）：靠左的先走，这只晚这么久（秒）再走，那时看得见它往哪儿跳了，
   * 等它落定了自己再动。同时起跳会各挑各的、落在同一处；站在两张卡片上的，也会同一帧从底边冒出来、画着一样的弧线
   */
  #turnSec(vis: PetWorld['viewport']['visible']): number {
    const s = this.#cur;
    const away = (p: PetPeerInfo): boolean => p.anchorPlatformId === s.anchor || p.y < vis.y || p.y > vis.y + vis.height + 1 || this.#underFront(p.x, p.y) || this.#headUnder(p.x, p.y);
    let sec = 0;
    for (const p of this.#peers) {
      // 正好一样靠左的：各自随便晚一会儿
      if (p.stance === 'grounded' && p.x <= s.x && away(p)) sec += p.x < s.x ? GIVE_WAY_SEC : 2 * GIVE_WAY_SEC * (this.#returnLag / RETURN_JITTER_SEC);
    }
    return sec;
  }

  /**
   * 该回画面了，同伴却正在半空：等它落定、再过 PEER_LANDED_SEC 才动，最多等 PEER_LANDING_WAIT_SEC。两只同一帧决定落点时谁也看不见谁，
   * 会从屏幕同一边跳进来、落在同一处。从该回来的那一刻起算，不看出画多久了（页面还在滚的那段时间早算进了 #offscreen）
   */
  #awaitLanding(vis: PetWorld['viewport']['visible']): boolean {
    if (this.#peers.some((p) => this.#flyingIn(p, vis))) {
      this.#landingWait = Math.max(0, this.#landingWait) + FIXED_DT;
      return this.#landingWait < PEER_LANDING_WAIT_SEC;
    }
    this.#landingWait = Math.min(0, this.#landingWait > 0 ? -PEER_LANDED_SEC : this.#landingWait + FIXED_DT);
    return this.#landingWait < 0;
  }

  /**
   * 同伴正在半空、看得见（也在回画面、刚被扔出去），或者刚从底边下面起跳、正要落到画面里来。
   * 在画外半空的（掉出了画、没处落正等着）不算：那只要等到页面滚到有地方才回来
   */
  #flyingIn(p: PetPeerInfo, vis: PetWorld['viewport']['visible']): boolean {
    if (p.stance !== 'airborne') return false;
    const y = p.landing ? (findPlatform(this.#page, p.landing.platformId)?.rect.y ?? p.y) : p.y;
    return [p.y, y].some((q) => q >= vis.y && q <= vis.y + vis.height);
  }

  /**
   * 两只都在画外、都等够了：同一帧里各挑各的，会一起跳到同一处。靠左的先回，另一只晚一点，那时就看得见它落在哪儿了；
   * 正好在同一处等着的（出生时都在底边正中）各自随便晚一会儿。每回只让一次
   */
  #giveWay(vis: PetWorld['viewport']['visible']): boolean {
    const s = this.#cur;
    const hidden = (x: number, y: number): boolean => x < vis.x || x > vis.x + vis.width || y < vis.y || y > vis.y + vis.height + 1 || this.#behindHeader(x, y);
    if (this.#gaveWay || !hidden(s.x, s.y)) return this.#gaveWay && this.#yieldSec > 0;
    const first = this.#peers.filter((p) => hidden(p.x, p.y) && p.x <= s.x);
    if (first.length === 0) return false;
    this.#gaveWay = true;
    this.#yieldSec = GIVE_WAY_SEC * (first.some((p) => p.x < s.x) ? 1 : 2 * this.#random());
    return true;
  }

  /**
   * 可见区里没有一处完全不压字、又不跨在卡片边上的地方：找一处身子只擦着一点字的（COVER_OK 以内，卡片边不管），
   * 从窗口底边跳上去。等了好几秒还没有（anywhere）：离底边远、跳不上去的也行，从可见区顶边落上去——页面不滚的话，
   * 再等也不会有更好的。那样的地方也没有（满屏都是字）才留在画外等页面滚动，返回 false
   */
  #squeezeIn(vp: PetWorld['viewport'], anywhere: boolean): boolean {
    const s = this.#cur;
    const vis = vp.visible;
    const near = this.#squeezeSpot(vp);
    const best = near ?? (anywhere ? this.#squeezeSpot(vp, null, true) : null);
    if (!best || !this.#page) return false;
    if (!near) {
      this.#enterBy({ id: best.id, x: best.x, y: vis.y, cost: 0, side: null }, this.#page, vis);
      if (this.#flight) this.#flight = { ...this.#flight, raw: true };
      this.#squeezedOn = best.id;
      return true;
    }
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    const from = vis.y + vis.height + above + 2;
    const sol = solveJump(best.x, from, best.x, best.y, this.#p.gravityPx * this.#scale, this.#h() * 0.3, Infinity);
    if (!sol) return false;
    if (this.#nav?.kind !== 'platform') this.#abandonRoute();
    s.x = best.x;
    s.y = from;
    this.#prev = { ...s };
    this.#launch(0, sol.vy, best.id, false);
    if (this.#flight) this.#flight = { ...this.#flight, raw: true, onlyTarget: true };
    this.#squeezedOn = best.id;
    return true;
  }

  /**
   * 可见区里身子只擦着一点字、整个在画面里的地方（COVER_OK 以内，卡片边不管）。near：离这一点近的先挑、三个身高以外的不要；
   * 不给就挑离窗口底边近的（从那儿跳上来）；anywhere：离底边再远的也算
   */
  #squeezeSpot(vp: PetWorld['viewport'], near: { readonly x: number; readonly y: number } | null = null, anywhere = false): { readonly id: EntityId; readonly x: number; readonly y: number } | null {
    const page = this.#page;
    if (!page) return null;
    const vis = vp.visible;
    const h = this.#h();
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    const half = this.#heightPx * this.#scale * this.#paintBox.halfWidth;
    const bottom = vis.y + vis.height;
    const keep = this.#keepClear();
    const inset = Math.max(this.#hw(), this.#edgeInset());
    let best: { readonly id: EntityId; readonly x: number; readonly y: number; readonly cost: number } | null = null;
    for (const p of page.platforms) {
      const floor = p.semantic === 'edge';
      const y = p.rect.y;
      if (p.perch === 'never' || y - above < vis.y || (near === null && !anywhere && y < bottom - LEAP_MAX_RISE * h) || y > bottom + (floor ? 1 : -VISIBLE_FEET_PX)) continue;
      const words = this.#wordsNear(y);
      for (const [a, b] of floor ? [[p.rect.x, p.rect.x + p.rect.width] as const] : p.walkableSegments) {
        const lo = Math.max(a + this.#hw() * 0.5, vis.x + inset);
        const hi = Math.min(b - this.#hw() * 0.5, vis.x + vis.width - inset);
        for (let x = lo; x <= hi; x += this.#hw() * 0.25) {
          if (this.#headUnder(x, y) || this.#onPeer(p.id, y, x) || keep.some((r) => r.x < x + half && r.x + r.width > x - half && r.y < y && r.y + r.height > y - above)) continue;
          const cover = this.#coverAt(x, y, words);
          const far = near === null ? (bottom - y) / vis.height : Math.hypot(x - near.x, y - near.y) / h;
          if (near !== null && far > DROP_REDIRECT_REACH) continue;
          const cost = cover * 10 + far + (this.#peerTaken(p.id, y, x) ? 1 : 0);
          if (cover <= COVER_OK && (!best || cost < best.cost)) best = { id: p.id, x: this.#centredIn(x, y, words, lo, hi), y, cost };
        }
      }
    }
    return best;
  }

  /**
   * 从屏幕侧边跳回台面：台面一头离屏幕边不远（SIDE_ENTRY_REACH 个身高内），从屏幕外同一高度起跳、落在那一头上。
   * 弧线扫过的那一片（屏幕边到落点、台面以上一个跳高加一个身子）里有字、小字、留白区、别的卡片边就不跳
   */
  #sideEntry(surf: ReturnType<typeof surfacesOf>[number], a: number, b: number, vis: PetWorld['viewport']['visible']): { x: number; y: number; cost: number; side: { readonly sx: number; readonly vx: number; readonly vy: number; readonly id: EntityId } } | null {
    const hw = this.#hw();
    const h = this.#h();
    const g = this.#p.gravityPx * this.#scale;
    const reach = SIDE_ENTRY_REACH * h;
    // 平平地一跃：弧线压低，扫过的那一片只比站处上面空出来的地方高一点
    const rise = h * 0.3;
    const bodyAbove = this.#heightPx * this.#scale * this.#paintBox.above;
    let best: { x: number; y: number; cost: number; side: { readonly sx: number; readonly vx: number; readonly vy: number; readonly id: EntityId } } | null = null;
    for (const dir of ['left', 'right'] as const) {
      const edgeX = dir === 'left' ? vis.x : vis.x + vis.width;
      const inset = Math.min(hw * 0.5, (b - a) / 2);
      const landX = this.#clearOfPeers(surf.platform.id, surf.y, dir === 'left' ? a + inset : b - inset, a + inset, b - inset);
      if (Math.abs(landX - edgeX) > reach || this.#onPeer(surf.platform.id, surf.y, landX)) continue;
      const band = { x: Math.min(edgeX, landX) - hw, y: surf.y - rise - bodyAbove, width: Math.abs(landX - edgeX) + hw * 2, height: rise + bodyAbove - 1 };
      if (band.y < vis.y || this.#crowded(band, surf.platform.id)) continue;
      const sx = edgeX + (dir === 'left' ? -hw : hw);
      const sol = solveJump(sx, surf.y, landX, surf.y, g, rise, Infinity);
      if (!sol) continue;
      const cost = Math.abs(landX - this.#cur.x) + 300 + (this.#peerTaken(surf.platform.id, surf.y, landX) ? PEER_TAKEN_COST : 0);
      if (!best || cost < best.cost) best = { x: landX, y: surf.y, cost, side: { sx, vx: sol.vx, vy: sol.vy, id: surf.platform.id } };
    }
    return best;
  }

  /**
   * 从视口底边下面跳上来：台面离底边不远（BELOW_ENTRY_REACH 个身高内），跳上来经过的那一列（台面上方一个身子到底边）
   * 里没有字、小字、留白区、别的卡片边。起跳点整个身子都在画外
   */
  #belowEntry(surf: ReturnType<typeof surfacesOf>[number], a: number, b: number, vis: PetWorld['viewport']['visible']): { x: number; y: number; cost: number; side: { readonly sx: number; readonly vx: number; readonly vy: number; readonly id: EntityId } } | null {
    const hw = this.#hw();
    const h = this.#h();
    const bottom = vis.y + vis.height;
    // 一大跳够得着（同 #leapTo 往上跳的上限）就从底下跳上来；近处、一路空着的最好，隔着字的算远一些
    if (bottom - surf.y > LEAP_MAX_RISE * h || surf.y > bottom - VISIBLE_FEET_PX) return null;
    const inset = Math.min(hw, (b - a) / 2);
    const lx = this.#clearOfPeers(surf.platform.id, surf.y, clamp(this.#cur.x, a + inset, b - inset), a + inset, b - inset);
    const bodyAbove = this.#heightPx * this.#scale * this.#paintBox.above;
    const top = surf.y - bodyAbove - h * 0.3;
    if (top < vis.y || this.#onPeer(surf.platform.id, surf.y, lx)) return null;
    const band = { x: lx - hw, y: top, width: hw * 2, height: bottom - top };
    const crowded = this.#crowded(band, surf.platform.id);
    const near = bottom - surf.y <= BELOW_ENTRY_REACH * h;
    const sy = bottom + bodyAbove + 2;
    const sol = solveJump(lx, sy, lx, surf.y, this.#p.gravityPx * this.#scale, h * 0.3, Infinity);
    if (!sol) return null;
    const taken = this.#peerTaken(surf.platform.id, surf.y, lx) ? PEER_TAKEN_COST : 0;
    return { x: lx, y: sy, cost: Math.abs(lx - this.#cur.x) + 200 + (crowded ? 400 : 0) + (near ? 0 : (bottom - surf.y) * 0.3) + taken, side: { sx: lx, vx: 0, vy: sol.vy, id: surf.platform.id } };
  }

  /** 这一片里有没有字、小字、留白区或卡片的边（身子从这里经过就会挡住它们）；except 那块台面自己不算 */
  #crowded(r: { x: number; y: number; width: number; height: number }, except: EntityId | null): boolean {
    const page = this.#page;
    const hit = (q: { x: number; y: number; width: number; height: number }): boolean => q.x < r.x + r.width && q.x + q.width > r.x && q.y < r.y + r.height && q.y + q.height > r.y;
    for (const p of page?.platforms ?? []) {
      if (p.id === except || p.semantic === 'edge' || !hit(p.rect)) continue;
      if (isWords(p) || p.perch === 'never') {
        if (!p.lines || p.lines.some(hit)) return true;
      }
      if (!isBox(p)) continue;
      // 卡片：只有它的上下边落在这一片里才算挡着（整个把这一片包住的大区块不算）
      const top = p.rect.y;
      const bottom = p.rect.y + p.rect.height;
      if ((top > r.y && top < r.y + r.height) || (p.drawn?.bottom !== false && bottom > r.y && bottom < r.y + r.height)) return true;
    }
    for (const q of page?.bareText ?? []) if (hit(q)) return true;
    for (const z of this.#keepClear()) if (hit(z)) return true;
    return false;
  }

  /** 宠物不该从前面经过的留白区：吸顶页头这类总在最前的浮层盖着的不算（宠物本来就从它后面进出） */
  #keepClear(): Array<{ x: number; y: number; width: number; height: number }> {
    const page = this.#page;
    const front = (page?.occluders ?? []).filter((o) => o.alwaysFront);
    return (page?.avoidZones ?? [])
      .filter((z) => !front.some((o) => z.rect.x >= o.rect.x - 1 && z.rect.y >= o.rect.y - 1 && z.rect.x + z.rect.width <= o.rect.x + o.rect.width + 1 && z.rect.y + z.rect.height <= o.rect.y + o.rect.height + 1))
      .map((z) => z.rect);
  }

  /**
   * 落到 (x, landY) 的台面上时从哪儿开始落：x 这一列（身宽）里、landY 以上、可见区顶边以下挡着的东西
   * （字、小字、留白区、卡片的上下边）最低的那一样底下再空出一个身高；全空着就从可见区顶边落。最多到 landY（直接出现在台面上）。
   */
  #entryY(x: number, landY: number, topY: number): number {
    const page = this.#page;
    const hw = this.#heightPx * this.#scale * this.#paintBox.halfWidth + 4;
    const above = this.#heightPx * this.#scale * this.#paintBox.above;
    let low = topY;
    const block = (y: number): void => {
      if (y > low && y < landY - 0.5) low = y;
    };
    const overlaps = (r: { x: number; width: number }): boolean => r.x < x + hw && r.x + r.width > x - hw;
    for (const p of page?.platforms ?? []) {
      if (p.semantic === 'edge' || p.perch === 'never' || !overlaps(p.rect)) continue;
      if (isWords(p)) for (const r of p.lines ?? [p.rect]) block(overlaps(r) ? r.y + r.height : topY);
      if (isBox(p)) {
        block(p.rect.y);
        if (p.drawn?.bottom !== false) block(p.rect.y + p.rect.height);
      }
    }
    for (const r of page?.bareText ?? []) if (overlaps(r)) block(r.y + r.height);
    // 留白区（大标题、工具栏、演示面板）：从它前面落过去和从字前面落过去一样
    for (const r of this.#keepClear()) if (overlaps(r)) block(r.y + r.height);
    if (low <= topY) return topY;
    return Math.min(low + above, landY);
  }

  /** 从 side 那边的侧壁翻上 to，站在哪儿 */
  #crestX(to: Platform, side: -1 | 1): number {
    return nearestStandX(to, (side < 0 ? to.rect.x : to.rect.x + to.rect.width) - side * this.#hw(), this.#hw() * 0.5);
  }

  /** 正在半空、正往上爬，要落在哪块台面的哪一点：报给同伴，它就不往那儿走、不往那儿落，正站在那儿的往旁边让。站着、被扔出去、说不准的是 null */
  #landing(): LocomotionSnapshot['landing'] {
    const s = this.#cur;
    const climb = s.stance === 'climbing' ? this.#climb : null;
    if (climb) {
      const to = findPlatform(this.#page, climb.toId);
      return to && { platformId: to.id, x: climb.wall ? to.rect.x + climb.wall.landDx : this.#crestX(to, climb.side) };
    }
    if (s.stance !== 'airborne') return null;
    const leap = this.#den?.leap;
    if (leap) {
      const to = findPlatform(this.#page, leap.to ?? this.#den?.id ?? null);
      return to && { platformId: to.id, x: to.rect.x + leap.dx };
    }
    const f = this.#flight;
    if (!f || f.still === true || f.leaving === true || f.thrown) return null;
    if (f.targetId === null) {
      // 直着往下掉：正下方接得住的那块
      const under = f.landBelowY === undefined && Math.abs(s.vx) < REPEL_SPEED * this.#scale ? surfaceBelow(f.roomy === true ? this.#snap : this.#page, s.x, s.y) : null;
      return under && { platformId: under.id, x: s.x };
    }
    const to = findPlatform(this.#page, f.targetId);
    if (!to) return null;
    if (f.tour) return { platformId: to.id, x: f.tour.path.at(f.tour.path.sec).x };
    const g = this.#p.gravityPx * this.#scale * (f.gravityScale ?? 1);
    const disc = s.vy * s.vy + 2 * g * (to.rect.y - s.y);
    return { platformId: to.id, x: disc < 0 ? s.x : s.x + (s.vx * (-s.vy + Math.sqrt(disc))) / g };
  }

  // ───────────── 输出 ─────────────

  /**
   * 卡片上沿以上的那一块：蹲在后面的身子只在这里面看得见、点得着，挡在卡片后面的那截不接卡片上的点击。卡片在内层滚动区里的，
   * 探着的头也不伸到区外；站在上沿上的身子本来就伸得出去，所以蹲下去、站起来的路上一点点收回来、放出去，不把头切平一截
   */
  #overEdge(x: number, top: number, card: Platform | null): Rect2D {
    const r = this.#heightPx * this.#scale * 3;
    const pane = card && clipOf(this.#page, card);
    const up = 1 - (this.#den?.sunk ?? 0) / (this.#peekSunk() || 1);
    const out = pane ? Math.max(0, this.#peekBody().tall - (top - pane.y)) * Math.max(0, up) : 0;
    const y0 = Math.max(top - r, pane ? pane.y - out : -Infinity);
    const y1 = Math.min(top + 1, pane ? pane.y + pane.height : Infinity);
    return { x: x - r, y: y0, width: r * 2, height: Math.max(0, y1 - y0) };
  }

  #output(alpha: number): LocomotionSnapshot {
    const a = this.#prev;
    const b = this.#cur;
    const lerp = (u: number, v: number): number => u + (v - u) * alpha;
    const anchorPlat = findPlatform(this.#snap, b.anchor);
    // 所站平台正被踩下沉时叠加它的实时位移，宠物随之下沉、不被判离台（蓝图 4.4）
    const offset = b.stance === 'grounded' ? anchorPlat?.effectOffset ?? null : null;
    const bed = this.#bed ?? (this.#riding ? this.#perch : null);
    // 站着的，脚下就是地。不去问 #snap：压着字的那一截在它里面挖掉了，问出来的是底下老远的另一块
    const ground = bed || (b.stance === 'grounded' && b.anchor !== null) ? null : surfaceBelow(this.#snap, b.x, b.y);
    const squash = clamp(b.squash, 0.6, 1.4);
    const top = lerp(a.y, b.y) + (offset?.dy ?? 0);
    return {
      x: lerp(a.x, b.x) + (offset?.dx ?? 0),
      y: top + this.#sunkPx(),
      vx: b.vx,
      vy: b.vy,
      facing: b.facing,
      gaitPhase: b.gait,
      stance: b.stance,
      groundDistancePx: ground === null ? 0 : Math.max(0, ground.rect.y - b.y),
      landsInSec: this.#landsIn(),
      anchorPlatformId: b.anchor,
      scrollParentId: anchorPlat?.scrollParentId ?? null,
      peekOccluderId: this.#peek ?? this.#den?.id ?? null,
      inTransit: this.#nav !== null || (this.#den !== null && (this.#den.leap !== null || this.#peek === null)) || this.#path.length > 0 || (b.stance === 'climbing' && this.#hang?.phase !== 'hold') || (this.#flight?.targetId ?? null) !== null,
      offscreenDurationSec: this.#floorStay ? 0 : this.#offscreen,
      squashStretch: { sx: 1 / Math.sqrt(squash), sy: squash, tiltRad: b.tilt },
      roam: this.#roam ? (this.#roam.gone ? 'gone' : 'exiting') : null,
      hanging: this.#byTail(b.y),
      lying: this.#bed !== null,
      disturbed: this.#disturbed,
      stirring: this.#stirring,
      leavingInSec: b.stance !== 'grounded' ? null : this.#crowd !== null && this.#crowd.id === b.anchor ? Math.max(0, this.#crowd.left) : this.#floorStay && this.#floorPut > 0 ? this.#floorPut : null,
      flung: this.#fling?.phase ?? null,
      bodyClip: bed && this.#page ? bed.window(this.#page, this.#heightPx * this.#scale * this.#paintBox.above, this.#heightPx * this.#scale * this.#paintBox.halfWidth) : this.#den && !this.#den.leap ? this.#overEdge(b.x, top, anchorPlat) : null,
      scale: this.#scale,
      landing: this.#landing(),
      holding: this.#holding ? (this.#nav?.kind === 'platform' ? this.#nav.id : (this.#flight?.targetId ?? b.anchor)) : null,
    };
  }
}

/** 每帧新拼的一份留白区，内容没变就算同一份 */
function sameZones(a: PageSnapshot['avoidZones'], b: PageSnapshot['avoidZones']): boolean {
  return a === b || (a.length === b.length && a.every(({ rect: p }, i) => {
    const q = b[i]?.rect;
    return q !== undefined && p.x === q.x && p.y === q.y && p.width === q.width && p.height === q.height;
  }));
}

/** 把整个窗口都盖住的一层（铺满屏幕的菜单、看大图、换上来的一整页） */
function fills(r: Rect2D, vp: { readonly width: number; readonly height: number }): boolean {
  return r.width >= vp.width * 0.9 && r.height >= vp.height * 0.9;
}

function inView(x: number, y: number, vis: Rect2D): boolean {
  return x >= vis.x && x <= vis.x + vis.width && y >= vis.y && y <= vis.y + vis.height;
}

function blank(): Phys {
  return { x: 0, y: 0, vx: 0, vy: 0, facing: 1, gait: 0, stance: 'airborne', anchor: null, squash: 1, squashV: 0, tilt: 0, tiltV: 0 };
}

/** 工厂：宠物配置里 createLocomotion: () => createMotionLocomotion({ heightPx }) */
export function createMotionLocomotion(opts: MotionLocomotionOptions): MotionLocomotion {
  return new MotionLocomotion(opts);
}
