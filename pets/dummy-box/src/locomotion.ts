import type { EntityId, LocomotionAdapter, LocomotionSnapshot, PageSnapshot, PetPeerInfo, PetWorld, Rect2D } from '@pawge/contracts';

/**
 * 灰盒运动：120Hz 固定子步 + 线性插值（与 kit-motion 相同的帧率无关原则，蓝图 8.3），
 * 但只做最小能力：重力落台、步行奔跑、跳跃、拖拽抛掷、侧壁反弹、直上直下攀爬与离屏回归。
 * 不做 A*；导航按“走到平台侧边 → 直线爬上去 → 站上台面”执行。
 */

/** 拖拽跟手：每个 120Hz 子步向指针收敛的比例 */
const DRAG_FOLLOW = 0.7;
const FIXED_DT = 1 / 120;
const G = 1800;
const WALK = 95;
const RUN = 220;
const CLIMB = 80;
const AIR_DRAG = 0.015;
const WALL_BOUNCE = 0.42;
const FLOOR_BOUNCE = 0.25;
const OFFSCREEN_RETURN_SEC = 2.5;
const MAX_THROW = 2400;

type Platform = PageSnapshot['platforms'][number];

interface PhysState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: -1 | 1;
  gait: number;
  stance: LocomotionSnapshot['stance'];
  anchor: EntityId | null;
  squash: number;
  squashV: number;
}

type Goal =
  | { readonly kind: 'point'; readonly x: number; readonly speed: number }
  | { readonly kind: 'platform'; readonly id: EntityId; readonly speed: number; readonly anchorRatio: number }
  | null;

export interface BoxLocomotionOptions {
  readonly heightPx: number;
}

export class BoxLocomotion implements LocomotionAdapter {
  readonly #heightPx: number;
  #cur: PhysState = { x: 0, y: 0, vx: 0, vy: 0, facing: 1, gait: 0, stance: 'airborne', anchor: null, squash: 1, squashV: 0 };
  #prev: PhysState = { ...this.#cur };
  #acc = 0;
  #goal: Goal = null;
  #climb: { readonly id: EntityId; readonly x: number; readonly side: -1 | 1 } | null = null;
  #peek: EntityId | null = null;
  #offscreen = 0;
  #scale = 1;
  #snap: PageSnapshot | null = null;
  #pendingHop: { vy: number; vx: number } | null = null;
  #dragTarget: { x: number; y: number } | null = null;
  #lastOut: LocomotionSnapshot | null = null;

  constructor(opts: BoxLocomotionOptions) {
    this.#heightPx = opts.heightPx;
  }

  #h(): number {
    return this.#heightPx * this.#scale;
  }

  spawn(snapshot: PageSnapshot, _peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): void {
    this.#snap = snapshot;
    this.#scale = viewport.scale;
    const ground = this.#groundPlatform(snapshot);
    const y = ground?.rect.y ?? viewport.height;
    const half = this.#h() * 0.4;
    const visible = viewport.visible;
    let x = visible.x + visible.width / 2;
    for (let tries = 0; tries < 40; tries++) {
      const cand = visible.x + half + Math.random() * Math.max(1, visible.width - half * 2);
      const body: Rect2D = { x: cand - half, y: y - this.#h(), width: half * 2, height: this.#h() };
      if (!snapshot.avoidZones.some((z) => overlaps(body, z.rect))) {
        x = cand;
        break;
      }
    }
    this.#cur = { x, y, vx: 0, vy: 0, facing: Math.random() < 0.5 ? -1 : 1, gait: 0, stance: 'grounded', anchor: ground?.id ?? null, squash: 1, squashV: 0 };
    this.#prev = { ...this.#cur };
    this.#acc = 0;
    this.#goal = null;
    this.#climb = null;
    this.#offscreen = 0;
  }

  getState(): LocomotionSnapshot {
    return this.#lastOut ?? this.#output(1);
  }

  moveToPoint(x: number, opts?: { readonly speed?: 'walk' | 'run' | undefined }): boolean {
    if (this.#cur.stance === 'dragged') return false;
    this.#goal = { kind: 'point', x, speed: opts?.speed === 'run' ? RUN : WALK };
    return true;
  }

  navigateToPlatform(
    platformId: EntityId,
    opts?: { readonly preferClimb?: boolean | undefined; readonly anchorRatio?: number | undefined; readonly speed?: 'walk' | 'run' | undefined; readonly viaOffscreen?: boolean | undefined },
  ): boolean {
    const p = this.#snap?.platforms.find((q) => q.id === platformId);
    if (!p || p.perch === 'never' || this.#cur.stance === 'dragged') return false;
    const dist = Math.abs(p.rect.x + p.rect.width / 2 - this.#cur.x);
    const run = opts?.speed === 'run' || dist > 400;
    this.#goal = { kind: 'platform', id: platformId, speed: run ? RUN : WALK, anchorRatio: opts?.anchorRatio ?? 0.5 };
    return true;
  }

  enterPeek(occluderId: EntityId): boolean {
    if (!this.#snap?.occluders.some((o) => o.id === occluderId)) return false;
    this.#peek = occluderId;
    return true;
  }

  exitPeek(): void {
    this.#peek = null;
  }

  hop(impulseVy?: number, vx?: number): void {
    this.#pendingHop = { vy: impulseVy ?? -560 * Math.sqrt(this.#scale), vx: vx ?? this.#cur.vx };
  }

  beginDrag(x: number, y: number): void {
    this.#goal = null;
    this.#climb = null;
    this.#cur.stance = 'dragged';
    this.#cur.anchor = null;
    this.#dragTarget = { x, y: y + this.#h() * 0.5 };
  }

  moveDrag(x: number, y: number): void {
    if (this.#cur.stance !== 'dragged') return;
    this.#dragTarget = { x, y: y + this.#h() * 0.5 };
  }

  releaseDrag(vx: number, vy: number): void {
    if (this.#cur.stance !== 'dragged') return;
    this.#dragTarget = null;
    this.#cur.stance = 'airborne';
    this.#cur.vx = clamp(vx, -MAX_THROW, MAX_THROW);
    this.#cur.vy = clamp(vy, -MAX_THROW, MAX_THROW);
  }

  abortTransit(): void {
    this.#goal = null;
    if (this.#cur.stance === 'climbing') this.#cur.stance = 'airborne';
    this.#climb = null;
  }

  step(dt: number, snapshot: PageSnapshot, _peers: ReadonlyArray<PetPeerInfo>, viewport: PetWorld['viewport']): LocomotionSnapshot {
    this.#snap = snapshot;
    this.#scale = viewport.scale;
    this.#acc += dt;
    while (this.#acc >= FIXED_DT - 1e-9) {
      this.#prev = { ...this.#cur };
      this.#substep(snapshot, viewport);
      this.#acc -= FIXED_DT;
    }
    // 拖拽是直接操控：输出最新子步结果，不做插值，避免跟手延迟一个子步
    const alpha = this.#cur.stance === 'dragged' ? 1 : clamp(this.#acc / FIXED_DT, 0, 1);
    this.#lastOut = this.#output(alpha);
    return this.#lastOut;
  }

  #substep(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const scale = this.#scale;
    if (this.#pendingHop) {
      if (s.stance === 'grounded') {
        s.stance = 'airborne';
        s.anchor = null;
        s.vy = this.#pendingHop.vy;
        s.vx = this.#pendingHop.vx;
      }
      this.#pendingHop = null;
    }

    if (s.stance === 'dragged') {
      const t = this.#dragTarget;
      if (t) {
        const nx = s.x + (t.x - s.x) * DRAG_FOLLOW;
        const ny = s.y + (t.y - s.y) * DRAG_FOLLOW;
        s.vx = (nx - s.x) / FIXED_DT;
        s.vy = (ny - s.y) / FIXED_DT;
        s.x = nx;
        s.y = ny;
      }
    } else if (s.stance === 'climbing' && this.#climb) {
      const target = snap.platforms.find((p) => p.id === this.#climb?.id);
      if (!target) {
        s.stance = 'airborne';
        this.#climb = null;
      } else {
        s.x = this.#climb.x;
        s.vx = 0;
        s.vy = -CLIMB * scale;
        s.y += s.vy * FIXED_DT;
        s.gait = (s.gait + (CLIMB * scale * FIXED_DT) / (this.#h() * 0.6)) % 1;
        if (s.y <= target.rect.y) {
          s.y = target.rect.y;
          s.x = this.#climb.side < 0 ? target.rect.x + 8 : target.rect.x + target.rect.width - 8;
          // 从侧边翻进来是直接挪的，横向不插值：不然这一帧报的位置在台面外面，照着它“停在这儿”就会走出边掉下去
          this.#prev.x = s.x;
          s.vy = 0;
          s.stance = 'grounded';
          s.anchor = target.id;
          this.#climb = null;
        }
      }
    } else if (s.stance === 'grounded') {
      this.#walk(snap, vp);
    } else {
      this.#fly(snap, vp);
    }

    // 侧壁：只约束视口内的身体，已在视口外的交给离屏回归
    if (s.stance !== 'dragged') {
      const half = this.#h() * 0.375;
      if (s.x - half < 0 && s.x > -half && s.vx < 0) {
        s.x = half;
        s.vx = -s.vx * WALL_BOUNCE;
      } else if (s.x + half > vp.width && s.x < vp.width + half && s.vx > 0) {
        s.x = vp.width - half;
        s.vx = -s.vx * WALL_BOUNCE;
      }
    }

    // 落地挤压的弹簧（临界阻尼，蓝图 8.3 squashStiffness 180）
    const k = 180;
    const c = 2 * Math.sqrt(k);
    s.squashV += (-(s.squash - 1) * k - s.squashV * c) * FIXED_DT;
    s.squash += s.squashV * FIXED_DT;

    // 离屏看门狗（2.5s 后从最近边缘回归）
    const visible = vp.visible;
    const out = s.x < visible.x || s.x > visible.x + visible.width || s.y - this.#h() > visible.y + visible.height || s.y < visible.y;
    if (out && s.stance !== 'dragged') {
      this.#offscreen += FIXED_DT;
      if (this.#offscreen >= OFFSCREEN_RETURN_SEC) {
        const half = this.#h() * 0.4;
        s.x = clamp(s.x, visible.x + half, visible.x + visible.width - half);
        s.y = visible.y + this.#h();
        s.vx = 0;
        s.vy = 0;
        s.stance = 'airborne';
        s.anchor = null;
        this.#goal = null;
        this.#offscreen = 0;
      }
    } else {
      this.#offscreen = 0;
    }
  }

  #walk(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const anchor = snap.platforms.find((p) => p.id === s.anchor) ?? null;
    if (anchor) s.y = anchor.rect.y;
    let targetX: number | null = null;
    let speed = WALK;
    const goal = this.#goal;
    if (goal?.kind === 'point') {
      // 贴着窗口边的点：身子到得了的最近处就算到了，不对着墙一直走
      const half = this.#h() * 0.375;
      targetX = clamp(goal.x, half, vp.width - half);
      speed = goal.speed;
    } else if (goal?.kind === 'platform') {
      const target = snap.platforms.find((p) => p.id === goal.id);
      speed = goal.speed;
      if (!target) this.#goal = null;
      else if (s.anchor === target.id) {
        targetX = target.rect.x + target.rect.width * goal.anchorRatio;
      } else if (target.rect.y < s.y - 1) {
        // 目标更高：走到最近的可攀侧边，直线爬上去
        const left = target.rect.x - 2;
        const right = target.rect.x + target.rect.width + 2;
        const canL = target.climbLeft;
        const canR = target.climbRight;
        if (!canL && !canR) {
          this.#goal = null;
        } else {
          const side: -1 | 1 = canL && (!canR || Math.abs(s.x - left) <= Math.abs(s.x - right)) ? -1 : 1;
          const edgeX = side < 0 ? left : right;
          if (Math.abs(s.x - edgeX) < 2) {
            s.stance = 'climbing';
            s.anchor = null;
            this.#climb = { id: target.id, x: edgeX, side };
            return;
          }
          targetX = edgeX;
        }
      } else {
        // 目标在下方或同高：朝目标中心走，走出当前平台即自然下落
        targetX = target.rect.x + target.rect.width * goal.anchorRatio;
      }
    }

    const scale = this.#scale;
    if (targetX === null) {
      s.vx = 0;
    } else {
      const d = targetX - s.x;
      const step = speed * scale * FIXED_DT;
      if (Math.abs(d) <= step) {
        s.x = targetX;
        s.vx = 0;
        if (goal?.kind === 'point' || (goal?.kind === 'platform' && s.anchor === goal.id)) this.#goal = null;
      } else {
        s.vx = Math.sign(d) * speed * scale;
        s.facing = d < 0 ? -1 : 1;
        s.x += s.vx * FIXED_DT;
        s.gait = (s.gait + step / (this.#h() * 0.6)) % 1;
      }
    }
    // 走出平台边缘：开始下落
    const onSurface = anchor ? anchor.walkableSegments.some(([a, b]) => s.x >= a && s.x <= b) : s.y >= vp.height && !nearestSpot(snap, vp, s.x, 0);
    if (!onSurface) {
      s.stance = 'airborne';
      s.anchor = null;
      s.vy = 0;
    }
  }

  #fly(snap: PageSnapshot, vp: PetWorld['viewport']): void {
    const s = this.#cur;
    const prevY = s.y;
    s.vy += G * this.#scale * FIXED_DT;
    s.vx *= 1 - AIR_DRAG;
    s.x += s.vx * FIXED_DT;
    s.y += s.vy * FIXED_DT;
    if (s.vy <= 0) return;
    let best: Platform | null = null;
    for (const p of snap.platforms) {
      const top = p.rect.y;
      if (top < prevY - 0.001 || top > s.y) continue;
      if (!p.walkableSegments.some(([a, b]) => s.x >= a && s.x <= b)) continue;
      if (p.perch === 'never') continue;
      if (!best || top < best.rect.y) best = p;
    }
    if (best) {
      const impact = s.vy;
      s.y = best.rect.y;
      if (impact > 650) {
        s.vy = -impact * FLOOR_BOUNCE;
      } else {
        s.vy = 0;
        s.vx = 0;
        s.stance = 'grounded';
        s.anchor = best.id;
      }
      s.squashV -= Math.min(6, impact / 150);
    } else if (s.y > vp.height + this.#h() * 4 && s.x >= 0 && s.x <= vp.width) {
      // 脚下没有接得住的（底边正好断在这儿）：挪到最近一处站得住的；画面里哪儿都站不了就停在底边。原样放回去会一直掉、一直弹
      const spot = nearestSpot(snap, vp, s.x, this.#h() * 0.4);
      s.x = spot?.x ?? s.x;
      s.y = spot?.y ?? vp.height;
      s.vx = 0;
      s.vy = 0;
      s.stance = 'grounded';
      s.anchor = spot?.id ?? null;
    }
  }

  #groundPlatform(snap: PageSnapshot): Platform | null {
    let best: Platform | null = null;
    for (const p of snap.platforms) if (!best || p.rect.y > best.rect.y) best = p;
    return best;
  }

  #output(alpha: number): LocomotionSnapshot {
    const a = this.#prev;
    const b = this.#cur;
    const lerp = (u: number, v: number): number => u + (v - u) * alpha;
    const anchorPlat = this.#snap?.platforms.find((p) => p.id === b.anchor) ?? null;
    const offset = anchorPlat?.effectOffset ?? null;
    const y = lerp(a.y, b.y) + (offset?.dy ?? 0);
    const ground = this.#groundBelow(b.x, b.y);
    const squash = clamp(b.squash, 0.6, 1.4);
    return {
      x: lerp(a.x, b.x) + (offset?.dx ?? 0),
      y,
      vx: b.vx,
      vy: b.vy,
      facing: b.facing,
      gaitPhase: b.gait,
      stance: b.stance,
      groundDistancePx: ground === null ? 0 : Math.max(0, ground - b.y),
      anchorPlatformId: b.anchor,
      scrollParentId: anchorPlat?.scrollParentId ?? null,
      peekOccluderId: this.#peek,
      inTransit: this.#goal !== null || b.stance === 'climbing',
      offscreenDurationSec: this.#offscreen,
      squashStretch: { sx: 1 / Math.sqrt(squash), sy: squash, tiltRad: b.stance === 'dragged' ? clamp(b.vx * 0.00045, -0.66, 0.66) : 0 },
    };
  }

  #groundBelow(x: number, y: number): number | null {
    let best: number | null = null;
    for (const p of this.#snap?.platforms ?? []) {
      if (p.rect.y < y - 0.5) continue;
      if (!p.walkableSegments.some(([a, b]) => x >= a && x <= b)) continue;
      if (best === null || p.rect.y < best) best = p.rect.y;
    }
    return best;
  }
}

/** 画面里离 x 最近、站得住的一处；一样近的取低的 */
function nearestSpot(snap: PageSnapshot, vp: PetWorld['viewport'], x: number, half: number): { readonly id: EntityId; readonly x: number; readonly y: number } | null {
  let best: { readonly id: EntityId; readonly x: number; readonly y: number } | null = null;
  for (const p of snap.platforms) {
    if (p.perch === 'never' || p.rect.y < 0 || p.rect.y > vp.height) continue;
    for (const [a, b] of p.walkableSegments) {
      const at = clamp(x, Math.min(a + half, (a + b) / 2), Math.max(b - half, (a + b) / 2));
      if (at < 0 || at > vp.width) continue;
      const d = Math.abs(at - x) - (best ? Math.abs(best.x - x) : Infinity);
      if (d < 0 || (d === 0 && p.rect.y > (best?.y ?? 0))) best = { id: p.id, x: at, y: p.rect.y };
    }
  }
  return best;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function overlaps(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
