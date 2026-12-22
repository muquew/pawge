import type {
  CompositeLease,
  CompositeStyle,
  DomEffectsPolicy,
  DomFxSession,
  DomSandboxController,
  EntityId,
  FxSessionDenial,
  GlyphLease,
  LeaseGeometryView,
  Rect2D,
  RegionClip,
  RegionLease,
  RollbackReason,
  SlotDomSandbox,
} from '@pawge/contracts';

/**
 * DOM 沙箱替身（实施计划 G6）：不碰任何真实 DOM，但完整实现租约互斥、效果会话与打扰配额（蓝图 5.4），
 * 并记录全部回滚调用，供 core 与 kit-skills 在 dom-sandbox 落地前做行为测试。
 */
export interface FakeLeaseRecord {
  lease: FakeLease;
  readonly slotId: string;
  readonly kind: 'composite' | 'glyph' | 'region';
  readonly styles: CompositeStyle[];
  /** 代理体（字块 / 整块）每次绘制或移动时的位姿（视口坐标中心） */
  readonly proxyPoses: Array<{ readonly x: number; readonly y: number; readonly rotationRad: number; readonly scale: number }>;
  revokedWith: RollbackReason | null;
}

export interface FakeDomSandboxOptions {
  /** 每个实体的几何（用于 GlyphLease / RegionLease 的 originRect） */
  readonly rectOf?: ((id: EntityId) => Rect2D | null) | undefined;
  /** 不可签发租约的实体（模拟禁碰名单） */
  readonly forbidden?: ReadonlySet<EntityId> | undefined;
  readonly now?: (() => number) | undefined;
}

const SESSION_LEASE_LIMIT = 4;
const AUTO_WINDOW_MS = 60_000;
const AUTO_PER_WINDOW = 4;

export class FakeDomSandbox implements DomSandboxController {
  policy: DomEffectsPolicy = 'full';
  readonly leases: FakeLeaseRecord[] = [];
  readonly rollbacks: Array<{ readonly scope: 'slot' | 'all' | 'point'; readonly slotId?: string | undefined; readonly reason: RollbackReason }> = [];
  readonly restricted: Map<string, RollbackReason> = new Map();
  readonly autoSessionStarts: number[] = [];

  openSessionSlot: string | null = null;
  disposed = false;
  readonly #opts: FakeDomSandboxOptions;
  #seq = 0;

  constructor(opts: FakeDomSandboxOptions = {}) {
    this.#opts = opts;
  }

  get activeLeaseCount(): number {
    return this.leases.filter((l) => l.lease.active).length;
  }

  readonly geometry: LeaseGeometryView = {
    isFrozen: (id) => this.leases.some((l) => l.lease.active && l.lease.targetId === id && l.kind === 'composite'),
    effectOffset: () => null,
  };

  #now(): number {
    return this.#opts.now?.() ?? Date.now();
  }

  #revoke(filter: (l: FakeLeaseRecord) => boolean, reason: RollbackReason): void {
    for (const rec of this.leases) {
      if (rec.lease.active && filter(rec)) rec.lease.revoke(reason);
    }
  }

  createSlotView(slotId: string): SlotDomSandbox {
    const policyOf = (): DomEffectsPolicy => this.policy;
    const open: SlotDomSandbox['openSession'] = (opts) => {
      const denial = this.#denial(slotId, opts.origin);
      if (denial) return { ok: false, reason: denial.reason, retryAfterMs: denial.retryAfterMs };
      this.openSessionSlot = slotId;
      if (opts.origin === 'auto') this.autoSessionStarts.push(this.#now());
      const session = this.#session(slotId, opts.origin);
      if (opts.signal.aborted) session.close();
      else opts.signal.addEventListener('abort', () => session.close(), { once: true });
      return { ok: true, session };
    };
    return {
      get policy() {
        return policyOf();
      },
      openSession: open,
      sessionAvailable: (origin) => this.#denial(slotId, origin) === null,
      rollbackMine: (reason = 'skill-aborted') => this.rollbackSlot(slotId, reason),
    };
  }

  #denial(slotId: string, origin: 'auto' | 'user'): { reason: FxSessionDenial; retryAfterMs: number | null } | null {
    if (this.policy === 'off' || this.policy === 'overlay-only') return { reason: 'policy', retryAfterMs: null };
    if (this.restricted.has(slotId)) return { reason: 'safety', retryAfterMs: null };
    if (this.openSessionSlot !== null) return { reason: 'busy', retryAfterMs: 500 };
    if (origin === 'auto') {
      const now = this.#now();
      const recent = this.autoSessionStarts.filter((t) => now - t < AUTO_WINDOW_MS);
      if (recent.length >= AUTO_PER_WINDOW) {
        const oldest = Math.min(...recent);
        return { reason: 'quota', retryAfterMs: AUTO_WINDOW_MS - (now - oldest) };
      }
    }
    return null;
  }

  #session(slotId: string, origin: 'auto' | 'user'): DomFxSession {
    const mine: FakeLeaseRecord[] = [];
    let closed = false;
    const canLease = (targetId: EntityId, kind: 'composite' | 'clip' | 'glyph' | 'region'): boolean => {
      if (closed || mine.filter((l) => l.lease.active).length >= SESSION_LEASE_LIMIT) return false;
      if (this.#opts.forbidden?.has(targetId) === true) return false;
      if (this.policy === 'composite-only' && (kind === 'glyph' || kind === 'region')) return false;
      return !this.leases.some((l) => l.lease.active && l.lease.targetId === targetId);
    };
    const add = (kind: FakeLeaseRecord['kind'], targetId: EntityId): FakeLeaseRecord => {
      const partial: Omit<FakeLeaseRecord, 'lease'> & { lease?: FakeLease } = { slotId, kind, styles: [], proxyPoses: [], revokedWith: null };
      const rec = partial as FakeLeaseRecord;
      rec.lease = new FakeLease(`lease-${String(++this.#seq)}`, targetId, kind, rec, this.#opts.rectOf?.(targetId) ?? null);
      this.leases.push(rec);
      mine.push(rec);
      return rec;
    };
    const close = (): void => {
      if (closed) return;
      closed = true;
      for (const rec of mine) if (rec.lease.active) rec.lease.revoke('completed');
      if (this.openSessionSlot === slotId) this.openSessionSlot = null;
    };
    return {
      origin,
      canLease,
      composite: (targetId): CompositeLease | null => (canLease(targetId, 'composite') ? add('composite', targetId).lease : null),
      liftGlyph: (targetId): GlyphLease | null => (canLease(targetId, 'glyph') ? add('glyph', targetId).lease : null),
      liftRegion: (targetId): RegionLease | null => (canLease(targetId, 'region') ? add('region', targetId).lease : null),
      close,
    };
  }

  setPolicy(policy: DomEffectsPolicy): void {
    this.policy = policy;
    if (policy === 'off' || policy === 'overlay-only') this.#revoke(() => true, 'policy-change');
    if (policy === 'composite-only') this.#revoke((l) => l.kind !== 'composite', 'policy-change');
  }

  preemptAtPoint(x: number, y: number): boolean {
    const hit = this.leases.filter((l) => {
      if (!l.lease.active) return false;
      const r = this.#opts.rectOf?.(l.lease.targetId);
      return r != null && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
    });
    for (const rec of hit) rec.lease.revoke('user-preempt');
    if (hit.length > 0) this.rollbacks.push({ scope: 'point', reason: 'user-preempt' });
    return hit.length > 0;
  }

  rollbackSlot(slotId: string, reason: RollbackReason = 'skill-aborted'): void {
    this.rollbacks.push({ scope: 'slot', slotId, reason });
    this.#revoke((l) => l.slotId === slotId, reason);
    if (this.openSessionSlot === slotId) this.openSessionSlot = null;
  }

  restrictSlot(slotId: string, restricted: boolean, reason: RollbackReason): void {
    if (restricted) {
      this.restricted.set(slotId, reason);
      this.rollbackSlot(slotId, reason);
    } else {
      this.restricted.delete(slotId);
    }
  }

  rollbackAll(reason: RollbackReason = 'unmount'): void {
    this.rollbacks.push({ scope: 'all', reason });
    this.#revoke(() => true, reason);
    this.openSessionSlot = null;
  }

  dispose(): void {
    this.rollbackAll('unmount');
    this.disposed = true;
  }
}

export class FakeLease implements CompositeLease, GlyphLease, RegionLease {
  readonly id: string;
  readonly targetId: EntityId;
  readonly tier: 'composite' | 'proxy';
  readonly strategy = 'paint' as const;
  readonly char = 'A';
  readonly typography = { font: '16px sans-serif', color: '#111111', fontSizePx: 16, letterSpacing: 'normal' };
  #active = true;
  readonly #listeners = new Set<(reason: RollbackReason) => void>();
  readonly #rec: FakeLeaseRecord;
  readonly #rect: Rect2D | null;

  constructor(id: string, targetId: EntityId, kind: FakeLeaseRecord['kind'], rec: FakeLeaseRecord, rect: Rect2D | null) {
    this.id = id;
    this.targetId = targetId;
    this.tier = kind === 'composite' ? 'composite' : 'proxy';
    this.#rec = rec;
    this.#rect = rect;
  }

  get active(): boolean {
    return this.#active;
  }

  revoke(reason: RollbackReason): void {
    if (!this.#active) return;
    this.#active = false;
    this.#rec.revokedWith = reason;
    for (const cb of [...this.#listeners]) cb(reason);
    this.#listeners.clear();
  }

  release(): void {
    this.revoke('completed');
  }

  onRevoked(cb: (reason: RollbackReason) => void): () => void {
    if (!this.#active) {
      cb(this.#rec.revokedWith ?? 'completed');
      return () => undefined;
    }
    this.#listeners.add(cb);
    return () => this.#listeners.delete(cb);
  }

  set(style: CompositeStyle): void {
    if (this.#active) this.#rec.styles.push(style);
  }

  play(keyframes: ReadonlyArray<CompositeStyle>): Promise<void> {
    if (this.#active) this.#rec.styles.push(...keyframes);
    return Promise.resolve();
  }

  getCurrentOriginRect(): Rect2D | null {
    return this.#active ? this.#rect : null;
  }

  drawProxy(ctx: CanvasRenderingContext2D, cx: number, cy: number, rotationRad = 0, scale = 1): void {
    if (!this.#active) return;
    this.#rec.proxyPoses.push({ x: cx, y: cy, rotationRad, scale });
    ctx.fillText(this.char, cx, cy);
  }

  moveProxy(cx: number, cy: number, rotationRad: number, scale: number, ctx?: CanvasRenderingContext2D, clip?: RegionClip): void {
    if (!this.#active) return;
    this.#rec.proxyPoses.push({ x: cx, y: cy, rotationRad, scale });
    if (ctx && this.#rect) {
      ctx.save();
      if (clip) {
        ctx.beginPath();
        ctx.arc(clip.x, clip.y, Math.max(0, clip.r), 0, Math.PI * 2);
        ctx.clip();
      }
      ctx.translate(cx, cy);
      ctx.rotate(rotationRad);
      ctx.scale(scale, scale);
      ctx.fillRect(-this.#rect.width / 2, -this.#rect.height / 2, this.#rect.width, this.#rect.height);
      ctx.restore();
    }
  }
}
