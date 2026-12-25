/**
 * createModularPet（蓝图 2.2、1.4 第 4 步、8.5）：把 Puppet ⊥ Locomotion ⊥ Mind ⊥ RenderPipeline 与技能组粘合为标准 PetModule。
 * 每帧内部顺序：应用安全裁决 → Mind → SkillCoroutine → Locomotion（120Hz 子步由运动件自理）→ RenderPipeline 分层合成。
 */
import { bubbleAnchor, crowdedAbove } from './bubble.js';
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
  PetWorld,
  RoamingSlotHandoff,
  PuppetAdapter,
  Rect2D,
  RenderPipeline,
  SafetyMode,
  SkillReadiness,
  StageInteractionEvent,
} from '@pawge/contracts';
import { withKitLocales } from './locales.js';
import { resolveExpression, resolvePose } from './pose.js';
import { SkillRunner, type SkillLifecycle } from './runner.js';
import { standsNear } from './stand.js';

type MindOut = ReturnType<MindAdapter['step']>;

/** 安全模式对应的强制姿态（蓝图 7.2）：模块化宠物据此确认 safetyAck */
export const SAFETY_POSE: Readonly<Partial<Record<SafetyMode, { readonly pose: string; readonly expression: string }>>> = Object.freeze({
  avertGaze: { pose: 'coverEyes', expression: 'shy' },
  yieldModal: { pose: 'turnAway', expression: 'neutral' },
  quiet: { pose: 'sit', expression: 'sleepy' },
});

/** 可选异步规划（外接大脑）：调用间隔与超时（蓝图 2.2 MindAdapter.plan） */
export const PLAN_INTERVAL_SEC = 8;
export const PLAN_TIMEOUT_MS = 5000;
/** 抛出速度超过该值（px/s）算“被用力抛出” */
export const THROWN_DIZZY_SPEED = 1200;
/** 约定台词键：被用力抛出后的台词（宠物词典里没有就不说） */
export const THROWN_DIZZY_LINE = 'line.thrown.dizzy';
/** 约定台词键（蓝图 2.5.3）：进入隐私回避时、开始漫游离场时、初次见面打完招呼后的操作提示 */
export const PRIVACY_COVER_LINE = 'line.privacy.cover';
export const ROAM_LEAVE_LINE = 'line.roam.leave';
export const HINT_FIRST_LINE = 'line.hint.first';
/** 手机、平板上的操作提示：没有右键可讲，改说长按（与内核 onboarding.hintTouch 同样判断：用手指点的，或者窄于 600px） */
export const HINT_FIRST_TOUCH_LINE = 'line.hint.firstTouch';
const HINT_NARROW_PX = 600;
/** 操作提示要说的时候头顶上挤满了字（气泡挪到哪儿都压字）：隔这么久再看一次，总共最多等这么久，还是没空地方就不说了 */
const HINT_RETRY_SEC = 2;
const HINT_GIVE_UP_SEC = 40;
/** 睡下时离台面两头至少这么远（身高的倍数）：整个身子都在台面里 */
const SLEEP_INSIDE = 0.5;
/** “过来”：离那一点最近的几块台面挨个试，都上不去就在脚下这块上走过去 */
const COME_TRIES = 6;
/** 离最近的那一处这么近就算已经到了 */
const COME_THERE_PX = 16;
/** 两只站着至少隔这么远（CSS px，按宠物大小放大），和 kit-motion 的同伴间距一致 */
const COME_PEER_GAP_PX = 72;
/** 叫过来了先陪这么几秒，不转身就去忙自己的（大脑的走动、技能、睡觉都先放一放）；路上最多等它这么久 */
const COME_STAY_SEC = 5;
const COME_WAIT_SEC = 12;
/** 初次招呼之后多久说操作提示（秒） */
export const HINT_AFTER_HELLO_SEC = 4;
/** 技能演着、刚演完这几秒里不插操作提示：不然演示中途冒出“右键点我”，像在抢戏 */
export const HINT_AFTER_SKILL_SEC = 4;
/** 大脑决策能打断正在进行的技能的最低紧急度：P0–P2（手势反馈、同伴社交、hostCue）可以，P3 的日常决策不行（蓝图 8.4、实施计划 G15） */
export const SKILL_INTERRUPT_PRIORITY = 2;

function overlaps(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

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
  #ls: LocomotionSnapshot | null = null;
  #mindOut: MindOut | null = null;
  #pose: { pose: string; expression: string | null; remaining: number; asleep?: boolean } | null = null;
  /** 眼下的睡姿是照着哪儿挑的 */
  #bed: { readonly id: EntityId | null; readonly x: number } | null = null;
  /** 刚被叫过来，还陪多久（秒）、路上还等多久；null 表示没有 */
  #company: { stay: number; wait: number } | null = null;
  #peekTimer = 0;
  #landTimer = 0;
  #wasAirborne = false;
  #sleeping = false;
  /** 这一觉睡了多久（surfaceTint 用） */
  #sleptSec = 0;
  #intent = 'settle';
  #lastFrameRate: 'active' | 'idle' | 'sleep' | null = null;
  #lastMode: SafetyMode = 'normal';
  #wasRoaming = false;
  #hintIn: number | null = null;
  #hintWaited = 0;
  /** 离上一次技能演完过了多久（演着时为 0） */
  #sinceSkill = Infinity;
  #unsubscribeFlush: (() => void) | null = null;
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
      onLifecycle: (skillId, stage) => this.#skillEvents.push({ skillId, stage }),
      hasLine: (key) => this.#hasLine(key),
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
    this.#mind.restoreMemory(await world.storage.readState<unknown>(), world.clock.now());
    this.#loco.spawn(world.getSnapshot(), world.getPeers(), world.viewport);
    this.#ls = this.#loco.getState();
    this.#unsubscribeFlush = world.onFlush(() => world.storage.writeState(this.#mind.serializeMemory(world.clock.now())));
  }

  update(dt: number, world: PetWorld): void {
    this.#world = world;
    const fault = this.#runner.takeFault();
    if (fault !== null) throw fault instanceof Error ? fault : new Error('skill fault', { cause: fault });
    const puppet = this.#requirePuppet();
    const snapshot = world.getSnapshot();
    const peers = world.getPeers();
    const viewport = world.viewport;
    const safety = world.safety;
    const prev = this.#ls ?? this.#loco.getState();
    const forced = SAFETY_POSE[safety.mode];

    // 1. 安全裁决（先于大脑，不可绕过）
    if (safety.avoidRects.length > 0) this.#avoid(safety.avoidRects, viewport.width);

    // 2. 大脑：只在就绪表中选技能
    this.#readiness = this.#runner.readiness(world, snapshot, prev);
    const mind = this.#mind.step(dt, { snapshot, loco: prev, peers, localHour: world.clock.localHour(), reducedMotion: viewport.reducedMotion, availableSkills: this.#readiness });
    this.#mindOut = mind;
    // 漫游离场途中不采纳大脑的移动决策（走出边缘、等待交接）
    const roaming = (prev.roam ?? null) !== null;
    const blocked = forced !== undefined || prev.stance === 'dragged' || roaming;
    const planned = this.#takePlanned();
    const decision = mind.decision ?? planned;
    // 访客点名要的技能只让拎起、点别的打断：问好、同伴社交这些大脑决策等它演完，台词也先不插嘴
    const running = this.#runner.active;
    this.#sinceSkill = running !== null ? 0 : this.#sinceSkill + dt;
    const performingForUser = running?.origin === 'user';
    let applied = false;
    // 刚被叫过来：到了先陪几秒
    if (this.#company) {
      if (prev.inTransit || prev.stance !== 'grounded') this.#company.wait -= dt;
      else this.#company.stay -= dt;
      if (this.#company.wait <= 0 || this.#company.stay <= 0 || performingForUser || blocked) this.#company = null;
    }
    const staying = this.#company !== null && decision?.type !== 'pose';
    if (decision && !blocked && !performingForUser && !staying) {
      if (running === null || mind.interruptPriority <= SKILL_INTERRUPT_PRIORITY) {
        if (running !== null && decision.type !== 'castSkill') this.#runner.abort();
        this.#apply(decision, snapshot, prev);
        applied = true;
      }
    }
    // 大脑决定睡下、这一帧却没采纳（正在给访客演、被拎着）：叫它别当自己睡着了。
    // 不然演完它以为自己在睡，身子却站着，闭着眼走来走去
    if (decision?.type === 'sleep' && !applied) this.#mind.wake?.();
    this.#schedulePlan(dt, snapshot, prev);
    // 大脑想说的台词与微音效（G15）：词典里没有的键静默忽略，音效经 AudioBus 的静音礼仪
    if (mind.say && !performingForUser && this.#hasLine(mind.say.key)) {
      this.#say(world, mind.say.key, mind.say.durationMs, true);
      if (mind.say.key === 'line.hello.first' && this.#hasLine(HINT_FIRST_LINE)) {
        this.#hintIn = HINT_AFTER_HELLO_SEC;
        this.#hintWaited = 0;
      }
    }
    this.#conventionLines(dt, world, safety.mode, (prev.roam ?? null) !== null);
    if (mind.sound) world.audio.playPreset(mind.sound, this.#config.voice ?? {});

    // 3. 技能协程
    this.#runner.step(dt, world, snapshot, prev);

    // 4. 运动
    const ls = this.#loco.step(dt, snapshot, peers, viewport);
    this.#ls = ls;
    if (this.#wasAirborne && ls.stance === 'grounded') {
      this.#landTimer = 0.18;
      puppet.triggerImpulse('land', Math.min(1, Math.abs(prev.vy) / 900));
    }
    this.#wasAirborne = ls.stance === 'airborne';
    this.#landTimer = Math.max(0, this.#landTimer - dt);
    if (this.#peekTimer > 0) {
      this.#peekTimer -= dt;
      if (this.#peekTimer <= 0) this.#loco.exitPeek();
    }
    if (this.#pose) {
      this.#pose.remaining -= dt;
      // 睡姿睡多久摆多久：到点就收的话，后半夜成了闭着眼站着
      if (this.#pose.asleep ? !this.#sleeping : this.#pose.remaining <= 0) this.#pose = null;
      else if (this.#pose.asleep) this.#resettle(snapshot, ls);
    }

    // 5. 姿态解析与合成
    const caps = puppet.capabilities;
    const skillPose = this.#runner.poseOverride;
    const wanted = this.#wantedPose(ls, forced, skillPose?.pose ?? null);
    const pose = resolvePose(wanted, this.#config.character, caps);
    const expression = resolveExpression(forced?.expression ?? skillPose?.expression ?? this.#pose?.expression ?? mind.expression, caps);
    puppet.step(dt, {
      x: ls.x,
      y: ls.y,
      vx: ls.vx,
      vy: ls.vy,
      facing: ls.facing,
      pose,
      gaitPhase: ls.gaitPhase,
      expression,
      gazeTarget: safety.mode === 'avertGaze' ? null : snapshot.signals.pointer.insideViewport ? { x: snapshot.signals.pointer.x, y: snapshot.signals.pointer.y } : null,
      blinkMode: mind.blinkMode,
      chainMoodScale: mind.chainMoodScale,
      ...this.#palette(dt, caps.paletteOverride, snapshot, ls, pose),
      squashStretch: ls.squashStretch,
      groundDistancePx: ls.groundDistancePx,
    });
    this.#pipeline?.render({ puppet, loco: ls, snapshot, decals: this.#runner.decals, props: this.#runner.props, viewport });

    // 6. 帧率档与状态上报
    const active = this.#runner.active !== null;
    const rate = this.#sleeping && !active ? 'sleep' : !active && ls.stance === 'grounded' && Math.abs(ls.vx) < 1 && !ls.inTransit ? 'idle' : 'active';
    if (rate !== this.#lastFrameRate) {
      this.#lastFrameRate = rate;
      world.requestFrameRate(rate);
    }
    const stance: PetStance = this.#sleeping && ls.stance === 'grounded' ? 'sleeping' : ls.stance;
    const base = { action: pose, expression, stance, anchorPlatformId: ls.anchorPlatformId, intent: this.#intent, x: ls.x, y: ls.y, facing: ls.facing, holding: ls.holding ?? null, safetyAck: safety.mode };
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
    const wasSleeping = this.#sleeping;
    // 熟睡时轻抚与悬停不吵醒（蓝图 8.4 交互响应表），其余手势都会叫醒
    if (event.type !== 'pet' && event.type !== 'hoverStart' && event.type !== 'hoverEnd') this.#sleeping = false;
    switch (event.type) {
      case 'tap':
        puppet?.triggerImpulse('poke', 0.7);
        break;
      case 'doubleTap':
        // 双击清醒的宠物点播招牌技能；双击熟睡的宠物只唤醒它（5.8 第二部分第 1 条）
        if (wasSleeping) {
          this.#pose = { pose: this.#styled('stretch'), expression: 'sleepy', remaining: 1.2 };
          break;
        }
        puppet?.triggerImpulse('startle', 1);
        if (this.#runner.skills.some((s) => s.meta.signature === true && s.meta.trigger !== 'auto')) {
          this.#runner.cast({ origin: 'user' }, world, world.getSnapshot(), ls);
        } else if (ls.stance === 'grounded') this.#loco.hop();
        break;
      case 'pet':
        puppet?.triggerImpulse('pet', event.intensity);
        break;
      case 'grabStart':
        this.#pose = null;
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
        // 约定台词键：宠物词典里有 line.thrown.dizzy 时，被用力抛出会晕乎乎地说一句
        if (Math.hypot(event.vx, event.vy) > THROWN_DIZZY_SPEED && this.#hasLine(THROWN_DIZZY_LINE)) this.#say(world, THROWN_DIZZY_LINE, 1800, true);
        break;
      default:
        break;
    }
  }

  onDirectorCommand(cmd: PetDirectorCommand, world: PetWorld): boolean {
    this.#world = world;
    const ls = this.#ls ?? this.#loco.getState();
    switch (cmd.type) {
      case 'goToPoint':
        this.#intent = 'director';
        this.#runner.abort();
        this.#freshen(world);
        this.#company = { stay: COME_STAY_SEC, wait: COME_WAIT_SEC };
        return this.#comeTo(cmd, world);
      case 'goToPlatform':
        this.#company = null;
        this.#intent = 'director';
        this.#runner.abort();
        this.#freshen(world);
        return this.#loco.navigateToPlatform(cmd.targetId);
      case 'castSkill': {
        // 睡着时被点名：先醒过来。不然一路闭着眼走过去（睡脸），技能的姿势之间还会躺回睡姿
        if (this.#sleeping || this.#pose?.expression === 'sleepy') this.#pose = null;
        this.#sleeping = false;
        this.#mind.wake?.();
        this.#freshen(world);
        const outcome = this.#runner.cast({ skillId: cmd.skillId, targetId: cmd.targetId ?? null, origin: cmd.origin }, world, world.getSnapshot(), ls);
        return outcome !== 'rejected';
      }
      case 'say':
        this.#say(world, cmd.textOrKey, cmd.durationMs);
        if (cmd.expression !== undefined) this.#pose = { pose: 'idle', expression: cmd.expression, remaining: (cmd.durationMs ?? 2500) / 1000 };
        return true;
      case 'hostCue':
        this.#mind.onHostCue(cmd.cueId, cmd.targetId);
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
   * 就原地跳一下，让人知道它听见了。睡着的先醒过来，不闭着眼走
   */
  #comeTo(at: { readonly x: number; readonly y: number }, world: PetWorld): boolean {
    if (this.#sleeping || this.#pose?.expression === 'sleepy') this.#pose = null;
    this.#sleeping = false;
    this.#mind.wake?.(true);
    const here = this.#loco.getState();
    const clear = this.#loco.clearGround?.() ?? null;
    const ground = clear ?? world.getSnapshot();
    for (const stand of standsNear(ground, world.viewport.visible, at).slice(0, COME_TRIES)) {
      if (stand.id === here.anchorPlatformId) {
        const r = ground.platforms.find((p) => p.id === stand.id)?.rect;
        const x = clear && r ? r.x + r.width * (stand.anchorRatio ?? 0.5) : at.x;
        if (Math.abs(x - here.x) > COME_THERE_PX * world.viewport.scale && Math.abs(x - at.x) < Math.abs(here.x - at.x)) {
          const past = this.#pastPeer(here, stand.id, x, world);
          if (past === 'walk') return this.#loco.moveToPoint(x, { speed: 'run' });
          if (past === 'over' && r && this.#loco.navigateToPlatform(stand.id, { anchorRatio: (x - r.x) / Math.max(1, r.width), speed: 'run' })) return true;
          // 同伴就站在访客叫它去的地方，再走也近不了：和已经在跟前一样，原地跳一下
        }
        // 正要去别处、路过这儿：就停在这儿，原来要去的地方不去了
        if (here.inTransit) return this.#loco.moveToPoint(here.x);
        if (here.stance === 'grounded') this.#loco.hop();
        return true;
      }
      if (this.#loco.navigateToPlatform(stand.id, { anchorRatio: stand.anchorRatio, speed: 'run' })) return true;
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
    return world ? this.#runner.states(world) : [];
  }

  getTargetCandidates(skillId: string): ReturnType<SkillRunner['candidates']> {
    const world = this.#world;
    if (!world) return [];
    return this.#runner.candidates(skillId, world, world.getSnapshot(), this.#ls ?? this.#loco.getState());
  }

  onResetMemory(): void {
    this.#mind.resetMemory();
  }

  getInspectState(): PetInspectState {
    const ls = this.#ls ?? this.#loco.getState();
    const inspect = this.#mindOut?.inspect ?? { action: 'idle', expression: 'neutral' };
    const active = this.#runner.active;
    return { ...inspect, stance: ls.stance, position: { x: ls.x, y: ls.y, facing: ls.facing }, activeSkill: active ? { id: active.id, stage: active.stage } : null };
  }

  hitTest(x: number, y: number): boolean {
    return this.#puppet?.hitTest(x, y) === true || this.#runner.hitTestProp(x, y);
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
  }

  // —— 内部 ——

  /** 约定台词：隐私回避开始、漫游离场开始、初次招呼后的操作提示（宠物词典里没有对应键就不说） */
  #conventionLines(dt: number, world: PetWorld, mode: SafetyMode, roaming: boolean): void {
    if (mode === 'avertGaze' && this.#lastMode !== 'avertGaze' && this.#hasLine(PRIVACY_COVER_LINE)) this.#say(world, PRIVACY_COVER_LINE, 2000);
    this.#lastMode = mode;
    if (roaming && !this.#wasRoaming && this.#hasLine(ROAM_LEAVE_LINE)) this.#say(world, ROAM_LEAVE_LINE, 2000, true);
    this.#wasRoaming = roaming;
    if (this.#hintIn !== null) {
      this.#hintIn -= dt;
      if (this.#hintIn <= 0 && this.#sinceSkill < HINT_AFTER_SKILL_SEC) {
        this.#hintIn = HINT_RETRY_SEC;
        return;
      }
      if (this.#hintIn <= 0) {
        const a = this.#puppet ? bubbleAnchor(this.#puppet) : null;
        const crowded = a !== null && crowdedAbove(world.getSnapshot(), a.x, a.y, world.getPeers().flatMap((p) => p.bounds ?? []));
        if (crowded && this.#hintWaited < HINT_GIVE_UP_SEC) {
          this.#hintWaited += HINT_RETRY_SEC;
          this.#hintIn = HINT_RETRY_SEC;
          return;
        }
        this.#hintIn = null;
        if (crowded) return;
        const touch = (world.viewport.touch === true || world.viewport.visible.width < HINT_NARROW_PX) && this.#hasLine(HINT_FIRST_TOUCH_LINE);
        // 说的时候头顶不挤；之后跟着宠物走到字上就收起（可省）
        this.#say(world, touch ? HINT_FIRST_TOUCH_LINE : HINT_FIRST_LINE, 4200, true);
      }
    }
  }

  /**
   * 这一帧的整体拟态：技能给的优先；否则睡着时慢慢随了脚下台面的颜色，或者摆出 surfaceTint.poses 里的姿态时变成台面色
   */
  #palette(dt: number, can: boolean, snapshot: PageSnapshot, ls: LocomotionSnapshot, pose: string): { paletteOverride: readonly [number, number, number] | null; paletteStrength?: number } {
    this.#sleptSec = this.#sleeping ? this.#sleptSec + dt : 0;
    if (!can) return { paletteOverride: null };
    const own = this.#runner.paletteOverride;
    if (own) return { paletteOverride: own };
    const tint = this.#config.surfaceTint;
    if (!tint || ls.anchorPlatformId === null) return { paletteOverride: null };
    const posed = tint.poses?.[pose] ?? 0;
    const slept = this.#sleeping ? Math.min(1, this.#sleptSec / Math.max(1, tint.sleepSec)) * tint.sleepMax : 0;
    const strength = Math.max(posed, slept);
    if (strength <= 0.01) return { paletteOverride: null };
    const anchor = snapshot.platforms.find((p) => p.id === ls.anchorPlatformId);
    const c = anchor?.surfaceColor;
    if (!c || c[3] < 128) return { paletteOverride: null }; // A 是 0–255
    return { paletteOverride: [c[0], c[1], c[2]], paletteStrength: strength };
  }

  /** 先按场合（stylePose），再按 poseStyle 的概率把通用姿态换成私有姿态（每条决策抽一次） */
  #styled(pose: string, snapshot: PageSnapshot | null = this.#world?.getSnapshot() ?? null, loco: LocomotionSnapshot | null = this.#ls): string {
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

  /** 睡着睡着换了地方（页面滚走了它睡的卡片，落到窗口下沿上）：照新地方重挑睡姿，不把躺着的姿势搬到窄得躺不下的地方 */
  #resettle(snapshot: PageSnapshot, ls: LocomotionSnapshot): void {
    if (ls.stance !== 'grounded' || ls.inTransit || !this.#pose) return;
    const same = this.#bed !== null && this.#bed.id === ls.anchorPlatformId && Math.abs(this.#bed.x - ls.x) < 4;
    if (same) return;
    // 刚睡下时的姿势就是照着这儿挑的
    if (this.#bed !== null) this.#pose.pose = this.#styled('sleep', snapshot, ls);
    this.#bed = { id: ls.anchorPlatformId, x: ls.x };
    // 站着时脚踩在角上就行；睡下（插在卡片后面、蜷在上面）半个身子伸出角外，就是悬在空处。往里挪半步再睡
    const on = snapshot.platforms.find((p) => p.id === ls.anchorPlatformId);
    const half = this.#config.character.heightPx * (this.#world?.viewport.scale ?? 1) * SLEEP_INSIDE;
    if (!on || on.semantic === 'edge' || on.rect.width < half * 3) return;
    const x = Math.min(on.rect.x + on.rect.width - half, Math.max(on.rect.x + half, ls.x));
    if (Math.abs(x - ls.x) > 3) this.#loco.moveToPoint(x);
  }

  #apply(decision: BrainDecision, snapshot: PageSnapshot, loco: LocomotionSnapshot): void {
    const world = this.#world;
    this.#intent = decision.type;
    this.#sleeping = false;
    switch (decision.type) {
      case 'pose':
        this.#pose = { pose: this.#styled(decision.pose, snapshot, loco), expression: decision.expression, remaining: decision.durationSec };
        break;
      case 'navigate':
        this.#pose = null;
        // 大脑闲逛想去的地方：到不了就算了，不从屏幕底边走出画再落回来（那一路都站在看不见的屏幕边上）
        this.#loco.navigateToPlatform(decision.targetPlatformId, { speed: decision.speed, viaOffscreen: decision.viaOffscreen ?? false });
        break;
      case 'wanderPlatform': {
        this.#pose = null;
        const anchor = loco.anchorPlatformId;
        const seg = anchor === null ? undefined : snapshot.platforms.find((p) => p.id === anchor)?.walkableSegments[0];
        if (seg) this.#loco.moveToPoint(seg[0] + (seg[1] - seg[0]) * decision.offsetRatio, { speed: decision.speed });
        break;
      }
      case 'peek':
        if (this.#loco.enterPeek(decision.occluderId)) this.#peekTimer = decision.durationSec;
        break;
      case 'castSkill':
        if (world) this.#runner.cast({ skillId: decision.skillId, targetId: decision.targetPlatformId, origin: 'auto' }, world, snapshot, loco);
        break;
      case 'sleep':
        this.#pose = { pose: this.#styled('sleep', snapshot, loco), expression: 'sleepy', remaining: 0, asleep: true };
        this.#bed = null;
        this.#sleeping = true;
        break;
    }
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
    this.#sleeping = false;
    this.#pose = null;
    if (!this.#loco.exitThroughEdge(edge)) return false;
    this.#intent = 'roam';
    this.#ls = this.#loco.getState();
    return true;
  }

  /** 漫游入场：从对侧边缘进来，接上实时内驱与表情 */
  #roamEnter(h: RoamingSlotHandoff, world: PetWorld): boolean {
    this.#runner.abort();
    this.#sleeping = false;
    const snap = world.getSnapshot();
    if (this.#loco.enterFromEdge) this.#loco.enterFromEdge(h.enterEdge, h.yRatio, h.vxSign, snap, world.getPeers(), world.viewport);
    else this.#loco.spawn(snap, world.getPeers(), world.viewport);
    this.#ls = this.#loco.getState();
    if (h.liveDrives) this.#mind.adoptLiveDrives?.(h.liveDrives);
    this.#pose = h.expression !== undefined ? { pose: 'idle', expression: h.expression, remaining: 1.5 } : null;
    this.#intent = 'roam';
    return true;
  }

  #rest(asleep: boolean): boolean {
    if (asleep) {
      this.#runner.abort();
      this.#intent = 'sleep';
      this.#pose = { pose: this.#styled('sleep'), expression: 'sleepy', remaining: 0, asleep: true };
      this.#bed = null;
      this.#sleeping = true;
      this.#mind.sleep?.();
    } else {
      this.#sleeping = false;
      this.#mind.wake?.(true);
      this.#pose = { pose: this.#styled('stretch'), expression: 'sleepy', remaining: 1.2 };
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
    const left = hit.x - b.width;
    const right = hit.x + hit.width + b.width;
    this.#loco.moveToPoint(left > 0 && (ls.x < hit.x + hit.width / 2 || right > width) ? left : right, { speed: 'run' });
  }

  /** 物理状态优先，其次安全强制姿态，再其次技能协程，最后大脑 / 指令的姿态 */
  #wantedPose(ls: LocomotionSnapshot, forced: { readonly pose: string } | undefined, skillPose: string | null): string {
    if (ls.stance === 'dragged') return 'dragged';
    if (forced) return forced.pose;
    if (skillPose !== null) return skillPose;
    if (ls.stance === 'climbing') return 'climb';
    if (ls.stance === 'airborne') return Math.hypot(ls.vx, ls.vy) > 1200 ? 'thrown' : ls.vy < 0 ? 'jump' : 'fall';
    if (this.#landTimer > 0) return 'land';
    if (ls.peekOccluderId !== null) return 'peek';
    // 睡着时被同伴轻轻挤开一点：接着睡，不闭着眼起来走
    if (this.#sleeping && this.#pose?.asleep && !ls.inTransit) return this.#pose.pose;
    // 速度随宠物大小放大（kit-motion）：按原大比，不然放大到 2 倍的宠物散个步也甩着胳膊跑
    if (Math.abs(ls.vx) > 150 * (this.#world?.viewport.scale ?? 1)) return 'run';
    if (Math.abs(ls.vx) > 5) return 'walk';
    return this.#pose?.pose ?? 'idle';
  }

  #hasLine(key: string): boolean {
    return Object.hasOwn(this.meta.locales?.[this.meta.defaultLocale] ?? {}, key);
  }

  getBubbleAnchor(): { readonly x: number; readonly y: number } | null {
    return this.#puppet ? bubbleAnchor(this.#puppet) : null;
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
