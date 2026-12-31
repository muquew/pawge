/** 感知层阈值（蓝图第 4 章）。集中在此，便于 Studio 展示与测试引用。 */

/** 单个空闲时间片的扫描预算（毫秒），达到即截断 */
export const SCAN_BUDGET_MS = 8;
/**
 * 没有 requestIdleCallback 的浏览器（Safari）：看不到这一帧还剩多少时间，量样式、问某一点叠着谁也慢一截，
 * 最后一个节点常常多花两三毫秒。每片少排一点，超出去的也还在预算里
 */
export const SCAN_FRAME_BUDGET_MS = 5;
/** 刚打开、刚滚过页面，画面里的东西还没认全的这一会儿多排一点：一帧才做一片，排短了刚滚到的卡片要多隔好几帧才认得出来 */
export const SCAN_HURRY_BUDGET_MS = 7;
export const SCAN_HURRY_MS = 1000;
/**
 * 浏览器一直说没空也最多等这么久就排一片。手指刚滑过、刚点过的一两秒里 Chrome 不给空闲时间片（它在等下一个手势），
 * 全靠超时：等得久、一片又短，新露出来的卡片要两秒才认得出，访客那时点的演示宠物就找不到地方站
 */
export const SCAN_WAIT_MS = 100;
export const SCAN_HURRY_WAIT_MS = 50;
/**
 * 时间片末尾为收尾工作（淘汰过期实体、模态与应用型判断）预留的时间：遍历在“截止 - 预留”处停下，
 * 预留不够时收尾挪到下一片，保证单片总耗时不越过预算（单个节点的测量无法再切分，仍可能略超）。
 */
export const SCAN_FINISH_RESERVE_MS = 2;
/** 还有没扫到的东西时，重测尺寸变过的最多用掉一片里的这么多 */
export const REMEASURE_SHARE = 0.5;
/** 扫描一直占满时间时，最多让这么多片就去屏幕上取点看看有没有漏掉的弹窗 */
export const LOOK_WAIT_SLICES = 6;
/** 一轮全量扫描最多测量的候选节点数 */
export const MAX_CANDIDATES = 600;
/** 名额用完后，画面里看得见的还接着量，到这么多为止 */
export const MAX_ON_SCREEN_CANDIDATES = 2000;
/** 平台的最小尺寸（CSS 像素） */
export const MIN_PLATFORM_WIDTH = 48;
export const MIN_PLATFORM_HEIGHT = 16;
/** 一道分隔线（矮于 MIN_PLATFORM_HEIGHT）至少这么长才当台面 */
export const MIN_RULE_WIDTH = 120;
/** 点了名的元素不大于这么多才当小图案登记（图标、画出来的光标）；大的外壳不算，不然整块都站不了 */
export const ASKED_MAX_PX = 240;
/** 只有图标的按钮、链接：边长在这之间才记下来，身子和气泡让开 */
export const ICON_MIN_PX = 12;
export const ICON_MAX_PX = 72;
/** 这么小的图案本身就是信息（对比表里的勾和叉、星级、状态圆点），在不在按钮里都让开；再大的多半是装饰插图 */
export const MARK_MIN_PX = 8;
export const MARK_MAX_PX = 40;
/** walkableSegments 中短于该值的段丢弃 */
export const MIN_SEGMENT_PX = 12;
/** 子元素顶边在外层台面顶边下面不到这么多像素，就不另算一块台面（宠物站在那上面会陷进外层的上沿）；上下两块挨着的边同理 */
export const NESTED_TOP_SNAP_PX = 14;
/** 距视口多远以内的元素算“附近”（以视口高度为单位，对应 IntersectionObserver rootMargin 50%） */
export const NEAR_VIEWPORT_RATIO = 0.5;
/** 悬浮挂件：面积小于视口该比例、贴近底角 */
export const FLOATING_WIDGET_MAX_AREA = 0.12;
export const FLOATING_WIDGET_EDGE_PX = 160;
/** 贴着底角的透明大框（聊天插件的 iframe，常比里面的按钮大得多）：按钮在哪儿读不到，让开框角上这么大一块 */
export const WIDGET_CORNER_PX = 100;
/** T1 合成效果允许的最大面积（视口占比） */
export const COMPOSITE_MAX_AREA = 0.35;
/** 常前遮挡体（吸顶栏等）最大面积 */
export const FRONT_OCCLUDER_MAX_AREA = 0.35;
/** isTyping：焦点在可编辑区且该时长内有 keydown */
export const TYPING_WINDOW_MS = 1500;
/** 变更风暴：每秒超过该条数并持续 STORM_SUSTAIN_MS 即降级，平息 STORM_CALM_MS 后恢复 */
export const STORM_RECORDS_PER_SEC = 5000;
export const STORM_SUSTAIN_MS = 2000;
export const STORM_CALM_MS = 10_000;
/** 降级期间粗粒度增量重扫的间隔 */
export const DEGRADED_RESCAN_MS = 2000;
/** 路由变更后 signals.routeJustChanged 保持为真的时长 */
export const ROUTE_CHANGED_WINDOW_MS = 1500;
/** 应用型页面判定（蓝图 4.4） */
export const APP_SCROLL_RATIO = 1.1;
export const APP_DOMINANT_AREA = 0.6;
/** 内容高不过框的这么多倍，就算滚不动：滚到头，铺满框的画面也让不出一块站的地方（手机上 100vh 比地址栏还在时的窗口高一成多） */
export const STILL_SCROLL_RATIO = 1.2;
export const APP_MIN_PLATFORMS = 3;
/** 每帧最多重测的 sticky 节点数 */
export const MAX_STICKY_REMEASURE = 16;
/** 整块代理判定（蓝图 5.3） */
export const PAINT_MAX_DESCENDANTS = 12;
export const CLONE_MAX_NODES = 40;
/** 敏感输入的 name / id 关键词（只看属性名，不读值） */
export const SENSITIVE_NAME_PATTERN: RegExp = /(card|cc-?num|cvc|cvv|csc|otp|pin|passcode|one-?time|security-?code|verif)/i;
/** 不能单字抠取的复杂文字（按 lang 前缀判断；实际字符由 dom-sandbox 在签发时复核） */
export const COMPLEX_SCRIPT_LANGS: ReadonlySet<string> = new Set(['ar', 'fa', 'ur', 'ps', 'he', 'yi', 'hi', 'mr', 'ne', 'bn', 'pa', 'gu', 'or', 'ta', 'te', 'kn', 'ml', 'si', 'th', 'lo', 'km', 'my', 'bo']);
/** 平台合成 id：视口底边地面 */
export const GROUND_ID: string = 'pawge:ground';
/** 滚动条再宽也就这么宽：innerHeight 比 clientHeight 多出不止这些，就是手机上内容比屏幕宽、布局视口跟着变大的页面 */
export const SCROLLBAR_MAX_PX = 20;
/**
 * 地面让开留白区（data-pawge-avoid）：留白区伸进视口底边往上这么高的一条里，地面在它下面就断开，
 * 宠物沿底边走时不会停在它前面（最大的宠物站着约这么高）
 */
export const GROUND_KEEP_CLEAR_BAND_PX = 96;
/** 一行字刚从视口底边露出这么一点，还看不出是什么字：不为它断开地面 */
export const PEEKING_WORD_PX = 12;
/** 断开后剩下的地面窄于这个宽度就不要了：放不下一只宠物再留点空，站上去会贴着旁边的留白区（例如卡片网格两边的页边） */
export const GROUND_MIN_SEGMENT_PX = 120;
/** 画面里的台面被浮在上面的东西盖着、或者周围一直在变：隔这么久再核对一次边 */
export const EDGE_RECHECK_MS = 500;
/** 一直在变、核对结果却一直不变的页面，最久隔这么久核对一次 */
export const EDGE_RECHECK_MAX_MS = 2000;
/**
 * 一片里核对边最多用到第几毫秒：一直在变的页面上几乎每片都要核对，回回用满整片，机器一忙就超出单次扫描的预算；
 * 早点收手、分到多几片里做，反正画面里就那么几十个台面
 */
export const EDGE_SLICE_MS = 3;
/** 这一片已经花了这么久在别的事上（补扫、收尾），核对边就让到下一片单独做：两样各要浏览器算一遍布局，挤在一片里就超预算 */
export const EDGE_SHARE_MS = 1;
/** 每片至少问这么多点：贵的是一片里的头一次（浏览器先把页面的样式、布局算完），后面的很便宜；只问一点就停，片数反而翻几倍 */
export const EDGE_SLICE_POINTS = 8;
/**
 * 扫描和核对边都没做完时，每这么多片里留一整片给核对边，其余的先扫描。
 * 画面里还有一次都没核对过的（没核对过的不算台面）就隔一片一次：刚滚到的卡片早点能站
 */
export const EDGE_TURN_EVERY = 4;
/** 扫描把一片时间用完了就不再核对边，最多连着让这么多片 */
export const EDGE_WAIT_SLICES = 3;
/**
 * 下沿也能站的大版块、大图（铺满屏幕的头图、整段的底色）：至少占可见区这么宽、这么高（px）。
 * 小卡片的下沿不算：上沿就在头顶不远，站在框里像关在盒子里
 */
export const FOOT_MIN_WIDTH_RATIO = 0.6;
export const FOOT_MIN_HEIGHT_PX = 200;
/** 下沿这块台面有多厚（只是一道线） */
export const FOOT_HEIGHT_PX = 1;
/** 从页面里拿走的元素，它原来那一片还没重扫完：最多再留这么久，等顶替它的认出来 */
export const SWEEP_WAIT_MS = 400;
/** 滚动停下这么久才算停稳，再核对已经核对过的边 */
export const EDGE_SETTLE_MS = 200;
/**
 * 只有访客放才站的上沿（PageSnapshot.ledges）：画了框的至少这么宽、这么高（“新”那样的角标、小头像、迷你按钮）；
 * 更矮的是一道线（进度条、标题下的短线），要宽一点、颜色分明一点才算；嵌进来的页面再小就是统计用的，看不见
 */
export const LEDGE_MIN_WIDTH = 24;
export const LEDGE_MIN_HEIGHT = 16;
export const LEDGE_LINE_MIN_HEIGHT = 2;
export const LEDGE_EMBED_MIN_PX = 48;
/**
 * 歪着的上沿（转过一点的卡片、贴纸，斜着的标签）：歪过这个坡度就站不稳了。和别的东西比高低时分成一截一截，每截高低差这么多，
 * 最多这么多截（再长再斜的，每截差得就多一点，超过 LEAN_STEP_MAX_PX 的不认；够放下斜着横穿整个窗口的一条）
 */
export const LEAN_MAX_SLOPE = 0.18;
export const LEAN_STEP_PX = 2.4;
/** 歪着的东西宠物自己也会站的，只有正着量的框和真的上沿差在这么多以内的那一头 */
export const LEAN_LEVEL_PX = 3;
export const LEAN_STEP_MAX_PX = 5;
export const LEAN_STEPS_MAX = 28;
/** 歪得还不到这么多（px），照平的算 */
export const LEAN_MIN_PX = 2;
/** 占了窗口这么大一片的输入区是整个编辑器，不是一个框 */
export const LEDGE_EDITOR_MAX_AREA = 0.5;
/** 快照里画面外的最多给这么多处，离画面近的先给。画面里看得见的都给：访客放在哪一个上都该接得住 */
export const MAX_LEDGES = 80;
/** 通栏的条、顶边离页面（窗口）顶不到这么高的条：宠物在它上沿站不直，能站的是它的下沿（页头） */
export const BAR_HEADROOM_PX = 96;
/** 换页的几个信号隔这么久以内算同一次：内容先换上来、地址随后才变，或者地址变了紧接着又改写一回 */
export const ROUTE_MERGE_MS = 1500;
/** 地址变了以后这么久以内换上来的内容，换几回都是那一次的（先摆个占位的骨架，数据到了再换成真的） */
export const ROUTE_CONTENT_MS = 5000;
/**
 * 台面自己在动（悬停浮起、按下沉、整块滑进来）时一帧帧跟着量，所有正在动的加起来每帧最多量这么多回位置，轮着来；
 * 一段过渡、动画最多跟这么久，再长的（跑马灯）等它停下再重测
 */
export const FOLLOW_READS = 8;
export const FOLLOW_MAX_MS = 2000;
/**
 * 脚本播的动画（el.animate，常见的动画库都走它）没有开始的事件，跟着滚动条走的、暂停了又放开的也没有：
 * 隔这么久问一回浏览器这会儿有什么在播、走到哪儿了。
 * 在播的多，问一回就慢：问完歇上问的那段工夫的这么多倍，最多歇到 SCRIPTED_MAX_MS
 */
export const SCRIPTED_EVERY_MS = 50;
export const SCRIPTED_REST = 50;
export const SCRIPTED_MAX_MS = 1000;
/** 除了整个文档，最多再问这么多个组件里面（shadow root）；隔这么久重新找一回是哪些 */
export const SCRIPTED_ROOTS = 64;
export const SCRIPTED_ROOTS_MS = 1000;
export const ROOTS_LATELY = 16;
/** 同一个元素停了又播、播了又停：隔这么久才再为它重新量一回，越隔越久 */
export const SCRIPTED_SETTLE_MS = 250;
export const SCRIPTED_SETTLE_MAX_MS = 4000;
/** 面积（px²）小过这么多的，停在哪儿都挡不住什么 */
export const SCRIPTED_BIG_PX = 10_000;
/** 鼠标、手指点下去、松开、移上来、移开之后这么久里，每帧看一眼那儿能站的（最多这么多个）挪没挪：:hover、:active 没写过渡时什么信号都没有 */
export const POKE_MS = 100;
export const POKE_READS = 4;
