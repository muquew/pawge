import type { BrainDecision, LocomotionSnapshot, PageSnapshot, PetPeerInfo, Rect2D, SkillReadiness } from '@pawge/contracts';
import type { Drives } from './drives.js';
import type { ExploreMemory } from './explore.js';
import type { Personality } from './personality.js';
import type { Stimuli } from './stimuli.js';

type Platform = PageSnapshot['platforms'][number];

/** 意图打分与决策时可读的大脑状态（只读视图） */
export interface IntentContext {
  readonly snapshot: PageSnapshot;
  readonly loco: LocomotionSnapshot;
  readonly peers: ReadonlyArray<PetPeerInfo>;
  readonly localHour: number;
  readonly reducedMotion: boolean;
  readonly availableSkills: ReadonlyArray<SkillReadiness>;
  readonly drives: Readonly<Drives>;
  readonly stimuli: Readonly<Stimuli>;
  readonly personality: Personality;
  /** 作息活力 C(h) */
  readonly schedule: number;
  readonly typing: boolean;
  /** 访客正开着它的菜单、正替它挑地方：只在歇着的几样（kind: 'rest'）里挑，别的念头先不起 */
  readonly choosing?: boolean | undefined;
  readonly wakeProtected: boolean;
  /** 还在气头上（见 IntentDefinition.whenCross） */
  readonly cross?: boolean | undefined;
  /** 正坐着、读着、趴着：是哪个姿势。歇着的念头接着这个姿势来，不为张望一眼就站起来又坐下 */
  readonly seated?: string | null | undefined;
  /** 离上一次站着四下张望过了多久（秒） */
  readonly sinceLook?: number | undefined;
  /** 脚下这儿是访客亲手放它上来的，放下以后还没离开过 */
  readonly placed?: boolean | undefined;
  readonly explore: ExploreMemory;
  readonly random: () => number;
  /** 宠物身体框（脚底中心原点） */
  bodyRect(x: number, y: number): Rect2D;
  /** 按兴趣打分后抽一个想去的平台；刚去过没去成的那几处过几分钟再算进来。anywhere：非离开这儿不可，没去成过的也算 */
  pickInterestingPlatform(opts?: { readonly anywhere?: boolean | undefined }): Platform | null;
  /** 站着的平台（没有则 null） */
  anchor(): Platform | null;
}

/**
 * 可扩展 Utility AI 的意图（蓝图 8.4 第 4 条）。宠物可以在配置里追加自己的意图，
 * 与内置 10 个意图一起打分、享受同样的迟滞与 Softmax 抽样。
 */
export interface IntentDefinition {
  readonly id: string;
  /** 效用分，通常在 [0, 1]；≤ 0 表示此刻不考虑 */
  score(ctx: IntentContext): number;
  /** 产出决策；返回 null 表示虽然得分但此刻做不了（例如没有可去的平台） */
  decide(ctx: IntentContext): BrainDecision | null;
  /** 决策后保持多久再重新评估（秒）；导航类在到达后提前结束 */
  holdSec(ctx: IntentContext): number;
  /**
   * 触发型意图：不参与评估点的抽样，而是每帧检查（醒着、站在地上、没被拎着时）；score > 0 且 decide 给出决策就立刻执行，
   * 打断当前的普通活动。用于对访客举动的即时反应（读完一节、指针停在旁边、切到新页面），score 与 decide 必须很便宜
   */
  readonly instant?: boolean | undefined;
  /**
   * 正在气头上（刚被用力扔过、被连点惹恼）时也做：躲到卡片后面、变成背景色这类。缺省不做：
   * 刚摔完就笑着耍把戏、去找同伴，看着像前一刻的事没发生过
   */
  readonly whenCross?: boolean | undefined;
  /** 起了头就一直做到气消为止（缩成一团、背着身），不到点重来：holdSec 不看，姿势的 durationSec 给长一点 */
  readonly untilCalm?: boolean | undefined;
  /**
   * 这是哪一类活动（见 LifeMindConfig.balance）：大脑按最近一段时间里歇着、走动、表演、社交各占多少来调它的分，
   * 某一类做多了就少做。不填的意图（例如躲开留白区）不参与平衡
   */
  readonly kind?: ActivityKind | undefined;
  /** 开始一次之后至少隔多久才会再选它（秒） */
  readonly cooldownSec?: number | undefined;
}

/** 活动的四类：歇着（坐、看、读、睡）、走动、表演技能、和同伴或访客打招呼 */
export type ActivityKind = 'rest' | 'move' | 'skill' | 'social';

export type BuiltinIntentId =
  | 'evadeAvoidZone' | 'sleep' | 'restSit' | 'patrolPlatform' | 'visitInterestingElement'
  | 'peekOccluder' | 'performSignatureSkill' | 'greetPeer' | 'followPointer' | 'idleObserve';

function overlaps(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

const e = (d: Readonly<Drives>): number => d.energy / 100;

/** 累了闭眼打个盹（秒） */
const NAP_SEC = 60;
/** 坐一回、读一回多久再想别的（秒） */
const SIT_SEC = 24;
const OBSERVE_SEC = 22;
/** 站着张望过，这么久（秒）以内不再站着张望一遍 */
const LOOK_AGAIN_SEC = 30;
/** 坐着、读着、趴着的姿势比这一步多摆一会儿（秒）：坐到有了下一个念头为止，不先站起来愣几秒再坐回去 */
const SEATED_OVERLAP_SEC = 2;

/** 离自身最近的、醒着的同伴（< 260px，蓝图 8.4 第 4 条 P2 社交距离）。睡着的不去打扰：不朝它挥手，也不走过去 */
export function nearPeer(ctx: IntentContext, range = 260): PetPeerInfo | null {
  let best: PetPeerInfo | null = null;
  let bestD = range;
  for (const p of ctx.peers) {
    if (p.stance === 'sleeping') continue;
    const d = Math.hypot(p.x - ctx.loco.x, p.y - ctx.loco.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** 走过去打招呼，停在同伴跟前这么远（以两只并排的间距计）：伸得开手，又不贴着脸 */
const GREET_GAP = 1.4;

/**
 * 走过去跟同伴打招呼，站在它的哪儿（x；anchorRatio 是它在整块台面上的几成，给只认几成的运动层）：靠自己这一边，不从它头顶跳过去、走到老远的那一头。
 * 它那截台面容不下两只并排、中间还空得出一只（便签、徽章那种窄条），或者这一边没地方了，就返回 null，
 * 在原地朝它挥手，不挤上去叠成一团（之后谁要离开都得从另一只身上穿过去）
 */
export function besidePeer(ctx: IntentContext, p: PetPeerInfo): { readonly x: number; readonly anchorRatio: number } | null {
  const plat = ctx.snapshot.platforms.find((q) => q.id === p.anchorPlatformId);
  const seg = plat?.walkableSegments.find(([a, b]) => p.x >= a - 1 && p.x <= b + 1);
  if (!plat || !seg) return null;
  const w = ctx.bodyRect(0, 0).width;
  if (seg[1] - seg[0] < (w + 24) * 3) return null;
  // 已经在同一块台面上的，离得合适就站这儿，不退开几步又转回来
  const near = p.anchorPlatformId === ctx.loco.anchorPlatformId ? Math.max(1, Math.abs(ctx.loco.x - p.x) / (w + 24)) : GREET_GAP;
  const x = p.x + (ctx.loco.x < p.x ? -1 : 1) * (w + 24) * Math.min(near, GREET_GAP);
  return x < seg[0] + w / 2 || x > seg[1] - w / 2 ? null : { x, anchorRatio: (x - plat.rect.x) / Math.max(1, plat.rect.width) };
}

/** 能去跟它打招呼的同伴：醒着、站着、手上没在演 */
function peerToGreet(ctx: IntentContext): PetPeerInfo | null {
  const p = nearPeer(ctx, greetReach(ctx));
  return p !== null && p.stance === 'grounded' && p.performing !== true ? p : null;
}

/** 走过去找同伴的距离：桌面上 420px；窄屏上两只几乎总在 420px 以内，按屏宽的 45% 算 */
export function greetReach(ctx: IntentContext): number {
  return Math.min(420, ctx.snapshot.viewport.width * 0.45);
}

/** 自己一时兴起要演的把戏，得分至少这么高：低于它是说“你点名我还能演，我自己去只会白跑一趟” */
export const HABIT_SCORE = 0.05;

function readySkill(ctx: IntentContext): SkillReadiness | null {
  let best: SkillReadiness | null = null;
  for (const s of ctx.availableSkills) {
    if (!s.ready || s.meta.trigger === 'user' || s.score < HABIT_SCORE) continue;
    const sig = s.meta.signature === true ? 0.25 : 0;
    if (!best || s.score + sig > best.score + (best.meta.signature === true ? 0.25 : 0)) best = s;
  }
  return best;
}

/** 够得上睡觉的困：到了夜里，或者真累了。精神满满的，光是钟点到了不睡：不然几分钟睡着又醒一回 */
const DROWSY_ENERGY = 70;
const DROWSY_SCHEDULE = 0.6;
/** 有多困，0 – 1.1：看作息和体力；刚玩过、刚被惊动过的，兴奋劲没过去就不困 */
export function drowsiness(ctx: Pick<IntentContext, 'schedule' | 'drives' | 'stimuli' | 'wakeProtected'>): number {
  if (ctx.wakeProtected || (ctx.schedule >= DROWSY_SCHEDULE && ctx.drives.energy >= DROWSY_ENERGY)) return 0;
  const night = Math.max(0, (1.0 - ctx.schedule) / 0.62);
  const tired = Math.max(0, (40 - ctx.drives.energy) / 40);
  return Math.min(1.1, night * 0.75 + tired * 0.8) * (1 - Math.min(1, ctx.stimuli.arousal / 60));
}

/** 内置 10 大基础意图。坐着、张望着没有特别要看的（gaze 为 null），眼睛就一直跟着访客的指针；要盯住一处的才写明是哪儿 */
export const BUILTIN_INTENTS: ReadonlyArray<IntentDefinition & { readonly id: BuiltinIntentId }> = [
  {
    id: 'evadeAvoidZone',
    score: (ctx) => {
      const body = ctx.bodyRect(ctx.loco.x, ctx.loco.y);
      // 留白区是叫它自己别来；访客亲手放上去的留下，不放上去几秒就跑
      return ctx.snapshot.avoidZones.some((z) => !(z.reason === 'keepClear' && ctx.placed === true) && overlaps(body, z.rect)) ? 1.2 : 0;
    },
    decide: (ctx) => {
      const target = ctx.pickInterestingPlatform({ anywhere: true });
      return target ? { type: 'navigate', targetPlatformId: target.id, speed: 'run', expression: 'shy', viaOffscreen: true } : null;
    },
    holdSec: () => 8,
  },
  {
    id: 'sleep',
    score: (ctx) => drowsiness(ctx) * (ctx.typing ? 0.5 : 1),
    // 站着、坐着的不一下就睡着：大脑拿“入睡”那条习惯链（打哈欠、趴下、闭眼）来办，见 LifeMind
    decide: () => ({ type: 'sleep' }),
    holdSec: () => 60,
    kind: 'rest',
  },
  {
    id: 'restSit',
    score: (ctx) => 0.12 + (1 - e(ctx.drives)) * 0.45 + (ctx.schedule < 0.8 ? 0.1 : 0),
    decide: (ctx) => {
      const tired = ctx.drives.energy < 50;
      // 刚醒的不闭眼：累了就趴着歇，睁着眼
      const nap = tired && !ctx.wakeProtected && ctx.cross !== true;
      return { type: 'pose', pose: tired ? 'lie' : 'sit', expression: nap ? 'sleepy' : 'neutral', gaze: null, durationSec: (nap ? NAP_SEC : SIT_SEC) + SEATED_OVERLAP_SEC };
    },
    holdSec: (ctx) => (ctx.drives.energy < 50 && !ctx.wakeProtected && ctx.cross !== true ? NAP_SEC : SIT_SEC),
    kind: 'rest',
  },
  {
    id: 'patrolPlatform',
    score: (ctx) => (ctx.anchor() ? 0.12 + ctx.personality.playful * 0.25 + e(ctx.drives) * 0.2 : 0) * ctx.schedule,
    decide: (ctx) => ({ type: 'wanderPlatform', offsetRatio: 0.1 + ctx.random() * 0.8, speed: 'walk' }),
    holdSec: () => 4,
    kind: 'move',
  },
  {
    id: 'visitInterestingElement',
    score: (ctx) => (0.15 + (ctx.drives.curiosity / 100) * 0.45 + ctx.personality.curious * 0.2) * Math.min(1, ctx.schedule) * (ctx.drives.energy < 20 ? 0.3 : 1),
    decide: (ctx) => {
      const target = ctx.pickInterestingPlatform();
      if (!target) return null;
      return { type: 'navigate', targetPlatformId: target.id, speed: 'walk', expression: 'curious' };
    },
    holdSec: () => 20,
    kind: 'move',
  },
  {
    id: 'peekOccluder',
    score: (ctx) => {
      if (ctx.reducedMotion || !ctx.snapshot.occluders.some((o) => !o.alwaysFront)) return 0;
      return 0.05 + ctx.personality.shy * 0.35 + ctx.personality.curious * 0.1 + (ctx.stimuli.annoyance / 100) * 0.3;
    },
    decide: (ctx) => {
      const options = ctx.snapshot.occluders.filter((o) => !o.alwaysFront);
      const occ = options[Math.floor(ctx.random() * options.length)];
      return occ ? { type: 'peek', occluderId: occ.id, durationSec: 8 + ctx.random() * 8 } : null;
    },
    holdSec: () => 14,
    // 躲在后面看是歇着，走过去躲就是走动
    kind: 'move',
    cooldownSec: 60,
  },
  {
    id: 'performSignatureSkill',
    score: (ctx) => {
      const s = readySkill(ctx);
      if (!s || ctx.drives.energy < 25) return 0;
      // 用户打字时压低“喧哗”的技能（蓝图 8.4 交互响应表）
      return (0.2 + ctx.personality.playful * 0.35 + s.score * 0.3) * (ctx.typing ? 0.35 : 1) * Math.min(1, ctx.schedule);
    },
    decide: (ctx) => {
      const s = readySkill(ctx);
      return s ? { type: 'castSkill', skillId: s.meta.id, targetPlatformId: s.bestTargetId } : null;
    },
    holdSec: () => 6,
    kind: 'skill',
  },
  {
    id: 'greetPeer',
    score: (ctx) => (peerToGreet(ctx) ? 0.1 + ctx.personality.social * 0.45 : 0),
    decide: (ctx) => {
      const p = peerToGreet(ctx);
      if (!p) return null;
      // a peer on the bottom edge of the window is waved at from here: that edge is where pets wait for want of a better place
      const onFloor = ctx.snapshot.platforms.some((q) => q.id === p.anchorPlatformId && q.semantic === 'edge');
      const beside = p.anchorPlatformId !== ctx.loco.anchorPlatformId && !onFloor ? besidePeer(ctx, p) : null;
      return p.anchorPlatformId !== null && beside !== null
        ? { type: 'navigate', targetPlatformId: p.anchorPlatformId, speed: 'walk', expression: 'happy', ...beside }
        : { type: 'pose', pose: 'wave', expression: 'happy', gaze: { x: p.x, y: p.y - 40 }, durationSec: 1.8 };
    },
    holdSec: () => 6,
    kind: 'social',
    // 两只一直待在一块（手机屏幕上总是“在旁边”）时不能隔几秒就跑过去挥一次手
    cooldownSec: 300,
  },
  {
    id: 'followPointer',
    score: (ctx) => {
      const ptr = ctx.snapshot.signals.pointer;
      if (!ptr.insideViewport || ptr.speed < 40 || !ctx.anchor()) return 0;
      return (0.1 + ctx.personality.playful * 0.35) * (ctx.typing ? 0.2 : 1) * Math.min(1, ctx.schedule);
    },
    decide: (ctx) => {
      const a = ctx.anchor();
      const seg = a?.walkableSegments[0];
      if (!seg) return null;
      const ratio = (ctx.snapshot.signals.pointer.x - seg[0]) / Math.max(1, seg[1] - seg[0]);
      return { type: 'wanderPlatform', offsetRatio: Math.min(0.95, Math.max(0.05, ratio)), speed: 'walk' };
    },
    holdSec: () => 3,
    kind: 'move',
    // 访客挪鼠标是在用网页，不是在逗它：偶尔跟过去看一眼就够
    cooldownSec: 90,
  },
  {
    id: 'idleObserve',
    score: (ctx) => 0.15 + ctx.personality.studious * 0.2 + (ctx.typing ? 0.25 + ctx.personality.studious * 0.35 : 0),
    decide: (ctx) => {
      const reading = ctx.typing || ctx.random() < ctx.personality.studious * 0.5;
      const seated = ctx.seated != null && ctx.seated !== 'lie' ? ctx.seated : null;
      if (!reading && seated === null && (ctx.sinceLook ?? Infinity) > LOOK_AGAIN_SEC) return { type: 'pose', pose: 'look', expression: 'curious', gaze: null, durationSec: 3 + ctx.random() * 2 };
      // 坐着的坐着看，不为张望一眼站起来；刚张望过的坐下来看，不歪一下头、站直、又歪一下头，像个节拍器
      return { type: 'pose', pose: reading ? 'read' : (seated ?? 'sit'), expression: reading ? 'focused' : 'curious', gaze: null, durationSec: OBSERVE_SEC + SEATED_OVERLAP_SEC };
    },
    // 站着看两眼的看完就算（LifeMind STAND_ABOUT_SEC）；读书的、坐着的到有了下一个念头为止
    holdSec: () => OBSERVE_SEC,
    kind: 'rest',
  },
];

/** The ready skill among `skills` with the highest score at or above `threshold`. */
function bestOf(ctx: IntentContext, skills: ReadonlyArray<string>, threshold: number, answering = false): SkillReadiness | null {
  let best: SkillReadiness | null = null;
  for (const s of ctx.availableSkills) {
    if (!(s.ready || (answering && s.answers === true)) || s.meta.trigger === 'user' || s.score < threshold || !skills.includes(s.meta.id)) continue;
    if (!best || s.score > best.score) best = s;
  }
  return best;
}

export interface SkillIntentOptions {
  readonly id: string;
  /** Skill ids this intent may cast; the best ready one wins. */
  readonly skills: ReadonlyArray<string>;
  /** Skills scoring below this are not considered (default: triggered 0.8, habit 0.05). */
  readonly threshold?: number;
}

/**
 * A reaction: casts a skill the moment its own trigger fires (the skill reports score ≥ threshold only then, e.g.
 * the reader just finished a section). Checked every frame, not at the mind's evaluation ticks.
 */
export function triggeredSkillIntent(o: SkillIntentOptions): IntentDefinition {
  const threshold = o.threshold ?? 0.8;
  return {
    id: o.id,
    instant: true,
    score: (ctx) => (ctx.typing || ctx.drives.energy < 10 || !bestOf(ctx, o.skills, threshold, true) ? 0 : 1),
    decide: (ctx) => {
      const s = bestOf(ctx, o.skills, threshold, true);
      return s ? { type: 'castSkill', skillId: s.meta.id, targetPlatformId: s.bestTargetId } : null;
    },
    holdSec: () => 4,
  };
}

/** A habit: now and then, when the pet is lively and the page is quiet, it does one of these skills on its own. */
/** 习惯性把戏两次起意之间至少隔这么久（技能本身另有自发间隔 SKILL_FREQUENCY_MIN_INTERVAL_SEC，这里只防够不着时原地反复起意） */
export const HABIT_RETRY_SEC = 20;

export function skillHabitIntent(o: SkillIntentOptions & { readonly weight?: number }): IntentDefinition {
  const threshold = o.threshold ?? HABIT_SCORE;
  const weight = o.weight ?? 0.35;
  return {
    id: o.id,
    score: (ctx) => {
      const s = bestOf(ctx, o.skills, threshold);
      if (!s || ctx.drives.energy < 30) return 0;
      return weight * (0.4 + ctx.personality.playful * 0.6) * (0.6 + s.score * 0.4) * (ctx.typing ? 0.2 : 1) * Math.min(1, ctx.schedule);
    },
    decide: (ctx) => {
      const s = bestOf(ctx, o.skills, threshold);
      return s ? { type: 'castSkill', skillId: s.meta.id, targetPlatformId: s.bestTargetId } : null;
    },
    holdSec: () => 6,
    kind: 'skill',
    // 想耍的把戏够不着（目标在爬不上去的地方）时不要每 6 秒再试一次、别的事都不干：隔一阵再想
    cooldownSec: HABIT_RETRY_SEC,
  };
}
