/**
 * Pawge Behaviour Brain — 自主行为决策引擎
 * - 浏览范围与多样性：滑动防重复记忆（衰减最近访问平台与动作，消除 A-B-A-B 往复），
 *   以视口及近视口平台为主、偶尔短暂探索更远平台（含首屏下方）后主动回到视野，地面巡逻覆盖全宽度；
 * - 昼夜节律睡眠：结合本地时间安排作息——白天（06:00–23:00）保持清醒活力，仅极长闲置时偶发短暂小憩；
 *   深夜（23:00–06:00）进入主要睡眠周期；支持测试/调试时段覆盖钩子；
 * - 活气动作串联：按情境自然衔接动作（eat→groom、wake→yawn_stretch、平台read/peek/look_around、地面pounce/bounce等）；
 * - 隐私礼貌与可见避让：聚焦表单时确保位于用户可视边缘安全区；普通输入礼貌让开移开视线；
 *   敏感区域（密码/支付/验证码）背转过去捂住双眼（cover_eyes），失焦后快速自然恢复；
 * - 外置决策边界：内置 getDecisionContext / applyDecisionIntent 轻量纯离线接口（绝不旁路硬纪律）。
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickWeighted(entries) {
  if (!entries || !entries.length) return null;
  let total = 0;
  for (const e of entries) total += Math.max(0, e.weight || 0);
  if (total <= 0) return entries[0].item;
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= Math.max(0, e.weight || 0);
    if (roll <= 0) return e.item;
  }
  return entries[entries.length - 1].item;
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (!el.matches(EDITABLE_SELECTOR)) return false;
  const t = (el.type || el.getAttribute('type') || '').toLowerCase();
  if (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset') return false;
  return !el.disabled;
}

function isMarkedZoneElement(el) {
  if (!el || el.nodeType !== 1 || typeof el.closest !== 'function') return false;
  const zoneEl = el.closest('[data-pawge-zone]');
  if (!zoneEl || zoneEl.closest('[data-pawge-ignore]')) return false;
  return true;
}

function isFormOrZoneTarget(el) {
  return isEditableElement(el) || isMarkedZoneElement(el);
}

import { pawgeI18n } from '../../i18n/src/index.js';
import { SpeechBubble } from './bubble.js';
import { inferMaterial } from './materials.js';
import { ELEMENT_STYLE, SKILL_ELEMENTS } from './reactions.js';
import { playPageSkill, pageSkillSuitability, skillInteraction, skillTiming, PAGE_INTERACTIONS } from './page-skills.js';

const ACTIVE_BRAINS = new Set();

function readPetMemory(petId) {
  if (!petId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`pawge:memory:${petId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writePetMemory(petId, data) {
  if (!petId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`pawge:memory:${petId}`, JSON.stringify(data));
  } catch (_) {}
}

const coreT = (key, params) => pawgeI18n.t('core', key, params);

const IDLE_DETAIL_KEYS = {
  stand: 'brain.idleStand',
  look_around: 'brain.idleLook',
  sit: 'brain.idleSit',
  groom: 'brain.idleGroom',
  eat: 'brain.idleEat',
  bounce: 'brain.idleBounce',
  pounce: 'brain.idlePounce',
  read: 'brain.idleRead',
  yawn_stretch: 'brain.idleStretch',
  wave: 'brain.idleWave',
};

const PLATFORM_ACT_KEYS = {
  sit: 'brain.actSit',
  read: 'brain.actRead',
  groom: 'brain.actGroom',
  peek: 'brain.actPeek',
  look_around: 'brain.actLook',
  wave: 'brain.actWave',
  bounce: 'brain.actBounce',
};

const RECENT_PLATFORM_WINDOW = 5;
const RECENT_KIND_WINDOW = 5;
const RECENT_ACTION_WINDOW = 6;
const DAYTIME_IDLE_FOR_NAP_SEC = 480; // 白天连续 8 分钟无任何用户交互才允许极低概率短暂小憩
const OFFSCREEN_WATCHDOG_SEC = 3.0;   // 离屏（含慢滚出视口）最大滞留时限，超时后自然回归视口
const OFFSCREEN_SCROLL_RETURN_SEC = 1.5; // 持续滚动中离屏超过此值提前回归，不等看门狗（长页连续滚动体感）
const SCROLL_FOLLOW_DELAY_SEC = 0.8;  // 停滚后多久开始随行回归
const TRANSIT_STILL_WATCHDOG_SEC = 4.0; // visiting_*/leaving_plat 移动无进展上限，超时放弃在途移动（状态必终止）

// 通用技能池：pack 未声明 skills 时兜底。技能是页面互动（对内容做一件事），
// element 只决定墨色与材质亲和，不再是朝目标扔的元素特效。
export const GENERIC_SKILLS = [
  {
    id: 'gentle-tap', interaction: 'tap-ripple', element: 'sound', power: 0.5, cooldownMs: 45000, pose: 'cast', weight: 1,
    castPose: { variant: 'tap', amplitude: 1, wind: 0.6 },
    name: { en: 'Gentle Tap', 'zh-CN': '轻敲' },
    description: { en: 'Taps the content twice; ripples spread from the tapped spot.', 'zh-CN': '在内容上轻轻敲两下，涟漪从敲点扩散开来。' },
    line: { en: 'Tap, tap.', 'zh-CN': '笃、笃。' },
    particle: { color: '#B98D7C', shape: 'paper-ring', count: 5 },
  },
  {
    id: 'underline-sweep', interaction: 'underline', element: 'light', power: 0.55, cooldownMs: 60000, pose: 'cast', weight: 1,
    castPose: { variant: 'sweep', amplitude: 0.9, wind: 0.9 },
    name: { en: 'Underline', 'zh-CN': '划线' },
    description: { en: 'Sweeps a pencil line under a line of text, then it fades away.', 'zh-CN': '在一段文字下划出一条铅笔线，停留片刻后淡去。' },
    line: { en: 'This line.', 'zh-CN': '这一行。' },
    particle: { color: '#EA6B58', shape: 'ribbon', count: 6 },
  },
  {
    id: 'corner-fold', interaction: 'corner-fold', element: 'wind', power: 0.5, cooldownMs: 55000, pose: 'cast', weight: 1,
    castPose: { variant: 'reach', amplitude: 0.9, wind: 0.7 },
    name: { en: 'Corner Fold', 'zh-CN': '折角' },
    description: { en: 'Folds down the corner of a card, then smooths it back flat.', 'zh-CN': '把卡片一角折下来，停留片刻再抚平回去。' },
    line: { en: 'Mark this page.', 'zh-CN': '记下这一页。' },
    particle: { color: '#D9C6A5', shape: 'paper-scrap', count: 5 },
  },
];

const SKILL_FREQ_FACTOR = { low: 0.5, normal: 1, high: 2.5 };
const SKILL_HOURLY_CAP = { low: 10, normal: 20, high: 40 };

function skillAffinity(element, guess) {
  const pr = guess.props || {};
  switch (element) {
    case 'fire': return pr.flammable || 0;
    case 'water': return (pr.living || 0) * 0.7 + (pr.buoyant || 0) * 0.3;
    case 'electric': return pr.conductive || 0;
    case 'ice': return (pr.buoyant || 0) * 0.6 + (pr.fragile || 0) * 0.4;
    case 'wind': return (pr.buoyant || 0) * 0.7 + (pr.fragile || 0) * 0.3;
    case 'shadow': return guess.material === 'shadow' ? 1 : guess.material === 'light' ? 0.85 : 0.35;
    case 'light': return (pr.living || 0) * 0.5 + (guess.material === 'glass' || guess.material === 'light' ? 0.5 : 0.15);
    case 'gravity': return (pr.magnetic || 0) * 0.8 + (guess.material === 'stone' ? 0.3 : 0);
    case 'sound': return pr.fragile || 0;
    case 'data': return guess.material === 'data' ? 1 : (pr.conductive || 0) * 0.5;
    default: return 0.3;
  }
}

export class BehaviourBrain {
  constructor({
    perception,
    walker,
    pet,
    onStateChange = null,
    autonomy = true,
    getLocalHour = null,
    decisionProvider = null,
    skills = true,
    speech = true,
    skillFrequency = 'normal',
    skillEffects = 'real',
    onSkill = null,
    onCastChange = null,
    skillPerformer = null,
    platformOnly = false,
    bubble = null,
  }) {
    this.perception = perception;
    this.walker = walker;
    this.pet = pet;
    this.onStateChange = onStateChange;
    this.getLocalHour = typeof getLocalHour === 'function' ? getLocalHour : null;
    this.decisionProvider = typeof decisionProvider === 'function' ? decisionProvider : null;
    this.skillsEnabled = skills !== false;
    this.speechEnabled = speech !== false;
    this.skillFrequency = SKILL_FREQ_FACTOR[skillFrequency] ? skillFrequency : 'normal';
    this.skillEffects = ['real', 'visual', 'off'].includes(skillEffects) ? skillEffects : 'real';
    this.onSkill = typeof onSkill === 'function' ? onSkill : null;
    this.onCastChange = typeof onCastChange === 'function' ? onCastChange : null;
    this.skillPerformer = skillPerformer || null;
    this.platformOnly = Boolean(platformOnly);
    this.bubble = bubble || new SpeechBubble();
    this._ownsBubble = !bubble;
    this._casting = null;
    this._queuedManualCast = null;
    this._skillCooldownUntil = new Map();
    this._recentCastPlatformIds = [];
    this._skillCastTimes = [];
    this._lastCastAt = -999;
    this._nextSkillAt = 30 + randRange(0, 40); // 挂载后先安顿半分钟，再考虑第一次自主施法
    this._clickCastTimer = 0;
    this._petClickTimes = [];
    this._activeFxHandles = new Set();
    this.localHourOverride = null;

    this.enabled = true;
    this.autonomy = Boolean(autonomy);
    this.state = walker?.mode === 'platform' ? 'platform_stay' : 'ground_idle';
    this.stateDetail = coreT(this.autonomy ? 'brain.idleRest' : 'brain.standBy');

    const petId = walker?.petPack?.id || 'default';
    const savedMem = readPetMemory(petId);
    const pCfg = walker?.petPack?.personality || {};
    this._petId = petId;
    this.personality = {
      curious: clamp(Number(pCfg.curious ?? 0.65), 0.1, 1),
      playful: clamp(Number(pCfg.playful ?? 0.6), 0.1, 1),
      studious: clamp(Number(pCfg.studious ?? 0.55), 0.1, 1),
      social: clamp(Number(pCfg.social ?? 0.6), 0.1, 1),
    };

    // 四维内在驱动（精力 / 好奇 / 心情 / 亲密度）+ 本地轻记忆
    this._energy = 0.78;
    this.drives = {
      energy: 0.78,
      curiosity: clamp(0.55 + this.personality.curious * 0.2, 0, 1),
      mood: 0.72,
      affinity: clamp(Number(savedMem?.affinity ?? 0.42), 0, 1),
    };
    this._interactionsCount = Number(savedMem?.interactions || 0);
    this._prevLastSeenAt = Number(savedMem?.lastSeenAt || 0);
    this._kindMemory = savedMem?.kindCounts && typeof savedMem.kindCounts === 'object' ? { ...savedMem.kindCounts } : {};
    this._favoriteKind = typeof savedMem?.favoriteKind === 'string' ? savedMem.favoriteKind : null;
    this._moodPhysBand = 'normal';
    this._lastMemFlushAt = 0;
    this._afterglowTimer = 0;
    this._afterglowExpr = 'neutral';
    this._routineQueue = [];
    this._lastPeerGreetAt = -999;
    this._lastWalkerMode = walker?.mode || 'ground';
    this._stateTimer = 2.8;
    this._elapsed = 0;

    // 滑动防重复与上下文记忆
    this._lastGroundPose = null;
    this._lastPlatformId = null;
    this._lastPlatformKind = null;
    this._lastActionKey = null;
    this._recentPlatformIds = [];
    this._recentPlatformKinds = [];
    this._recentActions = [];
    this._platformVisitCounts = new Map();
    this._kindVisitCounts = new Map();
    this._actionCounts = new Map();
    this._consecutiveGroundBeats = 0;
    this._returningToViewport = false;
    this._returnStartedAt = null;
    this._lastVisitAt = -6;
    this._lastExcursionAt = -30;
    this._lastDaytimeNapAt = -300;
    this._cooldownUntil = 1.2;
    this._climbPausedOnce = false;
    this._transitStillSince = null;
    this._transitLastX = null;
    this._transitLastY = null;
    this._platformPhase = 'pose';
    this._platformSubTimer = 0;
    this._sleepSubPhase = 'approach'; // 'approach' | 'yawn' | 'sleeping' | 'waking'
    this._sleepDuration = 19;
    this._sleepElapsed = 0;
    this._isAmbientDayNap = false;
    this._happyWakeTimer = 0;
    this._justWoke = false;

    // 越屏探索防丢失看门狗与滚动跟随状态
    this._excursionActive = false;
    this._offscreenSince = null;
    this._groundBandVisits = [0, 0, 0];
    this._lastScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    this._userScrolledAt = -999;
    this._lastPointerX = null;
    this._lastPointerY = null;

    // 用户活动与表单聚焦状态
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    this._focusedInput = null;
    this._focusedFormSensitive = false;
    this._focusedFormKind = null;
    this._focusGraceUntil = 0;

    this._log = [];
    this._modalCheckAccum = 0;
    this._motionMql = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    if (this._reducedMotion) this.stateDetail = coreT('brain.calmIdle');
    this._raf = 0;
    this._lastTs = performance.now();
    this._bound = [];
  }

  /**
   * 调试/验证钩子：覆盖本地小时 (0-23)，传 null 恢复读取真实系统时间
   */
  setLocalHourOverride(hourOrNull) {
    if (hourOrNull === null || hourOrNull === undefined || Number.isNaN(Number(hourOrNull))) {
      this.localHourOverride = null;
    } else {
      const h = Number(hourOrNull) % 24;
      this.localHourOverride = h < 0 ? h + 24 : h;
    }
    return this;
  }

  _getCurrentHour() {
    if (typeof this.localHourOverride === 'number' && Number.isFinite(this.localHourOverride)) {
      return this.localHourOverride;
    }
    if (typeof window !== 'undefined' && typeof window.__PAWGE_LOCAL_HOUR__ === 'number' && Number.isFinite(window.__PAWGE_LOCAL_HOUR__)) {
      const h = window.__PAWGE_LOCAL_HOUR__ % 24;
      return h < 0 ? h + 24 : h;
    }
    if (this.getLocalHour) {
      const h = Number(this.getLocalHour()) % 24;
      return Number.isFinite(h) ? (h < 0 ? h + 24 : h) : new Date().getHours();
    }
    return new Date().getHours();
  }

  _getSleepProfile() {
    const hour = this._getCurrentHour();
    const isNight = hour >= 23 || hour < 6;
    if (isNight) {
      return {
        hour,
        isNight: true,
        canSleep: true,
        idleDrain: 0.022,
        activeDrain: 0.036,
        energyFloor: 0.05,
        sleepThreshold: 0.24,
        sleepDurMin: 24,
        sleepDurMax: 38,
        ambientNapOnly: false,
      };
    }

    // 白天时段 (06:00 - 23:00)：正常漫游保持清醒活力；仅极长时间无人交互才可能极小概率小憩
    const deepIdle = this._userIdleTime >= DAYTIME_IDLE_FOR_NAP_SEC && this._elapsed - this._lastDaytimeNapAt >= 240;
    return {
      hour,
      isNight: false,
      canSleep: deepIdle,
      idleDrain: deepIdle ? 0.008 : 0.003,
      activeDrain: deepIdle ? 0.011 : 0.004,
      energyFloor: deepIdle ? 0.16 : 0.54,
      sleepThreshold: deepIdle ? 0.20 : -1,
      sleepDurMin: 8,
      sleepDurMax: 12,
      ambientNapOnly: true,
    };
  }

  _record(action, detail) {
    this._log.push({
      sec: Number(this._elapsed.toFixed(1)),
      state: this.state,
      action,
      detail,
    });
    if (this._log.length > 80) this._log.shift();
  }

  _recordPlatformVisit(plat) {
    if (!plat || !plat.id) return;
    this._lastPlatformId = plat.id;
    this._lastPlatformKind = plat.kind || null;
    this._platformVisitCounts.set(plat.id, (this._platformVisitCounts.get(plat.id) || 0) + 1);
    if (plat.kind) {
      this._kindVisitCounts.set(plat.kind, (this._kindVisitCounts.get(plat.kind) || 0) + 1);
      this._kindMemory[plat.kind] = (this._kindMemory[plat.kind] || 0) + 1;
      let topKind = this._favoriteKind;
      let topCount = topKind ? (this._kindMemory[topKind] || 0) : 0;
      for (const [k, cnt] of Object.entries(this._kindMemory)) {
        if (cnt > topCount) {
          topCount = cnt;
          topKind = k;
        }
      }
      this._favoriteKind = topKind;
      this._recentPlatformKinds.push(plat.kind);
      while (this._recentPlatformKinds.length > RECENT_KIND_WINDOW) {
        this._recentPlatformKinds.shift();
      }
    }
    const filtered = this._recentPlatformIds.filter((id) => id !== plat.id);
    filtered.push(plat.id);
    while (filtered.length > RECENT_PLATFORM_WINDOW) filtered.shift();
    this._recentPlatformIds = filtered;
  }

  _recordAction(actionKey) {
    if (!actionKey) return;
    this._lastActionKey = actionKey;
    this._actionCounts.set(actionKey, (this._actionCounts.get(actionKey) || 0) + 1);
    this._recentActions.push(actionKey);
    while (this._recentActions.length > RECENT_ACTION_WINDOW) this._recentActions.shift();
  }

  getLog() {
    return this._log.slice();
  }

  _actorPose() {
    return this.pet?.inputs?.pose || (typeof this.pet?.getState === 'function' ? this.pet.getState()?.pose : null) || 'stand';
  }

  _actorExpr() {
    return this.pet?.inputs?.expression || (typeof this.pet?.getState === 'function' ? this.pet.getState()?.expression : null) || 'neutral';
  }

  _actorFacing() {
    return this.pet?.inputs?.facing ?? this.pet?.facing ?? this.walker.facing ?? 1;
  }

  /**
   * 情绪余韵微表情设置：强烈情绪结束先滑向柔和过渡态，再归于平静
   */
  _setMoodExpr(expr, holdSec = 0, afterglow = null) {
    if (!this.pet || typeof this.pet.setExpression !== 'function') return;
    this.pet.setExpression(expr);
    if (holdSec > 0) {
      this._afterglowTimer = holdSec;
      this._afterglowExpr = afterglow || (expr === 'happy' || expr === 'display' ? 'content' : expr === 'surprised' ? 'thinking' : 'neutral');
    } else {
      this._afterglowTimer = 0;
    }
  }

  getDrives() {
    return {
      energy: Number(this.drives.energy.toFixed(3)),
      curiosity: Number(this.drives.curiosity.toFixed(3)),
      mood: Number(this.drives.mood.toFixed(3)),
      affinity: Number(this.drives.affinity.toFixed(3)),
    };
  }

  _flushMemory(force = false) {
    if (!force && this._elapsed - this._lastMemFlushAt < 12) return;
    this._lastMemFlushAt = this._elapsed;
    writePetMemory(this._petId, {
      affinity: Number(this.drives.affinity.toFixed(3)),
      interactions: this._interactionsCount,
      lastSeenAt: Date.now(),
      favoriteKind: this._favoriteKind,
      kindCounts: this._kindMemory,
    });
  }

  _syncMoodPhysics() {
    const band = (this.drives.mood > 0.78 && this._energy >= 0.45)
      ? 'high'
      : (this.drives.mood < 0.38 || this._energy < 0.35)
        ? 'low'
        : 'normal';
    if (band === this._moodPhysBand) return;
    this._moodPhysBand = band;
    if (typeof this.pet.setBlinkSpeed === 'function') {
      this.pet.setBlinkSpeed(band === 'low' ? 'slow' : band === 'high' ? 'fast' : 'normal');
    }
    if (typeof this.pet.setPhysicsConfig === 'function') {
      const base = this.walker?.petPack?.chains?.ribbon;
      if (base) {
        const baseStiff = Number(base.restStiffness ?? 30);
        const baseAmp = Number(base.waveAmp ?? 32);
        const cfg = band === 'high'
          ? { restStiffness: baseStiff * 1.25, waveAmp: baseAmp * 1.3 }
          : band === 'low'
            ? { restStiffness: baseStiff * 0.72, waveAmp: baseAmp * 0.65 }
            : { restStiffness: baseStiff, waveAmp: baseAmp };
        this.pet.setPhysicsConfig('ribbon', cfg);
      }
    }
  }

  _updateDrives(dt, sleepProfile) {
    if (this.state === 'sleeping') {
      this._energy = clamp(this._energy + (sleepProfile.isNight ? 0.032 : 0.065) * dt, 0, 1);
      this.drives.mood = clamp(this.drives.mood + 0.008 * dt, 0.2, 1);
    } else if (this.state === 'platform_stay' || this.state === 'ground_idle' || this.state === 'yielding_form') {
      this._energy = clamp(this._energy - sleepProfile.idleDrain * dt, sleepProfile.energyFloor, 1);
      this.drives.curiosity = clamp(this.drives.curiosity + 0.014 * this.personality.curious * dt, 0.1, 1);
      this.drives.mood = clamp(this.drives.mood + (0.65 - this.drives.mood) * 0.03 * dt, 0.15, 1);
    } else if (this.state !== 'paused') {
      this._energy = clamp(this._energy - sleepProfile.activeDrain * dt, sleepProfile.energyFloor, 1);
      this.drives.curiosity = clamp(this.drives.curiosity - 0.008 * dt, 0.1, 1);
    }
    this.drives.energy = this._energy;
    this._syncMoodPhysics();

    if (this._afterglowTimer > 0) {
      this._afterglowTimer -= dt;
      if (this._afterglowTimer <= 0 && !this._casting && this.state !== 'sleeping' && this.state !== 'yielding_form') {
        const nextExpr = this._afterglowExpr;
        if (nextExpr && nextExpr !== 'neutral') {
          this._afterglowExpr = 'neutral';
          this._afterglowTimer = 1.6;
          this.pet.setExpression(nextExpr);
        } else {
          this.pet.setExpression('neutral');
        }
      }
    }
  }

  _maybeGreetPeer() {
    if (ACTIVE_BRAINS.size < 2 || this._casting || this._reducedMotion || !this.autonomy) return;
    if (this._elapsed - this._lastPeerGreetAt < 45) return;
    if (this.state !== 'platform_stay' && this.state !== 'ground_idle') return;
    const myVp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    for (const peer of ACTIVE_BRAINS) {
      if (peer === this || !peer.enabled || peer._casting || peer._reducedMotion) continue;
      if (peer.state !== 'platform_stay' && peer.state !== 'ground_idle') continue;
      if (this._elapsed - (peer._lastPeerGreetAt || -999) < 45) continue;
      const pVp = typeof peer.walker.getViewportFeet === 'function'
        ? peer.walker.getViewportFeet()
        : { x: peer.walker.feetX, y: peer.walker.feetY };
      const dx = pVp.x - myVp.x;
      const dy = pVp.y - myVp.y;
      if (Math.hypot(dx, dy) > 260) continue;

      this._lastPeerGreetAt = this._elapsed;
      peer._lastPeerGreetAt = peer._elapsed;
      const myDir = dx >= 0 ? 1 : -1;
      this.walker.facing = myDir;
      this.pet.setFacing(myDir).setSpeed(0);
      this.pet.setPose(this._pickSupportedPose(['wave', 'puff', 'look_around', 'look']) || 'stand');
      this._setMoodExpr('happy', 2.0, 'content');
      this.drives.mood = clamp(this.drives.mood + 0.08, 0, 1);
      this.drives.affinity = clamp(this.drives.affinity + 0.02, 0, 1);

      peer.walker.facing = -myDir;
      peer.pet.setFacing(-myDir).setSpeed(0);
      peer.pet.setPose(peer._pickSupportedPose(['wave', 'puff', 'look_around', 'look']) || 'stand');
      peer._setMoodExpr('happy', 2.0, 'content');
      if (this.speechEnabled && this.bubble) {
        const anchor = this.walker.slotEl || { x: myVp.x, y: myVp.y - 104 };
        this.bubble.show('♪', anchor, 1100);
      }
      return;
    }
  }

  _pickSupportedPose(preferred = []) {
    const supported = Array.isArray(this.walker?.petPack?.supportedPoses) ? this.walker.petPack.supportedPoses : null;
    for (const p of preferred) {
      if (!supported || supported.includes(p)) return p;
    }
    return preferred[0] || 'stand';
  }

  getState() {
    return {
      state: this.state,
      detail: this.stateDetail,
      formFocused: this._isFormActive(),
      formSensitive: this._isFormActive() ? this._focusedFormSensitive : false,
      localHour: Number(this._getCurrentHour().toFixed(2)),
      casting: Boolean(this._casting),
      drives: this.getDrives(),
      visitedPlatforms: Array.from(this._platformVisitCounts.keys()),
      actionCounts: Object.fromEntries(this._actionCounts),
      elapsedSec: Number(this._elapsed.toFixed(1)),
    };
  }

  /**
   * 导出标准化外置大脑输入快照（供 docs/BRAIN_PLUGIN_SPEC.md 外部决策插件读取）
   */
  getDecisionContext() {
    const m = this.walker.getMetrics();
    const snap = this.walker.getSnapshot();
    const platforms = [];
    for (const p of this.perception.platforms) {
      const r = this.perception.getViewportRect(p, true);
      if (!r || r.width < 28) continue;
      platforms.push({
        id: p.id,
        kind: p.kind,
        kindLabel: p.kindLabel,
        docTop: p.docTop,
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
        inViewport: r.top >= 40 && r.top <= m.vh - 10,
        climbable: this.perception.isClimbablePlatform(p),
        material: p.materialGuess ? p.materialGuess.material : null,
        materialConfidence: p.materialGuess ? p.materialGuess.confidence : null,
        recentVisits: this._platformVisitCounts.get(p.id) || 0,
      });
    }
    return {
      perception: {
        viewport: { vw: m.vw, vh: m.vh, scrollX: window.scrollX || 0, scrollY: window.scrollY || 0, minGroundX: m.minGroundX, maxGroundX: m.maxGroundX, groundY: m.groundY },
        platforms,
        restrictedZones: this.perception.restrictedZones.map((z) => ({ id: z.id, kind: z.kind, docLeft: z.docLeft, docTop: z.docTop, width: z.width, height: z.height })),
        inputExclusions: this.perception.inputExclusions.map((ex) => ({ docLeft: ex.docLeft, docTop: ex.docTop, width: ex.width, height: ex.height })),
      },
      pet: {
        mode: snap.mode,
        feetX: snap.feetX,
        feetY: snap.feetY,
        facing: this.walker.facing,
        pose: this._actorPose(),
        expression: this._actorExpr(),
        energy: Number(this._energy.toFixed(3)),
        drives: this.getDrives(),
        recentPlatforms: this._recentPlatformIds.slice(),
        recentActions: this._recentActions.slice(),
      },
      skills: this.getSkills().map((sk) => ({ id: sk.id, element: sk.element, interaction: skillInteraction(sk), cooldownReady: sk.cooldownReady })),
      userActivity: {
        idleSec: Number(this._userIdleTime.toFixed(1)),
        formActive: this._isFormActive(),
        formSensitive: this._isFormActive() ? this._focusedFormSensitive : false,
        sensitiveKind: this._isFormActive() ? this._focusedFormKind : null,
        localHour: this._getCurrentHour(),
      },
    };
  }

  /**
   * 尝试执行外置决策意图（外部接口入口；硬性学科边界仍由本脑在外层强约束，绝不突破禁区与表单避让）
   */
  applyDecisionIntent(intent) {
    if (!intent || typeof intent !== 'object') return false;
    if (this._isFormActive() || this.walker.isBusy() || !this.autonomy) return false;

    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();

    if (intent.type === 'walk_ground' && this.walker.mode === 'ground' && Number.isFinite(intent.targetX)) {
      const tx = clamp(intent.targetX, m.minGroundX, m.maxGroundX);
      if (this.perception.isPointBlocked(tx, m.groundY - 24, 16, 16)) return false;
      if (this.perception.isHorizontalSegmentBlocked(this.walker.feetX, tx, m.groundY, 14, 16)) return false;
      if (formBox && this._isXInsideBox(tx, formBox)) return false;
      const spd = clamp(Number(intent.speed) || 38, 20, 75);
      if (this.walker.walkToGroundX(tx, spd)) {
        if (intent.expression) this.pet.setExpression(intent.expression);
        this._recordAction('walk');
        this._setState('ground_walk', intent.reason || coreT('brain.stroll'), randRange(3.5, 6.5));
        return true;
      }
      return false;
    }

    if (intent.type === 'jump_platform' && intent.platformId) {
      const target = this.perception.platforms.find((p) => p.id === intent.platformId);
      if (!target) return false;
      const vr = this.perception.getViewportRect(target, true);
      if (!vr || !this.perception.isClimbablePlatform(target)) return false;
      const cx = vr.left + vr.width * 0.5;
      if (this.perception.isPointBlocked(cx, vr.top, 12, 8)) return false;
      if (formBox && (this._doesRectOverlapBox(vr, formBox) || this._isXInsideBox(cx, formBox))) return false;
      return this._beginVisitPlatform(target, vr, Boolean(intent.preferClimb));
    }

    if (intent.type === 'walk_platform' && this.walker.mode === 'platform' && this.walker.anchorPlatform && Number.isFinite(intent.offsetX)) {
      const plat = this.walker.anchorPlatform;
      const clampedOffset = clamp(intent.offsetX, plat.standMinOffset, plat.standMaxOffset);
      const spd = clamp(Number(intent.speed) || 28, 18, 48);
      if (this.walker.walkOnPlatformTo(clampedOffset, spd)) {
        if (intent.expression) this.pet.setExpression(intent.expression);
        this._recordAction('walk');
        this._platformPhase = 'stroll';
        this._platformSubTimer = randRange(2.0, 3.4);
        return true;
      }
      return false;
    }

    if (intent.type === 'leave_platform' && this.walker.mode === 'platform') {
      this._excursionActive = false;
      this.walker.returnToGround();
      this._setState('leaving_plat', intent.reason || coreT('brain.backToGround'), 0);
      return true;
    }

    if (intent.type === 'idle_action' && intent.pose) {
      const pose = intent.pose;
      if (!this.pet.poseRegistry?.has(pose) || pose === 'sleep' || pose === 'drag') return false;
      const dur = clamp(Number(intent.durationSec) || 3.4, 1.5, 7);
      if (this.walker.mode === 'ground') {
        this.pet.setSpeed(0).setPose(pose).setExpression(intent.expression || 'neutral');
        this._lastGroundPose = pose;
        this._recordAction(pose);
        this._setState('ground_idle', intent.reason || pose, dur);
        return true;
      }
      if (this.walker.mode === 'platform') {
        const platAllowed = ['sit', 'read', 'peek', 'look_around', 'groom', 'wave', 'bounce'];
        if (!platAllowed.includes(pose)) return false;
        this.pet.setSpeed(0).setPose(pose).setExpression(intent.expression || 'neutral');
        this._recordAction(pose);
        this._platformPhase = 'pose';
        this._platformSubTimer = dur;
        return true;
      }
      return false;
    }

    if (intent.type === 'cast_skill') {
      if (this._elapsed - this._lastCastAt < 30) return false;
      const cap = SKILL_HOURLY_CAP[this.skillFrequency];
      this._skillCastTimes = this._skillCastTimes.filter((t) => this._elapsed - t < 3600);
      if (this._skillCastTimes.length >= cap) return false;
      const target = intent.platformId
        ? this.perception.platforms.find((p) => p.id === intent.platformId) || null
        : null;
      if (intent.platformId && !target) return false;
      return this.castSkill(intent.skillId || null, target, { source: 'intent' });
    }

    return false;
  }

  _emitChange() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.getState());
      } catch (_) {}
    }
  }

  _setState(nextState, detail, timer = 0) {
    const changed = this.state !== nextState || this.stateDetail !== detail;
    this.state = nextState;
    this.stateDetail = detail;
    this._stateTimer = timer;
    if (changed) {
      this._record(nextState, detail);
      this._emitChange();
    }
  }

  _isFormActive() {
    if (isFormOrZoneTarget(document.activeElement)) {
      this._focusedInput = document.activeElement;
      return true;
    }
    if (this._focusedInput && this._focusedInput.isConnected && document.activeElement === this._focusedInput) {
      return true;
    }
    return performance.now() < this._focusGraceUntil;
  }

  _inspectActiveForm() {
    const el = this._focusedInput && this._focusedInput.isConnected ? this._focusedInput : null;
    const active = el || (isFormOrZoneTarget(document.activeElement) ? document.activeElement : null);
    if (!active) return null;

    const m = this.walker.getMetrics();
    const container = active.closest('form') || active.closest('[data-pawge-zone], .demo-card, fieldset, .field') || active;
    const rowEl = active.closest('[data-pawge-zone], .field, fieldset, .form-row, .form-group, .row, label') || active;
    const fr = container.getBoundingClientRect();
    const rr = rowEl.getBoundingClientRect();
    const ir = active.getBoundingClientRect();
    if (ir.width <= 0 && fr.width <= 0) return null;

    const r = fr.width > 0 ? fr : ir;
    const row = rr.width > 0 ? rr : ir;
    const cls = this.perception.classifyElement
      ? this.perception.classifyElement(active)
      : { kind: 'input', sensitive: false, zone: null };

    this._focusedFormSensitive = Boolean(cls.sensitive);
    this._focusedFormKind = cls.kind;

    const isLongOrWideForm =
      r.width >= m.vw * 0.72 ||
      r.height >= m.vh * 0.65 ||
      (r.left - 44 < 52 && m.vw - (r.right + 44) < 52);

    return {
      active,
      sensitive: Boolean(cls.sensitive),
      kind: cls.kind || 'input',
      formRect: r,
      inputRect: ir.width > 0 ? ir : r,
      isLongOrWideForm,
      box: {
        left: r.left - 44,
        top: r.top - 30,
        right: r.right + 44,
        bottom: r.bottom + 30,
      },
      rowBox: {
        left: row.left - 48,
        top: row.top - 26,
        right: row.right + 48,
        bottom: row.bottom + 26,
      },
      inputBox: {
        left: ir.left - 38,
        top: ir.top - 24,
        right: ir.right + 38,
        bottom: ir.bottom + 24,
      },
      midX: ir.width > 0 ? ir.left + ir.width * 0.5 : r.left + r.width * 0.5,
    };
  }

  _getFocusedFormBox() {
    const info = this._inspectActiveForm();
    return info ? info.box : null;
  }

  _isXInsideBox(x, box) {
    return Boolean(box && x >= box.left && x <= box.right);
  }

  _doesRectOverlapBox(r, box) {
    if (!r || !box) return false;
    return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
  }

  _isPetInViewport(padY = 16, minFeetY = 56) {
    const m = this.walker.getMetrics();
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    return (
      vp.x >= 10 &&
      vp.x <= m.vw - 10 &&
      vp.y >= minFeetY &&
      vp.y <= m.vh + padY
    );
  }

  _pickSafeGroundX(preferredMargin = 20, minDistFromCurrent = 120) {
    const m = this.walker.getMetrics();
    const minX = m.minGroundX + preferredMargin;
    const maxX = Math.max(minX + 10, m.maxGroundX - 18);
    const span = maxX - minX;
    const formBox = this._getFocusedFormBox();

    // 分成左 / 中 / 右三段均衡采样，优先大跨度散步，避免始终蜗居于屏幕一侧
    const bands = [
      [minX, minX + span * 0.34],
      [minX + span * 0.32, minX + span * 0.68],
      [minX + span * 0.66, maxX],
    ];
    // 偏好当前不在的那两个区段
    const curRatio = span > 0 ? (this.walker.feetX - minX) / span : 0.5;
    const curBand = curRatio < 0.34 ? 0 : curRatio < 0.67 ? 1 : 2;
    const bandEntries = [0, 1, 2]
      .filter((b) => b !== curBand)
      .map((b) => ({ item: b, weight: 1 / (1 + (this._groundBandVisits[b] || 0) * 1.4) }));

    for (let attempt = 0; attempt < 18; attempt++) {
      const bandIdx = attempt < 12 ? (pickWeighted(bandEntries) ?? 0) : Math.floor(Math.random() * 3);
      const [bMin, bMax] = bands[bandIdx];
      const candidate = randRange(bMin, bMax);
      if (attempt < 11 && Math.abs(candidate - this.walker.feetX) < minDistFromCurrent) continue;
      if (this.perception.isPointBlocked(candidate, m.groundY - 24, 16, 16)) continue;
      if (this.perception.isHorizontalSegmentBlocked(this.walker.feetX, candidate, m.groundY, 14, 16)) continue;
      if (formBox && m.groundY >= formBox.top && m.groundY - 110 <= formBox.bottom && this._isXInsideBox(candidate, formBox)) {
        continue;
      }
      this._groundBandVisits[bandIdx] = (this._groundBandVisits[bandIdx] || 0) + 1;
      return candidate;
    }

    if (formBox) {
      if (m.vw - formBox.right >= 60) return clamp(formBox.right + 42, minX, maxX);
      if (formBox.left >= 60) return clamp(formBox.left - 42, minX, maxX);
    }
    return clamp(this.walker.feetX < m.vw * 0.5 ? maxX - 24 : minX + 24, minX, maxX);
  }

  _collectCandidatePlatforms(includeExcursion = false) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const inView = [];
    const excursion = [];

    for (const p of this.perception.platforms) {
      const r = this.perception.getViewportRect(p, true);
      if (!r || r.width < 56) continue;
      const cx = r.left + r.width * 0.5;
      if (cx < m.minGroundX || cx > m.maxGroundX) continue;
      if (this.perception.isPointBlocked(cx, r.top, 12, 8)) continue;
      if (formBox && (this._doesRectOverlapBox(r, formBox) || this._isXInsideBox(cx, formBox))) continue;

      if (r.top >= 72 && r.top <= m.vh - 42) {
        // Reachable honestly from the ground: climb a visible wall
        // whose bottom is in latch range, or a short jump onto the
        // top. Text tops qualify by jump/drop only, never by climbing
        // an invisible side.
        if (!this.walker.canReachPlatform(p)) continue;
        inView.push({ plat: p, rect: r, isExcursion: false });
      } else if (includeExcursion && ((r.top > m.vh - 42 && r.top <= m.vh + 680) || (r.top >= -340 && r.top < 72))) {
        excursion.push({ plat: p, rect: r, isExcursion: true });
      }
    }

    return { inView, excursion };
  }

  _pickVisitablePlatform(options = {}) {
    const { allowExcursion = false, forceInViewOnly = false } = options;
    const sleepProfile = this._getSleepProfile();

    // 若视口外（以下方为主）仍有尚未见过的台沿类型，适当提高外出探索机会以覆盖全页多样台沿
    const canExploreFar =
      !forceInViewOnly &&
      !sleepProfile.isNight &&
      !this._excursionActive &&
      this._platformVisitCounts.size >= 1 &&
      this._elapsed - this._lastExcursionAt >= 16 &&
      (allowExcursion || this._kindVisitCounts.size < 4 || Math.random() < 0.42);

    const { inView, excursion } = this._collectCandidatePlatforms(canExploreFar);

    let pool = inView.slice();
    if (canExploreFar && excursion.length) {
      const m = this.walker.getMetrics();
      const belowExcursion = excursion.filter((x) => x.rect && x.rect.top > m.vh - 42);
      const farPool = belowExcursion.length ? belowExcursion : excursion;
      const unvisitedKindFar = farPool.filter((x) => (this._kindVisitCounts.get(x.plat.kind) || 0) === 0);
      const unvisitedFar = farPool.filter((x) => (this._platformVisitCounts.get(x.plat.id) || 0) === 0);
      if (unvisitedKindFar.length) {
        pool = pool.concat(unvisitedKindFar);
      } else if (unvisitedFar.length) {
        pool = pool.concat(unvisitedFar);
      } else if (inView.length <= 4) {
        pool = pool.concat(farPool);
      }
    }

    if (!pool.length) return null;

    // 强防重复与 A-B-A-B 往复消除（同时作用于具体平台 ID 与平台类型 kind）
    const recentIds = this._recentPlatformIds;
    const recentLen = recentIds.length;
    const lastId = recentLen >= 1 ? recentIds[recentLen - 1] : null;
    const prevId = recentLen >= 2 ? recentIds[recentLen - 2] : null;

    const recentKinds = this._recentPlatformKinds;
    const kindLen = recentKinds.length;
    const lastKind = kindLen >= 1 ? recentKinds[kindLen - 1] : null;
    const prevKind = kindLen >= 2 ? recentKinds[kindLen - 2] : null;

    const nonRepeatPool = pool.length > 1 && lastId ? pool.filter((x) => x.plat.id !== lastId) : pool;
    const nonAbabIdPool = prevId ? nonRepeatPool.filter((x) => x.plat.id !== prevId) : nonRepeatPool;
    const idCandidates = nonAbabIdPool.length ? nonAbabIdPool : nonRepeatPool;

    // 当可选池中有可打破 kindA -> kindB -> kindA 或连续同类的平台时，先排除会形成类型两点往复的候选
    const kindAltCandidates = idCandidates.filter((x) => x.plat.kind !== lastKind && x.plat.kind !== prevKind);
    const kindDiffLastCandidates = idCandidates.filter((x) => x.plat.kind !== lastKind);
    const activePool =
      kindAltCandidates.length
        ? kindAltCandidates
        : kindDiffLastCandidates.length
          ? kindDiffLastCandidates
          : idCandidates;

    const totalVisits = Array.from(this._platformVisitCounts.values()).reduce((a, b) => a + b, 0);
    const hasLowShareAlt = activePool.some((x) => {
      const v = this._platformVisitCounts.get(x.plat.id) || 0;
      return totalVisits < 4 || v / totalVisits < 0.21;
    });
    const scored = [];

    for (const item of activePool) {
      const { plat, isExcursion } = item;
      const idx = recentIds.lastIndexOf(plat.id);

      let weight = 1.0;
      if (idx !== -1) {
        const distFromMostRecent = recentLen - 1 - idx;
        if (distFromMostRecent === 1) weight *= 0.02;
        else if (distFromMostRecent === 2) weight *= 0.14;
        else if (distFromMostRecent === 3) weight *= 0.36;
        else weight *= 0.65;
      }

      const visits = this._platformVisitCounts.get(plat.id) || 0;
      const share = totalVisits >= 4 ? visits / totalVisits : 0;
      weight /= 1 + visits * 2.2;
      if (visits === 0) weight *= 3.6;
      if (hasLowShareAlt && visits >= 2 && share >= 0.21) {
        weight *= 0.015;
      } else if (visits >= 2 && share >= 0.16) {
        weight *= 0.2;
      }

      // 类型维度强多样化：未去过的类型大幅加权，最近高频类型按访问数与近度衰减
      const kindVisits = this._kindVisitCounts.get(plat.kind) || 0;
      if (kindVisits === 0) {
        weight *= 6.5;
      } else {
        weight /= 1 + kindVisits * 1.4;
      }
      if (lastKind && plat.kind === lastKind) {
        weight *= 0.12;
      } else if (prevKind && plat.kind === prevKind) {
        weight *= 0.28;
      }

      // 轻量伴读好奇心：用户鼠标近期在某安全元素附近阅读停留时，微幅倾向探访该区域未访问平台
      if (
        this._lastPointerX !== null &&
        this._lastPointerY !== null &&
        this._userIdleTime >= 1.5 &&
        this._userIdleTime <= 28 &&
        !isExcursion &&
        item.rect
      ) {
        const pCx = item.rect.left + item.rect.width * 0.5;
        if (Math.abs(pCx - this._lastPointerX) <= 220 && Math.abs(item.rect.top - this._lastPointerY) <= 160 && (visits === 0 || idx === -1)) {
          weight *= 1.65;
        }
      }

      if (isExcursion && kindVisits === 0) weight *= 1.4;
      else if (isExcursion) weight *= 0.85;
      if (this._favoriteKind && plat.kind === this._favoriteKind) weight *= 1.28;
      scored.push({ item, weight: Math.max(0.01, weight) });
    }

    if (!scored.length) {
      return activePool[0];
    }
    return pickWeighted(scored);
  }

  _isPlatformOverused(platId, platKind = null) {
    if (!platId) return false;
    const visits = this._platformVisitCounts.get(platId) || 0;
    const total = Array.from(this._platformVisitCounts.values()).reduce((a, b) => a + b, 0);
    const share = total >= 4 ? visits / total : 0;
    if (this._recentPlatformIds.slice(-4).includes(platId) || (visits >= 2 && share >= 0.2)) {
      return true;
    }
    if (platKind) {
      const kLen = this._recentPlatformKinds.length;
      const lastK = kLen >= 1 ? this._recentPlatformKinds[kLen - 1] : null;
      const prevK = kLen >= 2 ? this._recentPlatformKinds[kLen - 2] : null;
      if (platKind === lastK || platKind === prevK) return true;
    }
    return false;
  }

  _pickSafeClimbDownSide(plat, rect) {
    const m = this.walker.getMetrics();
    const gap = typeof this.walker.getWallGapPx === 'function' ? this.walker.getWallGapPx() : 16;
    const cleanSides = [];

    for (const side of ['left', 'right']) {
      if (!this.walker.canClimbDownFromPlatform(side)) continue;
      const wallX = side === 'left' ? rect.left - gap : rect.right + gap;
      const catchLanding = this.perception.findLandingPlatform(wallX, rect.bottom - 2, m.groundY - 4, 8, plat.id);
      const catchPlat = catchLanding?.platform || null;
      const catchId = catchPlat?.id || null;
      if (!catchId || !this._isPlatformOverused(catchId, catchPlat.kind)) {
        cleanSides.push(side);
      }
    }
    return cleanSides.length ? pickRandom(cleanSides) : null;
  }

  _pickSafeEdgeDir(plat, rect) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const options = [];

    for (const dir of [-1, 1]) {
      const dropX = dir > 0 ? rect.right + 16 : rect.left - 16;
      if (dropX < m.minGroundX || dropX > m.maxGroundX) continue;
      if (this.perception.isPointBlocked(dropX, rect.top + 80, 14, 18)) continue;
      if (this.perception.isPointBlocked(dropX, m.groundY - 20, 14, 18)) continue;
      if (formBox && this._isXInsideBox(dropX, formBox)) continue;

      // 检查走下该侧边缘是否直接落在近期高频反复踩中的下方台面上（如 Hero 大图）
      const catchLanding = this.perception.findLandingPlatform(dropX, rect.top + 4, m.groundY - 4, 8, plat.id);
      const catchPlat = catchLanding?.platform || null;
      options.push({ dir, catchPlat, catchOverused: Boolean(catchPlat && this._isPlatformOverused(catchPlat.id, catchPlat.kind)) });
    }
    if (!options.length) return null;
    const clean = options.filter((o) => !o.catchOverused);
    if (clean.length) return pickRandom(clean);
    return pickRandom(options);
  }

  /**
   * 外部通知：用户手动触发拖拽/点击
   */
  notifyUserInteract(phase, type = 'drag', meta = null) {
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    if (phase === 'tick' && type === 'pet') {
      if (this._isFormActive() || this.state === 'yielding_form' || this.state === 'yielding_modal' || this.state === 'sleeping') return;
      this.drives.mood = clamp(this.drives.mood + 0.04, 0, 1);
      this.drives.affinity = clamp(this.drives.affinity + 0.015, 0, 1);
      this._setMoodExpr(this.drives.affinity > 0.65 ? 'shy' : 'happy', 1.8, 'content');
      return;
    }
    if (phase === 'scroll_react') {
      if (this._isFormActive() || this.state === 'yielding_form' || this.state === 'yielding_modal' || this.state === 'sleeping') {
        return;
      }
      this.drives.curiosity = clamp(this.drives.curiosity + 0.08, 0, 1);
      this._setMoodExpr('surprised', 0.9, 'thinking');
      if (this.state === 'platform_stay' || this.state === 'ground_idle' || this.state === 'ground_walk') {
        this._cooldownUntil = Math.max(this._cooldownUntil, this._elapsed + 1.05);
        this._setState('paused', coreT('brain.afterInteract'), 1.05);
      }
      return;
    }
    if (phase === 'start') {
      this.walker.cancelWalk();
      if (this.state === 'sleeping') {
        this._sleepSubPhase = 'approach';
      }
      if (!this._isFormActive() && this.state !== 'yielding_form') {
        this._setMoodExpr('surprised', 1.2, 'neutral');
        this._setState('paused', coreT('brain.beingHeld'), 0);
      }
      return;
    }
    if (this._isFormActive() || meta?.wasCoverEyes) {
      if (this.state !== 'yielding_form') {
        this._onFormFocused();
      } else {
        this._stepYieldingForm();
      }
      return;
    }
    this._interactionsCount += 1;
    if (meta?.annoyed) {
      this.drives.mood = clamp(this.drives.mood - 0.14, 0.1, 1);
      this._setMoodExpr('display', 2.4, 'angry');
      if (this.speechEnabled && this.bubble) {
        const vp = typeof this.walker.getViewportFeet === 'function'
          ? this.walker.getViewportFeet()
          : { x: this.walker.feetX, y: this.walker.feetY };
        this.bubble.show('…！', this.walker.slotEl || { x: vp.x, y: vp.y - 104 }, 1100);
      }
    } else {
      this.drives.mood = clamp(this.drives.mood + 0.08, 0, 1);
      this.drives.affinity = clamp(this.drives.affinity + 0.025, 0, 1);
      this._setMoodExpr(type === 'click' ? 'happy' : 'content', 2.0, 'content');
    }
    this._flushMemory();
    if (meta?.wasSleeping) {
      this._sleepSubPhase = 'approach';
      this._energy = Math.max(this._energy, 0.56);
      this._happyWakeTimer = 2.0;
      this._justWoke = true;
      this._routineQueue = ['yawn_stretch', 'look_around'];
    }
    const cool = type === 'click' ? 3.0 : 3.2;
    this._cooldownUntil = this._elapsed + cool;
    this._setState('paused', coreT(meta?.wasSleeping ? 'brain.wokenByTap' : 'brain.afterInteract'), cool);
    if (type === 'click' && this.skillsEnabled && !this._reducedMotion) {
      const nowMs = performance.now();
      this._petClickTimes = this._petClickTimes.filter((t) => nowMs - t <= 2500);
      this._petClickTimes.push(nowMs);
      if (this._petClickTimes.length >= 3 && Math.random() < 0.35) {
        this._petClickTimes = [];
        clearTimeout(this._clickCastTimer);
        this._clickCastTimer = setTimeout(() => this.castSkill(null, null, { source: 'click' }), 380);
      }
    }
  }

  /**
   * 外部通知：用户点击页脚指引按钮或点击绿色平台（手动命令绝对优先）
   */
  notifyManualCommand(label = coreT('brain.manualDefault'), holdSec = 4.6) {
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    this.walker.cancelWalk(true);
    this.walker.abortClimbApproach();
    this._excursionActive = false;
    this._offscreenSince = null;
    this._cooldownUntil = this._elapsed + holdSec;
    this._lastVisitAt = this._elapsed;
    this._setState('paused', coreT('brain.runningCmd', { label }), holdSec);
  }

  start() {
    this.walker.setAutoPatrol(false);

    const markUserActive = () => {
      this._lastUserActivityAt = performance.now();
      this._userIdleTime = 0;
      // 若白天仅因长时无人操作准备或正在小憩，用户一有交互即温和恢复清醒
      if (this.state === 'sleeping' && this._isAmbientDayNap && this._sleepSubPhase === 'sleeping') {
        this._sleepSubPhase = 'waking';
        this._stateTimer = 1.0;
        this.pet.wake();
      } else if (this.state === 'going_to_sleep' && !this._getSleepProfile().isNight) {
        this.walker.cancelWalk(true);
        this._sleepSubPhase = 'approach';
        this._isAmbientDayNap = false;
        this._enterGroundIdle(2.2);
      }
    };

    const onPointerMove = (e) => {
      this._lastPointerX = e.clientX;
      this._lastPointerY = e.clientY;
      markUserActive();
    };

    const onScroll = () => {
      const curSy = window.scrollY || 0;
      if (Math.abs(curSy - this._lastScrollY) >= 48) {
        this._lastScrollY = curSy;
        this._userScrolledAt = this._elapsed;
      }
      // 滚走页面时保持原有交互活跃更新，但不清零已累计的离线看门狗，避免慢速连续滚动拖延回归
      this._lastUserActivityAt = performance.now();
      this._userIdleTime = 0;
    };

    const onFocusIn = (e) => {
      markUserActive();
      if (!isFormOrZoneTarget(e.target)) return;
      this._focusedInput = e.target;
      this._focusGraceUntil = performance.now() + 260;
      this._onFormFocused();
    };

    const onFocusOut = (e) => {
      const next = e.relatedTarget;
      if (next && isFormOrZoneTarget(next)) {
        this._focusedInput = next;
        this._focusGraceUntil = performance.now() + 220;
      } else if (this._focusedInput) {
        this._focusedInput = null;
        this._focusGraceUntil = performance.now() + 180;
      }
    };

    const onMotionChange = (e) => {
      this._reducedMotion = Boolean(e.matches);
      if (this._reducedMotion) {
        this.walker.cancelWalk(true);
        this.walker.abortClimbApproach();
        this._excursionActive = false;
        this._offscreenSince = null;
        this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
        this._setState('ground_idle', coreT('brain.calmIdle'), 0);
      } else {
        this._enterGroundIdle(2.2);
      }
    };
    if (this._motionMql) {
      if (typeof this._motionMql.addEventListener === 'function') {
        this._motionMql.addEventListener('change', onMotionChange);
      } else if (typeof this._motionMql.addListener === 'function') {
        this._motionMql.addListener(onMotionChange);
      }
    }

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('pointerdown', markUserActive, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('wheel', markUserActive, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', markUserActive, { passive: true });

    this._bound = [
      () => document.removeEventListener('focusin', onFocusIn, true),
      () => document.removeEventListener('focusout', onFocusOut, true),
      () => window.removeEventListener('pointerdown', markUserActive),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => window.removeEventListener('wheel', markUserActive),
      () => window.removeEventListener('scroll', onScroll),
      () => window.removeEventListener('keydown', markUserActive),
      () => {
        if (this._motionMql) {
          if (typeof this._motionMql.removeEventListener === 'function') this._motionMql.removeEventListener('change', onMotionChange);
          else if (typeof this._motionMql.removeListener === 'function') this._motionMql.removeListener(onMotionChange);
        }
      },
    ];

    ACTIVE_BRAINS.add(this);
    this._lastTs = performance.now();
    this._record('init', coreT('brain.brainReady'));
    if (this.walker.mode === 'platform' && this.autonomy && !this._reducedMotion) {
      this._enterPlatformStay();
    }
    if (this._prevLastSeenAt > 0 && Date.now() - this._prevLastSeenAt >= 3600_000 && !this._reducedMotion) {
      this.drives.mood = clamp(this.drives.mood + 0.08, 0.2, 1);
      this._setMoodExpr('happy', 3.4);
      this.pet.setPose(this.platformOnly ? 'puff' : 'wave');
      if (this.speechEnabled && this.bubble) {
        const vp = typeof this.walker.getViewportFeet === 'function'
          ? this.walker.getViewportFeet()
          : { x: this.walker.feetX, y: this.walker.feetY };
        this.bubble.show('♪', this.walker.slotEl || { x: vp.x, y: vp.y - 104 }, 1400);
      }
    }
    this._flushMemory(true);

    const tick = (now) => {
      const dt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;
      this.step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  _pickVisibleFormYieldX(info, m) {
    const box = info.isLongOrWideForm ? info.rowBox : info.box;
    const minX = m.minGroundX;
    const maxX = m.maxGroundX;
    const rightSpace = m.vw - box.right;
    const leftSpace = box.left;

    const candidates = [];
    if (rightSpace >= 52) {
      const rx = clamp(box.right + 44, minX, maxX);
      if (!this.perception.isPointBlocked(rx, m.groundY - 24, 16, 16)) candidates.push(rx);
    }
    if (leftSpace >= 52) {
      const lx = clamp(box.left - 44, minX, maxX);
      if (!this.perception.isPointBlocked(lx, m.groundY - 24, 16, 16)) candidates.push(lx);
    }

    if (candidates.length) {
      candidates.sort((a, b) => Math.abs(a - this.walker.feetX) - Math.abs(b - this.walker.feetX));
      return candidates[0];
    }

    // 若整行也几乎占满屏幕宽度，退到当前聚焦输入框之外、视口边缘清晰可见的一侧
    const ib = info.inputBox;
    const rEdge = clamp(ib.right + 44, minX, maxX);
    const lEdge = clamp(ib.left - 44, minX, maxX);
    const rOk = !this.perception.isPointBlocked(rEdge, m.groundY - 24, 14, 16);
    const lOk = !this.perception.isPointBlocked(lEdge, m.groundY - 24, 14, 16);
    if (rOk && lOk) return Math.abs(rEdge - this.walker.feetX) <= Math.abs(lEdge - this.walker.feetX) ? rEdge : lEdge;
    if (rOk) return rEdge;
    if (lOk) return lEdge;
    return this.walker.feetX <= info.midX ? minX + 12 : maxX - 12;
  }

  _isFormThreatAtGround(info, m) {
    if (this.perception.isPointBlocked(this.walker.feetX, m.groundY - 24, 16, 16)) return true;
    const avoidBox = info.isLongOrWideForm ? info.rowBox : info.box;
    const verticalClear = info.isLongOrWideForm && (m.groundY - 96 > info.inputRect.bottom);
    if (verticalClear) return false;
    return this._isXInsideBox(this.walker.feetX, avoidBox);
  }

  _applyPrivacyPose(info) {
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    const awayFacing = vp.x < info.midX ? -1 : 1;
    const facingChanged = this.walker.facing !== awayFacing || this._actorFacing() !== awayFacing;
    this.walker.facing = awayFacing;
    if (facingChanged) {
      this.pet.setFacing(awayFacing);
    }
    this.pet.setSpeed(0);

    const targetPose = info.sensitive ? 'cover_eyes' : 'sit';
    if (this._actorPose() !== targetPose) {
      this.pet.setPose(targetPose);
    }
    if (this._actorExpr() !== 'neutral') {
      this.pet.setExpression('neutral');
    }
    if (!info.sensitive) {
      this.pet.setLook(awayFacing * 86, -18);
    }
    this._setState(
      'yielding_form',
      coreT(info.sensitive ? 'brain.yieldPrivacy' : 'brain.yieldInput'),
      1.2
    );
  }

  _onFormFocused() {
    if (this.walker.mode === 'drag') return;
    this.walker.cancelWalk(true);
    this.walker.abortClimbApproach();
    this._excursionActive = false;
    this._offscreenSince = null;

    const info = this._inspectActiveForm();
    if (!info) return;
    // 敏感聚焦全程捂眼：逃逸行走也保持 cover_eyes，不被 stand 抢占（任务 31）
    this.walker.setWalkPoseOverride(info.sensitive ? 'cover_eyes' : null);

    const m = this.walker.getMetrics();
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    if (this.walker.mode === 'platform') {
      const plat = this.walker.anchorPlatform;
      const vr = plat ? this.perception.getViewportRect(plat, true) : null;
      const offscreen = !vr || vr.top < 44 || vr.top > m.vh - 10;
      const overlapsForm = vr && (this._doesRectOverlapBox(vr, info.box) || this._isXInsideBox(vp.x, info.box));

      // 若之前留在视口外或重叠表单区域，回归可见安全侧
      if (offscreen || overlapsForm) {
        if (this.platformOnly) {
          const safe = this.perception.platforms.find((p) => {
            const pr = this.perception.getViewportRect(p, true);
            return pr && pr.top >= 60 && pr.top <= m.vh - 30 && !this._doesRectOverlapBox(pr, info.box) && this.walker.canReachPlatform(p);
          });
          if (safe) this.walker.goToPlatform(safe);
          this._applyPrivacyPose(info);
          return;
        }
        this.walker.returnToGround(true);
        this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldAsideCover' : 'brain.yieldAside'), 1.2);
        return;
      }

      this._applyPrivacyPose(info);
      return;
    }

    if (this.walker.mode === 'ground') {
      if (!this._reducedMotion && this._isFormThreatAtGround(info, m)) {
        const escapeX = this._pickVisibleFormYieldX(info, m);
        if (Math.abs(escapeX - this.walker.feetX) > 12) {
          this.walker.walkToGroundX(escapeX, 94);
          this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldAwayCover' : 'brain.yieldFormInput'), 1.2);
          return;
        }
      }
      this._applyPrivacyPose(info);
      return;
    }

    this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldPrepPrivacy' : 'brain.yieldFormInput'), 1.2);
  }

  _stepYieldingForm() {
    if (this.walker.mode === 'drag') return;
    if (typeof this.walker.clearApproach === 'function') this.walker.clearApproach();
    if (
      typeof this.walker.isTransitBusy === 'function'
        ? this.walker.isTransitBusy()
        : (this.walker.mode === 'air' || this.walker.mode === 'jump' || this.walker.mode === 'climb')
    ) {
      return;
    }
    const info = this._inspectActiveForm();
    if (!info) return;
    this.walker.setWalkPoseOverride(info.sensitive ? 'cover_eyes' : null);

    const m = this.walker.getMetrics();
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    if (this.walker.mode === 'platform') {
      const plat = this.walker.anchorPlatform;
      const vr = plat ? this.perception.getViewportRect(plat, true) : null;
      const offscreen = !vr || vr.top < 44 || vr.top > m.vh - 10;
      const overlaps = vr && (this._doesRectOverlapBox(vr, info.box) || this._isXInsideBox(vp.x, info.box));
      if (offscreen || overlaps) {
        if (!this.platformOnly) {
          this.walker.returnToGround(true);
          return;
        }
      }
      const hasWalk = typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget();
      if (!hasWalk) {
        this._applyPrivacyPose(info);
      }
      return;
    }

    if (this.walker.mode === 'ground') {
      if (typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget()) return;
      if (!this._reducedMotion && this._isFormThreatAtGround(info, m)) {
        const escapeX = this._pickVisibleFormYieldX(info, m);
        if (Math.abs(escapeX - this.walker.feetX) > 14 && this.walker.walkToGroundX(escapeX, 94)) {
          return;
        }
      }
      this._applyPrivacyPose(info);
    }
  }

  _recoverFromFormYield() {
    this.walker.setWalkPoseOverride(null);
    this._focusedFormSensitive = false;
    this._focusedFormKind = null;
    this.walker.cancelWalk();
    if (!this.autonomy) {
      this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
      this._setState('ground_idle', coreT('brain.standBy'), 0);
    } else if (this.walker.mode === 'platform') {
      this._enterPlatformStay();
    } else {
      this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
      this._setState('ground_idle', coreT('brain.resumeNormal'), randRange(1.6, 2.8));
    }
  }

  _beginReturnToViewport(forceGround = false) {
    void forceGround;
    this._excursionActive = false;
    this._returningToViewport = true;
    this._returnStartedAt = this._elapsed;
    if (this.platformOnly) {
      const inViewChoice = this._pickVisitablePlatform({ forceInViewOnly: true });
      if (inViewChoice && this.walker.goToPlatform(inViewChoice.plat)) {
        this._setState('visiting_jump', coreT('brain.returnViewportGround'), 0);
        return true;
      }
      this._returningToViewport = false;
      return false;
    }
    // 移动纪律：回视口也老老实实走——在台上/墙上就爬下或走下边缘到
    // 地面（地面永远在视口内），绝不朝可见台长跳或瞬移钳位。
    if (this.walker.mode === 'platform' || this.walker.mode === 'climb') {
      this.walker.returnToGround(true);
      this._setState('leaving_plat', coreT('brain.returnViewportGround'), 0);
      return true;
    }
    if (this.walker.mode === 'ground') {
      const m = this.walker.getMetrics();
      const target = clamp(this.walker.feetX, m.minGroundX + 16, m.maxGroundX - 16);
      if (Math.abs(target - this.walker.feetX) > 6) this.walker.walkToGroundX(target, 72);
      this._setState('ground_walk', coreT('brain.returnViewportGround'), 2.4);
      return true;
    }
    // air/jump 已在空中，自然落地即回视口
    this._setState('leaving_plat', coreT('brain.returnViewportGround'), 0);
    return true;
  }

  step(dt) {
    if (!this.enabled || dt <= 0) return;
    this._elapsed += dt;
    this._userIdleTime = Math.max(0, (performance.now() - this._lastUserActivityAt) / 1000);

    // 定期同步页面模态遮罩层状态（兼容 CSS class / 无 mutation 的浮层切换）
    this._modalCheckAccum += dt;
    if (this._modalCheckAccum >= 0.35 && this.perception?.detectModalOverlay) {
      this._modalCheckAccum = 0;
      const ms = this.perception.detectModalOverlay();
      const prev = this.perception.modalState || { active: false, minZIndex: null };
      if (ms.active !== prev.active || ms.minZIndex !== prev.minZIndex) {
        this.perception.modalState = ms;
        if (typeof this.walker.syncModalOverlay === 'function') {
          this.walker.syncModalOverlay();
        }
      }
    }

    // 施法中：只响应打断（表单/弹窗/拖拽让路优先），其余行为暂停；
    // 接近阶段驱动宠物走/爬到目标旁边再释放
    if (this._casting) {
      if (this._isFormActive() || this.perception?.modalState?.active || this.walker.mode === 'drag') {
        this._cancelCast();
      } else if (this._casting.transit) {
        this._stepCastTransit(this._casting);
      }
      return;
    }

    // 减少动态效果模式：安分停在原地/角落，不漫游不跳跃，仍响应聚焦密码框捂眼礼貌
    if (this._reducedMotion) {
      if (this._isFormActive()) {
        if (this.state !== 'yielding_form') this._onFormFocused();
        else this._stepYieldingForm();
      } else if (this.state === 'yielding_form') {
        this._recoverFromFormYield();
      }
      return;
    }

    // 模态弹窗/全屏遮罩激活时：停止漫游、安静退守遮罩之下，弹窗关闭后恢复
    if (this.perception?.modalState?.active) {
      if (this.state !== 'yielding_modal') {
        this.walker.cancelWalk(true);
        this.walker.abortClimbApproach();
        this._setState('yielding_modal', coreT('brain.yieldModal'), 0);
      }
      // 持续状态 pose 每步重应用：进入时 busy（落地缓冲等）不再导致 sit 永久缺失
      if (!this.walker.isBusy() && this._actorPose() !== 'sit') {
        this.pet.setSpeed(0).setPose('sit').setExpression('neutral');
      }
      return;
    } else if (this.state === 'yielding_modal') {
      if (!this.autonomy) {
        this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
        this._setState('ground_idle', coreT('brain.standBy'), 0);
      } else if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._enterGroundIdle(randRange(2.0, 3.4));
      }
      return;
    }

    // 昼夜节律动态更新四维内驱 + 微表情余韵 + 同屏同伴社交感知
    const sleepProfile = this._getSleepProfile();
    this._updateDrives(dt, sleepProfile);
    if (this.walker.mode !== this._lastWalkerMode) {
      this._lastWalkerMode = this.walker.mode;
      if (this.walker.mode === 'jump') this._setMoodExpr('surprised', 0.55, 'focused');
      else if (this.walker.mode === 'climb') this._setMoodExpr('focused', 0.7, 'neutral');
    }
    this._maybeGreetPeer();
    this._flushMemory();

    // 越屏看门狗 & 慢/快滚随行回归：无论快滚还是慢滚阅读，宠物离屏超过阈值即自然回视口，但在打字/拖拽/让位/暂停时不打断
    const scrollAge = this._elapsed - this._userScrolledAt;
    const canReturnNow =
      !this._isFormActive() &&
      this.walker.mode !== 'drag' &&
      this.state !== 'yielding_form' &&
      this.state !== 'yielding_modal' &&
      this.state !== 'paused' &&
      this.state !== 'going_to_sleep' &&
      this.state !== 'sleeping';
    const scrolledOutToFollow =
      this.walker.mode === 'platform' &&
      scrollAge >= SCROLL_FOLLOW_DELAY_SEC &&
      scrollAge <= 8.0 &&
      !this._isPetInViewport(16, 56);
    // 持续滚动中：scrollAge 被滚动事件不断刷新，停滚随行路径永远不触发，
    // 只能等看门狗——长页连续滚动时宠物被留在屏外数秒。离屏满 1.5s 且
    // 仍在滚动即提前回归（含越屏探索停留：用户已滚走，探索让位于跟随）。
    const scrollingNow = scrollAge <= 0.6;

    if (!this._isPetInViewport(16, 56) && this.walker.mode !== 'drag') {
      if (this._offscreenSince === null) this._offscreenSince = this._elapsed;
      const offscreenElapsed = this._elapsed - this._offscreenSince;
      const inActiveExcursionStay = this._excursionActive && this.state === 'platform_stay' && offscreenElapsed < OFFSCREEN_WATCHDOG_SEC;
      const scrollDrivenReturn =
        scrollingNow &&
        this.state !== 'visiting_jump' &&
        offscreenElapsed >= OFFSCREEN_SCROLL_RETURN_SEC;
      // 离屏硬期限（护栏 census）：软回归被 canReturnNow/_returningToViewport
      // 挡住的成员里，paused（快滚 startle 可被连续滚动反复刷新）、
      // leaving_plat（step_to_edge/walkOffEdge 以 ~62px/s 横穿宽平台可达
      // 十余秒，且位置在动、transit 无进展看门狗不触发——2026-12-12 soak
      // 深色页 depth-50 离屏 13s 即此）、visiting_jump 的 approach 横穿、
      // 已发起回归的 approach 横穿，时长都无上界。离屏满看门狗时限即
      // 强制回归，绕过上述软护栏；仅豁免用户正持有/交互（drag 已在外层
      // 排除、表单聚焦、模态让位）与睡眠（going_to_sleep/sleeping 本身
      // 有界，醒后软回归接管）。已在 jump/air 中回归的不重复触发（有界
      // ~1.1s）；approach 横穿超过 1.5s 仍离屏则放弃跳台、直接落回地面，
      // 避免反复重发起 approach 原地打转。
      const hardReturnExempt =
        this._isFormActive() ||
        this.state === 'yielding_form' ||
        this.state === 'yielding_modal' ||
        this.state === 'going_to_sleep' ||
        this.state === 'sleeping';
      const returnInFlight =
        this._returningToViewport &&
        (typeof this.walker.isInFlightTransit === 'function'
          ? this.walker.isInFlightTransit()
          : (this.walker.mode === 'jump' || this.walker.mode === 'air' || this.walker.mode === 'climb' || this.walker.walkingOffEdge));
      const returnApproachStale =
        this._returningToViewport &&
        !returnInFlight &&
        this._returnStartedAt !== null &&
        this._elapsed - this._returnStartedAt >= 1.5;
      if (
        offscreenElapsed >= OFFSCREEN_WATCHDOG_SEC &&
        !hardReturnExempt &&
        !returnInFlight &&
        (!this._returningToViewport || returnApproachStale)
      ) {
        this._beginReturnToViewport(returnApproachStale);
        return;
      }
      if (
        canReturnNow &&
        !this._returningToViewport &&
        (
          scrollDrivenReturn ||
          (
            !inActiveExcursionStay &&
            this.state !== 'leaving_plat' &&
            (
              (this.state !== 'visiting_jump' && scrolledOutToFollow) ||
              offscreenElapsed >= OFFSCREEN_WATCHDOG_SEC
            )
          )
        )
      ) {
        this._beginReturnToViewport();
        return;
      }
    } else if (scrolledOutToFollow && canReturnNow && !this._returningToViewport && !this.walker.isBusy()) {
      this._beginReturnToViewport();
      return;
    } else {
      this._offscreenSince = null;
      if (this.state !== 'visiting_jump' && this.state !== 'leaving_plat') {
        this._returningToViewport = false;
      }
    }

    // 0. transit 无进展看门狗：visiting_*/leaving_plat 依赖 walker 推进，
    // 目标不可达/布局变化等任何原因使位置长时间不动时，放弃在途移动回到
    // 可决策状态，保证这些状态必终止（曾因贴边平台墙面超出地面可达界，
    // approach_ground 原地卡死 visiting_climb 整轮 soak）。
    // 豁免：拖拽（用户持有）、表单聚焦（避让优先）、显式无限攀爬暂停
    // （pauseClimb(0)，dir=0 且无 holdTimer——调用方有意停住）。
    if (this.state === 'visiting_jump' || this.state === 'visiting_climb' || this.state === 'leaving_plat') {
      const explicitClimbHold = typeof this.walker.isManualClimbHold === 'function' && this.walker.isManualClimbHold();
      if (this.walker.mode === 'drag' || explicitClimbHold || this._isFormActive()) {
        this._transitStillSince = null;
      } else if (
        this._transitLastX === null ||
        Math.abs(this.walker.feetX - this._transitLastX) >= 2 ||
        Math.abs(this.walker.feetY - this._transitLastY) >= 2
      ) {
        this._transitLastX = this.walker.feetX;
        this._transitLastY = this.walker.feetY;
        this._transitStillSince = this._elapsed;
      } else if (this._elapsed - this._transitStillSince >= TRANSIT_STILL_WATCHDOG_SEC) {
        this._transitStillSince = null;
        this._transitLastX = null;
        this._transitLastY = null;
        this._climbPausedOnce = false;
        this._excursionActive = false;
        const mode = this.walker.abortTransit();
        if (mode === 'platform') {
          this._enterPlatformStay();
        } else if (mode === 'ground') {
          this._enterGroundIdle(randRange(2.2, 3.8));
        } else {
          // 空中落回地面，借 leaving_plat 的着陆衔接进 ground_idle
          this._setState('leaving_plat', coreT('brain.backToGround'), 0);
        }
        return;
      }
    } else {
      this._transitStillSince = null;
      this._transitLastX = null;
      this._transitLastY = null;
    }

    // 1. 若用户拖拽、跳跃、攀爬或空中下落中，行为大脑保持让位；若正在表单/隐私区聚焦中且已着地，不被落地缓冲延迟避让
    const isTransitBusy = typeof this.walker.isTransitBusy === 'function'
      ? this.walker.isTransitBusy()
      : (this.walker.mode === 'drag' || this.walker.mode === 'air' || this.walker.mode === 'jump' || this.walker.mode === 'climb');
    if (isTransitBusy || (this.walker.isBusy() && !this._isFormActive())) {
      if ((this.state === 'visiting_jump' || this.state === 'visiting_climb') && this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (
        this.state === 'visiting_climb' &&
        this.walker.mode === 'climb' &&
        !this._climbPausedOnce &&
        typeof this.walker.tryMidClimbPause === 'function' &&
        this.walker.tryMidClimbPause(0.62, 0.25, 0.85)
      ) {
        this._climbPausedOnce = true;
      }
      return;
    }

    // 2. 醒来后的开心过渡缓冲
    if (this._happyWakeTimer > 0) {
      this._happyWakeTimer -= dt;
      if (this._happyWakeTimer <= 0) {
        this.pet.setExpression('neutral');
      }
    }

    // 3. 若处于暂停 / 手动命令冷却期内，等待恢复
    if (this.state === 'paused') {
      if (this._elapsed >= this._cooldownUntil) {
        if (!this.autonomy) {
          this._setState('ground_idle', coreT('brain.standBy'), 0);
        } else if (this.walker.mode === 'platform') {
          this._enterPlatformStay();
        } else {
          this._enterGroundIdle(randRange(2.4, 4.0));
        }
      }
      return;
    }

    // 4. 用户正在表单内输入 -> 持续保持可见安全避让与隐私捂眼（硬性纪律：不随 autonomy 关闭）
    if (this._isFormActive()) {
      this._queuedManualCast = null;
      if (this.state !== 'yielding_form') {
        this._onFormFocused();
      } else {
        this._stepYieldingForm();
      }
      return;
    } else if (this.state === 'yielding_form') {
      this._recoverFromFormYield();
      return;
    }

    if (this._queuedManualCast) {
      const q = this._queuedManualCast;
      this._queuedManualCast = null;
      this.castSkill(q.id, q.target, q.opts);
      return;
    }

    // 若站长显式关闭自主行为，仅保留上述表单避让与拖拽让位
    if (!this.autonomy) return;

    // 技能自主调度（低频；活跃/首施延迟/每小时上限在 _maybeAutonomousCast 内）
    this._maybeAutonomousCast();
    if (this._casting) return;

    // 5. 若刚完成平台跳跃或攀爬到达，衔接进 platform_stay
    if (this.state === 'visiting_jump' || this.state === 'visiting_climb') {
      this._climbPausedOnce = false;
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._excursionActive = false;
        this._enterGroundIdle(randRange(2.2, 3.8));
      }
      return;
    }

    // 6. 正在走下边缘结束并着陆地面/下层台
    if (this.state === 'leaving_plat') {
      this._excursionActive = false;
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && this._isPetInViewport()) {
        this._beginGoingToSleep(sleepProfile);
      } else {
        this._enterGroundIdle(randRange(2.2, 3.8));
      }
      return;
    }

    // 7. 睡眠前奏（回地面 -> 找安心位置 -> 哈欠伸懒腰 -> 三段式入睡）
    if (this.state === 'going_to_sleep') {
      this._stepGoingToSleep(dt, sleepProfile);
      return;
    }

    // 8. 深度睡眠循环与定时苏醒
    if (this.state === 'sleeping') {
      this._stepSleeping(dt, sleepProfile);
      return;
    }

    // 9. 检查是否按当前昼夜作息进入休息
    if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && !this._excursionActive && this._isPetInViewport()) {
      if (!sleepProfile.ambientNapOnly || Math.random() < 0.08) {
        this._beginGoingToSleep(sleepProfile);
        return;
      }
    }

    // 10. 平台上停留序列
    if (this.state === 'platform_stay') {
      if (this.walker.mode !== 'platform') {
        this._excursionActive = false;
        this._enterGroundIdle(randRange(2.2, 3.6));
        return;
      }
      this._stepPlatformStay(dt);
      return;
    }

    // 11. 地面行走中
    if (this.state === 'ground_walk') {
      this._stateTimer -= dt;
      if (!(typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget()) || this._stateTimer <= 0) {
        this.walker.cancelWalk();
        this.pet.setSpeed(0).setPose('stand');
        this._chooseNextGroundAction();
      }
      return;
    }

    // 12. 地面待机结束 -> 自主决策下一段生活节拍
    this._stateTimer -= dt;
    if (this._stateTimer <= 0) {
      this._chooseNextGroundAction();
    }
  }

  _canPounceSafely(facing) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const fwdX = this.walker.feetX + facing * 64;
    if (fwdX < m.minGroundX + 12 || fwdX > m.maxGroundX - 12) return false;
    if (this.perception.isPointBlocked(fwdX, m.groundY - 24, 18, 16)) return false;
    if (formBox && this._isXInsideBox(fwdX, formBox)) return false;
    return true;
  }

  _pickGroundActionPose() {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const sleepProfile = this._getSleepProfile();

    // 先考虑当前面向能否安全扑击
    let pounceFacing = this.walker.facing || 1;
    if (!this._canPounceSafely(pounceFacing)) {
      pounceFacing = -pounceFacing;
    }
    const pounceSafe =
      !formBox &&
      this._energy >= 0.45 &&
      !sleepProfile.isNight &&
      this._canPounceSafely(pounceFacing);

    const candidates = ['stand', 'look_around', 'sit', 'groom', 'eat', 'bounce', 'yawn_stretch', 'wave', 'read'];
    if (pounceSafe) candidates.push('pounce');

    const recent = this._recentActions;
    const recentLen = recent.length;
    const weighted = [];

    for (const pose of candidates) {
      if (pose === this._lastGroundPose) continue;
      let w = 1.0;

      const idx = recent.lastIndexOf(pose);
      if (idx !== -1) {
        const dist = recentLen - 1 - idx;
        if (dist === 0) w *= 0.08;
        else if (dist <= 2) w *= 0.28;
        else w *= 0.55;
      }

      const count = this._actionCounts.get(pose) || 0;
      if (count === 0) w *= 2.4;
      else w /= 1 + count * 0.35;

      // 上下文自然串联倾向
      if (this._justWoke && pose === 'yawn_stretch') w *= 5.0;
      if (this._lastActionKey === 'eat' && pose === 'groom') w *= 4.6;
      if (pose === 'yawn_stretch' && (sleepProfile.isNight || this._energy < 0.48)) w *= 2.4;
      if ((pose === 'bounce' || pose === 'pounce') && this._energy > 0.65 && !sleepProfile.isNight) w *= 1.45;
      if (pose === 'stand') w *= 0.45;

      weighted.push({ item: { pose, pounceFacing }, weight: w });
    }

    const picked = pickWeighted(weighted) || { pose: 'look_around', pounceFacing: 1 };
    this._justWoke = false;
    return picked;
  }

  _enterGroundIdle(duration = 3.2) {
    const { pose, pounceFacing } = this._pickGroundActionPose();
    this._lastGroundPose = pose;
    this._recordAction(pose);

    if (pose === 'pounce') {
      this.walker.facing = pounceFacing;
      this.pet.setFacing(pounceFacing);
    }

    const actualDur =
      pose === 'yawn_stretch'
        ? 2.15
        : pose === 'pounce'
          ? 2.65
          : pose === 'bounce'
            ? randRange(2.6, 3.4)
            : pose === 'groom' || pose === 'eat'
              ? randRange(3.2, 4.4)
              : pose === 'read'
                ? randRange(3.4, 4.8)
                : pose === 'wave'
                  ? 2.4
                  : clamp(duration, 2.2, 4.6);

    const exprMap = {
      wave: 'happy',
      yawn_stretch: 'sleepy',
      sit: 'content',
      groom: 'content',
      eat: 'happy',
      bounce: 'happy',
      pounce: 'happy',
      read: 'thinking',
      look_around: 'neutral',
      stand: 'neutral',
    };
    const expr = exprMap[pose] || 'neutral';
    this.pet.setSpeed(0).setPose(pose).setExpression(expr);
    this._setState('ground_idle', coreT(IDLE_DETAIL_KEYS[pose] || 'brain.idleRest'), actualDur);
  }

  _beginVisitPlatform(plat, vr, preferClimb = null) {
    if (!plat || !vr) return false;
    if (hasBodyEffect(plat.el)) return false; // 本体效果在播的平台不作跳跃/攀爬目标
    const m = this.walker.getMetrics();
    const isOffscreen = vr.top < 72 || vr.top > m.vh - 42;
    const rise = m.groundY - vr.top;
    const climbOk = !isOffscreen && this.walker.canClimbToPlatform(plat);
    const pLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;

    const useClimb = !this.platformOnly && (preferClimb !== null ? preferClimb && climbOk : climbOk && (rise > 90 || Math.random() < 0.38));
    if (useClimb) {
      this._climbPausedOnce = false;
      if (this.walker.climbToPlatform(plat, { allowScroll: false })) {
        this._lastVisitAt = this._elapsed;
        this._recordAction('climb_platform');
        this._setState('visiting_climb', coreT('brain.climbPlat', { label: pLabel }), 0);
        return true;
      }
    }

    if (this.walker.goToPlatform(plat, { allowScroll: false, allowOffscreen: isOffscreen })) {
      this._lastVisitAt = this._elapsed;
      if (isOffscreen) {
        this._excursionActive = true;
        this._lastExcursionAt = this._elapsed;
      }
      this._recordAction('jump_platform');
      this._setState('visiting_jump', coreT(isOffscreen ? 'brain.explorePlat' : 'brain.hopPlat', { label: pLabel }), 0);
      return true;
    }
    return false;
  }

  _chooseNextGroundAction() {
    if (this.platformOnly && this.walker.mode === 'platform') {
      this._enterPlatformStay();
      return;
    }
    const sleepProfile = this._getSleepProfile();
    if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && !this._excursionActive && this._isPetInViewport()) {
      if (!sleepProfile.ambientNapOnly || Math.random() < 0.08) {
        this._beginGoingToSleep(sleepProfile);
        return;
      }
    }

    // 若有外部可选决策插件提供合理意图，优先走纪律审查执行
    if (this.decisionProvider) {
      try {
        const intent = this.decisionProvider(this.getDecisionContext());
        if (this.applyDecisionIntent(intent)) return;
      } catch (_) {}
    }

    const visitCool = this._platformVisitCounts.size < 3 ? 4.0 : 5.5;
    const canVisit = this._elapsed - this._lastVisitAt >= visitCool;
    const pickedVisit = canVisit ? this._pickVisitablePlatform() : null;

    // 地面日常与平台遍历均衡衔接：连续地面节拍 >=2 后优先上台沿，避免长期滞留地面
    const visitChance = this._consecutiveGroundBeats >= 2 ? 0.9 : 0.72;
    if (pickedVisit && Math.random() < visitChance) {
      if (this._beginVisitPlatform(pickedVisit.plat, pickedVisit.rect)) {
        this._consecutiveGroundBeats = 0;
        return;
      }
    }

    // 与“地面散步”和“地面多动作停留”交替进行，防止连续原地发呆或只反复走步
    const walkRecentCount = this._recentActions.slice(-2).filter((a) => a === 'walk').length;
    if (this.state !== 'ground_walk' && walkRecentCount === 0 && Math.random() < 0.72) {
      const targetX = this._pickSafeGroundX(20, 120);
      const spd = Math.round(randRange(32, 48));
      if (this.walker.walkToGroundX(targetX, spd)) {
        this._consecutiveGroundBeats += 1;
        this._recordAction('walk');
        this.pet.setExpression('neutral');
        this._setState('ground_walk', coreT('brain.patrolGround'), randRange(2.8, 4.8));
        return;
      }
    }

    this._consecutiveGroundBeats += 1;
    this._enterGroundIdle(randRange(2.0, 3.2));
  }

  _pickPlatformStayPose(plat) {
    if (this._routineQueue.length) {
      const queued = this._routineQueue.shift();
      const supported = Array.isArray(this.walker?.petPack?.supportedPoses) ? this.walker.petPack.supportedPoses : null;
      if (!supported || supported.includes(queued)) return queued;
    }
    const recent = this._recentActions;
    const recentLen = recent.length;
    const defaultPool = this.platformOnly
      ? ['sit', 'look', 'yawn', 'puff', 'stretch', 'scratch']
      : ['sit', 'groom', 'peek', 'look_around', 'read', 'wave', 'bounce'];
    const supported = Array.isArray(this.walker?.petPack?.supportedPoses) ? this.walker.petPack.supportedPoses : null;
    const filtered = supported ? defaultPool.filter((p) => supported.includes(p)) : defaultPool;
    const candidates = filtered.length ? filtered : defaultPool;
    const weighted = [];

    for (const pose of candidates) {
      let w = 1.0;
      const idx = recent.lastIndexOf(pose);
      if (idx !== -1) {
        const dist = recentLen - 1 - idx;
        if (dist === 0) w *= 0.1;
        else if (dist <= 2) w *= 0.35;
      }
      if ((this._actionCounts.get(pose) || 0) === 0) w *= 2.2;

      if ((plat.kind === 'code' || plat.kind === 'quote' || plat.kind === 'heading' || plat.kind === 'card') && (pose === 'read' || pose === 'look')) {
        w *= 2.4 * (0.6 + this.personality.studious);
      }
      if (this._lastActionKey === 'eat' && (pose === 'groom' || pose === 'scratch')) w *= 3.0;
      if ((pose === 'look' || pose === 'look_around' || pose === 'peek') && this.drives.curiosity > 0.6) w *= 1.65;
      if ((pose === 'sit' || pose === 'yawn') && this.drives.energy < 0.45) w *= 2.1;
      if ((pose === 'bounce' || pose === 'puff') && this.drives.mood > 0.72) w *= 1.45;
      if (pose === 'bounce' && this._energy < 0.45) w *= 0.25;
      if (pose === 'peek' && plat.width < 110) w *= 0.45;
      weighted.push({ item: pose, weight: w });
    }
    const chosen = pickWeighted(weighted) || candidates[0] || 'look_around';
    if (chosen === 'stretch' && candidates.includes('look')) {
      this._routineQueue.push('look');
      if (this.platformOnly && this.drives.curiosity > 0.65 && this.skillsEnabled) {
        this._routineQueue.push('skill:camo');
      }
    }
    return chosen;
  }

  _enterPlatformStay() {
    this._returningToViewport = false;
    this._consecutiveGroundBeats = 0;
    const plat = this.walker.anchorPlatform;
    if (!plat) {
      this._excursionActive = false;
      this._enterGroundIdle(2.8);
      return;
    }

    const m = this.walker.getMetrics();
    const vr = this.perception.getViewportRect(plat, true);
    const isOffscreen = !vr || vr.top < 56 || vr.top > m.vh - 42;
    if (isOffscreen) {
      this._excursionActive = true;
    }
    this._recordPlatformVisit(plat);

    // 若当前位于视口外（如首屏下方），仅作短暂 2.6~3.6s 好奇张望/阅读后立刻主动返回视口
    const stayTotal = isOffscreen ? randRange(2.6, 3.6) : randRange(4.8, 7.6);
    this._platformPhase = 'pose';
    this._platformSubTimer = isOffscreen ? stayTotal + 1 : Math.min(stayTotal * 0.52, randRange(3.2, 4.8));

    const pose = isOffscreen
      ? pickRandom(['peek', 'read', 'look_around'])
      : this._pickPlatformStayPose(plat);
    this._recordAction(pose);

    const exprMap = {
      read: 'thinking',
      sit: 'content',
      groom: 'content',
      peek: 'thinking',
      look_around: 'neutral',
      look: 'thinking',
      yawn: 'sleepy',
      puff: 'display',
      stretch: 'content',
      scratch: 'neutral',
      wave: 'happy',
      bounce: 'happy',
    };

    if (pose === 'peek' && vr) {
      const mid = plat.standMinOffset + (plat.standMaxOffset - plat.standMinOffset) * 0.5;
      const edgeFacing = this.walker.platformOffsetX >= mid ? 1 : -1;
      this.walker.facing = edgeFacing;
      this.pet.setFacing(edgeFacing);
    }

    this.pet.setSpeed(0).setPose(pose).setExpression(exprMap[pose] || 'neutral');
    const pLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;
    const act = coreT(PLATFORM_ACT_KEYS[pose] || 'brain.actDefault');
    this._setState('platform_stay', coreT('brain.stayFormat', { label: pLabel, act }), stayTotal);
  }

  _stepPlatformStay(dt) {
    this._stateTimer -= dt;
    this._platformSubTimer -= dt;

    if (this._stateTimer <= 0) {
      const plat = this.walker.anchorPlatform;
      const rect = plat ? this.perception.getViewportRect(plat, true) : null;
      const m = this.walker.getMetrics();
      const wasOffscreen = this._excursionActive || !rect || rect.top < 72 || rect.top > m.vh - 42;

      if (wasOffscreen) {
        this._beginReturnToViewport();
        return;
      }

      if (this.decisionProvider) {
        try {
          const intent = this.decisionProvider(this.getDecisionContext());
          if (intent && (intent.type === 'jump_platform' || intent.type === 'leave_platform') && this.applyDecisionIntent(intent)) {
            return;
          }
        } catch (_) {}
      }

      if (this.platformOnly) {
        const nextChoice = this._pickVisitablePlatform();
        if (nextChoice && nextChoice.plat.id !== plat?.id && this._beginVisitPlatform(nextChoice.plat, nextChoice.rect, false)) {
          return;
        }
        this._enterPlatformStay();
        return;
      }

      const rise = rect ? m.groundY - rect.top : 0;
      const safeClimbSide = plat && rect ? this._pickSafeClimbDownSide(plat, rect) : null;
      const safeEdge = plat && rect ? this._pickSafeEdgeDir(plat, rect) : null;

      if (safeClimbSide && (rise > 90 || Math.random() < 0.45)) {
        if (this.walker.climbDownFromPlatform(safeClimbSide)) {
          this._setState('leaving_plat', coreT('brain.climbDown'), 0);
          return;
        }
      }

      // 优先检查走下/爬下会否被正下方已经常去过的枢纽台面（如 Hero 大图）接住
      const directHopBias = (!safeEdge || safeEdge.catchOverused) ? 0.68 : 0.34;

      if (Math.random() < directHopBias) {
        const nextChoice = this._pickVisitablePlatform();
        if (nextChoice && nextChoice.plat.id !== plat?.id && this._beginVisitPlatform(nextChoice.plat, nextChoice.rect, false)) {
          return;
        }
      }

      if (safeEdge && !safeEdge.catchOverused && Math.random() < 0.68) {
        this.walker.walkOffEdge(safeEdge.dir);
        this._setState('leaving_plat', coreT('brain.stepOffLedge'), 0);
      } else {
        this.walker.returnToGround(false);
        this._setState('leaving_plat', coreT('brain.dropGround'), 0);
      }
      return;
    }

    if (this._platformSubTimer <= 0 && !(typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget())) {
      if (this.decisionProvider) {
        try {
          const intent = this.decisionProvider(this.getDecisionContext());
          if (intent && (intent.type === 'walk_platform' || intent.type === 'idle_action') && this.applyDecisionIntent(intent)) {
            return;
          }
        } catch (_) {}
      }
      const plat = this.walker.anchorPlatform;
      const span = plat ? plat.standMaxOffset - plat.standMinOffset : 0;
      if (this._platformPhase === 'pose' && span > 46) {
        this._platformPhase = 'stroll';
        this._platformSubTimer = randRange(2.0, 3.4);
        const dest = Math.random() < 0.45
          ? (this.walker.platformOffsetX < plat.standMinOffset + span * 0.5 ? plat.standMaxOffset - 4 : plat.standMinOffset + 4)
          : randRange(plat.standMinOffset + 6, plat.standMaxOffset - 6);
        this.walker.walkOnPlatformTo(dest, 28);
        this.pet.setExpression('neutral');
      } else {
        this._platformPhase = 'pose';
        this._platformSubTimer = Math.max(2.2, this._stateTimer);
        if (this._routineQueue[0] === 'skill:camo') {
          this._routineQueue.shift();
          if (plat && this.skillsEnabled && this.castSkill('camo', plat, { source: 'autonomous' })) {
            return;
          }
        }
        const nextPose = plat ? this._pickPlatformStayPose(plat) : pickRandom(['sit', 'groom', 'peek', 'look_around']);
        this._recordAction(nextPose);
        const exprMap = { sit: 'happy', groom: 'content', peek: 'thinking', look_around: 'neutral', read: 'thinking', wave: 'happy', bounce: 'happy' };
        this.pet.setSpeed(0).setPose(nextPose).setExpression(exprMap[nextPose] || 'neutral');
      }
    }
  }

  _beginGoingToSleep(sleepProfile = this._getSleepProfile()) {
    if (!this.platformOnly && this.walker.mode === 'platform') {
      this.walker.returnToGround();
    }
    this._isAmbientDayNap = !sleepProfile.isNight;
    this._sleepSubPhase = 'approach';
    this._setState('going_to_sleep', coreT(sleepProfile.isNight ? 'brain.sleepApproachNight' : 'brain.sleepApproachNap'), this.platformOnly ? 0.6 : 7.5);
  }

  _stepGoingToSleep(dt, sleepProfile) {
    if (!this.platformOnly && this.walker.mode !== 'ground') return;
    if (this.platformOnly && this.walker.isBusy()) return;

    if (this._sleepSubPhase === 'approach') {
      this._stateTimer -= dt;
      if (this.platformOnly || !(typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget()) || this._stateTimer <= 0) {
        this.walker.cancelWalk();
        if (!this.platformOnly) {
          const restX = this._pickSafeGroundX(48, 30);
          if (this._stateTimer > 1.5 && Math.abs(restX - this.walker.feetX) > 28) {
            this.walker.walkToGroundX(restX, 34);
            return;
          }
        }
        this._sleepSubPhase = 'yawn';
        this._stateTimer = 2.02;
        this._recordAction('yawn_stretch');
        this.pet.setSpeed(0).setPose('yawn_stretch').setExpression('sleepy');
        return;
      }
    }

    if (this._sleepSubPhase === 'yawn') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'sleeping';
        this._sleepElapsed = 0;
        this._sleepDuration = randRange(sleepProfile.sleepDurMin, sleepProfile.sleepDurMax);
        if (!sleepProfile.isNight) {
          this._lastDaytimeNapAt = this._elapsed;
        }
        this._recordAction('sleep');
        this.pet.setSpeed(0).setExpression('sleepy').sleep();
        this._setState('sleeping', coreT(sleepProfile.isNight ? 'brain.sleepNight' : 'brain.sleepNap'), this._sleepDuration);
      }
    }
  }

  _stepSleeping(dt, sleepProfile) {
    if (this._sleepSubPhase === 'waking') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'approach';
        this._isAmbientDayNap = false;
        this._justWoke = true;
        this._happyWakeTimer = 2.0;
        this.pet.setExpression('happy');
        this._enterGroundIdle(2.2);
      }
      return;
    }

    // 若调试/跨时间点切回白天且原本不是长睡模式或能量已充沛，自然醒来
    if (!sleepProfile.isNight && !this._isAmbientDayNap && this._sleepElapsed >= 3.0) {
      this._sleepSubPhase = 'waking';
      this._stateTimer = 1.2;
      this.pet.wake();
      return;
    }

    this._sleepElapsed += dt;
    if (this._sleepElapsed >= this._sleepDuration || (this._sleepElapsed >= (sleepProfile.isNight ? 20 : 8) && this._energy >= 0.94)) {
      this._sleepSubPhase = 'waking';
      this._stateTimer = 1.2;
      this.pet.wake();
    }
  }

  /* ==================== 技能系统 ==================== */

  _skillPool() {
    const pack = this.walker.petPack || {};
    const declared = Array.isArray(pack.skills) ? pack.skills : [];
    const valid = declared.filter((sk) => sk && typeof sk.id === 'string'
      && (PAGE_INTERACTIONS.includes(sk.interaction)
        || SKILL_ELEMENTS.includes(sk.element)
        || (this.skillPerformer && typeof sk.verb === 'string')));
    return valid.length ? valid : GENERIC_SKILLS;
  }

  getSkills() {
    return this._skillPool().map((sk) => ({
      ...sk,
      cooldownReady: this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0),
    }));
  }

  _skillText(skill, field) {
    const bag = skill[field] || {};
    const zh = pawgeI18n.getLocale && pawgeI18n.getLocale().startsWith('zh');
    return (zh ? bag['zh-CN'] || bag.en : bag.en || bag['zh-CN']) || skill.id;
  }

  _skillTargetOk(platOrEl) {
    if (!platOrEl) return null;
    const plat = platOrEl.nodeType === 1 ? this.perception.getPlatformByEl(platOrEl) : platOrEl;
    const el = platOrEl.nodeType === 1 ? platOrEl : platOrEl.el;
    if (!el || !el.isConnected) return null;
    if (el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return null;
    if (el.closest('[data-pawge-zone], [data-pawge-ignore], [aria-hidden="true"]')) return null;
    if (el.querySelector && el.querySelector('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return null;
    if (this.perception.classifyElement && this.perception.classifyElement(el).sensitive) return null;
    const ae = document.activeElement;
    if (ae && ae !== document.body && (ae === el || el.contains(ae))) return null;
    try { if (el.matches(':hover') || el.matches(':active')) return null; } catch (_) {}
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (rect.width < 24 || rect.height < 12) return null;
    if (cx < 4 || cx > vw - 4 || cy < 4 || cy > vh - 4) return null;
    const guess = (plat && plat.materialGuess)
      || inferMaterial(el, { kind: plat ? plat.kind : undefined, bias: (this.walker.petPack || {}).materialBias });
    return { plat: plat || null, el, rect, guess };
  }

  _skillCandidates() {
    const out = [];
    const seen = new Set();
    for (const plat of this.perception.platforms) {
      const cand = this._skillTargetOk(plat);
      if (cand) { out.push(cand); seen.add(cand.el); }
    }
    // 页面互动落在内容上：平台之外的标题/段落/列表/文章块也是候选
    // （划重点要一行字、摘字要一个标题），同样过禁区/交互/视口检查。
    try {
      const blocks = document.querySelectorAll(
        'h1, h2, h3, h4, p, li, blockquote, figcaption, article, section');
      const extras = [];
      for (const el of blocks) {
        if (extras.length >= 160) break;
        if (seen.has(el)) continue;
        if (el.closest('header, footer, nav, form, a, button, [data-pawge-zone], [data-pawge-ignore]')) continue;
        const text = (el.innerText || '').trim();
        if (text.length < 4) continue;
        const cand = this._skillTargetOk(el);
        if (cand) extras.push(cand);
      }
      extras.sort((a, b) => {
        const score = (c) => (/^H[1-6]$/.test(c.el.tagName) ? 3 : 0)
          + Math.min(c.rect.width, 640) / 320 + Math.min(c.rect.height, 240) / 240;
        return score(b) - score(a);
      });
      out.push(...extras.slice(0, 24));
    } catch (_) { /* 无 DOM 环境时只用平台候选 */ }
    return out;
  }

  _scoreSkillTarget(skill, cand) {
    // 页面互动先看内容是否成立（摘字要有字、折角要有够大的卡片），
    // 材质亲和只作次级偏好——技能的后果落在内容上，不是元素命中。
    const suitability = pageSkillSuitability(skillInteraction(skill), cand.el);
    if (suitability <= 0) return 0;
    let score = 0.3 + suitability + skillAffinity(skill.element, cand.guess) * 0.35;
    const pref = skill.targetPreference || {};
    if (Array.isArray(pref.materials) && pref.materials.includes(cand.guess.material)) score += 0.85;
    if (Array.isArray(pref.platformKinds) && cand.plat && pref.platformKinds.includes(cand.plat.kind)) score += 0.5;
    const platId = cand.plat ? cand.plat.id : null;
    const recentIdx = platId ? this._recentCastPlatformIds.lastIndexOf(platId) : -1;
    if (recentIdx !== -1) {
      const dist = this._recentCastPlatformIds.length - 1 - recentIdx;
      score *= dist === 0 ? 0.3 : dist === 1 ? 0.55 : 0.8;
    }
    if (cand.plat && this.walker.anchorPlatform && cand.plat.id === this.walker.anchorPlatform.id) score *= 0.55;
    // 后果要落在宠物“手边”才读作它做的事：距离惩罚要够强，
    // 否则技能总落在页面另一头，与宠物脱节（li 的核心批评）。
    const dx = cand.rect.left + cand.rect.width / 2 - this.walker.feetX;
    const dy = cand.rect.top + cand.rect.height / 2 - this.walker.feetY;
    // 纵向距离更“远”：宠物在地面时，头顶 500px 的标题后果再好看也与它脱节；
    // 同层/近层内容优先，宁可对脚边的段落做事。
    const dist = Math.hypot(dx, dy * 1.35);
    score *= 1 / (1 + Math.pow(dist / 400, 1.9));
    return Math.max(0, score);
  }

  _pickSkillAndTarget(skillId, candidates, ignoreCooldown = false) {
    const pool = this._skillPool().filter((sk) => ignoreCooldown || this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0));
    const skills = skillId ? pool.filter((sk) => sk.id === skillId) : pool;
    if (!skills.length || !candidates.length) return null;
    const entries = [];
    for (const skill of skills) {
      let best = 0;
      for (const cand of candidates) best = Math.max(best, this._scoreSkillTarget(skill, cand));
      if (best > 0) entries.push({ item: skill, weight: Math.max(0.05, (skill.weight || 1)) * best });
    }
    if (!entries.length) return null;
    const skill = skillId ? skills[0] : pickWeighted(entries);
    const targetEntries = candidates
      .map((cand) => ({ item: cand, weight: Math.pow(this._scoreSkillTarget(skill, cand), 2) }))
      .filter((e) => e.weight > 0);
    if (!targetEntries.length) return null;
    const target = pickWeighted(targetEntries);
    return target ? { skill, target } : null;
  }

  _canCastNow(isManual = false) {
    if (!this.skillsEnabled) return false;
    if (this._isFormActive()) return false;
    if (this.perception.modalState && this.perception.modalState.active) return false;
    if (this.walker.mode === 'drag') return false;
    if (isManual) return true;
    if (this._casting) return false;
    if (this.walker.mode !== 'ground' && this.walker.mode !== 'platform') return false;
    if (typeof this.walker.hasPendingTransit === 'function' && this.walker.hasPendingTransit()) return false;
    if (['sleeping', 'going_to_sleep', 'yielding_form', 'yielding_modal', 'visiting_jump', 'visiting_climb', 'leaving_plat'].includes(this.state)) {
      return false;
    }
    if (!this._isPetInViewport(48, 20)) return false;
    return true;
  }

  _bodyExemptEls() {
    if (typeof this.walker.getActivePlatformRefs === 'function') {
      return this.walker.getActivePlatformRefs();
    }
    return this.walker.anchorPlatform ? [this.walker.anchorPlatform] : [];
  }

  _showShoutBubble(skill) {
    if (!this.speechEnabled || this._reducedMotion || !this.bubble) return;
    const name = this._skillText(skill, 'name');
    const line = this._skillText(skill, 'line');
    const text = line && line !== name ? `${name} · ${line}` : name;
    const slot = this.walker.slotEl;
    if (slot) {
      this.bubble.show(text, slot, 1750);
      return;
    }
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    this.bubble.show(line || name, { x: vp.x, y: vp.y - 112 }, 1750);
  }

  _hideShoutBubble() {
    if (this.bubble) this.bubble.hide();
  }

  /**
   * 施放技能。id 省略时情境选技能；target 可为平台对象或 DOM 元素，省略时情境选目标。
   * 返回是否成功起手（目标内容不成立时中止，不进冷却、不触发 onSkill）。
   */
  castSkill(id = null, target = null, opts = {}) {
    const isManual = !opts?.source || opts.source === 'manual';
    if (!this._canCastNow(isManual)) return false;
    if (isManual) {
      this._queuedManualCast = null;
      if (this._casting) this._cancelCast();
      if (this.state === 'sleeping' || this.state === 'going_to_sleep') {
        if (typeof this.pet.wake === 'function') this.pet.wake();
      }
      if (this.walker.mode === 'air' || this.walker.mode === 'jump' || this.walker.mode === 'climb') {
        this._queuedManualCast = { id, target, opts };
        if (typeof this.walker.abortTransit === 'function') this.walker.abortTransit();
        return true;
      }
      if ((typeof this.walker.hasPendingTransit === 'function' && this.walker.hasPendingTransit())
        || ['visiting_jump', 'visiting_climb', 'leaving_plat'].includes(this.state)) {
        if (typeof this.walker.abortTransit === 'function') this.walker.abortTransit();
      }
    }
    let skill = null;
    let cand = null;
    if (this.skillPerformer) {
      const pool = this._skillPool().filter((sk) => isManual || this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0));
      skill = id
        ? (pool.find((sk) => sk.id === id || sk.verb === id) || null)
        : (pool.length ? pickRandom(pool) : null);
      if (!skill) return false;
      const plat = this.walker.anchorPlatform?._raw || this.walker.anchorPlatform || this.perception.platforms[0] || null;
      const targetEl = target?.nodeType === 1 ? target : (target?.el || plat?.el || document.body);
      const rect = targetEl ? targetEl.getBoundingClientRect() : { left: 0, top: 0, width: 100, height: 40 };
      const guess = (plat && plat.materialGuess) || inferMaterial(targetEl, { kind: plat?.kind });
      cand = { plat, el: targetEl, rect, guess };
    } else if (target) {
      cand = this._skillTargetOk(target);
      if (!cand) return false;
      const pool = this._skillPool().filter((sk) => isManual || this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0));
      if (id) {
        skill = pool.find((sk) => sk.id === id) || null;
        if (!skill) return false;
        if (pageSkillSuitability(skillInteraction(skill), cand.el) <= 0) return false;
      } else {
        const entries = pool
          .map((sk) => ({
            item: sk,
            weight: Math.max(0.05, sk.weight || 1) * this._scoreSkillTarget(sk, cand),
          }))
          .filter((e) => e.weight > 0);
        if (!entries.length) return false;
        skill = pickWeighted(entries);
        if (!skill) return false;
      }
    } else {
      const picked = this._pickSkillAndTarget(id, this._skillCandidates(), isManual);
      if (!picked) return false;
      skill = picked.skill;
      cand = picked.target;
    }

    const cast = {
      skill, cand, source: opts.source || 'manual',
      timers: [], handles: [], settled: false, cancelled: false, transit: null,
    };
    this._casting = cast;
    if (this.onCastChange) {
      try { this.onCastChange(this.skillPerformer ? (skill.verb || skill.id) : skill.id); } catch (_) {}
    }
    this.walker.cancelWalk();
    if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();

    if (this.skillPerformer) {
      this._setState('casting', coreT('brain.casting', { name: this._skillText(skill, 'name') }), 0);
      const started = this.skillPerformer.cast(skill, cand, {
        fxMode: this.skillEffects,
        reduced: this._reducedMotion,
        speech: this.speechEnabled,
        line: this._skillText(skill, 'line') || this._skillText(skill, 'name'),
        getLocale: () => (pawgeI18n.getLocale ? pawgeI18n.getLocale() : 'zh-CN'),
        onSettle: () => {
          if (this._casting === cast && !cast.settled) {
            this._settleCast(cast, 0);
          }
        },
        onComplete: () => {
          if (this._casting === cast) {
            if (!cast.settled) this._settleCast(cast, 0);
            this._finishCast(cast);
          }
        },
      });
      if (!started) {
        this._casting = null;
        if (this.onCastChange) { try { this.onCastChange(null); } catch (_) {} }
        if (this.autonomy && this.walker.mode === 'platform') this._enterPlatformStay();
        return false;
      }
      return true;
    }
    if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();
    const rect = cand.el.getBoundingClientRect();
    const facing = rect.left + rect.width / 2 >= this.walker.feetX ? 1 : -1;
    this.walker.facing = facing;
    this.pet.setFacing(facing);
    this.pet.setLook(facing * 80, clamp((rect.top - this.walker.feetY) / 4, -42, 42));
    this._setState('casting', coreT('brain.casting', { name: this._skillText(skill, 'name') }), 0);

    // 移动纪律：目标不在手边就先老老实实走/爬过去再施放，不隔空施法、
    // 不画牵引线。reduced-motion / skillEffects off 不旅行，原地温和处理。
    // 用边缘距离而不是中心距离：宽卡片中心远，但宠物站在它边上就是手边，
    // 不该为了“接近中心”再绕行几秒。后果锚点也随宠物侧取。
    const edgeDx = Math.max(rect.left - this.walker.feetX, 0, this.walker.feetX - rect.right);
    const edgeDy = Math.max(rect.top - this.walker.feetY, 0, this.walker.feetY - rect.bottom);
    const dist = Math.hypot(edgeDx, edgeDy);
    const onTarget = this.walker.mode === 'platform'
      && this.walker.anchorPlatform?.el === cand.el;
    if (!this._reducedMotion && this.skillEffects !== 'off' && !onTarget && dist > 285) {
      cast.transit = { startedAt: this._elapsed, leg: 'approach' };
      this.pet.setSpeed(0).setExpression('thinking').setPose('stand');
      return true;
    }
    this._beginCastRelease(cast);
    return true;
  }

  /** 接近阶段：下降→地面行走→（目标高且可爬时）爬上目标台，到达后释放 */
  _stepCastTransit(cast) {
    const { cand } = cast;
    const el = cand.el;
    const abort = () => {
      cast.transit = null;
      cast.settled = true;
      this.walker.cancelWalk(true);
      if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();
      this._finishCast(cast, true);
    };
    if (!el.isConnected || this._elapsed - cast.transit.startedAt > 18) { abort(); return; }
    try { if (el.matches(':hover') || el.matches(':active')) { abort(); return; } } catch (_) {}
    const w = this.walker;
    // 在途移动（爬/跳/走下边缘/落地缓冲/地面行走）未完，先等
    if (w.mode === 'air' || w.mode === 'jump' || w.mode === 'climb'
      || w._approach || w.walkingOffEdge || w.isLanding()) return;
    const rect = el.getBoundingClientRect();
    const m = w.getMetrics();
    if (w.mode === 'platform') {
      if (w.anchorPlatform?.el === el
        || (cast.transit.perchEl && w.anchorPlatform?.el === cast.transit.perchEl)) {
        cast.transit = null; this._beginCastRelease(cast); return;
      }
      const edgeDx = Math.max(rect.left - w.feetX, 0, w.feetX - rect.right);
      const edgeDy = Math.max(rect.top - w.feetY, 0, w.feetY - rect.bottom);
      if (Math.hypot(edgeDx, edgeDy) <= 285) { cast.transit = null; this._beginCastRelease(cast); return; }
      cast.transit.leg = 'descend';
      w.returnToGround();
      return;
    }
    if (w.mode !== 'ground') return;
    if (w._walkTarget) return; // 正在走过去
    // 目标在手够不着的高处：爬上目标台再施放（站在内容边上做事），
    // 而不是站在地面隔空把后果扔上去。头顶空间不足（标题贴视口顶）时
    // 退而爬上目标下方最近的台子，在近处施放。
    const plat = cand.plat || (this.perception.getPlatformByEl
      ? this.perception.getPlatformByEl(el) : null);
    if (rect.bottom < m.groundY - 150) {
      if (plat && rect.top > 88
        && this.perception.isClimbablePlatform(plat) && w.canClimbToPlatform(plat)) {
        cast.transit.leg = 'climb';
        if (w.climbToPlatform(plat, { allowScroll: false })) return;
      }
      if (!cast.transit.perchTried) {
        cast.transit.perchTried = true;
        let perch = null;
        for (const p of this.perception.platforms || []) {
          if (!p.el || p.el === el || el.contains(p.el) || p.el.contains(el)) continue;
          const pr = p.el.getBoundingClientRect();
          if (pr.top < rect.bottom + 36 || pr.top > rect.bottom + 200 || pr.top > m.groundY - 140 || pr.top < 88) continue;
          const overlap = Math.min(pr.right, rect.right) - Math.max(pr.left, rect.left);
          if (overlap < 90) continue;
          if (!this.perception.isClimbablePlatform(p) || !w.canClimbToPlatform(p)) continue;
          if (!perch || pr.top < perch.top) perch = { plat: p, top: pr.top };
        }
        if (perch) {
          cast.transit.perchEl = perch.plat.el;
          cast.transit.leg = 'climb-perch';
          if (w.climbToPlatform(perch.plat, { allowScroll: false })) return;
          cast.transit.perchEl = null;
        }
      }
    }
    const cx = rect.left + rect.width / 2;
    const side = w.feetX < cx ? -1 : 1;
    // 站到目标侧边（不是宽卡片正下方）：后果锚点随宠物侧取，距离最短
    const desiredX = clamp(cx + side * (rect.width / 2 + 56),
      m.minGroundX, m.maxGroundX);
    if (Math.abs(desiredX - w.feetX) > 52) {
      cast.transit.leg = 'walk';
      const facing = desiredX >= w.feetX ? 1 : -1;
      w.facing = facing;
      this.pet.setFacing(facing);
      // 赶去做事的步速：小跑接近（仍是老老实实走过去），不拖沓
      if (w.walkToGroundX(desiredX, 138)) return;
      // 行走被拒（落地缓冲等）：下一拍重试，超时兜底在上方
      return;
    }
    cast.transit = null;
    this._beginCastRelease(cast);
  }

  /** 到达手边后的释放：蓄力姿态 + 喊名气泡 + 风up 后落地互动 */
  _beginCastRelease(cast) {
    const { skill, cand } = cast;
    this.walker.cancelWalk();
    const rect = cand.el.getBoundingClientRect();
    const facing = rect.left + rect.width / 2 >= this.walker.feetX ? 1 : -1;
    this.walker.facing = facing;
    this.pet.setFacing(facing);
    this.pet.setLook(facing * 80, clamp((rect.top - this.walker.feetY) / 4, -42, 42));
    const pack = this.walker.petPack || {};
    const supported = Array.isArray(pack.supportedPoses) ? pack.supportedPoses : null;
    const pose = skill.pose || 'cast';
    // 从蓄力段进入（cast_enter → cast 保持 → cast_exit），且保持时长覆盖
    // 互动主体：摘字/放大镜播 3 秒多，宠物不能 1 秒就站回去发呆。
    const enterPose = pose === 'cast' ? 'cast_enter' : pose;
    const usePose = (!supported || supported.includes(enterPose)) && this.pet.poseRegistry && this.pet.poseRegistry.has(enterPose)
      ? enterPose : 'stand';
    this.pet.setSpeed(0).setExpression('thinking');
    if (typeof this.pet.setCastPose === 'function') {
      const holdMs = skillTiming(skill).castMs + 500;
      this.pet.setCastPose(this._reducedMotion ? null
        : { ...(skill.castPose || { variant: 'sweep', amplitude: 0.8, wind: 0.8 }), holdMs });
    }
    if (!this._reducedMotion) this.pet.setPose(usePose);
    else this.pet.setPose('stand');
    this._showShoutBubble(skill);
    const windupMs = this._reducedMotion ? 140 : 430;
    cast.timers.push(setTimeout(() => this._releaseCast(cast), windupMs));
  }

  _releaseCast(cast) {
    if (this._casting !== cast || cast.settled) return;
    const { skill, cand } = cast;
    if (this.skillEffects === 'off') {
      // 只喊名：不对页面做任何事，仍进冷却并回调
      this._settleCast(cast, 0);
      cast.timers.push(setTimeout(() => this._finishCast(cast), 620));
      return;
    }
    // 页面互动：后果直接落在内容上（划线/折角/盖章/摘字/放大/系书签），
    // 从宠物手边出发、停留数秒再恢复；几何不成立则无冷却中止。
    const handle = playPageSkill(cand.el, skill, {
      skillEffects: this._reducedMotion ? 'visual' : this.skillEffects,
      reducedMotion: this._reducedMotion,
      fromPt: { x: this.walker.feetX + this.walker.facing * 26, y: this.walker.feetY - 64 },
      facing: this.walker.facing,
      locale: pawgeI18n.getLocale ? pawgeI18n.getLocale() : 'en',
      bodyExempt: this._bodyExemptEls(),
    });
    if (!handle) {
      cast.settled = true;
      this._finishCast(cast, true);
      return;
    }
    cast.handles.push(handle);
    this._activeFxHandles.add(handle);
    setTimeout(() => this._activeFxHandles.delete(handle), handle.durationMs + 600);
    this._settleCast(cast, 0);
    this.pet.setExpression('happy');
    // 施法姿态保持到互动主体完成；标记类后果可在此之后继续停留再恢复
    cast.timers.push(setTimeout(() => this._finishCast(cast), handle.castMs));
  }

  _settleCast(cast, chained) {
    const { skill, cand } = cast;
    cast.settled = true;
    this._skillCooldownUntil.set(skill.id, this._elapsed + (skill.cooldownMs || 45000) / 1000);
    this._lastCastAt = this._elapsed;
    if (cand.plat) {
      this._recentCastPlatformIds.push(cand.plat.id);
      while (this._recentCastPlatformIds.length > 5) this._recentCastPlatformIds.shift();
    }
    if (cast.source === 'autonomous' || cast.source === 'intent') {
      this._skillCastTimes.push(this._elapsed);
    }
    this._recordAction(`skill:${skill.id}`);
    if (this.onSkill) {
      try {
        this.onSkill({
          skillId: skill.id,
          element: skill.element,
          interaction: skillInteraction(skill),
          targetMaterial: cand.guess.material,
          confidence: cand.guess.confidence,
          chained,
        });
      } catch (_) {}
    }
  }

  _finishCast(cast, aborted = false) {
    if (this._casting !== cast) return;
    this._casting = null;
    if (this.onCastChange) {
      try { this.onCastChange(null); } catch (_) {}
    }
    for (const t of cast.timers) clearTimeout(t);
    if (typeof this.pet.setCastPose === 'function') this.pet.setCastPose(null);
    if (aborted) this._hideShoutBubble();
    this.pet.setExpression('neutral');
    if (this.walker.mode === 'climb' || this.walker.mode === 'air'
      || this.walker.mode === 'jump' || this.walker.walkingOffEdge) {
      // 接近途中中止：诚实下降/落地后由 leaving_plat 衔接
      this.walker.returnToGround();
      this._setState('leaving_plat', coreT('brain.backToGround'), 0);
    } else if (!this.autonomy) {
      this.pet.setSpeed(0).setPose('stand');
      this._setState('ground_idle', coreT('brain.standBy'), 0);
    } else if (this.walker.mode === 'platform') {
      // 先经 cast_exit 收势回 stand，再由 platform_stay 节拍接管选动作
      this.pet.setSpeed(0).setPose('stand');
      this._platformPhase = 'pose';
      this._platformSubTimer = 3.2;
      this._setState('platform_stay', coreT('brain.actDefault'), 5.2);
    } else {
      this.pet.setSpeed(0).setPose('stand');
      this._setState('ground_idle', coreT('brain.idleRest'), randRange(2.4, 3.6));
    }
  }

  _cancelCast() {
    const cast = this._casting;
    if (!cast) return;
    this._casting = null;
    cast.cancelled = true;
    if (this.onCastChange) {
      try { this.onCastChange(null); } catch (_) {}
    }
    if (this.skillPerformer) {
      this.skillPerformer.cancel();
    }
    if (cast.transit) {
      cast.transit = null;
      this.walker.cancelWalk(true);
      if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();
      this.walker.returnToGround();
    }
    for (const t of cast.timers) clearTimeout(t);
    for (const h of cast.handles) h.cancel();
    if (typeof this.pet.setCastPose === 'function') this.pet.setCastPose(null);
    this._hideShoutBubble();
  }

  _maybeAutonomousCast() {
    if (!this.skillsEnabled || this._reducedMotion || this._casting) return;
    if (this._elapsed < this._nextSkillAt) return;
    if (this.state !== 'ground_idle' && this.state !== 'platform_stay') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this._userIdleTime >= 180) return; // 活跃定义：最近 3 分钟有输入
    const cap = SKILL_HOURLY_CAP[this.skillFrequency];
    this._skillCastTimes = this._skillCastTimes.filter((t) => this._elapsed - t < 3600);
    const interval = () => randRange(120, 300) / SKILL_FREQ_FACTOR[this.skillFrequency];
    if (this._skillCastTimes.length >= cap) {
      this._nextSkillAt = this._elapsed + 300;
      return;
    }
    if (this.castSkill(null, null, { source: 'autonomous' })) {
      this._nextSkillAt = this._elapsed + interval();
    } else {
      this._nextSkillAt = this._elapsed + 45;
    }
  }


  destroy() {
    ACTIVE_BRAINS.delete(this);
    this._flushMemory(true);
    this._queuedManualCast = null;
    this._cancelCast();
    clearTimeout(this._clickCastTimer);
    for (const h of this._activeFxHandles) h.cancel();
    this._activeFxHandles.clear();
    if (this._ownsBubble && this.bubble) { this.bubble.destroy(); this.bubble = null; }
    if (this._raf) cancelAnimationFrame(this._raf);
    for (const off of this._bound) off();
    this._bound = [];
  }
}
