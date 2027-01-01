import type { BrainDecision, EntityId, LocomotionSnapshot, MindAdapter, PageSnapshot, PetPeerInfo, PlatformSemantic, Rect2D, StageInteractionEvent, SynthSoundPreset } from '@pawge/contracts';
import { addAffinity, catchUpOffline, clamp100, evolveDrives, INITIAL_DRIVES, physicsCoupling, settleAffinity, type Activity, type AffinityLedger, type Drives } from './drives.js';
import { ExploreMemory, scorePlatforms } from './explore.js';
import { besidePeer, BUILTIN_INTENTS, type ActivityKind, type BuiltinIntentId, type IntentContext, type IntentDefinition } from './intents.js';
import { favoriteOf, freshLedger, MAX_REMEMBERED_PEERS, parseMemory, type MindMemoryV1 } from './memory.js';
import { normalizePersonality, type Personality } from './personality.js';
import { BUILTIN_ROUTINES, type RoutineChain, type RoutineRun } from './routines.js';
import { scheduleCurve, type ScheduleCurve, type ScheduleTemplate } from './schedule.js';
import { bump, decayStimuli, type Stimuli } from './stimuli.js';

export interface LifeMindConfig {
  readonly personality?: Partial<Personality> | undefined;
  /** 作息模板（蓝图 2.5.1）或自定义曲线 */
  readonly schedule?: ScheduleTemplate | ScheduleCurve | undefined;
  /** 碰撞身高（scale = 1），用于判断是否压在回避区上；默认 72 */
  readonly heightPx?: number | undefined;
  /** 画出来的身体有多大（相对 heightPx，见 MotionLocomotionOptions.paintBox）：挑去处时按它判断身子会不会压字；默认与碰撞框相同 */
  readonly paintBox?: { readonly above: number; readonly halfWidth: number } | undefined;
  /** 长期偏好语义（×1.25）；缺省时从历史到访次数学出来 */
  readonly favoriteSemantic?: PlatformSemantic | undefined;
  /** 各语义的额外兴趣倍率（宠物个性化，例如书签精灵偏 heading / text） */
  readonly interests?: Partial<Readonly<Record<PlatformSemantic, number>>> | undefined;
  /** 追加的自定义意图（可扩展 Utility AI） */
  readonly intents?: ReadonlyArray<IntentDefinition> | undefined;
  /** 关掉某些内置意图 */
  readonly disableIntents?: ReadonlyArray<BuiltinIntentId> | undefined;
  /** 追加的习惯链；builtinRoutines: false 时不带内置链 */
  readonly routines?: ReadonlyArray<RoutineChain> | undefined;
  readonly builtinRoutines?: boolean | undefined;
  /** 离开多久回来算“久别重逢”（小时），默认 4 */
  readonly reunionAfterHours?: number | undefined;
  /**
   * 活动配比：最近约一分半钟里歇着、走动、表演、社交各该占多少（加起来约等于 1）。某一类做得比配比多，它的意图分数就往下压，
   * 做得少就往上抬，于是宠物走一阵会停下来歇歇，而不是一直在页面上跑。窄屏（可见宽 < 600px）上走动的配比再打七五折
   */
  readonly balance?: Partial<Readonly<Record<ActivityKind, number>>> | undefined;
  /** 动过一次（走动、表演、打招呼）之后，至少安静待多久才自己起下一次意（秒，[最短, 最长]，每次随机）；默认 DEFAULT_PAUSE_SEC */
  readonly pauseSec?: readonly [number, number] | undefined;
  /**
   * 几个有名堂的动作换成这只宠物自己的姿势（可选）：
   * - `poked`：被点了一下的反应，缺省就是抬头看（'look'）
   * - `tidy`：被扔过、拎过之后把自己收拾好，例如扶正回形针；缺省就不收拾，站着缓一缓
   * - `wakeSec`：醒来那个懒腰（'stretch'）要演多久，缺省 WAKE_SEC
   * - `peekUp`：从台面的上沿后面探出头来看看，再跳上来站好。一来就落在站长标了 `data-pawge-cue="peek"` 的台面上时这样亮相，
   *   每来一次只做一回；缺省就直接站在那儿。姿态要叫 PEEK_UP_POSE，同伴认得这个名字，等它亮完相再开口
   */
  readonly gestures?: { readonly poked?: LifeGesture | undefined; readonly tidy?: LifeGesture | undefined; readonly wakeSec?: number | undefined; readonly peekUp?: LifeGesture | undefined } | undefined;
  /** 气刚消、还没高兴起来那阵子的表情，缺省 'neutral'。平常就带着笑的宠物给一张不笑的，不然板着的脸会一下变成笑脸 */
  readonly coolingFace?: string | undefined;
  readonly random?: (() => number) | undefined;
}

/** 一个动作：姿势名与演一遍要多久（秒） */
export interface LifeGesture {
  readonly pose: string;
  readonly sec: number;
}

/** 默认活动配比：它是陪着看网页的，绝大多数时间安安静静待着，走动、表演与社交都是点缀 */
export const DEFAULT_BALANCE: Readonly<Record<ActivityKind, number>> = { rest: 0.88, move: 0.06, skill: 0.04, social: 0.02 };
/** 配比统计的时间常数（秒） */
export const BALANCE_WINDOW_SEC = 180;
/** 动过一次之后歇多久才再自己起意（秒）。一直有东西在动，访客没法读旁边的字 */
export const DEFAULT_PAUSE_SEC: readonly [number, number] = [25, 55];
/** 起了意，还没动身：先隔这么久再想别的（秒） */
const RETRY_SEC = 10;
/** 同伴停下之后再等这么久才轮到自己动：一只刚停另一只就动，看着还是没停过 */
export const PEER_HUSH_SEC = 6;
/** 回应访客（IntentDefinition.instant）不等那么久：同伴的动作一做完就轮到它 */
const PEER_BUSY_SEC = 0.5;
/** 滚完这么久（毫秒）之内同伴挪了地方，是页面带着它走，不算它自己在动 */
const SCROLL_CARRY_MS = 250;
/** 一出把戏大约演这么久（秒）：身子没说自己演完没有（ctx.performing）时才按它估 */
const CAST_SEC = 8;
/** 把戏演完，先站着收一收（秒），再跟同伴打招呼、再想下一件事 */
const AFTER_ACT_SEC = 2.4;
/** 演完那股劲（得意、高兴、受了惊）在脸上再留这么久（秒）。专心、好奇是演的时候的样子，不留 */
const AFTERGLOW_SEC = 4;
const ACTING_FACES: ReadonlySet<string> = new Set(['neutral', 'focused', 'curious', 'sleepy']);
/** 演过一出，这么兴奋：一时半会儿不犯困 */
const ACTED_AROUSAL = 32;
/** 去不成的地方，这么久（秒）不再想它：路不会一会儿一变，隔十几秒试一回只是白起意 */
export const LEAVE_ALONE_SEC = 240;
/** 起了意去哪儿，这么久（秒）还没动身，就是没去成 */
const SET_OUT_SEC = 0.5;
/** 一趟散步最多走这么久（秒） */
const STROLL_MAX_SEC = 25;
/** 配比偏差到分数倍率的增益，与倍率上下限 */
export const BALANCE_GAIN = 0.8;
export const BALANCE_MIN = 0.3;
export const BALANCE_MAX = 2.5;
/** 窄屏：走动配比的折扣（腾出来的给歇着） */
export const NARROW_PX = 600;
export const NARROW_MOVE_SCALE = 0.75;

/** Utility AI 决策周期：歇着的姿势也别几秒就换一个 */
export const TICK_MIN_SEC = 12;
export const TICK_MAX_SEC = 20;
/** 站在该让开的地方（留白区）时不等下一次起意，这么久以内就走（秒） */
const EVADE_WITHIN_SEC = 3;
/** 当前意图的迟滞加分与 Softmax 温度 */
export const HYSTERESIS = 0.12;
export const SOFTMAX_T = 0.12;
/** 同一非睡眠意图连续占用的上限（秒）：超过后该意图得分打三折，杜绝死循环 */
export const MAX_STREAK_SEC = 150;
/** 同伴问候距离与冷却 */
export const GREET_RANGE_PX = 260;
export const GREET_COOLDOWN_SEC = 600;
/** 同伴“久别重逢”的间隔 */
export const PEER_REUNION_MS = 86_400_000;
/** 台词冷却：任意两句之间至少隔这么久，避免话痨 */
export const LINE_COOLDOWN_SEC = 15;
export const DIZZY_SEC = 2.6;
/** 被叫醒、或者打了个盹起来之后，这么久（秒）不再闭眼 */
export const WAKE_PROTECT_SEC = 120;
export const HARD_THROW_SPEED = 1100;
export const GENTLE_RELEASE_SPEED = 500;
/** 在画面里站稳这么久（秒）再开口：初次见面的招呼、久别重逢的欢呼。刚落地就喊，访客还没看见它 */
export const HELLO_AFTER_LANDING_SEC = 1.2;
/** 刚说过别的话，隔这么久（秒）再打招呼 */
const HELLO_AFTER_LINE_SEC = 5;
/** 记忆刚被清空，隔这么久（秒）重新打一次初见的招呼：内核那句“记忆已清空”要说两秒半 */
export const HELLO_AFTER_CLEAR_SEC = 3.5;
/** 接过别的标签页交来的内驱以后，这么久（秒）以内才读完的盘上记忆算是旧的 */
const LATE_REREAD_SEC = 10;
/** 访客刚滚过页面这么久（毫秒）以内不打招呼：它正忙着找地方看 */
export const HELLO_SCROLL_QUIET_MS = 1500;
/** 同一页上另一只刚打过招呼：隔这么久（秒）再轮到自己，不接着又来一句 */
export const HELLO_APART_SEC = 26;
/** 对访客作出反应之后，这么久（秒，[最短, 最长]）不接着去忙自己的：站着，把那股情绪留在脸上 */
export const AFTER_REACTION_SEC: readonly [number, number] = [5, 8];
/** 手离开这么久（秒）以后，才算摸完了 */
export const PET_LINGER_SEC = 2.5;
/** 连点惹恼它之后，这么久（秒）以内再点，它就背过身去 */
export const SULK_WITHIN_SEC = 8;
const SULK_SEC = 4;
/** 背着身时又被点：再背这么久，不从头来一遍 */
const SULK_MORE_SEC = 2.5;
/** 拎着这么久（秒）再轻轻放下，才算“放下”；一碰就松手的不算 */
const CARRIED_SEC = 0.6;
/** 刚到一个新地方，这么久（秒）不犯困：夜里打开网页，它也先露个面 */
export const ARRIVE_AWAKE_SEC = 40;
/** 早于这个时刻（Unix 毫秒，2001 年）的不是日期：以前记的是“这一页打开了多久”，看不出上回什么时候来过 */
const REAL_DATE_MS = 1e12;
/** 醒来伸懒腰（秒） */
export const WAKE_SEC = 1.7;
/** 坐着被点，看过来以后还要接着坐：坐姿至少再摆这么久（秒），等得到下一个念头 */
const STAY_SEATED_SEC = 12;
/** 背对着同伴时，转过身来大约要这么久（秒），挥手的时间从转好了算；就在头顶、脚下（以身高计）的不用转 */
const TURN_SEC = 0.4;
const TURN_ASIDE = 0.3;
/** 招呼、欢呼（秒） */
const GREET_SEC = 2.6;
/**
 * 招呼是一来就打的：落了地、露着脸这么久（秒）还没机会开口，就不打了，先过自己的日子。坐下看了一会儿书又忽然跳起来欢呼，
 * 访客早就在读网页了，只会吓一跳。这之前先不忙自己的，不然刚要开口就坐下了
 */
export const WELCOME_WITHIN_SEC = 8;
/** 头顶挤满了字、说了也显示不出来：等这么久（秒）还没挪到空一点的地方，就只挥挥手；有同伴的多等一会儿，让头顶空着的那只来说 */
export const HELLO_ROOM_SEC = 4.5;
const HELLO_ROOM_PEER_SEC = 7;
/** 头顶挤满了字：站稳这么久（秒）还没有同伴先开口，就沿着台面挪到空一点的地方去打招呼 */
export const SEEK_ROOM_AFTER_SEC = 2.5;
/** 最多挪这么远（px），再远就不专门跑一趟；每隔 SEEK_STEP_PX 看一处 */
const SEEK_ROOM_PX = 640;
const SEEK_STEP_PX = 40;
/** 要挪的比这还远（px）：小跑过去，别让访客等 */
const SEEK_RUN_PX = 240;
/** 转个身头就换了一边：那一处左右这么宽都得放得下 */
const SEEK_SLACK_PX = 24;
/**
 * 气（怕）到这个份上就写在脸上，也不想玩、不想理人；要消到 CROSS_OUT 以下才算过去了。两条线隔得开：
 * 用力扔一回大约气半分钟，摸一摸消得快。只用一条线的话，刚过线就笑着去挥手，像什么也没发生过
 */
export const CROSS_IN = 45;
export const CROSS_OUT = 30;
/** 气过去以后，消到这么低以前都还闷着：不板脸了，也还没笑出来，不主动去招呼谁 */
export const COOLED = 18;
/** 心里暖着（刚被好好摸过）：到这个份上脸上就带着笑，凉到 GLOW_OUT 才收，不换个姿势就换了心情 */
const GLOW_IN = 45;
const GLOW_OUT = 35;
/** 拎着它、扔了它、戳恼了它以后，这么久（秒）以内那只手不好玩：不当成小虫去抓，也不为它耍把戏。只轻轻点了一下的短一些 */
const WARY_SEC = 30;
const WARY_TAP_SEC = 10;
/** 刚被拎起来、被晃着，这么久（秒）都是吃惊的脸；拎稳了就四下看 */
const HELD_STARTLED_SEC = 1.2;
/** 拎着它挪得比这还快（px/s）：在晃它 */
const SHAKEN_SPEED = 600;
/** 醒着懒腰、晕着的时候又被戳了这么多下：缓过来先恼 */
const OWED_POKES = 3;
/** 坐下、趴下要挪一小步才摆得好姿势：挪不出这么多个身高，都还算坐着 */
const TUCK = 0.6;
/** 正气着的，摸了这么久（秒）脸才松下来，还不笑 */
const SOFTEN_SEC = 0.9;
/** 哄得转回身来，看着人这么久（秒）；手还在身上的时候停着表 */
const SOFTENED_SEC = 1.6;
/** 扔得不重，也别接二连三：这么久（秒）以内又来一回的，从第二回起一回比一回气 */
const TOSSED_WITHIN_SEC = 45;
const TOSSED_ANNOYANCE = 18;
/** 脚下这儿站不了这么久（秒）了：不坐下、不躺下，不刚翻开书又得起来走 */
const SEAT_WORTH_SEC = 8;
/** 从窗口外面回来，先瞪（怯生生看）扔它的人这么久（秒），再收拾自己 */
const GLARE_SEC = 1.8;
/** 正歇着被网页带走、被挤开：站稳了、网页停了这么久（毫秒），看这么久（秒）自己到哪儿了，再接着歇 */
const SWEPT_QUIET_MS = 500;
const SWEPT_SETTLE_SEC = 0.25;
const SWEPT_LOOK_SEC = 1.1;
/** 出了画面这么久（秒）：是真的被带走了，不是脚在边上蹭了一下 */
const AWAY_SEC = 0.3;
/** 看清楚自己到了哪儿，再站这么久（秒，[最短, 最长]）就接着过日子，不用像回应人那样缓半天 */
const AFTER_LOOK_SEC: readonly [number, number] = [2, 3.5];
/** 脚下没了、被网页带走：这么久（秒）以内的都记着。头一回吃一惊，接连几回就烦了，不一遍遍从头吓起 */
const MISHAP_WITHIN_SEC = 45;
const MISHAP_AROUSAL = 30;
/** 摔下来一回、床没了一回、被滚走一回，各气多少；接连的一回比一回气 */
const MISHAP_ANNOYANCE = { slid: 12, bedGone: 20, away: 4 } as const;
/** 光是被滚走，最多烦到这儿：访客一屏一屏往下读是在用网页，不是在惹它，不板着脸、不拒绝访客请它演的把戏 */
const AWAY_ANNOYANCE_MAX = 20;
/** 看过一眼“身子要挪了”，结果一直没挪成：隔这么久才为同一处再看一眼 */
const STIR_AGAIN_SEC = 20;
/** 掉到别处站稳了，回头看看原来站的地方（秒） */
const LOOK_BACK_SEC = 1.4;
/** 身子就要自己挪开了：先看一眼是什么（秒），和身子等它的时间差不多长 */
const NOTICE_SEC = 0.9;
/** 挪了这么一点（px）：姿势散了，重新坐好就是，不用看 */
const NUDGED_PX = 3;
/** 走去看一样东西，到了站着看这么久（秒）再做别的 */
const ARRIVED_LOOK_SEC = 1.6;
/** 站着看完两眼，再站这么久（秒）就想下一件事，不干站着 */
const STAND_ABOUT_SEC = 2;
/** 朝同伴挥完手，看着它等它回应（秒） */
const AWAIT_ANSWER_SEC = 2.4;
/** 同伴朝我挥了手：等它挥完，看过去、笑一笑（秒）。隔了这么久（秒）还没轮到就算了 */
const ANSWER_SEC = 1.8;
const ANSWER_WITHIN_SEC = 4;
/** 掉出去又爬回来，四下看这么久（秒） */
const LOOK_AROUND_SEC = 1.6;
/** 同伴摔晕了，看着它这么久（秒） */
const WORRY_SEC = 2;
/** 轻轻放下，却掉下去、滑开这么多个身高：没放住 */
const SLIPPED = 1.6;
/** 落地后站稳这么久（秒）才接着作出反应：落在字上会先挪开一步 */
const STEADY_SEC = 0.15;
/** 走到了、落下来了，站定这么久（秒）再朝同伴挥手：不脚一沾地就转身招呼 */
const STAND_BEFORE_WAVE_SEC = 0.4;
/** 落地后吃惊的脸最多再挂这么久（秒）：已经走开了，就不愣那一下了 */
const STARTLED_SEC = 0.6;
/** 晕着走开、站定以后，至少再晕这么久（秒） */
const DIZZY_REST_SEC = 1.2;
/** 落在不能久站的地方：先原地晕这么久（秒），再气鼓鼓地走开，不一路晕着走 */
const REELING_SEC = 1.6;
/** 熟睡最长时长：到点无论如何醒来 */
export const MAX_SLEEP_SEC: number = 10 * 3600;
/** 被叫去睡的（不是自己困了）至少睡这么久：体力是满的，按体力算躺下就会醒 */
export const TOLD_SLEEP_SEC = 300;
/**
 * 自己犯困睡下的，至少也睡这么久（秒）；自己睡醒了，这么久之内不再犯困。早上和傍晚后作息半高不低：精神是满的（一躺下就算
 * 睡够），可又到了犯困的钟点（一起来就又想睡），没有这两条就会几秒钟睡着又醒一回，每回都伸懒腰、张望、说一句
 */
export const OWN_SLEEP_SEC = 240;
export const OWN_AWAKE_SEC = 300;
/**
 * 床滚出画面这么久（秒）、访客还在看这一页：自己醒过来跟上去，不一个人留在老远的地方。早一点就不跟：
 * 翻过去看一眼又翻回来的，它还睡在原处。被叫去睡的先睡满那一小觉
 */
export const FOLLOW_AFTER_SEC = 60;
/** 每只再各自多等一会儿（0 到这么久，秒）：两只睡在一处的，不在同一刻醒、一起跟过来 */
export const FOLLOW_SPREAD_SEC = 30;
/** 睡着时换了页（单页应用切路由）、床又不在画面里：多半已经不在了，这么久（秒）就跟过来 */
export const FOLLOW_NEW_PAGE_SEC = 8;
/** 换页后床在画面里一直好好的这么久（秒），就算它也在新的这一页上 */
const NEW_PAGE_SETTLED_SEC = 3;
/** 访客这么久（毫秒）没动过鼠标键盘、没滚过：人走开了，不用跟 */
const READER_AWAY_MS = 60_000;

type StepCtx = Parameters<MindAdapter['step']>[1];
type StepOut = ReturnType<MindAdapter['step']>;
type Platform = PageSnapshot['platforms'][number];

interface Pending {
  readonly decision: BrainDecision;
  readonly id: string;
  readonly say?: string | undefined;
  readonly sound?: SynthSoundPreset | undefined;
  /** 站稳了再做（在画外醒来的懒腰：等它跳回画面、落了地） */
  readonly landed?: boolean | undefined;
  /** 接着上一个反应做：等手上这个做完 */
  readonly next?: boolean | undefined;
  /** 做多久算做完（秒）；缺省看决定本身（holdOf） */
  readonly hold?: number | undefined;
}

/** 闭着眼打盹 */
function isNap(cur: Current | null): boolean {
  return cur?.decision.type === 'pose' && cur.decision.pose === 'lie' && cur.decision.expression === 'sleepy';
}

interface Current {
  readonly id: string;
  readonly decision: BrainDecision;
  t: number;
  readonly hold: number;
  readonly routine: RoutineRun | null;
  /** 要去哪儿的：动身没有 */
  moved?: boolean;
  /** 没去成（没有路、没处躲） */
  stuck?: boolean;
  /** 去跟同伴打招呼的：停在它的哪一边已经定了 */
  sided?: boolean;
}

/** 坐着、趴着的那个姿势，和它还摆得了多久（秒） */
interface Seat {
  readonly cur: Current;
  left: number;
  /** 坐下以后身子一共挪了多远（px） */
  strayed: number;
}

/**
 * 灵动大脑（蓝图 8.4）：四维内驱 + 五维性格 + 刺激池 + 作息 + 防往复记忆 + RoutineChain + 10 意图 Utility AI，
 * 按 P0（拖拽抛掷）> P1（离屏回归 / 安全让路）> P2（手势反馈、同伴社交、hostCue、重逢）> P3（习惯链、巡逻、睡眠、技能）仲裁。
 */
export class LifeMind implements MindAdapter {
  readonly #p: Personality;
  readonly #curve: ScheduleCurve;
  readonly #heightPx: number;
  readonly #paintBox: { readonly above: number; readonly halfWidth: number };
  readonly #favoriteFixed: PlatformSemantic | null;
  readonly #interests: Partial<Readonly<Record<PlatformSemantic, number>>>;
  readonly #intents: ReadonlyArray<IntentDefinition>;
  readonly #evade: IntentDefinition | undefined;
  readonly #routines: ReadonlyArray<RoutineChain>;
  readonly #reunionMs: number;
  readonly #poked: LifeGesture | null;
  readonly #tidy: LifeGesture | null;
  readonly #coolingFace: string;
  readonly #wakeSec: number;
  readonly #peekUp: LifeGesture | null;
  readonly #random: () => number;
  readonly #balance: Readonly<Record<ActivityKind, number>>;
  readonly #pauseRange: readonly [number, number];
  /** 还要安静待多久才能自己起意动一动 */
  #pause = 0;
  /** 正动着（走、表演、打招呼）：歇脚的时间已经定好，停下再倒数 */
  #busy = false;
  /** 同伴正忙着（在走、在表演），或刚停下不久：还要等多久才轮到自己 */
  #hush = 0;
  /** 同伴手上正有动作（在走、在演、在打招呼）：连回应访客也等它做完，不两只一起动 */
  #peerBusy = 0;
  #followLag = 0;
  /** 上一次自己开演的时刻 */
  #castAt = -Infinity;
  /** 身子这会儿正演着把戏；null：身子没说 */
  #performing: boolean | null = null;
  /** 身子上一次演着把戏的时刻 */
  #actedAt = -Infinity;
  /** 身子正坐着、读着、趴着：点它、摸它不用站起来，想去的地方去不了也接着坐 */
  #seat: Seat | null = null;
  /** 坐着的时候身子自己跳到了别处（网页滚了），落地还接着坐 */
  #hopped = false;
  /** 起这个念头之前连着在做什么：没去成就当没起过 */
  #streakBefore: { id: string; since: number } | null = null;
  /** 去不成的地方：到什么时候为止不想它，当时它在窗口里多高 */
  readonly #outOfReach = new Map<EntityId, { readonly until: number; readonly y: number }>();
  /** 看得见的地方刚才都去不成 */
  #nowhere = false;
  /** 这一帧的台面 */
  #platforms: PageSnapshot['platforms'] = [];
  /** 正走过去跟它打招呼的同伴 */
  #callOn: string | null = null;
  /** 上一帧各个同伴在哪儿：看它是不是在动 */
  readonly #peerAt = new Map<string, { readonly x: number; readonly y: number }>();
  /** 最近一段时间里四类活动各占多少（指数滑动平均） */
  #share: Record<ActivityKind, number>;
  /** 各意图 / 习惯链最近一次开始的时刻（冷却用） */
  readonly #started = new Map<string, number>();
  /** 上一帧在问候范围内的同伴：只在“碰面”那一刻打招呼 */
  #nearPeers = new Set<string>();

  #drives: Drives = { ...INITIAL_DRIVES };
  #ledger: AffinityLedger = freshLedger(0);
  #stimuli: Stimuli = { arousal: 0, annoyance: 0, warmth: 0 };
  #semanticCounts: Partial<Record<PlatformSemantic, number>> = {};
  #peerMemory: Record<string, number> = {};
  #reunions = 0;
  readonly #explore = new ExploreMemory();

  #nowMs = 0;
  #t = 0;
  #tick = 1;
  #current: Current | null = null;
  #streak: { id: string; since: number } | null = null;
  #pending: Pending[] = [];
  #asleep = false;
  /** 这一觉是被叫去睡的 */
  #told = false;
  #sleptSec = 0;
  /** 这一觉里换了页，之后床在画面里待了多久（秒）；没换过、或换完床还好好地在，是 null */
  #newPage: number | null = null;
  #wakeProtect = 0;
  /** 松了手，还没落地：落地以后是晕、是愣一下、还是收拾收拾自己；'back' 是被扔出了窗口、'fell' 是自己从底边掉了出去，又回来的 */
  #landing: 'dizzy' | 'bumped' | 'putDown' | 'back' | 'fell' | 'slid' | null = null;
  /** 松手那一刻在哪儿：落的地方差得远，就不是放好了，是没放住 */
  #letGoAt = { x: 0, y: 0 };
  /** 拎了好一会儿才放下的，不是碰了一下 */
  #carried = false;
  /** 这一回从什么时候开始摸的 */
  #strokedAt = 0;
  /** 正替哪只摔晕了的同伴担心：看过去一回就够了 */
  #worriedFor: string | null = null;
  /** 还在气头上（怕生的是还在害怕）：脸上、挑什么事做都带着，见 CROSS_IN */
  #cross = false;
  /** 气刚过去，还闷着（COOLED） */
  #cooling = false;
  /** 心里正暖着（GLOW_IN） */
  #glow = false;
  /** 拎在手里 */
  #held = false;
  #shakenAt = -Infinity;
  /** 睡着的时候被拎走的 */
  #dozy = false;
  /** 醒着懒腰、晕着的时候又被戳了几下：先记着 */
  #owed = 0;
  /** 正歇着，身子却被挪走了多远（px）；从半空、墙上走的算 Infinity */
  #swept = 0;
  /** #swept 是从摆这个姿势算起的 */
  #sweptFrom: BrainDecision | null = null;
  /** 被网页带出了画面，还没回来站稳 */
  #away = false;
  /** 身子报了要自己挪开（LocomotionSnapshot.stirring），已经看过一眼了：挪完不用再四下张望 */
  #stirred = false;
  /** 上一回身子说要挪是什么时候（#t） */
  #stirAt = -Infinity;
  /** 上一次站着四下张望是什么时候 */
  #lookedAt = -Infinity;
  /** 访客把它放在哪儿了：松手、还没落稳是 'falling'；落稳了是脚下那块；自己离开了、又被拎起来了是 null */
  #putOn: EntityId | 'falling' | null = null;
  /** 上一次脚还没沾地的时刻 */
  #airborneAt = -Infinity;
  /** 最近几回被网页折腾是什么时候 */
  #mishaps: number[] = [];
  /** 身子把睡着的它叫起来的时刻 */
  #rousedAt = -Infinity;
  /** 刚对人作出反应、刚打过招呼：这之前不接着去招呼别人、不耍把戏 */
  #calmUntil = -Infinity;
  /** 哪只同伴朝我挥了手，什么时候 */
  #wavedAtBy: { readonly slotId: string; at: number } | null = null;
  /** 到这时候为止，那只手不好玩（WARY_SEC） */
  #waryUntil = -Infinity;
  /** 落了地、还没站稳，已经走了多久（秒） */
  #staggered = 0;
  #dizzy = 0;
  #reaction: { expr: string; t: number } | null = null;
  #taps: number[] = [];
  /** 被连点惹恼的时刻 */
  #crossAt = -Infinity;
  #grabbedAt = 0;
  #lastPetAt = -Infinity;
  /** 手还在它身上（或刚离开）：还要多久（秒）才算摸完 */
  #petting = 0;
  /** 正生着气，已经让人摸得松了脸：手离开也不再板回去。再惹它一下就不算了 */
  #soothed = false;
  /** 扔得不重的那几回，各是什么时候 */
  #tossed: number[] = [];
  /** 在画面里站稳了多久（秒） */
  #settledSec = 0;
  /** 同伴上一次挥手的时刻 */
  #peerWavedAt = -Infinity;
  #lastLineAt = -Infinity;
  /** 上一次接过别的标签页交来的内驱 */
  #adoptedAt = -Infinity;
  #greeted = new Map<string, number>();
  #typing = false;
  #routeEpoch = -1;
  #lastAnchor: EntityId | null = null;
  #firstMeet = false;
  #roomToSpeak: StepCtx['roomToSpeak'];
  /** 为了打招呼已经挪过一回地方（没有合适的也算）：不来回找 */
  #soughtRoom = false;
  /** 刚来，还没露过面：从上一页、别的标签页过来的也算 */
  #entering = false;
  /** 一来到现在，脸露在外面、转得过身来有多久了（秒） */
  #here = 0;
  #reunionPending = false;
  #cueTarget: EntityId | null = null;
  #scores: Array<{ id: string; score: number }> = [];

  constructor(config: LifeMindConfig = {}) {
    this.#p = normalizePersonality(config.personality);
    this.#curve = scheduleCurve(config.schedule ?? 'balanced');
    this.#heightPx = config.heightPx ?? 72;
    this.#paintBox = config.paintBox ?? { above: 1, halfWidth: 0.375 };
    this.#favoriteFixed = config.favoriteSemantic ?? null;
    this.#interests = config.interests ?? {};
    const disabled = new Set<string>(config.disableIntents ?? []);
    this.#intents = [...BUILTIN_INTENTS.filter((i) => !disabled.has(i.id)), ...(config.intents ?? [])];
    this.#evade = this.#intents.find((i) => i.id === 'evadeAvoidZone');
    this.#routines = [...(config.builtinRoutines === false ? [] : BUILTIN_ROUTINES), ...(config.routines ?? [])];
    this.#reunionMs = (config.reunionAfterHours ?? 4) * 3_600_000;
    this.#poked = config.gestures?.poked ?? null;
    this.#tidy = config.gestures?.tidy ?? null;
    this.#coolingFace = config.coolingFace ?? 'neutral';
    this.#wakeSec = config.gestures?.wakeSec ?? WAKE_SEC;
    this.#peekUp = config.gestures?.peekUp ?? null;
    const random = config.random;
    this.#random = random ?? (() => Math.random());
    this.#followLag = this.#random() * FOLLOW_SPREAD_SEC;
    const b = { ...DEFAULT_BALANCE, ...config.balance };
    const total = b.rest + b.move + b.skill + b.social;
    this.#balance = total > 0 ? { rest: b.rest / total, move: b.move / total, skill: b.skill / total, social: b.social / total } : DEFAULT_BALANCE;
    this.#share = { ...this.#balance };
    this.#pauseRange = config.pauseSec ?? DEFAULT_PAUSE_SEC;
    this.#pause = this.#nextPause();
  }

  // ───────────── 记忆 ─────────────

  restoreMemory(data: unknown, nowMs: number): void {
    const mem = parseMemory(data);
    this.#nowMs = nowMs;
    this.#resetTransient();
    this.#entering = true;
    if (!mem) {
      this.#drives = { ...INITIAL_DRIVES };
      this.#ledger = freshLedger(nowMs);
      this.#semanticCounts = {};
      this.#peerMemory = {};
      this.#reunions = 0;
      this.#firstMeet = true;
      return;
    }
    this.#recall(mem, nowMs);
  }

  refreshMemory(data: unknown, nowMs: number): void {
    const mem = parseMemory(data);
    if (!mem) return;
    this.#nowMs = nowMs;
    // 刚接过别的标签页当面交来的内驱：盘上的是交接以前存的，读得再晚也不拿旧的盖掉新的
    const live = this.#t - this.#adoptedAt < LATE_REREAD_SEC ? { ...this.#drives } : null;
    this.#recall(mem, nowMs);
    if (live !== null) this.#takeDrives(live);
  }

  #recall(mem: MindMemoryV1, nowMs: number): void {
    this.#drives = { ...mem.drives };
    this.#ledger = { peak: mem.affinityPeak, lastInteractionMs: mem.lastInteractionMs, decayedDays: mem.decayedDays };
    this.#semanticCounts = { ...mem.semanticCounts };
    this.#peerMemory = { ...mem.peers };
    this.#reunions = mem.reunions;
    // 以前的记忆里记的不是日期：上回是什么时候不知道，当作刚刚，不当成几十年没来
    if (nowMs >= REAL_DATE_MS) {
      if (mem.lastInteractionMs < REAL_DATE_MS) this.#ledger = { ...this.#ledger, lastInteractionMs: nowMs, decayedDays: 0 };
      for (const [id, at] of Object.entries(this.#peerMemory)) if (at < REAL_DATE_MS) this.#peerMemory[id] = nowMs;
    }
    const offlineMs = nowMs >= REAL_DATE_MS && mem.lastSeenMs < REAL_DATE_MS ? 0 : nowMs - mem.lastSeenMs;
    catchUpOffline(this.#drives, this.#ledger, offlineMs / 1000, nowMs);
    if (offlineMs >= this.#reunionMs) {
      this.#reunionPending = true;
      this.#here = 0;
      this.#reunions++;
    }
  }

  serializeMemory(nowMs: number): unknown {
    const r = (v: number): number => Math.round(v * 1000) / 1000;
    const mem: MindMemoryV1 = {
      v: 1,
      drives: { energy: r(this.#drives.energy), mood: r(this.#drives.mood), affinity: r(this.#drives.affinity), curiosity: r(this.#drives.curiosity) },
      affinityPeak: r(Math.max(this.#ledger.peak, this.#drives.affinity)),
      lastInteractionMs: Math.round(this.#ledger.lastInteractionMs),
      decayedDays: this.#ledger.decayedDays,
      lastSeenMs: Math.round(nowMs),
      semanticCounts: { ...this.#semanticCounts },
      peers: { ...this.#peerMemory },
      reunions: this.#reunions,
    };
    return mem;
  }

  /** 漫游入场接上另一个标签页的实时内驱（蓝图 6.2）；好感峰值随之更新，不触发久别重逢 */
  adoptLiveDrives(drives: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number }, annoyance = 0): void {
    const ok = (v: number): boolean => Number.isFinite(v);
    if (!ok(drives.energy) || !ok(drives.mood) || !ok(drives.affinity) || !ok(drives.curiosity)) return;
    this.#takeDrives({ energy: clamp100(drives.energy), mood: clamp100(drives.mood), affinity: clamp100(drives.affinity), curiosity: clamp100(drives.curiosity) });
    this.#adoptedAt = this.#t;
    this.#entering = true;
    // 在上一页惹的气还没消：到了这一页接着绷着脸，慢慢消
    if (Number.isFinite(annoyance)) {
      this.#stimuli.annoyance = Math.max(this.#stimuli.annoyance, clamp100(annoyance));
      this.#cooling = this.#stimuli.annoyance > COOLED;
    }
  }

  #takeDrives(drives: Drives): void {
    this.#drives = drives;
    this.#ledger.peak = Math.max(this.#ledger.peak, drives.affinity);
  }

  resetMemory(): void {
    this.#drives = { ...INITIAL_DRIVES };
    this.#ledger = freshLedger(this.#nowMs);
    this.#semanticCounts = {};
    this.#peerMemory = {};
    this.#reunions = 0;
    this.#resetTransient();
    this.#firstMeet = true;
    // 是访客刚清空的：先让他看完“记忆已清空”那句，再重新认识
    this.#lastLineAt = HELLO_AFTER_CLEAR_SEC - HELLO_AFTER_LINE_SEC;
  }

  #resetTransient(): void {
    this.#stimuli = { arousal: 0, annoyance: 0, warmth: 0 };
    this.#t = 0;
    this.#tick = 1;
    this.#current = null;
    this.#streak = null;
    this.#pending = [];
    this.#streakBefore = null;
    this.#asleep = false;
    this.#told = false;
    this.#sleptSec = 0;
    this.#newPage = null;
    this.#wakeProtect = ARRIVE_AWAKE_SEC;
    this.#landing = null;
    this.#cross = false;
    this.#cooling = false;
    this.#glow = false;
    this.#held = false;
    this.#shakenAt = -Infinity;
    this.#dozy = false;
    this.#owed = 0;
    this.#waryUntil = -Infinity;
    this.#swept = 0;
    this.#away = false;
    this.#stirred = false;
    this.#stirAt = -Infinity;
    this.#lookedAt = -Infinity;
    this.#airborneAt = -Infinity;
    this.#mishaps = [];
    this.#rousedAt = -Infinity;
    this.#calmUntil = -Infinity;
    this.#wavedAtBy = null;
    this.#staggered = 0;
    this.#dizzy = 0;
    this.#reaction = null;
    this.#taps = [];
    // 表从头走起，记着“上回是几点”的也得一起清掉：不然要等表走过那个点，摸它不算数、话也不说
    this.#crossAt = -Infinity;
    this.#grabbedAt = 0;
    this.#lastPetAt = -Infinity;
    this.#lastLineAt = -Infinity;
    this.#adoptedAt = -Infinity;
    this.#petting = 0;
    this.#soothed = false;
    this.#tossed = [];
    this.#settledSec = 0;
    this.#peerWavedAt = -Infinity;
    this.#soughtRoom = false;
    this.#here = 0;
    this.#greeted.clear();
    this.#firstMeet = false;
    this.#reunionPending = false;
    this.#cueTarget = null;
    this.#share = { ...this.#balance };
    this.#started.clear();
    this.#nearPeers.clear();
    this.#pause = this.#nextPause();
    this.#busy = false;
    this.#hush = 0;
    this.#peerBusy = 0;
    this.#castAt = -Infinity;
    this.#performing = null;
    this.#actedAt = -Infinity;
    this.#seat = null;
    this.#outOfReach.clear();
    this.#callOn = null;
    this.#peerAt.clear();
  }

  // ───────────── 外部输入：交互响应表（蓝图 8.4 第 2 条） ─────────────

  onInteraction(event: StageInteractionEvent, loco: LocomotionSnapshot): void {
    const d = this.#drives;
    const now = this.#nowMs;
    const wasAsleep = this.#asleep;
    switch (event.type) {
      case 'tap': {
        d.energy = clamp100(d.energy + 0.5);
        d.curiosity = clamp100(d.curiosity + 4);
        addAffinity(d, this.#ledger, 0.3, now);
        bump(this.#stimuli, 'arousal', 15);
        if (wasAsleep) {
          d.mood = clamp100(d.mood + 2);
          bump(this.#stimuli, 'annoyance', 8);
          this.#wake('line.wake');
          break;
        }
        // 懒腰还没伸完、正晕着：先把这一件做完，戳它的先记着
        if (this.#recovering()) {
          this.#owe();
          break;
        }
        this.#dropNext();
        this.#poke({ x: event.x, y: event.y });
        break;
      }
      case 'doubleTap':
        if (!wasAsleep) {
          if (this.#recovering()) {
            this.#owe();
            break;
          }
          // 正生着气、或者三秒里已经戳了它三下：这不是请它演，是又戳了它一下
          this.#taps = this.#taps.filter((t) => this.#t - t < 3);
          if (this.#cross || this.#taps.length >= 3) {
            this.#dropNext();
            this.#poke({ x: event.x, y: event.y });
            break;
          }
          this.#taps.push(this.#t);
          // 点的那一出已经在演了
          if (this.#performing === true && this.#current?.decision.type !== 'castSkill') break;
        }
        d.energy = clamp100(d.energy + 1);
        d.mood = clamp100(d.mood + 5);
        d.curiosity = clamp100(d.curiosity + 6);
        addAffinity(d, this.#ledger, 0.6, now);
        bump(this.#stimuli, 'warmth', 25);
        if (wasAsleep) {
          // 熟睡时双击只唤醒（招牌技能由 createModularPet 点播）
          this.#wake('line.wake');
        } else {
          // 头一下点出来的那个反应作罢，接着演把戏
          if (this.#current?.id === 'tapLook') this.#current = null;
          this.#pending = this.#pending.filter((p) => p.id !== 'tapLook');
          this.#seat = null;
          this.#react('happy', 1.5);
        }
        break;
      case 'pet': {
        // 手还在身上：一直是舒服的样子，手离开一会儿才收。睡着的不醒，闭着眼笑一笑
        // 正生着气：摸着摸着才消，消了再陶醉，不一碰就换一张脸
        // 正晕着、懒腰伸到一半：手上的暖意先记着，那一件做完再说
        const sore = this.#cross && !wasAsleep;
        const midway = !wasAsleep && this.#recovering();
        if (this.#petting <= 0) this.#strokedAt = this.#t;
        if (!wasAsleep) this.#petting = PET_LINGER_SEC;
        if (!sore && !midway) {
          this.#react('love', wasAsleep ? 1.5 : PET_LINGER_SEC);
          // 摸到陶醉，就是和好了：手一离开不又闷起来，再轻轻戳一下也不翻旧账、背过身去
          this.#stimuli.annoyance = Math.min(this.#stimuli.annoyance, COOLED);
          if (!wasAsleep) this.#crossAt = -Infinity;
          // 站着、走着的停下来享受；坐着、读着的不用起来，换一张脸就够了
          if (!wasAsleep && this.#current?.id !== 'petted' && !this.#pending.some((p) => p.id === 'petted') && this.#seat === null && loco.stance === 'grounded') {
            this.#dropNext();
            this.#push({ id: 'petted', decision: { type: 'pose', pose: 'idle', expression: 'love', gaze: null, durationSec: PET_LINGER_SEC }, say: this.#random() < 0.35 ? 'line.petted' : undefined, sound: 'purr' });
          }
        }
        // 按秒结算：摸摸事件可能每帧都来
        if (this.#t - this.#lastPetAt < 1) break;
        this.#lastPetAt = this.#t;
        const k = Math.min(1, Math.max(0, event.intensity));
        d.energy = clamp100(d.energy + 0.5);
        d.mood = clamp100(d.mood + 6 * k);
        d.curiosity = clamp100(d.curiosity - 2);
        addAffinity(d, this.#ledger, 1.2 * k, now);
        bump(this.#stimuli, 'warmth', 30);
        bump(this.#stimuli, 'annoyance', sore ? -14 : -20);
        if (wasAsleep) {
          // 熟睡时轻抚不吵醒，只打呼噜
          this.#pending.push({ id: 'purr', decision: { type: 'sleep' }, sound: 'purr' });
        }
        break;
      }
      case 'grabStart':
        d.energy = clamp100(d.energy - 1);
        d.curiosity = clamp100(d.curiosity + 2);
        addAffinity(d, this.#ledger, 0.2, now);
        bump(this.#stimuli, 'arousal', 35);
        if (wasAsleep) this.#wakeProtect = Math.max(this.#wakeProtect, WAKE_PROTECT_SEC);
        this.#dozy = wasAsleep;
        this.#asleep = false;
        this.#current = null;
        this.#seat = null;
        this.#petting = 0;
        this.#landing = null;
        this.#grabbedAt = this.#t;
        // 拎起来了就不算站稳：站着才打的招呼，不在半空里打
        this.#settledSec = 0;
        this.#putOn = null;
        this.#waryUntil = this.#t + WARY_SEC;
        this.#dropNext();
        this.#reaction = null;
        this.#held = true;
        break;
      case 'throwRelease': {
        const speed = Math.hypot(event.vx, event.vy);
        this.#letGoAt = { x: loco.x, y: loco.y };
        this.#putOn = 'falling';
        this.#held = false;
        this.#waryUntil = this.#t + WARY_SEC;
        if (speed >= HARD_THROW_SPEED) {
          d.energy = clamp100(d.energy - 4);
          d.mood = clamp100(d.mood - 12);
          d.curiosity = clamp100(d.curiosity - 5);
          addAffinity(d, this.#ledger, -1.5, now);
          // 气得久一点：晕完了、收拾好了，脸上还看得出来
          bump(this.#stimuli, 'annoyance', 70);
          this.#soothed = false;
          this.#landing = 'dizzy';
          this.#putOn = null;
        } else if (speed >= GENTLE_RELEASE_SPEED) {
          // 一回是没拿稳；没一会儿又来，就是拿它扔着玩，一回比一回气
          this.#tossed = [...this.#tossed.filter((t) => this.#t - t < TOSSED_WITHIN_SEC), this.#t];
          const again = this.#tossed.length - 1;
          if (again > 0) {
            bump(this.#stimuli, 'annoyance', TOSSED_ANNOYANCE * again);
            this.#soothed = false;
          }
          this.#landing = 'bumped';
        } else {
          bump(this.#stimuli, 'arousal', -10);
          this.#carried = this.#t - this.#grabbedAt >= CARRIED_SEC;
          this.#landing = 'putDown';
        }
        break;
      }
      case 'hoverStart':
      case 'hoverEnd':
      case 'dragMove':
        break;
      default:
        break;
    }
  }

  /**
   * 被点了一下：头三下是吓一跳、凑过去看；三秒内第四下就恼了；恼了以后还点，就背过身去，
   * 再点只是背得久一点，不又转回来看。怕生的不恼，改成害羞。
   * 坐着、读着、插在卡片里的，头三下不站起来：身子不动，吃一惊、看过来，看完接着坐
   */
  #poke(at: { readonly x: number; readonly y: number }): void {
    const d = this.#drives;
    const cross = this.#crossFace();
    this.#waryUntil = Math.max(this.#waryUntil, this.#t + WARY_TAP_SEC);
    this.#unsoothe();
    if (this.#t - this.#crossAt < SULK_WITHIN_SEC) {
      this.#crossAt = this.#t;
      bump(this.#stimuli, 'annoyance', 8);
      const cur = this.#current;
      const sulking = cur?.id === 'sulk';
      if ((sulking && cur.hold - cur.t >= SULK_MORE_SEC) || this.#pending.some((p) => p.id === 'sulk')) return;
      this.#push({ id: 'sulk', decision: { type: 'pose', pose: 'turnAway', expression: cross, gaze: null, durationSec: sulking ? SULK_MORE_SEC : SULK_SEC }, next: !sulking });
      return;
    }
    this.#taps = this.#taps.filter((t) => this.#t - t < 3);
    this.#taps.push(this.#t);
    if (this.#taps.length >= 4) {
      this.#react(cross, 2);
      this.#fedUp();
      return;
    }
    if (this.#taps.length < 3) d.mood = clamp100(d.mood + 2);
    this.#react(this.#p.shy > 0.7 ? 'shy' : 'surprised', 0.7);
    const seat = this.#seat?.cur.decision;
    const sec = this.#poked?.sec ?? 1.5;
    const pose = seat?.type === 'pose' ? { pose: seat.pose, durationSec: sec + STAY_SEATED_SEC } : { pose: this.#poked?.pose ?? 'look', durationSec: sec };
    this.#push({ id: 'tapLook', decision: { type: 'pose', expression: this.#p.shy > 0.7 ? 'shy' : 'curious', gaze: at, ...pose }, hold: sec });
  }

  /** 摸着摸着又戳一下：软下来的心不算了，要从头哄起 */
  #unsoothe(): void {
    this.#soothed = false;
    this.#petting = 0;
    this.#strokedAt = this.#t;
  }

  /** 被戳恼了：耸肩（怕生的背过身去）。next：等手上这一件做完 */
  #fedUp(next = false): void {
    const shy = this.#p.shy > 0.6;
    this.#taps = [];
    this.#soothed = false;
    this.#crossAt = this.#t;
    this.#waryUntil = this.#t + WARY_SEC;
    this.#drives.mood = clamp100(this.#drives.mood - 10);
    // 够它气上七八秒：耸完肩站在那儿，脸上还是气的
    bump(this.#stimuli, 'annoyance', 55);
    // 比这一步多摆一会儿：接着要背过身去的（sulk）接得上，不先转回来露一下正脸
    this.#push({ id: 'pokedAnnoyed', decision: { type: 'pose', pose: shy ? 'turnAway' : 'shrug', expression: this.#crossFace(), gaze: null, durationSec: 1.6 }, hold: 1.4, say: 'line.poked.annoyed', next });
  }

  /** 身子上的事还没完：刚被叫醒正伸懒腰、摔得正晕、扔出去还没落稳。谁来戳、来摸、来请都得等它完 */
  #recovering(): boolean {
    const cur = this.#current;
    return this.#landing !== null || (cur !== null && BODY_IDS.has(cur.id) && cur.t < cur.hold) || this.#pending.some((p) => BODY_IDS.has(p.id));
  }

  /** 身子上的事没完又被戳：动作不断，记在账上；戳多了，缓过来先恼一下 */
  #owe(): void {
    this.#unsoothe();
    bump(this.#stimuli, 'annoyance', 8);
    if (++this.#owed === OWED_POKES) this.#fedUp(true);
  }

  receptive(): boolean {
    return !this.#asleep && !this.#cross && this.#stimuli.annoyance <= CROSS_IN && !this.#recovering();
  }

  sleep(): void {
    this.#asleep = true;
    this.#sleptSec = 0;
    this.#newPage = null;
    this.#told = true;
    this.#current = null;
    this.#seat = null;
    this.#pending.length = 0;
    // 刚被扔出去、正晕着就让它睡：落了地接着睡，不起来瞪一眼再闭着眼站在那儿
    this.#landing = null;
    this.#reaction = null;
    this.#dizzy = 0;
    this.#dozy = false;
    this.#owed = 0;
  }

  refused(decision: BrainDecision): void {
    const cur = this.#current;
    const mine = cur?.decision;
    if (decision.type === 'navigate') this.#leaveAlone(decision.targetPlatformId);
    // 外接大脑的主意也会没去成：那不是手上这一件
    if (cur === null || mine?.type !== decision.type || (mine.type === 'navigate' && decision.type === 'navigate' && mine.targetPlatformId !== decision.targetPlatformId)) return;
    cur.stuck = true;
  }

  wake(stay = false): void {
    if (stay) this.#wakeProtect = Math.max(this.#wakeProtect, WAKE_PROTECT_SEC);
    if (!this.#asleep) return;
    this.#rousedAt = this.#t;
    this.#asleep = false;
    this.#current = null;
  }

  onHostCue(_cue: string, platformId: EntityId | null): void {
    // hostCue 彩蛋属 P2：站长指定的平台就走过去，到了欢呼；没有平台就原地挥手
    this.#wake(null);
    if (platformId !== null) {
      this.#cueTarget = platformId;
      this.#pending.push({ id: 'hostCue', decision: { type: 'navigate', targetPlatformId: platformId, speed: 'walk', expression: 'curious', viaOffscreen: true } });
    } else this.#pending.push({ id: 'hostCue', decision: { type: 'pose', pose: 'wave', expression: 'happy', gaze: null, durationSec: 2 }, sound: 'chirp' });
  }

  /** “我眯一会儿”：有时候说，有时候不说 */
  #nightLine(): string | null {
    return this.#random() < 0.5 ? 'line.sleep' : null;
  }

  // ───────────── 帧推进 ─────────────

  step(dt: number, ctx: StepCtx): StepOut {
    this.#t += dt;
    this.#roomToSpeak = ctx.roomToSpeak;
    this.#performing = ctx.performing ?? null;
    if (ctx.acted != null) {
      bump(this.#stimuli, 'arousal', ACTED_AROUSAL);
      if (!ACTING_FACES.has(ctx.acted)) this.#react(ctx.acted, AFTERGLOW_SEC);
    }
    if (ctx.performing === true) this.#actedAt = this.#t;
    this.#nowMs += dt * 1000;
    const snap = ctx.snapshot;
    this.#platforms = snap.platforms;
    this.#explore.sync(snap.routeEpoch);
    const c = this.#curve(ctx.localHour);
    const loco = ctx.loco;
    const signals = snap.signals;

    // 用户打字：好感缓慢累积、好奇心下降一次（开始打字那一刻）
    if (signals.isTyping && !this.#typing) this.#drives.curiosity = clamp100(this.#drives.curiosity - 3);
    this.#typing = signals.isTyping;
    if (this.#typing) addAffinity(this.#drives, this.#ledger, 0.02 * dt, this.#nowMs);

    // 切新路由：好奇心瞬时 +12，偶尔感叹一句
    let routeChanged = false;
    if (this.#routeEpoch !== snap.routeEpoch) {
      if (this.#routeEpoch >= 0) {
        routeChanged = true;
        this.#drives.curiosity = clamp100(this.#drives.curiosity + 12);
        // 睡着了不为换页面起来看：有的网站滚一滚就改一次地址，起来看一眼就没人叫它再躺下，闭着眼站到天亮
        if (this.#asleep) this.#newPage = 0;
        else if (this.#random() < 0.3 + this.#p.curious * 0.4) this.#pending.push({ id: 'routeNew', decision: { type: 'pose', pose: 'look', expression: 'curious', gaze: null, durationSec: 1.5 }, say: 'line.route.new' });
      }
      this.#routeEpoch = snap.routeEpoch;
    }

    const moving = Math.abs(loco.vx) > 5 || loco.stance !== 'grounded' || loco.inTransit;
    const activity: Activity = this.#asleep ? 'sleep' : this.#current?.decision.type === 'pose' && this.#current.decision.pose === 'lie' ? 'nap' : moving ? 'move' : 'still';
    evolveDrives(this.#drives, dt, activity, c, this.#p, !moving && !this.#asleep, routeChanged || signals.routeJustChanged);
    this.#trackShare(dt, moving);
    this.#trackQuiet(dt, moving, ctx.peers, signals.msSinceScroll < SCROLL_CARRY_MS);
    settleAffinity(this.#drives, this.#ledger, this.#nowMs);
    decayStimuli(this.#stimuli, dt);
    // 访客点名要看，它也演了：算是和好了
    if (this.#performing === true && (this.#cross || this.#cooling) && this.#current?.decision.type !== 'castSkill') this.#stimuli.annoyance = Math.min(this.#stimuli.annoyance, COOLED);
    const wasCross = this.#cross;
    this.#cross = this.#stimuli.annoyance > (this.#cross ? CROSS_OUT : CROSS_IN);
    this.#cooling = (this.#cooling || wasCross) && !this.#cross && this.#stimuli.annoyance > COOLED;
    this.#glow = this.#stimuli.warmth > (this.#glow ? GLOW_OUT : GLOW_IN);
    this.#held = loco.stance === 'dragged';
    if (this.#current?.decision.type === 'pose' && this.#current.decision.pose === 'look') this.#lookedAt = this.#t;
    if (loco.stance !== 'grounded') this.#airborneAt = this.#t;
    if (this.#putOn === 'falling') {
      // 掉出了画面、自己回来的，站哪儿是它自己挑的
      if (loco.flung != null) this.#putOn = null;
      else if (loco.stance === 'grounded') this.#putOn = loco.anchorPlatformId;
    } else if (this.#putOn !== null && loco.stance === 'grounded' && loco.anchorPlatformId !== this.#putOn) {
      // 在原地蹦一下（叫它、躲菜单）还落回来的不算离开
      this.#putOn = null;
    }
    if (this.#held && Math.hypot(loco.vx, loco.vy) > SHAKEN_SPEED) this.#shakenAt = this.#t;
    if (this.#owed > 0 && !this.#recovering()) this.#owed = 0;
    this.#wakeProtect = Math.max(0, this.#wakeProtect - dt);
    this.#dizzy = Math.max(0, this.#dizzy - dt);
    if (this.#reaction) {
      this.#reaction.t -= dt;
      if (this.#reaction.t <= 0) this.#reaction = null;
    }
    this.#petting = Math.max(0, this.#petting - dt);
    this.#settledSec = loco.stance === 'grounded' && !loco.inTransit && loco.peekOccluderId === null && Math.abs(loco.vx) <= 5 && loco.offscreenDurationSec === 0 ? this.#settledSec + dt : 0;
    if (this.#asleep) this.#sleptSec += dt;
    // 换了页、床还一直好好地在画面里：不算丢了。地址往往先变、内容晚一点才换，多看一会儿
    if (this.#newPage !== null && loco.lying === true && loco.offscreenDurationSec === 0) {
      this.#newPage += dt;
      if (this.#newPage >= NEW_PAGE_SETTLED_SEC) this.#newPage = null;
    }

    this.#trackVisit(snap, loco);
    this.#trackPeers(ctx);
    if (ctx.choosing !== true) this.#trackWelcome(dt, snap, loco);
    if (this.#current && moving) this.#current.moved = true;
    // 坐着的样子摆到头了、身子挪了地方，就不算坐着了；被摸着的时候身子停着表（kit-skills STROKED_SEC）
    if (this.#seat && this.#petting <= 0) this.#seat.left -= dt;
    // 网页滚了、跳回画面里接着坐的，没有站起来过，还算坐着
    this.#hopped = moving && this.#seat !== null && this.#current?.decision === this.#seat.cur.decision && (this.#hopped || loco.stance === 'airborne');
    // 为了摆好打盹的姿势挪的那一小步，不是起身
    if (this.#seat) this.#seat.strayed += Math.abs(loco.vx) * dt;
    const tucking = this.#seat !== null && loco.stance === 'grounded' && this.#seat.strayed < this.#heightPx * (loco.scale ?? 1) * TUCK;
    if ((moving && !this.#hopped && !tucking) || (this.#seat?.left ?? 0) <= 0) this.#seat = null;

    const ictx = this.#intentContext(ctx, c);
    this.#soothe(snap);
    this.#disturbed(loco);
    this.#landed(dt, snap, loco);
    this.#sweptAway(dt, ictx);

    const napped = isNap(this.#current);
    let decision: BrainDecision | null = null;
    let priority: 0 | 1 | 2 | 3;
    let say: string | null = null;
    let sound: SynthSoundPreset | null = null;

    if (loco.stance === 'dragged') {
      priority = 0; // P0：拖拽抛掷期间大脑不出决策
    } else if (loco.offscreenDurationSec > 0) {
      priority = 1; // P1：离屏回归由运动层负责，大脑让路（捂眼、撤离、弹窗退让由内核 SafetyGovernor 强制）
      // 睡着的留在床上、随页面滚出去了，没有回归这回事：睡够了照样醒，访客走远了就醒来跟上
      if (this.#asleep) decision = this.#wakeUnseen(ictx);
    } else {
      const p2 = this.#p2(ictx);
      if (p2) {
        priority = 2;
        decision = p2.decision;
        say = p2.say ?? null;
        sound = p2.sound ?? null;
        if (p2.decision.type !== 'sleep' || p2.id !== 'purr') this.#current = { id: p2.id, decision: p2.decision, t: 0, hold: p2.hold ?? holdOf(p2.decision), routine: null };
        if (p2.id === 'purr') decision = null;
      } else {
        priority = 3;
        const p3 = this.#p3(dt, ictx);
        decision = p3?.decision ?? null;
        say = p3?.say ?? null;
      }
    }

    if (!this.#outOfSight(ictx)) this.#entering = false;
    if (decision?.type === 'sleep' && !this.#asleep) {
      this.#asleep = true;
      this.#sleptSec = 0;
      this.#newPage = null;
      this.#told = false;
      if (!napped) say ??= this.#nightLine();
    } else if (decision !== null && this.#current?.id === 'routine:bedtime' && decision === this.#current.decision && isNap(this.#current)) say ??= this.#nightLine(); // 躺下、闭上眼的那一刻说，不等睡着了才开口
    if (napped && !this.#asleep && !isNap(this.#current)) this.#wakeProtect = Math.max(this.#wakeProtect, WAKE_PROTECT_SEC);
    if (decision?.type === 'castSkill') this.#castAt = this.#t;
    this.#trackSeat(decision, moving);
    if (say !== null && this.#t - this.#lastLineAt < LINE_COOLDOWN_SEC) say = null;
    if (say !== null) this.#lastLineAt = this.#t;

    const coupling = physicsCoupling(this.#drives);
    const expression = this.#expression();
    const current = this.#current;
    return {
      decision,
      interruptPriority: priority,
      expression,
      // 气还没消：手上做什么都是这张脸，不翻开书就换成一脸专心
      reacting: this.#reaction !== null || this.#cross || this.#lingers(),
      blinkMode: this.#asleep ? 'slow' : coupling.blink,
      chainMoodScale: { stiffness: coupling.stiffness, amplitude: coupling.amplitude * (ctx.reducedMotion ? 0.3 : 1) },
      say: say === null ? null : { key: say, durationMs: 2600 },
      sound,
      inspect: {
        action: this.#asleep ? 'sleep' : (current?.routine ? (current.routine.chain.beats[current.routine.index]?.id ?? current.id) : current?.id) ?? 'idle',
        expression,
        intent: this.#asleep ? 'sleep' : current?.id ?? 'idle',
        activeRoutine: current?.routine ? current.routine.chain.beats.slice(current.routine.index).map((b) => b.id) : undefined,
        drives: { ...this.#drives },
        stimuli: { ...this.#stimuli },
        scheduleFactor: c,
        intentScores: this.#scores,
      },
    };
  }

  /** 又被网页折腾了一回：有多气。短时间里一回比一回气，气够了（CROSS_IN）就写在脸上，后面的反应也跟着变 */
  #mishap(annoyance: number, most = Infinity): void {
    this.#mishaps = [...this.#mishaps.filter((t) => this.#t - t < MISHAP_WITHIN_SEC), this.#t];
    bump(this.#stimuli, 'arousal', MISHAP_AROUSAL);
    bump(this.#stimuli, 'annoyance', Math.max(0, Math.min(annoyance * (1 + (this.#mishaps.length - 1) * 0.5), most - this.#stimuli.annoyance)));
  }

  /** 身子报上来的意外：脚下忽然没了，记着，落稳了再反应（#landed）；就要自己挪开了，先看过去一眼 */
  #disturbed(loco: LocomotionSnapshot): void {
    if (loco.disturbed === 'groundGone' && this.#landing === null && !this.#held) {
      const slept = this.#t - this.#rousedAt < 0.5;
      this.#mishap(slept ? MISHAP_ANNOYANCE.bedGone : MISHAP_ANNOYANCE.slid);
      this.#dozy = slept;
      this.#letGoAt = { x: loco.x, y: loco.y };
      this.#landing = 'slid';
      this.#current = null;
      this.#seat = null;
      this.#dropNext();
    }
    const at = loco.stirring ?? null;
    if (at === null) {
      // 身子已经动身了、或者不走了：还排着队没看的那一眼不看了，不挪完了才回头看要挪去哪
      this.#pending = this.#pending.filter((p) => p.id !== 'notice');
      return;
    }
    this.#stirAt = this.#t;
    if (!this.#stirred && !this.#asleep && this.#landing === null && this.#performing !== true && !this.#pending.some((p) => p.id === 'notice')) {
      const seat = this.#seat?.cur.decision;
      const sat = seat?.type === 'pose' && seat.pose !== 'lie' ? { pose: seat.pose, durationSec: NOTICE_SEC + STAY_SEATED_SEC } : { pose: 'look', durationSec: NOTICE_SEC };
      this.#push({ id: 'notice', decision: { type: 'pose', expression: this.#sour() ? this.#crossFace() : 'curious', gaze: at, ...sat }, hold: NOTICE_SEC, next: true });
    }
    this.#stirred = true;
  }

  /**
   * 身子自己挪了地方：网页滚走了、脚下没了、给同伴让了路。这不是它想去的。
   * - 还在画面里的：念头还是原来那个，等站稳了、网页也停了，看一眼自己到哪儿了，再接着坐、接着读。不然身子早散了架势，
   *   脑子还当自己坐着，就干站在那儿；
   * - 被带出了画面的：那一段早不在眼前了，原来坐着、读着的就此作罢。回来站定，看看这是哪儿，再想下一件事
   */
  #sweptAway(dt: number, ctx: IntentContext): void {
    const { snapshot: snap, loco } = ctx;
    const cur = this.#current;
    const d = cur?.decision;
    if (this.#landing !== null || this.#asleep || this.#held) this.#away = false;
    // 正要去哪儿的，到了再说
    else if (loco.offscreenDurationSec > AWAY_SEC && (d === undefined || d.type === 'pose')) {
      if (!this.#away) this.#mishap(MISHAP_ANNOYANCE.away, AWAY_ANNOYANCE_MAX);
      this.#away = true;
      this.#current = null;
      this.#seat = null;
      this.#dropNext();
    }
    if (this.#away) {
      this.#swept = 0;
      if (this.#settledSec < SWEPT_SETTLE_SEC || snap.signals.msSinceScroll < SWEPT_QUIET_MS) return;
      this.#away = false;
      // 该跟谁打招呼的先打招呼；手上另有安排的（站长叫它、被点了一下）照办
      if (this.#pending.length > 0 || this.#firstMeet || this.#reunionPending || (!this.#sour() && this.#aboutToGreet(ctx))) return;
      this.#push({ id: 'whereAmI', decision: { type: 'pose', pose: 'look', expression: this.#sour() ? this.#crossFace() : 'curious', gaze: null, durationSec: SWEPT_LOOK_SEC } });
      return;
    }
    // 真挪过、又站定了，才算过去了；没挪成的过一阵再说，不一遍遍抬头看同一处
    const since = this.#t - this.#stirAt;
    if (loco.stance === 'grounded' && this.#settledSec > SWEPT_LOOK_SEC && (this.#settledSec < since || since > STIR_AGAIN_SEC) && this.#swept <= NUDGED_PX) this.#stirred = false;
    const resting = cur !== null && d?.type === 'pose' && !isNap(cur) && !REACTION_IDS.has(cur.id) && !SOCIAL_IDS.has(cur.id) && this.#landing === null && !this.#asleep && !this.#held;
    if (!resting || d !== this.#sweptFrom) this.#swept = 0;
    this.#sweptFrom = d ?? null;
    if (!resting) return;
    if (loco.stance !== 'grounded' || loco.offscreenDurationSec > 0) this.#swept = Infinity;
    else this.#swept += Math.abs(loco.vx) * dt;
    // 站着的走开几步不要紧；坐着的散了架势，跳起来过、出去过的换了地方
    if (this.#swept !== Infinity && !SEATED_POSES.has(d.pose)) return;
    if (this.#swept <= NUDGED_PX || this.#settledSec < SWEPT_SETTLE_SEC || snap.signals.msSinceScroll < SWEPT_QUIET_MS || this.#pending.length > 0) return;
    const far = this.#swept > this.#heightPx * (loco.scale ?? 1) * TUCK;
    const knew = this.#stirred;
    this.#swept = 0;
    this.#stirred = false;
    // 正好挪到了同伴跟前：不急着坐回去，先打个招呼
    if ((far || this.#seat === null) && !this.#sour() && this.#aboutToGreet(ctx)) {
      this.#current = null;
      this.#tick = Math.max(this.#tick, STAND_ABOUT_SEC);
      return;
    }
    if (far && !knew) this.#push({ id: 'whereAmI', decision: { type: 'pose', pose: 'look', expression: 'curious', gaze: null, durationSec: SWEPT_LOOK_SEC } });
    // 站着张望的看过这一眼就行了；坐着的坐回去
    if (SEATED_POSES.has(d.pose)) this.#push({ id: cur.id, decision: { ...d }, next: true, hold: Math.max(TICK_MIN_SEC, cur.hold - cur.t) });
  }

  /**
   * 松手之后落了地、站稳了：用力扔的先晕一阵，再气鼓鼓地收拾好自己；扔得不重的愣一下，抬头看是谁；
   * 好好放下的，收拾一下就好
   */
  #landed(dt: number, snap: PageSnapshot, loco: LocomotionSnapshot): void {
    if (this.#asleep) {
      this.#landing = null;
      return;
    }
    const flung = loco.flung ?? null;
    const outside = flung === 'out' || flung === 'peeking' || flung === 'back';
    if (outside && this.#landing !== 'back') this.#landing = this.#landing === 'dizzy' ? 'back' : 'fell';
    const how = this.#landing;
    if (how === null) {
      this.#staggered = 0;
      return;
    }
    const cross = this.#crossFace();
    // 脚下忽然没了，落到了别处：落稳了还睁大着眼，回头看看原来站的地方，再慢慢松下来。接连几回的不再吃惊，只是烦
    if (how === 'slid') {
      if (loco.stance === 'grounded') this.#staggered += dt;
      const fed = this.#stimuli.annoyance > CROSS_IN;
      const first = this.#mishaps.length <= 1;
      this.#react(fed ? cross : first ? 'surprised' : 'curious', 0.3);
      // 还没站稳就被带出了画面：回来再说（#sweptAway）
      if (loco.offscreenDurationSec > AWAY_SEC) this.#landing = null;
      if (this.#settledSec < STEADY_SEC || this.#landing === null) return;
      this.#landing = null;
      this.#reaction = null;
      if (this.#dozy) this.#pending.unshift({ id: 'wake', decision: { type: 'pose', pose: 'stretch', expression: 'sleepy', gaze: null, durationSec: this.#wakeSec }, next: true });
      this.#pending.unshift({ id: 'lookUp', decision: { type: 'pose', pose: 'look', expression: fed ? cross : 'curious', gaze: { ...this.#letGoAt }, durationSec: LOOK_BACK_SEC }, next: true });
      if (first && this.#staggered < STARTLED_SEC) this.#pending.unshift({ id: 'bumped', decision: { type: 'pose', pose: 'interrupted', expression: 'surprised', gaze: null, durationSec: 0.9 }, next: true });
      this.#dozy = false;
      this.#staggered = 0;
      return;
    }
    // 脚下没了、松手时底下什么也没有，从底边掉了出去：探头张望，跳上来先四下看看这是哪儿，不接着刚才的事做
    if (how === 'fell') {
      const mood = this.#cross ? this.#soreFace() : this.#cooling ? this.#coolingFace : 'curious';
      this.#react(flung === 'out' ? 'surprised' : mood, 0.3);
      this.#current = null;
      this.#seat = null;
      if (flung !== null || this.#settledSec < STEADY_SEC) return;
      this.#landing = null;
      this.#reaction = null;
      this.#pending.unshift({ id: 'lookAround', decision: { type: 'pose', pose: 'look', expression: mood, gaze: null, durationSec: LOOK_AROUND_SEC }, next: true });
      return;
    }
    // 飞出窗口去了：晕是在外面晕完的。探头、跳回来都板着脸，不等利利落落站稳了才想起来晕
    if (how === 'back') {
      // 探着头就让人哄好了的，松着脸回来
      const mood = this.#cross ? this.#soreFace() : this.#coolingFace;
      this.#react(mood, 0.3);
      if (flung !== null || this.#settledSec < STEADY_SEC) return;
      this.#landing = null;
      this.#reaction = null;
      const at = snap.signals.pointer.insideViewport ? { x: snap.signals.pointer.x, y: snap.signals.pointer.y } : null;
      if (this.#tidy) this.#pending.unshift({ id: 'tidy', decision: { type: 'pose', pose: this.#tidy.pose, expression: mood, gaze: null, durationSec: this.#tidy.sec }, next: true });
      this.#pending.unshift({ id: 'glare', decision: { type: 'pose', pose: 'look', expression: mood, gaze: at, durationSec: GLARE_SEC }, next: true });
      return;
    }
    // 落下的地方不能久站（头顶着标题）：先原地晕一阵，再板着脸往旁边挪，不一路瞪着眼、也不一路晕着走
    if (loco.stance === 'grounded') this.#staggered += dt;
    const staggered = this.#staggered;
    // 飞着、掉着的时候一直是吃惊的脸，不笑着往下掉
    if (how === 'dizzy' && staggered > 0) this.#react(staggered < REELING_SEC ? 'dizzy' : cross, 0.3);
    else if (staggered === 0 || (how !== 'putDown' && staggered < STARTLED_SEC)) this.#react('surprised', 0.3);
    if (this.#settledSec < STEADY_SEC) return;
    this.#landing = null;
    const tidy = this.#tidy;
    if (how === 'dizzy') {
      this.#reaction = null;
      // 已经晕够了才走过来的，站定了不再晕一回
      this.#dizzy = staggered >= REELING_SEC ? 0 : Math.max(DIZZY_SEC - staggered, DIZZY_REST_SEC);
      if (tidy) this.#pending.unshift({ id: 'tidy', decision: { type: 'pose', pose: tidy.pose, expression: cross, gaze: null, durationSec: tidy.sec }, next: true });
      if (this.#dizzy > 0) this.#pending.unshift({ id: 'dizzy', decision: { type: 'pose', pose: 'dizzy', expression: 'dizzy', gaze: null, durationSec: this.#dizzy } });
    } else if (how === 'bumped' || this.#slipped(loco)) {
      const at = snap.signals.pointer.insideViewport ? { x: snap.signals.pointer.x, y: snap.signals.pointer.y } : null;
      // 扔着玩、扔恼了的：看过来是板着脸的，自己气呼呼地收拾好
      if (this.#cross && tidy) this.#pending.unshift({ id: 'tidy', decision: { type: 'pose', pose: tidy.pose, expression: cross, gaze: null, durationSec: tidy.sec }, next: true });
      this.#pending.unshift({ id: 'lookUp', decision: { type: 'pose', pose: 'look', expression: this.#cross ? cross : 'curious', gaze: at, durationSec: 1.2 }, next: true });
      if (staggered < STARTLED_SEC) this.#pending.unshift({ id: 'bumped', decision: { type: 'pose', pose: 'interrupted', expression: 'surprised', gaze: null, durationSec: 0.9 } });
    } else if (this.#dozy) {
      // 睡着被拎走的：站稳了才算真醒过来
      this.#push({ id: 'wake', decision: { type: 'pose', pose: 'stretch', expression: 'sleepy', gaze: null, durationSec: this.#wakeSec } });
    } else if (this.#carried) {
      // 好好放下的：收拾收拾自己；没什么可收拾的看看是谁、这是哪儿
      const at = snap.signals.pointer.insideViewport ? { x: snap.signals.pointer.x, y: snap.signals.pointer.y } : null;
      this.#push({ id: 'putDown', decision: tidy ? { type: 'pose', pose: tidy.pose, expression: this.#sour() ? this.#coolingFace : 'happy', gaze: null, durationSec: tidy.sec } : { type: 'pose', pose: 'look', expression: 'curious', gaze: at, durationSec: 1.4 } });
    }
    this.#dozy = false;
  }

  /** 正气着的，摸了一会儿：脸松下来。背过身去的转回来看看是谁在摸，不把背对着人让人摸半天 */
  #soothe(snap: PageSnapshot): void {
    if (!this.#cross) {
      this.#soothed = false;
      // 哄好了，刚才记在账上的（晕着的时候戳它的那几下）也一笔勾销，不过后又冒出来嫌人戳它
      if (this.#petting > 0) this.#pending = this.#pending.filter((p) => p.id !== 'sulk' && p.id !== 'pokedAnnoyed');
      return;
    }
    if (this.#soothed || this.#petting <= 0 || this.#t - this.#strokedAt <= SOFTEN_SEC) return;
    this.#soothed = true;
    const cur = this.#current;
    this.#pending = this.#pending.filter((p) => p.id !== 'sulk' && p.id !== 'pokedAnnoyed');
    if (cur?.decision.type !== 'pose' || cur.decision.pose !== 'turnAway' || !REACTION_IDS.has(cur.id)) return;
    const { pointer } = snap.signals;
    this.#push({ id: 'softened', decision: { type: 'pose', pose: 'look', expression: this.#coolingFace, gaze: pointer.insideViewport ? { x: pointer.x, y: pointer.y } : null, durationSec: SOFTENED_SEC } });
  }

  /** 轻轻松的手，落的地方却离松手的地方老远：没放住，不当成放好了去高兴 */
  #slipped(loco: LocomotionSnapshot): boolean {
    const far = this.#heightPx * (loco.scale ?? 1) * SLIPPED;
    return loco.y - this.#letGoAt.y > far || Math.abs(loco.x - this.#letGoAt.x) > far;
  }

  /** 还生着气，或者气刚消、还闷着 */
  #sour(): boolean {
    return this.#cross || this.#cooling;
  }

  /** 气刚消还闷着、心里还暖着：歇着的时候脸上都留着，不换个姿势就换了心情。打盹、伸懒腰、对人作反应的有自己的脸 */
  #lingers(): boolean {
    const cur = this.#current;
    if ((!this.#cooling && !this.#glow) || this.#asleep || isNap(cur)) return false;
    if (cur === null || (!REACTION_IDS.has(cur.id) && !SOCIAL_IDS.has(cur.id))) return true;
    // 气已经让人摸消了，手上这一下（瞪着人、气呼呼地收拾）自己还带着生气的脸：脸跟着松下来，不又板起来一回
    // 还闷着的也不为手上这一下笑出来，笑完又闷回去
    return cur.decision.type === 'pose' && (cur.decision.expression === this.#crossFace() || (this.#cooling && cur.decision.expression === 'happy'));
  }

  /** 还气着的脸：让人哄过的已经松下来了 */
  #soreFace(): string {
    return this.#soothed ? this.#coolingFace : this.#crossFace();
  }

  /** 生气的脸；怕生的不恼，是害羞 */
  #crossFace(): string {
    return this.#p.shy > 0.6 ? 'shy' : 'annoyed';
  }

  // ───────────── P2：手势反馈、hostCue、同伴社交、重逢 ─────────────

  #p2(ctx: IntentContext): Pending | null {
    const loco = ctx.loco;
    const entrance = this.#entrance(ctx);
    if (entrance) return entrance;
    if (this.#exposed(ctx)) return { id: 'whereAmI', decision: { type: 'pose', pose: 'idle', expression: 'happy', gaze: null, durationSec: 0.5 } };
    // 要落了地才做的先等着；站长安排的，等它把醒来那个懒腰伸完，原地挥手的还要等它从卡片后面出来
    const head = this.#pending[0];
    const hidden = loco.peekOccluderId !== null || (loco.bodyClip ?? null) !== null;
    const cur = this.#current;
    const busy = cur !== null && REACTION_IDS.has(cur.id) && cur.t < cur.hold;
    // 跳到半空、爬到一半被点了：落了地、爬上去了再看过来，不边飞边做
    const midair = head !== undefined && REACTION_IDS.has(head.id) && (loco.stance === 'airborne' || loco.stance === 'climbing');
    const later = midair || (head?.landed === true && loco.stance !== 'grounded') || (head?.next === true && busy) || (head?.id === 'hostCue' && (this.#current?.id === 'wake' || (head.decision.type === 'pose' && (hidden || loco.stance === 'airborne'))));
    const next = later ? undefined : this.#pending.shift();
    // 睡着了：以前攒下的反应都过去了，不睁眼起来演一下、心里还当自己在睡。只有打呼噜照旧
    if (next && this.#asleep && next.id !== 'purr') {
      this.#pending.length = 0;
      return null;
    }
    if (next) return next;
    if (this.#asleep || loco.stance !== 'grounded') return null;

    // 自己正演着把戏：招呼等演完再打，不把演到一半的打断。把戏有长有短，看身子演完了没有，不按固定的几秒算
    const acting = this.#performing === null ? this.#t - this.#castAt < CAST_SEC : this.#t - this.#actedAt < AFTER_ACT_SEC;
    // 初次见面、久别重逢：站稳了、整个身子都看得见，访客这会儿没在打字、没在滚，才开口
    const greeting = (this.#firstMeet || this.#reunionPending) && !this.#sour() && !acting && !busy && this.#petting <= 0 && this.#canGreet(ctx);
    // 头顶是字、放不下气泡：这会儿招呼打了也看不见，还让同伴以为有人说过了。先挪到空一点的地方；
    // 没有这样的地方，就趁刚来，站着挥挥手（已经坐下的不为这个站起来）
    if (greeting && this.#roomToSpeak?.(this.#helloLine()) === false) {
      if (!this.#soughtRoom && this.#current === null && this.#settledSec >= SEEK_ROOM_AFTER_SEC) {
        this.#soughtRoom = true;
        const spot = this.#clearSpot(ctx);
        if (spot) return { id: 'makeRoom', decision: { type: 'wanderPlatform', ...spot } };
      }
      if (this.#here >= (ctx.peers.length > 0 ? HELLO_ROOM_PEER_SEC : HELLO_ROOM_SEC) && this.#seat === null) {
        const say = this.#helloLine();
        this.#firstMeet = false;
        this.#reunionPending = false;
        this.#lastLineAt = -Infinity;
        this.#react('happy', GREET_SEC);
        return { id: 'hello', decision: { type: 'pose', pose: 'wave', expression: 'happy', gaze: null, durationSec: GREET_SEC }, say };
      }
    } else if (greeting) {
      if (this.#reunionPending) {
        this.#reunionPending = false;
        this.#lastLineAt = -Infinity;
        this.#drives.mood = clamp100(this.#drives.mood + 8);
        bump(this.#stimuli, 'warmth', 30);
        this.#react('joy', GREET_SEC);
        return { id: 'reunion', decision: { type: 'pose', pose: 'cheer', expression: 'joy', gaze: null, durationSec: GREET_SEC }, say: 'line.hello.again', sound: 'chirp' };
      }
      this.#firstMeet = false;
      this.#lastLineAt = -Infinity;
      this.#react('happy', GREET_SEC);
      return { id: 'hello', decision: { type: 'pose', pose: 'wave', expression: 'happy', gaze: null, durationSec: GREET_SEC }, say: 'line.hello.first' };
    }

    // hostCue 目标到达后欢呼
    if (this.#cueTarget !== null && loco.anchorPlatformId === this.#cueTarget && !loco.inTransit) {
      this.#cueTarget = null;
      return { id: 'hostCue', decision: { type: 'pose', pose: 'cheer', expression: 'happy', gaze: null, durationSec: 1.8 }, sound: 'chirp' };
    }

    // 同伴走到 260px 以内（刚碰面）：转向挥手、啾鸣（P2 社交）；隔一天以上再见是“老朋友重逢”。
    // 一直待在一块不算碰面，不然窄屏上两只隔一会儿就互相挥一次手
    // 它正走过来、正演着：等它停下再挥，不两只一起动。它先挥了手，就不跟着一起挥
    // 自己刚摔下来、正晕着、正回应访客的，也等做完；自己还走着的，站住了再挥，不边走边挥、从它面前走过去；
    // 自己正躲在卡片后面的，出来了再挥
    // 还没跟访客打招呼的，先跟访客打：抢着跟同伴挥了手，同伴还当是在招呼访客，两只就都不说话了
    // 坐着、读着的不为它站起来：刚坐下又跳起来挥手，看着像改了主意。走过来的那只站着，由它来挥（#finished 等它挥完再坐）
    // 正在气头上：不转头就笑着跟同伴挥手，消了气再说
    const wait = this.#sour() || acting || busy || ctx.choosing === true || this.#settledSec < STAND_BEFORE_WAVE_SEC || this.#landing !== null || this.#peerBusy > 0 || this.#firstMeet || this.#reunionPending || this.#t < this.#calmUntil;
    // 同伴朝我挥了手：等它挥完，看过去笑一笑。坐着的不站起来
    const hi = this.#wavedAtBy;
    if (hi !== null && this.#t - hi.at > ANSWER_WITHIN_SEC) this.#wavedAtBy = null;
    else if (hi !== null && !this.#sour() && !acting && !busy && ctx.choosing !== true && this.#landing === null && this.#settledSec > 0) {
      const from = ctx.peers.find((q) => q.slotId === hi.slotId);
      if (from === undefined || !waving(from)) {
        this.#wavedAtBy = null;
        if (from !== undefined) {
          this.#react('happy', ANSWER_SEC + 1.5);
          const seat = this.#seat?.cur.decision;
          const sat = seat?.type === 'pose' && seat.pose !== 'lie' ? { pose: seat.pose, durationSec: ANSWER_SEC + STAY_SEATED_SEC } : { pose: 'look', durationSec: ANSWER_SEC };
          return { id: 'answerPeer', decision: { type: 'pose', expression: 'happy', gaze: { x: from.x, y: from.y - this.#heightPx * 0.6 }, turn: true, ...sat }, hold: ANSWER_SEC };
        }
      }
    }
    // 同伴摔得晕头转向：吃一惊、看过去，不笑着朝它挥手。坐着的不站起来，看过去就好
    const hurt = ctx.peers.find((q) => q.expression === 'dizzy' && q.stance !== 'airborne' && Math.hypot(q.x - loco.x, q.y - loco.y) < GREET_RANGE_PX);
    if (hurt === undefined) this.#worriedFor = null;
    else if (this.#worriedFor !== hurt.slotId && !this.#cross && !acting && !busy && ctx.choosing !== true && this.#landing === null) {
      this.#worriedFor = hurt.slotId;
      this.#react('surprised', 0.9);
      const seat = this.#seat?.cur.decision;
      const sat = seat?.type === 'pose' ? { pose: seat.pose, durationSec: WORRY_SEC + STAY_SEATED_SEC } : { pose: 'look', durationSec: WORRY_SEC };
      return { id: 'worry', decision: { type: 'pose', expression: 'curious', gaze: { x: hurt.x, y: hurt.y - this.#heightPx * 0.4 }, ...sat }, hold: WORRY_SEC };
    }
    const near = new Set<string>();
    let peer: PetPeerInfo | null = null;
    let nearest = GREET_RANGE_PX;
    for (const q of ctx.peers) {
      const d = Math.hypot(q.x - loco.x, q.y - loco.y);
      // 睡着的、刚醒正迷糊的不去招呼：它听不见，等它好了再算碰面。摔晕了的也不去，等它缓过来也不补上一个
      if (d >= GREET_RANGE_PX || q.stance === 'sleeping' || q.expression === 'sleepy') continue;
      if (q.expression === 'dizzy') {
        near.add(q.slotId);
        continue;
      }
      // 它朝着我挥了手，就是两只都打过招呼了：不过一会儿又轮到我去招呼它
      if (waving(q) && q.performing !== true && (q.x - loco.x) * q.facing < 0) {
        this.#wavedAtBy = { slotId: q.slotId, at: this.#t };
        this.#greeted.set(q.slotId, this.#t);
        this.#started.set('greetPeer', this.#t);
      }
      // 专程走过来找的就是它：到了就打招呼，不算老在一块
      const known = (this.#nearPeers.has(q.slotId) && q.slotId !== this.#callOn) || waving(q) || q.slotId === this.#worriedFor || this.#seat !== null;
      // 正闷着的时候碰上的，也算碰过面了：不等气一消就转身去招呼
      if (known || !wait || this.#sour()) near.add(q.slotId);
      if (this.#sour()) this.#started.set('greetPeer', this.#t);
      if (known || wait || d >= nearest) continue;
      nearest = d;
      peer = q;
    }
    this.#nearPeers = near;
    if (peer) {
      // 头一回碰面一定打招呼；以后隔够久了，看性子
      if (peer.slotId === this.#callOn || (this.#greetDue(peer) && (!this.#greeted.has(peer.slotId) || this.#random() < 0.2 + this.#p.social * 0.8))) {
        this.#callOn = null;
        this.#greeted.set(peer.slotId, this.#t);
        // 刚挥过手：自己起意去招呼（intents.ts greetPeer）也从这会儿算起隔一阵，不几秒后又挥一次
        this.#started.set('greetPeer', this.#t);
        const metBefore = this.#peerMemory[peer.petId];
        const longAgo = metBefore !== undefined && this.#nowMs - metBefore >= PEER_REUNION_MS;
        this.#rememberPeer(peer.petId);
        bump(this.#stimuli, 'warmth', longAgo ? 25 : 10);
        this.#drives.mood = clamp100(this.#drives.mood + (longAgo ? 6 : 2));
        const sec = longAgo ? 2.2 : 1.6;
        const aside = peer.x - loco.x;
        const turns = Math.sign(aside) !== loco.facing && Math.abs(aside) >= this.#heightPx * (loco.scale ?? 1) * TURN_ASIDE;
        return {
          id: 'greetPeer',
          decision: { type: 'pose', pose: longAgo ? 'cheer' : 'wave', expression: longAgo ? 'joy' : 'happy', gaze: { x: peer.x, y: peer.y - this.#heightPx * 0.6 }, durationSec: sec },
          hold: sec + (turns ? TURN_SEC : 0),
          say: this.#random() < this.#p.social * 0.6 ? 'line.peer.greet' : undefined,
          sound: 'chirp',
        };
      }
    }
    return null;
  }

  /**
   * 亮相：一来就站在站长标了 `peek` 的台面上，先从它的上沿后面探出头来看看。只在头一回露面的那一刻算数（页面还没认全，
   * 先在画外等着的，不算露过面）：是走过来、跳过来、被拎过来的，心里有气的，还没露脸就被点了的，都不做；访客要“减少动态效果”的也直接站着
   */
  #entrance(ctx: IntentContext): Pending | null {
    const { loco, snapshot: snap } = ctx;
    if (!this.#entering) return null;
    const up = this.#peekUp;
    const here = ctx.anchor();
    if (up === null || here?.hostCue !== PEEK_CUE || loco.stance !== 'grounded' || loco.inTransit) return null;
    if (this.#asleep || this.#sour() || this.#pending.length > 0 || ctx.choosing === true || ctx.reducedMotion || turnsAway(snap)) return null;
    if (!this.#hiddenBehind(here, loco)) return null;
    return { id: 'peekUp', decision: { type: 'pose', pose: up.pose, expression: 'happy', gaze: null, durationSec: up.sec, once: true } };
  }

  /** 整个身子藏得进这块台面后面：离两头太近的，半边会露在外面 */
  #hiddenBehind({ rect }: PageSnapshot['platforms'][number], loco: LocomotionSnapshot): boolean {
    const half = this.#paintBox.halfWidth * this.#heightPx * (loco.scale ?? 1);
    return loco.x - half >= rect.x && loco.x + half <= rect.x + rect.width;
  }

  /** 正探着头，窗口变了样、它给挤到了圆角边上：站出来，不留半个身子悬在角外面 */
  #exposed(ctx: IntentContext): boolean {
    const cur = this.#current;
    if (cur?.id !== 'peekUp' || cur.t >= cur.hold || ctx.loco.stance !== 'grounded') return false;
    const here = ctx.anchor();
    return here !== null && !this.#hiddenBehind(here, ctx.loco);
  }

  /** 在窗口外面、谁也还没看见它：刚来时页面没认全，先在画外等着；从边上跳进来的，头几帧也是 */
  #outOfSight({ loco, snapshot: { viewport } }: IntentContext): boolean {
    if (loco.stance !== 'airborne') return false;
    const h = this.#heightPx * (loco.scale ?? 1);
    const half = h * this.#paintBox.halfWidth;
    return loco.y <= (viewport.top ?? 0) || loco.y - h * this.#paintBox.above >= (viewport.bottom ?? viewport.height) || loco.x + half <= 0 || loco.x - half >= viewport.width;
  }

  staged({ platforms, viewport, occluders }: PageSnapshot, scale = 1): boolean {
    // 上沿露着、上面（吸顶的页头底下）站得下它才算：页面停在下面时，没处亮相
    const vt = viewport.top ?? 0;
    const top = Math.max(vt, ...occluders.filter((o) => o.alwaysFront && o.rect.y <= vt).map((o) => o.rect.y + o.rect.height));
    const tall = this.#heightPx * this.#paintBox.above * scale;
    return platforms.some((p) => p.hostCue === PEEK_CUE && p.rect.y - tall >= top && p.rect.y < (viewport.bottom ?? viewport.height));
  }

  /** 跟这只同伴还没打过招呼，或者上回是好一阵子以前了 */
  #greetDue(peer: PetPeerInfo): boolean {
    return this.#t - (this.#greeted.get(peer.slotId) ?? -Infinity) > GREET_COOLDOWN_SEC;
  }

  /** 走到了一只该打招呼的同伴跟前，还没轮到挥手：先站着等一等 */
  #aboutToGreet(ctx: IntentContext): boolean {
    return ctx.peers.some((q) => q.stance !== 'sleeping' && !waving(q) && !this.#nearPeers.has(q.slotId) && this.#greetDue(q) && Math.hypot(q.x - ctx.loco.x, q.y - ctx.loco.y) < GREET_RANGE_PX);
  }

  #canGreet(ctx: IntentContext): boolean {
    const { snapshot: snap, loco } = ctx;
    // 同伴正动着就等它停下；它只是刚落地、刚走过一步的，不为这个多等好几秒
    if (this.#settledSec < HELLO_AFTER_LANDING_SEC || this.#peerBusy > 0 || this.#t - this.#peerWavedAt < HELLO_APART_SEC) return false;
    if (this.#typing || snap.signals.msSinceScroll < HELLO_SCROLL_QUIET_MS) return false;
    // 访客正看着它的菜单：关了再打，更不为这个走开
    if (ctx.choosing === true) return false;
    // 弹窗开着、正在填密码：这会儿它背着身、捂着眼，招呼打了也白打，等过去再说
    if (turnsAway(snap)) return false;
    // 刚说过一句（“别戳啦”）：隔一会儿再打招呼，两句不挤在一起
    if (this.#t - this.#lastLineAt < HELLO_AFTER_LINE_SEC) return false;
    return loco.y - this.#heightPx * (loco.scale ?? 1) >= (snap.viewport.top ?? 0);
  }

  #helloLine(): string {
    return this.#reunionPending ? 'line.hello.again' : 'line.hello.first';
  }

  /** 脚下这块台面上最近的、头顶放得下招呼的地方；太远、被同伴挡着、压根没有的返回 null */
  #clearSpot(ctx: IntentContext): { readonly offsetRatio: number; readonly speed: 'walk' | 'run' } | null {
    const { loco, snapshot: snap, peers } = ctx;
    const seg = ctx.anchor()?.walkableSegments[0];
    if (!seg || loco.x < seg[0] - 1 || loco.x > seg[1] + 1) return null;
    const inset = this.#heightPx * 0.5 * (loco.scale ?? 1);
    const lo = Math.max(seg[0], 0) + inset;
    const hi = Math.min(seg[1], snap.viewport.width) - inset;
    const blocked = (x: number): boolean => peers.some((p) => p.anchorPlatformId === loco.anchorPlatformId && p.x > Math.min(x, loco.x) - inset * 2 && p.x < Math.max(x, loco.x) + inset * 2);
    for (let d = SEEK_STEP_PX; d <= SEEK_ROOM_PX; d += SEEK_STEP_PX) {
      for (const x of [loco.x - d, loco.x + d]) {
        if (x < lo || x > hi || blocked(x)) continue;
        if ([x - SEEK_SLACK_PX, x, x + SEEK_SLACK_PX].every((at) => this.#roomToSpeak?.(this.#helloLine(), at) !== false)) return { offsetRatio: (x - seg[0]) / (seg[1] - seg[0]), speed: d > SEEK_RUN_PX ? 'run' : 'walk' };
      }
    }
    return null;
  }

  // ───────────── P3：习惯链与 Utility AI ─────────────

  #p3(dt: number, ctx: IntentContext): { decision: BrainDecision; say?: string | undefined } | null {
    if (this.#asleep) {
      if (this.#sleptEnough(ctx)) {
        this.#wokeUp();
        const decision: BrainDecision = { type: 'pose', pose: 'stretch', expression: 'sleepy', gaze: null, durationSec: this.#wakeSec };
        this.#current = { id: 'wake', decision, t: 0, hold: this.#wakeSec, routine: null };
        return { decision, say: 'line.wake' };
      }
      return null;
    }

    // 正被摸着：别的都先放一放
    if (this.#petting > 0) {
      // 正晕着、懒腰伸到一半的照样到点就好，不摸多久晕多久
      if (this.#current !== null && BODY_IDS.has(this.#current.id)) this.#current.t += dt;
      return null;
    }

    const now = this.#instant(ctx);
    if (now) return { decision: now };
    // 刚落地、还没站稳：先把这一摔反应过来，不抢着坐下看书
    if (this.#landing !== null || this.#away) return null;

    // 身子正演着把戏（自己演的、访客点的）：演完再想别的。这会儿起的念头身子不照办，演完了大脑还当自己坐着
    if (this.#performing === true) {
      if (this.#current !== null && this.#current.decision.type !== 'castSkill') this.#current = null;
      return null;
    }

    const cur = this.#current;
    let done = true;
    if (cur) {
      cur.t += dt;
      done = this.#finished(cur, ctx);
      // 哪儿也没去成：过一阵再想着去哪儿
      if (cur.stuck === true) this.#pause = Math.max(this.#pause, this.#nextPause());
      // 坐着想去别处读，去不成：接着原来那样坐，不当场换个姿势（下面 stuck 那一支）
      if (done && cur.routine && ctx.choosing !== true && !(cur.stuck === true && this.#seat !== null)) {
        const beat = this.#advanceRoutine(cur.routine, ctx);
        if (beat) return { decision: beat };
      }
      if (done) {
        this.#current = null;
        this.#callOn = null;
      }
      // 缩着、背着身熬到气消了：松开来，四下看看，再去做别的
      if (done && this.#untilCalm(cur)) {
        this.#push({ id: 'lookAround', decision: { type: 'pose', pose: 'look', expression: this.#coolingFace, gaze: null, durationSec: LOOK_AROUND_SEC } });
        return null;
      }
      // 刚对访客作出反应：站着缓一缓，不一眨眼就若无其事地忙别的去；坐着看过来的，接着坐
      if (done && REACTION_IDS.has(cur.id)) {
        const calm = cur.id === 'whereAmI' || cur.id === 'notice' ? between(AFTER_LOOK_SEC, this.#random) : this.#afterReaction();
        this.#tick = cur.id === 'whereAmI' ? calm : Math.max(this.#tick, calm);
        this.#calmUntil = this.#t + calm;
        return SEATED_LOOKS.has(cur.id) ? this.#stayPut() : null;
      }
      // 朝同伴挥完手：看着它，等它回应，不手一放下就坐下、翻开书
      if (done && cur.id === 'greetPeer' && cur.decision.type === 'pose') {
        this.#tick = Math.max(this.#tick, AWAIT_ANSWER_SEC);
        return null;
      }
      // 专门走过来看一样东西：到了先看看它，再想下一件事
      if (done && cur.routine === null && cur.moved === true && cur.stuck !== true && cur.decision.type === 'navigate' && ctx.loco.stance === 'grounded' && cur.id !== 'evadeAvoidZone' && !this.#aboutToGreet(ctx)) {
        const look: BrainDecision = { type: 'pose', pose: 'look', expression: cur.decision.expression ?? 'curious', gaze: null, durationSec: ARRIVED_LOOK_SEC };
        this.#current = { id: 'arrived', decision: look, t: 0, hold: ARRIVED_LOOK_SEC, routine: null };
        return { decision: look };
      }
      // 当没起过这个念头：坐着的接着坐
      if (cur.stuck === true) {
        this.#streak = this.#streakBefore;
        const stay = this.#stayPut();
        if (stay || cur.id === 'evadeAvoidZone') {
          this.#tick = stay ? TICK_MIN_SEC + this.#random() * (TICK_MAX_SEC - TICK_MIN_SEC) : 1;
          return stay;
        }
      }
      // 招呼打到一半（跟访客、跟同伴）、正回应着人：做完再想下一件事，不刚抬手就坐下
      if (!done && (REACTION_IDS.has(cur.id) || (cur.id === 'greetPeer' && cur.decision.type === 'pose'))) return null;
      const side = done ? null : this.#nearSide(ctx);
      if (side) return side;
    }

    this.#tick -= dt;
    // 还没打招呼：先不自己找事做，不然刚要开口就走开了。等不到合适的时候也不一直干站着（#trackWelcome）
    if (this.#tick <= 0 && (this.#firstMeet || this.#reunionPending)) return null;
    if (this.#tick > EVADE_WITHIN_SEC && ctx.choosing !== true && cur?.id !== 'evadeAvoidZone' && (this.#evade?.score(ctx) ?? 0) > 0) this.#tick = EVADE_WITHIN_SEC;
    // 刚站住，跟前就有该打招呼的同伴：先招呼，不抢着坐下
    if (this.#settledSec < STAND_BEFORE_WAVE_SEC + SET_OUT_SEC && !this.#sour() && this.#aboutToGreet(ctx)) return null;
    if (this.#tick > 0 && !done) return null;
    if (this.#tick > 0 && done && cur === null) return null;
    if (!done && this.#current?.routine?.chain.committed === true) return null;
    // 走在路上不改主意：到了（或走不过去）再想下一件事，免得走到一半掉头
    const goingTo = this.#current?.decision.type;
    if (!done && (goingTo === 'navigate' || goingTo === 'wanderPlatform') && ctx.loco.inTransit) return null;
    // 身子刚自己挪完（让开字、给同伴让路）：站定了再想
    const walking = Math.abs(ctx.loco.vx) > 5;
    if (ctx.loco.stance === 'grounded' && ctx.loco.peekOccluderId === null && !ctx.loco.inTransit && !walking && this.#settledSec < STAND_BEFORE_WAVE_SEC) return null;
    this.#tick = TICK_MIN_SEC + this.#random() * (TICK_MAX_SEC - TICK_MIN_SEC);
    const next = this.#chooseUtility(ctx, done ? null : (this.#current?.id ?? null));
    // 还正挪着：坐不下来，等站定了再坐
    if (walking && next?.decision.type === 'pose' && SEATED_POSES.has(next.decision.pose)) {
      this.#current = null;
      this.#tick = STAND_BEFORE_WAVE_SEC;
      return null;
    }
    return next;
  }

  /** 走过去跟同伴打招呼：上了它那块台面才知道是从哪一边来的，就停在这一边，不从它身上穿过去 */
  #nearSide(ctx: IntentContext): { decision: BrainDecision } | null {
    const cur = this.#current;
    const { loco } = ctx;
    if (this.#callOn === null || cur?.decision.type !== 'navigate' || cur.sided === true || !loco.inTransit || loco.stance !== 'grounded' || loco.anchorPlatformId !== cur.decision.targetPlatformId) return null;
    cur.sided = true;
    const peer = ctx.peers.find((p) => p.slotId === this.#callOn);
    const beside = peer ? besidePeer(ctx, peer) : null;
    if (beside === null) return null;
    this.#current = { ...cur, decision: { ...cur.decision, ...beside } };
    return { decision: this.#current.decision };
  }

  /** 熟睡：体力回满且作息允许、或白天体力够了、或睡满上限时醒来 */
  #sleptEnough(ctx: IntentContext): boolean {
    const c = ctx.schedule;
    const e = this.#drives.energy;
    if (this.#sleptSec < (this.#told ? TOLD_SLEEP_SEC : OWN_SLEEP_SEC)) return false;
    return (e >= 98 && c >= 0.6) || (c >= 0.95 && e >= 70) || this.#sleptSec >= MAX_SLEEP_SEC;
  }

  /** 自己醒的：好一阵子不再犯困 */
  #wokeUp(): void {
    this.#asleep = false;
    this.#current = null;
    this.#tick = this.#wakeSec + this.#afterReaction();
    this.#wakeProtect = OWN_AWAKE_SEC;
  }

  /** 睡在画外的那张床上：该醒的时候醒过来，回到画面里 */
  #wakeUnseen(ctx: IntentContext): BrainDecision | null {
    const away = ctx.loco.offscreenDurationSec;
    const reading = ctx.snapshot.signals.idleMs < READER_AWAY_MS;
    const follow = reading && (this.#newPage !== null ? away >= FOLLOW_NEW_PAGE_SEC : away >= FOLLOW_AFTER_SEC + this.#followLag && (!this.#told || this.#sleptSec >= TOLD_SLEEP_SEC));
    if (!follow && !this.#sleptEnough(ctx)) return null;
    // 同伴正在动：等它忙完再来，不两只一起冒出来
    if (this.#peerBusy > 0 && this.#newPage === null) return null;
    this.#wokeUp();
    this.#away = true;
    this.#followLag = this.#random() * FOLLOW_SPREAD_SEC;
    // 没人看见它醒，回来的时候已经醒透了：不落了地再补一个懒腰，看看这是哪儿就好（#sweptAway）
    return { type: 'pose', pose: 'idle', expression: 'neutral', gaze: null, durationSec: 1 };
  }

  /** 对访客的反应正做到一半，或者下半截还排着队 */
  #reactingNow(): boolean {
    const cur = this.#current;
    return this.#landing !== null || (cur !== null && REACTION_IDS.has(cur.id) && cur.t < cur.hold) || this.#pending.some((p) => REACTION_IDS.has(p.id));
  }

  /** 触发型意图（IntentDefinition.instant）：每帧检查，满足就立刻接管；正在做的就是它时不重复触发 */
  #instant(ctx: IntentContext): BrainDecision | null {
    if (ctx.loco.stance !== 'grounded' || this.#peerBusy > 0 || ctx.choosing === true || this.#away) return null;
    // 脚刚沾地：站定了再说
    if (this.#t - this.#airborneAt < STAND_BEFORE_WAVE_SEC) return null;
    // 懒腰没伸完、正晕着、正瞪着人：这一串做完再说，不晕到一半耍起把戏来。还闷着、刚被折腾过的也不玩
    if (this.#reactingNow() || this.#sour() || this.#t < Math.max(this.#waryUntil, this.#calmUntil)) return null;
    for (const intent of this.#intents) {
      if (!intent.instant || this.#current?.id === intent.id) continue;
      const s = intent.score(ctx);
      if (!(s > 0) || !Number.isFinite(s)) continue;
      const d = intent.decide(ctx);
      if (!d) continue;
      this.#current = { id: intent.id, decision: d, t: 0, hold: intent.holdSec(ctx), routine: null };
      this.#tick = TICK_MIN_SEC + this.#random() * (TICK_MAX_SEC - TICK_MIN_SEC);
      if (this.#streak?.id !== intent.id) this.#streak = { id: intent.id, since: this.#t };
      this.#started.set(intent.id, this.#t);
      return d;
    }
    return null;
  }

  #finished(cur: Current, ctx: IntentContext): boolean {
    const d = cur.decision;
    const { loco } = ctx;
    if (cur.stuck === true) return true;
    // 身子说得清演没演完的，演完了、收一收再算完；没演成的（够不着）也算完
    if (d.type === 'castSkill' && this.#performing === false) return cur.t > SET_OUT_SEC && this.#t - this.#actedAt >= AFTER_ACT_SEC;
    // 台面长，散步走得比预计的久：走到头再算完。半路上说坐下，身子还走着、坐不下来，到了也只是干站着
    // 走过去跟同伴打招呼的也一样；到了它跟前，站定了先招呼，不接着就想下一件事
    const calling = d.type === 'navigate' && this.#callOn !== null;
    if ((d.type === 'wanderPlatform' || calling) && loco.inTransit && cur.t < STROLL_MAX_SEC) return false;
    if (calling && loco.anchorPlatformId === d.targetPlatformId && this.#settledSec < STAND_BEFORE_WAVE_SEC + SET_OUT_SEC) return false;
    // 不是专程来的，可正好走到了同伴跟前：也先站定、挥了手，再坐下、翻开书
    if ((d.type === 'navigate' || d.type === 'wanderPlatform') && cur.moved === true && !loco.inTransit && this.#settledSec < STAND_BEFORE_WAVE_SEC + SET_OUT_SEC && this.#aboutToGreet(ctx)) return false;
    if (this.#untilCalm(cur)) return !this.#cross;
    if (cur.t >= cur.hold) return true;
    // 到了，或运动层放弃了（路不通、目标被滚走）：都算这一步结束，不原地站满 25 秒
    if (d.type !== 'navigate' && d.type !== 'wanderPlatform') return false;
    if (cur.t <= SET_OUT_SEC || loco.inTransit || (d.type === 'navigate' && loco.stance !== 'grounded')) return false;
    const there = d.type === 'navigate' && loco.anchorPlatformId === d.targetPlatformId;
    if (cur.moved !== true && !there) cur.stuck = true;
    else if (d.type === 'navigate' && !there) this.#leaveAlone(d.targetPlatformId);
    return true;
  }

  #untilCalm(cur: Current): boolean {
    return this.#intents.some((i) => i.id === cur.id && i.untilCalm === true);
  }

  /** 去不成的地方先不想它。换个地方站、页面滚过、换了页，路就不一样了，另说（#reachable、#trackVisit） */
  #leaveAlone(id: EntityId): void {
    const p = this.#platforms.find((q) => q.id === id);
    if (p) this.#outOfReach.set(id, { until: this.#t + LEAVE_ALONE_SEC, y: p.rect.y });
  }

  #reachable(p: Platform): boolean {
    const was = this.#outOfReach.get(p.id);
    if (was === undefined || (this.#t < was.until && Math.abs(p.rect.y - was.y) <= this.#heightPx)) return was === undefined;
    this.#outOfReach.delete(p.id);
    return true;
  }

  /** 身子一直坐着没动：接着坐，把那个姿势再续上一段。站着的返回 null */
  #stayPut(): { decision: BrainDecision } | null {
    const seat = this.#seat?.cur;
    if (seat?.decision.type !== 'pose') return null;
    // 打着盹被点醒的：睁着眼接着歇，不当场又睡过去
    this.#current = isNap(seat) && this.#wakeProtect > 0 ? { id: 'restSit', decision: { ...seat.decision, expression: 'neutral' }, t: 0, hold: seat.hold, routine: null } : { ...seat, t: 0 };
    return { decision: this.#current.decision };
  }

  /** 记下身子这会儿是不是坐着、是哪一种坐法。看过来、看过去的（SEATED_LOOKS）坐姿没变，看完要接着原来那个 */
  #trackSeat(decision: BrainDecision | null, moving: boolean): void {
    const cur = this.#current;
    if (decision === null || cur === null || cur.decision !== decision) return;
    if (decision.type === 'navigate' || decision.type === 'wanderPlatform' || decision.type === 'peek') return; // 还没动身，动了再说
    if (decision.type !== 'pose' || !SEATED_POSES.has(decision.pose)) this.#seat = null;
    else if (SEATED_LOOKS.has(cur.id) && this.#seat) this.#seat.left = decision.durationSec;
    else this.#seat = { cur, left: decision.durationSec, strayed: moving ? Infinity : 0 };
  }

  #advanceRoutine(run: RoutineRun, ctx: IntentContext): BrainDecision | null {
    while (run.index + 1 < run.chain.beats.length) {
      run.index++;
      const beat = run.chain.beats[run.index];
      const d = beat?.decide(ctx, run) ?? null;
      if (beat && d) {
        this.#current = { id: `routine:${run.chain.id}`, decision: d, t: 0, hold: beat.holdSec(ctx, run), routine: run };
        return d;
      }
    }
    return null;
  }

  #chooseUtility(ctx: IntentContext, currentId: string | null): { decision: BrainDecision } | null {
    type Cand = { id: string; score: number; intent: IntentDefinition | null; routine: RoutineChain | null };
    const cands: Cand[] = [];
    const streakPenalty = (id: string): number => (this.#streak?.id === id && id !== 'sleep' && this.#t - this.#streak.since > MAX_STREAK_SEC ? 0.3 : 1);
    const cooling = (id: string, sec: number | undefined): boolean => id !== currentId && sec !== undefined && this.#t - (this.#started.get(id) ?? -Infinity) < sec;
    const balance = this.#balanceFactors(ctx);
    // 刚动过、或同伴正在动：只在歇着的几样里挑。不归类的意图（躲开留白区、睡前去找地方）不受限
    const still = this.#pause > 0 || this.#hush > 0;
    // 访客正开着它的菜单、替它挑地方：一样也不走开，留白区也等他点完再让
    const hushed = (kind: ActivityKind | undefined): boolean => (ctx.choosing === true ? kind !== 'rest' : still && kind !== undefined && kind !== 'rest');
    // 正在气头上：只歇着，躲起来的那种另说（whenCross），不去逛、不耍把戏、不找同伴
    const sulky = (kind: ActivityKind | undefined, whenCross: boolean | undefined): boolean => this.#cross && whenCross !== true && kind !== undefined && kind !== 'rest';
    for (const intent of this.#intents) {
      if (intent.instant || (hushed(intent.kind) && !(this.#cross && intent.whenCross === true)) || sulky(intent.kind, intent.whenCross) || cooling(intent.id, intent.cooldownSec)) continue;
      let s = intent.score(ctx);
      if (!(s > 0) || !Number.isFinite(s)) continue;
      if (intent.id === currentId) s += HYSTERESIS;
      cands.push({ id: intent.id, score: s * streakPenalty(intent.id) * (intent.kind ? balance[intent.kind] : 1), intent, routine: null });
    }
    for (const r of this.#routines) {
      const id = `routine:${r.id}`;
      if (hushed(r.kind) || sulky(r.kind, false) || cooling(id, r.cooldownSec)) continue;
      let s = r.score(ctx);
      if (!(s > 0) || !Number.isFinite(s)) continue;
      if (id === currentId) s += HYSTERESIS;
      cands.push({ id, score: s * streakPenalty(id) * (r.kind ? balance[r.kind] : 1), intent: null, routine: r });
    }
    cands.sort((a, b) => b.score - a.score);
    this.#scores = cands.map((x) => ({ id: x.id, score: Math.round(x.score * 1000) / 1000 }));
    let top = cands.slice(0, 3);
    // 这一回已经试过的：重新挑的时候不再算进来，一个念头一回只问一次
    const tried = new Set<Cand>();
    this.#nowhereToGo(); // 上一回的不算
    while (top.length > 0) {
      const pick = softmax(top, this.#random);
      if (!pick) return null;
      if (pick.id === currentId) return null; // 迟滞胜出：继续当前意图
      const out = this.#start(pick, ctx);
      if (out) {
        this.#streakBefore = this.#streak;
        if (this.#streak?.id !== pick.id) this.#streak = { id: pick.id, since: this.#t };
        this.#started.set(pick.id, this.#t);
        // 起了意未必动得成（那儿过不去）：也隔一会儿再想，不接着一处处试
        const kind = pick.intent?.kind ?? pick.routine?.kind;
        if (kind !== undefined && kind !== 'rest') this.#pause = Math.max(this.#pause, Math.min(RETRY_SEC, this.#pauseRange[0]));
        return { decision: out };
      }
      tried.add(pick);
      top.splice(top.indexOf(pick), 1);
      // 想去走走，可看得见的地方都去不成：这一趟就算了，接着歇，不改成在原地来回走
      if (this.#nowhereToGo()) {
        this.#pause = Math.max(this.#pause, this.#nextPause());
        top = cands.filter((c) => !tried.has(c) && (c.intent?.kind ?? c.routine?.kind) === 'rest').slice(0, 3);
      }
    }
    return null;
  }

  /** 刚才那一问（pickInterestingPlatform）是不是看得见的地方都去不成；问过就清掉 */
  #nowhereToGo(): boolean {
    const was = this.#nowhere;
    this.#nowhere = false;
    return was;
  }

  #start(c: { id: string; intent: IntentDefinition | null; routine: RoutineChain | null }, ctx: IntentContext): BrainDecision | null {
    // 这儿就快待不下去了（访客放它来的、压着字的地方）：站着等，不刚坐下就起来走
    const brief = this.#seat === null && (ctx.loco.leavingInSec ?? Infinity) < SEAT_WORTH_SEC;
    if (brief && (c.id === 'sleep' || c.id === 'routine:bedtime')) return null;
    if (c.intent) {
      const d = c.intent.decide(ctx);
      if (brief && d?.type === 'pose' && SEATED_POSES.has(d.pose)) return null;
      // 困了不是一下就睡着：走“入睡”那条链，打哈欠、趴下、闭眼
      const bedtime = d?.type === 'sleep' ? this.#routines.find((r) => r.id === 'bedtime') : undefined;
      if (bedtime) return this.#start({ id: c.id, intent: null, routine: bedtime }, ctx);
      const about = d?.type === 'pose' && c.intent.kind === 'rest' && !SEATED_POSES.has(d.pose) ? d.durationSec + STAND_ABOUT_SEC : Infinity;
      if (d) this.#current = { id: c.id, decision: d, t: 0, hold: Math.min(c.intent.holdSec(ctx), about), routine: null };
      this.#callOn = c.id === 'greetPeer' && d?.type === 'navigate' ? (ctx.peers.find((p) => p.anchorPlatformId === d.targetPlatformId)?.slotId ?? null) : null;
      return d;
    }
    if (c.routine) {
      const run: RoutineRun = { chain: c.routine, index: -1, memo: new Map() };
      return this.#advanceRoutine(run, ctx);
    }
    return null;
  }

  // ───────────── 活动配比 ─────────────

  /** 这一帧在做哪一类事：表演中、在走、在打招呼，其余都算歇着 */
  #trackShare(dt: number, moving: boolean): void {
    const cur = this.#current;
    let now: ActivityKind = 'rest';
    if (!this.#asleep) {
      if (cur?.decision.type === 'castSkill') now = 'skill';
      else if (moving) now = 'move';
      else if (cur && SOCIAL_IDS.has(cur.id)) now = 'social';
    }
    const k = 1 - Math.exp(-dt / BALANCE_WINDOW_SEC);
    for (const kind of ACTIVITY_KINDS) this.#share[kind] += ((kind === now ? 1 : 0) - this.#share[kind]) * k;
  }

  #nextPause(): number {
    const [min, max] = this.#pauseRange;
    return min + this.#random() * Math.max(0, max - min);
  }

  /** 自己动着的时候把歇脚的时间重新定好，停下才开始倒数；同伴在动也一样等它停下 */
  #trackQuiet(dt: number, moving: boolean, peers: ReadonlyArray<PetPeerInfo>, scrolling: boolean): void {
    const cur = this.#current;
    const active = !this.#asleep && (moving || cur?.decision.type === 'castSkill' || (cur !== null && SOCIAL_IDS.has(cur.id)));
    if (active && !this.#busy) this.#pause = this.#nextPause();
    if (!active) this.#pause = Math.max(0, this.#pause - dt);
    this.#busy = active;
    this.#hush = Math.max(0, this.#hush - dt);
    this.#peerBusy = Math.max(0, this.#peerBusy - dt);
    for (const p of peers) {
      const was = this.#peerAt.get(p.slotId);
      this.#peerAt.set(p.slotId, { x: p.x, y: p.y });
      // 被访客拎着的不算：那是访客在玩
      const acting = p.performing === true || waving(p) || p.action === PEEK_UP_POSE || p.stance === 'airborne' || p.stance === 'climbing';
      const moved = was !== undefined && Math.abs(was.x - p.x) + Math.abs(was.y - p.y) > PEER_MOVED_PX;
      if (waving(p)) this.#peerWavedAt = this.#t;
      if (p.stance === 'dragged' || (!acting && !moved)) continue;
      this.#hush = PEER_HUSH_SEC;
      // 只是跟着页面滚的，不算它在忙：访客滚完要等的回应（换页、受惊）等不了那么久
      if (acting || !scrolling) this.#peerBusy = PEER_BUSY_SEC;
    }
  }

  /** 每一类意图的分数倍率：配比 ÷ 实际占比（做多了 < 1，做少了 > 1） */
  #balanceFactors(ctx: IntentContext): Record<ActivityKind, number> {
    const target = { ...this.#balance };
    if (ctx.snapshot.viewport.width < NARROW_PX) {
      const cut = target.move * (1 - NARROW_MOVE_SCALE);
      target.move -= cut;
      target.rest += cut;
    }
    const f = (kind: ActivityKind): number => Math.min(BALANCE_MAX, Math.max(BALANCE_MIN, Math.pow(target[kind] / Math.max(0.02, this.#share[kind]), BALANCE_GAIN)));
    return { rest: f('rest'), move: f('move'), skill: f('skill'), social: f('social') };
  }

  // ───────────── 观察 ─────────────

  #trackVisit(snap: PageSnapshot, loco: LocomotionSnapshot): void {
    const id = loco.anchorPlatformId;
    if (id === this.#lastAnchor || loco.stance !== 'grounded' || loco.inTransit) return;
    this.#lastAnchor = id;
    this.#outOfReach.clear();
    const p = id === null ? null : snap.platforms.find((q) => q.id === id) ?? null;
    if (!p) return;
    const isNew = this.#explore.visit(p);
    if (p.semantic !== 'edge') this.#semanticCounts[p.semantic] = (this.#semanticCounts[p.semantic] ?? 0) + 1;
    // 完成新平台探访：好奇心 -16
    if (isNew && p.semantic !== 'edge') this.#drives.curiosity = clamp100(this.#drives.curiosity - 16);
  }

  /**
   * 还没打招呼：从落地、露着脸算起，过了 WELCOME_WITHIN_SEC 还没机会开口就不打了。弹窗开着、正填密码时它背着身、捂着眼，不算；
   * 正挪到空一点的地方去打招呼的，路上也不算，不然走到了反而不说了。出了画面再回来，是又来了一回
   */
  #trackWelcome(dt: number, snap: PageSnapshot, loco: LocomotionSnapshot): void {
    if (!this.#firstMeet && !this.#reunionPending) return;
    if (loco.offscreenDurationSec > 0) this.#here = 0;
    else if (loco.stance === 'grounded' && !turnsAway(snap) && this.#current?.id !== 'makeRoom') this.#here += dt;
    if (this.#here < WELCOME_WITHIN_SEC) return;
    this.#firstMeet = false;
    this.#reunionPending = false;
  }

  #trackPeers(ctx: StepCtx): void {
    // 同屏相遇就记住对方种类与时间（每分钟刷新一次即可）
    if (Math.floor(this.#t / 60) === Math.floor((this.#t - 1e-9) / 60) && this.#t > 1e-9) return;
    for (const p of ctx.peers) if (Math.hypot(p.x - ctx.loco.x, p.y - ctx.loco.y) < GREET_RANGE_PX * 2) this.#rememberPeer(p.petId);
  }

  #rememberPeer(petId: string): void {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(petId)) return;
    this.#peerMemory[petId] = this.#nowMs;
    const keys = Object.keys(this.#peerMemory);
    if (keys.length > MAX_REMEMBERED_PEERS) {
      const oldest = keys.reduce((a, b) => ((this.#peerMemory[a] ?? 0) <= (this.#peerMemory[b] ?? 0) ? a : b));
      const { [oldest]: _drop, ...rest } = this.#peerMemory;
      this.#peerMemory = rest;
    }
  }

  // ───────────── 工具 ─────────────

  #intentContext(ctx: StepCtx, c: number): IntentContext {
    const h = this.#heightPx;
    const bodyRect = (x: number, y: number): Rect2D => ({ x: x - h * 0.375, y: y - h, width: h * 0.75, height: h });
    const above = h * this.#paintBox.above;
    const half = h * this.#paintBox.halfWidth;
    const paintRect = (x: number, y: number): Rect2D => ({ x: x - half, y: y - above, width: half * 2, height: above });
    const favorite = this.#favoriteFixed ?? favoriteOf(this.#semanticCounts);
    return {
      snapshot: ctx.snapshot,
      loco: ctx.loco,
      peers: ctx.peers,
      localHour: ctx.localHour,
      reducedMotion: ctx.reducedMotion,
      availableSkills: ctx.availableSkills,
      drives: this.#drives,
      stimuli: this.#stimuli,
      personality: this.#p,
      schedule: c,
      typing: this.#typing,
      choosing: ctx.choosing === true,
      wakeProtected: this.#wakeProtect > 0,
      cross: this.#cross,
      seated: this.#seat?.cur.decision.type === 'pose' ? this.#seat.cur.decision.pose : null,
      sinceLook: this.#t - this.#lookedAt,
      placed: this.#putOn !== null,
      explore: this.#explore,
      random: this.#random,
      bodyRect,
      pickInterestingPlatform: (opts): Platform | null => {
        const occupied = ctx.peers.flatMap((q) => (q.anchorPlatformId !== null && (q.stance === 'grounded' || q.stance === 'sleeping') ? [q.anchorPlatformId] : []));
        const scored = scorePlatforms(ctx.snapshot, this.#explore, { personality: this.#p, favoriteSemantic: favorite, interests: this.#interests, here: { x: ctx.loco.x, y: ctx.loco.y }, anchorId: ctx.loco.anchorPlatformId, bodyRect: paintRect, occupied });
        const top = scored.filter((x) => this.#reachable(x.platform) || opts?.anywhere === true).slice(0, 5);
        this.#nowhere = top.length === 0 && scored.length > 0;
        const total = top.reduce((s, x) => s + x.score, 0);
        if (!(total > 0)) return null;
        let r = this.#random() * total;
        for (const x of top) {
          r -= x.score;
          if (r <= 0) return x.platform;
        }
        return top[0]?.platform ?? null;
      },
      anchor: (): Platform | null => {
        const id = ctx.loco.anchorPlatformId;
        return id === null ? null : (ctx.snapshot.platforms.find((p) => p.id === id) ?? null);
      },
    };
  }

  #push(p: Pending): void {
    if (this.#pending.length < 4) this.#pending.push(p);
  }

  /** 来了新的动静：上一个反应还没做的下半截不做了 */
  #dropNext(): void {
    this.#pending = this.#pending.filter((p) => p.next !== true);
  }

  #afterReaction(): number {
    return between(AFTER_REACTION_SEC, this.#random);
  }

  #react(expr: string, sec: number): void {
    this.#reaction = { expr, t: sec };
  }

  #wake(line: string | null): void {
    if (!this.#asleep) return;
    this.#asleep = false;
    this.#current = null;
    // 叫醒了就醒一阵子：夜里碰它一下，不睁眼伸个懒腰又当场倒下
    this.#wakeProtect = Math.max(this.#wakeProtect, WAKE_PROTECT_SEC);
    this.#push({ id: 'wake', decision: { type: 'pose', pose: 'stretch', expression: 'sleepy', gaze: null, durationSec: this.#wakeSec }, say: line ?? undefined });
  }

  #expression(): string {
    const d = this.#drives;
    const s = this.#stimuli;
    // 脚不沾地：悬着一颗心，不若无其事
    if (this.#held) return this.#t - Math.max(this.#grabbedAt, this.#shakenAt) < HELD_STARTLED_SEC ? 'surprised' : this.#cross ? this.#soreFace() : this.#cooling ? this.#coolingFace : 'curious';
    if (this.#dizzy > 0) return 'dizzy';
    if (this.#reaction) return this.#reaction.expr;
    if (this.#asleep) return 'sleepy';
    if (this.#cross) return this.#soreFace();
    // 气刚过去、还闷着：心里再暖也先闷一会儿，不板着脸一下子笑出来、笑完又闷回去
    if (this.#cooling) return this.#coolingFace;
    // 吃惊、陶醉是一下子的事（见 #react），过后留在脸上的是好奇、是高兴：不然一直张着嘴、闭着眼站在那儿
    if (this.#glow) return 'happy';
    if (s.arousal > 45) return 'curious';
    if (d.energy < 30) return 'sleepy';
    if (this.#typing && this.#p.studious >= 0.7) return 'focused';
    if (d.mood > 78) return 'happy';
    if (d.mood < 38) return 'sad';
    if (d.curiosity > 75) return 'curious';
    return 'neutral';
  }
}

const between = ([min, max]: readonly [number, number], random: () => number): number => min + random() * (max - min);
/** 同伴正在挥手、欢呼 */
const waving = (p: PetPeerInfo): boolean => p.action === 'wave' || p.action === 'cheer';
/** 同伴一帧里挪了这么多算在走（页面滚动带着它走的也算，那时大家都别动） */
const PEER_MOVED_PX = 0.2;
const ACTIVITY_KINDS: ReadonlyArray<ActivityKind> = ['rest', 'move', 'skill', 'social'];
/** 对访客的反应：做完站着缓一缓，不马上去忙自己的 */
const REACTION_IDS: ReadonlySet<string> = new Set(['peekUp', 'tapLook', 'pokedAnnoyed', 'sulk', 'softened', 'petted', 'dizzy', 'glare', 'worry', 'answerPeer', 'notice', 'whereAmI', 'lookAround', 'tidy', 'bumped', 'lookUp', 'putDown', 'wake', 'hello', 'reunion']);
/** 从台面后面探头亮相的那个姿态（LifeMindConfig.gestures.peekUp） */
export const PEEK_UP_POSE = 'x-peekUp';
/** 站长写在 `data-pawge-cue` 里的这个词：请刚来的宠物从这块台面后面探头亮相 */
const PEEK_CUE = 'peek';
/** 身子上的事：没做完以前，别的反应都得等着（#recovering） */
const BODY_IDS: ReadonlySet<string> = new Set(['wake', 'dizzy']);
/** 只是看过来、看过去：坐着的不站起来，看完接着坐 */
const SEATED_LOOKS: ReadonlySet<string> = new Set(['tapLook', 'worry', 'answerPeer', 'notice']);
/** 坐着、趴着的样子：摸它、点它不用站起来 */
const SEATED_POSES: ReadonlySet<string> = new Set(['sit', 'read', 'lie']);
/** 弹窗开着、正在填密码：这会儿它背着身、捂着眼 */
const turnsAway = (snap: PageSnapshot): boolean => snap.viewport.modalActive || snap.avoidZones.some((z) => z.id === snap.signals.focusedAvoidZoneId && z.reason === 'sensitiveInput');
/** 算作“社交”的决策：问候同伴、初次见面、重逢 */
const SOCIAL_IDS: ReadonlySet<string> = new Set(['greetPeer', 'hello', 'reunion', 'hostCue']);

function holdOf(d: BrainDecision): number {
  switch (d.type) {
    case 'pose':
      return d.durationSec;
    case 'peek':
      return d.durationSec + 1;
    case 'navigate':
      return 25;
    case 'wanderPlatform':
      return 8;
    case 'castSkill':
      return 6;
    case 'sleep':
      return 60;
  }
}

/** 前三名的 Softmax 抽样（温度 0.12） */
function softmax<T extends { readonly score: number }>(items: ReadonlyArray<T>, random: () => number): T | null {
  if (items.length === 0) return null;
  const max = Math.max(...items.map((i) => i.score));
  const w = items.map((i) => Math.exp((i.score - max) / SOFTMAX_T));
  const total = w.reduce((a, b) => a + b, 0);
  let r = random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= w[i] ?? 0;
    if (r <= 0) return items[i] ?? null;
  }
  return items.at(-1) ?? null;
}

/** 工厂：宠物配置里 createMind: () => createLifeMind({ personality, schedule }) */
export function createLifeMind(config: LifeMindConfig = {}): LifeMind {
  return new LifeMind(config);
}
