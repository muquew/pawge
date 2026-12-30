import { STILL_POSES } from '@pawge/vocab';
import type { SimFrame } from './page-sim.js';

/** 一处说不通的举动：哪一秒开始、犯了哪条、当时什么样 */
export interface BehaviourFault {
  readonly t: number;
  readonly rule: 'sleeper-moved' | 'eyes-shut-moving' | 'sliding' | 'calm-in-mid-air' | 'performing-unseen' | 'teleported' | 'twitching' | 'talking-asleep' | 'asleep-again' | 'stuck' | 'off-ground' | 'hiding-too-long' | 'through-peer';
  readonly detail: string;
}

export interface BehaviourRules {
  /** 宠物自己的、边走边摆的姿势（x- 开头）。别的私有姿势在地上平移时都算脚底打滑 */
  readonly movingPoses?: ReadonlyArray<string>;
}

const WALKS: ReadonlySet<string> = new Set(['walk', 'run']);
/** 脚在地上挪的时候说得通的姿势：迈步的、起落那一下的、手里拿着推着东西的 */
const MOVES: ReadonlySet<string> = new Set(['walk', 'run', 'jump', 'fall', 'land', 'thrown', 'dragged', 'carry', 'push', 'pull']);
/** 相对脚下的台面，一秒挪这么多像素以上才算在动 */
const MOVING_PX_SEC = 25;
/** 连着这么久（秒）才算数：起步、收步、起跳、落地的一两帧不算 */
const FOR_SEC = 0.14;
/** 醒来之后这么久（秒）里又睡着，就是没醒透；自己醒的、被叫醒的都一样。有人再哄它睡的不算 */
const AWAKE_SEC = 110;
/** 挂在卡片边上一动不动，这么久（秒）就是卡住了 */
const STUCK_SEC = 3;
/** 站着、脚却离脚下那块的顶边这么远（像素），这么久（秒）：不是站在上面，是悬着、陷在里面 */
const OFF_GROUND_PX = 6;
const OFF_GROUND_SEC = 0.6;
/** 躲在卡片后面、从边上探着头，一回最多这么久（秒）：再久就是出不来了 */
const HIDING_SEC = 30;
/** 演着把戏、身子在画外最多这么久（秒） */
const UNSEEN_SEC = 1.6;
/** 两只身子叠到只隔肩挨肩的这么多、还在往一块儿走，这么久（秒）：正从同伴身上走过去 */
const THROUGH_SHARE = 0.6;
const THROUGH_SEC = 0.15;
/** 一秒挪这么多像素以上就是凭空换了位置：脚踩着东西的时候，和半空里、墙上 */
const HELD_MAX_PX_SEC = 1100;
const FLYING_MAX_PX_SEC = 3000;
/** 这么短的时间（秒）里这么多回起步又停下，就是在原地抽动 */
const TWITCH_SEC = 1.2;
const TWITCHES = 3;

/**
 * 任何时候都该成立的几条常理，拿一段记录逐帧对一遍（记录见 createSimStage），返回说不通的地方：
 * - sleeper-moved：睡着的身子换了地方。床跟着页面走不算，床边的东西挪了也不算
 * - eyes-shut-moving：闭着眼走路、爬、在半空
 * - sliding：摆着站、坐、躺、比划的姿势，脚下却在平移
 * - calm-in-mid-air：身子在半空、挂在卡片边上，还摆着站、坐、躺的姿势（把戏自己安排的倒挂不算）
 * - performing-unseen：台面滚出了画面，还对着空气演
 * - teleported：一眨眼换了个地方，或者凭空冒出来、凭空不见
 * - twitching：在同一块台面上走一步停一步，来回抽动
 * - talking-asleep：睡着了还开口说话（刚闭上眼那一下的“我眯一会儿”不算）
 * - asleep-again：刚醒没多久，没人哄又睡着了
 * - stuck：没在演把戏，却挂在卡片边上不动
 * - off-ground：站着，脚却不在脚下那块的顶边上（台面滚走了，它还停在原处；躲在卡片后面探头的不算）
 * - hiding-too-long：躲到卡片后面就一直不出来
 * - through-peer：从同伴身上走过去（两只站在一样高的地方，身子已经叠在一起，还往它那边走；叠着往外走开的、走自己的路被同伴从后面赶上的都不算）
 */
export function behaviourFaults(frames: ReadonlyArray<SimFrame>, rules: BehaviourRules = {}): BehaviourFault[] {
  const out: BehaviourFault[] = [];
  const since = new Map<BehaviourFault['rule'], number>();
  const starts: number[] = [];
  let sleptAt: number | null = null;
  let wokeAt = -Infinity;
  // 蹲在卡片后面探着头：这时候捂眼、背过身，身子还蹲着；回到顶边上、离开那块才算出来了。
  // 跳过去的半空里就出了事的（leapt），落下来也先蹲在后面
  let ducked = false;
  let leapt = false;
  const say = (f: SimFrame): string => `${f.pose}/${f.expression} ${f.stance}${f.skill === null ? '' : ` ${f.skill}:${String(f.skillStage)}`} @${String(f.anchor)} (${f.x.toFixed(0)}, ${f.y.toFixed(0)})`;
  // holds：这一帧犯没犯；needSec：连着犯多久才记一次
  const check = (rule: BehaviourFault['rule'], holds: boolean, needSec: number, f: SimFrame): void => {
    if (!holds) {
      since.delete(rule);
      return;
    }
    const from = since.get(rule) ?? f.t;
    if (!since.has(rule)) since.set(rule, f.t);
    if (from !== Infinity && f.t - from >= needSec - 1e-6) {
      out.push({ t: from, rule, detail: say(f) });
      since.set(rule, Infinity); // 同一回只记一次
    }
  };
  for (const [i, f] of frames.entries()) {
    const was = frames[i - 1];
    if (!was) continue;
    const dt = Math.max(1e-6, f.t - was.t);
    const same = f.anchor !== null && f.anchor === was.anchor;
    // 台面自己挪、滚走的那部分不算；台面换了宽窄的那一帧不看
    const steady = f.ground === null || was.ground === null || Math.abs(f.ground.width - was.ground.width) < 0.5;
    const carried = f.ground && was.ground ? f.ground.x - was.ground.x : 0;
    const dx = Math.abs(f.x - was.x - carried);
    const asleep = f.stance === 'sleeping' && was.stance === 'sleeping';
    const offBed = f.ground !== null && Math.abs(f.y - f.ground.y) > 1;
    // 页面重排的下一帧还算在重排里：睡在一起的两只，后一帧才看得见对方挪到了哪儿；节点重建了（新 id、同一个位置）还是那张床
    const newBed = f.anchor !== was.anchor && (Math.abs(f.docY - was.docY) > 4 || Math.abs(f.x - was.x) > 4);
    check('sleeper-moved', asleep && (offBed || newBed || (same && steady && !was.relaid && dx > 0.5)), 0, f);
    const moving = same && steady && dx / dt > MOVING_PX_SEC;
    const flying = f.stance === 'airborne';
    check('eyes-shut-moving', (f.expression === 'sleepy' || f.stance === 'sleeping') && (moving || flying || f.stance === 'climbing'), FOR_SEC, f);
    check('sliding', moving && f.stance !== 'climbing' && f.stance !== 'dragged' && !MOVES.has(f.pose) && rules.movingPoses?.includes(f.pose) !== true, FOR_SEC, f);
    check('calm-in-mid-air', (flying || (f.stance === 'climbing' && f.skill === null)) && STILL_POSES.has(f.pose), FOR_SEC, f);
    check('performing-unseen', f.skill !== null && f.skillStage !== 'approach' && !f.inView, UNSEEN_SEC, f);
    // 跟着页面走的、钉在屏幕上的、跟着页面走到一半被窗口下沿托住的、跟着脚下那块走的，哪一种说得通都算；页面自己重排的那一下不看
    const rode = f.y - f.docY - (was.y - was.docY);
    const drift = f.y - was.y - Math.min(Math.max(f.y - was.y, Math.min(0, rode)), Math.max(0, rode));
    const jumped = Math.min(Math.hypot(f.x - was.x, drift), same && f.ground && was.ground ? Math.hypot(f.x - was.x - carried, f.y - f.ground.y - (was.y - was.ground.y)) : Infinity);
    // 扒着的那面墙可能跟着内层滚动区走（记录里看不出是哪面），只查大的
    const held = ![f.stance, was.stance].some((s) => s === 'airborne' || s === 'climbing');
    // 从画面外进来、出去，得经过画面的边：整个身子一下子出现在当中、一下子没了，也算
    const seen = f.inView && was.inView ? true : f.inView ? f.whole : was.inView && was.whole;
    // 页面一下滚过老远，把它连同脚下那块一起带出了画面，不算
    check('teleported', !f.relaid && !(f.swept && !f.inView) && seen && f.stance !== 'dragged' && jumped / dt > (held ? HELD_MAX_PX_SEC : FLYING_MAX_PX_SEC), 0, f);
    if (same && WALKS.has(f.pose) && was.pose === 'idle') starts.push(f.t);
    while (starts.length > 0 && f.t - (starts[0] ?? 0) > TWITCH_SEC) starts.shift();
    if (f.stance !== 'sleeping') sleptAt = null;
    else sleptAt ??= f.t;
    if (was.stance === 'sleeping' && f.stance !== 'sleeping') wokeAt = f.t;
    check('asleep-again', f.stance === 'sleeping' && was.stance !== 'sleeping' && !f.toldToSleep && f.t - wokeAt < AWAKE_SEC, 0, f);
    check('stuck', f.stance === 'climbing' && f.skill === null && Math.hypot(f.x - was.x, f.docY - was.docY) < 0.05, STUCK_SEC, f);
    const offGround = f.stance === 'grounded' && f.ground !== null && Math.abs(f.y - f.ground.y) > OFF_GROUND_PX;
    leapt = f.stance === 'airborne' ? leapt || f.intent === 'peek' : leapt && was.stance === 'airborne';
    ducked = offGround && (f.pose === 'peek' || leapt || (ducked && same));
    check('hiding-too-long', f.pose === 'peek' || ducked, HIDING_SEC, f);
    // 蹲在卡片后面就演起来了：看得见的只有半个头，该先出来站好
    const acting = f.skill !== null && f.skillStage !== 'approach' && f.pose !== 'peek';
    const beside = f.beside ?? null;
    // 离得更近了，也可能是同伴从后面赶上来：自己得是朝它那边挪的
    const towards = was.besideX == null || (f.x - was.x - carried) * (was.besideX - was.x) > 0;
    const into = beside !== null && beside < THROUGH_SHARE && f.stance === 'grounded' && beside < (was.beside ?? 0) && towards;
    check('through-peer', moving && into, THROUGH_SEC, f);
    check('off-ground', offGround && (!ducked || acting) && f.inView, OFF_GROUND_SEC, f);
    check('talking-asleep', sleptAt !== null && f.t - sleptAt > 0.5 && f.said !== null, 0, f);
    check('twitching', starts.length >= TWITCHES, 0, f);
  }
  return out;
}
