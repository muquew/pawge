import type {
  DiagnosticEntry,
  ElementRegistrar,
  EntityId,
  LeaseGeometryView,
  PageSnapshot,
  PawgeRuntimeModules,
  PerceptionController,
  PerceptionStats,
  Rect2D,
} from '@pawge/contracts';
import { isRendered, parentAcrossShadow, themeOf } from './classify.js';
import {
  APP_DOMINANT_AREA,
  APP_MIN_PLATFORMS,
  APP_SCROLL_RATIO,
  STILL_SCROLL_RATIO,
  DEGRADED_RESCAN_MS,
  EDGE_RECHECK_MAX_MS,
  EDGE_RECHECK_MS,
  EDGE_SETTLE_MS,
  EDGE_SHARE_MS,
  EDGE_SLICE_MS,
  EDGE_SLICE_POINTS,
  EDGE_TURN_EVERY,
  EDGE_WAIT_SLICES,
  GROUND_ID,
  GROUND_KEEP_CLEAR_BAND_PX,
  GROUND_MIN_SEGMENT_PX,
  LEAN_LEVEL_PX,
  MAX_LEDGES,
  MIN_SEGMENT_PX,
  NESTED_TOP_SNAP_PX,
  MAX_STICKY_REMEASURE,
  NEAR_VIEWPORT_RATIO,
  POKE_MS,
  SCROLLBAR_MAX_PX,
  STORM_CALM_MS,
  STORM_RECORDS_PER_SEC,
  STORM_SUSTAIN_MS,
  PEEKING_WORD_PX,
  LOOK_WAIT_SLICES,
  REMEASURE_SHARE,
  SCAN_FINISH_RESERVE_MS,
  SCAN_FRAME_BUDGET_MS,
  SCAN_HURRY_BUDGET_MS,
  SCAN_HURRY_MS,
  SCAN_HURRY_WAIT_MS,
  SCAN_WAIT_MS,
  ROOTS_LATELY,
  SWEEP_WAIT_MS,
} from './constants.js';
import { EdgeProbe, fullyPainted, SAMPLE_EVERY, topmostAt, type EdgeRuns, type Lid, type VisibleEdges } from './edges.js';
import { BOX_PROPERTY, Follower } from './follow.js';
import { IdleRunner } from './idle.js';
import { detectModal, type ModalState } from './modal.js';
import { arcInset, between, clipOf, cornerRect, extentOf, inkBox, inkRects, intersect, joined, left, levelPart, placed, recomputeClip, stepsOf, stretched, subtractSpan, translateSubtree, travelled, visibleSegments, walkableSegments, type Entity, type Ledge, type Scroller, type TopLine } from './model.js';
import { FOOT_SUFFIX, footOf, Scanner } from './scanner.js';
import { supportsCompositeAdd } from './shared/waapi.js';
import { SignalTracker } from './signals.js';

export type PerceptionDeps = Parameters<PawgeRuntimeModules['createPerception']>[0];

export interface PerceptionTuning {
  readonly stormRecordsPerSec: number;
  readonly stormSustainMs: number;
  readonly stormCalmMs: number;
}

export interface PerceptionEnv {
  readonly window: Window;
  readonly now?: (() => number) | undefined;
  /** 只供测试缩短风暴判定窗口 */
  readonly tuning?: Partial<PerceptionTuning> | undefined;
}

type Platform = PageSnapshot['platforms'][number];

const ATTRIBUTE_FILTER = ['class', 'style', 'hidden', 'open', 'aria-modal', 'data-pawge-perch', 'data-pawge-cue', 'data-pawge-sensitive', 'data-pawge-no-fx', 'data-pawge-ignore', 'data-pawge-avoid', 'data-pawge-occluder', 'data-pawge-material'];
const KNOWN_PAWGE_ATTRS = new Set(['data-pawge-perch', 'data-pawge-cue', 'data-pawge-sensitive', 'data-pawge-no-fx', 'data-pawge-ignore', 'data-pawge-avoid', 'data-pawge-occluder', 'data-pawge-material']);
const GROUND = GROUND_ID as EntityId;
/** 页面有变更后抽查几个元素的真实位置（看版面有没有整体挪动） */
const SHIFT_PROBES = 8;
/** 位置、高度差到这么多才算挪了（亚像素取整不算） */
const SHIFT_EPS_PX = 0.5;
/** 别的块盖住一条边至少这么宽才值得专门问一点 */
const CROSSING_MIN_PX = 8;
const DOMINANT = 'canvas, iframe, [role="application"], [contenteditable=""], [contenteditable="true"], .monaco-editor, .cm-editor, .ProseMirror, .leaflet-container, .mapboxgl-map, .maplibregl-map';

const MAIN = 'main, [role="main"]';

/** 拿走的这一块就是主内容，或者里面装着它 */
function holdsMain(n: Node): boolean {
  return n instanceof Element && (n.matches(MAIN) || n.querySelector(MAIN) !== null);
}

function percentile(sorted: ReadonlyArray<number>, p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}

/**
 * 空间感知控制器（蓝图第 4 章）：只读、读写分离；观察器回调只做 O(1) 标记，
 * 一切布局读取都在 8ms 空闲时间片里完成；beginFrame 只消费滚动增量并组装快照。
 */
export class DomPerception implements PerceptionController {
  readonly #win: Window;
  readonly #now: () => number;
  readonly #registrar: ElementRegistrar;
  readonly #leases: LeaseGeometryView;
  readonly #diag: (e: DiagnosticEntry) => void;
  readonly #tuning: PerceptionTuning;
  readonly #entities = new Map<EntityId, Entity>();
  readonly #scrollers = new Map<EntityId, Scroller>();
  /** 站点或访客点过名的元素（registerDynamicElement）：不是台面的小图案也登记下来，好让技能对着它演 */
  readonly #asked = new WeakSet<Element>();
  readonly #byElement = new WeakMap<Element, Entity>();
  readonly #feet = new WeakMap<Element, Entity>();
  /** 扫到时已经看不见的，等收尾时淘汰（#forgetGone） */
  readonly #gone = new Set<Element>();
  readonly #scrollerByElement = new WeakMap<Element, Scroller>();
  readonly #overlays = new Set<Element>();
  readonly #scanner: Scanner;
  readonly #idle: IdleRunner;
  readonly #signals: SignalTracker;
  readonly #follower: Follower;
  readonly #ac = new AbortController();
  readonly #mo: MutationObserver;
  readonly #ro: ResizeObserver | null;
  readonly #io: IntersectionObserver | null;
  /** 各观察对象上一次的高度：变了说明排在它后面的元素都挪了位置 */
  readonly #heights = new WeakMap<Element, number>();
  /** 版面挪过、附近的元素还没重测 */
  #shifted = false;
  /** 有变更刚处理过：抽查一下版面挪没挪 */
  #probe = false;
  readonly #dirtyRoots = new Set<Element>();
  readonly #scanDurations: number[] = [];
  #fullRequested = true;
  /** 眼前可能换了一批东西：正在看的这一轮作废，马上从头看 */
  #anew = true;
  /** 扫过东西，扫完后要看一眼屏幕上还有没有漏掉的（Scanner.lookAround） */
  #lookAround = false;
  #passFresh = false;
  /** 换过来的这一屏还没开始看 / 正在看的这一轮里有它（快照里的 stillReading） */
  #unread = true;
  #unreadPass = false;
  /** 画面里有东西的边一次都没核对过（最近一次拼快照时） */
  #edgesPending = false;
  /** 遍历已完成、收尾工作尚未做（上一片时间不够） */
  #finishPending = false;
  #winX: number;
  #winY: number;
  /** 看得见的窗口在布局视口里平移到哪儿了（见 #windowRect） */
  #panY = 0;
  #panDirty = false;
  #winDirty = false;
  #lastSync: number;
  #scrolled = false;
  /** 上一轮全量扫描以来累计的滚动位移：从未测过的远处元素只有全量扫描才能发现 */
  #scrollTravel = 0;
  #geomVersion = 0;
  #builtVersion = -1;
  #routeEpoch = 0;
  #modal: ModalState = { active: false, minZIndex: null };
  #pageStateDirty = false;
  #appLike = false;
  /** 窗口自己滚得走一大截（长网页）；内层滚动区的记在各自身上（Scroller.scrolls） */
  #pageScrolls = true;
  #frameId = 0;
  #snapshot: PageSnapshot | null = null;
  #lastOffsets = new Map<EntityId, string>();
  #paused = false;
  #disposed = false;
  #needsSweep = false;
  /** 这一批里最早被拿走的是什么时候 */
  #removedAt = 0;
  /** 页面滚过、变过：浮在上面的东西可能盖住或露出了别的台面，画面里的边都要再核对（隔 EDGE_RECHECK_MS 一次） */
  #edgesMoved = false;
  /** 上一片没核对完、或者没轮上：下一片只核对边，不补扫也不收尾；再下一片照常 */
  #edgesLeft = false;
  #edgesTurn = false;
  /** 上一回专门核对边之后又过了几片 */
  #edgesSkipped = 0;
  #fullAt = -Infinity;
  #remeasureAt = 0;
  #lookWaited = 0;
  /** 画面里还有一次都没核对过边的：它们还不在快照里，先看它们 */
  #edgesFresh = false;
  /** 每回只抽查三分之一的点（edges.ts）：页面动过之后要连着查这么多回，才算全看过 */
  #edgesTurns = 0;
  /** 鼠标停下来以后要把边从头看一遍的时刻（0 是不用看），和上一回这么看的时刻 */
  #lookAt = 0;
  #looked = 0;
  #edgesNext = 0;
  /** 一直在变的页面上，核对了几轮结果都没变就隔得久一点；结果变了、滚过、有东西进出画面就恢复 */
  #edgesEvery = EDGE_RECHECK_MS;
  #edgesChanged = false;
  #edgesKnown = 0;
  /** 连着几片时间都让扫描用完了，没轮上核对 */
  #edgesWaited = 0;
  #ledgesWaited = 0;
  #scrolledAt = -Infinity;
  /** 听着里面的过渡、动画的 shadow root */
  readonly #entered = new WeakSet<ShadowRoot>();
  /** 最近走进去过的 open shadow root：脚本播的动画要一处处问（Follower） */
  #roots: ReadonlyArray<WeakRef<ShadowRoot>> = [];
  /** 正借去做动作时扫到过的：量到的带着动作里的偏移、歪斜，还回来以后连同里面的重新扫 */
  readonly #leasedSeen = new Set<Element>();
  #staticAvoid: Array<PageSnapshot['avoidZones'][number]> = [];
  // 变更风暴
  #stormBucketStart = 0;
  #stormCount = 0;
  #stormOverSince: number | null = null;
  #degradedAt: number | null = null;
  #lastDegradedRescan = 0;

  constructor(deps: PerceptionDeps, env: PerceptionEnv) {
    const win = env.window as Window & typeof globalThis;
    this.#win = win;
    this.#now = env.now ?? (() => win.performance.now());
    this.#registrar = deps.registrar;
    this.#leases = deps.leases;
    this.#diag = deps.onDiagnostic;
    this.#tuning = { stormRecordsPerSec: STORM_RECORDS_PER_SEC, stormSustainMs: STORM_SUSTAIN_MS, stormCalmMs: STORM_CALM_MS, ...env.tuning };
    this.#winX = win.scrollX;
    this.#winY = win.scrollY;
    this.#lastSync = this.#now();
    const highlightApi = typeof (win as Window & { CSS?: { highlights?: unknown } }).CSS?.highlights !== 'undefined' && typeof (win as Window & { Highlight?: unknown }).Highlight === 'function';
    const compositeAdd = supportsCompositeAdd(win);

    this.#ro = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver((entries) => {
      for (const en of entries) {
        this.#markDirty(en.target);
        const h = en.borderBoxSize[0]?.blockSize ?? en.contentRect.height;
        const was = this.#heights.get(en.target);
        this.#heights.set(en.target, h);
        // 开始观察时的第一次回调只是报到；之后高度变了，排在它后面的元素大小没变、位置却都挪了，没有别的信号会说
        if (was !== undefined && Math.abs(was - h) > SHIFT_EPS_PX) this.#shifted = true;
      }
      this.#idle.schedule();
    }) : null;
    this.#ro?.observe(win.document.documentElement);
    if (win.document.body as HTMLElement | null) this.#ro?.observe(win.document.body);
    this.#io = typeof win.IntersectionObserver === 'function' ? new win.IntersectionObserver((entries) => {
      for (const en of entries) {
        // 被拿走的也会报一次“不在画面里”：它留到顶替它的认出来为止（#finishPass），这之前宠物还站在上面
        if (!en.target.isConnected) continue;
        for (const e of [this.#byElement.get(en.target), this.#feet.get(en.target)]) {
          if (!e) continue;
          const near = en.isIntersecting || this.#runsOnNearby(en.target);
          if (near && !e.near) e.dirty = true; // 回到附近时补测
          e.near = near;
          this.#geomVersion++;
        }
      }
      this.#idle.schedule();
    }, { rootMargin: `${String(NEAR_VIEWPORT_RATIO * 100)}%` }) : null;

    this.#scanner = new Scanner(win, this.#now, {
      registrar: this.#registrar,
      leases: this.#leases,
      entities: this.#entities,
      scrollers: this.#scrollers,
      byElement: this.#byElement,
      feet: this.#feet,
      scrollerByElement: this.#scrollerByElement,
      overlays: this.#overlays,
      viewport: () => this.#viewportSize(),
      highlightApi,
      compositeAdd,
      asked: (el) => this.#asked.has(el),
      observe: (el) => {
        this.#ro?.observe(el);
        this.#io?.observe(el);
      },
      forgetInside: (el) => {
        let gone = false;
        for (const e of this.#entities.values()) {
          const x = e.ref.deref();
          if (!x || x === el || !el.contains(x) || this.#leases.isFrozen(e.id)) continue;
          // 访客放得上去的留白区里照样有：只撤别的，放在上面的宠物脚下不空一下
          if (holds(e)) Object.assign(e, JUST_LEDGE);
          else this.#evict(e);
          gone = true;
        }
        if (gone) this.#geomVersion++;
      },
      entered: (root) => {
        // 里面的过渡、动画事件不出这个 shadow root
        if (this.#entered.has(root)) return;
        this.#entered.add(root);
        this.#roots = [...this.#roots.filter((q) => q.deref()?.isConnected === true), new WeakRef(root)].slice(-ROOTS_LATELY);
        this.#listenMoves(root);
      },
      leased: (el) => {
        this.#leasedSeen.add(el);
      },
      unseen: (el, whole) => {
        if (whole) this.#gone.add(el);
        else for (const e of [this.#byElement.get(el), this.#feet.get(el)]) if (e && !this.#leases.isFrozen(e.id)) this.#evict(e);
      },
    });
    this.#idle = new IdleRunner(win, this.#now, (deadline) => this.#idleTask(deadline), () => (this.#hurrying() ? SCAN_HURRY_BUDGET_MS : SCAN_FRAME_BUDGET_MS), () => (this.#hurrying() ? SCAN_HURRY_WAIT_MS : SCAN_WAIT_MS));
    this.#signals = new SignalTracker(win, this.#now);
    this.#follower = new Follower({
      entities: this.#entities,
      scrollers: this.#scrollers,
      byElement: this.#byElement,
      stands: (e) => (isKnownPlatform(e) && someEdge(e.edges)) || holds(e),
      isFrozen: (id) => this.#leases.isFrozen(id),
      isFixed: (el) => this.#scanner.styleOf(el).position === 'fixed',
      viewport: () => this.#viewportSize(),
      doc: win.document,
      entered: () => this.#roots.flatMap((q) => q.deref() ?? []),
      settled: (el) => this.#moveEnded(el, true),
      resized: (e) => this.#scanner.lean(e),
    });
    this.#signals.onRouteChange = () => {
      this.#routeEpoch++;
      this.#readAnew();
    };
    this.#signals.onMediaChange = () => {
      this.#geomVersion++;
    };

    this.#mo = new win.MutationObserver((records) => {
      this.#onMutations(records);
    });
    this.#observeDocument();
    this.#listen();
    this.#idle.schedule();
  }

  beginFrame(nowMs: number): PageSnapshot {
    if (this.#disposed || this.#paused) return this.getSnapshot();
    if (this.#shifted && !this.#anyFrozen()) this.#idle.schedule();
    if ((this.#edgesMoved || this.#edgesTurns > 0) && this.#now() >= Math.max(this.#edgesNext, this.#scrolledAt + EDGE_SETTLE_MS)) this.#idle.schedule();
    if (this.#lookAt > 0 && this.#now() >= Math.max(this.#lookAt, this.#looked + EDGE_RECHECK_MS, this.#scrolledAt + EDGE_SETTLE_MS)) this.#idle.schedule();
    for (const el of this.#leasedSeen) {
      const e = this.#byElement.get(el);
      if (e && this.#leases.isFrozen(e.id)) continue;
      this.#leasedSeen.delete(el);
      if (!el.isConnected) continue;
      this.#dirtyRoots.add(el);
      this.#idle.schedule();
    }
    this.#syncScroll();
    if (this.#scrolled) {
      this.#scrolled = false;
      this.#remeasureSticky();
    }
    if (this.#follower.step(this.#now())) this.#geomVersion++;
    const snap = this.#build(nowMs);
    this.#snapshot = snap;
    return snap;
  }

  getSnapshot(): PageSnapshot {
    if (this.#snapshot) return this.#snapshot;
    const snap = this.#build(this.#now());
    this.#snapshot = snap;
    return snap;
  }

  registerDynamicElement(el: Element): EntityId | null {
    if (this.#disposed || !el.isConnected) return null;
    this.#reconcileScroll();
    this.#asked.add(el);
    this.#scanner.enqueueSubtree(el, true);
    this.#scanner.step(this.#now() + 4); // 即时补测：插到了最前，先测它
    const added = this.#byElement.get(el);
    if (added) this.#probeEdges(Infinity, [added], Infinity, true); // 只有它一个，一次核对完
    this.#geomVersion++;
    this.#snapshot = null; // 同一帧内紧接着的 getSnapshot() 就要看得到它（编排 API 随后即按快照校验目标）
    if (this.#scanner.running) this.#idle.schedule();
    return this.#byElement.get(el)?.id ?? this.#registrar.register(el);
  }

  getStats(): PerceptionStats {
    const sorted = [...this.#scanDurations].sort((a, b) => a - b);
    let platforms = 0;
    for (const e of this.#entities.values()) if (e.platform && e.near) platforms++;
    return { scanMsP50: percentile(sorted, 0.5), scanMsP95: percentile(sorted, 0.95), platformCount: platforms, degraded: this.#degradedAt !== null };
  }

  pause(): void {
    this.#paused = true;
    this.#follower.clear();
    this.#idle.pause();
  }

  resume(): void {
    if (!this.#paused) return;
    this.#paused = false;
    this.#idle.resume();
    this.#readAnew(); // 隐藏期间页面可能变了很多
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#ac.abort();
    this.#mo.disconnect();
    this.#ro?.disconnect();
    this.#io?.disconnect();
    this.#idle.dispose();
    this.#signals.dispose();
    this.#follower.clear();
    this.#entities.clear();
    this.#scrollers.clear();
    this.#overlays.clear();
    this.#dirtyRoots.clear();
    this.#leasedSeen.clear();
  }

  // —— 观察与标脏（只做 O(1) 标记，不读布局） ——

  #observeDocument(): void {
    this.#mo.observe(this.#win.document, { subtree: true, childList: true, attributes: true, attributeFilter: ATTRIBUTE_FILTER });
  }

  #listen(): void {
    const win = this.#win;
    const doc = win.document;
    const signal = this.#ac.signal;
    doc.addEventListener('scroll', (e) => {
      const t = e.target;
      if (t === doc || t === doc.documentElement || t === doc.body || t === win) {
        this.#winDirty = true;
      } else if (t instanceof Element) {
        const s = this.#scrollerByElement.get(t);
        if (s) s.scrollDirty = true;
        else this.#dirtyRoots.add(t); // 尚未登记的滚动容器：补扫
      }
      this.#scrolled = true;
    }, { capture: true, passive: true, signal });
    win.addEventListener('scroll', () => {
      this.#winDirty = true;
      this.#scrolled = true;
    }, { passive: true, signal });
    this.#listenMoves(doc);
    // :hover、:active 没写过渡时一步到位，什么信号都没有：点下去、松开、移上来、移开的那几帧自己看一眼
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointerover', 'pointerout'] as const) {
      doc.addEventListener(type, (e) => {
        // 从一处移到另一处两样都报，只认一个
        if (this.#paused || (type === 'pointerout' && e.relatedTarget !== null)) return;
        this.#follower.poked(type === 'pointerover' ? e.relatedTarget : null, e.composedPath()[0] ?? e.target, this.#now());
        // 鼠标一碰就整个冒出来的菜单（:hover 里写 display: block）没有别的信号：停下来看看有没有什么盖住了边。
        // 不提前动用 #edgesMoved 那一回：那会儿菜单多半还没出来，看完就得再等
        this.#lookAt = this.#now() + POKE_MS;
      }, { capture: true, passive: true, signal });
    }
    // 图片、视频刚载好：框的大小没变时没有别的信号会说，先前看它还是一块空白（只有 ledges 按它画没画满来认）
    for (const type of ['load', 'loadeddata'] as const) {
      doc.addEventListener(type, (e) => {
        const ledge = e.target instanceof Element ? this.#byElement.get(e.target)?.ledge : null;
        if (!ledge) return;
        ledge.stale = true;
        ledge.at = 0;
        this.#idle.schedule();
      }, { capture: true, passive: true, signal });
    }
    // 视频全屏：窗口本来就占满屏幕时尺寸不变，网页里也没有东西变，不说一声就一直不知道，看不见的宠物还拦着播放按钮
    for (const type of ['fullscreenchange', 'webkitfullscreenchange'] as const) {
      doc.addEventListener(type, () => {
        this.#pageStateDirty = true;
        this.#readAnew();
      }, { passive: true, signal });
    }
    // 看得见的窗口在布局视口里平移、软键盘弹出收起：页面元素的坐标不变，只有窗口下沿跟着走
    for (const type of ['scroll', 'resize'] as const) {
      win.visualViewport?.addEventListener(type, () => {
        this.#panDirty = true;
      }, { passive: true, signal });
    }
    win.addEventListener('resize', () => {
      this.#readAnew();
    }, { passive: true, signal });
    const fonts = (doc as Partial<Pick<Document, 'fonts'>>).fonts;
    fonts?.addEventListener('loadingdone', () => {
      for (const e of this.#entities.values()) e.dirty = true;
      this.#idle.schedule();
    }, { signal });
  }

  /** 台面自己在动（悬停浮起、滑进来）：一帧帧跟着它，动完了再重测。伪元素自己动不算 */
  #listenMoves(on: Document | ShadowRoot): void {
    const signal = this.#ac.signal;
    for (const type of ['transitionstart', 'animationstart'] as const) {
      on.addEventListener(type, (e: Event) => {
        if (!this.#paused && e.target instanceof Element && (e as TransitionEvent).pseudoElement === '' && changes(e, BOX_PROPERTY)) this.#follower.started(e.target);
      }, { capture: true, passive: true, signal });
    }
    for (const type of ['transitioncancel', 'animationcancel'] as const) {
      on.addEventListener(type, (e: Event) => {
        if (e.target instanceof Element) this.#follower.ended(e.target);
      }, { capture: true, passive: true, signal });
    }
    for (const type of ['transitionend', 'animationend'] as const) {
      on.addEventListener(type, (e: Event) => {
        const t = e.target;
        if (!(t instanceof Element)) return;
        this.#follower.ended(t);
        this.#moveEnded(t, changes(e, LOOK_PROPERTY) || changes(e, BOX_PROPERTY));
      }, { capture: true, passive: true, signal });
    }
  }

  /**
   * 一段动画停下了。`rescan`：一段位移动画（入场时整块滑上来）连同整棵子树一起挪了位置，而子树里的元素尺寸没变、不会触发 ResizeObserver：
   * 只重测它自己，里面的标题、按钮就一直停在动画途中的位置（手机首页示范窗口里的台面整体偏下 18px）。转歪了、转正了，上沿也要重新认。
   * 淡入淡出、换底色的也重扫：变更记录在动画开头就来了，那会儿它还是透明的（或者还没透明）
   */
  #moveEnded(el: Element, rescan: boolean): void {
    this.#markDirty(el);
    if (rescan) this.#dirtyRoots.add(el);
    this.#edgesMoved = true; // 淡入淡出的浮层
    this.#idle.schedule();
  }

  #anyFrozen(): boolean {
    for (const id of this.#entities.keys()) if (this.#leases.isFrozen(id)) return true;
    return false;
  }

  /**
   * 版面整体挪动（上面的折叠内容展开、图片载入、插进一条横幅）：下面的元素大小没变，ResizeObserver 不报，
   * 变更记录也只指着展开的那一块。附近的元素全部重测，不让宠物还站在旧位置上（看着就是站在透明的盒子上）。
   * 宠物正借着元素做动作时先等着：那会儿量到的是动作里的位置
   */
  #applyShift(): void {
    if (this.#probe) {
      this.#probe = false;
      this.#shifted ||= this.#layoutMoved();
    }
    if (!this.#shifted || this.#anyFrozen()) return;
    this.#shifted = false;
    for (const e of this.#entities.values()) if (e.near) e.dirty = true;
    for (const s of this.#scrollers.values()) this.#scanner.remeasureScroller(s);
  }

  /** 抽查几个附近的台面、留白区：真实位置和记着的对不上，就是版面挪了 */
  #layoutMoved(): boolean {
    const near: Entity[] = [];
    for (const e of this.#entities.values()) if (e.near && !e.dirty && !e.fixed && !e.sticky && e.stickyHost === null && !this.#leases.isFrozen(e.id)) near.push(e);
    const every = Math.max(1, Math.floor(near.length / SHIFT_PROBES));
    for (let i = near.length - 1; i >= 0; i -= every) {
      const e = near[i];
      const el = e?.ref.deref();
      if (!e || !el?.isConnected) continue;
      const box = el.getBoundingClientRect();
      const r = e.foot ? footOf(box) : box; // 下沿那块记的是底边的位置，拿顶边去比就永远“挪了”，页面每变一下都全部重测
      if (Math.abs(r.y - e.layout.y) > SHIFT_EPS_PX || Math.abs(r.x - e.layout.x) > SHIFT_EPS_PX) return true;
    }
    return false;
  }

  #markDirty(el: Element): void {
    for (const e of [this.#byElement.get(el), this.#feet.get(el)]) if (e) e.dirty = true;
    const s = this.#scrollerByElement.get(el);
    if (s) this.#dirtyRoots.add(el);
  }

  #onMutations(records: MutationRecord[]): void {
    const now = this.#now();
    this.#countStorm(records.length, now);
    let swapped = false;
    let lostMain = false;
    for (const r of records) {
      const target = r.target instanceof Element ? r.target : r.target.parentElement;
      if (!target) continue;
      if (r.type === 'attributes' && r.attributeName?.startsWith('data-pawge-') === true && !KNOWN_PAWGE_ATTRS.has(r.attributeName)) continue;
      if (r.type === 'childList') {
        swapped ||= this.#swapsMain(target, r);
        if (r.removedNodes.length > 0) {
          lostMain ||= [...r.removedNodes].some(holdsMain);
          if (!this.#needsSweep) this.#removedAt = now;
          this.#needsSweep = true;
        }
      }
      this.#pageStateDirty = true;
      this.#dirtyRoots.add(target);
    }
    // 主内容换掉了就是切页（蓝图 4.2 第 5 条），不读取任何 URL。地址算过这一次的不再多算，换上来的内容照样从头看
    if (swapped || (lostMain && this.#mainReplaced(records)) || (this.#needsSweep && this.#signals.renamed && this.#mostGone())) {
      this.#signals.noteSwap();
      this.#readAnew();
    }
    if (this.#dirtyRoots.size > 64) {
      this.#dirtyRoots.clear();
      this.#fullRequested = true;
    }
    this.#idle.schedule();
  }

  /** 主 landmark 容器里大面积节点更替，或者 body 里的它自己被拿走 */
  #swapsMain(target: Element, r: MutationRecord): boolean {
    const isMain = target.matches(MAIN) || target === this.#win.document.body;
    if (!isMain) return false;
    const changed = r.addedNodes.length + r.removedNodes.length;
    const removedMain = [...r.removedNodes].some((n) => n instanceof Element && n.matches(MAIN));
    return removedMain || (target.tagName !== 'BODY' && changed >= Math.max(4, target.childElementCount));
  }

  /**
   * 应用装在一层外壳里（`<div id="root">`）时，主内容连着外壳一起拿走、另换一份上来。
   * 页面里原来那个主内容还在的不算：关掉的是一个自己也写着 main 的预览窗、弹窗
   */
  #mainReplaced(records: ReadonlyArray<MutationRecord>): boolean {
    const main = this.#win.document.querySelector(MAIN);
    return main === null || records.some((r) => [...r.addedNodes].some((n) => n.contains(main)));
  }

  /** 眼前认得的东西一大半都从页面里拿走了：没写 main 的应用换了一页。只在路径刚原地改写过时才问（SignalTracker.renamed） */
  #mostGone(): boolean {
    const height = this.#snapshot?.viewport.height ?? 0; // 用上一帧量到的：这会儿问窗口多高，浏览器得先把改过的版面算完
    let seen = 0;
    let gone = 0;
    for (const e of this.#entities.values()) {
      if (e.foot || e.fixed || e.layout.y >= height || e.layout.y + e.layout.height <= 0) continue;
      seen++;
      if (e.ref.deref()?.isConnected !== true) gone++;
    }
    return gone * 2 > seen;
  }

  #countStorm(n: number, now: number): void {
    if (now - this.#stormBucketStart >= 1000) {
      const rate = (this.#stormCount * 1000) / Math.max(1, now - this.#stormBucketStart);
      this.#stormBucketStart = now;
      this.#stormCount = 0;
      if (rate > this.#tuning.stormRecordsPerSec) this.#stormOverSince ??= now - 1000;
      else this.#stormOverSince = null;
    }
    this.#stormCount += n;
    if (this.#degradedAt === null && this.#stormOverSince !== null && now - this.#stormOverSince >= this.#tuning.stormSustainMs) this.#degrade(now);
  }

  /** 变更风暴降级（蓝图 4.4）：断开全文档观察，只观察已登记实体并每 2s 粗粒度重扫 */
  #degrade(now: number): void {
    this.#degradedAt = now;
    this.#lastDegradedRescan = now;
    this.#mo.disconnect();
    for (const e of this.#entities.values()) {
      const el = e.ref.deref();
      if (el) this.#mo.observe(el, { attributes: true, attributeFilter: ATTRIBUTE_FILTER, childList: true });
    }
    this.#dirtyRoots.clear();
    this.#diag({ level: 'warn', code: 'perception.storm.degraded', detail: `>${String(this.#tuning.stormRecordsPerSec)} mutations/s for ${String(this.#tuning.stormSustainMs)}ms` });
  }

  #checkStormRecovery(now: number): void {
    if (this.#degradedAt === null) return;
    if (now - this.#lastDegradedRescan >= DEGRADED_RESCAN_MS) {
      this.#lastDegradedRescan = now;
      this.#fullRequested = true;
    }
    if (now - this.#degradedAt >= this.#tuning.stormCalmMs) {
      this.#degradedAt = null;
      this.#stormOverSince = null;
      this.#stormCount = 0;
      this.#stormBucketStart = now;
      this.#mo.disconnect();
      this.#observeDocument();
      this.#fullRequested = true;
      this.#diag({ level: 'info', code: 'perception.storm.recovered', detail: 'full subtree observation restored' });
    }
  }

  // —— 滚动树增量同步 ——

  /**
   * 重测之前强制对齐全部滚动位置：程序化设置 scrollTop 后布局立即生效，而 scroll 事件要到下一次刷新才派发
   * （Firefox 尤其晚于空闲回调）。若先按新布局重测、再收到事件补位移，同一段滚动会被算两次。
   */
  #reconcileScroll(): void {
    this.#winDirty = true;
    for (const s of this.#scrollers.values()) s.scrollDirty = true;
    this.#syncScroll();
  }

  #syncScroll(): void {
    const now = this.#now();
    if (this.#winDirty) {
      this.#winDirty = false;
      const x = this.#win.scrollX;
      const y = this.#win.scrollY;
      const dx = x - this.#winX;
      const dy = y - this.#winY;
      this.#winX = x;
      this.#winY = y;
      if (dx !== 0 || dy !== 0) {
        // 换了一页内容、滚动位置同时归零：已经不在页面上的不跟着滚，不把站在上面的宠物一下带到老远
        for (const e of this.#entities.values()) {
          if (e.fixed || e.scrollParent !== null || left(e)) continue;
          e.layout.x -= dx;
          e.layout.y -= dy;
        }
        for (const s of this.#scrollers.values()) {
          if (s.parent !== null || s.fixed) continue;
          s.layout.x -= dx;
          s.layout.y -= dy;
          translateSubtree(s, dx, dy);
          recomputeClip(s);
        }
        this.#signals.noteScroll(dy, now - this.#lastSync);
        this.#edgesMoved = true;
        this.#edgesEvery = EDGE_RECHECK_MS;
        this.#scrolledAt = now;
        this.#scrollTravel += Math.abs(dx) + Math.abs(dy);
        this.#geomVersion++;
      }
    }
    for (const s of this.#scrollers.values()) {
      if (!s.scrollDirty) continue;
      s.scrollDirty = false;
      const el = s.ref.deref();
      if (!el) continue;
      const { x: dx, y: dy } = travelled(s, el.scrollLeft - s.scrollLeft, el.scrollTop - s.scrollTop);
      s.scrollLeft = el.scrollLeft;
      s.scrollTop = el.scrollTop;
      if (dx === 0 && dy === 0) continue;
      translateSubtree(s, dx, dy);
      recomputeClip(s);
      this.#scrollTravel += Math.abs(dx) + Math.abs(dy);
      this.#geomVersion++;
    }
    if (this.#panDirty) {
      this.#panDirty = false;
      const y = this.#windowRect(this.#viewportSize()).y;
      if (y !== this.#panY) this.#signals.noteScroll(y - this.#panY, now - this.#lastSync);
      this.#panY = y;
      this.#geomVersion++;
    }
    this.#lastSync = now;
    this.#maybeDiscover();
  }

  /**
   * 滚动发现（蓝图 4.4 可见性一行）：IntersectionObserver 只能盯住已登记的实体，扫描又会整棵跳过远离视口的子树，
   * 因此累计滚动超过“附近”边距的一半时补一轮全量扫描，把新进入附近的元素登记进来。正在跑全量时不打断它，位移留到下一轮。
   */
  #maybeDiscover(): void {
    if (this.#scrollTravel < this.#viewportSize().height * NEAR_VIEWPORT_RATIO * 0.5) return;
    this.#unread = true;
    if (this.#fullRequested || (this.#passFresh && this.#scanner.running)) return;
    this.#fullRequested = true;
    this.#idle.schedule();
  }

  /** sticky 两态（随父平移 / 触顶吸附）以重测为准，并把吸附带来的额外位移交给它的子树（蓝图 4.2 第 2 条） */
  #remeasureSticky(): void {
    let n = 0;
    const moved = new Map<Entity, { dx: number; dy: number }>();
    for (const e of this.#entities.values()) {
      if (!e.sticky || !e.near || n >= MAX_STICKY_REMEASURE) continue;
      const el = e.ref.deref();
      if (!el?.isConnected) continue;
      n++;
      const r = el.getBoundingClientRect();
      const dx = r.x - e.layout.x;
      const dy = r.y - e.layout.y;
      if (dx === 0 && dy === 0) continue;
      e.layout.x = r.x;
      e.layout.y = r.y;
      moved.set(e, { dx, dy });
    }
    if (moved.size === 0) return;
    for (const e of this.#entities.values()) {
      const d = e.stickyHost ? moved.get(e.stickyHost) : undefined;
      if (!d) continue;
      e.layout.x += d.dx;
      e.layout.y += d.dy;
    }
    this.#geomVersion++;
  }

  // —— 空闲批处理 ——

  /** 眼前可能换了一批东西（换页、窗口变了大小、从后台回来）：整页再看一遍 */
  #readAnew(): void {
    this.#unread = this.#anew = this.#fullRequested = true;
    this.#idle.schedule();
  }

  /**
   * 画面里有什么还没认全：换过来的这一屏还没整个看完，或者画面里有东西的边一次都没核对过（这会儿还说不准能不能站）。
   * 页面自己不停地变、一直在重看的不算：看过的那些都在快照里
   */
  #stillReading(): boolean {
    return this.#unread || this.#unreadPass || this.#edgesPending;
  }

  /** 刚打开、刚滚过：画面里的东西还没认全 */
  #hurrying(): boolean {
    return (this.#passFresh || this.#edgesFresh || this.#fullRequested || this.#scanner.running) && this.#now() < Math.max(this.#scrolledAt, this.#fullAt) + SCAN_HURRY_MS;
  }

  #idleTask(deadline: number): boolean {
    if (this.#disposed) return false;
    const t0 = this.#now();
    const scanDeadline = deadline - SCAN_FINISH_RESERVE_MS;
    this.#reconcileScroll();
    this.#checkStormRecovery(t0);
    // 页面自己不停地变：等这一轮看完再从头看。每一片都重来的话，机器慢时一片看不完一轮，就永远认不全
    if (this.#fullRequested && (this.#anew || !this.#passFresh)) {
      this.#fullRequested = this.#anew = false;
      this.#scrollTravel = 0; // 从这儿看起，滚到这儿的都算看了
      if (this.#unread) this.#unreadPass = true;
      this.#unread = false;
      this.#overlays.clear();
      this.#scanner.startFull();
      this.#fullAt = t0;
      this.#passFresh = true;
      this.#lookAround = true;
    }
    if (this.#dirtyRoots.size > 0) {
      this.#probe = true;
      this.#edgesMoved = true;
    }
    for (const root of this.#dirtyRoots) this.#scanner.enqueueSubtree(root);
    this.#dirtyRoots.clear();
    this.#applyShift();
    this.#edgesTurn = this.#edgesLeft && ++this.#edgesSkipped >= (this.#edgesFresh ? 2 : EDGE_TURN_EVERY);
    if (this.#edgesTurn) this.#edgesSkipped = 0;
    // 上一片没轮上收尾：这一片先做它。机器慢、页面一直在变时，每片都让重测和扫描用满，留到最后就永远轮不上
    if (this.#finishPending && !this.#edgesTurn) this.#finish();
    this.#remeasureDirty(this.#scanner.running && !this.#edgesTurn ? t0 + (scanDeadline - t0) * REMEASURE_SHARE : scanDeadline);
    let more = this.#edgesTurn || this.#scanner.step(scanDeadline);
    if (this.#lookAround && !this.#edgesTurn && this.#scanner.fullDone && (this.#now() < scanDeadline || ++this.#lookWaited > LOOK_WAIT_SLICES)) {
      this.#lookWaited = 0;
      this.#lookAround = this.#scanner.lookAround(this.#viewportSize(), scanDeadline);
      more = this.#scanner.step(scanDeadline);
    }
    if (this.#scanner.takeEnded() || !more) this.#finishPending = true;
    // 收尾放在本片剩余时间里做；不够就留到下一片
    if (this.#finishPending && !this.#edgesTurn && this.#now() < deadline - SCAN_FINISH_RESERVE_MS / 2) this.#finish();
    // 先看刚进画面、一次都没核对过的，再回头核对看过的
    const edgesBy = Math.min(scanDeadline, t0 + EDGE_SLICE_MS);
    const startBy = t0 + (this.#edgesTurn ? EDGE_SLICE_MS : EDGE_SHARE_MS);
    const freshBy = this.#hurrying() ? scanDeadline : edgesBy;
    const fresh: Entity[] = [];
    for (const e of this.#entities.values()) if (e.edges === null) fresh.push(e);
    this.#edgesFresh = this.#probeEdges(freshBy, fresh, this.#hurrying() ? freshBy : startBy);
    this.#edgesLeft = this.#edgesFresh || this.#probeEdges(edgesBy, this.#entities.values(), startBy) || this.#probeLedges(edgesBy, startBy);
    this.#follower.resync();
    this.#geomVersion++;
    this.#recordScan(this.#now() - t0);
    let pendingDirty = false;
    for (const e of this.#entities.values()) {
      if (e.dirty && e.near && !this.#leases.isFrozen(e.id)) {
        pendingDirty = true;
        break;
      }
    }
    return more || this.#lookAround || this.#edgesLeft || this.#finishPending || pendingDirty || this.#fullRequested || this.#dirtyRoots.size > 0 || this.#degradedAt !== null;
  }

  #finish(): void {
    this.#finishPending = false;
    this.#finishPass();
    // 局部补扫结束后也刷新模态 / 应用型判断（dialog 打开、遮罩插入都只是局部变更）
    if (this.#pageStateDirty) this.#refreshPageState();
  }

  /**
   * 重测尺寸变过的，到 until 为止，至少测一个。每次接着上回停下的地方往后轮：页面上有一块每帧都在变时，
   * 从头测起永远只测到那一块，后面的一直等着
   */
  #remeasureDirty(until: number): void {
    const dirty: Entity[] = [];
    for (const e of this.#entities.values()) if (e.dirty && e.near) dirty.push(e);
    let done = 0;
    for (const start = this.#remeasureAt; done < dirty.length; done++) {
      if (done > 0 && this.#now() >= until) break;
      const e = dirty[(start + done) % dirty.length];
      if (e) this.#scanner.remeasure(e);
    }
    this.#remeasureAt = done < dirty.length ? this.#remeasureAt + done : 0;
  }

  /** 边看不看得见另说，画面是满的：身子可以从它前面经过，不像四周透明的插图那样要让开 */
  #isPhoto(e: Entity): boolean {
    const el = e.ref.deref();
    return el !== undefined && fullyPainted(el, this.#scanner.styleOf(el));
  }

  /** 站点或访客点过名（registerDynamicElement） */
  #wasAsked(e: Entity): boolean {
    const el = e.ref.deref();
    return el !== undefined && !e.foot && this.#asked.has(el);
  }

  /** 上沿在画面里（歪着的露出一截就算）：这一刻核对得出它看不看得见 */
  #edgeOnScreen(e: Entity, height: number, line: TopLine | null = null): boolean {
    const { y0, y1 } = line ? placed(line, e.layout) : { y0: e.layout.y, y1: e.layout.y };
    return Math.max(y0, y1) >= 2 && Math.min(y0, y1) < height - 2;
  }

  /**
   * 逐点核对画面里各个台面的边（edges.ts）。时间用完就停在问到的那一点，下一片接着来；这一片一点时间都没剩就先不问，
   * 但最多连着让 EDGE_WAIT_SLICES 片。返回还有没有剩下的。
   * 正被借去做动作的元素不核对：那会儿量到的是动作里的样子。
   * `asked`：刚被点了名的，这一刻就要准，页面还在滚也重新核对
   */
  #probeEdges(deadline: number, among: Iterable<Entity>, startBy = deadline, asked = false): boolean {
    const now = this.#now();
    // 正在滚：只核对刚进画面、还没核对过的；核对过的等停稳了再说（吸顶页头盖住的那一截另有几何判断）
    const scrolling = now < this.#scrolledAt + EDGE_SETTLE_MS;
    if (!scrolling && (this.#edgesMoved || this.#edgesTurns > 0) && now >= this.#edgesNext) {
      this.#edgesTurns = this.#edgesMoved ? SAMPLE_EVERY - 1 : this.#edgesTurns - 1;
      this.#edgesMoved = false;
      const same = !this.#edgesChanged && this.#entities.size === this.#edgesKnown;
      this.#edgesEvery = same ? Math.min(EDGE_RECHECK_MAX_MS, this.#edgesEvery * 2) : EDGE_RECHECK_MS;
      this.#edgesChanged = false;
      this.#edgesKnown = this.#entities.size;
      this.#edgesNext = now + this.#edgesEvery;
      this.#lookAround = true; // 新挂上来的弹窗、提示条也在这时候找
      for (const e of this.#entities.values()) {
        e.edgesStale = true;
        if (e.ledge) e.ledge.stale = true;
      }
    } else if (this.#entities.size !== this.#edgesKnown) this.#edgesNext = Math.min(this.#edgesNext, now + EDGE_RECHECK_MS);
    if (!scrolling && this.#lookAt > 0 && now >= Math.max(this.#lookAt, this.#looked + EDGE_RECHECK_MS)) {
      [this.#lookAt, this.#looked] = [0, now];
      // 只看这一回，每一点都问：不按 #edgesTurns 那样分三回抽查
      for (const e of this.#entities.values()) {
        e.edgesStale = true;
        e.edgesProgress.last = null;
        if (e.ledge) [e.ledge.stale, e.ledge.progress.last] = [true, null];
      }
    }
    const vp = this.#viewportSize();
    let probe: EdgeProbe | null = null;
    let modal: boolean | null = null;
    let points = 0;
    const late = (): boolean => ++points >= EDGE_SLICE_POINTS && this.#now() >= deadline;
    for (const e of among) {
      if (!e.edgesStale || !e.near || e.dirty || !hasEdges(e) || !this.#edgeOnScreen(e, vp.height) || this.#leases.isFrozen(e.id)) continue;
      if (!asked && (e.edges === null ? now - e.edgesAt < EDGE_RECHECK_MS : scrolling)) continue;
      if (probe !== null ? points >= EDGE_SLICE_POINTS && this.#now() >= deadline : this.#now() >= startBy && ++this.#edgesWaited <= EDGE_WAIT_SLICES) return true;
      const el = e.ref.deref();
      if (!el?.isConnected) continue;
      probe ??= new EdgeProbe(this.#win, (x) => this.#scanner.styleOf(x), this.#scanner.base);
      this.#edgesWaited = 0;
      const crossing = this.#crossing(e);
      const edges = e.foot ? probe.foot(el, clipOf(e.scrollParent), vp, crossing, e.edgesProgress, late) : probe.probe(el, clipOf(e.scrollParent), vp, e.platform?.boxed ?? true, e.platform?.climbable === true && e.platform.drawn?.sides !== false, crossing, e.edgesProgress, late);
      if (edges === 'more') return true;
      e.edgesProgress.seen.length = 0;
      e.edgesAt = now;
      if (!edges) {
        this.#edgesMoved = true; // 记着的位置和真实的对不上（正在动）：过一会儿再来
        continue;
      }
      const seen = { ...edges, width: e.layout.width, lids: stillLids(edges.lids, e.edges?.top, e.edges?.lids) };
      // 说得出是让什么盖住了的（弹窗的板子、铺满窗口的菜单）照实记
      if (edges.top.length === 0 && (this.#underCovers(e) || (seen.lids.length === 0 && (modal ??= this.#modalNow())))) {
        // 顶边这会儿整条藏在吸顶页头、底部条、弹窗（和它的暗幕）后面：看不见不等于没画，照先前量到的算（没量过的先不下结论）。
        // 记成“没有边”的话整张卡片会从快照里消失，站在、睡在上面的宠物就掉下去了。页面再滚动、下一轮核对时再问
        e.edgesStale = false;
        continue;
      }
      if (scrolling && !asked && edges.top.length === 0) {
        // 滚动路上看不见，多半是正从吸顶页头底下经过：不能记成“这儿什么都没有”，停稳了再问
        this.#edgesMoved = true;
        continue;
      }
      if (!sameEdges(e.edges, seen)) this.#edgesChanged = true;
      e.edges = seen;
      e.edgesStale = false;
      this.#geomVersion++;
    }
    return false;
  }

  /**
   * 这会儿该核对、也核对得出的 ledge：上沿在画面里（横着也露出来了）。自己就是台面的要等台面那一份先核对完，
   * 核对出一截看得见的就用不着这一份了
   */
  #ledgeDue(e: Entity, vp: { readonly width: number; readonly height: number }): boolean {
    if (e.ledge?.stale !== true || !e.near || e.dirty || !this.#edgeOnScreen(e, vp.height, e.ledge.line) || this.#leases.isFrozen(e.id) || !onlyByHand(e)) return false;
    const v = intersect(e.layout, clipOf(e.scrollParent));
    return v.width > 0 && v.height > 0 && v.x < vp.width - MIN_SEGMENT_PX && v.x + v.width > MIN_SEGMENT_PX;
  }

  /**
   * 核对只有访客放才站的上沿（Entity.ledge）：台面都核对完、这一片还有时间才轮到，取点、分片、隔多久再看都和台面一样。
   * 一次都没核对过的先看：页面一直在变时每过一会儿全部要再看一遍，按登记的先后来就总也轮不到后面的。返回还有没有剩下的
   */
  #probeLedges(deadline: number, startBy: number): boolean {
    const now = this.#now();
    const scrolling = now < this.#scrolledAt + EDGE_SETTLE_MS;
    const vp = this.#viewportSize();
    let probe: EdgeProbe | null = null;
    let modal: boolean | null = null;
    let points = 0;
    const late = (): boolean => ++points >= EDGE_SLICE_POINTS && this.#now() >= deadline;
    const [fresh, known]: [Entity[], Entity[]] = [[], []];
    for (const e of this.#entities.values()) if (this.#ledgeDue(e, vp)) (e.ledge?.edges ? known : fresh).push(e);
    for (const e of [...fresh, ...known]) {
      const ledge = e.ledge;
      if (!ledge || (ledge.edges === null ? ledge.at > 0 && now - ledge.at < EDGE_RECHECK_MS : scrolling)) continue;
      if (probe !== null ? points >= EDGE_SLICE_POINTS && this.#now() >= deadline : this.#now() >= startBy && ++this.#ledgesWaited <= EDGE_WAIT_SLICES) return true;
      const el = e.ref.deref();
      if (!el?.isConnected) continue;
      probe ??= new EdgeProbe(this.#win, (x) => this.#scanner.styleOf(x), this.#scanner.base);
      this.#ledgesWaited = 0;
      const edges = probe.ledge(el, clipOf(e.scrollParent), vp, { foot: e.foot, boxed: ledge.boxed, pinned: isPinned(e), line: ledge.line }, this.#crossing(e, ledge.line), ledge.progress, late);
      if (edges === 'more') return true;
      ledge.progress.seen.length = 0;
      ledge.at = now;
      // 正在动、滚动路上看不见的，过一会儿再来
      if (!edges || (scrolling && edges.top.length === 0)) continue;
      ledge.stale = false;
      // 这会儿藏在吸顶页头、弹窗后面：照先前核对的算（和台面一样）
      const lids = stillLids(edges.lids, ledge.edges, ledge.lids);
      if (edges.top.length === 0 && (this.#underCovers(e) || (lids.length === 0 && (modal ??= this.#modalNow())))) continue;
      ledge.lids = lids;
      ledge.edges = edges.top;
      ledge.extent = extentOf(ledge.line, e.layout);
      this.#geomVersion++;
    }
    return false;
  }

  /** 总盖在前面的条（吸顶页头、底部标签栏、留白区）这会儿在哪儿 */
  #covers(): Array<Rect2D & { readonly of: Entity }> {
    const out: Array<Rect2D & { readonly of: Entity }> = [];
    for (const e of this.#entities.values()) {
      if (!e.near || !(e.fixed || e.sticky) || !(e.occluder?.alwaysFront === true || e.avoid === 'keepClear')) continue;
      const v = intersect(e.layout, clipOf(e.scrollParent));
      if (v.width > 0 && v.height > 0) out.push({ ...v, of: e });
    }
    return out;
  }

  /** 它的顶边整条都压在这些条底下 */
  #underCovers(e: Entity): boolean {
    if (e.fixed || e.layout.width <= 0) return false;
    const on = intersect(e.layout, clipOf(e.scrollParent));
    return uncovered([[on.x, on.x + on.width]], e.layout.y, this.#covers().filter((c) => !isOwnBar(c.of, e))).length === 0;
  }

  /** 从这条边上横穿过去的别的块（盖在大版块下沿上的卡片）：露在这条边上的那一截中间在哪儿 */
  #crossing(e: Entity, line: TopLine | null = null): number[] {
    const { x, y, width } = e.layout;
    const on = line ? placed(line, e.layout) : { x0: x, y0: y, x1: x + width, y1: y };
    const out: number[] = [];
    for (const q of this.#entities.values()) {
      if (q === e || !q.near || q.ledgeOnly || (q.platform !== null && q.platform.ink !== null)) continue;
      const [x0, x1] = between(on, q.layout.y + 1, q.layout.y + q.layout.height - 1);
      const [a, b] = [Math.max(x0, q.layout.x), Math.min(x1, q.layout.x + q.layout.width)];
      if (b - a >= CROSSING_MIN_PX && b - a < width - 1) out.push((a + b) / 2);
    }
    return out;
  }

  /** 扫到时已经看不见的（淡出后还留在页面里）连同里面的一起淘汰：不等下一整轮，否则宠物一直被一块看不见的东西挡着 */
  #forgetGone(): void {
    // 等收尾的工夫里又显出来的不算
    for (const el of this.#gone) if (isRendered(this.#scanner.styleOf(el))) this.#gone.delete(el);
    if (this.#gone.size === 0) return;
    for (const e of this.#entities.values()) {
      if (this.#leases.isFrozen(e.id)) continue;
      for (let cur = e.ref.deref() ?? null; cur; cur = parentAcrossShadow(cur)) {
        if (!this.#gone.has(cur)) continue;
        this.#evict(e);
        this.#geomVersion++;
        break;
      }
    }
    this.#gone.clear();
  }

  #finishPass(): void {
    this.#forgetGone();
    if (this.#passFresh && this.#scanner.fullDone) {
      this.#passFresh = false;
      this.#unreadPass = false;
      // 本轮没再见到的实体（已移除、已远离或不再符合条件）淘汰，回到附近时重新发现
      for (const [id, e] of this.#entities) {
        if (e.seenPass >= this.#scanner.pass || this.#leases.isFrozen(id)) continue;
        // 不再是台面、留白区了，上沿访客还看得见：只留下那一份
        if (e.ledge && e.ledge.seenPass >= this.#scanner.pass) Object.assign(e, JUST_LEDGE, { seenPass: this.#scanner.pass, dirty: true });
        else this.#evict(e);
      }
      this.#refreshPageState();
    }
    if (this.#needsSweep) {
      // 列表整批换掉重画（每隔几秒刷新的比分、班次）：新的一行行认出来了再拿走旧的，宠物脚下不空一下
      const replacing = (this.#dirtyRoots.size > 0 || this.#fullRequested || this.#scanner.running) && this.#now() < this.#removedAt + SWEEP_WAIT_MS;
      this.#needsSweep = false;
      for (const e of this.#entities.values()) {
        if (e.ref.deref()?.isConnected === true) continue;
        if (replacing && (e.edges !== null || holds(e))) {
          this.#needsSweep = true;
          // 输入框、小按钮留着的只是访客放宠物的那道上沿，别的（回避区、字）照旧马上撤
          if (e.edges === null) Object.assign(e, JUST_LEDGE);
        } else this.#evict(e);
      }
      for (const s of this.#scrollers.values()) {
        if (s.ref.deref()?.isConnected === true) continue;
        this.#scrollers.delete(s.id);
        s.parent?.children.delete(s);
      }
      this.#registrar.sweepDisconnected();
      this.#refreshPageState();
    }
  }

  /** 分栏排版里断成几截的块：浏览器只拿第一截（可能在很下面）回答“在不在附近”，接到下一栏顶上的那截也许就在眼前 */
  #runsOnNearby(el: Element): boolean {
    const margin = this.#win.innerHeight * NEAR_VIEWPORT_RATIO;
    const parts = el.getClientRects();
    return parts.length > 1 && [...parts].some((r) => r.bottom > -margin && r.top < this.#win.innerHeight + margin);
  }

  #evict(e: Entity): void {
    this.#entities.delete(e.id);
    e.scrollParent?.entities.delete(e);
    const el = e.ref.deref();
    if (el?.isConnected !== true) this.#handOver(e);
    if (el && e.foot) this.#feet.delete(el);
    else if (el) {
      this.#byElement.delete(el);
      this.#ro?.unobserve(el);
      this.#io?.unobserve(el);
    }
  }

  /**
   * 拿走的元素原地换上了一个一模一样的（框架把列表整批重画）：当成还是它。id 跟着过去，站在上面、正往那儿走的宠物
   * 什么都不用变；核对过的边也先照用，随后再抽查。从头核对要好几百毫秒，那会儿它还不算台面，宠物就掉下去了。
   * 访客放宠物上去的输入框、小按钮（Entity.ledge）也一样
   */
  #handOver(gone: Entity): void {
    if (!isKnownPlatform(gone) && !holds(gone)) return;
    if (this.#leases.isFrozen(gone.id)) return;
    const heir = this.#heirOf(gone);
    const el = heir?.ref.deref();
    const box = el && this.#scrollerByElement.get(el);
    if (!el || (box && !holds(gone))) return;
    const base = (gone.foot ? gone.id.slice(0, -FOOT_SUFFIX.length) : gone.id) as EntityId;
    this.#registrar.adopt(base, el);
    // 输入框、字放不下就截断的小按钮，自己也是一层裁剪容器：那一份的 id 一起换，不然里面的东西还指着旧的
    if (box) {
      const old = this.#scrollers.get(base);
      old?.parent?.children.delete(old);
      this.#scrollers.delete(box.id);
      box.id = base;
      this.#scrollers.set(base, box);
    }
    // 元素自己和它的下沿是两块，一起换
    for (const [next, id] of [[this.#byElement.get(el), base], [this.#feet.get(el), `${base}${FOOT_SUFFIX}` as EntityId]] as const) {
      const was = gone.id === id ? gone : this.#entities.get(id);
      if (was) {
        this.#entities.delete(id);
        was.scrollParent?.entities.delete(was);
      }
      if (!next) continue;
      this.#entities.delete(next.id);
      next.id = id;
      next.bornAt = gone.bornAt; // 有主了，不再顶替别的
      this.#entities.set(id, next);
      if (!was || samePlace(was, next) < SAME_PLACE) continue;
      if (next.ledge?.edges === null && was.ledge) {
        next.ledge.edges = was.ledge.edges;
        next.ledge.extent = was.ledge.extent;
        next.ledge.lids = was.ledge.lids;
        next.ledge.at = was.ledge.at;
        next.ledge.progress.last = was.ledge.progress.last;
        next.ledge.progress.turn = was.ledge.progress.turn;
      }
      if (next.edges !== null) continue;
      next.edges = was.edges;
      next.edgesAt = was.edgesAt;
      next.edgesProgress.last = was.edgesProgress.last;
      next.edgesProgress.turn = was.edgesProgress.turn;
    }
  }

  /** 拿走之后才登记的、种类一样、最贴近原来位置的那一块 */
  #heirOf(gone: Entity): Entity | null {
    let best: Entity | null = null;
    let most = SAME_PLACE;
    for (const e of this.#entities.values()) {
      if (e.bornAt < this.#removedAt || e.foot !== gone.foot) continue;
      const [a, b] = isKnownPlatform(gone) ? [gone.platform, e.platform] : [gone.ledge, e.ledge];
      if (a?.semantic !== b?.semantic || a?.boxed !== b?.boxed) continue;
      const share = samePlace(gone, e);
      if (share < most || (share === most && best) || e.ref.deref()?.isConnected !== true) continue;
      best = e;
      most = share;
    }
    return best;
  }

  /**
   * 这一刻有没有弹窗。记着的要到收尾时才更新，机器慢时核对边可能排在它前面：弹窗盖住的卡片一旦记成“没有边”，
   * 弹窗开着就再也问不出来。只看一眼，不算更新过：没写明是弹窗的遮罩要等扫到了才认得，收尾时照样再看
   */
  #modalNow(): boolean {
    return this.#modal.active || (this.#pageStateDirty && detectModal(this.#win.document, [...this.#overlays]).active);
  }

  #refreshPageState(): void {
    this.#pageStateDirty = false;
    this.#modal = detectModal(this.#win.document, [...this.#overlays]);
    this.#appLike = this.#computeAppLike();
    this.#refreshScrolls();
  }

  /** 窗口和各个内层滚动区里的东西滚不滚得走：铺满窗口又滚不走的画面是背景（PageSnapshot.backdrops） */
  #refreshScrolls(): void {
    const doc = this.#win.document;
    const body = doc.body as HTMLElement | null;
    const flow = (el: Element | null): string => (el ? this.#scanner.styleOf(el).overflowY : 'visible');
    const still = (el: Element | null): boolean => /hidden|clip/.test(flow(el));
    const height = Math.max(doc.documentElement.scrollHeight, body?.scrollHeight ?? 0);
    // html 自己写了 overflow 时，body 的 overflow 只管 body 自己：外面不滚、body 当滚动区的网页，里面的东西照样滚得走
    const inBody = body !== null && flow(doc.documentElement) !== 'visible' && /auto|scroll/.test(flow(body)) && body.scrollHeight > body.clientHeight * STILL_SCROLL_RATIO;
    const page = inBody || (!still(doc.documentElement) && !still(body) && height > this.#viewportSize().height * STILL_SCROLL_RATIO);
    let changed = page !== this.#pageScrolls;
    this.#pageScrolls = page;
    for (const s of this.#scrollers.values()) {
      const el = s.scrollable ? s.ref.deref() : undefined;
      const scrolls = el !== undefined && el.scrollHeight > el.clientHeight * STILL_SCROLL_RATIO;
      if (scrolls === s.scrolls) continue;
      s.scrolls = scrolls;
      changed = true;
    }
    if (changed) this.#geomVersion++;
  }

  /** 怎么滚它都在窗口里原来的地方：钉住的，或者窗口和它外面的各层滚动区都滚不动 */
  #stays(e: Entity): boolean {
    if (e.fixed || e.sticky) return true;
    for (let s = e.scrollParent; s; s = s.parent) {
      if (s.scrolls) return false;
      if (s.fixed) return true;
    }
    return !this.#pageScrolls;
  }

  /** 应用型页面（蓝图 4.4）：单屏应用主体，或可用平台少于 3 个 */
  #computeAppLike(): boolean {
    const vp = this.#viewportSize();
    let platforms = 0;
    for (const e of this.#entities.values()) if (e.platform && e.near) platforms++;
    if (platforms < APP_MIN_PLATFORMS) return true;
    const doc = this.#win.document;
    const scrollH = Math.max(doc.documentElement.scrollHeight, (doc.body as HTMLElement | null)?.scrollHeight ?? 0);
    if (scrollH > vp.height * APP_SCROLL_RATIO) return false;
    let el = topmostAt(doc, vp.width / 2, vp.height / 2);
    for (let i = 0; el && i < 12; i++, el = el.parentElement) {
      if (!el.matches(DOMINANT)) continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height > vp.width * vp.height * APP_DOMINANT_AREA) return true;
    }
    return false;
  }

  #recordScan(ms: number): void {
    this.#scanDurations.push(ms);
    if (this.#scanDurations.length > 128) this.#scanDurations.shift();
  }

  // —— 快照组装 ——

  #viewportSize(): { width: number; height: number } {
    // 没写 doctype 的老页面（怪异模式）：documentElement 的 clientHeight 是整页的高，视口要问 body（scrollingElement）
    const root = this.#win.document.scrollingElement ?? this.#win.document.documentElement;
    // 内容比手机屏幕宽的页面：布局视口比 clientHeight 高，看得见的窗口在它里面平移；宽度仍按屏幕算（与舞台的 measureViewport 一致）
    const win = this.#win;
    const vv = win.visualViewport;
    const cw = root.clientWidth || win.innerWidth;
    const ch = root.clientHeight || win.innerHeight;
    const wide = win.innerWidth - cw > SCROLLBAR_MAX_PX || win.innerHeight - ch > SCROLLBAR_MAX_PX;
    return {
      width: Math.max(cw, Math.floor(vv?.width ?? 0)),
      height: Math.max(ch, Math.floor(vv?.height ?? 0), wide ? win.innerHeight : 0),
    };
  }

  /**
   * 看得见的窗口在布局视口里的哪一块：平时就是整个视口；内容比手机屏幕宽的页面、弹出软键盘时小一圈，会平移。
   * 双指放大看局部时不跟着缩：窗口下沿还在整屏的底边
   */
  #windowRect(vp: { readonly width: number; readonly height: number }): Rect2D {
    const vv = this.#win.visualViewport;
    if (!vv || vv.scale > 1.01 || vp.height - vv.height < 1) return { x: 0, y: 0, width: vp.width, height: vp.height };
    return { x: 0, y: vv.offsetTop, width: vp.width, height: vv.height };
  }

  #offsetsChanged(): boolean {
    let changed = false;
    const next = new Map<EntityId, string>();
    for (const e of this.#entities.values()) {
      if (!e.platform) continue;
      const o = this.#leases.effectOffset(e.id);
      if (!o) continue;
      const key = `${String(o.dx)},${String(o.dy)},${String(o.rotRad)}`;
      next.set(e.id, key);
      if (this.#lastOffsets.get(e.id) !== key) changed = true;
    }
    if (next.size !== this.#lastOffsets.size) changed = true;
    this.#lastOffsets = next;
    return changed;
  }

  #build(nowMs: number): PageSnapshot {
    this.#frameId++;
    const vp = this.#viewportSize();
    const pageVisible = this.#win.document.visibilityState !== 'hidden';
    const signals = this.#signals.read(pageVisible, this.#appLike, this.#focusedAvoidZone());
    const prev = this.#snapshot;
    const geometryChanged = this.#offsetsChanged() || this.#builtVersion !== this.#geomVersion || prev === null || prev.viewport.width !== vp.width || prev.viewport.height !== vp.height;
    const seen = this.#windowRect(vp);
    const viewport: PageSnapshot['viewport'] = {
      width: vp.width,
      height: vp.height,
      ...(seen.height < vp.height ? { top: seen.y, bottom: seen.y + seen.height } : {}),
      dpr: this.#win.devicePixelRatio || 1,
      theme: themeOf(this.#scanner.pageBackground),
      modalActive: this.#modal.active,
      modalMinZIndex: this.#modal.minZIndex,
    };
    if (!geometryChanged) {
      return { ...prev, frameId: this.#frameId, timestamp: nowMs, routeEpoch: this.#routeEpoch, viewport, avoidZones: this.#avoidZones(signals.activeMediaPlaying), signals: { ...signals, stillReading: this.#stillReading() } };
    }
    this.#builtVersion = this.#geomVersion;
    const platforms: Platform[] = [];
    const occluders: Array<PageSnapshot['occluders'][number]> = [];
    const walls: Array<PageSnapshot['walls'][number]> = [
      { side: 'left', x: seen.x, top: seen.y, bottom: seen.y + seen.height },
      { side: 'right', x: seen.x + seen.width, top: seen.y, bottom: seen.y + seen.height },
    ];
    const staticAvoid: Array<PageSnapshot['avoidZones'][number]> = [];
    // 字、标题、按钮、代码：伸到视口底边的那一截下面不铺地面（站在那儿身子就压着它们）
    const words: Rect2D[] = [];
    // 当不了台面的小字（页脚栏目名、并排小字）：宠物身子和气泡让开
    const bareText: Rect2D[] = [];
    // 滚不走的整张画面：平时照样让开，让开就没处站的单屏应用里当背景
    const backdrops: Rect2D[] = [];
    // 吸在视口上的页头、留白区：页面滚到它们底下的台面顶边看不见，宠物站上去就压在页头上
    const covers = this.#covers();
    const feet = new Set<EntityId>();
    // 画面里还有没核对过边的台面：核对出来之前不让站
    let edgesPending = false;
    // 只有访客放才站的上沿
    const held: Held[] = [];
    let ledgesPending = false;
    for (const e of this.#entities.values()) {
      if (!e.near) continue;
      const clip = clipOf(e.scrollParent);
      const visible = intersect(e.layout, clip);
      let walkable = false;
      if (e.platform && visible.width > 0 && visible.height > 0) {
        const p = e.platform;
        // 纯文字块：台面就是字（见 PlatformInfo.ink）
        const ink = p.ink ? inkBox(e.layout, p.ink) : null;
        const shown = ink ? intersect(ink.rect, clip) : visible;
        const text = p.ink ?? p.inner;
        const rects = text ? inkRects(e.layout, text).map((q) => intersect(q, p.ink ? clip : visible)).filter((q) => q.width > 0 && q.height > 0) : [];
        // 看不见外框的字（正文、标题一样）不当台面：脚下没有可见的边，站上去是悬在字上。
        // 还记在快照里（rect 是字的外框），身子、气泡照样让开
        // 有框的也一样：上沿和周围同色、被盖住、是插图透明的边，都只留看得见的那几段。页面点名要宠物站的（perch=preferred）照站
        const onScreen = this.#edgeOnScreen(e, vp.height);
        let segs = ink ? [] : walkableSegments(visible, e.layout, clip, p.borderRadius);
        if (e.ledge?.line?.layer === null) segs = clampSegments(segs, levelPart(e.ledge.line, e.layout, LEAN_LEVEL_PX));
        let covered: Covered = [];
        if (p.perch !== 'preferred') {
          if (e.edges) {
            const whole = segs;
            segs = visibleSegments(whole, e.edges.top, e.layout.x);
            covered = coveredParts(whole, segs, e.edges.lids, e.layout);
          }
          else if (onScreen || !p.boxed) segs = [];
          if (onScreen && !ink && !e.edges && e.edgesAt === 0) edgesPending = true;
        }
        // 整条上沿都看不见：插图的透明边照样不站、身子让开画出来的东西；只装着别的东西的底板等于不存在
        const unseen = e.edges !== null && !someEdge(e.edges) && !ink && p.perch === 'normal';
        // 点了名的除外：站不了，表演照样对着它演
        const nothing = unseen && !this.#wasAsked(e) && ((p.semantic === 'text' && p.hostCue === null && p.materialSource !== 'declared') || e.foot);
        // 吸在窗口底边的条（sticky 的加购条、保存条）和 fixed 的一样：它的上沿能站，不当成被自己盖住
        const own = e.sticky && e.layout.y > vp.height / 2;
        if (!e.fixed) segs = underBars(segs, covered, ink ? ink.rect.y : e.layout.y, own ? covers.filter((c) => c.of !== e) : covers, seen);
        walkable = segs.length > 0;
        // 自己没画两侧的（只有顶上一道线的分节）没有墙：量到的是里面贴着边的卡片，那张卡片另有它自己的墙
        const walled = p.climbable && p.drawn?.sides !== false;
        const sides = e.edges ?? { left: p.boxed && !onScreen, right: p.boxed && !onScreen };
        const climbLeft = !nothing && walled && sides.left && !e.fixed && e.layout.x >= clip.x && e.layout.x <= clip.x + clip.width;
        const climbRight = !nothing && walled && sides.right && !e.fixed && e.layout.x + e.layout.width >= clip.x && e.layout.x + e.layout.width <= clip.x + clip.width;
        if (e.foot) feet.add(e.id);
        const perch = unseen && p.semantic === 'media' && !this.#isPhoto(e) ? 'never' : p.perch;
        if (perch === 'never' && p.semantic === 'media' && shown.width > 0 && shown.height > 0 && this.#stays(e)) backdrops.push(shown);
        if (!nothing && shown.width > 0 && shown.height > 0) platforms.push({
          id: e.id,
          scrollParentId: e.scrollParent?.id ?? null,
          rect: shown,
          walkableSegments: segs,
          ...(covered.length > 0 ? { covered } : {}),
          semantic: p.semantic,
          material: p.material,
          materialSource: p.materialSource,
          surfaceColor: p.surfaceColor,
          borderRadius: p.borderRadius,
          climbLeft,
          climbRight,
          framed: ink === null,
          ...(p.drawn && !(p.drawn.sides && p.drawn.bottom) ? { drawn: p.drawn } : {}),
          ...(rects.length > (p.ink ? 1 : 0) ? { lines: rects } : {}),
          isFixed: e.fixed,
          perch,
          effectOffset: this.#leases.effectOffset(e.id),
          hostCue: p.hostCue,
          domCapabilities: p.domCapabilities,
        });
        if (shown.width > 0 && shown.height > 0 && isWords(p, shown)) words.push(...(rects.length > 0 ? rects : [shown]));
        const bottom = visible.y + visible.height;
        if (climbLeft) {
          const top = e.fixed ? visible.y : belowCovers(e.layout.x, visible.y, bottom, covers);
          if (top < bottom) walls.push({ side: 'left', x: e.layout.x, top, bottom, platformId: e.id });
        }
        if (climbRight) {
          const x = e.layout.x + e.layout.width;
          const top = e.fixed ? visible.y : belowCovers(x, visible.y, bottom, covers);
          if (top < bottom) walls.push({ side: 'right', x, top, bottom, platformId: e.id });
        }
      }
      if (e.bareText && visible.width > 0 && visible.height > 0) {
        const backdrop = e.chart && this.#stays(e);
        for (const q of e.bareText.flatMap((t) => inkRects(e.layout, t))) {
          const t = intersect(q, clip);
          if (t.width <= 0 || t.height <= 0) continue;
          bareText.push(t);
          // 窗口下沿在它底下照样留着：让不让开、有没有别处可站，由宠物按自己的身段看
          (backdrop ? backdrops : words).push(t);
        }
      }
      // 躲在后面探头的遮挡物也要看得见边，不然宠物是在一片空白后面凭空消失
      if (e.occluder && visible.width > 0 && visible.height > 0 && (e.occluder.alwaysFront || (e.edges ? e.edges.top.length > 0 : !this.#edgeOnScreen(e, vp.height)))) {
        occluders.push({ id: e.id, scrollParentId: e.scrollParent?.id ?? null, rect: visible, borderRadius: e.occluder.borderRadius, zOrder: e.occluder.zOrder, alwaysFront: e.occluder.alwaysFront });
      }
      if (e.avoid && e.avoid !== 'video' && visible.width > 0 && visible.height > 0) staticAvoid.push({ id: e.id, rect: e.avoidCorner === null ? visible : cornerRect(visible, e.avoidCorner), reason: e.avoid });
      if (!e.ledge) continue;
      if (e.ledge.at === 0 && this.#ledgeDue(e, vp)) ledgesPending = true;
      const { ledge } = e;
      const { line } = ledge;
      if ((walkable && !line) || !holds(e) || visible.width <= 0 || visible.height <= 0 || !onlyByHand(e)) continue;
      const bars = e.fixed ? [] : covers.filter((c) => !isOwnBar(c.of, e));
      const at = stretched(ledge.extent, extentOf(line, e.layout));
      const runs = (ledge.edges ?? []).map(([a, b]) => [at(a), at(b)] as const);
      const lids = ledge.lids.map((q) => ({ ...q, x0: at(q.x0), x1: at(q.x1) }));
      if (!line) {
        const top = walkableSegments(visible, e.layout, clip, 0, arcInset(ledge.borderRadius));
        let segs = visibleSegments(top, runs, e.layout.x);
        const covered = coveredParts(top, segs, lids, e.layout);
        if (top.length > 0 && segs.length === 0 && covered.length === 0) continue;
        if (bars.length > 0) segs = underBars(segs, covered, e.layout.y, bars, seen);
        held.push({ e, ledge, rect: visible, width: visible.width, slope: 0, segs, covered, order: held.length });
        continue;
      }
      // 不在元素框的上边：看得见哪几段先整条一起算，和别的东西比高低、问页头盖没盖住，再一截一截地问
      const on = placed(line, e.layout);
      const top = clampSegments([[on.x0, on.x1]], [clip.x, clip.x + clip.width]);
      const shown = visibleSegments(top, runs, e.layout.x);
      const under = coveredParts(top, shown, lids, e.layout);
      if (top.length > 0 && shown.length === 0 && under.length === 0) continue;
      for (const box of stepsOf(line, e.layout)) {
        const rect = intersect(box, clip);
        if (rect.width <= 0 || rect.height <= 0) continue;
        const cut = box.y < clip.y - 0.5;
        const [x0, x1] = [rect.x, rect.x + rect.width];
        const part = shown.map(([a, b]) => [Math.max(a, x0), Math.min(b, x1)] as const).filter(([a, b]) => b > a);
        const covered = cut ? [] : under.map((q) => ({ ...q, x0: Math.max(q.x0, x0), x1: Math.min(q.x1, x1) })).filter((q) => q.x1 > q.x0);
        held.push({ e, ledge, rect, width: line.layer ? on.x1 - on.x0 : visible.width, slope: (on.y1 - on.y0) / (on.x1 - on.x0), segs: cut ? [] : bars.length > 0 ? underBars(part, covered, box.y, bars, seen) : part, covered, order: held.length });
      }
    }
    // 下面紧接着另一块有框的东西：那道边已经是它的上沿了，不算两块
    for (const [i, p] of platforms.entries()) {
      if (!feet.has(p.id)) continue;
      let segs = p.walkableSegments;
      for (const q of platforms) {
        if (q === p || q.walkableSegments.length === 0 || Math.abs(q.rect.y - p.rect.y) >= NESTED_TOP_SNAP_PX || (feet.has(q.id) && platforms.indexOf(q) > i)) continue;
        for (const [a, b] of q.walkableSegments) segs = subtractSpan(segs, a, b, MIN_SEGMENT_PX);
      }
      if (segs !== p.walkableSegments) platforms[i] = { ...p, walkableSegments: segs };
    }
    const ledges = this.#ledgesOf(held, platforms, vp);
    platforms.push({
      id: GROUND,
      scrollParentId: null,
      rect: { x: seen.x, y: seen.y + seen.height, width: seen.width, height: 0 },
      walkableSegments: groundSegments(seen, staticAvoid, words),
      semantic: 'edge',
      material: 'ground',
      materialSource: 'inferred',
      surfaceColor: this.#scanner.pageBackground,
      borderRadius: 0,
      climbLeft: false,
      climbRight: false,
      isFixed: true,
      perch: 'normal',
      effectOffset: null,
      hostCue: null,
      domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null },
    });
    this.#staticAvoid = staticAvoid;
    this.#edgesPending = edgesPending;
    if (edgesPending || ledgesPending) this.#idle.schedule();
    const scrollContainers = [...this.#scrollers.values()].map((s) => ({ id: s.id, parentId: s.parent?.id ?? null, clipRect: s.clip, scrollLeft: s.scrollLeft, scrollTop: s.scrollTop }));
    return {
      frameId: this.#frameId,
      timestamp: nowMs,
      routeEpoch: this.#routeEpoch,
      scrollY: this.#winY,
      viewport,
      scrollContainers,
      platforms,
      ...(ledges.length > 0 ? { ledges } : {}),
      walls,
      occluders: occluders.sort((a, b) => a.zOrder - b.zOrder),
      avoidZones: this.#avoidZones(signals.activeMediaPlaying),
      bareText,
      ...(backdrops.length > 0 ? { backdrops } : {}),
      signals: { ...signals, stillReading: this.#stillReading() },
    };
  }

  /**
   * 快照里的 ledges：画面里的都给，画面外的离得近的先给、最多 MAX_LEDGES 处。和台面、和别的 ledge 是同一道边的不重复给
   * （外框里的输入框、按钮：外框的上沿已经能站）。上沿滑到吸顶页头后面、被外层裁掉的，和台面一样还留着、一截能站的都没有：
   * 站在上面的宠物跟着一起滑进去，不当成脚下的东西没了
   */
  #ledgesOf(held: ReadonlyArray<Held>, platforms: ReadonlyArray<Platform>, vp: { readonly width: number; readonly height: number }): Platform[] {
    const out: Platform[] = [];
    if (held.length === 0) return out;
    const kept = nearest(held, vp);
    // 页面一滚这里每帧都要重来：按上沿的高低分成一排一排，每一处只和自己这一排、上下两排的比，不拿它和整页的台面一个个比
    const rows = new Map<number, Edge[]>();
    for (const h of kept) for (let i = rowOf(h.rect) - 1; i <= rowOf(h.rect) + 1; i++) if (!rows.has(i)) rows.set(i, []);
    for (const h of kept) rows.get(rowOf(h.rect))?.push(h);
    for (const p of platforms) {
      const row = rows.get(rowOf(p.rect));
      const e = row && this.#entities.get(p.id);
      // 上沿看得见的台面（这会儿整条滑到页头后面的也算）。歪着的照它那条线比（已经在上面了），外框的上边不是它的上沿
      if (e && e.ledge?.line?.layer !== null && (p.walkableSegments.length > 0 || someEdge(e.edges))) row.push({ e, ledge: null, rect: p.rect, width: p.rect.width, slope: 0, segs: p.walkableSegments, order: 0 });
    }
    const slants = new Map<Entity, Held[]>();
    for (const h of kept) {
      const segs = ownPart(h, rows);
      if (!segs) continue;
      if (h.ledge.line === null) {
        out.push(ledgeOf(h, h.rect, segs, h.covered, undefined));
        continue;
      }
      const parts = slants.get(h.e);
      if (parts) parts.push({ ...h, segs });
      else slants.set(h.e, [{ ...h, segs }]);
    }
    // 一截一截问过的接回一整条：谁都只当它是一样东西
    for (const [e, parts] of slants) {
      const line = e.ledge?.line;
      const [h] = parts;
      if (!line || !h) continue;
      const on = placed(line, e.layout);
      const y = Math.min(on.y0, on.y1);
      const rect = intersect({ x: on.x0, y, width: on.x1 - on.x0, height: e.layout.y + e.layout.height - y }, clipOf(e.scrollParent));
      const covered: Covered = [];
      for (const q of parts.flatMap((p) => p.covered)) {
        const last = covered.at(-1);
        if (last?.by === q.by && q.x0 <= last.x1 + 0.5) covered[covered.length - 1] = { ...last, x1: q.x1 };
        else covered.push(q);
      }
      out.push(ledgeOf(h, rect, joined(parts.flatMap((q) => q.segs)), covered, on));
    }
    return out;
  }

  /** 焦点所在的输入类回避区：沿祖先链（穿透 Shadow 宿主）比对已登记实体，O(深度)，不读布局 */
  #focusedAvoidZone(): EntityId | null {
    let el = this.#signals.focused();
    for (let i = 0; el && i < 32; i++) {
      const e = this.#byElement.get(el);
      if (e && (e.avoid === 'sensitiveInput' || e.avoid === 'input')) return e.id;
      const parent: Element | null = el.parentElement;
      const root = el.getRootNode();
      el = parent ?? (root instanceof ShadowRoot ? root.host : null);
    }
    return null;
  }

  /** 每帧变化的回避区：正在播放的视频核心区与正在交互的控件 */
  #avoidZones(playing: boolean): PageSnapshot['avoidZones'] {
    const out = [...this.#staticAvoid];
    if (playing) {
      for (const m of this.#signals.media) {
        if (!(m instanceof HTMLVideoElement) || m.paused || m.muted) continue;
        const r = m.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        const e = this.#byElement.get(m);
        out.push({ id: e?.id ?? this.#registrar.register(m), rect: { x: r.x + r.width * 0.1, y: r.y + r.height * 0.1, width: r.width * 0.8, height: r.height * 0.8 }, reason: 'video' });
      }
    }
    const ctl = this.#signals.activeControl();
    if (ctl) {
      const r: Rect2D = ctl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ id: this.#byElement.get(ctl)?.id ?? this.#registrar.register(ctl), rect: { x: r.x, y: r.y, width: r.width, height: r.height }, reason: 'activeControl' });
    }
    return out;
  }
}

/** PawgeRuntimeModules.createPerception 的官方实现 */
export function createPerception(deps: PerceptionDeps, env: PerceptionEnv = { window: globalThis.window }): PerceptionController {
  return new DomPerception(deps, env);
}

/** 重画前后换了数字、换了行，框会宽一点高一点：盖住的地方有这么多是同一处，就还是同一块 */
const SAME_PLACE = 0.6;

/** 两块有多少在同一个地方（交集占并集，0–1）；上沿不在一条线上的不算，宠物是站在上沿的 */
function samePlace({ layout: a }: Entity, { layout: b }: Entity): number {
  if (Math.abs(a.y - b.y) > 1) return 0;
  const shared = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.min(a.height, b.height);
  return shared / (a.width * a.height + b.width * b.height - shared);
}

function sameEdges(a: VisibleEdges | null, b: VisibleEdges): boolean {
  return a !== null && a.left === b.left && a.right === b.right && a.top.length === b.top.length && a.top.every((t, i) => t[0] === b.top[i]?.[0] && t[1] === b.top[i][1]) && a.lids.length === b.lids.length;
}

/** 上沿有看得见的，或者先前看得见、这会儿让别的东西盖住了的 */
function someEdge(edges: VisibleEdges | null): boolean {
  return edges !== null && (edges.top.length > 0 || edges.lids.length > 0);
}

/** 量出来的分界前后差这么点还算接着 */
const LID_JOIN_PX = 2;

/** 盖住的几截里，先前看得见的（`top`）、先前就让它盖着的（`was`）那一部分：本来就压在别的东西底下、从没露出来过的不算 */
function stillLids(lids: ReadonlyArray<Lid>, top: EdgeRuns | null | undefined, was: ReadonlyArray<Lid> = []): Lid[] {
  if (lids.length === 0) return [];
  const known: Array<[number, number]> = [];
  for (const [a, b] of [...(top ?? []), ...was.map((q) => [q.x0, q.x1] as const)].sort((p, q) => p[0] - q[0])) {
    const last = known.at(-1);
    if (last && a <= last[1] + LID_JOIN_PX) last[1] = Math.max(last[1], b);
    else known.push([a, b]);
  }
  return lids.flatMap((q) => known.flatMap(([a, b]) => {
    const [x0, x1] = [Math.max(q.x0, a), Math.min(q.x1, b)];
    return x1 - x0 >= 1 ? [{ x0, x1, by: q.by }] : [];
  }));
}

const ORIGIN: Rect2D = { x: 0, y: 0, width: 0, height: 0 };

type Covered = Array<{ readonly x0: number; readonly x1: number; readonly by: Rect2D }>;

/**
 * 快照里的 covered：整条上沿 `whole` 里让别的东西盖住的几截（视口坐标）。旁边剩下一小截、窄得不算能站的也归它：
 * 站在那一点上的宠物不能两头都不算
 */
function coveredParts(whole: Platform['walkableSegments'], segs: Platform['walkableSegments'], lids: ReadonlyArray<Lid>, at: Rect2D): Covered {
  const out: Covered = [];
  for (const { x0, x1, by } of lids) {
    for (const [from, to] of whole) {
      let [a, b] = [Math.max(from, at.x + x0), Math.min(to, at.x + x1)];
      if (b <= a) continue;
      const left = Math.max(from, ...segs.filter((q) => q[1] <= a + 1).map((q) => q[1]));
      const right = Math.min(to, ...segs.filter((q) => q[0] >= b - 1).map((q) => q[0]));
      if (a - left < MIN_SEGMENT_PX) a = left;
      if (right - b < MIN_SEGMENT_PX) b = right;
      out.push({ x0: a, x1: b, by: { x: at.x + by.x, y: at.y + by.y, width: by.width, height: by.height } });
    }
  }
  return out;
}

/** 要核对边的：照元素框算的台面，躲在后面探头的遮挡物 */
function hasEdges(e: Entity): boolean {
  return (e.platform !== null && e.platform.ink === null) || (e.occluder !== null && !e.occluder.alwaysFront);
}

/** 核对过边的台面 */
function isKnownPlatform(e: Entity): boolean {
  return e.platform !== null && e.edges !== null;
}

/** 核对过、访客放得住宠物的上沿 */
function holds(e: Entity): boolean {
  return e.ledge !== null && ((e.ledge.edges?.length ?? 0) > 0 || e.ledge.lids.length > 0);
}

/** 别的都撤掉，只留下 ledge 那一份 */
const JUST_LEDGE = Object.freeze({ platform: null, bareText: null, bareLoose: false, chart: false, occluder: null, avoid: null, avoidCorner: null, edges: null, ledgeOnly: true }) satisfies Partial<Entity>;

/** 看得见的一道上沿：是谁的、是不是只有访客放才站的（null 就是台面）、看得见的框、能站的几段、第几个登记的 */
interface Edge {
  readonly e: Entity;
  readonly ledge: Ledge | null;
  readonly rect: Rect2D;
  /** 整条上沿多宽（歪着的分成一截一截问，rect 只是其中一截；圆角让开的也算，不然外框输给铺满它的封面）、多斜 */
  readonly width: number;
  readonly slope: number;
  readonly segs: Platform['walkableSegments'];
  readonly order: number;
}

/** 要给出去的一处 ledge；上沿歪着的是其中的一截 */
type Held = Edge & { readonly ledge: Ledge; readonly covered: Covered };

/** ledge 上没有哪一样能拿来演 */
const NOTHING_TO_DO: Platform['domCapabilities'] = Object.freeze({ canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null });

function ledgeOf(h: Held, rect: Rect2D, walkable: Platform['walkableSegments'], covered: Covered, topLine: Platform['topLine']): Platform {
  const { semantic, material, materialSource, surfaceColor, borderRadius } = h.ledge;
  return {
    id: h.e.id,
    scrollParentId: h.e.scrollParent?.id ?? null,
    rect,
    walkableSegments: walkable,
    ...(covered.length > 0 ? { covered } : {}),
    ...(topLine ? { topLine } : {}),
    semantic, material, materialSource, surfaceColor, borderRadius,
    climbLeft: false,
    climbRight: false,
    framed: true,
    ...(h.e.foot ? { drawn: { sides: false, bottom: false } } : {}),
    isFixed: h.e.fixed,
    perch: 'normal',
    effectOffset: null,
    hostCue: null,
    domCapabilities: NOTHING_TO_DO,
  };
}

/** 台面那一份给不出能站的地方：它不是台面、只是一段字，或者核对过、一截上沿也看不见；歪着的，那一份最多认得出最高的那一头 */
function onlyByHand(e: Entity): boolean {
  return e.platform === null || (e.ledge?.line ?? null) !== null || e.platform.ink !== null || (e.edges !== null && !someEdge(e.edges));
}

/** 钉在窗口上，不跟着页面走 */
function isPinned(e: Entity): boolean {
  return e.fixed || e.sticky || e.stickyHost !== null;
}

/** 这根条就是它自己、是它自己的下沿，或者是装着它的、没画在宠物前面的吸顶留白区：不算被这根条盖住 */
function isOwnBar(bar: Entity, e: Entity): boolean {
  return bar === e || (bar === e.stickyHost && (e.foot || bar.occluder?.alwaysFront !== true));
}

/** 横着看 `q` 整个在 `p` 里面 */
function spans(p: Rect2D, q: Rect2D): boolean {
  return q.x >= p.x - 1 && q.x + q.width <= p.x + p.width + 1;
}

/** 上沿差这么点就是同一道边 */
const SAME_EDGE_PX = 3;
/** 套在里面的上沿离外层的不到这么远，也当成外层的（外框里的输入框、分段标签里的一格）。访客放得准，比 NESTED_TOP_SNAP_PX 窄 */
const NESTED_LEDGE_PX = 8;

/**
 * ledge `q` 的上沿和 `p` 的是不是一回事：就在一条线上；或者 `q` 套在 `p` 里面、紧挨着它的上沿；
 * `q` 是条的下沿时，紧接在下面的那一块的上沿也算。一个钉在窗口上、一个跟着页面滚的只是正好路过；
 * 斜得不一样、一条横穿过另一条的也是，只在碰上的那一点附近一样高
 */
function sameEdge(p: Edge, q: Edge): boolean {
  const below = q.rect.y - p.rect.y;
  if (Math.abs(below) >= NESTED_TOP_SNAP_PX || q.rect.x >= p.rect.x + p.rect.width || p.rect.x >= q.rect.x + q.rect.width || isPinned(p.e) !== isPinned(q.e)) return false;
  if (Math.abs(p.slope - q.slope) * Math.min(p.width, q.width) >= SAME_EDGE_PX) return false;
  if (q.e.foot || Math.abs(below) < SAME_EDGE_PX) return true;
  return below > 0 && below < NESTED_LEDGE_PX && p.rect.y + p.rect.height > q.rect.y && spans(p.rect, q.rect);
}

/** 上沿在第几排（见 #ledgesOf）：一排的高就是同一道边最多差的那么多，再远的不用比 */
function rowOf(rect: Rect2D): number {
  return Math.floor(rect.y / NESTED_TOP_SNAP_PX);
}

/** 两处差不多一样宽：封面铺满整张卡片，外面里面的小数差一点点，正转着的时候谁大谁小还一帧一变 */
const SAME_WIDTH_PX = 1;

/** 两处挨着时这道边归 `q`：台面在先；都是 ledge 的归宽的那一处，一样宽的归先登记的（外层） */
function outranks(q: Edge, h: Held): boolean {
  const wider = q.width - h.width;
  return q.ledge === null || wider > SAME_WIDTH_PX || (wider >= -SAME_WIDTH_PX && q.order < h.order);
}

/** 除去和别的台面、别的 ledge 共用的，剩下归它自己的几截；整道边都归别人的返回 null */
function ownPart(h: Held, rows: ReadonlyMap<number, ReadonlyArray<Edge>>): Platform['walkableSegments'] | null {
  let segs = h.segs;
  const row = rowOf(h.rect);
  for (let i = row - 1; i <= row + 1; i++) {
    for (const q of rows.get(i) ?? []) {
      if (q.e === h.e || !sameEdge(q, h) || !outranks(q, h)) continue;
      // 整条都在那一块里面的不剩零头：外框圆角让开的那几像素不是另一处能站的。
      // 歪着的是一截一截比的，那一块在这一截上可能正让它盖着，只除去那一块站得住的
      if (q.slope === 0 && h.slope === 0 && spans(q.rect, h.rect)) return null;
      for (const [a, b] of q.segs) segs = subtractSpan(segs, a, b, MIN_SEGMENT_PX);
    }
  }
  return segs.length === 0 && h.segs.length > 0 ? null : segs;
}

/** 画面里的全留下；画面外的只留离得近的 MAX_LEDGES 处（宠物站着的那一处滑出去一点，不能当成没了） */
function nearest(held: ReadonlyArray<Held>, vp: { readonly width: number; readonly height: number }): ReadonlyArray<Held> {
  if (held.length <= MAX_LEDGES) return held;
  const away = ({ rect: r }: Held): number => Math.max(0, r.y - vp.height, -r.y - r.height, r.x - vp.width, -r.x - r.width);
  const off = held.filter((h) => away(h) > 0);
  if (off.length <= MAX_LEDGES) return held;
  const drop = new Set(off.sort((a, b) => away(a) - away(b)).slice(MAX_LEDGES));
  return held.filter((h) => !drop.has(h));
}

/** 控件高过这个就是整块面板（表单、工具条），不按“一行字”算 */
const WORD_CONTROL_MAX_PX = 80;

/** 宠物站在旁边、身子压上去就挡住内容的台面：字（无外框文字块）、标题、代码、按钮；perch: never 的不算（页面声明了不当台面） */
function isWords(p: { readonly semantic: PageSnapshot['platforms'][number]['semantic']; readonly perch: string; readonly ink: unknown }, rect: Rect2D): boolean {
  if (p.perch === 'never') return false;
  if (p.semantic === 'heading' || p.semantic === 'code') return true;
  if (p.semantic === 'control') return rect.height <= WORD_CONTROL_MAX_PX;
  return p.semantic === 'text' && p.ink !== null;
}

/**
 * 视口底边地面的可走区段。视口底边本身什么也没画，宠物站在那儿只是“站在窗口下沿”：
 * 底边往上 GROUND_KEEP_CLEAR_BAND_PX 以内有留白区（keepClear）或字、标题、按钮、代码时，地面在它正下方断开，
 * 否则宠物沿底边走就压在内容前面。剩下窄于 GROUND_MIN_SEGMENT_PX 的碎段也去掉。
 * 一段都不剩时地面不能站，宠物等有台面进入视口再回来。
 */
export function groundSegments(
  vp: { readonly x?: number; readonly y?: number; readonly width: number; readonly height: number },
  avoid: ReadonlyArray<{ readonly rect: Rect2D; readonly reason: PageSnapshot['avoidZones'][number]['reason'] }>,
  words: ReadonlyArray<Rect2D> = [],
): Array<[number, number]> {
  const left = vp.x ?? 0;
  const bottom = (vp.y ?? 0) + vp.height;
  let segs: Array<[number, number]> = [[left, left + vp.width]];
  const cut = (r: Rect2D, peek = 0): void => {
    if (r.y > bottom - peek || r.y + r.height < bottom - GROUND_KEEP_CLEAR_BAND_PX) return;
    const x0 = r.x;
    const x1 = r.x + r.width;
    const next: Array<[number, number]> = [];
    for (const [a, b] of segs) {
      if (x1 <= a || x0 >= b) {
        next.push([a, b]);
        continue;
      }
      if (x0 > a) next.push([a, x0]);
      if (x1 < b) next.push([x1, b]);
    }
    segs = next;
  };
  for (const z of avoid) if (z.reason === 'keepClear') cut(z.rect);
  for (const r of words) cut(r, PEEKING_WORD_PX);
  return segs.filter(([a, b]) => b - a >= GROUND_MIN_SEGMENT_PX);
}

/** 会让东西出现、消失、变实变透的过渡属性 */
const LOOK_PROPERTY = /^(opacity|visibility|display|filter|background|clip-path)/;

function changes(e: Event, what: RegExp): boolean {
  const prop = (e as Partial<TransitionEvent>).propertyName;
  return typeof prop !== 'string' || what.test(prop);
}

/** 顶边落在吸顶页头里、或紧贴在它下面（宠物站上去身子就伸进页头）的那几段不能站 */
const COVER_ROOM_PX = 40;

/** 墙也一样：被吸顶页头盖住（连同下面那一截）的部分不能爬，否则宠物爬进页头底下再掉下来 */
function belowCovers(x: number, top: number, bottom: number, covers: ReadonlyArray<Rect2D>): number {
  let t = top;
  for (const c of covers) {
    if (x < c.x || x > c.x + c.width || c.y > bottom || t > c.y + c.height + COVER_ROOM_PX) continue;
    t = Math.max(t, c.y + c.height + COVER_ROOM_PX);
  }
  return t;
}

/** 几截里落在 [x0, x1] 之间的 */
function clampSegments(segs: Array<readonly [number, number]>, [x0, x1]: readonly [number, number]): Array<readonly [number, number]> {
  return segs.map(([a, b]) => [Math.max(a, x0), Math.min(b, x1)] as const).filter(([a, b]) => b - a >= MIN_SEGMENT_PX);
}

function uncovered(segs: Array<readonly [number, number]>, top: number, covers: ReadonlyArray<Rect2D>): Array<readonly [number, number]> {
  let out = segs;
  for (const c of covers) {
    if (top < c.y - 1 || top > c.y + c.height + COVER_ROOM_PX) continue;
    out = subtractSpan(out, c.x, c.x + c.width, MIN_SEGMENT_PX);
  }
  return out;
}

/**
 * 总盖在前面的条压着的那几截不给站。横在窗口当中的（提示条、宽宽的菜单，不贴着窗口上下边）过一会儿就收起来，上沿还在那儿：
 * 记进 `covered`，说得出是让它盖住了
 */
function underBars(segs: Array<readonly [number, number]>, covered: Covered, top: number, covers: ReadonlyArray<Rect2D & { readonly of: Entity }>, seen: Rect2D): Array<readonly [number, number]> {
  let out = segs;
  for (const c of covers) {
    const left = uncovered(out, top, [c]);
    const passing = c.of.fixed && c.of.occluder?.alwaysFront === true && c.y > seen.y + 1 && c.y + c.height < seen.y + seen.height - 1;
    if (passing && top >= c.y && top <= c.y + c.height) covered.push(...coveredParts(out, left, [{ x0: c.x, x1: c.x + c.width, by: { x: c.x, y: c.y, width: c.width, height: c.height } }], ORIGIN));
    out = left;
  }
  return out;
}
