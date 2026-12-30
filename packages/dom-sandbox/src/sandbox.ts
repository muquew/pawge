/**
 * 根控制器与槽位门面（蓝图 5.4）：全页唯一能看到所有槽位租约的地方，因此互斥、效果会话与打扰配额都在这里统一执行；
 * 冲突检测、用户抢占与零残留回滚见 5.5。
 */
import type {
  CompositeLease,
  DiagnosticEntry,
  DomEffectsPolicy,
  DomFxSession,
  DomSandboxController,
  ElementResolver,
  EntityId,
  FxSessionDenial,
  GlyphLease,
  LeaseGeometryView,
  RegionLease,
  RollbackReason,
  SlotDomSandbox,
} from '@pawge/contracts';
import { CompositeLeaseImpl, compositeEligible, hostHasClip } from './composite.js';
import {
  ANIMATION_ID_PREFIX,
  AUTO_SESSIONS_PER_WINDOW,
  AUTO_SESSION_WINDOW_MS,
  BUSY_RETRY_MS,
  DEFAULT_LEASE_MS,
  MAX_LEASE_MS,
  MAX_SESSION_MS,
  SESSION_LEASE_LIMIT,
} from './constants.js';
import { composedContains, isForbiddenTarget } from './forbidden.js';
import { GlyphLeaseImpl, solidBackdropOf } from './glyph.js';
import { locateGlyph, textLineRects, typographyAllowsLift } from './glyph-read.js';
import { HiddenGlyphStyles, highlightSupported } from './highlight.js';
import type { LeaseBase, LeaseHost } from './lease-base.js';
import { readableRegion, RegionLeaseImpl, regionStrategyOf } from './region.js';
import { supportsCompositeAdd } from './waapi.js';

export interface DomSandboxOptions {
  readonly resolver: ElementResolver;
  /** 舞台 Shadow 中的代理层（.pawge-sandbox-proxies） */
  readonly proxyHost: HTMLElement;
  readonly now?: (() => number) | undefined;
  /** 复原自检（蓝图 5.5 第 8 条）：调试与测试模式下每次释放后断言零残留，发现残留记入诊断 */
  readonly selfCheck?: boolean | undefined;
  readonly onDiagnostic?: ((entry: DiagnosticEntry) => void) | undefined;
  /** 为 false 时即使环境支持也不用 Custom Highlight，改走纯色遮罩回退（Studio 降级演示与测试用） */
  readonly highlightApi?: boolean | undefined;
  /** 为 false 时即使环境支持也当作没有 WAAPI `composite: 'add'`（不签 T1 / T1.5 租约；降级演示与测试用） */
  readonly compositeAdd?: boolean | undefined;
}

type LeaseKindQuery = 'composite' | 'clip' | 'glyph' | 'region';

interface SessionState {
  readonly id: number;
  readonly slotId: string;
  readonly origin: 'auto' | 'user';
  readonly leases: Set<LeaseBase>;
  closed: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  detach: (() => void) | null;
}

const PREEMPT_EVENTS = ['pointerdown', 'keydown', 'focusin', 'wheel', 'selectionchange', 'copy'] as const;

function clampDuration(ms: number | undefined): number {
  const v = ms ?? DEFAULT_LEASE_MS;
  if (!Number.isFinite(v) || v <= 0) return DEFAULT_LEASE_MS;
  return Math.min(v, MAX_LEASE_MS);
}

function policyAllows(policy: DomEffectsPolicy, kind: LeaseKindQuery): boolean {
  if (policy === 'full') return true;
  if (policy === 'composite-only') return kind === 'composite' || kind === 'clip';
  return false;
}

export class DomSandbox implements DomSandboxController {
  readonly #resolver: ElementResolver;
  readonly #view: Window & typeof globalThis;
  readonly #compositeAdd: boolean;
  readonly #doc: Document;
  readonly #opts: DomSandboxOptions;
  readonly #now: () => number;
  readonly #leaseHost: LeaseHost;
  readonly #styles: HiddenGlyphStyles | null;
  #policy: DomEffectsPolicy = 'full';
  readonly #leases = new Set<LeaseBase>();
  readonly #byTarget = new Map<EntityId, LeaseBase>();
  readonly #sessions = new Set<SessionState>();
  #open: SessionState | null = null;
  readonly #autoStarts: number[] = [];
  readonly #restricted = new Map<string, RollbackReason>();
  /** 曾挂过隐字表的树作用域（自检用） */
  readonly #scopes = new Set<Document | ShadowRoot>();
  #raf: number | null = null;
  #seq = 0;
  #sessionSeq = 0;
  #disposed = false;
  readonly #cleanup: Array<() => void> = [];

  readonly geometry: LeaseGeometryView = {
    isFrozen: (id) => {
      const l = this.#byTarget.get(id);
      return l !== undefined && l.active && !l.intact && (l.kind === 'composite' || l.kind === 'region');
    },
    effectOffset: (id) => {
      const l = this.#byTarget.get(id);
      return l instanceof CompositeLeaseImpl ? l.effectOffset() : null;
    },
  };

  constructor(opts: DomSandboxOptions) {
    this.#opts = opts;
    this.#resolver = opts.resolver;
    this.#doc = opts.proxyHost.ownerDocument;
    const view = this.#doc.defaultView;
    if (!view) throw new Error('dom-sandbox: proxyHost 不在活动文档中');
    this.#view = view;
    this.#compositeAdd = opts.compositeAdd !== false && supportsCompositeAdd(view);
    this.#now = opts.now ?? (() => view.performance.now());
    this.#styles = opts.highlightApi !== false && highlightSupported(view) ? new HiddenGlyphStyles(view) : null;
    this.#leaseHost = {
      now: this.#now,
      view,
      proxyHost: opts.proxyHost,
      viewportArea: () => this.#viewportArea(),
      ended: (lease, reason) => this.#ended(lease, reason),
      fault: (detail) => opts.onDiagnostic?.({ level: 'fault', code: 'DOM_SANDBOX_COPY', detail }),
      wake: () => this.#wake(),
    };
    this.#listen();
  }

  #listen(): void {
    const view = this.#view;
    // 5.5 第 2 条：用户优先——捕获阶段同步让位，事件原样放行（passive、不阻止默认行为）
    const onPreempt = (e: Event): void => this.#onUserEvent(e);
    for (const type of PREEMPT_EVENTS) {
      view.addEventListener(type, onPreempt, { capture: true, passive: true });
      this.#cleanup.push(() => view.removeEventListener(type, onPreempt, { capture: true }));
    }
    // selectionchange 的目标是 document：再在 document 上直接监听一次（重复调用幂等）
    const doc = this.#doc;
    doc.addEventListener('selectionchange', onPreempt, { passive: true });
    this.#cleanup.push(() => doc.removeEventListener('selectionchange', onPreempt));
    // 5.5 第 6 条：pagehide 兜底全清（不阻止 bfcache）
    const onPageHide = (): void => this.rollbackAll('hidden');
    view.addEventListener('pagehide', onPageHide);
    this.#cleanup.push(() => view.removeEventListener('pagehide', onPageHide));
    // 5.5 第 5 条：减动效开启时即时释放
    if (typeof view.matchMedia === 'function') {
      const mq = view.matchMedia('(prefers-reduced-motion: reduce)');
      const onMotion = (): void => {
        if (mq.matches) this.rollbackAll('policy-change');
      };
      mq.addEventListener('change', onMotion);
      this.#cleanup.push(() => mq.removeEventListener('change', onMotion));
    }
  }

  get activeLeaseCount(): number {
    return this.#leases.size;
  }

  get policy(): DomEffectsPolicy {
    return this.#policy;
  }

  #viewportArea(): number {
    return Math.max(1, this.#view.innerWidth * this.#view.innerHeight);
  }

  // —— 帧循环：只在有租约时运行 ——

  #wake(): void {
    if (this.#raf !== null || this.#leases.size === 0 || this.#disposed) return;
    this.#raf = this.#view.requestAnimationFrame(() => {
      this.#raf = null;
      this.#tick();
    });
  }

  #tick(): void {
    // 选区兜底：个别引擎 selectionchange 派发迟或不经 window 捕获，逐帧再核一次选区是否触及租约。
    // 原物没碰的不核：访客先选了几个字、再要放大镜，不能一上来就收走
    this.#preemptBySelection((l) => !l.intact);
    for (const lease of [...this.#leases]) lease.frame();
    this.#wake();
  }

  // —— 会话与配额 ——

  #denial(slotId: string, origin: 'auto' | 'user'): { reason: FxSessionDenial; retryAfterMs: number | null } | null {
    if (this.#disposed || this.#policy === 'off' || this.#policy === 'overlay-only') return { reason: 'policy', retryAfterMs: null };
    if (this.#restricted.has(slotId)) return { reason: 'safety', retryAfterMs: null };
    if (this.#open !== null) return { reason: 'busy', retryAfterMs: BUSY_RETRY_MS };
    if (origin === 'auto') {
      const now = this.#now();
      while (this.#autoStarts.length > 0 && now - (this.#autoStarts[0] ?? 0) >= AUTO_SESSION_WINDOW_MS) this.#autoStarts.shift();
      if (this.#autoStarts.length >= AUTO_SESSIONS_PER_WINDOW) {
        const oldest = this.#autoStarts[0] ?? now;
        return { reason: 'quota', retryAfterMs: Math.max(0, AUTO_SESSION_WINDOW_MS - (now - oldest)) };
      }
    }
    return null;
  }

  createSlotView(slotId: string): SlotDomSandbox {
    const policyOf = (): DomEffectsPolicy => this.#policy;
    return {
      get policy() {
        return policyOf();
      },
      openSession: (opts) => {
        const denial = this.#denial(slotId, opts.origin);
        if (denial) return { ok: false, reason: denial.reason, retryAfterMs: denial.retryAfterMs };
        const state = this.#openSession(slotId, opts.origin);
        const session = this.#sessionFacade(state);
        if (opts.signal.aborted) this.#closeSession(state, 'skill-aborted');
        else {
          const onAbort = (): void => this.#closeSession(state, 'skill-aborted');
          opts.signal.addEventListener('abort', onAbort, { once: true });
          state.detach = () => opts.signal.removeEventListener('abort', onAbort);
        }
        return { ok: true, session };
      },
      sessionAvailable: (origin) => this.#denial(slotId, origin) === null,
      rollbackMine: (reason = 'skill-aborted') => this.rollbackSlot(slotId, reason),
      textLines: (targetId) => {
        if (this.#disposed) return [];
        const el = this.#resolver.resolve(targetId);
        return el && !isForbiddenTarget(el) ? textLineRects(el) : [];
      },
    };
  }

  #openSession(slotId: string, origin: 'auto' | 'user'): SessionState {
    const state: SessionState = { id: ++this.#sessionSeq, slotId, origin, leases: new Set(), closed: false, timer: null, detach: null };
    if (origin === 'auto') this.#autoStarts.push(this.#now());
    state.timer = setTimeout(() => this.#closeSession(state, 'ttl-expired'), MAX_SESSION_MS);
    this.#sessions.add(state);
    this.#open = state;
    return state;
  }

  #closeSession(state: SessionState, reason: RollbackReason): void {
    if (state.closed) return;
    state.closed = true;
    if (state.timer !== null) clearTimeout(state.timer);
    state.timer = null;
    state.detach?.();
    state.detach = null;
    for (const l of [...state.leases]) l.revoke(reason);
    this.#sessions.delete(state);
    if (this.#open === state) this.#open = null;
  }

  #sessionFacade(state: SessionState): DomFxSession {
    return {
      origin: state.origin,
      canLease: (targetId, kind) => this.#canLease(state, targetId, kind) !== null,
      composite: (targetId, opts): CompositeLease | null => {
        const el = this.#canLease(state, targetId, 'composite');
        if (!el) return null;
        return this.#adopt(state, new CompositeLeaseImpl({ ...this.#init(state, targetId, el), maxDurationMs: clampDuration(opts.maxDurationMs) }));
      },
      liftGlyph: (targetId, opts): GlyphLease | null => {
        const el = this.#canLease(state, targetId, 'glyph');
        if (!el) return null;
        return this.#liftGlyph(state, targetId, el, opts);
      },
      liftRegion: (targetId, opts): RegionLease | null => {
        const el = this.#canLease(state, targetId, 'region', opts.keepOrigin);
        if (!el) return null;
        // 原物不动的（放大镜）：整块搬不动，只把字重画一份也行（strategy 为 null）
        const strategy = regionStrategyOf(el, this.#viewportArea(), this.#view);
        return this.#adopt(state, new RegionLeaseImpl({ ...this.#init(state, targetId, el), maxDurationMs: clampDuration(opts.maxDurationMs), strategy, keepOrigin: opts.keepOrigin }));
      },
      close: () => this.#closeSession(state, 'completed'),
    };
  }

  #init(state: SessionState, targetId: EntityId, el: Element): { id: string; targetId: EntityId; slotId: string; sessionId: number; el: Element; host: LeaseHost } {
    return { id: `lease-${String(++this.#seq)}`, targetId, slotId: state.slotId, sessionId: state.id, el, host: this.#leaseHost };
  }

  #adopt<L extends LeaseBase>(state: SessionState, lease: L): L | null {
    // 构造期间可能已被撤销（如首帧 IntersectionObserver 回调前元素已不可见由 frame 检查发现）
    if (!lease.active) return null;
    this.#leases.add(lease);
    this.#byTarget.set(lease.targetId, lease);
    state.leases.add(lease);
    this.#wake();
    return lease;
  }

  /** 签发前的全部检查；通过时返回目标元素 */
  #canLease(state: SessionState, targetId: EntityId, kind: LeaseKindQuery, keepOrigin = false): Element | null {
    if (state.closed || this.#disposed || this.#open !== state) return null;
    if (state.leases.size >= SESSION_LEASE_LIMIT) return null;
    if (!policyAllows(this.#policy, kind) || this.#restricted.has(state.slotId)) return null;
    if (this.#byTarget.has(targetId)) return null; // 同一实体全页互斥（不同槽位、不同通道一律互斥）
    const el = this.#resolver.resolve(targetId);
    if (!el || isForbiddenTarget(el)) return null;
    const view = this.#view;
    switch (kind) {
      case 'composite':
        return this.#compositeAdd && compositeEligible(el, this.#viewportArea(), view) ? el : null;
      case 'clip':
        return this.#compositeAdd && compositeEligible(el, this.#viewportArea(), view) && !hostHasClip(el, view) ? el : null;
      case 'glyph': {
        if (!typographyAllowsLift(view.getComputedStyle(el))) return null;
        if (!this.#styles && solidBackdropOf(el, view) === null) return null;
        return el;
      }
      case 'region':
        return regionStrategyOf(el, this.#viewportArea(), view) !== null || (keepOrigin && readableRegion(el, view)) ? el : null;
    }
  }

  #liftGlyph(state: SessionState, targetId: EntityId, el: Element, opts: Parameters<DomFxSession['liftGlyph']>[1]): GlyphLease | null {
    const view = this.#view;
    const prefer = opts?.prefer ?? 'start';
    const point = prefer === 'nearPoint' && opts?.x !== undefined && opts.y !== undefined ? { x: opts.x, y: opts.y } : null;
    const visible = new view.DOMRect(0, 0, view.innerWidth, view.innerHeight);
    const location = locateGlyph(el, prefer, point, visible);
    if (!location) return null;
    const styles = this.#styles;
    const root = location.parent.getRootNode();
    const scope = root instanceof view.ShadowRoot ? root : el.ownerDocument;
    if (styles) {
      // 宿主重设 adoptedStyleSheets 挤掉了隐字表：先以 host-override 释放该作用域全部文字租约，不与宿主争抢
      if (styles.evicted(scope)) {
        for (const l of [...this.#leases]) if (l instanceof GlyphLeaseImpl && l.scope === scope) l.revoke('host-override');
        return null;
      }
      this.#scopes.add(scope);
    }
    const maskColor = styles ? null : solidBackdropOf(location.parent, view);
    if (!styles && maskColor === null) return null;
    return this.#adopt(state, new GlyphLeaseImpl({ ...this.#init(state, targetId, el), maxDurationMs: clampDuration(opts?.maxDurationMs), location, styles, maskColor }));
  }

  #ended(lease: LeaseBase, reason: RollbackReason): void {
    this.#leases.delete(lease);
    if (this.#byTarget.get(lease.targetId) === lease) this.#byTarget.delete(lease.targetId);
    for (const s of this.#sessions) s.leases.delete(lease);
    if (this.#opts.selfCheck === true) {
      const issues = this.#residueOf(lease);
      if (this.#leases.size === 0) issues.push(...this.selfCheck());
      if (issues.length > 0) this.#opts.onDiagnostic?.({ level: 'fault', code: 'DOM_SANDBOX_RESIDUE', detail: `${lease.kind}/${reason}: ${issues.join('；')}` });
    }
  }

  #residueOf(lease: LeaseBase): string[] {
    const prefix = `${ANIMATION_ID_PREFIX}${lease.id}:`;
    const left = typeof lease.el.getAnimations === 'function' ? lease.el.getAnimations().filter((a) => a.id.startsWith(prefix)) : [];
    return left.length > 0 ? [`目标上仍有 ${String(left.length)} 个 Pawge 动画`] : [];
  }

  /** 复原自检（5.5 第 8 条）：无租约时，文档上不得残留任何 Pawge 动画、隐字表与共享高亮 */
  selfCheck(): string[] {
    const issues: string[] = [];
    if (this.#leases.size > 0) return issues;
    const anims = typeof this.#doc.getAnimations === 'function' ? this.#doc.getAnimations().filter((a) => a.id.startsWith(ANIMATION_ID_PREFIX)) : [];
    if (anims.length > 0) issues.push(`文档上仍有 ${String(anims.length)} 个 Pawge 动画`);
    if (this.#styles) issues.push(...this.#styles.clean([this.#doc, ...this.#scopes]));
    return issues;
  }

  // —— 抢占 ——

  #onUserEvent(e: Event): void {
    if (this.#leases.size === 0) return;
    const touched = new Set<LeaseBase>();
    if (e.type === 'selectionchange' || e.type === 'copy') {
      this.#preemptBySelection();
      return;
    } else {
      const target = e.composedPath()[0];
      if (!(target instanceof this.#view.Node)) return;
      const doc = this.#doc;
      const broad = target === doc || target === doc.documentElement || target === doc.body;
      for (const l of this.#leases) {
        if (l.intact) continue;
        if (composedContains(l.el, target) || (!broad && composedContains(target, l.el))) touched.add(l);
      }
    }
    this.#preempt(touched);
  }

  /** 选区（非折叠）触及的租约整会话让位：复制、拖选时原文必须原样可见 */
  #preemptBySelection(of: (l: LeaseBase) => boolean = () => true): void {
    if (this.#leases.size === 0) return;
    const sel = this.#doc.getSelection();
    if (!sel || sel.isCollapsed) return;
    const touched = new Set<LeaseBase>();
    for (let i = 0; i < sel.rangeCount; i++) {
      const r = sel.getRangeAt(i);
      for (const l of this.#leases) if (of(l) && r.intersectsNode(l.el)) touched.add(l);
    }
    this.#preempt(touched);
  }

  /** 撤销被触及的租约所在会话的全部租约：一次技能的效果整体让位，绝不留半截 */
  #preempt(touched: ReadonlySet<LeaseBase>): void {
    if (touched.size === 0) return;
    const sessionIds = new Set([...touched].map((l) => l.sessionId));
    for (const l of [...this.#leases]) if (sessionIds.has(l.sessionId)) l.revoke('user-preempt');
  }

  preemptAtPoint(x: number, y: number): boolean {
    const touched = new Set<LeaseBase>();
    for (const l of this.#leases) {
      if (l.intact) continue;
      const r = l.hostRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) touched.add(l);
    }
    this.#preempt(touched);
    return touched.size > 0;
  }

  // —— 策略与回滚 ——

  setPolicy(policy: DomEffectsPolicy): void {
    this.#policy = policy;
    if (policy === 'off' || policy === 'overlay-only') {
      for (const s of [...this.#sessions]) this.#closeSession(s, 'policy-change');
      for (const l of [...this.#leases]) l.revoke('policy-change');
    } else if (policy === 'composite-only') {
      for (const l of [...this.#leases]) if (l.kind !== 'composite') l.revoke('policy-change');
    }
  }

  rollbackSlot(slotId: string, reason: RollbackReason = 'skill-aborted'): void {
    for (const s of [...this.#sessions]) if (s.slotId === slotId) this.#closeSession(s, reason);
    for (const l of [...this.#leases]) if (l.slotId === slotId) l.revoke(reason);
  }

  restrictSlot(slotId: string, restricted: boolean, reason: RollbackReason): void {
    if (restricted) {
      this.#restricted.set(slotId, reason);
      this.rollbackSlot(slotId, reason);
    } else this.#restricted.delete(slotId);
  }

  rollbackAll(reason: RollbackReason = 'unmount'): void {
    for (const s of [...this.#sessions]) this.#closeSession(s, reason);
    for (const l of [...this.#leases]) l.revoke(reason);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.rollbackAll('unmount');
    this.#disposed = true;
    if (this.#raf !== null) this.#view.cancelAnimationFrame(this.#raf);
    this.#raf = null;
    for (const c of this.#cleanup.splice(0)) c();
  }
}

/** 组装根使用的工厂（PawgeRuntimeModules.createDomSandbox） */
export function createDomSandbox(opts: DomSandboxOptions): DomSandbox {
  return new DomSandbox(opts);
}
