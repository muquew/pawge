/**
 * 通用木偶引擎核心（Core）
 * - 动作库（姿态 + 睡眠三段自动衔接 + 落地冲击力度）
 * - 播放速度倍率与暂停控制
 * - 手动 turn 覆盖、腮红覆盖、眨眼速度切换、丝带物理热调
 * - 事件监听与实时状态遥测
 */

import { SpringValue, PhysicsChain } from './physics.js';
import { BUILTIN_POSES, BUILTIN_INTERACTS } from './poses.js';
import { pawgeI18n } from '../../i18n/src/index.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function createEmptyPose() {
  return {
    root: { x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1 },
    shadow: { scaleX: 1, opacity: 0.2 },
    body: { x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1 },
    legL: { x: 0, y: 0, rot: 0, scaleY: 1 },
    legR: { x: 0, y: 0, rot: 0, scaleY: 1 },
    armL: { x: 0, y: 0, rot: 0 },
    armR: { x: 0, y: 0, rot: 0 },
    face: { x: 0, y: 0, rot: 0 },
    clip: { x: 0, y: 0, rot: 0 },
    turn: 0,
    clipGlow: 0,
    armLInFront: null,
    armRInFront: null,
    showFarArm: false,
    farLegFaceFwd: false,
    windX: 0,
    windY: 0,
    gravityScale: 1,
    chainRestScale: 1,
    suppressEyes: false,
    suppressedEyeStyle: 'closed_sleepy',
    nextPose: null,
    mouthOverride: null,
    gazeOverrideX: null,
    gazeOverrideY: null,
    gazeReason: null,
  };
}

const THREE_STAGE_POSES = {
  sleep: { enter: 'sleep_enter', exit: 'sleep_wake' },
  groom: { enter: 'groom_enter', exit: 'groom_exit' },
  eat: { enter: 'eat_enter', exit: 'eat_exit' },
  bounce: { enter: 'bounce_enter', exit: 'bounce_exit' },
  pounce: { enter: 'pounce_enter', exit: 'pounce_exit' },
  cast: { enter: 'cast_enter', exit: 'cast_exit' },
};

export class PetPuppetEngine {
  constructor(container, renderer, petPack) {
    this.container = container;
    this.renderer = renderer;

    // 可扩展注册表
    this.poseRegistry = new Map();
    this.poseIndexMap = [];
    this.poseMeta = new Map();
    this.expressionRegistry = new Map();
    this.expressionIndexMap = [];
    this.interactRegistry = new Map();

    // 注册全套内置姿态
    Object.entries(BUILTIN_POSES).forEach(([name, fn], idx) => {
      const k = `pose.${name}`;
      this.registerPose(name, fn, idx, pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : name);
    });
    this.registerInteract('poke', BUILTIN_INTERACTS.poke, 0.42);
    this.registerInteract('pet', BUILTIN_INTERACTS.pet, 0.65);

    // 状态机输入
    this.inputs = {
      pose: 'stand',
      speed: 0,
      facing: 1,
      expression: 'neutral',
      lookX: 0,
      lookY: 0,
      externalVx: 0,
      externalVy: 0,
      manualTurn: null,       // null=自动跟随姿态；0~1=手动锁定 2.5D 角度
      blushOverride: null,    // null=跟随表情；0~1=手动独立覆盖腮红浓度
      landingImpact: 55,      // 0~100 落地冲击力度
      ambientWindX: 0,        // 外部环境风力（-600 ~ +600）
      debugOverlay: false,    // 骨骼/枢轴/边界调试模式
      backdropMode: 'light',  // 'light' | 'dark'（深色网页自动开启柔和微光轮廓）
      gazeMode: 'auto',
      castPose: null,       // SkillDef.castPose 变体（{variant, amplitude, wind}），施法三段叠加       // 'auto'（动作优先：走路看前/阅读扫行，空闲再跟鼠标）| 'manual'（强制使用外部视线）
    };

    // 播放控制
    this.timeScale = 1;
    this.paused = false;

    // 内部计时与弹簧
    this.time = 0;
    this.poseTime = 0;
    this.walkPhase = 0;
    this.climbPhase = 0;
    this.facingSpring = new SpringValue(1, 220, 20);
    this.lookXSpring = new SpringValue(0, 140, 18);
    this.lookYSpring = new SpringValue(0, 140, 18);
    this.gazeOutX = new SpringValue(0, 160, 20);
    this.gazeOutY = new SpringValue(0, 160, 20);
    this.clipRotSpring = new SpringValue(0, 160, 10);
    this.mouthPopSpring = new SpringValue(1, 320, 18);
    this._lastMouth = 'smile';
    this.prevRootY = 0;

    this.currentPose = createEmptyPose();
    // 表情平滑插值缓冲（消除切表情时的生硬跳变）
    this.currentExpr = {
      upperLid: 0,
      lowerLid: 0,
      browY: 0,
      browRot: 0,
      eyeScale: 1,
      pupilScale: 1,
      blush: 0,
      pupilOffsetX: 0,
      pupilOffsetY: 0,
    };

    // 眨眼状态（支持快/慢眨与双眨队列）
    this.blinkTimer = 0;
    this.blinkDuration = 0.15;
    this.pendingBlinks = 0;
    this.pendingBlinkGap = 0;

    this.activeInteract = null;
    this.chains = new Map();
    this.eventListeners = new Set();

    // 实时遥测快照（供状态栏读数）
    this.telemetry = {
      pose: 'stand',
      speed: 0,
      facing: 1,
      expression: 'neutral',
      turn: 0,
      eyesSuppressed: false,
      gazeSource: 'mouse',
      fps: 60,
    };
    this._fpsFrames = 0;
    this._fpsAccum = 0;

    this.petPack = null;
    if (petPack) {
      this.loadPet(petPack);
    }

    this._rafId = null;
    this._lastTs = 0;
    this._running = false;
  }

  /* ==================== 事件日志订阅 ==================== */

  onEvent(callback) {
    this.eventListeners.add(callback);
    return () => this.eventListeners.delete(callback);
  }

  _emit(layer, action, detail = '') {
    const evt = { ts: new Date(), layer, action, detail };
    for (const cb of this.eventListeners) {
      try { cb(evt); } catch (_) {}
    }
  }

  /* ==================== 可扩展注册 API ==================== */

  registerPose(name, updaterFn, index, label) {
    this.poseRegistry.set(name, updaterFn);
    if (label || !this.poseMeta.has(name)) {
      this.poseMeta.set(name, { label: label ?? name });
    }
    if (typeof index === 'number') {
      this.poseIndexMap[index] = name;
    } else if (!this.poseIndexMap.includes(name)) {
      this.poseIndexMap.push(name);
    }
    return this;
  }

  registerExpression(name, config, index) {
    this.expressionRegistry.set(name, {
      suppressEyes: false,
      upperLid: 0,
      lowerLid: 0,
      browY: 0,
      browRot: 0,
      eyeScale: 1,
      pupilScale: 1,
      blush: 0,
      mouth: 'smile',
      eyeStyle: 'open',
      ...config,
    });
    if (typeof index === 'number') {
      this.expressionIndexMap[index] = name;
    } else if (!this.expressionIndexMap.includes(name)) {
      this.expressionIndexMap.push(name);
    }
    return this;
  }

  registerInteract(name, updaterFn, duration = 0.5) {
    this.interactRegistry.set(name, { updaterFn, duration });
    return this;
  }

  loadPet(petPack) {
    this.petPack = petPack;

    if (petPack.expressions) {
      if (Array.isArray(petPack.expressions)) {
        petPack.expressions.forEach((expr, idx) => {
          this.registerExpression(expr.name, expr, idx);
        });
      } else {
        Object.entries(petPack.expressions).forEach(([name, cfg]) => {
          this.registerExpression(name, cfg, cfg.index);
        });
      }
    }
    if (petPack.poses) {
      Object.entries(petPack.poses).forEach(([name, fn]) => this.registerPose(name, fn));
    }
    if (petPack.interacts) {
      Object.entries(petPack.interacts).forEach(([name, def]) => {
        this.registerInteract(name, def.updaterFn ?? def, def.duration ?? 0.5);
      });
    }

    this.chains.clear();
    if (petPack.chains) {
      const initPose = createEmptyPose();
      for (const [chainId, chainCfg] of Object.entries(petPack.chains)) {
        const chain = new PhysicsChain(chainCfg);
        const anchor = this._computeChainAnchor(chainCfg, initPose);
        chain.reset(anchor.x, anchor.y);
        this.chains.set(chainId, { chain, config: { ...chainCfg } });
      }
    }

    this.renderer.mount(this.container, petPack);
    // 首帧立即同步求解并渲染，杜绝挂载瞬间未定位闪烁
    this.step(0);
    const packName = pawgeI18n.getLocale().startsWith('zh') ? (petPack.name ?? petPack.id) : petPack.id;
    this._emit('System', 'loadPet', pawgeI18n.t('puppet', 'log.loadPet', { name: packName }));
    return this;
  }

  /* ==================== 大脑控制与调试接口 ==================== */

  setPose(poseOrIndex, opts = {}) {
    let name = typeof poseOrIndex === 'number' ? this.poseIndexMap[poseOrIndex] : poseOrIndex;
    if (!name || !this.poseRegistry.has(name)) return this;

    // 三段式动作（进入 → 循环 → 退出）自动衔接：除非传 immediate，否则自动经 enter/exit 过渡
    if (!opts.immediate) {
      const enterRule = THREE_STAGE_POSES[name];
      if (enterRule && this.inputs.pose !== name && this.inputs.pose !== enterRule.enter) {
        if (this.poseRegistry.has(enterRule.enter)) {
          name = enterRule.enter;
        }
      } else if (name === 'stand') {
        for (const [mainName, rule] of Object.entries(THREE_STAGE_POSES)) {
          if (this.inputs.pose === mainName || this.inputs.pose === rule.enter) {
            if (this.poseRegistry.has(rule.exit)) {
              name = rule.exit;
            }
            break;
          }
        }
      }
    }

    const changed = this.inputs.pose !== name;
    this.inputs.pose = name;
    this.poseTime = 0;
    if (changed) {
      const k = `pose.${name}`;
      const metaLabel = pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : (this.poseMeta.get(name)?.label ?? name);
      this._emit('Body', 'setPose', pawgeI18n.t('puppet', 'log.setPose', { name, label: metaLabel }));
    }
    if (this.paused) this.step(0);
    return this;
  }

  /** 设置施法姿态变体（SkillDef.castPose）；传 null 清除，回到基础 cast 姿态 */
  setCastPose(castPose) {
    this.inputs.castPose = castPose && castPose.variant
      ? {
        variant: String(castPose.variant),
        amplitude: clamp(Number(castPose.amplitude ?? 1) || 0, 0, 1.5),
        wind: clamp(Number(castPose.wind ?? 1) || 0, -2, 2),
        // 保持时长：页面互动播数秒时 cast 段停留到主体完成再收势
        holdMs: clamp(Number(castPose.holdMs) || 0, 0, 6000),
      }
      : null;
    return this;
  }

  /** 语义化快捷接口：平滑躺下进入睡眠 */
  sleep() {
    return this.setPose('sleep');
  }

  /** 语义化快捷接口：从睡眠平滑伸懒腰醒来 */
  wake() {
    if (this.inputs.pose === 'sleep' || this.inputs.pose === 'sleep_enter') {
      return this.setPose('stand');
    }
    return this.setPose('sleep_wake');
  }

  /** 获取当前完整输入与运行状态快照（供外部主程序读取） */
  getState() {
    return {
      petId: this.petPack?.id ?? null,
      pose: this.inputs.pose,
      speed: this.inputs.speed,
      facing: this.inputs.facing,
      expression: this.inputs.expression,
      lookX: this.inputs.lookX,
      lookY: this.inputs.lookY,
      gazeMode: this.inputs.gazeMode,
      backdropMode: this.inputs.backdropMode,
      castPose: this.inputs.castPose ? this.inputs.castPose.variant : null,
      paused: this.paused,
      timeScale: this.timeScale,
    };
  }

  setSpeed(speed) {
    this.inputs.speed = clamp(Number(speed) || 0, 0, 100);
    return this;
  }

  setFacing(facing) {
    const dir = facing < 0 ? -1 : 1;
    if (dir !== this.inputs.facing) {
      this.inputs.facing = dir;
      this.facingSpring.target = dir;
      this._emit('Body', 'setFacing', pawgeI18n.t('puppet', dir > 0 ? 'log.facingRight' : 'log.facingLeft'));
    }
    return this;
  }

  setManualTurn(turnOrNull) {
    this.inputs.manualTurn = turnOrNull === null || turnOrNull === undefined ? null : clamp(Number(turnOrNull), 0, 1);
    return this;
  }

  setLandingImpact(impact) {
    this.inputs.landingImpact = clamp(Number(impact) || 0, 0, 100);
    return this;
  }

  triggerLand(impact) {
    if (impact !== undefined) this.setLandingImpact(impact);
    this.setPose('land');
    this._emit('Body', 'triggerLand', pawgeI18n.t('puppet', 'log.triggerLand', { impact: Math.round(this.inputs.landingImpact) }));
    return this;
  }

  setExpression(exprOrIndex) {
    const name = typeof exprOrIndex === 'number' ? this.expressionIndexMap[exprOrIndex] : exprOrIndex;
    if (name && this.expressionRegistry.has(name)) {
      const changed = this.inputs.expression !== name;
      this.inputs.expression = name;
      if (changed) {
        const cfg = this.expressionRegistry.get(name);
        const exprLabel = pawgeI18n.getLocale().startsWith('zh') ? (cfg?.label ?? name) : name;
        const suffix = cfg?.suppressEyes ? pawgeI18n.t('puppet', 'log.eyesSuppressedSuffix') : '';
        this._emit('Expression', 'setExpression', pawgeI18n.t('puppet', 'log.setExpression', { name: exprLabel, suffix }));
      }
      if (this.paused) this.step(0);
    }
    return this;
  }

  setBlushOverride(valOrNull) {
    this.inputs.blushOverride = valOrNull === null || valOrNull === undefined ? null : clamp(Number(valOrNull), 0, 1);
    return this;
  }

  setLook(x, y) {
    this.inputs.lookX = clamp(Number(x) || 0, -100, 100);
    this.inputs.lookY = clamp(Number(y) || 0, -100, 100);
    this.lookXSpring.target = this.inputs.lookX;
    this.lookYSpring.target = this.inputs.lookY;
    return this;
  }

  setBlinkSpeed(modeOrSeconds) {
    if (modeOrSeconds === 'fast') this.blinkDuration = 0.11;
    else if (modeOrSeconds === 'slow') this.blinkDuration = 0.28;
    else if (modeOrSeconds === 'normal') this.blinkDuration = 0.16;
    else if (typeof modeOrSeconds === 'number') this.blinkDuration = clamp(modeOrSeconds, 0.06, 0.5);
    return this;
  }

  triggerBlink() {
    const exprCfg = this.getExpressionConfig();
    if (this.currentPose.suppressEyes || exprCfg.suppressEyes) {
      this._emit('Eyes', 'blinkIgnored', pawgeI18n.t('puppet', 'log.blinkSkipped'));
      return this;
    }
    this.blinkTimer = this.blinkDuration;
    this._emit('Eyes', 'triggerBlink', pawgeI18n.t('puppet', 'log.triggerBlink', { ms: Math.round(this.blinkDuration * 1000) }));
    return this;
  }

  triggerDoubleBlink() {
    const exprCfg = this.getExpressionConfig();
    if (this.currentPose.suppressEyes || exprCfg.suppressEyes) {
      this._emit('Eyes', 'blinkIgnored', pawgeI18n.t('puppet', 'log.doubleBlinkSkipped'));
      return this;
    }
    this.blinkTimer = this.blinkDuration;
    this.pendingBlinks = 1;
    this.pendingBlinkGap = 0.08;
    this._emit('Eyes', 'triggerDoubleBlink', pawgeI18n.t('puppet', 'log.triggerDoubleBlink'));
    return this;
  }

  triggerInteract(type = 'poke') {
    const def = this.interactRegistry.get(type);
    if (!def) return this;
    this.activeInteract = {
      name: type,
      timer: 0,
      duration: def.duration,
      updaterFn: def.updaterFn,
    };
    this.clipRotSpring.impulse((Math.random() - 0.5) * 180);
    this._emit('Interact', type, pawgeI18n.t('puppet', 'log.interact', { ms: Math.round(def.duration * 1000) }));
    return this;
  }

  setVelocity(vx, vy) {
    this.inputs.externalVx = Number(vx) || 0;
    this.inputs.externalVy = Number(vy) || 0;
    return this;
  }

  setAmbientWind(wind) {
    this.inputs.ambientWindX = clamp(Number(wind) || 0, -900, 900);
    return this;
  }

  setPhysicsConfig(chainId, patch = {}) {
    const entry = this.chains.get(chainId);
    if (!entry) return this;
    if (patch.restStiffness !== undefined) entry.chain.restStiffness = Number(patch.restStiffness);
    if (patch.damping !== undefined) entry.chain.damping = clamp(Number(patch.damping), 0.7, 0.98);
    if (patch.gravity !== undefined) entry.chain.gravity = Number(patch.gravity);
    if (patch.waveAmp !== undefined) entry.chain.waveAmp = Number(patch.waveAmp);
    return this;
  }

  setTimeScale(scale) {
    this.timeScale = clamp(Number(scale) || 1, 0.1, 4);
    this._emit('Playback', 'setTimeScale', pawgeI18n.t('puppet', 'log.timeScale', { scale: this.timeScale }));
    return this;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    this._emit('Playback', this.paused ? 'pause' : 'resume', pawgeI18n.t('puppet', this.paused ? 'log.paused' : 'log.resumed'));
    return this;
  }

  setDebugOverlay(enabled) {
    this.inputs.debugOverlay = Boolean(enabled);
    if (this.paused) this.step(0);
    return this;
  }

  setBackdropMode(mode) {
    this.inputs.backdropMode = mode === 'dark' ? 'dark' : 'light';
    if (this.paused) this.step(0);
    return this;
  }

  setGazeMode(mode) {
    this.inputs.gazeMode = mode === 'manual' ? 'manual' : 'auto';
    return this;
  }

  getRegisteredPoses() {
    const supported = Array.isArray(this.petPack?.supportedPoses) ? new Set(this.petPack.supportedPoses) : null;
    return this.poseIndexMap
      .map((name, index) => {
        const k = `pose.${name}`;
        return {
          index,
          name,
          label: pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : (this.poseMeta.get(name)?.label ?? name),
        };
      })
      .filter((item) => !supported || supported.has(item.name));
  }

  getChainIds() {
    return Array.from(this.chains.keys());
  }

  getRegisteredExpressions() {
    return this.expressionIndexMap.map((name, index) => ({
      index,
      name,
      label: this.expressionRegistry.get(name)?.label ?? name,
    }));
  }

  getRegisteredInteracts() {
    return Array.from(this.interactRegistry.keys());
  }

  getTelemetry() {
    return { ...this.telemetry };
  }

  getExpressionConfig() {
    return (
      this.expressionRegistry.get(this.inputs.expression) ?? {
        suppressEyes: false,
        upperLid: 0,
        lowerLid: 0,
        browY: 0,
        browRot: 0,
        eyeScale: 1,
        pupilScale: 1,
        blush: 0,
        mouth: 'smile',
        eyeStyle: 'open',
      }
    );
  }

  /* ==================== 主循环与三层状态机求解 ==================== */

  start() {
    if (this._running) return this;
    this._running = true;
    this._lastTs = performance.now();
    const tick = (now) => {
      if (!this._running) return;
      const realDt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;

      // 实时 FPS 统计
      this._fpsFrames += 1;
      this._fpsAccum += realDt;
      if (this._fpsAccum >= 0.4) {
        this.telemetry.fps = Math.round(this._fpsFrames / this._fpsAccum);
        this._fpsFrames = 0;
        this._fpsAccum = 0;
      }

      if (!this.paused) {
        this.step(realDt * this.timeScale);
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
    return this;
  }

  stop() {
    this._running = false;
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    return this;
  }

  destroy() {
    this.stop();
    this.renderer.destroy();
  }

  step(dt) {
    this.time += dt;
    this.poseTime += dt;

    const speedNorm = this.inputs.speed / 100;
    const walkFreq = lerp(0, lerp(7.5, 13.5, Math.max(0, (speedNorm - 0.5) * 2)), Math.min(1, speedNorm * 2));
    this.walkPhase += dt * walkFreq;

    const climbDir = this.inputs.externalVy > 10 ? -1 : 1;
    const climbNorm = this.inputs.speed > 0 ? speedNorm : 0.42;
    const climbFreq = lerp(4.4, 9.2, climbNorm);
    this.climbPhase += dt * climbFreq * climbDir;

    const smoothFacing = this.facingSpring.step(dt);
    const lookX = this.lookXSpring.step(dt);
    const lookY = this.lookYSpring.step(dt);

    // Layer 1: 身体层求解（按当前宠物 rig 动态计算悬挂高度，脱离具体宠物硬编码）
    const targetPose = createEmptyPose();
    const poseUpdater = this.poseRegistry.get(this.inputs.pose) ?? BUILTIN_POSES.stand;
    const bodyY = this.petPack?.rig?.bodyPivot?.y ?? -32;
    const clipY = this.petPack?.rig?.clipPivot?.y ?? -120;
    const hangHeight = Math.abs(bodyY + clipY);

    poseUpdater(
      {
        time: this.time,
        poseTime: this.poseTime,
        dt,
        speed: this.inputs.speed,
        walkPhase: this.walkPhase,
        climbPhase: this.climbPhase,
        facing: this.inputs.facing,
        ribbonSide: this.petPack?.rig?.ribbonSide ?? 1,
        hangHeight,
        landingImpact: this.inputs.landingImpact,
        externalVx: this.inputs.externalVx,
        externalVy: this.inputs.externalVy,
        castPose: this.inputs.castPose,
      },
      targetPose
    );

    // 支持单次动作（躺下/醒来/落地）播完自动无缝衔接下一姿态
    if (targetPose.nextPose && this.poseRegistry.has(targetPose.nextPose)) {
      const next = targetPose.nextPose;
      this.inputs.pose = next;
      this.poseTime = 0;
      this._emit('Body', 'autoTransition', pawgeI18n.t('puppet', 'log.autoTransition', { next }));
    }

    // 手动 turn 滑杆覆盖
    if (this.inputs.manualTurn !== null) {
      targetPose.turn = this.inputs.manualTurn;
      if (this.inputs.pose === 'stand' && this.inputs.speed <= 5) {
        const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
        const fwd = ribbonSide > 0 ? -1 : 1;
        targetPose.armL.rot = lerp(targetPose.armL.rot, fwd < 0 ? -24 : 10, targetPose.turn);
        targetPose.armR.rot = lerp(targetPose.armR.rot, fwd > 0 ? 24 : -10, targetPose.turn);
      }
    }

    const blend = dt <= 0 ? 1 : 1 - Math.exp(-11 * dt);
    this._lerpPose(this.currentPose, targetPose, blend);
    this.currentPose.suppressEyes = targetPose.suppressEyes;
    this.currentPose.suppressedEyeStyle = targetPose.suppressedEyeStyle ?? 'closed_sleepy';
    this.currentPose.mouthOverride = targetPose.mouthOverride ?? null;
    this.currentPose.armLInFront = targetPose.armLInFront ?? null;
    this.currentPose.armRInFront = targetPose.armRInFront ?? null;
    this.currentPose.showFarArm = Boolean(targetPose.showFarArm);
    this.currentPose.farLegFaceFwd = Boolean(targetPose.farLegFaceFwd);
    this.currentPose.windX = lerp(this.currentPose.windX, targetPose.windX, blend);
    this.currentPose.windY = lerp(this.currentPose.windY, targetPose.windY, blend);
    this.currentPose.gravityScale = lerp(this.currentPose.gravityScale, targetPose.gravityScale, blend);
    this.currentPose.chainRestScale = lerp(this.currentPose.chainRestScale ?? 1, targetPose.chainRestScale ?? 1, blend);

    // 叠加即时互动
    const finalPose = this._clonePose(this.currentPose);
    if (this.activeInteract) {
      this.activeInteract.timer += dt;
      const progress = clamp(this.activeInteract.timer / this.activeInteract.duration, 0, 1);
      this.activeInteract.updaterFn(progress, finalPose);
      if (progress >= 1) this.activeInteract = null;
    }

    // 回形针二级弹性（被拎起时回形针尽量保持竖直捏持感，反方向补偿身体摆角）
    const rootVy = dt > 0 ? (finalPose.root.y - this.prevRootY) / Math.max(dt, 0.008) : 0;
    this.prevRootY = finalPose.root.y;
    const isDragging = this.inputs.pose === 'drag';
    this.clipRotSpring.target = isDragging
      ? clamp(-finalPose.root.rot * 0.72, -22, 22)
      : clamp(finalPose.body.rot * 0.35 - rootVy * 0.05, -18, 18);
    finalPose.clip.rot = this.clipRotSpring.step(dt) + (this.currentPose.clip.rot || 0);

    // Layer 2: 表情层（带 130ms 平滑插值 + 嘴型切换 Q 弹微缩放，告别生硬跳帧）
    const targetExpr = { ...this.getExpressionConfig() };
    if (this.inputs.blushOverride !== null) {
      targetExpr.blush = this.inputs.blushOverride;
      targetExpr._blushForced = true;
    }
    const exprBlend = dt <= 0 ? 1 : 1 - Math.exp(-15 * dt);
    for (const k of ['upperLid', 'lowerLid', 'browY', 'browRot', 'eyeScale', 'pupilScale', 'blush', 'pupilOffsetX', 'pupilOffsetY']) {
      this.currentExpr[k] = lerp(this.currentExpr[k], targetExpr[k] ?? (k.includes('Scale') ? 1 : 0), exprBlend);
    }
    const exprCfg = { ...targetExpr, ...this.currentExpr };

    const activeMouthKey = finalPose.suppressEyes
      ? (finalPose.mouthOverride ?? 'smile')
      : (finalPose.mouthOverride ?? exprCfg.mouth ?? 'smile');
    if (activeMouthKey !== this._lastMouth) {
      this._lastMouth = activeMouthKey;
      this.mouthPopSpring.impulse(2.8);
    }
    const mouthPop = clamp(this.mouthPopSpring.step(dt), 0.86, 1.18);

    // Layer 3: 眼睛层（防冲突抑制 + 双眨调度 + 动作眼神联动）
    const eyesSuppressed = Boolean(finalPose.suppressEyes || exprCfg.suppressEyes);
    let blinkScaleY = 1;
    if (!eyesSuppressed) {
      if (this.blinkTimer > 0) {
        this.blinkTimer = Math.max(0, this.blinkTimer - dt);
        const p = 1 - this.blinkTimer / this.blinkDuration;
        blinkScaleY = Math.max(0.06, 1 - Math.sin(p * Math.PI) * 0.94);
      } else if (this.pendingBlinks > 0) {
        this.pendingBlinkGap -= dt;
        if (this.pendingBlinkGap <= 0) {
          this.pendingBlinks -= 1;
          this.blinkTimer = this.blinkDuration;
        }
      }
    } else {
      this.blinkTimer = 0;
      this.pendingBlinks = 0;
    }

    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const visualFacing = ribbonSide > 0 ? -smoothFacing : smoothFacing;
    const flipSign = visualFacing < 0 ? -1 : 1;

    // 视线优先级仲裁：抑制态 > 动作内生视线（走路看前/阅读扫行/攀爬抬头）> 外部鼠标视线；manual 模式除外
    let effLookX = lookX;
    let effLookY = lookY;
    let gazeSource = 'mouse';
    if (eyesSuppressed) {
      effLookX = 0;
      effLookY = 0;
      gazeSource = 'suppressed';
    } else if (this.inputs.gazeMode !== 'manual' && (targetPose.gazeOverrideX !== null || targetPose.gazeOverrideY !== null)) {
      effLookX = targetPose.gazeOverrideX ?? 0;
      effLookY = targetPose.gazeOverrideY ?? 0;
      gazeSource = targetPose.gazeReason === 'forward' ? 'forward' : 'pose';
    } else if (this.inputs.gazeMode === 'manual') {
      gazeSource = 'manual';
    }

    this.gazeOutX.target = effLookX;
    this.gazeOutY.target = effLookY;
    const smoothLookX = dt <= 0 ? effLookX : this.gazeOutX.step(dt);
    const smoothLookY = dt <= 0 ? effLookY : this.gazeOutY.step(dt);

    const localLookX = (smoothLookX / 100) * flipSign;
    const localLookY = smoothLookY / 100;

    // 眼神微转头联动（2.5D turn 脸部透视平移已由 renderer-svg 按纸面真实宽度连续投影）
    const headLookFactor = gazeSource === 'forward' ? 0.35 : 1;
    finalPose.face.x += eyesSuppressed ? 0 : localLookX * 4.0 * headLookFactor;
    finalPose.face.y += eyesSuppressed ? 0 : localLookY * 2.8 * headLookFactor;
    finalPose.body.rot += eyesSuppressed ? 0 : localLookX * 2.2 * headLookFactor;

    // 物理链更新（融合动作风阻 + 外部环境风力滑杆 + 拖拽速度）
    const chainStates = {};
    for (const [chainId, entry] of this.chains.entries()) {
      const cfg = entry.config;
      const anchor = this._computeChainAnchor(cfg, finalPose);
      const localAmbientWind = this.inputs.ambientWindX * flipSign;
      const points = entry.chain.update(dt, anchor.x, anchor.y, {
        windX: finalPose.windX + localAmbientWind - this.inputs.externalVx * this.inputs.facing * 0.5,
        windY: finalPose.windY - this.inputs.externalVy * 0.4,
        time: this.time,
        gravityScale: finalPose.gravityScale,
        restStiffnessScale: finalPose.chainRestScale ?? 1,
        ribbonSide,
        rootRot: finalPose.root.rot,
        rootY: finalPose.root.y,
        floorY: -finalPose.root.y - 10,
        floorWorldY: Math.abs(finalPose.root.rot) > 45 ? -3 : -10,
      });
      chainStates[chainId] = points;
    }

    // 更新状态读数快照
    this.telemetry.pose = this.inputs.pose;
    this.telemetry.speed = this.inputs.speed;
    this.telemetry.facing = this.inputs.facing;
    this.telemetry.expression = this.inputs.expression;
    this.telemetry.turn = finalPose.turn;
    this.telemetry.eyesSuppressed = eyesSuppressed;
    this.telemetry.gazeSource = gazeSource;

    this.renderer.render({
      time: this.time,
      pose: finalPose,
      facing: this.inputs.facing,
      smoothFacing: Math.abs(visualFacing) < 0.08 ? (visualFacing < 0 ? -0.08 : 0.08) : visualFacing,
      expression: exprCfg,
      expressionName: this.inputs.expression,
      eyes: {
        suppressed: eyesSuppressed,
        blinkScaleY,
        lookX: eyesSuppressed ? 0 : localLookX,
        lookY: eyesSuppressed ? 0 : localLookY,
      },
      chains: chainStates,
      debugOverlay: this.inputs.debugOverlay,
      backdropMode: this.inputs.backdropMode,
      mouthPop,
    });
  }

  _computeChainAnchor(cfg, pose) {
    const pivotBody = this.petPack?.rig?.bodyPivot ?? { x: 0, y: -32 };
    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const turn = clamp(pose.turn ?? 0, 0, 1);
    const bodyWidthScale = 1 - 0.32 * Math.pow(turn, 0.92);
    const ax = (cfg.anchorX ?? 0) * (pose.body.scaleX * bodyWidthScale) + ribbonSide * turn * 1.5;
    const ay = (cfg.anchorY ?? 0) * pose.body.scaleY;

    const rad = (pose.body.rot * Math.PI) / 180;
    const cosB = Math.cos(rad);
    const sinB = Math.sin(rad);
    return {
      x: ax * cosB - ay * sinB + pivotBody.x + pose.body.x,
      y: ax * sinB + ay * cosB + pivotBody.y + pose.body.y,
    };
  }

  _lerpPose(curr, target, t) {
    const lerpObj = (a, b) => {
      for (const k of Object.keys(b)) {
        if (typeof b[k] === 'number' && typeof a[k] === 'number') {
          a[k] = lerp(a[k], b[k], t);
        }
      }
    };
    lerpObj(curr.root, target.root);
    lerpObj(curr.shadow, target.shadow);
    lerpObj(curr.body, target.body);
    lerpObj(curr.legL, target.legL);
    lerpObj(curr.legR, target.legR);
    lerpObj(curr.armL, target.armL);
    lerpObj(curr.armR, target.armR);
    lerpObj(curr.face, target.face);
    lerpObj(curr.clip, target.clip);
    curr.turn = lerp(curr.turn, target.turn, t);
    curr.clipGlow = lerp(curr.clipGlow || 0, target.clipGlow || 0, t);
  }

  _clonePose(p) {
    return {
      root: { ...p.root },
      shadow: { ...p.shadow },
      body: { ...p.body },
      legL: { ...p.legL },
      legR: { ...p.legR },
      armL: { ...p.armL },
      armR: { ...p.armR },
      face: { ...p.face },
      clip: { ...p.clip },
      turn: p.turn,
      clipGlow: p.clipGlow || 0,
      armLInFront: p.armLInFront,
      armRInFront: p.armRInFront,
      showFarArm: p.showFarArm,
      farLegFaceFwd: p.farLegFaceFwd,
      windX: p.windX,
      windY: p.windY,
      gravityScale: p.gravityScale,
      chainRestScale: p.chainRestScale,
      suppressEyes: p.suppressEyes,
      suppressedEyeStyle: p.suppressedEyeStyle,
      mouthOverride: p.mouthOverride,
    };
  }
}
