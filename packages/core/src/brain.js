/**
 * Pawge Behaviour Brain — 轻量级自主行为大脑（第 4 步）
 * - 一条隐形精力/困倦节律：不暴露任何数值参数，只在内部平滑驱动活动与地面睡眠循环
 * - 行为序列：地面待机（张望/打哈欠伸懒腰）、散步、拜访可见平台（坐下/阅读/张望/轻巡逻）、
 *   安全走出边缘或回地面、困倦回地面三段式入睡与醒来
 * - 不打扰纪律：表单聚焦时主动避让绝不靠近或穿越；拖拽即刻让位；手控命令优先；绝不主动冒泡说话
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

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (!el.matches(EDITABLE_SELECTOR)) return false;
  const t = (el.getAttribute('type') || '').toLowerCase();
  if (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset') return false;
  return !el.disabled;
}

export class BehaviourBrain {
  constructor({ perception, walker, pet, onStateChange = null, autonomy = true }) {
    this.perception = perception;
    this.walker = walker;
    this.pet = pet;
    this.onStateChange = onStateChange;

    this.enabled = true;
    this.autonomy = Boolean(autonomy);
    this.state = 'ground_idle'; // 'paused' | 'ground_idle' | 'ground_walk' | 'visiting_jump' | 'visiting_climb' | 'platform_stay' | 'leaving_plat' | 'going_to_sleep' | 'sleeping' | 'yielding_form'
    this.stateDetail = this.autonomy ? '地面小憩' : '静候陪伴';

    // 隐形内在节律 [0, 1]（绝不外显数值）
    this._energy = 0.74;
    this._stateTimer = 3.6;
    this._elapsed = 0;

    // 行为去重与冷却
    this._lastGroundPose = null;
    this._lastPlatformId = null;
    this._lastVisitAt = -10;
    this._cooldownUntil = 1.6;
    this._climbPausedOnce = false;
    this._platformPhase = 'pose';
    this._platformSubTimer = 0;
    this._sleepSubPhase = 'approach'; // 'approach' | 'yawn' | 'sleeping' | 'waking' | 'happy_wake'
    this._sleepDuration = 19;
    this._sleepElapsed = 0;
    this._happyWakeTimer = 0;

    // 表单聚焦防打扰状态
    this._focusedInput = null;
    this._focusGraceUntil = 0;

    this._log = [];
    this._reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this._raf = 0;
    this._lastTs = performance.now();
    this._bound = [];
  }

  _record(action, detail) {
    this._log.push({
      sec: Number(this._elapsed.toFixed(1)),
      state: this.state,
      action,
      detail,
    });
    if (this._log.length > 60) this._log.shift();
  }

  getLog() {
    return this._log.slice();
  }

  getState() {
    return {
      state: this.state,
      detail: this.stateDetail,
      formFocused: this._isFormActive(),
      elapsedSec: Number(this._elapsed.toFixed(1)),
    };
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
    if (isEditableElement(document.activeElement)) {
      this._focusedInput = document.activeElement;
      return true;
    }
    if (this._focusedInput && this._focusedInput.isConnected && document.activeElement === this._focusedInput) {
      return true;
    }
    return performance.now() < this._focusGraceUntil;
  }

  _getFocusedFormBox() {
    const el = this._focusedInput && this._focusedInput.isConnected ? this._focusedInput : null;
    const active = el || (isEditableElement(document.activeElement) ? document.activeElement : null);
    if (!active) return null;
    const container = active.closest('form') || active.closest('.demo-card, fieldset, .field') || active;
    const r = container.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return {
      left: r.left - 48,
      top: r.top - 34,
      right: r.right + 48,
      bottom: r.bottom + 34,
    };
  }

  _isXInsideBox(x, box) {
    return Boolean(box && x >= box.left && x <= box.right);
  }

  _doesRectOverlapBox(r, box) {
    if (!r || !box) return false;
    return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
  }

  _pickSafeGroundX(preferredMargin = 42, minDistFromCurrent = 60) {
    const m = this.walker.getMetrics();
    const minX = m.minGroundX + preferredMargin;
    const maxX = Math.max(minX + 10, m.maxGroundX - 18);
    const formBox = this._getFocusedFormBox();

    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = randRange(minX, maxX);
      if (attempt < 7 && Math.abs(candidate - this.walker.feetX) < minDistFromCurrent) continue;
      if (this.perception.isPointBlocked(candidate, m.groundY - 24, 16, 16)) continue;
      if (formBox && m.groundY >= formBox.top && m.groundY - 110 <= formBox.bottom && this._isXInsideBox(candidate, formBox)) {
        continue;
      }
      return candidate;
    }
    // 回退到远离表单一侧的安全角落
    if (formBox) {
      if (m.vw - formBox.right >= 64) return clamp(formBox.right + 42, minX, maxX);
      if (formBox.left >= 64) return clamp(formBox.left - 42, minX, maxX);
    }
    return clamp(m.maxGroundX - 36, minX, maxX);
  }

  _pickVisitablePlatform() {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const list = [];

    for (const p of this.perception.platforms) {
      const r = this.perception.getViewportRect(p, true);
      if (!r || r.width < 60) continue;
      // 仅拜访当前视口清晰可见、上方留足宠物站立空间的平台（绝不抢滚动条）
      if (r.top < 96 || r.top > m.vh - 64) continue;
      const cx = r.left + r.width * 0.5;
      if (this.perception.isPointBlocked(cx, r.top, 12, 8)) continue;
      if (formBox && (this._doesRectOverlapBox(r, formBox) || this._isXInsideBox(cx, formBox))) continue;
      list.push({ plat: p, rect: r });
    }

    if (!list.length) return null;
    const fresh = list.filter((x) => x.plat.id !== this._lastPlatformId);
    const pool = fresh.length ? fresh : list;
    // 偏向选择距离适中、不同高度的有趣平台（按钮/图片/标题/代码块/引用）
    return pickRandom(pool).plat;
  }

  _pickSafeEdgeDir(plat, rect) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const dirs = [];

    for (const dir of [-1, 1]) {
      const dropX = dir > 0 ? rect.right + 16 : rect.left - 16;
      if (dropX < m.minGroundX || dropX > m.maxGroundX) continue;
      if (this.perception.isPointBlocked(dropX, rect.top + 80, 14, 18)) continue;
      if (this.perception.isPointBlocked(dropX, m.groundY - 20, 14, 18)) continue;
      if (formBox && this._isXInsideBox(dropX, formBox)) continue;
      dirs.push(dir);
    }
    if (!dirs.length) return null;
    return pickRandom(dirs);
  }

  /**
   * 外部通知：用户手动触发拖拽/点击
   */
  notifyUserInteract(phase, type = 'drag', meta = null) {
    if (phase === 'start') {
      this.walker.cancelWalk();
      if (this.state === 'sleeping') {
        this._sleepSubPhase = 'approach';
      }
      this._setState('paused', '响应拖拽互动', 0);
      return;
    }
    if (meta?.wasSleeping) {
      this._sleepSubPhase = 'approach';
      this._energy = Math.max(this._energy, 0.42);
      this._happyWakeTimer = 2.0;
    }
    const cool = type === 'click' ? 3.2 : 3.6;
    this._cooldownUntil = this._elapsed + cool;
    this._setState('paused', meta?.wasSleeping ? '被轻拍唤醒' : '互动后小憩', cool);
  }

  /**
   * 外部通知：用户点击页脚指引按钮或点击绿色平台（手动命令绝对优先）
   */
  notifyManualCommand(label = '手动命令', holdSec = 4.6) {
    this.walker.cancelWalk();
    this._cooldownUntil = this._elapsed + holdSec;
    this._lastVisitAt = this._elapsed;
    this._setState('paused', `执行${label}`, holdSec);
  }

  start() {
    this.walker.setAutoPatrol(false);

    const onFocusIn = (e) => {
      if (!isEditableElement(e.target)) return;
      this._focusedInput = e.target;
      this._focusGraceUntil = performance.now() + 800;
      this._onFormFocused();
    };

    const onFocusOut = (e) => {
      if (this._focusedInput && (e.target === this._focusedInput || !isEditableElement(document.activeElement))) {
        this._focusedInput = isEditableElement(document.activeElement) ? document.activeElement : null;
        this._focusGraceUntil = performance.now() + 900;
      }
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    this._bound = [
      () => document.removeEventListener('focusin', onFocusIn, true),
      () => document.removeEventListener('focusout', onFocusOut, true),
    ];

    this._lastTs = performance.now();
    this._record('init', '自主行为大脑就绪');

    const tick = (now) => {
      const dt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;
      this.step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  _onFormFocused() {
    if (this.walker.mode === 'drag') return;
    if (this.state === 'visiting_jump') {
      this.walker.cancelWalk();
    }
    if (this.state === 'visiting_climb') {
      this.walker.abortClimbApproach();
    }

    const box = this._getFocusedFormBox();
    if (!box) return;

    // 若站在地面且恰好位于表单扩展安全区范围内，立即礼貌退至两侧空白处，绝不靠近或穿越
    if (this.walker.mode === 'ground') {
      const m = this.walker.getMetrics();
      if (this._isXInsideBox(this.walker.feetX, box)) {
        const rightOpt = m.vw - box.right >= 64 ? clamp(box.right + 46, m.minGroundX, m.maxGroundX) : null;
        const leftOpt = box.left >= 64 ? clamp(box.left - 46, m.minGroundX, m.maxGroundX) : null;
        let escapeX = null;
        if (rightOpt !== null && leftOpt !== null) {
          escapeX = Math.abs(rightOpt - this.walker.feetX) <= Math.abs(leftOpt - this.walker.feetX) ? rightOpt : leftOpt;
        } else {
          escapeX = rightOpt ?? leftOpt;
        }
        if (escapeX !== null && Math.abs(escapeX - this.walker.feetX) > 12) {
          this.walker.walkToGroundX(escapeX, 76);
        } else {
          this.walker.cancelWalk();
          this.pet.setPose('stand').setSpeed(0).setExpression('neutral');
        }
      } else {
        this.walker.cancelWalk();
        this.pet.setPose('stand').setSpeed(0).setExpression('neutral');
      }
      this._setState('yielding_form', '避让表单输入', 1.2);
      return;
    }

    // 若正在平台上且在表单下方/附近可能穿过表单，切到安全守望停驻
    if (this.walker.mode === 'platform') {
      this.walker.cancelWalk();
      this.pet.setPose('sit').setSpeed(0).setExpression('neutral');
      this._setState('yielding_form', '静待输入完成', 1.2);
    }
  }

  step(dt) {
    if (!this.enabled || dt <= 0) return;
    this._elapsed += dt;

    if (this._reducedMotion) return;

    // 更新隐形精力节律
    if (this.state === 'sleeping') {
      this._energy = clamp(this._energy + 0.045 * dt, 0, 1);
    } else if (this.state === 'platform_stay' || this.state === 'ground_idle' || this.state === 'yielding_form') {
      this._energy = clamp(this._energy - 0.009 * dt, 0, 1);
    } else if (this.state !== 'paused') {
      this._energy = clamp(this._energy - 0.014 * dt, 0, 1);
    }

    // 1. 若用户拖拽、跳跃或空中下落中，行为大脑保持让位（攀爬大平台中途允许一次自然短暂停顿观望）
    if (this.walker.isBusy()) {
      if ((this.state === 'visiting_jump' || this.state === 'visiting_climb') && this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (
        this.state === 'visiting_climb' &&
        this.walker.mode === 'climb' &&
        !this._climbPausedOnce &&
        this.walker._climb?.phase === 'climb' &&
        this.walker._climb.dir < 0 &&
        this.walker._climb.offsetY < (this.walker.perception.getViewportRect(this.walker._climb.platform, true)?.height ?? 0) * 0.62 &&
        Math.random() < 0.25
      ) {
        this._climbPausedOnce = true;
        this.walker.pauseClimb(0.85);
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
          this._setState('ground_idle', '静候陪伴', 0);
        } else if (this.walker.mode === 'platform') {
          this._enterPlatformStay();
        } else {
          this._enterGroundIdle(randRange(3.2, 5.2));
        }
      }
      return;
    }

    // 4. 用户正在表单内输入 -> 持续保持不打扰避让态（纪律项：不随 autonomy 关闭）
    if (this._isFormActive()) {
      if (this.state !== 'yielding_form') {
        this._onFormFocused();
      }
      return;
    } else if (this.state === 'yielding_form') {
      if (!this.autonomy) {
        this._setState('ground_idle', '静候陪伴', 0);
      } else if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._enterGroundIdle(randRange(2.5, 4.5));
      }
      return;
    }

    // 若站长显式关闭自主行为，仅保留上述表单避让与拖拽让位，不主动探索/散步/睡觉
    if (!this.autonomy) return;

    // 5. 若刚完成平台跳跃或攀爬到达，衔接进 platform_stay
    if (this.state === 'visiting_jump' || this.state === 'visiting_climb') {
      this._climbPausedOnce = false;
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._enterGroundIdle(randRange(3.0, 4.8));
      }
      return;
    }

    // 6. 正在走下边缘结束并着陆地面/下层台
    if (this.state === 'leaving_plat') {
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (this._energy <= 0.22) {
        this._beginGoingToSleep();
      } else {
        this._enterGroundIdle(randRange(3.0, 5.0));
      }
      return;
    }

    // 7. 睡眠前奏（回地面 -> 找安心位置 -> 哈欠伸懒腰 -> 三段式入睡）
    if (this.state === 'going_to_sleep') {
      this._stepGoingToSleep(dt);
      return;
    }

    // 8. 深度睡眠循环与定时苏醒
    if (this.state === 'sleeping') {
      this._stepSleeping(dt);
      return;
    }

    // 9. 检查是否到了该困倦休息的时间
    if (this._energy <= 0.22) {
      this._beginGoingToSleep();
      return;
    }

    // 10. 平台上停留序列
    if (this.state === 'platform_stay') {
      if (this.walker.mode !== 'platform') {
        this._enterGroundIdle(randRange(3.0, 5.0));
        return;
      }
      this._stepPlatformStay(dt);
      return;
    }

    // 11. 地面行走中
    if (this.state === 'ground_walk') {
      this._stateTimer -= dt;
      if (!this.walker._walkTarget || this._stateTimer <= 0) {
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

  _enterGroundIdle(duration = 4.5) {
    const choices = ['stand', 'look_around', 'sit', 'groom', 'eat', 'bounce'];
    if (this._energy < 0.45 && this._lastGroundPose !== 'yawn_stretch') {
      choices.push('yawn_stretch', 'yawn_stretch');
    } else if (this._lastGroundPose !== 'wave' && Math.random() < 0.22) {
      choices.push('wave');
    }
    const filtered = choices.filter((c) => c !== this._lastGroundPose);
    const pose = pickRandom(filtered.length ? filtered : choices);
    this._lastGroundPose = pose;

    const actualDur =
      pose === 'yawn_stretch'
        ? 2.05
        : pose === 'bounce'
          ? randRange(2.8, 3.8)
          : pose === 'groom' || pose === 'eat'
            ? randRange(3.6, 5.2)
            : duration;
    const exprMap = {
      wave: 'happy',
      yawn_stretch: 'sleepy',
      sit: 'content',
      groom: 'content',
      eat: 'happy',
      bounce: 'happy',
      look_around: 'neutral',
      stand: 'neutral',
    };
    const expr = exprMap[pose] || 'neutral';
    this.pet.setSpeed(0).setPose(pose).setExpression(expr);

    const detailMap = {
      stand: '地面待机',
      look_around: '地面张望',
      sit: '地面静坐',
      groom: '理毛整理',
      eat: '品尝小点心',
      bounce: '开心蹦跳',
      yawn_stretch: '打哈欠伸懒腰',
      wave: '挥手致意',
    };
    this._setState('ground_idle', detailMap[pose] || '地面小憩', actualDur);
  }

  _chooseNextGroundAction() {
    if (this._energy <= 0.22) {
      this._beginGoingToSleep();
      return;
    }

    const canVisit = this._elapsed - this._lastVisitAt >= 11;
    const visitTarget = canVisit ? this._pickVisitablePlatform() : null;

    // 有节奏地决定是跳去或爬去拜访可见平台，还是地面散步、或是温和待机
    const roll = Math.random();
    if (visitTarget && roll < 0.56) {
      this._lastPlatformId = visitTarget.id;
      this._lastVisitAt = this._elapsed;
      const m = this.walker.getMetrics();
      const vr = this.perception.getViewportRect(visitTarget, true);
      const rise = vr ? m.groundY - vr.top : 0;
      const climbOk = this.walker.canClimbToPlatform(visitTarget);

      if (climbOk && (rise > 220 || (visitTarget.kind === 'image' && Math.random() < 0.72))) {
        this._climbPausedOnce = false;
        if (this.walker.climbToPlatform(visitTarget, { allowScroll: false })) {
          this._setState('visiting_climb', `沿侧边爬上「${visitTarget.kindLabel}」`, 0);
          return;
        }
      }

      const ok = this.walker.goToPlatform(visitTarget, { allowScroll: false });
      if (ok) {
        this._setState('visiting_jump', `前往「${visitTarget.kindLabel}」`, 0);
        return;
      }
    }

    if (this.state !== 'ground_walk' || Math.random() < 0.65) {
      const targetX = this._pickSafeGroundX(42, 70);
      const spd = Math.round(randRange(30, 44));
      if (this.walker.walkToGroundX(targetX, spd)) {
        this.pet.setExpression('neutral');
        this._setState('ground_walk', '地面散步', randRange(4.5, 8.5));
        return;
      }
    }

    this._enterGroundIdle(randRange(4.0, 6.8));
  }

  _enterPlatformStay() {
    const plat = this.walker.anchorPlatform;
    if (!plat) {
      this._enterGroundIdle(4.0);
      return;
    }
    this._lastPlatformId = plat.id;
    const stayTotal = randRange(8.5, 14.5);
    this._platformPhase = 'pose';
    this._platformSubTimer = Math.min(stayTotal * 0.55, randRange(4.2, 6.8));

    let pose = 'sit';
    let expr = 'content';
    const roll = Math.random();
    if ((plat.kind === 'heading' || plat.kind === 'quote' || plat.kind === 'code') && roll < 0.45) {
      pose = 'read';
      expr = 'thinking';
    } else if (roll < 0.64) {
      pose = 'sit';
      expr = 'content';
    } else if (roll < 0.78) {
      pose = 'groom';
      expr = 'content';
    } else if (roll < 0.9) {
      pose = 'peek';
      expr = 'thinking';
    } else {
      pose = 'look_around';
      expr = 'neutral';
    }

    this.pet.setSpeed(0).setPose(pose).setExpression(expr);
    const labelMap = {
      sit: '静坐晃脚',
      read: '阅读页面',
      groom: '整理羽毛',
      peek: '趴边探头',
      look_around: '高处张望',
    };
    this._setState('platform_stay', `在「${plat.kindLabel}」上${labelMap[pose] || '休憩'}`, stayTotal);
  }

  _stepPlatformStay(dt) {
    this._stateTimer -= dt;
    this._platformSubTimer -= dt;

    if (this._stateTimer <= 0) {
      // 离开当前平台：高台优先侧边攀爬而下，否则走下安全边缘或回地面
      const plat = this.walker.anchorPlatform;
      const rect = plat ? this.perception.getViewportRect(plat, true) : null;
      const m = this.walker.getMetrics();
      const rise = rect ? m.groundY - rect.top : 0;

      if (this.walker.canClimbDownFromPlatform() && (rise > 200 || Math.random() < 0.55)) {
        if (this.walker.climbDownFromPlatform()) {
          this._setState('leaving_plat', '沿侧边爬下', 0);
          return;
        }
      }

      const safeDir = plat && rect ? this._pickSafeEdgeDir(plat, rect) : null;
      if (safeDir !== null && Math.random() < 0.72) {
        this.walker.walkOffEdge(safeDir);
        this._setState('leaving_plat', '走下平台边缘', 0);
      } else {
        this.walker.returnToGround();
        this._setState('leaving_plat', '落回地面', 0);
      }
      return;
    }

    if (this._platformSubTimer <= 0 && !this.walker._walkTarget) {
      const plat = this.walker.anchorPlatform;
      const span = plat ? plat.standMaxOffset - plat.standMinOffset : 0;
      if (this._platformPhase === 'pose' && span > 46) {
        this._platformPhase = 'stroll';
        this._platformSubTimer = randRange(2.4, 4.2);
        const dest = randRange(plat.standMinOffset + 6, plat.standMaxOffset - 6);
        this.walker.walkOnPlatformTo(dest, 28);
        this.pet.setExpression('neutral');
      } else {
        this._platformPhase = 'pose';
        this._platformSubTimer = Math.max(2.5, this._stateTimer);
        const nextPose = pickRandom(['sit', 'groom', 'peek', 'look_around']);
        const exprMap = { sit: 'happy', groom: 'content', peek: 'thinking', look_around: 'neutral' };
        this.pet.setSpeed(0).setPose(nextPose).setExpression(exprMap[nextPose] || 'neutral');
      }
    }
  }

  _beginGoingToSleep() {
    if (this.walker.mode === 'platform') {
      this.walker.returnToGround();
    }
    this._sleepSubPhase = 'approach';
    this._setState('going_to_sleep', '困倦回地面休息', 8.0);
  }

  _stepGoingToSleep(dt) {
    if (this.walker.mode !== 'ground') return;

    if (this._sleepSubPhase === 'approach') {
      this._stateTimer -= dt;
      if (!this.walker._walkTarget || this._stateTimer <= 0) {
        this.walker.cancelWalk();
        const restX = this._pickSafeGroundX(48, 30);
        if (this._stateTimer > 1.5 && Math.abs(restX - this.walker.feetX) > 26) {
          this.walker.walkToGroundX(restX, 34);
          return;
        }
        // 到位后先舒展打个哈欠，再侧身入睡
        this._sleepSubPhase = 'yawn';
        this._stateTimer = 2.02;
        this.pet.setSpeed(0).setPose('yawn_stretch').setExpression('sleepy');
        return;
      }
    }

    if (this._sleepSubPhase === 'yawn') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'sleeping';
        this._sleepElapsed = 0;
        this._sleepDuration = randRange(17, 23);
        this.pet.setSpeed(0).setExpression('sleepy').sleep();
        this._setState('sleeping', '安心侧卧睡眠', this._sleepDuration);
      }
    }
  }

  _stepSleeping(dt) {
    if (this._sleepSubPhase === 'waking') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'approach';
        this._happyWakeTimer = 2.4;
        this.pet.setExpression('happy');
        this._enterGroundIdle(randRange(3.5, 5.5));
      }
      return;
    }

    this._sleepElapsed += dt;
    if (this._sleepElapsed >= this._sleepDuration || (this._sleepElapsed >= 15 && this._energy >= 0.94)) {
      this._sleepSubPhase = 'waking';
      this._stateTimer = 1.2;
      this.pet.wake();
    }
  }

  destroy() {
    if (this._raf) cancelAnimationFrame(this._raf);
    for (const off of this._bound) off();
    this._bound = [];
  }
}
