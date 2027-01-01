/**
 * createModularPet（蓝图 2.2、1.4 第 4 步、8.5）：把 Puppet ⊥ Locomotion ⊥ Mind ⊥ RenderPipeline 与技能组粘合为标准 PetModule。
 * 每帧内部顺序：应用安全裁决 → Mind → SkillCoroutine → Locomotion（120Hz 子步由运动件自理）→ RenderPipeline 分层合成。
 */
import { bubbleAnchor, bubbleWidth, crowdedAbove } from './bubble.js';
import type {
  BrainDecision,
  EntityId,
  LocomotionAdapter,
  LocomotionSnapshot,
  MindAdapter,
  ModularPetConfig,
  PageSnapshot,
  PetDirectorCommand,
  PetInspectState,
  PetMeta,
  PetModule,
  PetSkillMeta,
  PetStance,
  PetTouchSound,
  PetWorld,
  RoamingSlotHandoff,
  PuppetAdapter,
  Rect2D,
  RenderPipeline,
  SafetyMode,
  SkillReadiness,
  StageInteractionEvent,
} from '@pawge/contracts';
import { STILL_POSES } from '@pawge/vocab';
import { withKitLocales } from './locales.js';
import { resolveExpression, resolvePose } from './pose.js';
import { SkillRunner, type SkillLifecycle } from './runner.js';
import { standsNear } from './stand.js';

type MindOut = ReturnType<MindAdapter['step']>;

/** 安全模式对应的强制姿态（蓝图 7.2）：模块化宠物据此确认 safetyAck */
export const SAFETY_POSE: Readonly<Partial<Record<SafetyMode, { readonly pose: string; readonly expression: string }>>> = Object.freeze({
  avertGaze: { pose: 'coverEyes', expression: 'shy' },
  yieldModal: { pose: 'turnAway', expression: 'neutral' },
  quiet: { pose: 'sit', expression: 'neutral' },
});

/** 减动效时演完了照样高兴，只是站着笑，不一下一下地蹦 */
const CALM_CHEER = 'idle';

/** 可选异步规划（外接大脑）：调用间隔与超时（蓝图 2.2 MindAdapter.plan） */
export const PLAN_INTERVAL_SEC = 8;
export const PLAN_TIMEOUT_MS = 5000;
/** 抛出速度到这个值（px/s）算“被用力抛出”，和内置大脑的 HARD_THROW_SPEED 一致：一路翻着跟头，落地晕一阵 */
export const THROWN_DIZZY_SPEED = 1100;
/** 落地这么久（秒）再说“晕”：先看见它晕，再听见它说 */
const DIZZY_LINE_AFTER_SEC = 0.4;
/** 用力扔出去、落了地，脸上还晕着就不挪窝，最多这么久（秒） */
const DAZED_MAX_SEC = 3;
/** “右键点我”那句说多久（毫秒） */
const HINT_MS = 4200;
/** 约定台词键：被用力抛出后的台词（宠物词典里没有就不说） */
export const THROWN_DIZZY_LINE = 'line.thrown.dizzy';
/** 约定台词键（蓝图 2.5.3）：进入隐私回避时、开始漫游离场时、初次见面打完招呼后的操作提示 */
export const PRIVACY_COVER_LINE = 'line.privacy.cover';
export const ROAM_LEAVE_LINE = 'line.roam.leave';
export const HINT_FIRST_LINE = 'line.hint.first';
/** 手机、平板上的操作提示：没有右键可讲，改说长按（与内核 onboarding.hintTouch 同样判断） */
export const HINT_FIRST_TOUCH_LINE = 'line.hint.firstTouch';
/** 操作提示要说的时候头顶上挤满了字（气泡挪到哪儿都压字）：隔这么久再看一次，总共最多等这么久，还是没空地方就不说了 */
const HINT_RETRY_SEC = 2;
const HINT_GIVE_UP_SEC = 40;
/** 身子横着挪得比这（px/s）快，就是在走：不管是谁让它走的，都得迈步子，不许坐着、捂着眼、睡着平移 */
const WALKING_PX = 5;
/** 把戏演到一半，身子被滚出画面这么久（秒）：没人看得见，收了，醒着的它自己会回到画面里 */
const UNSEEN_ABORT_SEC = 1;
/** 刚滚过页面这么久（毫秒）以内：站着、睡着的身子跟着台面一起动，按满帧率画，不比卡片慢半拍 */
const SCROLL_SMOOTH_MS = 250;
/** 睡在台面上时身子离两头至少这么远（以身高计） */
const SLEEP_INSIDE = 0.5;
/** 身子连着动了这么久（秒），就算换了地方（被同伴挤一下、落地弹一下不算） */
const POSE_LEFT_SEC = 0.3;
/** 睡着的地方要让出来：先伸个懒腰醒过来（秒），再起身 */
const WAKE_STRETCH_SEC = 1.7;
/** 睡着时被叫过去、被点名演一个：先睁眼愣这么一下（秒），再动身 */
const WAKE_START_SEC = 0.5;
/** 脚下的台面忽然没了、睡着被惊醒：愣这么久（秒） */
const STARTLED_SEC = 1.4;
/** 摸一下，身子当手还在上面这么久（秒）；和内置大脑停表的时间（PET_LINGER_SEC）一致 */
const STROKED_SEC = 2.5;
/** 落地有这么重（0 – 1）才出声 */
const LOUD_LANDING = 0.45;
/** “过来”：离那一点最近的几块台面挨个试，都上不去就在脚下这块上走过去 */
const COME_TRIES = 6;
/** 离最近的那一处这么近就算已经到了 */
const COME_THERE_PX = 16;
/** 两只站着至少隔这么远（CSS px，按宠物大小放大），和 kit-motion 的同伴间距一致 */
const COME_PEER_GAP_PX = 72;
/** 叫过来了先陪这么几秒，不转身就去忙自己的（大脑的走动、技能、睡觉都先放一放）；路上最多等它这么久 */
const COME_STAY_SEC = 5;
const COME_WAIT_SEC = 12;
/** 只挪这么一点（以身高计）的散步不值得走：坐着的接着坐着，站着的不挪两步就停 */
const WORTH_A_WALK = 0.9;
/** 冲着谁挥手、欢呼：背对着它的先迈这么一小步转过身来（CSS px，按宠物大小放大）；就在正上方、正下方（以身高计）的不用转 */
const GREETING_POSES: ReadonlySet<string> = new Set(['wave', 'cheer']);
const TURN_STEP_PX = 14;
const TURN_ASIDE = 0.3;
/** 转身最多转这么久（秒）；还没转过来就不挥了 */
const TURN_MAX_SEC = 1.5;
/** 有头有尾的姿势只差这么一点（秒）就演完了，不再等 */
const DUE_SLACK_SEC = 0.05;
/** 初次招呼之后多久说操作提示（秒） */
export const HINT_AFTER_HELLO_SEC = 4;
/** 技能演着、刚演完这几秒里不插操作提示：不然演示中途冒出“右键点我”，像在抢戏 */
export const HINT_AFTER_SKILL_SEC = 4;
/** 被碰过之后隔这么久才教操作：让它先晕完、气完（秒） */
export const HINT_AFTER_TOUCH_SEC = 6;
/** 大脑决策能打断正在进行的技能的最低紧急度：P0–P2（手势反馈、同伴社交、hostCue）可以，P3 的日常决策不行（蓝图 8.4、实施计划 G15） */
export const SKILL_INTERRUPT_PRIORITY = 2;

function inside(r: Rect2D, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
}

function overlaps(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** 捂着眼、背过身给弹窗让路：这时候不开口。“减少动态效果”（quiet）只是坐着不动 */
const turnedAway = (mode: SafetyMode): boolean => mode === 'avertGaze' || mode === 'yieldModal';

/** 真实的日期；老内核没有 wallNow，就看系统的钟 */
const wallNow = (world: PetWorld): number => world.clock.wallNow?.() ?? Date.now();

export class ModularPet implements PetModule {
  readonly meta: PetMeta;
  readonly variants: PetModule['variants'];
  readonly #config: ModularPetConfig;
  #variant: string;
  #puppet: PuppetAdapter | null = null;
  #pipeline: RenderPipeline | null = null;
  readonly #loco: LocomotionAdapter;
  readonly #mind: MindAdapter;
  readonly #runner: SkillRunner;
  #world: PetWorld | null = null;
  /** 大脑、技能、画笔看到的世界（#footed）；底下是哪个 PetWorld */
  #seen: { readonly of: PetWorld; readonly world: PetWorld } | null = null;
  /** 把脚下那样东西也算进台面的快照（#withFoot）：页面和脚下都没变就给同一份 */
  #footing: { readonly of: PageSnapshot; readonly foot: PageSnapshot['platforms'][number]; readonly x: number; readonly out: PageSnapshot } | null = null;
  #ls: LocomotionSnapshot | null = null;
  #mindOut: MindOut | null = null;
  /**
   * hold：摆完之前身子别动（懒腰伸到一半就起身让开，等于没伸）；nap：闭着眼打盹，看着就是睡着，身子也按睡着的规矩来；
   * once：只从头演一遍的，还没开演（due）、正演着（begun）；due：有头有尾的姿势（poseSec）离演完还有多久；turning：正转过身来，转好了再摆，最多转这么久
   */
  #pose: { pose: string; expression: string | null; remaining: number; once?: 'due' | 'begun'; asleep?: boolean; hold?: boolean; nap?: boolean; asked?: string; due?: number; turning?: number; gaze?: { readonly x: number; readonly y: number } | null } | null = null;
  /** 正从屏幕边上进来，还没露面（#roamEnter） */
  #fromEdge = false;
  /** 上一回报给内核和同伴的样子 */
  #told: Parameters<PetWorld['emitState']>[0] = { action: 'idle', expression: 'neutral' };
  /** 要动身了：脚一动，原来坐着、读着的样子就收起来 */
  #leaving = false;
  /** 这一觉躺下前往里挪过了（#tuckIn） */
  #tucked = false;
  /** 身子连着动了多久（秒） */
  #afootSec = 0;
  /** 刚被叫过来，还陪多久（秒）、路上还等多久；null 表示没有 */
  #company: { stay: number; wait: number } | null = null;
  /** 正照访客（站长）的吩咐去哪儿 */
  #errand = false;
  /** 还要躲在卡片后面看多久（秒）；正走过去的时候也大于 0 */
  #peekTimer = 0;
  #landTimer = 0;
  /** 摔趴下了，还要趴多久（秒） */
  #flat = 0;
  #wasAirborne = false;
  /** 被用力扔了出去，还没落地：一路翻着跟头 */
  #tumbling = false;
  /** 刚摔下来、晕得还迈不开步（秒） */
  #dazed = 0;
  /** 访客松了手，还没落地 */
  #released = false;
  /** 还有多久说“晕”（秒）；null 表示没有要说的 */
  #dizzyIn: number | null = null;
  /** 让它睡了：自己困了、被叫去睡。醒来只走 #wakeBody */
  #sleeping = false;
  /** 真的躺下了：在这之前它还醒着往躺得下的地方走，睡姿、闭眼、报 sleeping 都从躺下那一刻算起 */
  #lying = false;
  /** 伸懒腰的时候大脑又想到的事，等伸完再做 */
  #later: BrainDecision | null = null;
  /** 刚睁眼的那一小会儿（秒）：身子还在床上，不管接下来要做什么，都不立刻动身 */
  #rising = 0;
  /** 上一帧身子真摆着的、换下它时要先站起来的姿势（riseSec），和站起来要多久：站好了才迈步 */
  #seat: { readonly pose: string; readonly rise: number } | null = null;
  /** 睡着时有人叫它去哪儿：睁眼愣一下的工夫先记着 */
  #called: { readonly cmd: PetDirectorCommand; left: number } | null = null;
  /** 这一觉睡了多久（surfaceTint 用） */
  #sleptSec = 0;
  #intent = 'settle';
  #lastFrameRate: 'active' | 'idle' | 'sleep' | null = null;
  /** 上一帧踩在哪块上、多高；那块多久没动过了 */
  #foot: { readonly on: LocomotionSnapshot['anchorPlatformId']; readonly y: number; readonly carriedSec: number } | null = null;
  #lastMode: SafetyMode = 'normal';
  /** 要它捂眼、让路，访客打开了它的菜单：还在爬墙、半空中的一落到台面上就站住，不接着走到原来要去的地方 */
  #halt = false;
  /** 上一帧访客正开着它的菜单、正替它挑地方 */
  #chosen = false;
  #wasRoaming = false;
  #hintIn: number | null = null;
  #hintWaited = 0;
  /** “右键点我”那句还要说多久（秒） */
  #hinting = 0;
  /** 离上一次技能演完过了多久（演着时为 0） */
  #sinceSkill = Infinity;
  /** 手还在它身上（秒）：摸一下算 STROKED_SEC */
  #stroked = 0;
  /** 离访客上一次碰它（点、摸、拎、扔）多久了，在半空里不算 */
  #untouched = Infinity;
  #unsubscribeFlush: (() => void) | null = null;
  /** 访客点的把戏演到一半被网页打断了，还没交代 */
  #cutShort = false;
  /** 刚好好演完一出，收尾时脸上的表情：下一帧告诉大脑 */
  #acted: string | null = null;
  readonly #skillEvents: Array<{ skillId: string; stage: SkillLifecycle }> = [];
  #planTimer = 0;
  #plan: AbortController | null = null;
  #planned: BrainDecision | null = null;
  #readiness: ReadonlyArray<SkillReadiness> = [];

  constructor(config: ModularPetConfig) {
    this.#config = config;
    this.meta = { ...config.meta, locales: withKitLocales(config.meta.locales, config.meta.defaultLocale) };
    this.variants = config.character.variants;
    this.#variant = config.character.defaultVariant;
    this.#loco = config.createLocomotion();
    this.#mind = config.createMind();
    this.#runner = new SkillRunner({
      skills: config.skills ?? [],
      locomotion: this.#loco,
      puppet: () => this.#requirePuppet(),
      onLifecycle: (skillId, stage, face) => {
        this.#skillEvents.push({ skillId, stage });
        if (stage === 'complete') this.#acted = face ?? 'neutral';
      },
      hasLine: (key) => this.#hasLine(key),
      mood: () => this.#mindOut?.expression ?? 'neutral',
    });
  }

  get activeVariant(): string {
    return this.#variant;
  }

  /** 测试与 Studio 用：内部技能机 */
  get runner(): SkillRunner {
    return this.#runner;
  }

  #requirePuppet(): PuppetAdapter {
    if (!this.#puppet) throw new Error(`${this.meta.id}: puppet not mounted`);
    return this.#puppet;
  }

  preload(): Promise<void> {
    return this.#config.preload?.() ?? Promise.resolve();
  }

  migrateMemory(raw: unknown, fromSchemaVersion: number): unknown {
    return this.#config.migrateMemory ? this.#config.migrateMemory(raw, fromSchemaVersion) : raw;
  }

  #mountBody(world: PetWorld): void {
    const pipeline = this.#config.createRenderPipeline(this.#variant);
    const { gl } = pipeline.mount(world.surfaces, world.viewport);
    const puppet = this.#config.createPuppet(this.#variant);
    if (gl) puppet.mount(world.viewport, gl);
    else puppet.mount(world.viewport);
    this.#pipeline = pipeline;
    this.#puppet = puppet;
  }

  async mount(world: PetWorld): Promise<void> {
    this.#world = world;
    // 内核改选的方案（第 11.5 节：无 WebGL2 时 3D 宠物换用 2D 方案）优先于宠物自己的当前方案
    if (world.variant !== undefined && this.variants?.some((v) => v.id === world.variant)) this.#variant = world.variant;
    this.#mountBody(world);
    this.#mind.restoreMemory(await world.storage.readState<unknown>(), wallNow(world));
    this.#loco.spawn(world.getSnapshot(), world.getPeers(), world.viewport);
    this.#ls = this.#loco.getState();
    this.#unsubscribeFlush = world.onFlush(() => world.storage.writeState(this.#mind.serializeMemory(wallNow(world))));
  }

  /**
   * 访客把它放在按钮、输入框、照片上（PageSnapshot.ledges）：它自己不会挑那种地方，可正站着的时候那就是它脚下的台面。
   * 大脑、技能、影子都照这份快照看，不然站在按钮上就不会变色、影子悬在按钮外面、睡醒了也不伸懒腰
   */
  #withFoot(page: PageSnapshot): PageSnapshot {
    const { anchorPlatformId: id, x } = this.#loco.getState();
    const foot = id === null ? undefined : page.ledges?.find((q) => q.id === id);
    if (!foot) return page;
    const was = this.#footing;
    const line = foot.walkableSegments.length > 0 ? foot.topLine : undefined;
    if (was?.of === page && was.foot === foot && (!line || was.x === x)) return was.out;
    const own = page.platforms.find((q) => q.id === id);
    // 上沿歪着的：脚踩在哪儿，就当它是一块那么高的平的。高低照这一份快照里的那条线算，页面滚着也不差一帧
    const { rect } = foot;
    const y = line ? Math.max(rect.y, line.y0 + (line.y1 - line.y0) * Math.min(1, Math.max(0, (x - line.x0) / Math.max(1, line.x1 - line.x0)))) : rect.y;
    const level = line ? { ...rect, y, height: Math.max(0, rect.y + rect.height - y) } : rect;
    // 平常也当台面、这会儿自己站得住的（框的上沿露着）：用原来那份
    const platforms = own === undefined ? [...page.platforms, { ...foot, rect: level }] : own.walkableSegments.length > 0 && !line ? page.platforms : page.platforms.map((q) => (q === own ? { ...own, rect: level, walkableSegments: foot.walkableSegments } : q));
    const out = platforms === page.platforms ? page : { ...page, platforms };
    this.#footing = { of: page, foot, x, out };
    return out;
  }

  /** 同一个世界，页面快照换成 #withFoot 的 */
  #footed(world: PetWorld): PetWorld {
    if (this.#seen?.of !== world) this.#seen = { of: world, world: Object.create(world, { getSnapshot: { value: () => this.#withFoot(world.getSnapshot()) } }) as PetWorld };
    return this.#seen.world;
  }

  update(dt: number, world: PetWorld): void {
    this.#world = world;
    const fault = this.#runner.takeFault();
    if (fault !== null) throw fault instanceof Error ? fault : new Error('skill fault', { cause: fault });
    const puppet = this.#requirePuppet();
    const seen = this.#footed(world);
    const snapshot = seen.getSnapshot();
    const peers = world.getPeers();
    const viewport = world.viewport;
    const safety = world.safety;
    if (this.#fromEdge) this.#takeStage(snapshot, world);
    const prev = this.#ls ?? this.#loco.getState();
    const forced = SAFETY_POSE[safety.mode];

    // 1. 安全裁决（先于大脑，不可绕过）
    if (safety.avoidRects.length > 0) this.#avoid(safety.avoidRects, viewport.width);

    // 睡着时叫它去哪儿的：愣完了，动身
    if (this.#called !== null && (this.#called.left -= dt) <= 0) {
      this.#later = null;
      this.onDirectorCommand(this.#called.cmd, world);
    }

    // 2. 大脑：只在就绪表中选技能
    this.#readiness = this.#runner.readiness(seen, snapshot, prev);
    const choosing = world.choosing === true;
    const mind = this.#mind.step(dt, { snapshot, loco: prev, peers, localHour: world.clock.localHour(), reducedMotion: viewport.reducedMotion, availableSkills: this.#readiness, performing: this.#runner.active !== null, acted: this.#acted, choosing, roomToSpeak: (key, x) => !this.#crowded(world, snapshot, key, x === undefined ? 0 : x - prev.x) });
    this.#mindOut = mind;
    this.#acted = null;
    // 漫游离场途中不采纳大脑的移动决策（走出边缘、等待交接）
    const roaming = (prev.roam ?? null) !== null;
    const blocked = forced !== undefined || prev.stance === 'dragged' || roaming;
    // 走着走着要它捂眼、让路：先站住，不捂着眼平移。访客打开了它的菜单、替它挑起了地方：自己要去哪儿的也站住，不走到菜单后面去
    if (forced !== undefined && SAFETY_POSE[this.#lastMode] === undefined) this.#halt = safety.avoidRects.length === 0;
    else if (choosing && !this.#chosen) this.#halt = this.#stopStrolling();
    else if (forced === undefined && !choosing) this.#halt = false;
    this.#chosen = choosing;
    if (this.#halt && !roaming && prev.stance === 'grounded') {
      this.#halt = false;
      if (prev.inTransit || Math.abs(prev.vx) > WALKING_PX) this.#loco.abortTransit();
    }
    // 外接大脑想的事不叫醒它：内置大脑还当自己睡着，身子先起来就成了闭着眼站着
    const planned = this.#takePlanned();
    let decision = mind.decision ?? (this.#abed() ? null : planned);
    // 正伸着懒腰、刚睁眼：大脑接着想到的事等它做完这一下再开始
    if (this.#pose?.hold === true && decision !== null && decision.type !== 'sleep') {
      if (decision.type !== 'pose' || decision.pose !== 'stretch') this.#later = decision;
      decision = null;
    } else if (decision?.type === 'pose' && mind.interruptPriority > SKILL_INTERRUPT_PRIORITY && this.#unfinished()) {
      // 有头有尾的姿势还没演完，大脑接着想摆下一个：演完再换，手不停在回形针上就坐下了。访客碰它、同伴来了照旧打断
      this.#later = decision;
      decision = null;
    } else if (this.#pose?.hold !== true && this.#later !== null && (decision !== null || !this.#unfinished())) {
      decision ??= this.#later;
      this.#later = null;
    }
    // 菜单开着、正替它挑地方：自己起意要走开、要演的都不照办，跟大脑说一声
    if (choosing && decision !== null && mind.interruptPriority > SKILL_INTERRUPT_PRIORITY && decision.type !== 'pose' && decision.type !== 'sleep') {
      this.#mind.refused?.(decision);
      decision = null;
    }
    // 访客点名要的技能只让拎起、点别的打断：问好、同伴社交这些大脑决策等它演完，台词也先不插嘴
    const running = this.#runner.active;
    this.#sinceSkill = running !== null ? 0 : this.#sinceSkill + dt;
    this.#stroked = Math.max(0, this.#stroked - dt);
    this.#untouched = prev.stance === 'grounded' || this.#untouched >= HINT_AFTER_TOUCH_SEC ? this.#untouched + dt : 0;
    const performingForUser = running?.origin === 'user';
    let applied = false;
    // 刚被叫过来：到了先陪几秒
    if (this.#company) {
      if (prev.inTransit || prev.stance !== 'grounded') this.#company.wait -= dt;
      else this.#company.stay -= dt;
      if (this.#company.wait <= 0 || this.#company.stay <= 0 || performingForUser || blocked) this.#company = null;
    }
    const staying = this.#company !== null && decision?.type !== 'pose';
    // 系统开了“减少动态效果”：不自己走动，困了照样躺下睡
    const resting = safety.mode === 'quiet' && decision?.type === 'sleep' && prev.stance !== 'dragged' && !roaming;
    if (decision && (!blocked || resting) && !performingForUser && !staying) {
      if (running === null || mind.interruptPriority <= SKILL_INTERRUPT_PRIORITY) {
        if (running !== null && decision.type !== 'castSkill') this.#runner.abort();
        this.#apply(decision, snapshot, prev, mind.interruptPriority);
        applied = true;
      }
    }
    // 大脑决定睡下、这一帧却没采纳（正在给访客演、被拎着）：叫它别当自己睡着了。
    // 不然演完它以为自己在睡，身子却站着，闭着眼走来走去
    if (decision?.type === 'sleep' && !applied) this.#mind.wake?.();
    // 反过来，大脑睡醒了、它的头一个决定却被挡下了（弹窗开着）：身子也得醒，不然一个醒着一个睡着
    if (decision && decision.type !== 'sleep' && !applied) this.#wakeBody();
    this.#schedulePlan(dt, snapshot, prev);
    // 大脑想说的台词与微音效（G15）：词典里没有的键静默忽略，音效经 AudioBus 的静音礼仪
    // 没睡成的，那句“我眯一会儿”也不说
    // 捂着眼、给弹窗让路的时候也不说：手势都没做，光冒一句话出来。“减少动态效果”只是坐着不动，话照说
    if (mind.say && !performingForUser && (decision?.type !== 'sleep' || applied) && this.#hasLine(mind.say.key)) {
      if (!turnedAway(safety.mode)) this.#say(world, mind.say.key, mind.say.durationMs, true);
      if (mind.say.key === 'line.hello.first' && this.#hasLine(HINT_FIRST_LINE)) {
        this.#hintIn = HINT_AFTER_HELLO_SEC;
        this.#hintWaited = 0;
      }
    }
    this.#conventionLines(dt, world, safety.mode, (prev.roam ?? null) !== null);
    if (mind.sound) this.#sound(world, mind.sound === 'purr' && !this.#abed() ? (this.#config.touchSounds?.pet ?? { preset: 'purr' }) : { preset: mind.sound });

    // 3. 技能协程
    this.#runner.step(this.#pose?.hold === true ? 0 : dt, seen, snapshot, prev);

    // 4. 运动：先说清楚这会儿身子能不能自己挪（睡着的只跟着床走，演着的不被搬走）
    // 访客挑着地方，网页滚开把它带出了画：让它照常回来，进了画面再站定
    const waits = choosing && this.#inView(viewport.visible);
    if (this.#seat !== null && this.#pose?.pose !== this.#seat.pose) this.#rising = Math.max(this.#rising, this.#seat.rise);
    this.#loco.setComposure?.(this.#abed() ? 'asleep' : this.#pose?.hold === true || this.#rising > 0 || this.#reeling() ? 'rooted' : this.#performing() || waits || this.#unfinished() ? 'busy' : 'free');
    this.#rising = Math.max(0, this.#rising - dt);
    // 落地的下一帧大脑才知道落了地、摆出晕的脸；那张脸一收，就迈得开步了
    if (this.#dazed > 0) this.#dazed = mind.expression === 'dizzy' || this.#dazed === DAZED_MAX_SEC ? Math.max(0, this.#dazed - dt) : 0;
    const stepped = this.#loco.step(dt, world.getSnapshot(), peers, viewport);
    this.#ls = stepped;
    // 在画外等到页面认全了，直接放上台面的：不是落地。大脑下一帧才知道自己到了，怎么露面由它定，这一帧先不露面，
    // 只告诉同伴自己要站在哪儿（landing），免得同一帧到的另一只站到它身上
    const placed = prev.stance === 'airborne' && prev.vx === 0 && prev.vy === 0 && stepped.stance === 'grounded' && Math.hypot(stepped.x - prev.x, stepped.y - prev.y) > this.#config.character.heightPx * viewport.scale;
    const ls = placed ? prev : stepped;
    this.#settleBody(dt, snapshot, ls);
    if (this.#wasAirborne && ls.stance === 'grounded') {
      this.#landTimer = 0.18;
      const impact = Math.min(1, Math.abs(prev.vy) / 900);
      puppet.triggerImpulse('land', impact);
      // 访客扔的、放手的，落得重才听得见；它自己蹦来蹦去不出声。没配 touchSounds 的宠物照旧不出声
      if (this.#released && impact >= LOUD_LANDING && this.#config.touchSounds !== undefined) this.#sound(world, { preset: 'land', volume: 0.3 * impact });
      if (this.#tumbling) {
        this.#dizzyIn = DIZZY_LINE_AFTER_SEC;
        this.#dazed = DAZED_MAX_SEC;
        this.#flat = this.#config.knockedDown?.sec ?? 0;
      }
    }
    if (ls.stance !== 'airborne') this.#released = false;
    // 飞出了画面的，回来那一跳是它自己跳的，不翻跟头
    if (ls.stance !== 'airborne' || ls.offscreenDurationSec > 0) this.#tumbling = false;
    if (ls.flung === 'out') this.#released = false;
    this.#wasAirborne = stepped.stance === 'airborne';
    this.#landTimer = Math.max(0, this.#landTimer - dt);
    this.#flat = ls.stance === 'grounded' ? Math.max(0, this.#flat - dt) : 0;
    if (this.#peekTimer > 0) {
      // 躲好了才开始数，走过去的工夫不算；没走到、半路去了别处的就算了
      if (ls.peekOccluderId !== null) this.#peekTimer -= dt;
      else if (!ls.inTransit) this.#peekTimer = 0;
      if (this.#peekTimer <= 0) this.#loco.exitPeek();
    }
    if (this.#pose) {
      // 正要睡下时出了画面：大脑停着表等它回来，闭着眼的这一下也停着，不等真睡着就睁开了眼
      // 坐着、读着被摸：大脑停着表，身子也停着，不摸着摸着就到点站了起来。背过身去的不停，不拿背对着人让人摸
      const enjoying = this.#stroked > 0 && this.#pose.hold !== true && this.#pose.pose !== 'idle' && this.#pose.pose !== 'dizzy' && this.#pose.asked !== 'turnAway';
      // 正转过身来：转好了才开始摆
      const turning = this.#pose.turning !== undefined && this.#pose.turning > 0 && (ls.inTransit || this.#afoot(ls));
      this.#pose.turning = turning ? (this.#pose.turning ?? 0) - dt : 0;
      if ((this.#pose.nap !== true || ls.offscreenDurationSec === 0) && !enjoying && !turning) {
        this.#pose.remaining -= dt;
        this.#pose.due = Math.max(0, (this.#pose.due ?? 0) - dt);
      }
      // 睡姿睡多久摆多久：到点就收的话，后半夜成了闭着眼站着
      if (this.#pose.asleep ? !this.#lying : this.#pose.remaining <= 0) this.#pose = null;
      // 自己动身去别处的，脚一动就收
      else if (this.#leaving && this.#afoot(ls)) this.#pose = null;
      // 换了地方：原来那儿摆的姿势（站在卡片边里、读着那一段）就此作罢，落地后不接着摆
      else if (this.#afootSec > POSE_LEFT_SEC && !turning && !this.#pose.asleep && !this.#pose.nap && this.#pose.pose !== 'idle') this.#pose = null;
    }
    if (!ls.inTransit) this.#leaving = false;

    // 5. 姿态解析与合成
    const caps = puppet.capabilities;
    // 刚被叫醒还愣着的、演出停着等它回到画面里的：先不摆技能的姿势
    const skillPose = this.#pose?.hold === true || this.#runner.active?.waiting === true ? null : this.#runner.poseOverride;
    // 减动效时坐着不动的只有它自己的心思：访客点的戏还得是它在演，手上有动作、绳子才有手拿着，不是一根空绳子在它旁边自己画
    const quiet = safety.mode === 'quiet';
    const held = quiet && (skillPose !== null || (this.#runner.active !== null && !this.#runner.active.waiting)) ? undefined : forced;
    const wanted = this.#wantedPose(ls, held, quiet && skillPose?.pose === 'cheer' ? CALM_CHEER : (skillPose?.pose ?? null));
    const pose = resolvePose(wanted, this.#config.character, caps);
    // 退回到别的姿势来画的（读着，画的是坐着），照画出来的那个算
    const rise = this.#pose !== null && wanted === this.#pose.pose && ls.stance === 'grounded' ? (this.#config.riseSec?.[wanted] ?? this.#config.riseSec?.[pose] ?? 0) : 0;
    this.#seat = rise > 0 ? { pose: wanted, rise } : null;
    if (this.#pose?.once !== undefined) {
      if (wanted === this.#pose.pose) this.#pose.once = 'begun';
      else if (this.#pose.once === 'begun') this.#pose = null;
    }
    // 睡着时闭着眼就好，用不着捂；让它睡了、还没躺下的，睁着眼走过去
    const face = this.#lying ? this.#pose?.expression : (held?.expression ?? skillPose?.expression ?? this.#pose?.expression ?? (this.#sleeping ? 'neutral' : null));
    // 正对访客刚做的事作出反应：盖过手上这个姿势自带的脸（坐着、读着被摸也笑得出来，减动效时也是），睡着的闭着眼笑
    const reacts = mind.reacting === true && (held === undefined || quiet) && skillPose?.expression == null;
    const mood = reacts ? mind.expression : (face ?? mind.expression);
    // 眼睛只在站稳、躺着时才闭得上：犯着困、刚伸完懒腰就走开的，睁着眼走
    const expression = resolveExpression(mood === 'sleepy' && this.#afoot(ls) ? 'neutral' : mood, caps);
    puppet.step(dt, {
      x: ls.x,
      y: ls.y,
      vx: ls.vx,
      vy: ls.vy,
      facing: ls.facing,
      pose,
      gaitPhase: ls.gaitPhase,
      expression,
      // 朝着谁挥手、回头看哪儿，眼睛就看哪儿；没有特别要看的，跟着指针（不跟的宠物除外）
      gazeTarget: safety.mode === 'avertGaze' ? null : (skillPose === null ? this.#pose?.gaze : null) ?? (this.#config.watchesPointer !== false && snapshot.signals.pointer.insideViewport ? { x: snapshot.signals.pointer.x, y: snapshot.signals.pointer.y } : null),
      blinkMode: mind.blinkMode,
      chainMoodScale: mind.chainMoodScale,
      ...this.#palette(dt, caps.paletteOverride, snapshot, ls, pose),
      squashStretch: ls.squashStretch,
      groundDistancePx: ls.groundDistancePx,
      landsInSec: ls.landsInSec,
    });
    this.#pipeline?.render({ puppet, loco: ls, snapshot, decals: this.#runner.decals, props: this.#runner.props, viewport });

    // 6. 帧率档与状态上报
    const active = this.#runner.active !== null;
    // 脚下那块自己在动（内层滚动区在滚、卡片正浮起来）也一样跟满帧，不隔几帧才挪一次，在卡片上一抖一抖
    const foot = this.#foot;
    const carried = ls.stance !== 'airborne' && foot?.on === ls.anchorPlatformId && Math.abs(ls.y - foot.y) > 0.5;
    this.#foot = { on: ls.anchorPlatformId, y: ls.y, carriedSec: carried ? 0 : (foot?.carriedSec ?? Infinity) + dt };
    const scrolling = snapshot.signals.msSinceScroll < SCROLL_SMOOTH_MS || this.#foot.carriedSec * 1000 < SCROLL_SMOOTH_MS;
    const napping = this.#pose?.nap === true && (ls.lying ?? true);
    // 正坐下去、躺下去、站起来：身子在大动，演完过场再降下来
    const rate = active || scrolling || puppet.inPassage?.() === true ? 'active' : this.#lying || napping ? 'sleep' : ls.stance === 'grounded' && Math.abs(ls.vx) < 1 && !ls.inTransit ? 'idle' : 'active';
    if (rate !== this.#lastFrameRate) {
      this.#lastFrameRate = rate;
      world.requestFrameRate(rate);
    }
    // 打盹也是闭着眼睡：同伴不来招呼，菜单里给的是“叫醒”
    const stance: PetStance = this.#lying || napping ? 'sleeping' : ls.stance;
    const base = { action: pose, expression, stance, anchorPlatformId: ls.anchorPlatformId, intent: this.#intent, x: ls.x, y: ls.y, facing: ls.facing, holding: ls.holding ?? null, landing: placed && stepped.anchorPlatformId !== null ? { platformId: stepped.anchorPlatformId, x: stepped.x } : (ls.landing ?? null), safetyAck: safety.mode };
    this.#told = base;
    const events = this.#skillEvents.splice(0);
    if (events.length === 0) world.emitState(base);
    else for (const e of events) world.emitState({ ...base, skillEvent: e });
  }

  onResize(viewport: PetWorld['viewport']): void {
    this.#puppet?.resize(viewport);
  }

  onInteraction(event: StageInteractionEvent, world: PetWorld): void {
    this.#world = world;
    const ls = this.#ls ?? this.#loco.getState();
    this.#mind.onInteraction(event, ls);
    const puppet = this.#puppet;
    if (event.type !== 'hoverStart' && event.type !== 'hoverEnd') {
      this.#untouched = 0;
      this.#errand = false;
    }
    const wasSleeping = this.#abed();
    // 熟睡时轻抚与悬停不吵醒（蓝图 8.4 交互响应表），其余手势都会叫醒
    if (event.type !== 'pet' && event.type !== 'hoverStart' && event.type !== 'hoverEnd') this.#wakeBody();
    // 教它怎么玩的那句还挂着，人已经上手了：收起来，别一边被戳得直躲、一边还乐呵呵地说“右键点我”
    if (this.#hinting > 0 && (event.type === 'tap' || event.type === 'doubleTap' || event.type === 'grabStart')) {
      this.#hinting = 0;
      world.bubble.hide();
    }
    switch (event.type) {
      case 'tap':
        this.#stroked = 0; // 戳它的手不是在摸它：耸肩、背过身去都照平常的快慢
        this.#prod(world);
        break;
      case 'doubleTap':
        // 双击清醒的宠物点播招牌技能；双击熟睡的宠物只唤醒它（5.8 第二部分第 1 条）
        if (wasSleeping) {
          this.#pose = this.#wakeStretch();
          break;
        }
        // 刚醒、正晕着、正生气，或点的那一出已经在演了：不从头来一遍，只当又戳了它一下。
        // 真鼠标的双击总是先来一下单击，睡着的那一下已经叫醒了它，也走这里
        if (this.#mind.receptive?.() === false || this.#runner.active?.origin === 'user' || this.#runner.queued) {
          this.#prod(world);
          break;
        }
        // 头一下点出来的反应不接着摆：把戏这就开演
        this.#pose = null;
        puppet?.triggerImpulse('startle', 1);
        if (this.#runner.skills.some((s) => s.meta.signature === true && s.meta.trigger !== 'auto')) {
          this.#runner.cast({ origin: 'user' }, this.#footed(world), this.#footed(world).getSnapshot(), ls);
        } else if (ls.stance === 'grounded') this.#loco.hop();
        break;
      case 'pet':
        this.#stroked = STROKED_SEC;
        puppet?.triggerImpulse('pet', event.intensity);
        break;
      case 'grabStart':
        this.#pose = null;
        this.#stroked = 0;
        this.#rising = 0;
        this.#later = null;
        this.#called = null;
        this.#tumbling = false;
        this.#dazed = 0;
        this.#dizzyIn = null;
        this.#cutShort = false;
        // 技能演到一半被拎起：先收手，再说一句
        if (this.#runner.active?.stage !== undefined && this.#runner.active.stage !== 'approach') {
          this.#runner.abort();
          this.#runner.sayInterrupted(world);
        } else this.#runner.abort();
        this.#loco.beginDrag(event.x, event.y);
        break;
      case 'dragMove':
        this.#loco.moveDrag(event.x, event.y, event.dx, event.dy);
        break;
      case 'throwRelease':
        this.#loco.releaseDrag(event.vx, event.vy);
        this.#released = true;
        this.#tumbling = Math.hypot(event.vx, event.vy) >= THROWN_DIZZY_SPEED;
        break;
      default:
        break;
    }
  }

  onDirectorCommand(cmd: PetDirectorCommand, world: PetWorld): boolean {
    this.#world = world;
    this.#called = null;
    const ls = this.#ls ?? this.#loco.getState();
    switch (cmd.type) {
      case 'goToPoint':
        this.#intent = 'director';
        this.#runner.abort();
        // 睡着的先醒过来，不闭着眼走
        if (this.#rouseToGo()) return this.#goLater(cmd);
        this.#freshen(world);
        this.#company = { stay: COME_STAY_SEC, wait: COME_WAIT_SEC };
        return (this.#errand = this.#getUp(this.#comeTo(cmd, world)));
      case 'goToPlatform':
        this.#company = null;
        this.#intent = 'director';
        this.#runner.abort();
        if (this.#rouseToGo()) return this.#goLater(cmd);
        this.#freshen(world);
        return (this.#errand = this.#getUp(this.#loco.navigateToPlatform(cmd.targetId)));
      case 'castSkill': {
        // 睡着时被点名：先醒过来。不然一路闭着眼走过去（睡脸），技能的姿势之间还会躺回睡姿
        this.#rouseToGo();
        this.#freshen(world);
        const outcome = this.#runner.cast({ skillId: cmd.skillId, targetId: cmd.targetId ?? null, origin: cmd.origin }, this.#footed(world), this.#footed(world).getSnapshot(), ls);
        return outcome !== 'rejected';
      }
      case 'say':
        // 睡着的先醒过来再说：不闭着眼说话
        if (this.#abed()) this.#rouse();
        this.#say(world, cmd.textOrKey, cmd.durationMs);
        if (cmd.expression !== undefined) this.#pose = { pose: 'idle', expression: cmd.expression, remaining: (cmd.durationMs ?? 2500) / 1000 };
        return true;
      case 'hostCue':
        // 躲在卡片后面的先出来再挥手，不然只看得见半个头
        if (ls.peekOccluderId !== null) this.#loco.exitPeek();
        this.#mind.onHostCue(cmd.cueId, cmd.targetId);
        // 大脑醒了，身子也得醒
        this.#wakeBody();
        return true;
      case 'rest':
        return this.#rest(cmd.asleep);
      case 'roamExit':
        return this.#roamExit(cmd.edge);
      case 'roamEnter':
        return this.#roamEnter(cmd.handoff, world);
    }
  }

  /**
   * 到这一点跟前：去离它最近、站得下的地方（在它上下老远的地方光是横着走，等于没过来）。已经在最近的那一处了，
   * 就原地跳一下，让人知道它听见了
   */
  #comeTo(at: { readonly x: number; readonly y: number }, world: PetWorld): boolean {
    const here = this.#loco.getState();
    const clear = this.#loco.clearGround?.() ?? null;
    const ground = clear ?? world.getSnapshot();
    for (const stand of standsNear(ground, world.viewport.visible, at).slice(0, COME_TRIES)) {
      // 躲在这张卡片后面的不算已经在上面：它得先出来。头顶上有字、站不起来的话会跳到别处去，得记着是要到这张卡片上来
      if (stand.id === here.anchorPlatformId && here.peekOccluderId !== stand.id) {
        const x = clear ? stand.x ?? at.x : at.x;
        if (Math.abs(x - here.x) > COME_THERE_PX * world.viewport.scale && Math.abs(x - at.x) < Math.abs(here.x - at.x)) {
          const past = this.#pastPeer(here, stand.id, x, world);
          // 中间隔着一段标题、正文（这块台面上能站的断成了几截）：光走过不去，和从同伴头顶过去一样跳过去
          const onFoot = ground.platforms.find((p) => p.id === stand.id)?.walkableSegments.some(([a, b]) => Math.min(x, here.x) >= a - 1 && Math.max(x, here.x) <= b + 1) !== false;
          if (past === 'walk' && onFoot) return this.#loco.moveToPoint(x, { speed: 'run' });
          if (past !== 'blocked' && this.#loco.navigateToPlatform(stand.id, { anchorRatio: stand.anchorRatio, x, speed: 'run' })) return true;
          // 同伴就站在访客叫它去的地方，再走也近不了：和已经在跟前一样，原地跳一下
        }
        // 正要去别处、路过这儿：就停在这儿，原来要去的地方不去了
        if (here.inTransit) return this.#loco.moveToPoint(here.x);
        if (here.stance === 'grounded') this.#loco.hop();
        return true;
      }
      if (this.#loco.navigateToPlatform(stand.id, { anchorRatio: stand.anchorRatio, x: stand.x, speed: 'run' })) return true;
    }
    return this.#loco.moveToPoint(at.x, { speed: 'run' });
  }

  /** 去 x 的路上有没有同伴：没有就走过去；x 在同伴那一边够远就从头顶跳过去；同伴正占着那儿、又已经挨着它了，就是到头了 */
  #pastPeer(here: LocomotionSnapshot, standId: EntityId, x: number, world: PetWorld): 'walk' | 'over' | 'blocked' {
    const dir = Math.sign(x - here.x);
    const gap = COME_PEER_GAP_PX * world.viewport.scale;
    const ahead = world
      .getPeers()
      .filter((p) => p.anchorPlatformId === standId && (p.stance === 'grounded' || p.stance === 'sleeping') && (p.x - here.x) * dir > 0)
      .map((p) => (p.x - here.x) * dir)
      .sort((a, b) => a - b)[0];
    const far = Math.abs(x - here.x);
    if (ahead === undefined || ahead > far + gap) return 'walk';
    if (far >= ahead + gap) return 'over';
    return ahead > gap * 1.25 ? 'walk' : 'blocked';
  }

  /**
   * 站长、访客点名要去的元素常常是刚出现的（演示卡片刚打开，感知这一刻才认得它）：运动层手里还是上一帧的快照，
   * 先把这一刻的快照交给它（零时长的一步，不推进），它才认得目标、规划得出路线
   */
  #freshen(world: PetWorld): void {
    this.#ls = this.#loco.step(0, world.getSnapshot(), world.getPeers(), world.viewport);
  }

  getSkills(): ReadonlyArray<PetSkillMeta> {
    return this.#runner.metas;
  }

  getSkillStates(): ReturnType<SkillRunner['states']> {
    const world = this.#world;
    return world ? this.#runner.states(this.#footed(world)) : [];
  }

  getTargetCandidates(skillId: string): ReturnType<SkillRunner['candidates']> {
    const world = this.#world;
    if (!world) return [];
    return this.#runner.candidates(skillId, this.#footed(world), this.#footed(world).getSnapshot(), this.#ls ?? this.#loco.getState());
  }

  onResetMemory(): void {
    this.#mind.resetMemory();
    this.#wakeBody();
  }

  async onMemoryChanged(world: PetWorld): Promise<void> {
    const data = await world.storage.readState<unknown>();
    if (this.#puppet === null) return;
    if (data === null) this.onResetMemory();
    else if (this.#mind.refreshMemory) this.#mind.refreshMemory(data, wallNow(world));
    else this.#mind.restoreMemory(data, wallNow(world));
  }

  getInspectState(): PetInspectState {
    const ls = this.#ls ?? this.#loco.getState();
    const inspect = this.#mindOut?.inspect ?? { action: 'idle', expression: 'neutral' };
    const active = this.#runner.active;
    return { ...inspect, stance: ls.stance, position: { x: ls.x, y: ls.y, facing: ls.facing }, activeSkill: active ? { id: active.id, stage: active.stage } : null };
  }

  hitTest(x: number, y: number): boolean {
    const clip = this.#ls?.bodyClip ?? null;
    // 跳进、跳出卡片后面的半路上，被卡片挡住的那截看不见，也点不着
    const shown = clip === null ? !this.isBehindAt(x, y) : inside(clip, x, y);
    return (shown && this.#puppet?.hitTest(x, y) === true) || this.#runner.hitTestProp(x, y);
  }

  isBehindAt(x: number, y: number): boolean {
    const card = this.#ls?.peekOccluderId ?? null;
    const hider = card === null ? undefined : this.#world?.getSnapshot().occluders.find((o) => o.id === card);
    return hider !== undefined && inside(hider.rect, x, y);
  }

  getBounds(): Rect2D | null {
    return this.#puppet?.getBounds() ?? null;
  }

  getPaintBounds(): Rect2D | null {
    return this.#puppet?.getPaintBounds() ?? null;
  }

  /** 换皮（第 7.1 节）：只换躯体与渲染管线，不动大脑、运动与记忆；进行中的技能让位 */
  setVariant(variantId: string, world: PetWorld): void {
    if (!this.variants?.some((v) => v.id === variantId)) throw new Error(`${this.meta.id}: unknown variant ${variantId}`);
    this.#runner.abort();
    this.#pipeline?.dispose();
    this.#puppet?.dispose();
    this.#pipeline = null;
    this.#puppet = null;
    this.#variant = variantId;
    this.#mountBody(world);
  }

  unmount(): void {
    this.#plan?.abort();
    this.#plan = null;
    this.#runner.dispose();
    this.#unsubscribeFlush?.();
    this.#unsubscribeFlush = null;
    this.#pipeline?.dispose();
    this.#puppet?.dispose();
    this.#pipeline = null;
    this.#puppet = null;
    this.#world = null;
    this.#seen = null;
    this.#footing = null;
  }

  // —— 内部 ——

  /** 约定台词：隐私回避开始、漫游离场开始、初次招呼后的操作提示（宠物词典里没有对应键就不说） */
  #conventionLines(dt: number, world: PetWorld, mode: SafetyMode, roaming: boolean): void {
    if (mode === 'avertGaze' && this.#lastMode !== 'avertGaze' && !this.#lying && this.#hasLine(PRIVACY_COVER_LINE)) this.#say(world, PRIVACY_COVER_LINE, 2000);
    this.#lastMode = mode;
    if (roaming && !this.#wasRoaming && this.#hasLine(ROAM_LEAVE_LINE)) this.#say(world, ROAM_LEAVE_LINE, 2000, true);
    this.#wasRoaming = roaming;
    // 约定台词键：宠物词典里有 line.thrown.dizzy 时，被用力抛出去、落了地会晕乎乎地说一句
    if (this.#dizzyIn !== null && (this.#dizzyIn -= dt) <= 0) {
      this.#dizzyIn = null;
      if (!turnedAway(mode) && !roaming && this.#hasLine(THROWN_DIZZY_LINE)) this.#say(world, THROWN_DIZZY_LINE, 2400, true);
    }
    if (world.menuOpened === true) this.#hintIn = null;
    this.#hinting = Math.max(0, this.#hinting - dt);
    if (this.#hintIn !== null && !turnedAway(mode)) {
      this.#hintIn -= dt;
      // 刚演完、刚被摸过扔过（还晕着、还气着）、睡着的、打着盹的先不说
      if (this.#hintIn <= 0 && (this.#sinceSkill < HINT_AFTER_SKILL_SEC || this.#untouched < HINT_AFTER_TOUCH_SEC || this.#ls?.stance !== 'grounded' || this.#abed())) {
        this.#hintIn = HINT_RETRY_SEC;
        return;
      }
      if (this.#hintIn <= 0) {
        const line = world.viewport.touch === true && this.#hasLine(HINT_FIRST_TOUCH_LINE) ? HINT_FIRST_TOUCH_LINE : HINT_FIRST_LINE;
        const crowded = this.#crowded(world, world.getSnapshot(), line);
        if (crowded && this.#hintWaited < HINT_GIVE_UP_SEC) {
          this.#hintWaited += HINT_RETRY_SEC;
          this.#hintIn = HINT_RETRY_SEC;
          return;
        }
        this.#hintIn = null;
        if (crowded) return;
        // 说的时候头顶不挤；之后跟着宠物走到字上就收起（可省）
        this.#say(world, line, HINT_MS, true);
        this.#hinting = HINT_MS / 1000;
      }
    }
  }

  /**
   * 这一帧的整体拟态：技能给的优先；否则睡着时慢慢随了脚下台面的颜色，或者摆出 surfaceTint.poses 里的姿态时变成台面色
   */
  #palette(dt: number, can: boolean, snapshot: PageSnapshot, ls: LocomotionSnapshot, pose: string): { paletteOverride: readonly [number, number, number] | null; paletteStrength?: number } {
    this.#sleptSec = this.#lying ? this.#sleptSec + dt : 0;
    if (!can) return { paletteOverride: null };
    const own = this.#runner.paletteOverride;
    if (own && this.#runner.active?.waiting !== true) return { paletteOverride: own };
    const tint = this.#config.surfaceTint;
    if (!tint || ls.anchorPlatformId === null) return { paletteOverride: null };
    const posed = tint.poses?.[pose] ?? 0;
    const slept = this.#lying ? Math.min(1, this.#sleptSec / Math.max(1, tint.sleepSec)) * tint.sleepMax : 0;
    const strength = Math.max(posed, slept);
    // 一躺下就报台面的颜色，哪怕还一点没染上：先报没有，困了的心情色会趁空扫上身，转眼又得扫走
    if (strength <= 0.01 && !this.#lying) return { paletteOverride: null };
    const anchor = snapshot.platforms.find((p) => p.id === ls.anchorPlatformId);
    const c = anchor?.surfaceColor;
    if (!c || c[3] < 128) return { paletteOverride: null }; // A 是 0–255
    return { paletteOverride: [c[0], c[1], c[2]], paletteStrength: strength };
  }

  /** 先按场合（stylePose），再按 poseStyle 的概率把通用姿态换成私有姿态（每条决策抽一次） */
  #styled(pose: string, snapshot: PageSnapshot | null = this.#world === null ? null : this.#footed(this.#world).getSnapshot(), loco: LocomotionSnapshot | null = this.#ls): string {
    if (snapshot && loco && this.#config.stylePose) {
      const picked = this.#config.stylePose(pose, { snapshot, loco });
      if (picked !== null) return picked;
    }
    const options = this.#config.poseStyle?.[pose];
    if (!options || options.length === 0) return pose;
    let r = Math.random();
    for (const [alt, weight] of options) {
      if (r < weight) return alt;
      r -= weight;
    }
    return pose;
  }

  /** 又被戳了一下。点它演的那一出还没正式开演、人已经被戳恼了：不演了 */
  #prod(world: PetWorld): void {
    this.#puppet?.triggerImpulse('poke', 0.7);
    if (this.#config.touchSounds?.tap) this.#sound(world, this.#config.touchSounds.tap);
    const run = this.#runner.active;
    if (run?.origin === 'user' && (run.stage === 'approach' || run.stage === 'windup') && this.#mind.receptive?.() === false) this.#runner.abort();
  }

  /** 正演着（不算走过去的那一段）：身子归技能管 */
  #performing(): boolean {
    const run = this.#runner.active;
    return run !== null && run.stage !== 'approach' && !run.waiting;
  }

  /** 访客打开了它的菜单：正自己闲逛、正走过去要演的，都算了；被叫着去哪儿的、正演着的不管。返回要不要站住 */
  #stopStrolling(): boolean {
    const run = this.#runner.active;
    if (run?.origin === 'user' || (run !== null && run.stage !== 'approach') || this.#intent === 'director' || this.#intent === 'roam') return false;
    if (run !== null) this.#runner.abort();
    return true;
  }

  /** 叫它去哪儿时还坐着、趴着（riseSec）：真要动身的，先站起来再迈步。原样返回去不去得成 */
  #getUp(going: boolean): boolean {
    if (going && this.#seat !== null && this.#pose?.pose === this.#seat.pose) this.#pose = null;
    return going;
  }

  /** 摔得晕头转向，还站不稳：先在原地晕完，再从不该站的地方走开 */
  #reeling(): boolean {
    return this.#flat > 0 || this.#dazed > 0 || this.#pose?.pose === 'dizzy';
  }

  /** 身子醒了：睡姿、睡脸一起收。让它醒的路都走这里，不留下一个闭着眼站着、走着的 */
  #wakeBody(): void {
    if (this.#sleeping && this.#intent === 'sleep') this.#intent = 'settle';
    if (this.#lying) this.#rising = WAKE_START_SEC;
    this.#sleeping = false;
    this.#lying = false;
    this.#tucked = false;
    // 正伸着醒来那个懒腰的，接着伸完：再碰它一下也不半截收住
    if (this.#pose?.hold !== true && (this.#pose?.asleep || this.#pose?.expression === 'sleepy')) this.#pose = null;
  }

  /** 醒来伸个懒腰，伸完之前身子不动 */
  #wakeStretch(): { pose: string; expression: string; remaining: number; hold: true } {
    const pose = this.#styled('stretch');
    return { pose, expression: 'sleepy', remaining: this.#lasting(pose, WAKE_STRETCH_SEC), hold: true };
  }

  /** 有头有尾的姿势正演到一半 */
  #unfinished(): boolean {
    return (this.#pose?.due ?? 0) > DUE_SLACK_SEC;
  }

  /** 有头有尾的姿势（ModularPetConfig.poseSec）至少摆满一遍 */
  #lasting(pose: string, sec: number): number {
    return Math.max(sec, this.#config.poseSec?.[pose] ?? 0);
  }

  /** 大脑、身子发出的声音，带上这只宠物的音色 */
  #sound(world: PetWorld, s: PetTouchSound): void {
    world.audio.playPreset(s.preset, s.volume === undefined ? (this.#config.voice ?? {}) : { ...this.#config.voice, volume: s.volume });
  }

  /** 睡着、打着盹 */
  #abed(): boolean {
    return this.#sleeping || this.#pose?.nap === true;
  }

  /** 有人、有事要它起来：身子和大脑一起醒，接下来一阵子不再睡下（夜里也一样） */
  #rouse(): void {
    this.#wakeBody();
    this.#mind.wake?.(true);
  }

  /** 睡着时被叫去做事：先睁眼愣一下再动身，不从睡姿里直接蹦出去。人在画面外的，愣给谁看：直接回来。返回愣没愣 */
  #rouseToGo(): boolean {
    const seen = this.#abed() && (this.#ls?.offscreenDurationSec ?? 0) === 0;
    this.#rouse();
    if (seen) this.#pose = { pose: 'idle', expression: 'surprised', remaining: WAKE_START_SEC, hold: true };
    return seen;
  }

  /** 愣完这一下再照办 */
  #goLater(cmd: PetDirectorCommand): true {
    this.#called = { cmd, left: WAKE_START_SEC };
    return true;
  }

  /**
   * 运动走完这一步，对一对身子和它正在做的事：
   * - 睡着的躺下了才摆睡姿（照躺下的这块地方挑）；躺着躺着动起来了，就是醒了，绝不睡着换地方；
   * - 脚下、身下的台面忽然没了：把戏收了，吃一惊再往下掉；身上冒出了字、同伴要用这块地方：伸个懒腰起来让开；
   * - 把戏演到一半被滚出了画面：收了，不对着空气演完、也不演着演着换到别处接着演
   */
  #settleBody(dt: number, snapshot: PageSnapshot, ls: LocomotionSnapshot): void {
    const seen = ls.offscreenDurationSec === 0;
    this.#afootSec = this.#afoot(ls) ? this.#afootSec + dt : 0;
    if (this.#cutShort && seen && ls.stance === 'grounded' && !ls.inTransit && Math.abs(ls.vx) <= WALKING_PX) {
      this.#cutShort = false;
      if (this.#world) this.#runner.sayInterrupted(this.#world);
    }
    if (ls.disturbed === 'groundGone') {
      this.#cutOff();
      if (this.#abed()) this.#rouse();
      this.#rising = 0; // 床都没了，没处躺着慢慢醒
      if (seen) {
        this.#pose = { pose: 'idle', expression: 'surprised', remaining: STARTLED_SEC };
        this.#puppet?.triggerImpulse('startle', 1);
      }
      return;
    }
    if (this.#performing() && ls.offscreenDurationSec >= UNSEEN_ABORT_SEC && !this.#seenOnFloor(snapshot, ls)) this.#cutOff();
    if (ls.disturbed === 'inTheWay') {
      this.#rouse();
      this.#pose = this.#wakeStretch();
      return;
    }
    if (!this.#sleeping) return;
    const still = ls.lying ?? (ls.stance === 'grounded' && !ls.inTransit && Math.abs(ls.vx) <= WALKING_PX);
    // 不认 setComposure 的运动件把睡着的身子挪走了
    if (this.#lying && !still) this.#rouse();
    else if (still && !this.#lying && !this.#tuckIn(snapshot, ls)) {
      this.#lying = true;
      this.#pose = { pose: this.#styled('sleep', snapshot, ls), expression: 'sleepy', remaining: 0, asleep: true };
    }
  }

  /** 把戏被网页打断了（脚下没了、滚出了画面）。访客点的那一出，等它回来站稳了交代一句，不当没这回事 */
  #cutOff(): void {
    if (!this.#performing()) return;
    const run = this.#runner.active;
    this.#cutShort = run?.origin === 'user' && run.stage !== 'approach';
    this.#runner.abort();
  }

  /** 站在窗口下沿上：运动层也算它“出了画”（那儿不久留），可访客明明看得见它在演。别的台面滚走了、被滚动区的边裁掉了，不算 */
  #seenOnFloor(snapshot: PageSnapshot, ls: LocomotionSnapshot): boolean {
    const vp = this.#world?.viewport;
    if (!vp || ls.stance !== 'grounded') return false;
    const on = snapshot.platforms.find((p) => p.id === ls.anchorPlatformId);
    if (on !== undefined && on.semantic !== 'edge') return false;
    const { x, y, width, height } = vp.visible;
    return ls.x > x && ls.x < x + width && ls.y - y > this.#config.character.heightPx * vp.scale * 0.6 && Math.abs(ls.y - (y + height)) < 2;
  }

  /** 不认 setComposure 的运动件（自己不会找躺得下的地方）：站在台面角上的，躺下前先往里挪一步，身子不悬在角外。挪了返回 true */
  #tuckIn(snapshot: PageSnapshot, ls: LocomotionSnapshot): boolean {
    if (this.#loco.setComposure !== undefined || this.#tucked) return false;
    this.#tucked = true;
    const on = snapshot.platforms.find((p) => p.id === ls.anchorPlatformId);
    const half = this.#config.character.heightPx * (this.#world?.viewport.scale ?? 1) * SLEEP_INSIDE;
    if (!on || on.semantic === 'edge' || on.rect.width < half * 3) return false;
    const x = Math.min(on.rect.x + on.rect.width - half, Math.max(on.rect.x + half, ls.x));
    return Math.abs(x - ls.x) > 3 && this.#loco.moveToPoint(x);
  }

  #apply(decision: BrainDecision, snapshot: PageSnapshot, loco: LocomotionSnapshot, priority: 0 | 1 | 2 | 3): void {
    const world = this.#world;
    // 访客叫它过去，路上网页换了、同伴摔晕了：先走到，不半路停下来看一眼就忘了是去干什么的。访客自己碰它的照样站住（onInteraction）
    if (this.#errand && decision.type === 'pose' && priority === 2 && (loco.inTransit || loco.stance !== 'grounded')) {
      this.#mind.refused?.(decision);
      return;
    }
    if (decision.type !== 'pose') this.#errand = false;
    const going = this.#setOut(decision, snapshot, loco, priority);
    // 去不了：坐着的接着坐着，不站起来愣一下又坐回去；跟大脑说一声，它好当没起过这个念头
    if (going === false) {
      if (this.#sleeping) this.#wakeBody();
      this.#mind.refused?.(decision);
      return;
    }
    this.#intent = decision.type;
    const held = this.#pose;
    this.#wakeBody();
    // 要先站起来的：这会儿就起身，站好了再迈步
    if (going === true && this.#seat !== null && held?.pose === this.#seat.pose) this.#pose = null;
    // 去得了的，坐着的样子留到脚真的动起来再收
    this.#leaving = going === true;
    switch (decision.type) {
      case 'pose':
        {
          // 走着走着被点了、被摸了、页面换了：先站住，再看过来，不一边吃惊一边接着走
          if (priority === 2 && loco.stance === 'grounded' && (loco.inTransit || Math.abs(loco.vx) > WALKING_PX)) this.#loco.moveToPoint(loco.x);
          // 正摆着的就是它：接着摆，不重新抽一个样子
          const same = held?.asked === decision.pose;
          const pose = same ? held.pose : this.#styled(decision.pose, snapshot, loco);
          const turning = decision.gaze !== null && (decision.turn === true || GREETING_POSES.has(decision.pose)) && this.#turnTo(decision.gaze.x, loco) ? TURN_MAX_SEC : 0;
          this.#pose = { pose, asked: decision.pose, expression: decision.expression, remaining: this.#lasting(pose, decision.durationSec), nap: decision.pose === 'lie' && decision.expression === 'sleepy', hold: this.#rising > 0 && decision.pose === 'stretch', due: same ? (held.due ?? 0) : (this.#config.poseSec?.[pose] ?? 0), turning, gaze: decision.gaze, ...(decision.once === true ? { once: 'due' as const } : {}) };
        }
        break;
      case 'navigate':
      case 'wanderPlatform':
        break;
      case 'peek':
        this.#peekTimer = decision.durationSec;
        break;
      case 'castSkill':
        if (world) this.#runner.cast({ skillId: decision.skillId, targetId: decision.targetPlatformId, origin: 'auto' }, this.#footed(world), snapshot, loco);
        break;
      case 'sleep':
        this.#pose = null;
        this.#sleeping = true;
        break;
    }
  }

  /** 要换地方的决定：叫运动层动身，返回去不去得成；不用动身的返回 null */
  #setOut(decision: BrainDecision, snapshot: PageSnapshot, loco: LocomotionSnapshot, priority: 0 | 1 | 2 | 3): boolean | null {
    switch (decision.type) {
      case 'navigate':
        // 大脑闲逛想去的地方：到不了就算了，不从屏幕底边走出画再落回来（那一路都站在看不见的屏幕边上）
        return this.#loco.navigateToPlatform(decision.targetPlatformId, { speed: decision.speed, viaOffscreen: decision.viaOffscreen ?? false, ...(decision.anchorRatio === undefined ? {} : { anchorRatio: decision.anchorRatio }), ...(decision.x === undefined ? {} : { x: decision.x }) });
      case 'wanderPlatform': {
        const anchor = loco.anchorPlatformId;
        const seg = anchor === null ? undefined : snapshot.platforms.find((p) => p.id === anchor)?.walkableSegments[0];
        if (!seg) return false;
        const x = seg[0] + (seg[1] - seg[0]) * decision.offsetRatio;
        // 随便走走的，太近就不动身；为了什么事挪过去的（头顶的字挡着招呼，往旁边让一让），再近也去
        const least = this.#config.character.heightPx * (this.#world?.viewport.scale ?? 1) * WORTH_A_WALK;
        if (priority === 3 && Math.abs(x - loco.x) < least) return false;
        return this.#loco.moveToPoint(x, { speed: decision.speed, ...(priority === 3 ? { least } : {}) });
      }
      case 'peek':
        return this.#hideNear(decision.occluderId, snapshot, loco);
      default:
        return null;
    }
  }

  /** 背对着那一边的，迈一小步转过身来。返回转没转 */
  #turnTo(x: number, loco: LocomotionSnapshot): boolean {
    const scale = this.#world?.viewport.scale ?? 1;
    const side = x - loco.x;
    if (loco.stance !== 'grounded' || Math.sign(side) === loco.facing || Math.abs(side) < this.#config.character.heightPx * scale * TURN_ASIDE) return false;
    return this.#loco.moveToPoint(loco.x + Math.sign(side) * TURN_STEP_PX * scale);
  }

  /** 躲到这张卡片后面去；那张去不了（太远、上面紧挨着字）就换最近一张去得了的 */
  #hideNear(occluderId: EntityId, snapshot: PageSnapshot, loco: LocomotionSnapshot): boolean {
    const away = (r: Rect2D): number => Math.hypot(Math.max(0, r.x - loco.x, loco.x - r.x - r.width), r.y - loco.y);
    const others = snapshot.occluders.filter((o) => !o.alwaysFront && o.id !== occluderId).sort((a, b) => away(a.rect) - away(b.rect));
    return [occluderId, ...others.map((o) => o.id)].some((id) => this.#loco.enterPeek(id));
  }

  /** 外接大脑的异步规划：按节奏调用、超时或中止即放弃；结果只在下一次步进时、且技能仍就绪才采纳 */
  #schedulePlan(dt: number, snapshot: PageSnapshot, loco: LocomotionSnapshot): void {
    const plan = this.#mind.plan?.bind(this.#mind);
    if (!plan || this.#plan) return;
    this.#planTimer -= dt;
    if (this.#planTimer > 0) return;
    this.#planTimer = PLAN_INTERVAL_SEC;
    const ac = new AbortController();
    this.#plan = ac;
    const timer = setTimeout(() => ac.abort(), PLAN_TIMEOUT_MS);
    let result: Promise<BrainDecision | null>;
    try {
      result = plan({ snapshot, loco, availableSkills: this.#readiness, signal: ac.signal });
    } catch {
      result = Promise.resolve(null);
    }
    void result.then(
      (d) => {
        if (!ac.signal.aborted && this.#plan === ac) this.#planned = d;
      },
      () => undefined,
    ).finally(() => {
      clearTimeout(timer);
      if (this.#plan === ac) this.#plan = null;
    });
  }

  #takePlanned(): BrainDecision | null {
    const d = this.#planned;
    this.#planned = null;
    if (!d) return null;
    if (d.type === 'castSkill') {
      // 外接大脑同样只能在 ready 的技能中挑选，返回不就绪技能的决策被丢弃
      const r = this.#readiness.find((x) => x.meta.id === d.skillId);
      if (r?.ready !== true) return null;
    }
    return d;
  }

  /** 漫游离场（蓝图 6.2）：中止技能、醒来，朝边缘跑出去；运动件不支持时返回 false，由内核淡出 */
  #roamExit(edge: 'left' | 'right'): boolean {
    if (!this.#loco.exitThroughEdge) return false;
    this.#runner.abort();
    this.#rouse();
    this.#pose = null;
    // 内核只等它这么一会儿：来不及慢慢站起来，爬起来就跑
    this.#seat = null;
    this.#fromEdge = false;
    if (!this.#loco.exitThroughEdge(edge)) return false;
    this.#intent = 'roam';
    this.#ls = this.#loco.getState();
    return true;
  }

  /** 正从屏幕边上进来、还没露面，页面上认出了亮相的地方：不跳进来了，到那儿出场 */
  #takeStage(snapshot: PageSnapshot, world: PetWorld): void {
    const ls = this.#ls ?? this.#loco.getState();
    const { visible: vis, scale } = world.viewport;
    const h = this.#config.character.heightPx * scale;
    const out = ls.y <= vis.y || ls.y - h >= vis.y + vis.height || ls.x + h / 2 <= vis.x || ls.x - h / 2 >= vis.x + vis.width;
    if (ls.stance !== 'airborne' || !out) this.#fromEdge = false;
    else if (this.#mind.staged?.(snapshot, world.viewport.scale) === true) {
      this.#fromEdge = false;
      this.#appear(snapshot, world);
    }
  }

  /** 直接在台面上出场。不算落地；同一刻出场的同伴马上看得见它站在哪儿，不站到它身上 */
  #appear(snapshot: PageSnapshot, world: PetWorld): void {
    this.#loco.spawn(snapshot, world.getPeers(), world.viewport);
    const ls = this.#loco.getState();
    this.#ls = ls;
    this.#wasAirborne = ls.stance === 'airborne';
    world.emitState({ ...this.#told, x: ls.x, y: ls.y, stance: ls.stance, anchorPlatformId: ls.anchorPlatformId, landing: null });
  }

  /** 漫游入场：从对侧边缘进来，接上实时内驱与表情 */
  #roamEnter(h: RoamingSlotHandoff, world: PetWorld): boolean {
    this.#runner.abort();
    this.#wakeBody();
    const snap = world.getSnapshot();
    // 网页安排了亮相的：就当它刚来，到台面上出场。页面多半还没扫完，这会儿看不出来的，进画面以前再看（#takeStage）。
    // 没带着心情来的是走出去没人接、原路走回来的，不算刚来
    const stays = h.liveDrives !== undefined;
    this.#fromEdge = false;
    if (this.#loco.enterFromEdge && !(stays && this.#mind.staged?.(snap, world.viewport.scale) === true)) {
      this.#loco.enterFromEdge(h.enterEdge, h.yRatio, h.vxSign, snap, world.getPeers(), world.viewport);
      this.#fromEdge = stays;
      this.#ls = this.#loco.getState();
    } else this.#appear(snap, world);
    if (h.liveDrives) this.#mind.adoptLiveDrives?.(h.liveDrives, h.annoyance);
    this.#pose = h.expression !== undefined ? { pose: 'idle', expression: h.expression, remaining: 1.5 } : null;
    this.#intent = 'roam';
    return true;
  }

  #rest(asleep: boolean): boolean {
    if (asleep) {
      this.#runner.abort();
      this.#intent = 'sleep';
      if (!this.#lying) this.#pose = null;
      this.#sleeping = true;
      this.#mind.sleep?.();
    } else {
      this.#rouse();
      this.#pose = this.#wakeStretch();
    }
    return true;
  }

  /** 躯体压在必须远离的区域上时，走向视口中离它更远的一侧 */
  #avoid(rects: ReadonlyArray<Rect2D>, width: number): void {
    const b = this.#puppet?.getBounds() ?? null;
    const ls = this.#ls;
    if (!b || !ls || ls.inTransit || ls.stance !== 'grounded') return;
    const hit = rects.find((r) => overlaps(r, b));
    if (!hit) return;
    this.#runner.abort();
    if (this.#abed()) this.#rouse();
    const left = hit.x - b.width;
    const right = hit.x + hit.width + b.width;
    // 躲开密码框要紧：不先慢慢站起来
    this.#loco.moveToPoint(left > 0 && (ls.x < hit.x + hit.width / 2 || right > width) ? left : right, { speed: 'run' });
  }

  /** 站稳了、坐着、躺着才摆得出来的姿势；私有的姿势看它退回到哪个通用姿势（x-adjustClip 退回 stretch，也是站着做的） */
  #isStill(pose: string): boolean {
    let cur: string | undefined = pose;
    for (let i = 0; i < 8 && cur !== undefined; i++) {
      if (STILL_POSES.has(cur)) return true;
      cur = this.#config.character.fallback[cur];
    }
    return false;
  }

  /** 身子至少有一截露在可见区里 */
  #inView(vis: Rect2D): boolean {
    const b = this.getBounds();
    return b === null || (b.x + b.width > vis.x && b.x < vis.x + vis.width && b.y + b.height > vis.y && b.y < vis.y + vis.height);
  }

  /** 身子正动着：在走、在爬、在半空 */
  #afoot(ls: LocomotionSnapshot): boolean {
    return ls.stance !== 'grounded' || Math.abs(ls.vx) > WALKING_PX;
  }

  /**
   * 躺着就是躺着；其次安全强制姿态（只在站稳时：正走着、掉着的照样迈步、下落，到了再捂眼），再其次技能协程、物理状态，
   * 最后大脑 / 指令的姿态
   */
  #wantedPose(ls: LocomotionSnapshot, forced: { readonly pose: string } | undefined, skillPose: string | null): string {
    if (ls.stance === 'dragged') return 'dragged';
    if (this.#lying && this.#pose?.asleep) return this.#pose.pose;
    if (forced && !this.#afoot(ls)) return forced.pose;
    if (this.#pose?.hold === true && !this.#afoot(ls)) return this.#pose.pose;
    // 技能边走边摆站着的姿势（挥着手划重点）：脚在动就迈步，站住了再摆
    if (skillPose !== null && !forced && !(this.#afoot(ls) && this.#isStill(skillPose))) return skillPose;
    if (ls.stance === 'climbing') return ls.hanging === true ? 'hang' : 'climb';
    // 被扔出了窗口，正从窗口边探头
    if (ls.flung === 'peeking') return 'peek';
    // 翻跟头的只有被用力扔出去的：自己跳得再远、掉得再快，也是好好地跳、好好地落
    if (ls.stance === 'airborne') return this.#tumbling ? 'thrown' : ls.vy < 0 ? 'jump' : 'fall';
    if (this.#flat > 0 && this.#config.knockedDown) return this.#config.knockedDown.pose;
    if (this.#landTimer > 0) return 'land';
    // 摔下来还往前滑着：是滑过去的，不是晕着走
    if (this.#dazed > 0 && this.#pose === null && !ls.inTransit) return 'dizzy';
    if (ls.peekOccluderId !== null) return 'peek';
    // 速度随宠物大小放大（kit-motion）：按原大比，不然放大到 2 倍的宠物散个步也甩着胳膊跑
    const speed = Math.abs(ls.vx);
    if (speed > 150 * (ls.scale ?? this.#world?.viewport.scale ?? 1)) return 'run';
    if (speed > WALKING_PX) return 'walk';
    return this.#pose?.pose ?? (this.#dazed > 0 ? 'dizzy' : 'idle');
  }

  #hasLine(key: string): boolean {
    return Object.hasOwn(this.meta.locales?.[this.meta.defaultLocale] ?? {}, key);
  }

  getBubbleAnchor(): { readonly x: number; readonly y: number } | null {
    return this.#puppet ? bubbleAnchor(this.#puppet) : null;
  }

  /** 头顶（往旁边走 dx 以后）放不下这句台词（几种说法里按最长的算）：说了也不会显示。词典里没有的不占地方 */
  #crowded(world: PetWorld, snapshot: PageSnapshot, key: string, dx = 0): boolean {
    const a = this.#puppet && this.#hasLine(key) ? bubbleAnchor(this.#puppet) : null;
    if (!a) return false;
    const keys = [key];
    while (this.#hasLine(`${key}#${String(keys.length + 1)}`)) keys.push(`${key}#${String(keys.length + 1)}`);
    const width = Math.max(...keys.map((k) => bubbleWidth(world.i18n.t(k), snapshot.viewport.width)));
    return crowdedAbove(snapshot, a.x + dx, a.y, world.getPeers().flatMap((p) => p.bounds ?? []), width);
  }

  /** optional：自己的闲话（压着访客正读的字时可以不说）；站长让它说的、引导、遮眼提示都要说出来 */
  #say(world: PetWorld, textOrKey: string, durationMs?: number, optional = false): void {
    const a = this.#puppet ? bubbleAnchor(this.#puppet) : null;
    if (!a) return;
    const known = this.#hasLine(textOrKey);
    world.bubble.show(a.x, a.y, known ? { key: textOrKey, durationMs, optional } : { text: textOrKey, durationMs, optional });
  }
}

/** 把四维插拔件与技能组粘合为标准 PetModule（每次调用返回全新实例） */
export function createModularPet(config: ModularPetConfig): ModularPet {
  return new ModularPet(config);
}
