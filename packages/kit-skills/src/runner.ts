/**
 * SkillRunner（蓝图 5.6、5.8、8.5）：以 AbortController 驱动五阶段技能协程，提供 SkillExecutionContext 全部成员；
 * 汇总冷却、SkillFrequency、静默时机、打扰配额与安全裁决为就绪表；道具层与印记池交给 RenderPipeline。
 *
 * 时间只随 step(dt) 前进（宠物被暂停、降帧或隐藏时技能也同步停住），协程里的一切等待都在 step 中结算。
 */
import { bubbleAnchor } from './bubble.js';
import type {
  ContactMarker,
  EffectTier,
  EntityId,
  LocomotionAdapter,
  LocomotionSnapshot,
  PageSnapshot,
  PetSkillMeta,
  PetWorld,
  PuppetAdapter,
  SkillDefinition,
  SkillExecutionContext,
  SkillReadiness,
  SkillRenderLayer,
  WorldDecalSpec,
} from '@pawge/contracts';
import { DecalPool } from './decals.js';
import { responseFor, skillCanTarget, type VerbContext, type VerbRejection } from './materials.js';
import { minAutoIntervalSec, minReactionIntervalSec, quietReason } from './quiet.js';
import { workShows } from './target.js';
import { allowedTierFor, degradedTo, environmentCap, tierRank } from './tier.js';

type Platform = PageSnapshot['platforms'][number];

/** 点播排队（打扰配额被占用时）最长等待 */
export const USER_QUEUE_TIMEOUT_SEC = 10;
/** 躯体不支持某个接触标记时，waitForMarker 以该延时代替（效果仍与动作大致同步） */
export const MARKER_FALLBACK_SEC = 0.25;
/** 中止后协程须在该时长（真实时间）内结算，否则按故障处理 */
export const ABORT_SETTLE_LIMIT_SEC = 2;
/** 失败反馈（摊手 / 歪头）的时长 */
export const SHRUG_SEC = 1.4;
/** 某个技能刚演完（谁要演的都算），访客点播同一个技能要隔开的最短时间（秒）：访客点播不等技能冷却，隔久了像按钮坏了 */
export const USER_AFTER_AUTO_SEC = 1;
/**
 * 访客点播的技能演完后，它自己的技能（包括被访客举动触发的）至少隔开这么久（秒）：刚按完“演示”的指针还停在按钮上，
 * 不该紧接着被当成小虫再演一出；一页演示连着点，也不在两次点播之间插自己的戏
 */
export const AUTO_AFTER_USER_SEC = 12;
/**
 * 刚上场（页面刚打开、宠物刚放出来）这么久（秒）里不自己演技能：访客先看到它落地、东张西望，
 * 不是一打开页面两只就同时折纸飞机、变色
 */
export const FIRST_AUTO_SEC = 8;
/** 适合度到这个数的，是在回应访客刚做的事（kit-brain triggeredSkillIntent 的门槛），不是它自己想耍的把戏 */
export const REACTION_SCORE = 0.8;
/** 自己起了意、没走到就收场的（够不着、没有空白可盖章）：什么也没演，不占间隔，隔这么久（秒）就能再起意 */
export const AUTO_RETRY_SEC = 3;
/** 刚自己耍完一出，回应访客也隔这么久（秒，从那一出演完算起：把戏有长有短），不一出接一出 */
export const REACTION_AFTER_AUTO_SEC = 12;

export type SkillLifecycle = 'start' | 'complete' | 'aborted';

export interface SkillRunnerOptions {
  readonly skills: ReadonlyArray<SkillDefinition>;
  readonly locomotion: LocomotionAdapter;
  /** 当前躯体（换皮后会变） */
  readonly puppet: () => PuppetAdapter;
  /** face：演到最后脸上是什么表情（没摆过表情的是 undefined） */
  readonly onLifecycle?: ((skillId: string, stage: SkillLifecycle, face?: string) => void) | undefined;
  /**
   * 宠物词典里是否有某个键。有 `line.skill.*`（蓝图 2.5.3 的角色化台词）时优先说它，否则说引擎的 `kit.skill.*` 通用文案。
   * 缺省视为没有。
   */
  readonly hasLine?: ((key: string) => boolean) | undefined;
  /** 这会儿脸上是什么表情（SkillExecutionContext.mood） */
  readonly mood?: (() => string) | undefined;
  /** 真实时钟（毫秒），用于判定中止后是否按时结算；默认 performance.now */
  readonly now?: (() => number) | undefined;
  /** 刚上场多少秒里不自己演技能；默认 FIRST_AUTO_SEC */
  readonly firstAutoSec?: number | undefined;
}

interface Waiter {
  at: number;
  readonly resolve: () => void;
}
interface ArrivalWaiter {
  deadline: number;
  readonly resolve: (ok: boolean) => void;
  /** 登记之后已经过了一步：从这一步起拿到的运动快照才含有协程登记前刚下的移动指令 */
  armed: boolean;
}
interface MarkerWaiter {
  readonly marker: ContactMarker;
  deadline: number;
  /** 躯体不支持该标记时的替代到时 */
  fallbackAt: number | null;
  readonly resolve: (ok: boolean) => void;
  readonly off: () => void;
}

interface Run {
  readonly def: SkillDefinition;
  readonly controller: AbortController;
  readonly origin: 'auto' | 'user';
  readonly targetId: EntityId | null;
  readonly tier: EffectTier;
  /** 起手之前的间隔记录：没演成时还回去 */
  readonly before: { readonly auto: number; readonly reaction: number; readonly event: number };
  stage: string;
  /** 技能自己说过“正走过去”、还没进到下一步 */
  approaching: boolean;
  readonly layers: Set<SkillRenderLayer>;
  readonly decals: WorldDecalSpec[];
  pose: { readonly pose: string; readonly expression: string | undefined } | null;
  palette: readonly [number, number, number] | null;
  readonly waiters: Waiter[];
  readonly arrivals: ArrivalWaiter[];
  readonly markers: MarkerWaiter[];
  /** 协程 Promise 已结算 */
  settled: boolean;
  /** 效果已复原、生命周期已上报（中止时当帧完成，不等协程退栈） */
  tornDown: boolean;
  /** 中止时刻（真实时钟） */
  abortedAt: number | null;
  readonly world: PetWorld;
  /** 该开演了、人却还在画面外：先等它回来（秒），看得见了再从这儿接着演。null 表示没在等；seen：开演后已经露过面 */
  waiting: number | null;
  seen: boolean;
  /** 在等的是落地（该开演了、人还在半空、墙上，或躲在卡片后面）：一站稳就开演，不接着走 */
  landing: boolean;
}

/** 要指着目标演的，画在那儿看得见；就地演的（变色）演在自己身上，不问 */
function shownOn(def: SkillDefinition, p: Platform, snapshot: PageSnapshot): boolean {
  return def.meta.userTargeting !== true || workShows(def.verbs, p, snapshot);
}

/** 蹲在卡片后面，只有上沿以上的那截看得见（MotionLocomotionOptions.peekOver），或者正往那儿跳：落了地就藏进去了 */
function tuckedAway(loco: LocomotionSnapshot): boolean {
  return loco.peekOccluderId !== null && ((loco.bodyClip ?? null) !== null || loco.stance === 'airborne');
}

interface Pending {
  readonly def: SkillDefinition;
  readonly targetId: EntityId | null;
  readonly since: number;
}

export interface CastRequest {
  readonly skillId?: string | undefined;
  readonly targetId?: EntityId | null | undefined;
  readonly origin: 'auto' | 'user';
}

export type CastOutcome = 'started' | 'queued' | 'rejected';

export class SkillRunner {
  readonly #skills: ReadonlyArray<SkillDefinition>;
  readonly #loco: LocomotionAdapter;
  readonly #puppet: () => PuppetAdapter;
  readonly #onLifecycle: SkillRunnerOptions['onLifecycle'];
  readonly #now: () => number;
  readonly #decals = new DecalPool();
  #t = 0;
  #run: Run | null = null;
  /** 上一个协程（已中止、尚未结算）：新协程等它结算后再开始，绝不并行 */
  #draining: Run | null = null;
  #pending: Pending | null = null;
  readonly #lastUse = new Map<string, number>();
  #lastAuto = Number.NEGATIVE_INFINITY;
  /** 上一次自己演的那一出收场的时刻 */
  #lastAutoEnd = Number.NEGATIVE_INFINITY;
  /** 上一次回应访客的时刻 */
  #lastReaction = Number.NEGATIVE_INFINITY;
  /** 上一次答访客做的一件事（SkillDefinition.answersEvent） */
  #lastEvent = Number.NEGATIVE_INFINITY;
  /** 上一次自己起意却没演成的时刻 */
  #lastMiss = Number.NEGATIVE_INFINITY;
  readonly #firstAutoSec: number;
  /** 上一次访客点播的技能结束的时刻 */
  #lastUserEnd = Number.NEGATIVE_INFINITY;
  #shrugUntil = 0;
  #fault: unknown = null;
  #disposed = false;
  readonly #hasLine: (key: string) => boolean;
  readonly #mood: (() => string) | undefined;

  constructor(opts: SkillRunnerOptions) {
    this.#skills = opts.skills;
    this.#loco = opts.locomotion;
    this.#puppet = opts.puppet;
    this.#onLifecycle = opts.onLifecycle;
    this.#hasLine = opts.hasLine ?? (() => false);
    this.#mood = opts.mood;
    this.#now = opts.now ?? (() => performance.now());
    this.#firstAutoSec = opts.firstAutoSec ?? FIRST_AUTO_SEC;
  }

  get skills(): ReadonlyArray<SkillDefinition> {
    return this.#skills;
  }

  get metas(): ReadonlyArray<PetSkillMeta> {
    return this.#skills.map((s) => s.meta);
  }

  /** 点了、还没轮到开演的 */
  get queued(): boolean {
    return this.#pending !== null;
  }

  /** 当前协程（供 inspect 与姿态覆盖） */
  /** waiting：该开演了、人还在画面外，等它自己回来 */
  get active(): { readonly id: string; readonly stage: string; readonly origin: 'auto' | 'user'; readonly tier: EffectTier; readonly waiting: boolean } | null {
    const r = this.#run;
    return r ? { id: r.def.meta.id, stage: r.stage, origin: r.origin, tier: r.tier, waiting: r.waiting !== null } : null;
  }

  /** 协程设置的姿态 / 表情覆盖；失败反馈期间为摊手 */
  get poseOverride(): { readonly pose: string; readonly expression: string | undefined } | null {
    if (this.#run?.pose) return this.#run.pose;
    if (this.#t < this.#shrugUntil) return { pose: 'shrug', expression: 'sad' };
    return null;
  }

  get paletteOverride(): readonly [number, number, number] | null {
    return this.#run?.palette ?? null;
  }

  get props(): ReadonlyArray<SkillRenderLayer> {
    return this.#run ? [...this.#run.layers] : [];
  }

  get decals(): ReturnType<DecalPool['view']> {
    return this.#decals.view();
  }

  hitTestProp(x: number, y: number): boolean {
    for (const l of this.props) if (l.hitTestProp?.(x, y) === true) return true;
    return false;
  }

  /** 协程内抛出的非中止异常：宠物在下一次 update 中重新抛出，交给内核的槽位熔断器 */
  takeFault(): unknown {
    const f = this.#fault;
    this.#fault = null;
    return f;
  }

  // —— 就绪表与菜单 ——

  /** stepsOff：这个技能动手前自己会从目标上走下来（SkillDefinition.leavesTarget），脚下那块也能点 */
  #verbCtx(world: PetWorld, loco: LocomotionSnapshot, stepsOff = false): VerbContext {
    const ids = new Set<EntityId>();
    if (loco.anchorPlatformId !== null && !stepsOff) ids.add(loco.anchorPlatformId);
    return { viewportArea: world.viewport.width * world.viewport.height, anchoredIds: ids };
  }

  #cooldownLeft(def: SkillDefinition, origin: 'auto' | 'user' = 'auto'): number {
    const last = this.#lastUse.get(def.meta.id);
    if (last === undefined) return 0;
    // 访客点播不等技能的冷却（冷却是给它自己演的节奏用的）：只和上一次隔开一小会儿，不接着连演。
    // 不然访客点过一次的技能，半分钟内再点只回一句看不见的“忙着”
    const own = def.meta.cooldownSec ?? 0;
    const cd = origin === 'user' ? Math.min(USER_AFTER_AUTO_SEC, own) : own;
    return Math.max(0, cd - (this.#t - last));
  }

  /** 技能的最佳目标（经材质反应表过滤）；不需要目标的技能可返回 null 目标 */
  #bestTarget(def: SkillDefinition, snapshot: PageSnapshot, loco: LocomotionSnapshot, vctx: VerbContext): { targetId: EntityId | null; score: number } {
    let r: { readonly targetId: EntityId | null; readonly score: number };
    try {
      r = def.scoreSuitability(snapshot, loco);
    } catch (err) {
      this.#fault ??= err;
      return { targetId: null, score: 0 };
    }
    const score = Number.isFinite(r.score) ? Math.max(0, Math.min(1, r.score)) : 0;
    if (r.targetId === null) return { targetId: null, score };
    const p = snapshot.platforms.find((q) => q.id === r.targetId);
    if (!p || skillCanTarget(def.verbs, p, vctx) !== true) return { targetId: null, score: 0 };
    return { targetId: r.targetId, score };
  }

  #envTier(def: SkillDefinition, world: PetWorld): EffectTier {
    return environmentCap({ maxTier: def.meta.maxTier, policy: world.domSandbox.policy, reducedMotion: world.viewport.reducedMotion, safety: world.safety });
  }

  /** 供大脑的就绪表（5.8 第一部分第 4 条）：只列自主可用的技能 */
  readiness(world: PetWorld, snapshot: PageSnapshot, loco: LocomotionSnapshot): SkillReadiness[] {
    const vctx = this.#verbCtx(world, loco);
    const freq = world.prefs.skillFrequency;
    // “关”的间隔是无穷大，从没演过也是负无穷：两个无穷大一比就放行了头一次，所以单独问
    const open = freq !== 'off' && this.#t >= this.#firstAutoSec && this.#t - this.#lastUserEnd >= AUTO_AFTER_USER_SEC && this.#t - this.#lastMiss >= AUTO_RETRY_SEC;
    const habitOk = this.#t - this.#lastAuto >= minAutoIntervalSec(freq);
    const reactionOk = (def: SkillDefinition): boolean =>
      this.#t - Math.max(this.#lastAuto, this.#lastAutoEnd) >= Math.min(REACTION_AFTER_AUTO_SEC, minAutoIntervalSec(freq)) && this.#t - (def.answersEvent === true ? this.#lastEvent : this.#lastReaction) >= minReactionIntervalSec(freq);
    const out: SkillReadiness[] = [];
    for (const def of this.#skills) {
      if (def.meta.trigger === 'user') continue;
      const best = this.#bestTarget(def, snapshot, loco, vctx);
      const needsDom = tierRank(this.#envTier(def, world)) > tierRank('overlay');
      const able =
        !this.#disposed &&
        this.#run === null &&
        this.#draining === null &&
        this.#pending === null &&
        open &&
        world.safety.allowSkills &&
        loco.stance !== 'dragged' &&
        this.#cooldownLeft(def) === 0 &&
        best.score > 0 &&
        quietReason(snapshot, world.safety, best.targetId) === null &&
        (!needsDom || world.domSandbox.sessionAvailable('auto'));
      out.push({ meta: def.meta, ready: able && habitOk, bestTargetId: best.targetId, score: best.score, answers: able && best.score >= REACTION_SCORE && reactionOk(def) });
    }
    return out;
  }

  /** 技能盘实时状态（5.8 第二部分第 1 条） */
  states(world: PetWorld): Array<{ id: string; ready: boolean; cooldownRemainingSec: number; degradedTo: EffectTier | 'pose' | null; disabledReasonKey: string | null }> {
    return this.#skills.map((def) => {
      const cd = this.#cooldownLeft(def);
      let reason: string | null = null;
      if (!world.safety.allowSkills) reason = 'kit.skill.blocked';
      else if (cd > 0) reason = 'kit.skill.cooldown';
      return {
        id: def.meta.id,
        ready: reason === null,
        cooldownRemainingSec: cd,
        degradedTo: degradedTo({ maxTier: def.meta.maxTier, policy: world.domSandbox.policy, reducedMotion: world.viewport.reducedMotion, safety: world.safety }),
        disabledReasonKey: reason,
      };
    });
  }

  /** 选目标模式候选（5.8 第二部分第 2 条）：材质反应表过滤之后再交给技能自己的 canTarget */
  candidates(skillId: string, world: PetWorld, snapshot: PageSnapshot, loco: LocomotionSnapshot): Array<{ id: EntityId; ok: true | { reasonKey: string } }> {
    const def = this.#skills.find((s) => s.meta.id === skillId);
    if (!def) return [];
    const vctx = this.#verbCtx(world, loco, def.leavesTarget === true);
    const { domSandbox } = world;
    const linesOf = domSandbox.textLines ? (id: EntityId) => domSandbox.textLines?.(id) ?? [] : undefined;
    return snapshot.platforms.map((p) => {
      const byMaterial: true | VerbRejection = skillCanTarget(def.verbs, p, vctx);
      if (byMaterial !== true) return { id: p.id, ok: { reasonKey: byMaterial } };
      if (!shownOn(def, p, snapshot)) return { id: p.id, ok: { reasonKey: 'kit.target.unavailable' } };
      let own: true | { readonly reasonKey: string };
      try {
        own = def.canTarget?.(p.id, snapshot, loco, linesOf) ?? true;
      } catch (err) {
        this.#fault ??= err;
        own = { reasonKey: 'kit.target.unavailable' };
      }
      return { id: p.id, ok: own === true ? true : { reasonKey: own.reasonKey } };
    });
  }

  // —— 施放 ——

  /**
   * 发起施放。自主施放须已在就绪表中（大脑只能从 ready 的技能里选）；用户点播不受频率与静默时机限制，
   * 技能冷却只隔开 USER_AFTER_AUTO_SEC（排队演），仍受安全裁决与配额约束（配额被占时排队，并在气泡里提示“稍等”）。
   */
  cast(req: CastRequest, world: PetWorld, snapshot: PageSnapshot, loco: LocomotionSnapshot): CastOutcome {
    if (this.#disposed) return 'rejected';
    const def = req.skillId === undefined ? this.#skills.find((s) => s.meta.signature === true) : this.#skills.find((s) => s.meta.id === req.skillId);
    if (!def) return 'rejected';
    if (req.origin === 'user' && def.meta.trigger === 'auto') return 'rejected';
    if (req.origin === 'auto' && def.meta.trigger === 'user') return 'rejected';
    const vctx = this.#verbCtx(world, loco);
    if (req.origin === 'auto') {
      const r = this.readiness(world, snapshot, loco).find((x) => x.meta.id === def.meta.id);
      if (!r || (!r.ready && r.answers !== true)) return 'rejected';
      const target = req.targetId !== undefined && req.targetId !== null && this.#checkTarget(def, req.targetId, snapshot, vctx) === true ? req.targetId : r.bestTargetId;
      this.#begin(def, target, 'auto', world, snapshot, r.answers === true);
      return 'started';
    }
    // 刚演过：访客只等这一小会儿（USER_AFTER_AUTO_SEC），排上队演，不回一句“忙着”
    const shortGap = this.#cooldownLeft(def, 'user') > 0;
    if (!world.safety.allowSkills || loco.stance === 'dragged') {
      this.#shrug(world, 'kit.skill.blocked');
      return 'rejected';
    }
    let target: EntityId | null;
    if (req.targetId !== undefined && req.targetId !== null) {
      const ok = this.#checkTarget(def, req.targetId, snapshot, this.#verbCtx(world, loco, def.leavesTarget === true));
      if (ok !== true) {
        // 技能自己说得出为什么不行的（宠物词典里有这句）：就说这句，不笼统地说“这里没有”
        this.#shrug(world, ok !== null && this.#hasLine(ok) ? ok : 'kit.skill.noTarget', def);
        return 'rejected';
      }
      target = req.targetId;
    } else {
      const best = this.#bestTarget(def, snapshot, loco, vctx);
      if (best.score <= 0) {
        this.#shrug(world, 'kit.skill.noTarget', def);
        return 'rejected';
      }
      target = best.targetId;
    }
    // 点播优先：让出自己正在进行的技能。让出的正好是同一个技能时，那次不算“刚演过”：访客看到的是半截，接着就演他点的
    const yielded = this.#run;
    const before = this.#lastUse.get(def.meta.id);
    if (yielded) this.abort();
    if (yielded?.def === def && !shortGap) {
      if (before === undefined) this.#lastUse.delete(def.meta.id);
      else this.#lastUse.set(def.meta.id, before);
    }
    const needsDom = tierRank(this.#envTier(def, world)) > tierRank('overlay');
    if (shortGap || this.#draining !== null || (needsDom && !world.domSandbox.sessionAvailable('user'))) {
      this.#pending = { def, targetId: target, since: this.#t };
      this.#say(world, 'kit.skill.wait', 1500);
      return 'queued';
    }
    this.#begin(def, target, 'user', world, snapshot);
    return 'started';
  }

  /** true：能对它演；不行的，技能自己说得出原因就是那句的键，说不出就是 null */
  #checkTarget(def: SkillDefinition, id: EntityId, snapshot: PageSnapshot, vctx: VerbContext): true | string | null {
    const p = snapshot.platforms.find((q) => q.id === id);
    if (!p || skillCanTarget(def.verbs, p, vctx) !== true || !shownOn(def, p, snapshot)) return null;
    try {
      const own = def.canTarget?.(id, snapshot) ?? true;
      return own === true ? true : own.reasonKey;
    } catch (err) {
      this.#fault ??= err;
      return null;
    }
  }

  #begin(def: SkillDefinition, targetId: EntityId | null, origin: 'auto' | 'user', world: PetWorld, snapshot: PageSnapshot, reaction = false): void {
    const platform: Platform | null = targetId === null ? null : snapshot.platforms.find((p) => p.id === targetId) ?? null;
    const tier = allowedTierFor({ maxTier: def.meta.maxTier, policy: world.domSandbox.policy, reducedMotion: world.viewport.reducedMotion, safety: world.safety, verbs: def.verbs, platform });
    const controller = new AbortController();
    const run: Run = {
      def, controller, origin, targetId, tier, before: { auto: this.#lastAuto, reaction: this.#lastReaction, event: this.#lastEvent }, stage: 'approach', approaching: false,
      layers: new Set(), decals: [], pose: null, palette: null,
      waiters: [], arrivals: [], markers: [], settled: false, tornDown: false, abortedAt: null, world, waiting: null, seen: false, landing: false,
    };
    this.#run = run;
    if (origin === 'auto') this.#lastAuto = this.#t;
    if (reaction) this.#lastReaction = this.#t;
    if (reaction && def.answersEvent === true) this.#lastEvent = this.#t;
    controller.signal.addEventListener('abort', () => this.#settleWaiters(run), { once: true });
    const ctx = this.#context(run, world, platform);
    // 技能名气泡（访客在菜单里打开了才有）只在它自己起手时顶一下，告诉访客它在干什么。访客点的，点的人知道是什么（页面上也报了），
    // 再顶个技能名就像调试标签，紧接着还有技能自己的台词
    if (world.prefs.skillNameBubble && origin === 'auto') this.#show(world, def.meta.nameKey, 1600, undefined, true);
    if (run.origin === 'user') this.#loco.holdGround?.();
    this.#onLifecycle?.(def.meta.id, 'start');
    // 走到半路被点了名：先前要去的地方不去了。技能要走过去的，自己会说去哪儿
    this.#stopWalking();
    let execution: Promise<void>;
    try {
      execution = Promise.resolve(def.execute(ctx));
    } catch (err) {
      execution = Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
    void execution.then(
      () => this.#finish(run, null),
      (err: unknown) => this.#finish(run, err),
    );
  }

  #context(run: Run, world: PetWorld, platform: Platform | null): SkillExecutionContext {
    const signal = run.controller.signal;
    const puppet = this.#puppet();
    return {
      signal,
      world,
      locomotion: this.#loco,
      puppet,
      targetPlatformId: run.targetId,
      origin: run.origin,
      mood: this.#mood?.(),
      response: platform ? responseFor(platform) : null,
      allowedTier: run.tier,
      setStage: (stage) => {
        if (signal.aborted) return;
        const starting = run.stage === 'approach' && stage !== 'approach';
        run.stage = stage;
        run.approaching = stage === 'approach';
        const at = this.#loco.getState();
        if (stage !== 'approach' && !run.seen && at.offscreenDurationSec > 0) run.waiting ??= 0;
        else if (starting) {
          // 开演了，人还在路上（走过去的时间用完了，或者被点名时正往别处去）：走着的就地站住；半空、墙上的等落了地；
          // 躲在卡片后面的先出来：不然只看得见半个头在演，或者摆着架势滑上来
          this.#stopWalking();
          const hiding = tuckedAway(at);
          if (hiding) this.#loco.exitPeek();
          // 上一出倒挂在那儿不动的：先爬回去
          if (at.stance === 'climbing' && !at.inTransit) this.#loco.abortTransit();
          if (hiding || at.stance === 'airborne' || at.stance === 'climbing') {
            run.waiting ??= 0;
            run.landing = true;
          }
        }
      },
      setPoseAndExpr: (pose, expression) => {
        if (!signal.aborted) run.pose = { pose, expression };
      },
      setPaletteOverride: (rgb) => {
        if (!signal.aborted) run.palette = rgb;
      },
      registerRenderLayer: (layer) => {
        if (signal.aborted) return () => undefined;
        run.layers.add(layer);
        return () => run.layers.delete(layer);
      },
      spawnDecal: (spec) => {
        if (signal.aborted) return () => undefined;
        run.decals.push(spec);
        return this.#decals.add(spec);
      },
      waitSeconds: (sec) => {
        if (signal.aborted) return Promise.resolve();
        return new Promise<void>((resolve) => run.waiters.push({ at: this.#t + Math.max(0, sec), resolve }));
      },
      waitUntilArrived: (timeoutSec) => {
        if (signal.aborted) return Promise.resolve(false);
        return new Promise<boolean>((resolve) => run.arrivals.push({ deadline: this.#t + Math.max(0, timeoutSec), resolve, armed: false }));
      },
      waitForMarker: (marker, timeoutSec) => {
        if (signal.aborted) return Promise.resolve(false);
        return new Promise<boolean>((resolve) => {
          const supported = puppet.capabilities.markers.includes(marker) && typeof puppet.onMarker === 'function';
          let w: MarkerWaiter | null = null;
          const off = supported
            ? (puppet.onMarker?.((m) => {
                if (m !== marker || !w) return;
                this.#dropMarker(run, w);
                resolve(true);
              }) ?? (() => undefined))
            : () => undefined;
          w = { marker, deadline: this.#t + Math.max(0, timeoutSec), fallbackAt: supported ? null : this.#t + Math.min(MARKER_FALLBACK_SEC, timeoutSec), resolve, off };
          run.markers.push(w);
        });
      },
    };
  }

  #dropMarker(run: Run, w: MarkerWaiter): void {
    const i = run.markers.indexOf(w);
    if (i >= 0) run.markers.splice(i, 1);
    w.off();
  }

  #settleWaiters(run: Run): void {
    for (const w of run.waiters.splice(0)) w.resolve();
    for (const a of run.arrivals.splice(0)) a.resolve(false);
    for (const m of run.markers.splice(0)) {
      m.off();
      m.resolve(false);
    }
  }

  /** 复原效果并上报生命周期：幂等；中止时当帧执行，不等协程退栈（5.6：让位即刻、零残留） */
  #teardown(run: Run, stage: Exclude<SkillLifecycle, 'start'>): void {
    if (run.tornDown) return;
    run.tornDown = true;
    const face = run.pose?.expression ?? undefined;
    this.#settleWaiters(run);
    run.layers.clear();
    run.pose = null;
    run.palette = null;
    this.#decals.release(run.decals);
    // 技能忘了关会话或释放租约时兜底回滚（只影响本槽位）
    try {
      run.world.domSandbox.rollbackMine(stage === 'aborted' ? 'skill-aborted' : 'completed');
    } catch {
      // 世界已过期（宠物已卸载）
    }
    this.#lastUse.set(run.def.meta.id, this.#t);
    if (run.origin === 'auto' && run.approaching) {
      this.#lastAuto = run.before.auto;
      this.#lastReaction = run.before.reaction;
      this.#lastEvent = run.before.event;
      this.#lastMiss = this.#t;
    } else if (run.origin === 'auto') this.#lastAutoEnd = this.#t;
    this.#onLifecycle?.(run.def.meta.id, stage, face);
  }

  #finish(run: Run, err: unknown): void {
    if (run.settled) return;
    run.settled = true;
    if (run.origin === 'user') {
      this.#lastUserEnd = this.#t;
      this.#loco.endOverContent?.();
    }
    const aborted = run.controller.signal.aborted;
    if (!aborted) run.controller.abort();
    // 停在“走过去”这一步就收场的（到不了目标、目标没了）：什么也没演，不能报“演完了”
    this.#teardown(run, aborted || err !== null || run.approaching ? 'aborted' : 'complete');
    // 访客点了名却没演成：吭一声，不能一声不响地走开
    if (run.origin === 'user' && !aborted && err === null && run.approaching) this.#shrug(run.world, 'kit.skill.outOfReach', run.def);
    if (this.#run === run) this.#run = null;
    if (this.#draining === run) this.#draining = null;
    if (err !== null && !aborted && !this.#disposed) this.#fault ??= err;
  }

  /** 走着的就地停下：不然接下来摆什么姿势，脚下都还在平移。半空、爬墙的先走完那一下 */
  #stopWalking(): void {
    const at = this.#loco.getState();
    if (at.stance === 'grounded' && at.inTransit && (at.roam ?? null) === null) this.#loco.abortTransit();
  }

  /** 中止当前协程（用户拎起、安全裁决、点播让位、卸载）：效果当帧复原；协程退栈前不开始新协程 */
  abort(): void {
    const run = this.#run;
    if (!run) return;
    this.#run = null;
    // 技能让它走的那几步、飞的那一程也到此为止
    this.#stopWalking();
    this.#loco.endGlide?.();
    if (!run.settled) {
      this.#draining = run;
      // 看门狗从“协程拿到结算机会”起计时：中止信号要经微任务才能传到 await 处。
      // 同步驱动的模拟（测试里一口气推进数百秒）期间微任务不会运行，不能把这段真实时间算作技能拖延。
      run.abortedAt = null;
      queueMicrotask(() => {
        if (!run.settled) run.abortedAt = this.#now();
      });
    }
    run.controller.abort();
    this.#teardown(run, 'aborted');
  }

  /** 推进技能时间：结算到期的等待，按安全裁决与拎起中止协程，处理点播队列 */
  step(dt: number, world: PetWorld, snapshot: PageSnapshot, loco: LocomotionSnapshot): void {
    if (this.#disposed) return;
    this.#t += dt;
    this.#decals.step(dt);
    const run = this.#run;
    if (run) {
      if (!world.safety.allowSkills || loco.stance === 'dragged') this.abort();
      else if (this.#comingBack(run, dt, loco)) {
        if ((run.waiting ?? 0) > USER_QUEUE_TIMEOUT_SEC) {
          this.abort();
          if (run.origin === 'user') this.#shrug(world, 'kit.skill.outOfReach', run.def);
        }
      } else {
        for (let i = run.waiters.length - 1; i >= 0; i--) {
          const w = run.waiters[i];
          if (w && w.at <= this.#t) {
            run.waiters.splice(i, 1);
            w.resolve();
          }
        }
        // 到达 = 不在途且双脚落地（攀爬、腾空都还在路上）。loco 是上一帧运动步进后的快照：协程在两帧之间（微任务里）
        // 刚下的移动指令（moveToPoint、glideTo……）还没进这张快照，拿它判会当场“到达”。所以登记后的第一步只上膛，
        // 从下一步起才判
        const arrived = !loco.inTransit && loco.stance === 'grounded';
        for (let i = run.arrivals.length - 1; i >= 0; i--) {
          const a = run.arrivals[i];
          if (!a) continue;
          const ok = a.armed && arrived;
          a.armed = true;
          if (ok || a.deadline <= this.#t) {
            run.arrivals.splice(i, 1);
            a.resolve(ok);
          }
        }
        for (const m of [...run.markers]) {
          if (m.fallbackAt !== null && m.fallbackAt <= this.#t) {
            this.#dropMarker(run, m);
            m.resolve(true);
          } else if (m.deadline <= this.#t) {
            this.#dropMarker(run, m);
            m.resolve(false);
          }
        }
      }
    }
    const drain = this.#draining;
    if (drain && drain.abortedAt !== null && this.#now() - drain.abortedAt > ABORT_SETTLE_LIMIT_SEC * 1000) {
      // 技能无视中止信号：按故障处理（交给槽位熔断器），并腾出位置
      this.#fault ??= new Error(`skill ${drain.def.meta.id} did not settle within ${String(ABORT_SETTLE_LIMIT_SEC)}s after abort`);
      this.#finish(drain, null);
    }
    const pending = this.#pending;
    if (pending && this.#run === null && this.#draining === null) {
      const needsDom = tierRank(this.#envTier(pending.def, world)) > tierRank('overlay');
      if (!world.safety.allowSkills || this.#t - pending.since > USER_QUEUE_TIMEOUT_SEC) {
        this.#pending = null;
        this.#shrug(world, 'kit.skill.blocked');
      } else if (this.#cooldownLeft(pending.def, 'user') <= 0 && (!needsDom || world.domSandbox.sessionAvailable('user'))) {
        this.#pending = null;
        this.#begin(pending.def, pending.targetId, 'user', world, snapshot);
      }
    }
  }

  /** 该开演了、人还在画面外（或半空、墙上）：把演出停在这一刻，等它回到画面里站稳了再接着往下演 */
  #comingBack(run: Run, dt: number, loco: LocomotionSnapshot): boolean {
    if (run.waiting === null) {
      if (run.stage !== 'approach' && loco.offscreenDurationSec === 0) run.seen = true;
      return false;
    }
    if (loco.offscreenDurationSec === 0 && loco.stance === 'grounded' && !tuckedAway(loco) && (run.landing || !loco.inTransit)) {
      if (run.landing) this.#stopWalking();
      run.landing = false;
      run.waiting = null;
      run.seen = true;
      return false;
    }
    run.waiting += dt;
    for (const w of run.waiters) w.at += dt;
    for (const a of run.arrivals) a.deadline += dt;
    for (const m of run.markers) {
      m.deadline += dt;
      if (m.fallbackAt !== null) m.fallbackAt += dt;
    }
    return true;
  }

  #shrug(world: PetWorld, key: string, def?: SkillDefinition): void {
    this.#shrugUntil = this.#t + SHRUG_SEC;
    // 走到这儿的都是访客点的（点了地方、点了把戏）：这句是给他的回话，头顶不方便就换到旁边、脚下说，不能不说
    this.#say(world, key, 1800, def, true);
  }

  /** 用户打断了正在进行的技能（拎起、点别的）：说一句“还没弄完呢” */
  sayInterrupted(world: PetWorld): void {
    this.#say(world, 'kit.skill.interrupted', 1600);
  }

  /**
   * 引擎通用文案键 `kit.skill.x` → 宠物有 `line.skill.x` 时换成宠物自己的台词；
   * `{verb}` 参数取宠物词典的 `verb.<技能 id>`，没有就取 `verb.<动词>`；两个都没有时说引擎的通用句子，不把占位符或英文动词 id 露给访客。
   */
  #say(world: PetWorld, kitKey: string, durationMs: number, def?: SkillDefinition, answer = false): void {
    const own = kitKey.startsWith('kit.skill.') ? `line.skill.${kitKey.slice('kit.skill.'.length)}` : null;
    const verb = def ? [`verb.${def.meta.id}`, `verb.${def.verbs[0]}`].find((k) => this.#hasLine(k)) : undefined;
    // only the line that names what it was to do needs the verb
    const key = own !== null && this.#hasLine(own) && (kitKey !== 'kit.skill.noTarget' || def === undefined || verb !== undefined) ? own : kitKey;
    this.#show(world, key, durationMs, verb === undefined ? undefined : { verb: world.i18n.t(verb) }, false, answer);
  }

  /** answer：访客等着听的回话，不能像闲话那样压着字就不说了 */
  #show(world: PetWorld, key: string, durationMs: number, params?: Readonly<Record<string, string>>, asked = false, answer = false): void {
    let a: ReturnType<typeof bubbleAnchor>;
    try {
      a = bubbleAnchor(this.#puppet());
    } catch {
      a = null; // 躯体尚未挂载或已卸载
    }
    if (!a) return;
    world.bubble.show(a.x, a.y, { key, durationMs, params, optional: !answer, asked: asked || answer });
  }

  /** 清空印记池（如访客关闭特效） */
  clearDecals(): void {
    this.#decals.clear();
  }

  dispose(): void {
    this.#pending = null;
    this.abort();
    this.#disposed = true;
    this.#decals.clear();
  }
}
