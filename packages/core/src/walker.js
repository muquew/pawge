/**
 * Pawge Page Walker — 页面平台站立 / 行走 / 跳跃 / 边缘掉落 / 滚动跟随控制器
 * 严格只通过通用木偶引擎 (PetPuppet) 公开 API 驱动，零入侵引擎内部状态。
 *
 * 移动纪律（li：“想去哪就老老实实的走”）：一切长距离移动必须沿地面/
 * 台面行走或沿侧边攀爬连续完成；跳跃只允许短间隙（横向 ≤170px、
 * 上升 ≤150px、下落 ≤240px），且必须先走近起跳点。跨平台先诚实下降
 * 到地面再走/爬过去；回地面/回视口/隐私避让同样不许瞬移钳位或长跳。
 * 所有入口（自主、技能接近、公开 goToPlatform、点击台沿）共用这套路由。
 * 攀爬只沿看得见的侧边段：透明文字/容器没有墙面，元素底边以下
 * 没有墙面延长线——够不着底边就短跳抓墙或换目标，爬下到底边松手落下。
 */
const JUMP_MAX_DX = 170;
const JUMP_MAX_RISE = 150;
const JUMP_MAX_DROP = 240;
const CLIMB_PREFER_RISE = 105;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function samplePointDark(vpX, vpY, ignoreEl) {
  let prevPtr = null;
  if (ignoreEl) {
    prevPtr = ignoreEl.style.pointerEvents;
    ignoreEl.style.pointerEvents = 'none';
  }
  const under = document.elementFromPoint(clamp(vpX, 2, window.innerWidth - 2), clamp(vpY, 2, window.innerHeight - 2));
  if (ignoreEl) {
    ignoreEl.style.pointerEvents = prevPtr;
  }
  let cur = under;
  while (cur && cur.nodeType === 1) {
    const bg = window.getComputedStyle(cur).backgroundColor;
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
      const m = bg.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
      if (m) {
        const lum = (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255;
        return lum < 0.36;
      }
    }
    cur = cur.parentElement;
  }
  return false;
}

export class PageWalker {
  constructor({
    slotEl,
    pet,
    petPack,
    perception,
    onStateChange = null,
    autoPatrol = true,
    onUserInteract = null,
    spawn = 'bottom-right',
  }) {
    this.slotEl = slotEl;
    this.pet = pet;
    this.petPack = petPack;
    this.perception = perception;
    this.onStateChange = onStateChange;
    this.autoPatrol = Boolean(autoPatrol);
    this.onUserInteract = onUserInteract;
    this.spawn = spawn ?? 'bottom-right';

    this.mode = 'ground'; // 'ground' | 'platform' | 'climb' | 'drag' | 'air' | 'jump'
    this.anchorPlatform = null;
    this.platformOffsetX = 0;
    this.platformRatio = 0.5;
    this.walkingOffEdge = false;
    this.walkOffDir = 1;

    this.feetX = 0;
    this.feetY = 0;
    this.facing = -1;

    this._vy = 0;
    this._vx = 0;
    this._ignorePlatformsDuringFall = false;
    this._ignorePlatformId = null;
    this._walkTarget = null; // { type: 'ground' | 'platform', target: number, speed: number }
    this._walkPoseOverride = null; // 持续状态（如隐私捂眼）行走期间保持的 pose，brain 设置
    this._slotW = 116;
    this._slotH = 116;
    this._motionMql = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    this._idleMode = 'stand';
    this._modeTimer = 2.2;
    this._lastBackdrop = 'light';
    this._modalYieldActive = false;
    this._savedStageZ = '';
    this._savedSlotOpacity = '';
    this._savedSlotPointer = '';

    // 跳跃、攀爬与接近状态机
    this._approach = null; // { platform, targetOffsetX, afterWalk: 'jump' }
    this._jump = null;     // { startX, startY, targetPlatform, targetOffsetX, duration, crouchDur, elapsed, peakLift }
    this._climb = null;    // { phase, platform, side, dir, lastDir, offsetY, ... }
    this._pendingClimb = null;
    this._pendingTravel = null; // { plat, opts } 下降到地面后继续前往的目标台
    this._scrollWaitTimer = null;

    // 拖拽态
    this._dragMoved = false;
    this._downZone = 'body';
    this._dragStartMouse = { x: 0, y: 0 };
    this._dragStartFeet = { x: 0, y: 0 };
    this._lastDragMouse = { x: 0, y: 0, t: 0 };
    this._dragVx = 0;
    this._dragVy = 0;

    // 点击 / 连点 / 落地缓冲 / 边缘回收 / 急滚反馈状态
    this._clickTimes = [];
    this._clickDizzyUntil = 0;
    this._clickResetTimer = null;
    this._clickWaveTimer = null;
    this._clickHop = null;
    this._wasCoverEyesBeforeDrag = false;
    this._lastPointerClient = null;
    this._landLockUntil = 0;
    this._edgeRecoverTimer = null;
    this._scrollReactActive = false;
    this._scrollReactUntil = 0;
    this._scrollReactCooldownUntil = 0;
    this._lastScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    this._lastScrollAt = 0;
    this._scrollBurstSamples = [];
    this._preDragMode = 'ground';
    this._preDragPlatform = null;
    this._preDragPlatOffset = 0;
    this._dragPeakVx = 0;
    this._dragPeakVy = 0;

    this._raf = 0;
    this._lastTs = performance.now();
    this._blinkTimer = 0;
    this._unsubPerception = null;
    this._bound = [];
  }

  _refreshSlotSize() {
    this._slotW = this.slotEl.clientWidth || 116;
    this._slotH = this.slotEl.clientHeight || 116;
  }

  _getMetrics() {
    const vb = this.petPack?.viewBox || { width: 260, height: 260, originX: 130, originY: 224 };
    const slotW = this._slotW;
    const slotH = this._slotH;
    const feetXInSlot = slotW * ((vb.originX ?? vb.width * 0.5) / vb.width);
    const feetYInSlot = slotH * ((vb.originY ?? vb.height * 0.86) / vb.height);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const safeMarginX = Math.min(Math.max(44, Math.round(slotW * 0.38)), Math.max(24, Math.round(vw * 0.14)));
    const dragMinY = Math.max(96, Math.round(slotH * 0.84));
    const airMinY = Math.max(84, Math.round(slotH * 0.72));
    return {
      slotW,
      slotH,
      feetXInSlot,
      feetYInSlot,
      vw,
      vh,
      minGroundX: safeMarginX,
      maxGroundX: Math.max(safeMarginX + 16, vw - safeMarginX),
      dragMinX: safeMarginX,
      dragMaxX: Math.max(safeMarginX + 16, vw - safeMarginX),
      dragMinY,
      airMinY,
      groundY: vh - Math.max(2, slotH - feetYInSlot),
    };
  }

  getMetrics() {
    return this._getMetrics();
  }

  /** 短间隙跳跃是否成立（移动纪律的硬上限，所有起跳点共用） */
  _jumpFeasible(fromX, fromY, landX, landY) {
    return Math.abs(landX - fromX) <= JUMP_MAX_DX
      && (fromY - landY) <= JUMP_MAX_RISE
      && (landY - fromY) <= JUMP_MAX_DROP;
  }

  /** 取消一切待执行的跨台行程（拖拽/打断/显式回地面时） */
  cancelTravel() {
    this._pendingTravel = null;
    this._pendingClimb = null;
    this._approach = null;
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }
  }

  /**
   * 从当前台面诚实下降到地面：能爬就沿侧边爬下；不能爬就走到边缘落下；
   * 只有矮台（≤240px）才允许原地轻落。绝不瞬移钳位 feetY。
   */
  _descendToGround() {
    if (this.mode === 'ground') return true;
    if (this.mode === 'climb' && this._climb) {
      if (this._climb.phase === 'approach_ground') return this.abortClimbApproach();
      if (this._climb.phase === 'climb') return this.resumeClimb(1);
      return true; // latch/crest/step_to_edge 进行中，落地后由 pending 接管
    }
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const m = this._getMetrics();
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    const height = rect ? m.groundY - rect.top : 0;
    if (this.climbDownFromPlatform()) return true;
    if (height > JUMP_MAX_DROP) return this.walkOffEdge();
    this._enterAir(0, 45, true);
    return true;
  }

  setAutoPatrol(enabled) {
    this.autoPatrol = Boolean(enabled);
  }

  // 持续状态行走 pose 覆盖：如敏感聚焦期间逃逸行走仍保持 cover_eyes，不被 stand 抢占
  setWalkPoseOverride(pose) {
    this._walkPoseOverride = pose || null;
  }

  _walkPose() {
    return this._walkPoseOverride || 'stand';
  }

  isLanding() {
    return performance.now() < this._landLockUntil;
  }

  isBusy() {
    return (
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      this.mode === 'climb' ||
      Boolean(this._approach) ||
      Boolean(this._clickHop) ||
      this.isLanding() ||
      performance.now() < this._clickDizzyUntil ||
      this.walkingOffEdge ||
      Boolean(this._scrollWaitTimer)
    );
  }

  // ---- 统一 LocomotionAdapter 公共契约（供 BehaviourBrain 无耦合调用）----

  isPlatformOnly() {
    return false;
  }

  hasWalkTarget() {
    return Boolean(this._walkTarget);
  }

  hasPendingTransit() {
    return Boolean(this._approach || this._clickHop || this.walkingOffEdge);
  }

  isTransitBusy() {
    return (
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      this.mode === 'climb' ||
      Boolean(this._approach) ||
      Boolean(this._clickHop)
    );
  }

  isInFlightTransit() {
    return this.isTransitBusy() || this.walkingOffEdge || Boolean(this._walkTarget);
  }

  clearApproach() {
    if (this._approach) this.cancelWalk(true);
  }

  isManualClimbHold() {
    const c = this._climb;
    return this.mode === 'climb' && c?.phase === 'climb' && c.dir === 0 && !(c.holdTimer > 0);
  }

  tryMidClimbPause(maxRatio = 0.62, chance = 0.25, durationSec = 0.85) {
    const c = this._climb;
    if (this.mode !== 'climb' || !c || c.phase !== 'climb' || !(c.dir < 0)) return false;
    const vr = this.perception?.getViewportRect(c.platform, true);
    if (!(c.offsetY < (vr?.height ?? 0) * maxRatio)) return false;
    if (Math.random() >= chance) return false;
    this.pauseClimb(durationSec);
    return true;
  }

  getWallGapPx() {
    return this._getWallGapPx();
  }

  syncModalOverlay() {
    this._syncModalOverlay();
  }

  getActivePlatformRefs() {
    return [
      this.anchorPlatform,
      this._climb ? this._climb.platform : null,
      this._approach ? this._approach.platform : null,
      this._jump ? this._jump.targetPlatform : null,
      this._pendingClimb ? this._pendingClimb.platform : null,
    ].filter(Boolean);
  }

  cancelWalk(clearApproach = false) {
    this._walkTarget = null;
    if (clearApproach) {
      this._approach = null;
      if (this._scrollWaitTimer) {
        clearTimeout(this._scrollWaitTimer);
        this._scrollWaitTimer = null;
      }
      this.pet.setSpeed(0);
    }
  }

  walkToGroundX(targetX, speed = 38) {
    if (this.mode !== 'ground' || this.isBusy()) return false;
    const m = this._getMetrics();
    const goal = clamp(targetX, m.minGroundX, m.maxGroundX);
    if (Math.abs(goal - this.feetX) <= 6) {
      this._walkTarget = null;
      this.pet.setSpeed(0).setPose(this._walkPose());
      return true;
    }
    this.facing = goal >= this.feetX ? 1 : -1;
    this._walkTarget = { type: 'ground', target: goal, speed };
    this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(speed);
    return true;
  }

  walkOnPlatformTo(offsetX, speed = 28) {
    if (this.mode !== 'platform' || !this.anchorPlatform || this.isBusy()) return false;
    const goal = clamp(offsetX, this.anchorPlatform.standMinOffset, this.anchorPlatform.standMaxOffset);
    if (Math.abs(goal - this.platformOffsetX) <= 5) {
      this._walkTarget = null;
      this.pet.setSpeed(0).setPose(this._walkPose());
      return true;
    }
    this.facing = goal >= this.platformOffsetX ? 1 : -1;
    this._walkTarget = { type: 'platform', target: goal, speed };
    this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(speed);
    return true;
  }

  _notifyState() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.getSnapshot());
      } catch (_) {}
    }
  }

  getSnapshot() {
    return {
      mode: this.mode,
      feetX: Math.round(this.feetX),
      feetY: Math.round(this.feetY),
      platformId: this.anchorPlatform ? this.anchorPlatform.id : (this._climb ? this._climb.platform.id : null),
      platformKind: this.anchorPlatform ? this.anchorPlatform.kind : (this._climb ? this._climb.platform.kind : null),
      platformLabel: this.anchorPlatform ? this.anchorPlatform.kindLabel : (this._climb ? this._climb.platform.kindLabel : null),
      walkingOffEdge: this.walkingOffEdge,
      climbPhase: this._climb ? this._climb.phase : null,
      climbDir: this._climb ? this._climb.dir : 0,
      climbSide: this._climb ? this._climb.side : null,
    };
  }

  _getWallGapPx() {
    return Math.max(12, Math.round(this._slotW * 0.14));
  }

  _getWallFeetX(rect, side) {
    const gap = this._getWallGapPx();
    return side === 'left' ? rect.left - gap : rect.right + gap;
  }

  _getWallFacing(side) {
    return side === 'left' ? 1 : -1;
  }

  _pickClimbSide(plat, rect, preferredSide = null, direction = 'up', fromY = null) {
    if (!plat || !rect || !this.perception.isClimbablePlatform(plat)) return null;
    const m = this._getMetrics();
    const midX = rect.left + rect.width * 0.5;
    const closer = this.feetX <= midX ? 'left' : 'right';
    const order = preferredSide === 'left' || preferredSide === 'right'
      ? [preferredSide, preferredSide === 'left' ? 'right' : 'left']
      : [closer, closer === 'left' ? 'right' : 'left'];

    for (const side of order) {
      if (!this.perception.isClimbablePlatform(plat, side)) continue;
      // Up from the ground, the wall segment itself must be reachable:
      // its bottom edge within a short latch jump of the ground. Below
      // the bottom edge there is no wall to climb.
      if (direction === 'up' && (fromY ?? m.groundY) - rect.bottom > JUMP_MAX_RISE) continue;
      const wallX = this._getWallFeetX(rect, side);
      // 墙面落脚点必须在地面可达范围内（approach_ground 的行走被钳在
      // [minGroundX, maxGroundX]，到达容差 6px）：贴视口边缘的平台外侧
      // 墙面超出可达界时永远走不到，会卡死在 approach_ground。
      if (wallX < m.minGroundX - 6 || wallX > m.maxGroundX + 6) continue;

      const bottomCap = Math.min(rect.bottom, m.groundY);
      if (this.perception.isVerticalSegmentBlocked(wallX, rect.top, bottomCap, 20, 10)) {
        continue;
      }

      if (direction === 'up') {
        if (this.mode === 'ground' && this.perception.isHorizontalSegmentBlocked(this.feetX, wallX, m.groundY, 14, 16)) {
          continue;
        }
      } else if (direction === 'down') {
        const dropCheckY = Math.min(rect.bottom + 14, m.groundY);
        if (this.perception.isPointBlocked(wallX, dropCheckY, 16, 16)) {
          continue;
        }
        // 确保沿该侧爬到末端时，底下要么有非禁区的下层平台接住，要么通往地面路径不穿禁区
        const lowerCatch = this.perception.findLandingPlatform(wallX, rect.bottom - 2, m.groundY - 4, 4, plat.id);
        const stopY = lowerCatch ? lowerCatch.rect.top : m.groundY - 6;
        if (stopY > rect.bottom && this.perception.isVerticalSegmentBlocked(wallX, rect.bottom, stopY, 16, 10)) {
          continue;
        }
      }
      return side;
    }
    return null;
  }

  canClimbToPlatform(target, preferredSide = null) {
    const plat = this._resolvePlatformArg(target);
    if (!plat || !this.perception.isClimbablePlatform(plat)) return false;
    const rect = this.perception.getViewportRect(plat, true);
    const fromY = this.mode === 'platform' ? this.feetY : null;
    return Boolean(rect && this._pickClimbSide(plat, rect, preferredSide, 'up', fromY));
  }

  /** Honest leg between two perch rects: drop, short jump, or climb
   *  a visibly solid wall whose bottom is within latch reach. */
  _legKind(aRect, bPlat, bRect) {
    if (!aRect || !bRect) return null;
    const overlap = Math.min(aRect.right, bRect.right) - Math.max(aRect.left, bRect.left);
    if (bRect.top > aRect.top + 46) return overlap > -170 ? 'drop' : null;
    const spanGap = Math.max(bRect.left - aRect.right, aRect.left - bRect.right);
    if (aRect.top - bRect.top <= JUMP_MAX_RISE && spanGap <= JUMP_MAX_DX) return 'jump';
    if (bRect.top < aRect.top - 20 && aRect.top - bRect.bottom <= JUMP_MAX_RISE) {
      for (const side of ['left', 'right']) {
        if (!this.perception.isClimbablePlatform(bPlat, side)) continue;
        const wallX = this._getWallFeetX(bRect, side);
        if (wallX >= aRect.left - 175 && wallX <= aRect.right + 175) return 'climb';
      }
    }
    return null;
  }

  _startRect() {
    const m = this._getMetrics();
    if (this.mode === 'platform' && this.anchorPlatform) {
      return { plat: this.anchorPlatform, rect: this.perception.getViewportRect(this.anchorPlatform, true) };
    }
    return { plat: null, rect: { left: m.minGroundX, right: m.maxGroundX, top: m.groundY, bottom: m.groundY, width: m.maxGroundX - m.minGroundX, height: 0 } };
  }

  /** BFS over platforms; returns the first perch on an honest route. */
  _nextPerch(target, fromGround = false) {
    if (!target) return null;
    const m = this._getMetrics();
    const start = fromGround
      ? { plat: null, rect: { left: m.minGroundX, right: m.maxGroundX, top: m.groundY, bottom: m.groundY, width: m.maxGroundX - m.minGroundX, height: 0 } }
      : this._startRect();
    if (start.plat && start.plat.id === target.id) return target;
    const nodes = this.perception.platforms
      .map((plat) => ({ plat, rect: this.perception.getViewportRect(plat, true) }))
      .filter((n) => n.rect && n.rect.width >= 28);
    const prev = new Map();
    const queue = [{ plat: start.plat, rect: start.rect, id: start.plat ? start.plat.id : '__ground' }];
    const startId = queue[0].id;
    const seen = new Set([startId]);
    while (queue.length) {
      const a = queue.shift();
      for (const b of nodes) {
        if (seen.has(b.plat.id)) continue;
        const kind = a.plat === null && b.rect.top > m.groundY + 46
          ? null // ground is the viewport floor; below it is offscreen
          : this._legKind(a.rect, b.plat, b.rect);
        if (!kind) continue;
        seen.add(b.plat.id);
        prev.set(b.plat.id, a.id);
        if (b.plat.id === target.id) {
          let node = b.plat.id;
          while (prev.get(node) && prev.get(node) !== startId
            && !(start.plat && prev.get(node) === start.plat.id)) node = prev.get(node);
          return nodes.find((n) => n.plat.id === node)?.plat || target;
        }
        queue.push({ plat: b.plat, rect: b.rect, id: b.plat.id });
      }
    }
    return null;
  }

  canReachPlatform(target) {
    const plat = this._resolvePlatformArg(target);
    if (!plat) return false;
    if (this.mode === 'platform' && this.anchorPlatform?.id === plat.id) return true;
    return Boolean(this._nextPerch(plat) || this._nextPerch(plat, true));
  }

  canClimbDownFromPlatform(preferredSide = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    return Boolean(rect && this._pickClimbSide(this.anchorPlatform, rect, preferredSide, 'down'));
  }

  _syncFromClimb() {
    if (this.mode !== 'climb' || !this._climb) return false;
    const c = this._climb;
    const updated = this.perception.getPlatformByEl(c.platform.el) || c.platform;
    if (!this.perception.isClimbablePlatform(updated, c.side)) {
      this._enterAir(0, 12);
      return false;
    }
    c.platform = updated;
    const rect = this.perception.getViewportRect(updated, true);
    const m = this._getMetrics();
    if (!rect || rect.width < 28) {
      this._enterAir(0, 12);
      return false;
    }

    const wallX = this._getWallFeetX(rect, c.side);
    if (c.phase === 'climb') {
      // The wall is only the element's visible side segment
      // [top, bottom]. Never climb its extension into empty air.
      c.offsetY = clamp(c.offsetY, 0, Math.max(8, rect.height));
      const nextY = rect.top + c.offsetY;
      if (this.perception.isPointBlocked(wallX, clamp(nextY - 24, rect.top, m.groundY), 14, 14)) {
        this._enterAir(c.side === 'left' ? -45 : 45, 16, true);
        return false;
      }
      this.feetX = wallX;
      this.feetY = Math.min(nextY, m.groundY);
      if (nextY >= m.groundY && c.dir > 0) {
        this._landOnGround(80);
        return false;
      }
    } else if (c.phase === 'step_to_edge') {
      this.feetY = rect.top;
    } else if (c.phase === 'approach_platform') {
      this.feetY = c.fromTop;
    } else if (c.phase === 'approach_ground') {
      this.feetY = m.groundY;
    } else if (c.phase === 'latch_hop' || c.phase === 'descend_latch' || c.phase === 'crest') {
      // 位置由 _step 按实时 rect.left/top 插值更新
      this.feetY = clamp(this.feetY, -80, m.groundY);
    }
    return true;
  }

  _syncBackdrop() {
    let dark = false;
    if (this.mode === 'platform' && this.anchorPlatform) {
      dark = Boolean(this.anchorPlatform.isDark);
      if (!dark) {
        const probeY = clamp(this.feetY - 26, 4, window.innerHeight - 4);
        dark = samplePointDark(this.feetX, probeY, this.slotEl);
      }
    } else {
      dark = samplePointDark(this.feetX, this.feetY - 28, this.slotEl);
    }
    const mode = dark ? 'dark' : 'light';
    if (mode !== this._lastBackdrop) {
      this._lastBackdrop = mode;
      this.pet.setBackdropMode(mode);
    }
  }

  _renderPosition() {
    const m = this._getMetrics();
    const sx = this.feetX - m.feetXInSlot;
    const sy = this.feetY - m.feetYInSlot;
    this.slotEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
    this._syncBackdrop();
  }

  _clampDragBounds(m = this._getMetrics()) {
    const vb = this.petPack?.viewBox || { width: 260, height: 260 };
    const sx = m.slotW / (vb.width || 260);
    const sy = m.slotH / (vb.height || 260);
    const rp = this.pet.currentPose?.root || { x: 0, y: 0, rot: 0 };
    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const smoothFacing = this.pet.facingSpring?.value ?? this.facing;
    const visualFacing = ribbonSide > 0 ? -smoothFacing : smoothFacing;
    const flipSign = visualFacing < 0 ? -1 : 1;

    const rootXpx = (rp.x || 0) * sx;
    const rotRad = (((rp.rot || 0) * Math.PI) / 180) * flipSign;
    const headSinPx = 148 * Math.sin(rotRad) * sx;
    const halfBodyPx = Math.max(30, m.slotW * 0.28);

    // 悬吊摆动时 root.x 与旋转角会把身体推向摆动侧，按实际视口投影动态扩边防止头部或手臂剪出画框外
    const leftReach = Math.max(m.dragMinX, Math.max(-rootXpx, -(rootXpx + headSinPx)) + halfBodyPx);
    const rightReach = Math.max(m.dragMinX, Math.max(rootXpx, rootXpx + headSinPx) + halfBodyPx);
    const topReach = Math.max(m.dragMinY, (-(rp.y || 0) + 152 * Math.abs(Math.cos(rotRad))) * sy + 18);

    const minX = Math.min(leftReach, m.vw * 0.45);
    const maxX = Math.max(minX + 8, m.vw - Math.min(rightReach, m.vw * 0.45));
    const minY = Math.min(topReach, m.groundY - 8);

    this.feetX = clamp(this.feetX, minX, maxX);
    this.feetY = clamp(this.feetY, minY, m.groundY);
  }

  _syncFromAnchorPlatform() {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    if (!rect || rect.width < 28) {
      this._enterAir(this.facing * 40, 10);
      return false;
    }
    if (!this.walkingOffEdge) {
      this.platformOffsetX = clamp(this.platformOffsetX, this.anchorPlatform.standMinOffset, this.anchorPlatform.standMaxOffset);
    }
    this.platformRatio = rect.width > 0 ? clamp(this.platformOffsetX / rect.width, 0, 1) : 0.5;
    this.feetX = rect.left + this.platformOffsetX;
    this.feetY = rect.top;
    return true;
  }

  _enterAir(vx = 0, vy = 0, ignorePlatforms = false, ignorePlatformId = null) {
    this.mode = 'air';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._ignorePlatformsDuringFall = Boolean(ignorePlatforms);
    this._ignorePlatformId = ignorePlatformId || null;
    this._vx = vx;
    this._vy = vy;
    this.pet.setVelocity(0, 0).setSpeed(0).setPose('fall');
    this._notifyState();
  }

  _landOnPlatform(platform, rect, landingVpX, vy = 280) {
    const m = this._getMetrics();
    const minOff = rect.left + platform.standMinOffset;
    const maxOff = rect.left + platform.standMaxOffset;
    const clampedMin = Math.max(minOff, m.minGroundX);
    const clampedMax = Math.min(maxOff, m.maxGroundX);
    const clampedX = clampedMin <= clampedMax
      ? clamp(landingVpX, clampedMin, clampedMax)
      : clamp(clamp(landingVpX, minOff, maxOff), m.minGroundX, m.maxGroundX);

    this.mode = 'platform';
    this.anchorPlatform = platform;
    this.platformOffsetX = clamp(clampedX - rect.left, platform.standMinOffset, platform.standMaxOffset);
    this.platformRatio = rect.width > 0 ? this.platformOffsetX / rect.width : 0.5;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._clickHop = null;
    this._vx = 0;
    this._vy = 0;
    this.feetX = rect.left + this.platformOffsetX;
    this.feetY = rect.top;

    const impact = clamp(Math.round(Math.max(vy, Math.abs(this._vx) * 0.45) / 7.5), 40, 98);
    this._landLockUntil = performance.now() + Math.round(lerp(430, 680, (impact - 40) / 58));
    this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(impact).setExpression('neutral');
    this._idleMode = 'stand';
    this._modeTimer = 2.2;
    this._renderPosition();
    this._notifyState();
    // 下降途中落到下层台：行程未完，落地缓冲后继续下降/前往
    if ((this._pendingTravel && this._pendingTravel.plat.id !== platform.id)
      || (this._pendingClimb && this._pendingClimb.plat.id !== platform.id)) {
      setTimeout(() => {
        if (this.mode !== 'platform') return;
        if (this._pendingTravel) {
          const t = this._pendingTravel;
          if (this.anchorPlatform?.id === t.plat.id) { this._pendingTravel = null; return; }
          this._pendingTravel = null;
          this.goToPlatform(t.plat, { ...t.opts, allowScroll: false, allowOffscreen: true });
        } else if (this._pendingClimb) {
          const t = this._pendingClimb;
          this._pendingClimb = null;
          this.climbToPlatform(t.plat, t.opts);
        }
      }, 520);
      return;
    }
    this._pendingTravel = null;
    this._pendingClimb = null;
    this._scheduleEdgeVisibilityRecovery();
  }

  _landOnGround(vy = 280) {
    const m = this._getMetrics();
    const effVx = Math.abs(this._vx);
    this.mode = 'ground';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._clickHop = null;
    this._vx = 0;
    this._vy = 0;
    this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
    this.feetY = m.groundY;

    const impact = clamp(Math.round(Math.max(vy, effVx * 0.55) / 7.5), 42, 98);
    this._landLockUntil = performance.now() + Math.round(lerp(450, 700, (impact - 42) / 56));
    this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(impact).setExpression('neutral');
    this._idleMode = 'stand';
    this._modeTimer = 2.4;
    this._renderPosition();
    this._notifyState();

    if (this._pendingTravel) {
      const pending = this._pendingTravel;
      this._pendingTravel = null;
      // 落地缓冲后继续走/爬过去（不抢滚动条）
      setTimeout(() => {
        if (this.mode === 'ground') {
          this.goToPlatform(pending.plat,
            { ...pending.opts, allowScroll: false, allowOffscreen: true });
        }
      }, 380);
    } else if (this._pendingClimb) {
      const pending = this._pendingClimb;
      this._pendingClimb = null;
      this.climbToPlatform(pending.plat, pending.opts);
    } else {
      this._scheduleEdgeVisibilityRecovery();
    }
  }

  _scheduleEdgeVisibilityRecovery() {
    if (this._edgeRecoverTimer) {
      clearTimeout(this._edgeRecoverTimer);
      this._edgeRecoverTimer = null;
    }
    const m = this._getMetrics();
    const curMin = m.minGroundX + 8;
    const curMax = m.maxGroundX - 8;
    if (this.feetX >= curMin && this.feetX <= curMax) return;

    const waitMs = Math.max(460, this._landLockUntil - performance.now() + 40);
    this._edgeRecoverTimer = setTimeout(() => {
      this._edgeRecoverTimer = null;
      if (this.mode === 'drag' || this.isBusy()) return;
      const nm = this._getMetrics();
      if (this.mode === 'ground') {
        const target = clamp(this.feetX, nm.minGroundX + 16, nm.maxGroundX - 16);
        if (Math.abs(target - this.feetX) > 6) this.walkToGroundX(target, 42);
      } else if (this.mode === 'platform' && this.anchorPlatform) {
        const rect = this.perception.getViewportRect(this.anchorPlatform, true);
        if (rect && (this.feetX < nm.minGroundX + 4 || this.feetX > nm.maxGroundX - 4)) {
          const safeOffset = clamp(
            clamp(this.feetX, nm.minGroundX + 14, nm.maxGroundX - 14) - rect.left,
            this.anchorPlatform.standMinOffset,
            this.anchorPlatform.standMaxOffset
          );
          if (Math.abs(safeOffset - this.platformOffsetX) > 6) {
            this.walkOnPlatformTo(safeOffset, 32);
          } else {
            this.returnToGround(false);
          }
        }
      }
    }, waitMs);
  }

  _syncModalOverlay() {
    if (!this.slotEl) return;
    const ms = this.perception?.modalState;
    const stage = this.slotEl.parentElement;
    if (ms && ms.active) {
      if (!this._modalYieldActive) {
        this._modalYieldActive = true;
        this._savedStageZ = stage ? (stage.style.zIndex || '') : '';
        this._savedSlotOpacity = this.slotEl.style.opacity || '';
        this._savedSlotPointer = this.slotEl.style.pointerEvents || '';
      }
      if (stage) {
        stage.style.zIndex = ms.minZIndex !== null ? String(Math.max(0, ms.minZIndex - 1)) : '0';
      }
      this.slotEl.style.opacity = '0.28';
      this.slotEl.style.pointerEvents = 'none';
    } else if (this._modalYieldActive) {
      this._modalYieldActive = false;
      if (stage) stage.style.zIndex = this._savedStageZ;
      this.slotEl.style.opacity = this._savedSlotOpacity;
      this.slotEl.style.pointerEvents = this._savedSlotPointer;
    }
  }

  _enterReducedMotionQuiet() {
    this._walkTarget = null;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._pendingClimb = null;
    this._pendingTravel = null;
    this._clickHop = null;
    this.walkingOffEdge = false;
    const m = this._getMetrics();
    this.mode = 'ground';
    this.anchorPlatform = null;
    this.feetX = clamp(this.feetX || m.maxGroundX - 20, m.minGroundX, m.maxGroundX);
    this.feetY = m.groundY;
    this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand').setExpression('neutral').setLook(0, 0);
    this._renderPosition();
    this._notifyState();
  }

  _onLayoutUpdate() {
    this._refreshSlotSize();
    this._syncModalOverlay();
    const m = this._getMetrics();
    if (this.mode === 'platform' && this.anchorPlatform) {
      const updated = this.perception.getPlatformByEl(this.anchorPlatform.el);
      if (!updated || updated.width < 28) {
        this._enterAir(0, 12);
      } else {
        this.anchorPlatform = updated;
        this.platformOffsetX = clamp(
          this.platformRatio * updated.width,
          updated.standMinOffset,
          updated.standMaxOffset
        );
        const r = this.perception.getViewportRect(updated, true);
        if (!r) {
          this._enterAir(0, 12);
          return;
        }
        this.feetX = r.left + this.platformOffsetX;
        this.feetY = r.top;
        this._renderPosition();
      }
    } else if (this.mode === 'climb' && this._climb) {
      if (this._syncFromClimb()) {
        this._renderPosition();
      }
    } else if (this.mode === 'ground') {
      this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
      this.feetY = m.groundY;
      this._renderPosition();
    }
    this._notifyState();
  }

  _resolvePlatformArg(target) {
    if (!target) return null;
    if (typeof target === 'object' && target.id && target.el) {
      return this.perception.getPlatformByEl(target.el) || target;
    }
    if (typeof target === 'object' && target.nodeType === 1) {
      return this.perception.getPlatformByEl(target);
    }
    if (typeof target === 'string') {
      const list = this.perception.platforms.filter((p) => p.kind === target);
      if (!list.length) return null;
      const vh = window.innerHeight || 820;
      const inView = list.filter((p) => {
        const r = this.perception.getViewportRect(p);
        return r.top >= 96 && r.top <= vh - 36;
      });
      if (inView.length) {
        inView.sort((a, b) => {
          const ra = this.perception.getViewportRect(a);
          const rb = this.perception.getViewportRect(b);
          return Math.abs(ra.left + ra.width * 0.5 - this.feetX) - Math.abs(rb.left + rb.width * 0.5 - this.feetX);
        });
        return inView[0];
      }
      return list[0];
    }
    return null;
  }

  /**
   * 前往指定平台（移动纪律路由）：同台走过去；短间隙先走近再跳；
   * 高台沿侧边爬；跨台先诚实下降到地面，再走/爬过去。目标不可达
   * （太高又不可爬）返回 false，绝不长跳硬凑。
   */
  goToPlatform(target, opts = {}) {
    const plat = this._resolvePlatformArg(target);
    if (!plat) return false;
    if (this.mode === 'drag' || this.mode === 'air' || this.mode === 'jump') return false;

    const allowScroll = opts.allowScroll !== false;
    const allowOffscreen = Boolean(opts.allowOffscreen);
    this._approach = null;
    this._pendingClimb = null;
    this._pendingTravel = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this.pet.setVelocity(0, 0);
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }

    const r = this.perception.getViewportRect(plat, true);
    if (!r || r.width < 28) return false;
    const vh = window.innerHeight || 820;

    // 已在目标台上：沿台面走过去
    if (this.mode === 'platform' && this.anchorPlatform?.id === plat.id) {
      const goal = clamp(r.width * 0.5, plat.standMinOffset, plat.standMaxOffset);
      if (Math.abs(goal - this.platformOffsetX) > 6) this.walkOnPlatformTo(goal, 44);
      return true;
    }

    // 确保落地台沿处在可见窗口内（自主决策 allowScroll=false 不抢滚动条；
    // allowOffscreen 的越屏探索也必须走/爬过去，不许跳出视口）
    if (r.top < 110 || r.top > vh - 56) {
      if (!allowScroll) {
        if (!allowOffscreen && (r.top < 72 || r.top > vh - 40)) return false;
        if (allowOffscreen && (r.top < -360 || r.top > vh + 720)) return false;
      } else {
        const targetTopInVp = Math.round(vh * 0.48);
        const scrollTargetY = Math.max(0, plat.docTop - targetTopInVp);
        window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
        this._scrollWaitTimer = setTimeout(() => {
          this._scrollWaitTimer = null;
          this.goToPlatform(this.perception.getPlatformByEl(plat.el) || plat,
            { ...opts, allowScroll: false, allowOffscreen: true });
        }, 420);
        return true;
      }
    }
    return this._routeToPlatform(plat, opts);
  }

  _routeToPlatform(plat, opts = {}) {
    if ((this.mode === 'ground' || this.mode === 'platform')
      && this.anchorPlatform?.id !== plat.id) {
      const next = this._nextPerch(plat);
      if (next && next.id !== plat.id) {
        this._pendingTravel = { plat, opts };
        if (this._routeDirect(next, opts)) return true;
        this._pendingTravel = null;
        return false;
      }
      if (!next && this.mode === 'platform' && this._nextPerch(plat, true)) {
        this._pendingTravel = { plat, opts };
        if (!this._descendToGround()) { this._pendingTravel = null; return false; }
        return true;
      }
      if (!next) return false;
    }
    return this._routeDirect(plat, opts);
  }

  /** goToPlatform 的单段路由主体（视口检查已过） */
  _routeDirect(plat, opts = {}) {
    const r = this.perception.getViewportRect(plat, true);
    if (!r || r.width < 28) return false;
    const m = this._getMetrics();
    const targetOffsetX = clamp(r.width * 0.5, plat.standMinOffset, plat.standMaxOffset);
    const landVpX = r.left + targetOffsetX;

    if (this.mode === 'platform' && this.anchorPlatform?.id !== plat.id) {
      // 跨台：只有短间隙（相邻台沿）才允许直接跳；否则先下降到地面，
      // 落地后由 _pendingTravel 继续走/爬过去。
      const takeoff = this._takeoffPoint(landVpX, r.top);
      if (takeoff && this._jumpFeasible(takeoff.x, this.feetY, landVpX, r.top)
        && Math.abs(takeoff.x - this.feetX) <= 260) {
        return this._startApproachOrJump(plat);
      }
      const curRect = this.perception.getViewportRect(this.anchorPlatform, true);
      const leg = this._legKind(curRect, plat, r);
      if (leg === 'climb') return this._beginClimbFromPlatform(plat, opts);
      if (leg === 'drop') {
        const dir = (r.left + r.width / 2) >= this.feetX ? 1 : -1;
        return this.walkOffEdge(dir);
      }
      if (!this._pendingTravel) this._pendingTravel = { plat, opts };
      if (!this._descendToGround()) { this._pendingTravel = null; return false; }
      return true;
    }

    if (this.mode === 'climb') {
      // 墙上：先爬下到地面，落地后继续前往
      this._pendingTravel = { plat, opts };
      if (!this._descendToGround()) { this._pendingTravel = null; return false; }
      return true;
    }

    // 地面出发
    const rise = m.groundY - r.top;
    if (rise > CLIMB_PREFER_RISE && this.perception.isClimbablePlatform(plat)
      && this.canClimbToPlatform(plat)) {
      return this.climbToPlatform(plat, { allowScroll: false });
    }
    if (rise > JUMP_MAX_RISE) {
      // 太高又爬不了：不成立（调用方换目标），绝不长跳
      if (this.perception.isClimbablePlatform(plat)) {
        return this.climbToPlatform(plat, { allowScroll: false });
      }
      return false;
    }
    return this._startApproachOrJump(plat);
  }

  /** 当前站立面内可达的起跳点（距落点约 95px，钳在地面/台面范围内） */
  _takeoffPoint(landVpX, landY) {
    const m = this._getMetrics();
    const dir = this.feetX < landVpX ? -1 : 1;
    let x = landVpX + dir * 95;
    if (this.mode === 'ground') {
      x = clamp(x, m.minGroundX, m.maxGroundX);
    } else if (this.mode === 'platform' && this.anchorPlatform) {
      const cur = this.perception.getViewportRect(this.anchorPlatform, true);
      if (!cur) return null;
      x = clamp(x, cur.left + this.anchorPlatform.standMinOffset,
        cur.left + this.anchorPlatform.standMaxOffset);
    } else {
      return null;
    }
    return { x, y: this.feetY };
  }

  /**
   * 演示从地面上到可达的低矮平台：走近起跳点再短跳（或爬），
   * 若当前滚动位置无低平台，先卷动使最近平台进入可达高度带。
   */
  hopNearestLowPlatform() {
    if (this.mode !== 'ground') {
      this.returnToGround();
      this._scrollWaitTimer = setTimeout(() => {
        this._scrollWaitTimer = null;
        this.hopNearestLowPlatform();
      }, 900);
      return true;
    }

    const m = this._getMetrics();
    const reachable = this.perception.platforms.filter((p) => {
      const r = this.perception.getViewportRect(p);
      const rise = m.groundY - r.top;
      return rise >= 38 && rise <= JUMP_MAX_RISE;
    });

    if (reachable.length) {
      reachable.sort((a, b) => {
        const ra = this.perception.getViewportRect(a);
        const rb = this.perception.getViewportRect(b);
        return Math.abs(ra.left + ra.width * 0.5 - this.feetX) - Math.abs(rb.left + rb.width * 0.5 - this.feetX);
      });
      return this.goToPlatform(reachable[0], { allowScroll: false });
    }

    const minScrollableDocTop = m.groundY - 160;
    const candidates = this.perception.platforms.filter((p) => p.docTop >= minScrollableDocTop);
    const fallback =
      candidates.find((p) => p.kind === 'button' || p.kind === 'code' || p.kind === 'heading' || p.kind === 'quote') ||
      candidates[0] ||
      this.perception.platforms[this.perception.platforms.length - 1];
    if (!fallback) return false;
    const desiredScrollY = Math.max(0, fallback.docTop - (m.groundY - 120));
    window.scrollTo({ top: desiredScrollY, behavior: 'smooth' });
    this._scrollWaitTimer = setTimeout(() => {
      this._scrollWaitTimer = null;
      this.goToPlatform(this.perception.getPlatformByEl(fallback.el) || fallback,
        { allowScroll: false, allowOffscreen: true });
    }, 460);
    return true;
  }

  _startApproachOrJump(plat) {
    if (!plat) return false;
    const r = this.perception.getViewportRect(plat, true);
    if (!r || r.width < 28) return false;
    const targetOffsetX = clamp(r.width * 0.5, plat.standMinOffset, plat.standMaxOffset);
    const landVpX = r.left + targetOffsetX;

    // 先老老实实走到起跳点（距落点约 95px），再短跳；起跳点在当前
    // 站立面内不可达或跳跃超限时改走下降+地面路由，绝不原地长跳。
    const takeoff = this._takeoffPoint(landVpX, r.top);
    if (!takeoff || !this._jumpFeasible(takeoff.x, this.feetY, landVpX, r.top)) {
      if (this.mode === 'platform') {
        this._pendingTravel = { plat, opts: { allowScroll: false, allowOffscreen: true } };
        if (this._descendToGround()) return true;
        this._pendingTravel = null;
      }
      return false;
    }
    if (Math.abs(takeoff.x - this.feetX) > 12) {
      this._approach = { platform: plat, targetOffsetX, takeoffX: takeoff.x };
      this._notifyState();
      return true;
    }
    return this._launchJump(plat, targetOffsetX);
  }

  _launchJump(plat, targetOffsetX) {
    const r = this.perception.getViewportRect(plat, true);
    if (!r) return false;
    const landVpX = r.left + targetOffsetX;
    // 硬守卫：任何调用方都不能突破短间隙上限
    if (!this._jumpFeasible(this.feetX, this.feetY, landVpX, r.top)) return false;
    this.facing = landVpX >= this.feetX ? 1 : -1;
    this.pet.setFacing(this.facing).setSpeed(0).setPose('jump').setExpression('happy');

    const rise = Math.max(0, this.feetY - r.top);
    const dx = Math.abs(landVpX - this.feetX);
    const totalDur = clamp(0.62 + dx / 520 + rise / 900, 0.62, 0.95);
    const crouchDur = 0.19;
    const peakLift = clamp(38 + rise * 0.16 + dx * 0.08, 38, 84);

    this.mode = 'jump';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._ignorePlatformsDuringFall = false;
    this._approach = null;
    this._jump = {
      startX: this.feetX,
      startY: this.feetY,
      targetPlatform: plat,
      targetOffsetX,
      duration: totalDur,
      crouchDur,
      elapsed: 0,
      peakLift,
    };
    this._notifyState();
    return true;
  }

  /**
   * 在当前平台上主动向前走到边缘外，触发重力坠落与自然落地
   */
  walkOffEdge(preferredDir = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    this._climb = null; // _pendingTravel/_pendingClimb 由调用方管理，下降后继续
    this.pet.setVelocity(0, 0);
    const r = this.perception.getViewportRect(this.anchorPlatform, true);
    const m = this._getMetrics();
    // 优先往指定方向或屏幕内部更开阔、不会贴着视口外边的一侧走下去
    const roomRight = m.vw - r.right;
    const roomLeft = r.left;
    let dir = preferredDir === 1 || preferredDir === -1 ? preferredDir : this.facing;
    if (dir > 0 && roomRight < 52 && roomLeft >= 52) dir = -1;
    if (dir < 0 && roomLeft < 52 && roomRight >= 52) dir = 1;

    this.facing = dir;
    this.walkingOffEdge = true;
    this.walkOffDir = dir;
    this._approach = null;
    this._walkTarget = null;
    this.pet.setFacing(dir).setPose('stand').setSpeed(46).setExpression('neutral');
    this._notifyState();
    return true;
  }

  /**
   * 回到地面：诚实下降（爬下/走下边缘/矮台轻落），urgentVisible 也
   * 不许瞬移钳位——离屏时沿墙爬下或走下边缘自然进入视口。
   */
  returnToGround(urgentVisible = false) {
    void urgentVisible;
    this._pendingClimb = null;
    this._pendingTravel = null;
    if (this.mode === 'ground') return true;
    if (this.mode === 'air' || this.mode === 'jump' || this.mode === 'drag') return true;
    return this._descendToGround();
  }

  /**
   * 沿可站立元素的左/右侧边从地面垂直爬到顶部并翻身上台站立
   */
  climbToPlatform(target, opts = {}) {
    const plat = this._resolvePlatformArg(target);
    if (!plat || !this.perception.isClimbablePlatform(plat)) return false;

    if (this.mode === 'platform' && this.anchorPlatform?.id === plat.id) return true;

    const allowScroll = opts.allowScroll !== false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this.pet.setVelocity(0, 0);
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }

    if (this.mode === 'platform' && this.anchorPlatform?.id !== plat.id
      && this.canClimbToPlatform(plat)) {
      return this._beginClimbFromPlatform(plat, opts);
    }
    if (this.mode === 'platform' || this.mode === 'climb') {
      // 先诚实下降到地面，落地后由 _pendingClimb 继续爬目标台
      this._pendingTravel = null;
      this._pendingClimb = { plat, opts };
      if (!this._descendToGround()) { this._pendingClimb = null; return false; }
      return true;
    }
    this._pendingClimb = null;

    const r = this.perception.getViewportRect(plat, true);
    const m = this._getMetrics();
    if (!r) return false;

    if (r.top < 84 || r.bottom > m.groundY - 12 || m.groundY - r.bottom > JUMP_MAX_RISE) {
      if (!allowScroll) {
        if (r.top < 64 || r.top >= m.groundY - 40) return false;
        if (m.groundY - r.bottom > JUMP_MAX_RISE) return false;
      } else {
        // Scroll so the visible wall's bottom edge is within a short
        // latch jump of the ground — no climbing air below the element.
        const desiredTop = clamp(m.groundY - 110 - r.height, 88, Math.max(88, m.groundY - r.height - 48));
        const scrollTargetY = Math.max(0, plat.docTop - desiredTop);
        window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
        this._scrollWaitTimer = setTimeout(() => {
          this._scrollWaitTimer = null;
          this._beginClimbUp(this.perception.getPlatformByEl(plat.el) || plat, opts);
        }, 360);
        return true;
      }
    }

    return this._beginClimbUp(plat, opts);
  }

  _beginClimbUp(plat, opts = {}) {
    if (!plat) return false;
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, opts.side || null, 'up');
    if (!side) return false;

    const m = this._getMetrics();
    const wallX = this._getWallFeetX(rect, side);
    const latchOffsetY = clamp(Math.min(m.groundY, rect.bottom - 6) - rect.top, 16, 6000);
    const alreadyNearWall = Math.abs(wallX - this.feetX) <= 10;

    this.mode = 'climb';
    this.anchorPlatform = null;
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;

    this._climb = {
      phase: alreadyNearWall ? 'latch_hop' : 'approach_ground',
      platform: plat,
      side,
      dir: -1,
      lastDir: -1,
      offsetY: latchOffsetY,
      elapsed: 0,
      duration: 0.36,
      startX: this.feetX,
      startY: this.feetY,
      latchOffsetY,
      targetOffsetX: side === 'left' ? plat.standMinOffset : plat.standMaxOffset,
      holdTimer: 0,
      nextDir: -1,
    };

    if (alreadyNearWall) {
      this._startLatchHopOrClimb(rect, m);
    } else {
      this.facing = wallX >= this.feetX ? 1 : -1;
      this.pet.setVelocity(0, 0).setFacing(this.facing).setPose('stand').setSpeed(76).setExpression('neutral');
    }
    this._notifyState();
    return true;
  }

  _beginClimbFromPlatform(plat, opts = {}) {
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, opts.side || null, 'up', this.feetY);
    if (!side || !this.anchorPlatform) return false;
    const curRect = this.perception.getViewportRect(this.anchorPlatform, true);
    const wallX = this._getWallFeetX(rect, side);
    const destX = clamp(wallX,
      curRect.left + this.anchorPlatform.standMinOffset,
      curRect.left + this.anchorPlatform.standMaxOffset);
    this.mode = 'climb';
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this._climb = {
      phase: 'approach_platform',
      platform: plat,
      side,
      dir: -1,
      lastDir: -1,
      offsetY: clamp(this.feetY - rect.top, 12, Math.max(12, rect.height)),
      elapsed: 0,
      duration: 0.38,
      startX: this.feetX,
      startY: this.feetY,
      fromTop: this.feetY,
      fromPlat: this.anchorPlatform,
      destX,
      latchOffsetY: clamp(Math.min(this.feetY, rect.bottom - 6) - rect.top, 12, Math.max(12, rect.height)),
      targetOffsetX: side === 'left' ? plat.standMinOffset : plat.standMaxOffset,
      holdTimer: 0,
      nextDir: -1,
    };
    this._notifyState();
    return true;
  }

  _startLatchHopOrClimb(rect, m) {
    const c = this._climb;
    if (!c) return;
    const wallX = this._getWallFeetX(rect, c.side);
    const wallFacing = this._getWallFacing(c.side);
    // 移动纪律：只爬看得见的侧边段。底边贴地直接抓墙；底边悬空
    // （已由 _pickClimbSide 保证在短跳范围内）先短跳抓到底边，
    // 绝不沿墙面延长线爬空气。
    this.facing = wallFacing;
    const fromY = c.fromTop ?? m.groundY;
    this.anchorPlatform = null;
    if (fromY - rect.bottom > 10) {
      c.phase = 'latch_hop';
      c.elapsed = 0;
      c.duration = 0.38;
      c.startX = this.feetX;
      c.startY = fromY;
      c.latchOffsetY = clamp(rect.bottom - 8 - rect.top, 12, Math.max(12, rect.height - 4));
      c.dir = -1;
      c.lastDir = -1;
      this.pet.setVelocity(0, 0).setFacing(wallFacing).setPose('jump').setSpeed(62).setExpression('neutral');
      this._renderPosition();
      this._notifyState();
      return;
    }
    this.feetX = wallX;
    this.feetY = Math.min(this.feetY, fromY);
    c.phase = 'climb';
    c.dir = -1;
    c.lastDir = -1;
    c.offsetY = clamp(this.feetY - rect.top, 4, Math.max(8, rect.height));
    this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(72).setVelocity(0, -120).setExpression('neutral');
    this._renderPosition();
    this._notifyState();
  }

  /**
   * 站在台上时，主动走到安全边缘并沿垂直侧边攀爬而下（至地面或下层平台）
   */
  climbDownFromPlatform(preferredSide = null, opts = {}) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const plat = this.anchorPlatform;
    const allowScroll = Boolean(opts.allowScroll);
    const rect = this.perception.getViewportRect(plat, true);
    const m = this._getMetrics();
    if (!rect) return false;

    if (allowScroll && (rect.top < 64 || rect.bottom > m.groundY - 10)) {
      const minTop = rect.height + 190 <= m.groundY ? 150 : 88;
      const desiredTop = rect.height <= m.vh - 180
        ? clamp(Math.round((m.vh - rect.height) * 0.68), minTop, Math.max(minTop, m.groundY - rect.height - 48))
        : 96;
      const scrollTargetY = Math.max(0, plat.docTop - desiredTop);
      if (this._scrollWaitTimer) clearTimeout(this._scrollWaitTimer);
      window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
      this._scrollWaitTimer = setTimeout(() => {
        this._scrollWaitTimer = null;
        this._beginClimbDown(preferredSide);
      }, 360);
      return true;
    }

    return this._beginClimbDown(preferredSide);
  }

  _beginClimbDown(preferredSide = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const plat = this.anchorPlatform;
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, preferredSide, 'down');
    if (!side) return false;

    const topEdgeOffsetX = side === 'left'
      ? Math.max(4, plat.standMinOffset - 4)
      : Math.min(Math.max(4, rect.width - 4), plat.standMaxOffset + 4);

    this.mode = 'climb';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    // _pendingTravel/_pendingClimb 保留：爬下是跨台行程的一段

    this._climb = {
      phase: 'step_to_edge',
      platform: plat,
      side,
      dir: 1,
      lastDir: 1,
      offsetY: clamp(16, 4, Math.max(6, rect.height - 6)),
      elapsed: 0,
      duration: 0.26,
      startX: this.feetX,
      startY: rect.top,
      latchOffsetY: clamp(16, 4, Math.max(6, rect.height - 6)),
      targetOffsetX: topEdgeOffsetX,
      holdTimer: 0,
      nextDir: 1,
    };

    const destX = rect.left + topEdgeOffsetX;
    this.facing = destX >= this.feetX ? 1 : -1;
    this.pet.setVelocity(0, 0).setFacing(this.facing).setPose('stand').setSpeed(48).setExpression('neutral');
    this._notifyState();
    return true;
  }

  /**
   * 攀爬中途停顿（dir -> 0，抓墙呼吸观望；传 durationSec > 0 时到点自动继续）
   */
  pauseClimb(durationSec = 0) {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const c = this._climb;
    if (c.dir !== 0) c.lastDir = c.dir;
    c.dir = 0;
    c.holdTimer = durationSec > 0 ? durationSec : 0;
    c.nextDir = c.lastDir;
    this.pet.setSpeed(0).setVelocity(0, 0).setPose('climb_hold');
    this._notifyState();
    return true;
  }

  /**
   * 恢复攀爬（可指定方向 -1 上 / 1 下，或沿用暂停前方向）
   */
  resumeClimb(dir = null) {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const c = this._climb;
    const nextDir = dir === 1 || dir === -1 ? dir : (c.lastDir || -1);
    c.dir = nextDir;
    c.lastDir = nextDir;
    c.holdTimer = 0;
    const wallFacing = this._getWallFacing(c.side);
    this.facing = wallFacing;
    this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(nextDir < 0 ? 62 : 56).setVelocity(0, nextDir < 0 ? -95 : 95);
    this._notifyState();
    return true;
  }

  /**
   * 攀爬中途上下转向反悔（上爬 ↔ 下爬）
   */
  reverseClimb() {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const prev = this._climb.dir !== 0 ? this._climb.dir : (this._climb.lastDir || -1);
    return this.resumeClimb(prev < 0 ? 1 : -1);
  }

  /**
   * 表单避让或紧急取消时安全退出地面起爬准备阶段
   */
  abortClimbApproach() {
    if (this.mode === 'climb' && this._climb && this._climb.phase === 'approach_ground') {
      const m = this._getMetrics();
      this.mode = 'ground';
      this._climb = null;
      this.feetY = m.groundY;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._renderPosition();
      this._notifyState();
      return true;
    }
    return false;
  }

  /**
   * 安全放弃一切在途移动（攀爬/跳跃走近/走下边缘/待滚动），回到可决策状态：
   * 在台上则留在台上，地面则原地站立，空中/墙面则自然落回地面。
   * 供大脑 transit 看门狗在移动长时间无进展时兜底，保证状态必终止。
   */
  abortTransit() {
    this._approach = null;
    this._pendingClimb = null;
    this._pendingTravel = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }
    if (this.mode === 'platform' && this.anchorPlatform) {
      this._climb = null;
      this._jump = null;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._syncFromAnchorPlatform();
      this._renderPosition();
      this._notifyState();
      return this.mode;
    }
    if (this.mode === 'ground') {
      const m = this._getMetrics();
      this._climb = null;
      this._jump = null;
      this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
      this.feetY = m.groundY;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._renderPosition();
      this._notifyState();
      return this.mode;
    }
    // 墙上：沿墙爬下（不许松手长落）；jump/air 已在空中，自然落地
    if (this.mode === 'climb' && this._climb?.phase === 'climb') {
      this.resumeClimb(1);
      return this.mode;
    }
    this._enterAir(0, 45, true);
    return this.mode;
  }

  _handleScrollReaction() {
    const now = performance.now();
    const curY = window.scrollY || window.pageYOffset || 0;
    const dy = curY - this._lastScrollY;
    const dtSec = this._lastScrollAt > 0 ? Math.max(0.016, (now - this._lastScrollAt) / 1000) : 0.05;
    this._lastScrollY = curY;
    this._lastScrollAt = now;
    if (Math.abs(dy) < 2) return;

    // 统计 280ms 滚动窗内的累计位移与速率，区分慢速阅读与快速滑屏
    this._scrollBurstSamples = this._scrollBurstSamples.filter((s) => now - s.t <= 280);
    this._scrollBurstSamples.push({ t: now, dy });
    let burstSum = 0;
    let netBurst = 0;
    for (const s of this._scrollBurstSamples) {
      burstSum += Math.abs(s.dy);
      netBurst += s.dy;
    }
    const firstT = this._scrollBurstSamples[0]?.t ?? now;
    const spanSec = Math.max(0.05, (now - firstT) / 1000);
    const burstRate = burstSum / spanSec;
    const instRate = Math.abs(dy) / dtSec;

    const isRapid =
      (burstSum >= 240 && burstRate >= 1050) ||
      (Math.abs(dy) >= 180 && instRate >= 1200);
    if (!isRapid) return;

    const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
    const curPose = curState?.pose;
    if (
      this._reducedMotion ||
      this._modalYieldActive ||
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      curPose === 'cover_eyes' ||
      curPose === 'sleep' ||
      curPose === 'sleep_enter' ||
      curPose === 'drag' ||
      now < this._clickDizzyUntil ||
      now < this._scrollReactCooldownUntil
    ) {
      return;
    }

    const dir = (Math.abs(netBurst) >= 10 ? netBurst : dy) >= 0 ? 1 : -1;
    this._scrollBurstSamples = [];
    this._scrollReactActive = true;
    this._scrollReactUntil = now + 950;
    this._scrollReactCooldownUntil = now + 1200;

    if (this.mode === 'climb') {
      this.pet.setExpression('surprised');
      return;
    }

    this.cancelWalk(true);
    this._clickHop = null;
    if (this._clickWaveTimer) {
      clearTimeout(this._clickWaveTimer);
      this._clickWaveTimer = null;
    }
    if (this._clickResetTimer) {
      clearTimeout(this._clickResetTimer);
      this._clickResetTimer = null;
    }
    this.pet
      .setSpeed(0)
      .setPose('startle', { immediate: true })
      .setExpression('surprised')
      .setVelocity(0, dir > 0 ? -520 : 480);
    if (typeof this.onUserInteract === 'function') {
      try { this.onUserInteract({ phase: 'scroll_react', direction: dir }); } catch (_) {}
    }
    this._notifyState();
  }

  _resolveSpawn(m) {
    let sp = typeof this.spawn === 'function' ? this.spawn(m) : this.spawn;
    const defaultX = m.maxGroundX - Math.min(28, m.maxGroundX * 0.04);
    const leftX = m.minGroundX + Math.min(28, m.maxGroundX * 0.04);
    const centerX = clamp(Math.round(m.vw * 0.5), m.minGroundX, m.maxGroundX);

    if (sp && typeof sp === 'object' && sp.platformSelector && this.perception?.platforms?.length) {
      const plat = this.perception.platforms.find(
        (p) => p.el && typeof p.el.matches === 'function' && p.el.matches(sp.platformSelector)
      );
      const rect = plat ? this.perception.getViewportRect(plat, true) : null;
      const minTop = Math.max(sp.minHeadroom ?? 68, Math.round(m.slotH * 0.72));
      if (rect && rect.width >= 40 && rect.height >= 12 && rect.top >= minTop && rect.top <= m.groundY - 36) {
        const ratio = clamp(typeof sp.align === 'number' ? sp.align : 0.72, 0.1, 0.9);
        const offsetX = clamp(
          Math.round(lerp(plat.standMinOffset, plat.standMaxOffset, ratio)),
          plat.standMinOffset,
          plat.standMaxOffset
        );
        const candX = clamp(rect.left + offsetX, m.minGroundX, m.maxGroundX);
        const adjOffset = clamp(candX - rect.left, plat.standMinOffset, plat.standMaxOffset);
        if (!this.perception.isPointBlocked(candX, rect.top - 24, 16, 16)) {
          const pf = sp.facing === 1 || sp.facing === -1 ? sp.facing : (candX < m.vw * 0.45 ? 1 : -1);
          return { x: candX, y: rect.top, facing: pf, platform: plat, platformOffsetX: adjOffset };
        }
      }
      sp = sp.fallback ?? 'bottom-center';
    }

    let x = defaultX;
    let y = m.groundY;
    let facing = -1;

    if (typeof sp === 'string') {
      if (sp === 'bottom-left' || sp === 'left') {
        x = leftX;
        facing = 1;
      } else if (sp === 'bottom-center' || sp === 'center') {
        x = centerX;
        facing = -1;
      }
    } else if (sp && typeof sp === 'object') {
      if (sp.side === 'left') {
        x = leftX;
        facing = 1;
      } else if (sp.side === 'center') {
        x = centerX;
        facing = -1;
      } else if (sp.side === 'right') {
        x = defaultX;
        facing = -1;
      }

      if (typeof sp.x === 'number' && Number.isFinite(sp.x)) {
        x = clamp(sp.x, m.minGroundX, m.maxGroundX);
        if (sp.facing !== 1 && sp.facing !== -1) {
          facing = x < m.vw * 0.4 ? 1 : -1;
        }
      }
      if (typeof sp.y === 'number' && Number.isFinite(sp.y)) {
        y = clamp(sp.y, 48, m.groundY);
      }
      if (sp.facing === 1 || sp.facing === -1) {
        facing = sp.facing;
      }
    }

    if (this.perception && this.perception.isPointBlocked(x, y - 24, 16, 16)) {
      const candidates = [defaultX, leftX, centerX];
      const safe = candidates.find((cx) => !this.perception.isPointBlocked(cx, m.groundY - 24, 16, 16));
      x = safe ?? defaultX;
      y = m.groundY;
    }
    return { x, y, facing };
  }

  start() {
    this._refreshSlotSize();
    this._lastScrollY = window.scrollY || window.pageYOffset || 0;
    this._lastScrollAt = performance.now();
    this._scrollBurstSamples = [];
    const m = this._getMetrics();
    const initPos = this._resolveSpawn(m);
    this.feetX = initPos.x;
    this.feetY = initPos.y;
    this.facing = initPos.facing;
    if (initPos.platform) {
      this.mode = 'platform';
      this.anchorPlatform = initPos.platform;
      this.platformOffsetX = initPos.platformOffsetX;
      this._syncFromAnchorPlatform();
      this.pet.setFacing(this.facing).setPose('stand', { immediate: true }).setSpeed(0).setExpression('neutral');
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._notifyState();
    } else if (initPos.y < m.groundY - 8) {
      this.pet.setFacing(this.facing);
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._enterAir(0, 12);
    } else {
      this.pet.setFacing(this.facing).setPose('stand', { immediate: true }).setSpeed(0).setExpression('neutral');
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._notifyState();
    }

    this._unsubPerception = this.perception.onUpdate(() => this._onLayoutUpdate());
    this._syncModalOverlay();

    const onMotionChange = (e) => {
      this._reducedMotion = Boolean(e.matches);
      if (this._reducedMotion) {
        this._enterReducedMotionQuiet();
      }
    };
    if (this._motionMql) {
      if (typeof this._motionMql.addEventListener === 'function') {
        this._motionMql.addEventListener('change', onMotionChange);
      } else if (typeof this._motionMql.addListener === 'function') {
        this._motionMql.addListener(onMotionChange);
      }
    }

    const onScroll = () => {
      if (this.mode === 'platform') {
        this._syncFromAnchorPlatform();
        this._renderPosition();
      } else if (this.mode === 'climb') {
        if (this._syncFromClimb()) {
          this._renderPosition();
        }
      } else {
        this._syncBackdrop();
      }
      this._handleScrollReaction();
    };
    const onResize = () => this._onLayoutUpdate();

    const onPointerMove = (e) => {
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      if (this.mode === 'drag') {
        const now = performance.now();
        const dt = Math.max(0.008, (now - this._lastDragMouse.t) / 1000);
        const rvx = (e.clientX - this._lastDragMouse.x) / dt;
        const rvy = (e.clientY - this._lastDragMouse.y) / dt;
        this._dragVx = this._dragVx * 0.6 + rvx * 0.4;
        this._dragVy = this._dragVy * 0.6 + rvy * 0.4;
        if (Math.abs(this._dragVx) >= Math.abs(this._dragPeakVx)) this._dragPeakVx = this._dragVx;
        else this._dragPeakVx *= 0.88;
        if (Math.abs(this._dragVy) >= Math.abs(this._dragPeakVy)) this._dragPeakVy = this._dragVy;
        else this._dragPeakVy *= 0.88;
        this._lastDragMouse = { x: e.clientX, y: e.clientY, t: now };
        this.pet.setVelocity(this._dragVx, this._dragVy);

        const dx = e.clientX - this._dragStartMouse.x;
        const dy = e.clientY - this._dragStartMouse.y;
        if (Math.hypot(dx, dy) > 5) {
          if (!this._dragMoved && this._wasCoverEyesBeforeDrag) {
            this.pet.setSpeed(0).setPose('drag');
          }
          this._dragMoved = true;
        }

        const curM = this._getMetrics();
        this.feetX = this._dragStartFeet.x + dx;
        this.feetY = this._dragStartFeet.y + dy;
        this._clampDragBounds(curM);
        this._renderPosition();
        return;
      }

      const rect = this.slotEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.48;
      const lx = clamp(((e.clientX - cx) / 260) * 100, -100, 100);
      const ly = clamp(((e.clientY - cy) / 200) * 100, -100, 100);
      if (this._reducedMotion) {
        this.pet.setLook(lx * 0.18, ly * 0.18);
      } else {
        this.pet.setLook(lx, ly);
      }
    };

    const onPointerDown = (e) => {
      e.preventDefault();
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
      this._wasSleepingBeforeDrag = Boolean(
        curState && (curState.pose === 'sleep' || curState.pose === 'sleep_enter')
      );
      this._wasCoverEyesBeforeDrag = Boolean(curState && curState.pose === 'cover_eyes');
      this._preDragMode = this.mode;
      this._preDragPlatform = this.anchorPlatform;
      this._preDragPlatOffset = this.platformOffsetX;
      this._clickHop = null;
      this._scrollReactActive = false;
      this._landLockUntil = 0;
      if (this._edgeRecoverTimer) {
        clearTimeout(this._edgeRecoverTimer);
        this._edgeRecoverTimer = null;
      }
      if (this._clickWaveTimer) {
        clearTimeout(this._clickWaveTimer);
        this._clickWaveTimer = null;
      }
      if (this._clickResetTimer) {
        clearTimeout(this._clickResetTimer);
        this._clickResetTimer = null;
      }

      this.mode = 'drag';
      this.anchorPlatform = null;
      this.walkingOffEdge = false;
      this._ignorePlatformsDuringFall = false;
      this._walkTarget = null;
      this._approach = null;
      this._jump = null;
      this._climb = null;
      this._pendingClimb = null;
      this._pendingTravel = null;
      this._dragMoved = false;
      this._dragVx = 0;
      this._dragVy = 0;
      this._dragPeakVx = 0;
      this._dragPeakVy = 0;

      const rect = this.slotEl.getBoundingClientRect();
      this._downZone = (e.clientY - rect.top) < rect.height * 0.42 ? 'head' : 'body';
      this.slotEl.classList.add('dragging');
      this.slotEl.setPointerCapture(e.pointerId);

      this._dragStartMouse = { x: e.clientX, y: e.clientY };
      this._dragStartFeet = { x: this.feetX, y: this.feetY };
      this._lastDragMouse = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (!this._wasCoverEyesBeforeDrag) {
        this.pet.setSpeed(0).setPose('drag');
      }
      if (typeof this.onUserInteract === 'function') {
        try { this.onUserInteract({ phase: 'start', type: 'drag' }); } catch (_) {}
      }
      this._notifyState();
    };

    const finishDrag = () => {
      if (this.mode !== 'drag') return;
      this.slotEl.classList.remove('dragging');
      this.pet.setVelocity(0, 0);
      const curM = this._getMetrics();
      const now = performance.now();

      if (!this._dragMoved) {
        // 原地点击互动：先稳妥恢复点击前所在的台面或地面，绝不因点击掉下平台
        const wasSleeping = Boolean(this._wasSleepingBeforeDrag);
        const wasCoverEyes = Boolean(this._wasCoverEyesBeforeDrag);
        this._wasSleepingBeforeDrag = false;
        this._wasCoverEyesBeforeDrag = false;
        const prePlat = this._preDragMode === 'platform' && this._preDragPlatform
          ? (this.perception.getPlatformByEl(this._preDragPlatform.el) || this._preDragPlatform)
          : null;
        const preRect = prePlat ? this.perception.getViewportRect(prePlat, true) : null;
        if (prePlat && preRect && preRect.width >= 28) {
          this.mode = 'platform';
          this.anchorPlatform = prePlat;
          this.platformOffsetX = clamp(this._preDragPlatOffset, prePlat.standMinOffset, prePlat.standMaxOffset);
          this._syncFromAnchorPlatform();
        } else {
          const underPlat = this.perception.findLandingPlatform(this.feetX, this.feetY - 14, this.feetY + 18);
          if (underPlat) {
            this.mode = 'platform';
            this.anchorPlatform = underPlat.platform;
            this.platformOffsetX = clamp(this.feetX - underPlat.rect.left, underPlat.platform.standMinOffset, underPlat.platform.standMaxOffset);
            this._syncFromAnchorPlatform();
          } else {
            this.mode = 'ground';
            this.anchorPlatform = null;
            this.feetX = clamp(this.feetX, curM.minGroundX, curM.maxGroundX);
            this.feetY = curM.groundY;
          }
        }
        this._renderPosition();

        if (wasCoverEyes) {
          this._clickHop = null;
          this.pet.setSpeed(0).setPose('cover_eyes').setExpression('neutral');
        } else if (wasSleeping) {
          this._clickTimes = [];
          this._clickDizzyUntil = 0;
          this.pet.setSpeed(0).setExpression('surprised');
          if (typeof this.pet.wake === 'function') this.pet.wake();
          if (!this._reducedMotion) this.pet.triggerInteract('poke');
        } else if (this._reducedMotion) {
          // 减少动态效果模式：原地保持安静站立 + 温和微笑眨眼，绝不弹跳或剧烈晃动
          this._clickTimes = [];
          this._clickHop = null;
          this.pet.setSpeed(0).setPose('stand').setExpression('happy');
          if (typeof this.pet.triggerBlink === 'function') this.pet.triggerBlink();
          this._clickResetTimer = setTimeout(() => {
            this._clickResetTimer = null;
            if (this.mode !== 'drag') {
              this.pet.setExpression('neutral');
            }
          }, 1200);
        } else {
          this._clickTimes = this._clickTimes.filter((t) => now - t <= 2200);
          this._clickTimes.push(now);

          if (now < this._clickDizzyUntil) {
            // 已处于连点上限晕眩恢复期：仅微幅互动提示并续期恢复定时器，绝不叠加抽搐
            this.pet.setSpeed(0).setPose('sit').setExpression('dizzy');
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              if (this.mode !== 'drag') {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
                this._notifyState();
              }
            }, Math.max(120, this._clickDizzyUntil - now + 40));
          } else if (this._clickTimes.length >= 5) {
            this._clickTimes = [];
            this._clickHop = null;
            this._clickDizzyUntil = now + 1700;
            this.pet.setSpeed(0).setPose('sit').setExpression('dizzy');
            if (!this.pet.activeInteract) this.pet.triggerInteract('poke');
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              if (this.mode !== 'drag') {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
                this._notifyState();
              }
            }, 1720);
          } else {
            // 亲和回应：面向访客侧轻转、安全范围内微微靠近一两步，接着开心跳跃 + 持续招手致意后自然回稳
            const ptrX = this._lastPointerClient?.x ?? this._dragStartMouse.x;
            const dxPtr = ptrX - this.feetX;
            const targetFacing = Math.abs(dxPtr) > 5 ? (dxPtr >= 0 ? 1 : -1) : this.facing;
            const stepDist = Math.abs(dxPtr) > 5 ? clamp(Math.abs(dxPtr) * 0.7 + 10, 12, 26) : 16;

            let stepMode = 'ground';
            let startPos = this.feetX;
            let targetPos = this.feetX;
            if (this.mode === 'platform' && this.anchorPlatform) {
              stepMode = 'platform';
              startPos = this.platformOffsetX;
              const pRect = this.perception.getViewportRect(this.anchorPlatform, true);
              const candOffset = clamp(
                this.platformOffsetX + targetFacing * stepDist,
                this.anchorPlatform.standMinOffset,
                this.anchorPlatform.standMaxOffset
              );
              const candX = pRect ? pRect.left + candOffset : this.feetX;
              if (
                pRect &&
                candX >= curM.minGroundX &&
                candX <= curM.maxGroundX &&
                !this.perception.isPointBlocked(candX, pRect.top - 24, 16, 16)
              ) {
                targetPos = candOffset;
              } else {
                targetPos = this.platformOffsetX;
              }
            } else {
              const candX = clamp(this.feetX + targetFacing * stepDist, curM.minGroundX, curM.maxGroundX);
              if (
                !this.perception.isPointBlocked(candX, curM.groundY - 24, 16, 16) &&
                !this.perception.isHorizontalSegmentBlocked(this.feetX, candX, curM.groundY, 14, 16)
              ) {
                targetPos = candX;
              }
            }

            this.facing = targetFacing;
            this.pet
              .setFacing(this.facing)
              .setSpeed(0)
              .setPose('happy_hop', { immediate: true })
              .setExpression('happy')
              .setLook(clamp(dxPtr * 1.4, -45, 45), -24);
            if (!this.pet.activeInteract) {
              this.pet.triggerInteract(this._downZone === 'head' ? 'pet' : 'poke');
            }
            this._clickHop = {
              elapsed: 0,
              duration: 0.42,
              height: 22,
              stepMode,
              startPos,
              targetPos,
            };
            this._clickWaveTimer = setTimeout(() => {
              this._clickWaveTimer = null;
              const st = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
              if (
                this.mode !== 'drag' &&
                !this._scrollReactActive &&
                st?.pose !== 'cover_eyes' &&
                performance.now() >= this._clickDizzyUntil
              ) {
                this.pet.setSpeed(0).setPose('wave').setExpression('happy').setLook(0, -18);
                this._notifyState();
              }
            }, 520);
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              const st = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
              if (
                this.mode !== 'drag' &&
                !this._scrollReactActive &&
                st?.pose !== 'cover_eyes' &&
                performance.now() >= this._clickDizzyUntil
              ) {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral').setLook(0, 0);
                this._notifyState();
              }
            }, 2750);
          }
        }
        this._idleMode = 'stand';
        this._modeTimer = 2.6;
        if (typeof this.onUserInteract === 'function') {
          try { this.onUserInteract({ phase: 'end', type: 'click', wasSleeping, wasCoverEyes }); } catch (_) {}
        }
        this._notifyState();
        return;
      }
      this._wasSleepingBeforeDrag = false;
      this._wasCoverEyesBeforeDrag = false;
      this._clickTimes = [];

      const recentRelease = now - this._lastDragMouse.t < 110;
      const rawVx = Math.abs(this._dragVx) >= 40 ? this._dragVx : (recentRelease ? this._dragPeakVx * 0.72 : 0);
      const rawVy = Math.abs(this._dragVy) >= 40 ? this._dragVy : (recentRelease ? this._dragPeakVy * 0.72 : 0);
      const throwVx = clamp(rawVx * 0.36, -430, 430);
      const throwVy = clamp(rawVy * 0.32, -520, 480);

      if (this._reducedMotion) {
        this.mode = 'ground';
        this.anchorPlatform = null;
        this.feetX = clamp(this.feetX, curM.minGroundX, curM.maxGroundX);
        this.feetY = curM.groundY;
        this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand').setExpression('neutral');
        this._renderPosition();
        this._notifyState();
      } else if (this.feetY < curM.groundY - 8 || throwVy < -70) {
        this._enterAir(throwVx, throwVy);
      } else {
        this._landOnGround(Math.max(360, Math.abs(throwVx) * 0.85, throwVy));
      }
      if (typeof this.onUserInteract === 'function') {
        try { this.onUserInteract({ phase: 'end', type: 'drag' }); } catch (_) {}
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove);
    this.slotEl.addEventListener('pointerdown', onPointerDown);
    this.slotEl.addEventListener('pointerup', finishDrag);
    this.slotEl.addEventListener('pointercancel', finishDrag);

    this._bound = [
      () => window.removeEventListener('scroll', onScroll),
      () => window.removeEventListener('resize', onResize),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => this.slotEl.removeEventListener('pointerdown', onPointerDown),
      () => this.slotEl.removeEventListener('pointerup', finishDrag),
      () => this.slotEl.removeEventListener('pointercancel', finishDrag),
      () => {
        if (this._motionMql) {
          if (typeof this._motionMql.removeEventListener === 'function') this._motionMql.removeEventListener('change', onMotionChange);
          else if (typeof this._motionMql.removeListener === 'function') this._motionMql.removeListener(onMotionChange);
        }
      },
    ];

    const scheduleBlink = () => {
      this._blinkTimer = setTimeout(() => {
        if (this.mode !== 'drag' && this.mode !== 'air' && this.mode !== 'jump' && !this.pet.getTelemetry().eyesSuppressed) {
          if (Math.random() < 0.2) this.pet.triggerDoubleBlink();
          else this.pet.triggerBlink();
        }
        scheduleBlink();
      }, 2400 + Math.random() * 3400);
    };
    scheduleBlink();

    this._lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;
      this._step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  _stepClimb(dt, m) {
    const c = this._climb;
    if (!c) return;
    const plat = this.perception.getPlatformByEl(c.platform.el) || c.platform;
    if (!this.perception.isClimbablePlatform(plat, c.side)) {
      this._enterAir(0, 12);
      return;
    }
    c.platform = plat;
    const rect = this.perception.getViewportRect(plat, true);
    if (!rect || rect.width < 28) {
      this._enterAir(0, 12);
      return;
    }

    const wallX = this._getWallFeetX(rect, c.side);
    const wallFacing = this._getWallFacing(c.side);

    if (c.phase === 'approach_ground') {
      // 与 _pickClimbSide 同一可达界：布局变化把墙面推出地面可达范围时
      // 立即放弃（行走钳制使目标不可达，继续走只会原地卡死）
      if (wallX < m.minGroundX - 6 || wallX > m.maxGroundX + 6 || this.perception.isHorizontalSegmentBlocked(this.feetX, wallX, m.groundY, 12, 16)) {
        this.mode = 'ground';
        this._climb = null;
        this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
        this._notifyState();
        return;
      }
      const diff = wallX - this.feetX;
      if (Math.abs(diff) <= 6) {
        this.feetX = wallX;
        this._startLatchHopOrClimb(rect, m);
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(76);
      const step = this.facing * 98 * dt;
      if (Math.abs(step) >= Math.abs(diff)) {
        this.feetX = wallX;
        this._startLatchHopOrClimb(rect, m);
      } else {
        this.feetX = clamp(this.feetX + step, m.minGroundX, m.maxGroundX);
        this.feetY = m.groundY;
        this._renderPosition();
      }
      return;
    }

    if (c.phase === 'approach_platform') {
      const diff = c.destX - this.feetX;
      this.feetY = c.fromTop;
      if (Math.abs(diff) <= 6) {
        this.feetX = c.destX;
        this._startLatchHopOrClimb(rect, m);
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(76);
      const step = this.facing * 98 * dt;
      this.feetX = Math.abs(step) >= Math.abs(diff) ? c.destX : this.feetX + step;
      this._renderPosition();
      return;
    }

    if (c.phase === 'latch_hop') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.16, c.duration), 0, 1);
      const endY = Math.min(m.groundY, rect.top + c.latchOffsetY);
      const topY = Math.min(c.startY, endY) - 24;
      const ctrlY = 2 * topY - 0.5 * (c.startY + endY);
      this.feetX = lerp(c.startX, wallX, u);
      this.feetY = (1 - u) * (1 - u) * c.startY + 2 * (1 - u) * u * ctrlY + u * u * endY;
      this._renderPosition();

      if (u >= 1) {
        c.phase = 'climb';
        c.dir = -1;
        c.lastDir = -1;
        c.offsetY = clamp(endY - rect.top, 8, Math.max(12, rect.height - 4));
        this.facing = wallFacing;
        this.feetX = wallX;
        this.feetY = endY;
        this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(62).setVelocity(0, -95).setExpression('neutral');
        this._renderPosition();
        this._notifyState();
      }
      return;
    }

    if (c.phase === 'step_to_edge') {
      const destX = rect.left + clamp(c.targetOffsetX, 2, Math.max(2, rect.width - 2));
      const diff = destX - this.feetX;
      if (Math.abs(diff) <= 5) {
        this.feetX = destX;
        this.feetY = rect.top;
        c.phase = 'descend_latch';
        c.elapsed = 0;
        c.duration = 0.26;
        this.facing = wallFacing;
        this.pet.setFacing(wallFacing).setPose('climb_hold').setSpeed(0).setVelocity(0, 0).setExpression('neutral');
        this._renderPosition();
        this._notifyState();
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(48);
      const step = this.facing * 62 * dt;
      this.feetX = Math.abs(step) >= Math.abs(diff) ? destX : this.feetX + step;
      this.feetY = rect.top;
      this._renderPosition();
      return;
    }

    if (c.phase === 'descend_latch') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.16, c.duration), 0, 1);
      const ease = 1 - Math.pow(1 - u, 2);
      const topX = rect.left + clamp(c.targetOffsetX, 2, Math.max(2, rect.width - 2));
      this.feetX = lerp(topX, wallX, ease);
      this.feetY = rect.top + lerp(0, c.latchOffsetY, ease);
      this._renderPosition();

      if (u >= 1) {
        if (this.feetY >= m.groundY) {
          this.feetX = wallX;
          this._landOnGround(80);
          return;
        }
        c.phase = 'climb';
        c.dir = 1;
        c.lastDir = 1;
        c.offsetY = c.latchOffsetY;
        this.facing = wallFacing;
        this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(56).setVelocity(0, 95);
        this._renderPosition();
        this._notifyState();
      }
      return;
    }

    if (c.phase === 'climb') {
      if (c.dir === 0) {
        if (c.holdTimer > 0) {
          c.holdTimer -= dt;
          if (c.holdTimer <= 0) {
            this.resumeClimb(c.nextDir || c.lastDir);
          }
        }
        if (this._syncFromClimb()) this._renderPosition();
        return;
      }

      if (c.dir < 0) {
        c.offsetY -= 178 * dt;
        if (c.offsetY <= 4) {
          c.phase = 'crest';
          c.elapsed = 0;
          c.duration = 0.40;
          c.offsetY = 4;
          this.feetX = wallX;
          this.feetY = rect.top + 4;
          this.pet.setVelocity(0, 0).setSpeed(0).setFacing(wallFacing).setPose('climb_crest').setExpression('happy');
          this._renderPosition();
          this._notifyState();
          return;
        }
        if (this._syncFromClimb()) this._renderPosition();
        return;
      }

      c.offsetY += 168 * dt;
      const nextY = rect.top + c.offsetY;
      if (nextY >= m.groundY) {
        this.feetX = wallX;
        this._landOnGround(90);
        return;
      }
      if (c.offsetY >= rect.height - 4) {
        // Bottom of the visible wall: let go and drop honestly
        // instead of climbing the wall's invisible extension.
        this.feetX = wallX;
        this.feetY = rect.bottom - 4;
        this._enterAir(c.side === 'left' ? -30 : 30, 40, false, plat.id);
        return;
      }
      if (this._syncFromClimb()) this._renderPosition();
      return;
    }

    if (c.phase === 'crest') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.2, c.duration), 0, 1);
      const ease = 1 - Math.pow(1 - u, 2);
      const endX = rect.left + clamp(c.targetOffsetX, plat.standMinOffset, plat.standMaxOffset);
      this.feetX = lerp(wallX, endX, ease);
      this.feetY = lerp(rect.top + 4, rect.top, ease) - Math.sin(u * Math.PI) * 10;
      this._renderPosition();

      if (u >= 1) {
        this._landOnPlatform(plat, rect, endX, 80);
      }
    }
  }

  _step(dt) {
    const m = this._getMetrics();

    if (this._scrollReactActive && performance.now() >= this._scrollReactUntil) {
      this._scrollReactActive = false;
      const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
      const p = curState?.pose;
      if (
        this.mode !== 'drag' &&
        p !== 'cover_eyes' &&
        p !== 'sleep' &&
        p !== 'sleep_enter' &&
        performance.now() >= this._clickDizzyUntil
      ) {
        this.pet.setVelocity(0, 0).setExpression('neutral');
        if (p === 'startle' || p === 'land') {
          this.pet.setPose('stand');
        }
        this._notifyState();
      }
    }

    if (this.mode === 'jump' && this._jump) {
      const j = this._jump;
      j.elapsed += dt;
      const targetRect = this.perception.getViewportRect(j.targetPlatform, true);
      if (!targetRect) {
        this._enterAir(0, 10);
        return;
      }

      const endX = targetRect.left + clamp(j.targetOffsetX, j.targetPlatform.standMinOffset, j.targetPlatform.standMaxOffset);
      const endY = targetRect.top;

      if (j.elapsed < j.crouchDur) {
        this.pet.setVelocity(0, 0);
        this._renderPosition();
        return;
      }

      const airDur = Math.max(0.25, j.duration - j.crouchDur);
      const u = clamp((j.elapsed - j.crouchDur) / airDur, 0, 1);
      const topPointY = Math.min(j.startY, endY) - j.peakLift;
      const controlY = 2 * topPointY - 0.5 * (j.startY + endY);

      const vx = (endX - j.startX) / airDur;
      const dYdU = 2 * (1 - u) * (controlY - j.startY) + 2 * u * (endY - controlY);
      const vy = dYdU / airDur;
      this.pet.setVelocity(vx, vy);
      if (j.elapsed >= 0.72 && u < 0.94 && this.pet.getState?.().pose !== 'fall') {
        this.pet.setPose('fall');
      }

      this.feetX = lerp(j.startX, endX, u);
      this.feetY = (1 - u) * (1 - u) * j.startY + 2 * (1 - u) * u * controlY + u * u * endY;
      this._renderPosition();

      if (u >= 1) {
        this._landOnPlatform(j.targetPlatform, targetRect, endX, 240);
      }
      return;
    }

    if (this._clickHop) {
      const ch = this._clickHop;
      ch.elapsed += dt;
      const u = clamp(ch.elapsed / ch.duration, 0, 1);
      const lift = Math.sin(u * Math.PI) * ch.height;
      if (typeof ch.startPos === 'number' && typeof ch.targetPos === 'number') {
        const curPos = lerp(ch.startPos, ch.targetPos, u);
        if (ch.stepMode === 'platform' && this.mode === 'platform' && this.anchorPlatform) {
          this.platformOffsetX = curPos;
        } else {
          this.feetX = curPos;
        }
        const vx = (ch.targetPos - ch.startPos) / ch.duration;
        const vy = -Math.cos(u * Math.PI) * ch.height * (Math.PI / ch.duration);
        this.pet.setVelocity(vx * 0.45, vy * 0.35);
      }
      if (this.mode === 'platform' && this.anchorPlatform) {
        this._syncFromAnchorPlatform();
        this.feetY -= lift;
      } else {
        this.feetY = m.groundY - lift;
      }
      this._renderPosition();
      if (u >= 1) {
        this._clickHop = null;
        if (this.mode === 'platform' && this.anchorPlatform) {
          this._syncFromAnchorPlatform();
        } else {
          this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
          this.feetY = m.groundY;
        }
        this._renderPosition();
        this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(26);
        this._landLockUntil = performance.now() + 260;
        this._notifyState();
      }
      return;
    }

    if (this.mode === 'air') {
      const prevY = this.feetY;
      this._vy = Math.min(1150, this._vy + 1550 * dt);
      let nextY = prevY + this._vy * dt;
      const nextX = clamp(this.feetX + this._vx * dt, m.minGroundX, m.maxGroundX);
      if (nextX <= m.minGroundX || nextX >= m.maxGroundX) {
        this._vx = 0;
      }
      this.feetX = nextX;
      this._vx *= Math.pow(0.28, dt);

      if (nextY < m.airMinY) {
        nextY = m.airMinY;
        if (this._vy < 0) this._vy = 0;
      }

      if (this._vy > 0 && !this._ignorePlatformsDuringFall) {
        const hit = this.perception.findLandingPlatform(this.feetX, prevY, nextY, 6, this._ignorePlatformId);
        if (hit) {
          this._ignorePlatformId = null;
          this._landOnPlatform(hit.platform, hit.rect, this.feetX, this._vy);
          return;
        }
      }

      if (nextY >= m.groundY) {
        this._ignorePlatformsDuringFall = false;
        this._ignorePlatformId = null;
        this._landOnGround(this._vy);
        return;
      }

      this.feetY = nextY;
      this.pet.setVelocity(this._vx * 0.45, Math.min(this._vy, 900));
      this._renderPosition();
      return;
    }

    if (this.mode === 'climb' && this._climb) {
      this._stepClimb(dt, m);
      return;
    }

    if (this.mode === 'drag') {
      this._clampDragBounds(m);
      this._renderPosition();
      return;
    }

    // 平台走近目标准备起跳
    if (this._approach) {
      const ap = this._approach;
      const dx = ap.takeoffX - this.feetX;
      if (Math.abs(dx) <= 10) {
        this._approach = null;
        if (!this._launchJump(ap.platform, ap.targetOffsetX)) {
          // 目标在走近途中移远/升高：重新路由（走/爬/下降），不长跳
          this.goToPlatform(ap.platform, { allowScroll: false, allowOffscreen: true });
        }
        return;
      }
      this.facing = dx >= 0 ? 1 : -1;
      const speed = Math.abs(dx) > 160 ? 88 : 76;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(speed);
      const stepX = this.facing * (speed * 1.3) * dt;
      if (this.mode === 'platform' && this.anchorPlatform) {
        this.platformOffsetX += stepX;
        this._syncFromAnchorPlatform();
      } else {
        this.feetX = clamp(this.feetX + stepX, m.minGroundX, m.maxGroundX);
        this.feetY = m.groundY;
      }
      this._renderPosition();
      return;
    }

    if (this.mode === 'platform' && this.anchorPlatform) {
      const rect = this.perception.getViewportRect(this.anchorPlatform, true);
      if (!rect || rect.width < 28) {
        this._enterAir(0, 12);
        return;
      }

      if (this.walkingOffEdge) {
        const spd = this.pet.getState().speed || 46;
        this.platformOffsetX += this.walkOffDir * spd * 1.35 * dt;
        this.feetX = rect.left + this.platformOffsetX;
        this.feetY = rect.top;
        this._renderPosition();

        // 双脚完全走出平台左/右边缘后立即断开支撑进入自由落体（排除刚走出的同一平台防挂边）
        if (this.platformOffsetX < -8 || this.platformOffsetX > rect.width + 8) {
          const leftId = this.anchorPlatform ? this.anchorPlatform.id : null;
          this._enterAir(this.walkOffDir * 95, 22, false, leftId);
        }
        return;
      }

      if (this._walkTarget && this._walkTarget.type === 'platform') {
        const wt = this._walkTarget;
        const diff = wt.target - this.platformOffsetX;
        if (Math.abs(diff) <= 4) {
          this.platformOffsetX = wt.target;
          this._walkTarget = null;
          this.pet.setSpeed(0).setPose(this._walkPose());
        } else {
          this.facing = diff >= 0 ? 1 : -1;
          this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(wt.speed);
          const step = this.facing * wt.speed * 1.25 * dt;
          if (Math.abs(step) >= Math.abs(diff)) {
            this.platformOffsetX = wt.target;
            this._walkTarget = null;
            this.pet.setSpeed(0).setPose(this._walkPose());
          } else {
            this.platformOffsetX += step;
          }
        }
        this._syncFromAnchorPlatform();
        this._renderPosition();
        return;
      }

      if (!this._reducedMotion && this.autoPatrol) {
        this._modeTimer -= dt;
        if (this._modeTimer <= 0) {
          if (this._idleMode === 'walk') {
            this._idleMode = 'stand';
            this._modeTimer = 2.6 + Math.random() * 2.4;
            this.pet.setPose('stand').setSpeed(0);
          } else {
            const span = this.anchorPlatform.standMaxOffset - this.anchorPlatform.standMinOffset;
            if (span > 24) {
              this._idleMode = 'walk';
              this._modeTimer = 1.6 + Math.random() * 1.8;
              this.facing =
                this.platformOffsetX <= this.anchorPlatform.standMinOffset + 10
                  ? 1
                  : this.platformOffsetX >= this.anchorPlatform.standMaxOffset - 10
                    ? -1
                    : Math.random() < 0.5 ? -1 : 1;
              this.pet.setFacing(this.facing).setPose('stand').setSpeed(30);
            } else {
              this._modeTimer = 3.0;
            }
          }
        }

        if (this._idleMode === 'walk') {
          const spd = this.pet.getState().speed;
          this.platformOffsetX += this.facing * spd * 1.25 * dt;
          if (this.platformOffsetX >= this.anchorPlatform.standMaxOffset) {
            this.platformOffsetX = this.anchorPlatform.standMaxOffset;
            this.facing = -1;
            this.pet.setFacing(-1);
          } else if (this.platformOffsetX <= this.anchorPlatform.standMinOffset) {
            this.platformOffsetX = this.anchorPlatform.standMinOffset;
            this.facing = 1;
            this.pet.setFacing(1);
          }
        }
      }

      this._syncFromAnchorPlatform();
      this._renderPosition();
      return;
    }

    // 地面行走目标或常规地面巡逻
    this.feetY = m.groundY;
    if (this._walkTarget && this._walkTarget.type === 'ground') {
      const wt = this._walkTarget;
      const diff = wt.target - this.feetX;
      if (Math.abs(diff) <= 5) {
        this.feetX = wt.target;
        this._walkTarget = null;
        this.pet.setSpeed(0).setPose(this._walkPose());
      } else {
        this.facing = diff >= 0 ? 1 : -1;
        this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(wt.speed);
        const step = this.facing * wt.speed * 1.25 * dt;
        if (Math.abs(step) >= Math.abs(diff)) {
          this.feetX = wt.target;
          this._walkTarget = null;
          this.pet.setSpeed(0).setPose(this._walkPose());
        } else {
          this.feetX += step;
        }
      }
      this._renderPosition();
      return;
    }

    if (!this._reducedMotion && this.autoPatrol) {
      const rightZoneMin = Math.max(m.minGroundX, m.maxGroundX - Math.min(340, m.maxGroundX * 0.45));
      this._modeTimer -= dt;
      if (this._modeTimer <= 0) {
        if (this._idleMode === 'walk') {
          this._idleMode = 'stand';
          this._modeTimer = 3.2 + Math.random() * 2.8;
          this.pet.setPose('stand').setSpeed(0).setExpression('neutral');
        } else {
          this._idleMode = 'walk';
          this._modeTimer = 2.2 + Math.random() * 2.0;
          this.facing = this.feetX <= rightZoneMin + 24 ? 1 : this.feetX >= m.maxGroundX - 18 ? -1 : Math.random() < 0.5 ? -1 : 1;
          const speed = 34 + Math.round(Math.random() * 14);
          this.pet.setFacing(this.facing).setPose('stand').setSpeed(speed).setExpression('neutral');
        }
      }

      if (this._idleMode === 'walk') {
        const speed = this.pet.getState().speed;
        this.feetX += this.facing * speed * 1.25 * dt;
        if (this.feetX >= m.maxGroundX) {
          this.feetX = m.maxGroundX;
          this.facing = -1;
          this.pet.setFacing(-1);
        } else if (this.feetX <= rightZoneMin) {
          this.feetX = rightZoneMin;
          this.facing = 1;
          this.pet.setFacing(1);
        }
        this._renderPosition();
      }
    }
  }

  destroy() {
    if (this._modalYieldActive && this.slotEl) {
      const stage = this.slotEl.parentElement;
      if (stage) stage.style.zIndex = this._savedStageZ;
      this.slotEl.style.opacity = this._savedSlotOpacity;
      this.slotEl.style.pointerEvents = this._savedSlotPointer;
      this._modalYieldActive = false;
    }
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._blinkTimer) clearTimeout(this._blinkTimer);
    if (this._scrollWaitTimer) clearTimeout(this._scrollWaitTimer);
    if (this._clickWaveTimer) clearTimeout(this._clickWaveTimer);
    if (this._clickResetTimer) clearTimeout(this._clickResetTimer);
    if (this._edgeRecoverTimer) clearTimeout(this._edgeRecoverTimer);
    if (this._unsubPerception) this._unsubPerception();
    for (const off of this._bound) off();
    this._bound = [];
  }
}
