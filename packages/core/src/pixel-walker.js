/**
 * Pawge Pixel Walker — Pixel 宠物的诚实平台物理行走 / 爬墙 / 短跳 / 拖拽 / 滚屏受惊控制器
 * 消费 PagePerception 平台与禁区数据，通过纯木偶 PixelPuppetActor API 驱动绘制，零大脑决策逻辑。
 */
const pwClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pwInsetOf = (w, maxPad = 44) => Math.min(maxPad, Math.max(8, w * 0.28));

export class PixelWalker {
  constructor({
    pet,
    petPack,
    perception,
    onStateChange = null,
    onUserInteract = null,
    spawnSelector = null,
  }) {
    this.pet = pet; // PixelPuppetActor
    this.petPack = petPack;
    this.perception = perception;
    this.onStateChange = typeof onStateChange === 'function' ? onStateChange : null;
    this.onUserInteract = typeof onUserInteract === 'function' ? onUserInteract : null;
    this.spawnSelector = spawnSelector || null;

    this.mode = 'platform'; // 'ground' | 'platform' | 'climb' | 'drag' | 'air' | 'jump'
    this.anchorPlatform = null;
    this.platformOffsetX = 0;
    this.walkingOffEdge = false;
    this.walkOffDir = 1;

    this.feetX = 320;
    this.feetY = 240;
    this.facing = -1;
    this.groundY = 240;

    this._vx = 0;
    this._vy = 0;
    this._gait = 0;
    this._state = 'idle'; // 'idle' | 'turn' | 'walk' | 'crouch' | 'jump' | 'fall' | 'climb' | 'drag'
    this._t = 0;
    this._dur = 0;
    this._fromX = 0;
    this._fromY = 0;
    this._toX = 0;
    this._toY = 0;
    this._targetX = 0;
    this._walkV = 0;
    this._turnT = 0;
    this._turnTo = null;
    this._legAfter = null;
    this._pendingJump = null;
    this._jumpAfter = null;
    this._jumpPlat = null;
    this._jumpH = 60;
    this._climbPlat = null;
    this._climbPhase = null;
    this._climbDir = 0;
    this._climbSide = null;
    this._fallFromY = null;
    this._route = null; // { dest, destX, onArrive }
    this._routeResumeAt = 0;
    this._landLockUntil = 0;
    this._walkPoseOverride = null;
    this._drag = null;
    this._hoverPetLastAt = 0;
    this._pokeTimes = [];
    this._lastStateKey = '';

    this._motionMql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    this._abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this._raf = 0;
    this._lastNow = typeof performance !== 'undefined' ? performance.now() : 0;
    this._destroyed = false;
  }

  _platforms() {
    if (!this.perception || !Array.isArray(this.perception.platforms)) return [];
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    const out = [];
    for (const p of this.perception.platforms) {
      if (!p || !p.el || !p.el.isConnected || p.width < 52 || p.height < 16) continue;
      const r = p.isFixed ? this.perception.getViewportRect(p, true) : null;
      out.push({
        id: p.id,
        kind: p.kind,
        kindLabel: p.kindLabel,
        el: p.el,
        x: r ? r.left + sx : p.docLeft,
        y: r ? r.top + sy : p.docTop,
        w: r ? r.width : p.width,
        h: r ? r.height : p.height,
        climbLeft: p.climbLeft,
        climbRight: p.climbRight,
        surface: p.surface,
        materialGuess: p.materialGuess,
        standMinOffset: p.standMinOffset,
        standMaxOffset: p.standMaxOffset,
        _raw: p,
      });
    }
    return out;
  }

  _freshPlat(plat) {
    if (!plat) return null;
    const targetEl = plat.el || plat;
    return this._platforms().find((q) => q.el === targetEl) || null;
  }

  _visibleWalls(dest) {
    const walls = [];
    if (dest.climbLeft) walls.push(dest.x - 16);
    if (dest.climbRight) walls.push(dest.x + dest.w + 16);
    return walls;
  }

  _legFeasible(a, b) {
    if (a.el === b.el) return true;
    const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    if (b.y > a.y + 46) return overlap > -140;
    if (b.y < a.y - 46) {
      const spanGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
      if (a.y - b.y <= 165 && spanGap <= 165) return true;
      if (a.y - (b.y + b.h) > 165) return false;
      return this._visibleWalls(b).some((w) => w >= a.x - 175 && w <= a.x + a.w + 175);
    }
    const gap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
    return gap <= 165;
  }

  _nextPerch(cur, dest) {
    if (!cur || !dest) return null;
    if (cur.el === dest.el) return dest;
    const plats = this._platforms();
    const byEl = new Map(plats.map((q) => [q.el, q]));
    const prev = new Map([[cur.el, null]]);
    const queue = [cur];
    while (queue.length) {
      const a = queue.shift();
      if (a.el === dest.el) break;
      for (const b of plats) {
        if (!prev.has(b.el) && this._legFeasible(a, b)) {
          prev.set(b.el, a.el);
          queue.push(b);
        }
      }
    }
    if (!prev.has(dest.el)) return null;
    let node = dest.el;
    while (prev.get(node) && prev.get(node) !== cur.el) node = prev.get(node);
    return byEl.get(node) || dest;
  }

  getMetrics() {
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 820) : 820;
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    return {
      vw,
      vh,
      scrollX: sx,
      scrollY: sy,
      minGroundX: sx + 56,
      maxGroundX: sx + vw - 56,
      groundY: sy + vh - 24,
    };
  }

  /**
   * 供 BehaviourBrain 检查目前在视口内当前平台（在像素模式中 feetX/feetY 为文档坐标，转换为视口坐标）
   */
  getViewportFeet() {
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    return { x: this.feetX - sx, y: this.feetY - sy };
  }

  getSnapshot() {
    return {
      mode: this.mode,
      feetX: Math.round(this.feetX),
      feetY: Math.round(this.feetY),
      x: Math.round(this.feetX),
      y: Math.round(this.feetY),
      dir: this.facing,
      platformId: this.anchorPlatform ? this.anchorPlatform.id : (this._climbPlat ? this._climbPlat.id : null),
      platformKind: this.anchorPlatform ? this.anchorPlatform.kind : (this._climbPlat ? this._climbPlat.kind : null),
      platformLabel: this.anchorPlatform ? this.anchorPlatform.kindLabel : (this._climbPlat ? this._climbPlat.kindLabel : null),
      platformEl: this.anchorPlatform ? this.anchorPlatform.el : null,
      walkingOffEdge: this.walkingOffEdge,
      climbPhase: this._climbPhase,
      climbDir: this._climbDir,
      climbSide: this._climbSide,
    };
  }

  isLanding() {
    return (typeof performance !== 'undefined' ? performance.now() : 0) < this._landLockUntil;
  }

  isBusy() {
    return (
      this.mode === 'drag'
      || this.mode === 'air'
      || this.mode === 'jump'
      || this.mode === 'climb'
      || Boolean(this._route)
      || this._state === 'turn'
      || this._state === 'crouch'
      || this.isLanding()
    );
  }

  // ---- 统一 LocomotionAdapter 公共契约（与 PageWalker 对齐，供 BehaviourBrain 调用）----

  isPlatformOnly() {
    return true;
  }

  hasWalkTarget() {
    return this._state === 'walk' || this._state === 'turn';
  }

  hasPendingTransit() {
    return Boolean(this._route || this._legAfter || this._pendingJump || this.walkingOffEdge);
  }

  isTransitBusy() {
    return (
      this.mode === 'drag'
      || this.mode === 'air'
      || this.mode === 'jump'
      || this.mode === 'climb'
      || Boolean(this._route)
      || Boolean(this._pendingJump)
    );
  }

  isInFlightTransit() {
    return this.isTransitBusy() || this.walkingOffEdge || this.hasWalkTarget();
  }

  clearApproach() {
    if (this._route) {
      this._route = null;
      this.cancelWalk(true);
    }
  }

  isManualClimbHold() {
    return false;
  }

  tryMidClimbPause() {
    return false;
  }

  getWallGapPx() {
    return 16;
  }

  syncModalOverlay() {}

  getActivePlatformRefs() {
    return [
      this.anchorPlatform?._raw || this.anchorPlatform,
      this._climbPlat?._raw || this._climbPlat,
      this._jumpPlat?._raw || this._jumpPlat,
      this._route?.dest?._raw || this._route?.dest,
    ].filter(Boolean);
  }

  setAutoPatrol() {}

  setWalkPoseOverride(pose) {
    this._walkPoseOverride = pose || null;
  }

  cancelWalk(keepPose = false) {
    this._targetX = this.feetX;
    this._turnTo = null;
    this._legAfter = null;
    if (this._state === 'walk' || this._state === 'turn') {
      this._state = 'idle';
      this.mode = this.anchorPlatform ? 'platform' : 'ground';
      if (!keepPose && this.pet) {
        this.pet.setTurnRatio(null).setSpeed(0).setPose(this._walkPoseOverride || 'stand');
      }
    }
  }

  cancelTravel() {
    this._route = null;
    this._legAfter = null;
    this._pendingJump = null;
    this._turnTo = null;
    this._jumpPlat = null;
    this._jumpAfter = null;
  }

  abortTransit() {
    this.cancelTravel();
    if (this._state === 'climb' || this._state === 'crouch' || this._state === 'jump') {
      this._enterFall(0, 0.8);
    } else if (this._state === 'walk' || this._state === 'turn') {
      this.cancelWalk(false);
    }
  }

  abortClimbApproach() {
    this.cancelTravel();
  }

  canReachPlatform(plat) {
    const target = this._freshPlat(plat);
    if (!target) return false;
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur) return true;
    return Boolean(this._nextPerch(cur, target));
  }

  canClimbToPlatform(plat) {
    const target = this._freshPlat(plat);
    if (!target) return false;
    return Boolean(target.climbLeft || target.climbRight);
  }

  climbToPlatform(plat) {
    return this.goToPlatform(plat);
  }

  walkToGroundX(targetDocX, speed = 42) {
    const cur = this._freshPlat(this.anchorPlatform);
    if (cur) {
      const pad = pwInsetOf(cur.w, 44);
      const clampedX = pwClamp(targetDocX, cur.x + pad, cur.x + cur.w - pad);
      if (Math.abs(clampedX - this.feetX) < 8) return false;
      this._walkLeg(clampedX, null, speed);
      return true;
    }
    return false;
  }

  walkOnPlatformTo(offsetX, speed = 34) {
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur) return false;
    const pad = pwInsetOf(cur.w, 44);
    const tx = pwClamp(cur.x + offsetX, cur.x + pad, cur.x + cur.w - pad);
    if (Math.abs(tx - this.feetX) < 8) return false;
    this._walkLeg(tx, null, speed);
    return true;
  }

  returnToGround() {
    // Pixel 宠物栖息于页面平台；若在悬空/爬墙态则诚实落下，否则站稳在最靠近底部/安全可视平台
    if (this._state === 'climb' || this._state === 'jump') {
      this._enterFall(0, 1);
      return true;
    }
    const plats = this._platforms();
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur && plats.length) {
      this.goToPlatform(plats[plats.length - 1]);
      return true;
    }
    return false;
  }

  goToPlatform(target, opts = {}) {
    let dest = null;
    if (typeof target === 'string') {
      const q = document.querySelector(target);
      dest = q ? this._freshPlat(q) : this._platforms().find((p) => p.kind === target);
    } else if (target && target.nodeType === 1) {
      dest = this._freshPlat(target) || this._platforms().find((q) => q.el.contains(target));
    } else if (target) {
      dest = this._freshPlat(target);
    }
    if (!dest || this._state === 'drag') return false;
    if (this.anchorPlatform && this.anchorPlatform.el === dest.el && Math.abs(this.feetX - (dest.x + dest.w / 2)) < 12) {
      if (typeof opts.onArrive === 'function') opts.onArrive();
      return true;
    }
    const cur = this._freshPlat(this.anchorPlatform);
    if (cur && !this._nextPerch(cur, dest)) return false;

    const pad = pwInsetOf(dest.w, 44);
    const destX = pwClamp(
      opts.targetX != null ? opts.targetX : this.feetX,
      dest.x + pad,
      dest.x + dest.w - pad,
    );
    this._route = { dest, destX, onArrive: opts.onArrive || null };
    if (this._reducedMotion) {
      this.anchorPlatform = dest;
      this.feetX = destX;
      this.feetY = dest.y;
      this.groundY = dest.y;
      this.mode = 'platform';
      this._state = 'idle';
      this._route = null;
      this._syncActor();
      this._notifyState();
      if (typeof opts.onArrive === 'function') opts.onArrive();
      return true;
    }
    this._planLeg();
    return true;
  }

  _walkLeg(tx, after = null, speed = 44) {
    const wantDir = tx >= this.feetX ? 1 : -1;
    if (Math.abs(tx - this.feetX) >= 7 && wantDir !== this.facing && this._state !== 'turn') {
      this._state = 'turn';
      this._t = 0;
      this._turnT = 0;
      this._turnTo = { tx, after, speed, dir: wantDir };
      this.pet.setPose(this._walkPoseOverride || 'turn').setSpeed(10);
      return;
    }
    this._state = 'walk';
    this._t = 0;
    this._targetX = tx;
    this._legAfter = after;
    this.facing = wantDir;
    this.pet.setTurnRatio(null).setFacing(wantDir).setPose(this._walkPoseOverride || 'walk').setSpeed(speed);
    if (Math.abs(tx - this.feetX) < 7) this._finishWalkLeg();
  }

  _finishWalkLeg() {
    const after = this._legAfter;
    this._legAfter = null;
    if (!after) {
      this._legDone();
      return;
    }
    if (after.kind === 'drop') this._enterFall(after.vx || 0, 0.6);
    else if (after.kind === 'climb') this._startClimb(after.dest);
    else if (after.kind === 'jump') this._startCrouch(after);
    else this._legDone();
  }

  _legDone() {
    this._state = 'idle';
    this.mode = this.anchorPlatform ? 'platform' : 'ground';
    this._climbPhase = null;
    this._climbDir = 0;
    this._climbSide = null;
    this._legAfter = null;
    this.pet.setTurnRatio(null).setSpeed(0).setPose(this._walkPoseOverride || 'stand');
    if (this._route) {
      const cur = this._freshPlat(this.anchorPlatform);
      if (cur && this._route.dest && cur.el === this._route.dest.el && Math.abs(this.feetX - this._route.destX) < 10) {
        const doneCb = this._route.onArrive;
        this._route = null;
        if (typeof doneCb === 'function') doneCb();
      } else {
        this._routeResumeAt = performance.now() + 220;
      }
    }
    this._notifyState();
  }

  _enterFall(vx, vy) {
    this._state = 'fall';
    this.mode = 'air';
    this._t = 0;
    this.anchorPlatform = null;
    this._vx = vx || 0;
    this._vy = vy || 0.6;
    this._fallFromY = this.feetY;
    this.groundY = this.feetY + 320;
    this.pet.setTurnRatio(null).setPose('fall').setExpression('surprised');
    this._notifyState();
  }

  _startCrouch(j) {
    this._state = 'crouch';
    this.mode = 'jump';
    this._t = 0;
    this._pendingJump = j;
    this.facing = j.tx >= this.feetX ? 1 : -1;
    this.pet.setTurnRatio(null).setFacing(this.facing).setPose('crouch').setExpression('focused');
    this._notifyState();
  }

  _startJump() {
    const j = this._pendingJump;
    this._pendingJump = null;
    if (!j) {
      this._legDone();
      return;
    }
    this._state = 'jump';
    this.mode = 'jump';
    this._t = 0;
    this._fromX = this.feetX;
    this._fromY = this.feetY;
    this._toX = j.tx;
    this._toY = j.ty;
    this._jumpAfter = j.after;
    this._jumpPlat = j.plat || null;
    const dist = Math.hypot(j.tx - this.feetX, j.ty - this.feetY);
    this._dur = pwClamp(dist / 5.2, 24, 42);
    this._jumpH = pwClamp(30 + dist * 0.24, 36, 86);
    this.anchorPlatform = null;
    this.pet.setPose('jump').setExpression('surprised');
    this._notifyState();
  }

  _startClimb(dest) {
    this.feetY = pwClamp(this.feetY, dest.y, dest.y + dest.h);
    this._state = 'climb';
    this.mode = 'climb';
    this._t = 0;
    this._climbPlat = dest;
    this._climbPhase = 'climb';
    this._climbDir = -1;
    this._fromX = this.feetX;
    this._fromY = this.feetY;
    this._toX = this.feetX;
    this._toY = dest.y;
    this._dur = pwClamp(Math.abs(dest.y - this.feetY) / 2.0, 36, 460);
    const side = this.feetX < dest.x + dest.w / 2 ? 1 : -1;
    this.facing = side;
    this._climbSide = side > 0 ? 'left' : 'right';
    this.anchorPlatform = null;
    this.pet.setFacing(side).setClimbSide(side).setPose('climb').setExpression('focused');
    this._notifyState();
  }

  _planLeg() {
    if (!this._route) { this._legDone(); return; }
    const finalDest = this._freshPlat(this._route.dest);
    if (!finalDest) { this._route = null; this._legDone(); return; }
    this._route.dest = finalDest;
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur) { this._route = null; this._legDone(); return; }
    this.anchorPlatform = cur;

    const dest = this._nextPerch(cur, finalDest);
    if (!dest) { this._route = null; this._legDone(); return; }

    const dPad = pwInsetOf(dest.w, 44);
    const destX = dest.el === finalDest.el
      ? pwClamp(this._route.destX, dest.x + dPad, dest.x + dest.w - dPad)
      : pwClamp(this.feetX, dest.x + dPad, dest.x + dest.w - dPad);
    if (dest.el === finalDest.el) this._route.destX = destX;

    if (cur.el === dest.el) {
      if (Math.abs(this.feetX - destX) < 9) {
        const cb = this._route.onArrive;
        this._route = null;
        if (typeof cb === 'function') cb();
        this._legDone();
      } else {
        this._walkLeg(destX);
      }
      return;
    }

    const cPad = pwInsetOf(cur.w, 36);
    const spanLo = cur.x + cPad;
    const spanHi = cur.x + cur.w - cPad;

    if (dest.y > this.feetY + 46) {
      const dropPad = pwInsetOf(dest.w, 40);
      const dropX = pwClamp(this.feetX, dest.x + dropPad, dest.x + dest.w - dropPad);
      const walkTo = pwClamp(dropX, spanLo, spanHi);
      const vx = pwClamp((dest.x + dest.w / 2 - walkTo) * 0.0035, -1.9, 1.9);
      if (Math.abs(this.feetX - walkTo) > 10) this._walkLeg(walkTo, { kind: 'drop', vx });
      else this._enterFall(vx, 0.6);
      return;
    }

    if (dest.y < this.feetY - 46) {
      const walls = this._visibleWalls(dest);
      const bottomGap = this.feetY - (dest.y + dest.h);
      const spanGap = Math.max(dest.x - (cur.x + cur.w), cur.x - (dest.x + dest.w));
      if ((!walls.length || bottomGap > 165) && this.feetY - dest.y <= 165 && spanGap <= 165) {
        const landPad = pwInsetOf(dest.w, 46);
        const landX = pwClamp(this.feetX, dest.x + landPad, dest.x + dest.w - landPad);
        const edgeX = pwClamp(landX, spanLo, spanHi);
        const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
        if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
        else this._startCrouch(jump);
        return;
      }
      if (!walls.length || bottomGap > 165) { this._route = null; this._legDone(); return; }
      const walkable = walls.filter((w) => w >= spanLo - 6 && w <= spanHi + 6);
      const wallX = (walkable.length ? walkable : walls)
        .sort((a, b) => Math.abs(a - this.feetX) - Math.abs(b - this.feetX))[0];
      if (walkable.length) {
        if (bottomGap > 10) {
          const jump = { kind: 'jump', tx: wallX, ty: dest.y + dest.h - 10, after: 'climb', plat: dest };
          const edgeX = pwClamp(wallX, spanLo, spanHi);
          if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
          else this._startCrouch(jump);
        } else if (Math.abs(this.feetX - wallX) > 11) {
          this._walkLeg(pwClamp(wallX, spanLo, spanHi), { kind: 'climb', dest });
        } else {
          this._startClimb(dest);
        }
      } else {
        const edgeX = pwClamp(wallX, spanLo, spanHi);
        const gap = Math.abs(wallX - edgeX);
        if (gap <= 175) {
          const jump = {
            kind: 'jump',
            tx: wallX,
            ty: pwClamp(this.feetY - 16, dest.y + 30, dest.y + dest.h - 8),
            after: 'climb',
            plat: dest,
          };
          if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
          else this._startCrouch(jump);
        } else {
          const vx = pwClamp((wallX - edgeX) * 0.0035, -1.9, 1.9);
          if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, { kind: 'drop', vx });
          else this._enterFall(vx, 0.6);
        }
      }
      return;
    }

    const destCenter = dest.x + dest.w / 2;
    const edgeX = this.feetX < destCenter ? spanHi : spanLo;
    const landPad = pwInsetOf(dest.w, 46);
    const landX = this.feetX < destCenter ? dest.x + landPad : dest.x + dest.w - landPad;
    const gap = Math.abs(landX - edgeX);
    if (gap <= 165) {
      const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
      if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
      else this._startCrouch(jump);
    } else {
      const vx = pwClamp((destCenter - edgeX) * 0.0035, -1.9, 1.9);
      if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, { kind: 'drop', vx });
      else this._enterFall(vx, 0.6);
    }
  }

  _settleInitial() {
    const plats = this._platforms();
    const spawnEl = this.spawnSelector && typeof document !== 'undefined'
      ? document.querySelector(this.spawnSelector)
      : null;
    const h1 = plats.find((p) => spawnEl && p.el === spawnEl)
      || plats.find((p) => p.el.tagName === 'H1')
      || plats[0];
    if (h1) {
      this.anchorPlatform = h1;
      const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
      const cx = h1.w > 190 ? Math.min(h1.x + h1.w - 96, vw - 104) : (h1.x + h1.w * 0.5);
      const pad = pwInsetOf(h1.w, 44);
      this.feetX = pwClamp(cx, h1.x + pad, h1.x + h1.w - pad);
      this.feetY = h1.y;
      this.groundY = h1.y;
      this.platformOffsetX = this.feetX - h1.x;
      this.mode = 'platform';
    } else {
      this.mode = 'ground';
    }
    this._syncActor();
    this._notifyState();
  }

  _syncActor() {
    if (!this.pet) return;
    this.pet.setPosition(this.feetX, this.feetY, this.groundY);
    this.pet.setFacing(this.facing);
    this.pet.setVelocity(this._vx, this._vy);
    this.pet.setGait(this._gait);
  }

  _notifyState() {
    const snap = this.getSnapshot();
    const key = `${snap.mode}|${snap.platformId || ''}|${this._state}`;
    if (key !== this._lastStateKey) {
      this._lastStateKey = key;
      if (this.onStateChange) {
        try { this.onStateChange(snap); } catch (_) {}
      }
    }
  }

  _stepPhysics(dtSec, now) {
    if (this._destroyed) return;
    const dt = Math.min(3, (dtSec * 1000) / 16.7);

    // Sync y with live platform position in idle/walk
    if (this.anchorPlatform && (this._state === 'idle' || this._state === 'walk' || this._state === 'turn')) {
      const fresh = this._freshPlat(this.anchorPlatform);
      if (fresh) {
        this.anchorPlatform = fresh;
        this.feetY = fresh.y;
        this.groundY = fresh.y;
        this.platformOffsetX = this.feetX - fresh.x;
      }
    }

    if (this._route && this._state === 'idle' && now >= this._routeResumeAt && !this.isLanding()) {
      this._planLeg();
    }

    if (this._state === 'turn' && this._turnTo) {
      this._turnT += dt;
      this._gait += dt * 0.028;
      this.pet.setTurnRatio(Math.min(1, this._turnT / 15));
      if (this._turnT >= 7) {
        this.facing = this._turnTo.dir;
        this.pet.setFacing(this.facing);
      }
      if (this._turnT >= 15) {
        const { tx, after, speed } = this._turnTo;
        this._turnTo = null;
        this.pet.setTurnRatio(null);
        this._walkLeg(tx, after, speed);
      }
    } else if (this._state === 'walk') {
      const remain = this._targetX - this.feetX;
      const cruise = 1.85;
      const want = Math.min(cruise, Math.max(0.55, Math.abs(remain) / 26));
      this._walkV += Math.max(-0.09 * dt, Math.min(0.07 * dt, want - this._walkV));
      let dx = this.facing * this._walkV * dt;
      if (Math.abs(dx) >= Math.abs(remain)) dx = remain;
      this.feetX += dx;
      this._vx = dx / Math.max(dt, 0.01);
      const stride = (this.pet && this.pet.metrics && this.pet.metrics.stride) || 36;
      this._gait += Math.abs(dx) / stride;
      if (dx === remain) {
        this._walkV = Math.min(this._walkV, 0.6);
        this._finishWalkLeg();
      }
    } else if (this._state === 'crouch') {
      this._t += dt;
      if (this._t > 13) this._startJump();
    } else if (this._state === 'jump') {
      this._t += dt;
      const kk = Math.min(1, this._t / Math.max(1, this._dur));
      const e = kk < 0.5 ? 2 * kk * kk : 1 - Math.pow(-2 * kk + 2, 2) / 2;
      this.feetX = this._fromX + (this._toX - this._fromX) * e;
      this.feetY = this._fromY + (this._toY - this._fromY) * kk - Math.sin(kk * Math.PI) * (this._jumpH || 60);
      if (kk >= 1) {
        this.groundY = this.feetY;
        const landedPlat = this._freshPlat(this._jumpPlat) || this._jumpPlat;
        if (this._jumpAfter === 'climb' && landedPlat) {
          this.pet.spawnParticles(this.feetX, this.feetY - 8, 'leafB', 5, 1.3, ['#58b368', '#8fd07a'], 1.5);
          this._startClimb(landedPlat);
        } else {
          this.anchorPlatform = landedPlat;
          this.mode = landedPlat ? 'platform' : 'ground';
          this._landLockUntil = now + 260;
          this.pet.triggerLand(55);
          this.pet.setExpression('happy');
          this._legDone();
        }
        this._jumpAfter = null;
        this._jumpPlat = null;
      }
    } else if (this._state === 'fall') {
      this._vy = Math.min(13, this._vy + 0.62 * dt);
      if (this._route && this._route.dest) {
        const dc = this._route.dest.x + this._route.dest.w / 2;
        this._vx += pwClamp((dc - this.feetX) * 0.0006, -0.03, 0.03) * dt;
        this._vx = pwClamp(this._vx, -2.6, 2.6);
      }
      const prevY = this.feetY;
      this.feetX += this._vx * dt;
      this.feetY += this._vy * dt;
      const docW = typeof document !== 'undefined' ? (document.documentElement.scrollWidth || 1280) : 1280;
      const docH = typeof document !== 'undefined' ? (document.documentElement.scrollHeight || 900) : 900;
      this.feetX = pwClamp(this.feetX, 40, docW - 40);
      const plats = this._platforms().filter((q) => (
        this.feetX > q.x - 12 && this.feetX < q.x + q.w + 12
        && q.y > (this._fallFromY == null ? -1e9 : this._fallFromY + 6)
      ));
      plats.sort((a, b) => a.y - b.y);
      const ground = plats.find((q) => prevY <= q.y + 2 && this.feetY >= q.y);
      if (ground) {
        const dropH = Math.max(0, ground.y - (this._fallFromY || ground.y));
        this.feetY = ground.y;
        this.anchorPlatform = ground;
        this.groundY = ground.y;
        this._vx = 0;
        this._vy = 0;
        this.mode = 'platform';
        this._landLockUntil = now + 280;
        this.pet.triggerLand(dropH > 220 ? 85 : 58);
        this.pet.setExpression(dropH > 260 ? 'dizzy' : 'happy');
        this._legDone();
      } else if (this.feetY > docH + 240) {
        const all = this._platforms().sort((a, b) => b.y - a.y);
        if (all.length) {
          const bot = all[0];
          const pad = pwInsetOf(bot.w, 50);
          this.anchorPlatform = bot;
          this.feetX = pwClamp(this.feetX, bot.x + pad, bot.x + bot.w - pad);
          this.feetY = bot.y;
          this.groundY = bot.y;
          this._vx = 0;
          this._vy = 0;
          this.mode = 'platform';
          this._route = null;
          this._legDone();
        }
      }
    } else if (this._state === 'climb') {
      this._t += dt;
      const kk = Math.min(1, this._t / Math.max(1, this._dur));
      const prevY = this.feetY;
      this.feetY = this._fromY + (this._toY - this._fromY) * kk;
      const stride = (this.pet && this.pet.metrics && this.pet.metrics.stride) || 36;
      this._gait += Math.abs(this.feetY - prevY) / (stride * 0.92);
      this.feetX = this._toX + Math.sin(this._gait * Math.PI * 2) * 1.3;
      if (kk >= 1) {
        const dest = this._freshPlat(this._climbPlat) || this._climbPlat;
        this.anchorPlatform = dest;
        this.feetY = dest ? dest.y : this.feetY;
        this.groundY = this.feetY;
        this.mode = 'platform';
        this._climbPlat = null;
        this._climbPhase = null;
        this._climbDir = 0;
        this._landLockUntil = now + 200;
        this.pet.triggerLand(35);
        this.pet.setExpression('content');
        if (dest) {
          const pad = pwInsetOf(dest.w, 44);
          const destX = this._route ? this._route.destX : dest.x + dest.w / 2;
          this._walkLeg(pwClamp(destX, dest.x + pad, dest.x + dest.w - pad));
        } else {
          this._legDone();
        }
      }
    } else if (this._state === 'drag' && this._drag) {
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      const d = this._drag;
      d.x = Math.max(sx + 86, Math.min(sx + window.innerWidth - 86, d.x));
      d.y = Math.max(sy + 110, Math.min(sy + window.innerHeight - 30, d.y));
      this._vx = (d.x - this.feetX) * 0.32;
      this._vy = (d.y + 46 - this.feetY) * 0.32;
      this.feetX += this._vx * dt;
      this.feetY += this._vy * dt;
      d.moved = Math.max(d.moved, Math.hypot(d.x - d.sx, d.y - d.sy));
      this.facing = this._vx >= 0 ? 1 : -1;
    }

    // Modal z-index / opacity yield synced cleanly via PagePerception
    if (this.perception && this.perception.modalState) {
      const ms = this.perception.modalState;
      const z = ms.active ? Math.max(1, (ms.minZIndex ?? 1000) - 1) : 998;
      this.pet.setLayer(z, ms.active ? 0.28 : 1);
    }

    this._syncActor();
  }

  start() {
    this._settleInitial();
    if (typeof window === 'undefined' || !this._abort) return this;
    const signal = this._abort.signal;

    let lastSy = window.scrollY || 0;
    window.addEventListener('scroll', () => {
      const sy = window.scrollY || 0;
      const dy = sy - lastSy;
      lastSy = sy;
      if (Math.abs(dy) > 36 && !this._reducedMotion && this._state !== 'drag' && this._state !== 'climb') {
        this.pet.setStartle(520, dy > 0 ? 1 : -1);
      }
    }, { passive: true, signal });

    window.addEventListener('pointermove', (e) => {
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      if (this._drag) {
        this._drag.x = e.clientX + sx;
        this._drag.y = e.clientY + sy;
        return;
      }
      if (!this._reducedMotion && this.pet.hitTest(e.clientX, e.clientY)) {
        const now = performance.now();
        if (now - this._hoverPetLastAt > 900) {
          this._hoverPetLastAt = now;
          this.pet.triggerInteract('pet');
          if (this.onUserInteract) this.onUserInteract({ phase: 'tick', type: 'pet' });
        }
      }
    }, { passive: true, signal });

    document.addEventListener('pointerdown', (e) => {
      if (this._reducedMotion || !this.pet.hitTest(e.clientX, e.clientY)) return;
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      this.cancelTravel();
      this._state = 'drag';
      this.mode = 'drag';
      this.anchorPlatform = null;
      this._drag = { x: e.clientX + sx, y: e.clientY + sy, moved: 0, sx: e.clientX + sx, sy: e.clientY + sy };
      this.pet.setPose('drag').setExpression('surprised').setFlash(500, 0.3);
      if (this.onUserInteract) this.onUserInteract({ phase: 'start', type: 'drag' });
      this._notifyState();
    }, { signal });

    document.addEventListener('pointerup', () => {
      if (!this._drag) return;
      const d = this._drag;
      this._drag = null;
      if (d.moved < 8) {
        const now = performance.now();
        this._pokeTimes = this._pokeTimes.filter((t) => now - t < 4200);
        this._pokeTimes.push(now);
        const multi = this._pokeTimes.length >= 3;
        if (multi) this._pokeTimes = [];
        this.mode = this.anchorPlatform ? 'platform' : 'ground';
        this._state = 'idle';
        this.pet.triggerInteract('poke');
        if (this.onUserInteract) this.onUserInteract({ phase: 'end', type: 'click', annoyed: multi });
      } else {
        this._enterFall(this._vx * 0.6, 1);
        if (this.onUserInteract) this.onUserInteract({ phase: 'end', type: 'drag' });
      }
    }, { signal });

    if (typeof requestAnimationFrame === 'function') {
      this._lastNow = performance.now();
      const tick = (now) => {
        if (this._destroyed) return;
        this._raf = requestAnimationFrame(tick);
        const dtSec = Math.min(0.05, Math.max(0.001, (now - this._lastNow) / 1000));
        this._lastNow = now;
        this._stepPhysics(dtSec, now);
      };
      this._raf = requestAnimationFrame(tick);
    }
    return this;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this._abort) this._abort.abort();
  }
}
