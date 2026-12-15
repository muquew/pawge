/**
 * Pawge Pixel Puppet Actor — 纯像素木偶引擎（零 DOM 感知、零寻路、零大脑）
 * 对齐 PetPuppetEngine 接口约定，仅负责接收姿态/表情/视线/坐标驱动并渲染像素画布。
 */
import {
  PIXEL_GH,
  PIXEL_GW,
  PIXEL_H,
  PIXEL_STAMPS,
  PIXEL_STRIDE,
  PIXEL_W,
  PixelPuppetRenderer,
  TONGUE_COLOR,
  TONGUE_DARK,
  derivePixelPalette,
  pixHslRgb,
  pixMix,
  pixRgbHsl,
} from './pixel-canvas.js';

const pixClamp = (v, a, b) => Math.max(a, Math.min(b, v));

const PIXEL_EXPRESSION_MAP = {
  neutral: 'neutral',
  happy: 'happy',
  content: 'content',
  sad: 'sad',
  angry: 'angry',
  surprised: 'surprised',
  sleepy: 'sleepy',
  shy: 'shy',
  dizzy: 'dizzy',
  smug: 'smug',
  thinking: 'thinking',
  focused: 'focused',
  display: 'display',
  // aliases used internally
  normal: 'neutral',
  aim: 'focused',
};

const PIXEL_POSE_MAP = {
  stand: 'idle',
  idle: 'idle',
  walk: 'walk',
  climb: 'climb',
  jump: 'jump',
  crouch: 'crouch',
  fall: 'fall',
  land: 'idle',
  drag: 'drag',
  turn: 'turn',
  cast: 'cast',
  sit: 'sit',
  sleep: 'sleep',
  sleep_enter: 'sleep',
  sleep_wake: 'idle',
  cover_eyes: 'cover_eyes',
  look_around: 'look',
  look: 'look',
  yawn_stretch: 'yawn',
  yawn: 'yawn',
  puff: 'puff',
  stretch: 'stretch',
  scratch: 'scratch',
  read: 'look',
  wave: 'puff',
  groom: 'scratch',
  eat: 'yawn',
  bounce: 'puff',
  pounce: 'stretch',
  peek: 'look',
  startle: 'idle',
};

const EXPRESSION_LIST = [
  'neutral', 'happy', 'content', 'sad', 'angry', 'surprised',
  'sleepy', 'shy', 'dizzy', 'smug', 'thinking', 'focused', 'display',
];

export class PixelPuppetActor {
  constructor(pack = null, options = {}) {
    this.pack = pack;
    this.options = options;
    this.renderer = new PixelPuppetRenderer(pack);
    this.naturalColor = this.renderer.naturalColor.slice();
    this.metrics = { gw: PIXEL_GW, gh: PIXEL_GH, w: PIXEL_W, h: PIXEL_H, stride: PIXEL_STRIDE };
    this.stamps = PIXEL_STAMPS;
    this.colors = { tongue: TONGUE_COLOR, tongueDark: TONGUE_DARK };

    this.color = this.naturalColor.slice();
    this.colorTarget = this.naturalColor.slice();

    this.pose = 'idle';
    this.act = null;
    this.actT = 0;
    this.actDur = 90;

    this.expression = 'neutral';
    this.facing = -1;
    this.speed = 0;
    this.gazeMode = 'auto';
    this.lookX = 0;
    this.lookY = 0;
    this.blushOverride = null;
    this.backdropMode = 'light';

    // World/locomotion-driven kinematics (set by PixelWalker or direct test driver)
    this.x = typeof window !== 'undefined' ? (window.innerWidth || 1280) - 190 : 400;
    this.y = 320;
    this.groundY = 320;
    this.vx = 0;
    this.vy = 0;
    this.gait = 0;
    this.gaitBlend = 0;
    this.turnRatio = null;
    this.climbSide = -1;

    // Micro-animation springs & blends
    this.sitK = 0;
    this.sleepK = 0;
    this.squash = 0;
    this.landT = 0;
    this.pokeT = 0;
    this.lidA = 0;
    this.lidB = 0;
    this.blinkAt = 0;
    this.eyeA = { x: 0, y: 0 };
    this.eyeB = { x: 0.3, y: 0.1 };
    this.eyeBT = 0;
    this.flashUntil = 0;
    this.flashStrength = 0;
    this.startleUntil = 0;
    this.gazeDir = 0;

    this.castVisual = null;
    this.paused = false;
    this.timeScale = 1;
    this.frozen = false;

    this._reducedMotion = options.reducedMotion != null
      ? Boolean(options.reducedMotion)
      : (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false);

    this._listeners = new Set();
    this._rafId = 0;
    this._lastNow = typeof performance !== 'undefined' ? performance.now() : 0;
    this._destroyed = false;
  }

  onEvent(cb) {
    if (typeof cb === 'function') this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _emit(layer, action, detail = '') {
    const evt = { ts: new Date(), layer, action, detail };
    for (const cb of this._listeners) {
      try { cb(evt); } catch (_) {}
    }
  }

  start() {
    if (this._destroyed || this._rafId) return this;
    if (typeof requestAnimationFrame !== 'function') return this;
    this._lastNow = performance.now();
    const tick = (now) => {
      if (this._destroyed) return;
      this._rafId = requestAnimationFrame(tick);
      if (this.paused) return;
      const dtSec = Math.min(0.05, Math.max(0.001, (now - this._lastNow) / 1000)) * this.timeScale;
      this._lastNow = now;
      this.step(dtSec, now);
    };
    this._rafId = requestAnimationFrame(tick);
    return this;
  }

  stop() {
    if (this._rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
    }
    this._rafId = 0;
    return this;
  }

  setPose(poseName) {
    const mapped = PIXEL_POSE_MAP[poseName] || 'idle';
    const isAct = ['look', 'yawn', 'puff', 'stretch', 'scratch'].includes(mapped);
    if (isAct) {
      this.pose = 'idle';
      this.act = mapped;
      this.actT = 0;
      this.actDur = mapped === 'yawn' ? 115 : mapped === 'puff' ? 100 : mapped === 'look' ? 120 : 88;
    } else {
      if (mapped !== 'idle' && mapped !== 'sit') this.act = null;
      else if (mapped === 'idle' && poseName === 'stand') this.act = null;
      this.pose = mapped;
    }
    this._emit('actor', 'pose', String(poseName));
    return this;
  }

  setExpression(expr) {
    const key = String(expr || 'neutral');
    this.expression = PIXEL_EXPRESSION_MAP[key] || 'neutral';
    this._emit('actor', 'expression', this.expression);
    return this;
  }

  setFacing(dir) {
    this.facing = dir >= 0 ? 1 : -1;
    return this;
  }

  setSpeed(speed) {
    this.speed = Number(speed) || 0;
    return this;
  }

  setGazeMode(mode) {
    this.gazeMode = mode === 'manual' ? 'manual' : 'auto';
    return this;
  }

  setLook(x, y) {
    this.lookX = pixClamp(Number(x) || 0, -200, 200);
    this.lookY = pixClamp(Number(y) || 0, -200, 200);
    return this;
  }

  setBackdropMode(mode) {
    this.backdropMode = mode === 'dark' ? 'dark' : 'light';
    return this;
  }

  setBlushOverride(val) {
    this.blushOverride = val == null ? null : pixClamp(Number(val) || 0, 0, 1);
    return this;
  }

  setPosition(x, y, groundY = null) {
    if (Number.isFinite(x)) this.x = x;
    if (Number.isFinite(y)) this.y = y;
    if (groundY != null && Number.isFinite(groundY)) this.groundY = groundY;
    return this;
  }

  setVelocity(vx, vy) {
    this.vx = Number(vx) || 0;
    this.vy = Number(vy) || 0;
    return this;
  }

  setGait(gait, blend = null) {
    if (Number.isFinite(gait)) this.gait = gait;
    if (blend != null && Number.isFinite(blend)) this.gaitBlend = pixClamp(blend, 0, 1);
    return this;
  }

  setTurnRatio(ratioOrNull) {
    this.turnRatio = ratioOrNull == null ? null : pixClamp(ratioOrNull, 0, 1);
    return this;
  }

  setClimbSide(side) {
    this.climbSide = side >= 0 ? 1 : -1;
    return this;
  }

  setColorTarget(rgb) {
    if (Array.isArray(rgb) && rgb.length >= 3) {
      this.colorTarget = [rgb[0], rgb[1], rgb[2]];
      if (this._reducedMotion) this.color = this.colorTarget.slice();
    }
    return this;
  }

  resetColor() {
    this.colorTarget = this.naturalColor.slice();
    this.setFlash(650, 0.14);
    if (this._reducedMotion) this.color = this.colorTarget.slice();
    return this;
  }

  setFlash(durationMs = 650, strength = 0.28) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    this.flashUntil = now + durationMs;
    this.flashStrength = strength;
    return this;
  }

  setStartle(durationMs = 520, gazeDir = 0) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    this.startleUntil = now + durationMs;
    this.gazeDir = gazeDir;
    this.squash = Math.max(this.squash, 0.45);
    return this;
  }

  triggerLand(impact = 55) {
    const power = pixClamp(Number(impact) || 55, 10, 100) / 55;
    const cols = ['#58b368', '#8fd07a'];
    this.renderer.spawnParticles(this.x, this.y - 6, 'leafB', Math.round(5 * power), 1.35, cols, 1.8);
    this.squash = Math.min(1, 0.55 * power);
    this.landT = 22;
    return this;
  }

  triggerBlink() {
    this.lidA = 1;
    this.lidB = 0.7;
    return this;
  }

  triggerDoubleBlink() {
    this.lidA = 1;
    this.lidB = 1;
    return this;
  }

  triggerInteract(type = 'poke') {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (type === 'pet') {
      this.lidA = Math.max(this.lidA, 0.45);
      this.lidB = Math.max(this.lidB, 0.45);
      this.setFlash(480, 0.14);
      this.squash = Math.max(this.squash, 0.25);
    } else {
      this.pokeT = 26;
      this.eyeA = { x: 0, y: -0.4 };
      this.eyeB = { x: 0, y: -0.4 };
      this.setFlash(650, 0.35);
      this.squash = Math.max(this.squash, 0.7);
      this.renderer.spawnParticles(this.x, this.y - 56, 'leafB', 8, 1.6, ['#58b368', '#ff6b5e'], 2.1);
    }
    this._emit('actor', 'interact', `${type}@${Math.round(now)}`);
    return this;
  }

  setCastVisual(visualOrNull) {
    this.castVisual = visualOrNull || null;
    return this;
  }

  setLayer(zIndex, opacity) {
    this.renderer.setLayer(zIndex, opacity);
    return this;
  }

  sleep() {
    this.act = null;
    this.pose = 'sleep';
    this.setExpression('sleepy');
    return this;
  }

  wake() {
    if (this.pose !== 'sleep' && this.pose !== 'sit') return this;
    this.pose = 'idle';
    this.setExpression('sleepy');
    this.setPose('stretch');
    return this;
  }

  spawnParticles(x, y, kind, n, power, colors, up) {
    this.renderer.spawnParticles(x, y, kind, n, power, colors, up);
    return this;
  }

  addStain(x, y, r, color, alpha) {
    this.renderer.addStain(x, y, r, color, alpha);
    return this;
  }

  hitTest(vpX, vpY) {
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    const px = vpX + sx;
    const py = vpY + sy;
    return Math.abs(px - this.x) < 58 && py > this.y - PIXEL_H - 4 && py < this.y + 6;
  }

  getRegisteredPoses() {
    return ['idle', 'walk', 'climb', 'jump', 'fall', 'crouch', 'turn', 'sit', 'sleep', 'drag', 'cast', 'cover_eyes', 'look', 'yawn', 'puff', 'stretch', 'scratch']
      .map((name, index) => ({ index, name, label: name }));
  }

  getRegisteredExpressions() {
    return EXPRESSION_LIST.map((name, index) => ({ index, name }));
  }

  getState() {
    return {
      petId: this.pack?.id || 'chameleon',
      pose: this.act || this.pose,
      speed: this.speed,
      facing: this.facing,
      expression: this.expression,
      lookX: this.lookX,
      lookY: this.lookY,
      gazeMode: this.gazeMode,
      backdropMode: this.backdropMode,
      paused: this.paused,
      timeScale: this.timeScale,
      x: this.x,
      y: this.y,
      dir: this.facing,
      color: this.color.map(Math.round),
      colorTarget: this.colorTarget.map(Math.round),
    };
  }

  getTelemetry() {
    const sleeping = this.pose === 'sleep' || this.pose === 'cover_eyes';
    return {
      pose: this.act || this.pose,
      speed: this.speed,
      facing: this.facing,
      expression: this.expression,
      turn: this.turnRatio == null ? 0 : this.turnRatio,
      eyesSuppressed: sleeping,
      gazeSource: this.pose === 'walk' ? 'forward' : 'auto',
      fps: 60,
    };
  }

  step(dtSec = 1 / 60, now = (typeof performance !== 'undefined' ? performance.now() : 0)) {
    if (this._destroyed) return;
    const dt = Math.min(3, (dtSec * 1000) / 16.7);

    const sleeping = this.pose === 'sleep';
    const privacy = this.pose === 'cover_eyes';
    const walking = this.pose === 'walk' || this.pose === 'climb' || this.pose === 'turn';
    const startled = now < this.startleUntil;
    const flashing = now < this.flashUntil;

    if (!this._reducedMotion && !this.frozen) {
      const k = 1 - Math.pow(0.94, dt);
      this.color = pixMix(this.color, this.colorTarget, k);
      if (this.pokeT > 0) this.pokeT = Math.max(0, this.pokeT - dt);
      if (this.landT > 0) this.landT = Math.max(0, this.landT - dt);
      this.squash = Math.max(0, this.squash - 0.045 * dt);

      const sitTarget = (this.pose === 'sit' || (this.castVisual && this.castVisual.sit)) ? 1 : 0;
      this.sitK += Math.max(-dt / 13, Math.min(dt / 13, sitTarget - this.sitK));
      const sleepTarget = sleeping ? 1 : 0;
      this.sleepK += Math.max(-dt / 26, Math.min(dt / 26, sleepTarget - this.sleepK));

      const gaitTarget = walking && !startled ? 1 : 0;
      this.gaitBlend += Math.max(-dt / 10, Math.min(dt / 10, gaitTarget - this.gaitBlend));

      if (this.act && this.pose === 'idle') {
        this.actT += dt;
        if (this.actT >= this.actDur) this.act = null;
      }

      if (!sleeping && now > this.blinkAt) {
        this.blinkAt = now + 2000 + Math.random() * 3400;
        this.lidA = 1;
        if (Math.random() < 0.6) this.lidB = 1;
      }
      this.lidA = Math.max(0, this.lidA - 0.14 * dt);
      this.lidB = Math.max(0, this.lidB - 0.11 * dt);

      let gx = pixClamp(this.lookX / 80, -1, 1) * this.facing;
      let gy = pixClamp(this.lookY / 80, -0.8, 0.8);
      if (this.gazeMode === 'auto') {
        if (this.castVisual && this.castVisual.lookA) {
          gx = this.castVisual.lookA.x;
          gy = this.castVisual.lookA.y;
        } else if (startled) {
          gx = 0.25;
          gy = this.gazeDir * 0.8;
        } else if (this.pose === 'fall' || this.pose === 'jump') {
          gx = 0.72;
          gy = 0.78;
        } else if (this.pose === 'climb') {
          gx = 0.45;
          gy = -0.82;
        } else if (this.pose === 'turn') {
          gx = 0.85;
          gy = 0;
        } else if (this.pose === 'walk') {
          gx = 0.65;
          gy = 0.08;
        } else if (this.lookX === 0 && this.lookY === 0) {
          gx = 0.45;
          gy = 0.08;
        }
      }
      this.eyeA.x += (gx - this.eyeA.x) * 0.16 * dt;
      this.eyeA.y += (gy - this.eyeA.y) * 0.16 * dt;

      if (this.castVisual && this.castVisual.lookB) {
        this.eyeB.x += (this.castVisual.lookB.x - this.eyeB.x) * 0.16 * dt;
        this.eyeB.y += (this.castVisual.lookB.y - this.eyeB.y) * 0.16 * dt;
      } else if (this.gazeMode === 'manual' || Math.hypot(this.lookX, this.lookY) > 10) {
        this.eyeB.x += (gx - this.eyeB.x) * 0.13 * dt;
        this.eyeB.y += (gy - this.eyeB.y) * 0.13 * dt;
        this.eyeBT = now + 1200;
      } else if (now > this.eyeBT) {
        this.eyeBT = now + 900 + Math.random() * 2200;
        this.eyeB = { x: (Math.random() * 2 - 1) * 0.9, y: (Math.random() * 2 - 1) * 0.7 };
      }
    }

    const startleK = startled ? Math.min(1, (this.startleUntil - now) / 480) : 0;
    const landK = this.landT > 0 ? Math.sin(Math.min(1, this.landT / 22) * Math.PI) : 0;
    const pokeK = this.pokeT > 0 ? Math.sin(this.pokeT / 26 * Math.PI) : 0;
    const actK = this.act ? Math.sin(Math.min(1, this.actT / this.actDur) * Math.PI) : 0;
    const cv = this.castVisual || {};

    let expr = this.expression;
    if (sleeping) expr = 'sleepy';
    else if (privacy) expr = 'shy';
    else if (startled || this.pose === 'drag') expr = 'surprised';
    else if (cv.expr) expr = cv.expr;
    else if (this.act === 'puff') expr = 'display';
    else if (this.pose === 'crouch' || this.pose === 'climb') expr = 'focused';

    let mouth = 'idle';
    if (cv.mouth) mouth = cv.mouth;
    else if (this.act === 'yawn') mouth = 'yawn';
    else if (expr === 'surprised' || expr === 'dizzy') mouth = expr === 'dizzy' ? 'wavy' : 'o';
    else if (expr === 'sad') mouth = 'sad';
    else if (expr === 'smug') mouth = 'smug';
    else if (expr === 'focused' || expr === 'angry' || expr === 'thinking') mouth = 'flat';
    else if (expr === 'happy' || expr === 'display' || expr === 'content') mouth = 'smile';

    const blush = this.blushOverride != null
      ? this.blushOverride > 0.05
      : Boolean(this.pokeT > 0 || expr === 'happy' || expr === 'shy' || expr === 'content' || cv.blush);

    const pupilK = startled || expr === 'surprised' ? 1.38
      : expr === 'focused' || expr === 'angry' ? 0.8
        : expr === 'shy' ? 1.12
          : 1;

    let lidA = this.lidA;
    let lidB = this.lidB;
    if (sleeping || privacy) {
      lidA = 1;
      lidB = 1;
    } else {
      const droop = cv.lidDroop != null ? cv.lidDroop
        : this.act === 'yawn' ? actK * 0.78
          : expr === 'sleepy' ? 0.62
            : expr === 'shy' ? 0.34
              : expr === 'smug' ? 0.38
                : expr === 'thinking' ? 0.22
                  : expr === 'content' ? 0.28
                    : this.pose === 'sit' ? 0.3 + Math.sin(now / 2600) * 0.12
                      : expr === 'happy' ? 0.16
                        : 0;
      lidA = Math.max(lidA, droop);
      lidB = Math.max(lidB, droop * 0.92);
    }

    const eyeA = this.act === 'look' && this.pose === 'idle'
      ? { x: Math.sin(this.actT / 13) * (1 - Math.min(1, this.actT / this.actDur) * 0.75), y: Math.cos(this.actT / 17) * 0.45 }
      : (cv.eyeAOverride || this.eyeA);
    const eyeB = this.act === 'look' && this.pose === 'idle'
      ? { x: -Math.sin(this.actT / 13) * 0.9 * (1 - Math.min(1, this.actT / this.actDur) * 0.75), y: -Math.cos(this.actT / 15) * 0.5 }
      : (cv.eyeBOverride || this.eyeB);

    const fk = flashing ? Math.sin(Math.min(1, (this.flashUntil - now) / 480) * Math.PI) * this.flashStrength : 0;
    const P = derivePixelPalette(this.color, fk);
    const gaitAng = this.gait * Math.PI * 2;
    const armAct = this.act === 'scratch' || this.act === 'stretch';

    const poseFrame = {
      headX: (cv.headX || 0)
        + (this.act === 'stretch' ? actK * 2.3 : 0)
        + (this.act === 'yawn' ? -actK * 1.3 : 0)
        + (this.act === 'look' ? Math.sin(this.actT / 16) * 1.3 * actK : 0)
        + pokeK * 1.1,
      gulp: cv.gulp || 0,
      armK: cv.armK != null ? cv.armK
        : armAct ? Math.min(1, this.actT / 16) * Math.min(1, (this.actDur - this.actT) / 14 + 0.25) : 1,
      armMode: cv.armMode || this.act,
      ripple: cv.ripple != null ? cv.ripple : null,
      ripplePal: cv.rippleOffsetHue != null
        ? derivePixelPalette(pixHslRgb(pixRgbHsl(this.color)[0] + cv.rippleOffsetHue, 0.45, 0.5), 0.2)
        : null,
      pattern: cv.pattern || 0,
      puff: cv.puff != null ? cv.puff
        : this.act === 'puff' ? actK * 0.95
          : expr === 'display' ? 0.55
            : expr === 'angry' ? 0.32
              : sleeping ? 0.1 + Math.sin(now / 1500) * 0.07
                : 0,
      sit: this.sitK,
      sleep: this.sleepK,
      startle: startleK,
      air: this.pose === 'jump' ? 0.75 : this.pose === 'fall' ? Math.min(1, this.vy / 11) : 0,
      landK,
      squash: this.squash,
      expr,
      mouth,
      mouthOpen: Boolean(cv.mouthOpen),
      aimDip: cv.aimDip || 0,
      blush,
      pupilK,
      armUp: Boolean(cv.armUp || armAct),
      hang: Boolean(cv.hang),
      tailHide: Boolean(cv.tailHide),
      anchorX: cv.anchorX || 0,
      anchorY: cv.anchorY || 0,
      t: now,
      gait: this.gait,
      gaitBlend: this.gaitBlend,
      walking,
      climb: this.pose === 'climb',
      turnRatio: this.turnRatio,
      tailSway: walking ? Math.sin(gaitAng + Math.PI) * 1.7
        : sleeping ? Math.sin(now / 2100) * 0.5
          : this.act === 'stretch' ? -actK * 2.2
            : 0,
      bob: this._reducedMotion ? 0
        : sleeping ? Math.sin(now / 1500) * 0.7
          : landK > 0 ? landK * 2.1
            : pokeK > 0 ? -pokeK * 1.7
              : this.act === 'yawn' ? actK * 1.15
                : this.act === 'stretch' ? actK * 1.5
                  : this.pose === 'sit' ? Math.sin(now / 760) * 0.35
                    : this.pose === 'idle' ? Math.sin(now / 520) * 0.55 + (expr === 'happy' ? Math.abs(Math.sin(now / 190)) * -0.55 : 0)
                      : walking ? Math.abs(Math.cos(gaitAng)) * -0.8
                        : this.pose === 'crouch' ? 1.9
                          : (cv.bob || 0),
      rock: walking ? Math.sin(gaitAng) * 1.0
        : cv.rock != null ? cv.rock
          : this.act === 'look' ? Math.sin(this.actT / 16) * 0.8
            : pokeK > 0 ? Math.sin(this.pokeT / 4.2) * pokeK * 1.1
              : (this.pose === 'idle' || this.pose === 'sit') ? Math.sin(now / 1500) * 0.35
                : 0,
      tailCurl: sleeping ? 1
        : this.pose === 'sit' ? 0.92
          : startled ? 0.98
            : this.act === 'stretch' ? 0.3
              : this.act === 'yawn' ? 0.9
                : this.pose === 'crouch' ? 0.95
                  : this.pose === 'jump' ? 0.22
                    : this.pose === 'drag' || this.pose === 'fall' ? 0.92
                      : this.pose === 'climb' ? 0.88 + Math.sin(now / 800) * 0.08
                        : walking ? 0.62 + Math.sin(gaitAng * 0.5) * 0.14
                          : this.pose === 'cast' ? 0.85
                            : 0.72 + Math.sin(now / 1350) * 0.17,
      eyeA,
      eyeB,
      lidA,
      lidB,
      dangle: this.pose === 'drag',
      flash: flashing || expr === 'display',
    };

    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    this.renderer.renderFrame({
      now,
      dt,
      scrollX: sx,
      scrollY: sy,
      frozen: this.frozen,
      reduced: this._reducedMotion,
      x: this.x,
      y: this.y,
      dir: this.facing,
      heightAboveGround: Math.max(0, this.groundY - this.y),
      groundY: this.groundY,
      climbSide: this.climbSide,
      palette: P,
      poseFrame,
      flashStrength: fk,
      castVisual: this.castVisual,
    });
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.stop();
    this._listeners.clear();
    this.renderer.destroy();
  }
}

/**
 * 纯 Pixel 木偶快捷构造入口
 */
export function createPixelPet(pack, options = {}) {
  return new PixelPuppetActor(pack, options).start();
}
