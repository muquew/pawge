/**
 * T1 合成租约（蓝图 5.2、5.4 CompositeLease、5.5 第 4 条）：WAAPI 保持型效果，不写 style 属性、不触发宿主 transition，
 * cancel() 当帧即复原。
 */
import type { CompositeLease, CompositeStyle, EntityId } from '@pawge/contracts';
import { COMPOSITE_MAX_AREA, FLASH_LARGE_AREA } from './constants.js';
import { FlashGuard, smoothKeyframes } from './flash.js';
import { LeaseBase, cancelOwn, type LeaseHost } from './lease-base.js';
import { IDENTITY_TRANSFORM, composeTransform, hasPaint, hasTransform, matrixOf, paintFrame, type OriginContext } from './transform.js';

type PlayFrame = CompositeStyle & { readonly offset?: number | undefined; readonly easing?: string | undefined };

interface Baseline {
  readonly transform: string;
  readonly opacity: string;
  readonly filter: string;
  readonly clipPath: string;
}

/** 签发前复核：合成租约的元素级适用条件（与感知层 canComposite 一致，签发时以实时状态为准） */
export function compositeEligible(el: Element, viewportArea: number, view: Window & typeof globalThis): boolean {
  const cs = view.getComputedStyle(el);
  if (cs.display === 'none' || cs.display === 'contents' || cs.position === 'fixed' || cs.position === 'sticky') return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1 || r.width * r.height > viewportArea * COMPOSITE_MAX_AREA) return false;
  const all = el.getElementsByTagName('*');
  if (all.length > 200) return false;
  for (const d of all) {
    const p = view.getComputedStyle(d).position;
    if (p === 'fixed' || p === 'sticky') return false;
  }
  return true;
}

export function hostHasClip(el: Element, view: Window & typeof globalThis): boolean {
  const c = view.getComputedStyle(el).clipPath;
  return c !== '' && c !== 'none';
}

export class CompositeLeaseImpl extends LeaseBase implements CompositeLease {
  readonly tier = 'composite' as const;
  readonly kind = 'composite' as const;
  readonly #baseline: Baseline;
  readonly #origin: OriginContext;
  readonly #hostMatrixInv: DOMMatrixReadOnly | null;
  readonly #canClip: boolean;
  readonly #flash: FlashGuard;
  readonly #largeArea: boolean;
  #transformAnim: Animation | null = null;
  #paintAnim: Animation | null = null;
  readonly #plays = new Set<{ anims: Animation[]; done: () => void }>();
  readonly #cancelFlag = { self: false };
  #hold: CompositeStyle = {};
  /** 首次生效后下一帧做一次覆盖检测（5.5 第 4 条） */
  #pendingOverrideCheck: Set<'transform' | 'opacity' | 'filter' | 'clipPath'> = new Set();
  #offsetCache: { t: number; v: { dx: number; dy: number; rotRad: number } | null } | null = null;

  constructor(init: { readonly id: string; readonly targetId: EntityId; readonly slotId: string; readonly sessionId: number; readonly el: Element; readonly host: LeaseHost; readonly maxDurationMs: number }) {
    super(init);
    const view = init.host.view;
    const cs = view.getComputedStyle(init.el);
    this.#baseline = { transform: cs.transform, opacity: cs.opacity, filter: cs.filter, clipPath: cs.clipPath };
    const html = init.el as HTMLElement;
    const width = html.offsetWidth || init.el.getBoundingClientRect().width;
    const height = html.offsetHeight || init.el.getBoundingClientRect().height;
    const hostOrigin = cs.transformOrigin.split(/\s+/).map((v) => parseFloat(v));
    this.#origin = { width, height, hostOriginX: hostOrigin[0] ?? width / 2, hostOriginY: hostOrigin[1] ?? height / 2 };
    const hm = matrixOf(view, cs.transform);
    this.#hostMatrixInv = hm ? hm.inverse() : null;
    this.#canClip = !hostHasClip(init.el, view);
    this.#largeArea = width * height > init.host.viewportArea() * FLASH_LARGE_AREA;
    this.#flash = new FlashGuard(this.#largeArea, init.host.now);
    this.arm(init.maxDurationMs);
  }

  #effect(frames: Keyframe[], composite: CompositeOperation, duration: number, fill: FillMode, easing?: string): KeyframeEffect {
    const view = this.host.view;
    return new view.KeyframeEffect(this.el, frames, { duration, fill, composite, ...(easing !== undefined ? { easing } : {}) });
  }

  #hookCancel(anim: Animation): void {
    anim.oncancel = () => {
      if (!this.#cancelFlag.self) this.revoke('host-cancel');
    };
  }

  #newAnim(effect: KeyframeEffect, part: string): Animation {
    const view = this.host.view;
    const anim = new view.Animation(effect, this.el.ownerDocument.timeline);
    anim.id = this.animationId(part);
    this.#hookCancel(anim);
    anim.play();
    return anim;
  }

  set(style: CompositeStyle): void {
    if (!this.active) return;
    if (style.clipPath !== undefined && style.clipPath !== 'none' && !this.#canClip) {
      // 宿主自己有 clip-path：不覆盖它，以 host-override 让技能降级
      this.revoke('host-override');
      return;
    }
    const safe = this.#flash.filter(style);
    this.#hold = safe;
    this.#offsetCache = null;
    const tf = composeTransform(safe, this.#origin);
    if (tf !== IDENTITY_TRANSFORM || this.#transformAnim) {
      const frame: Keyframe = { transform: tf };
      if (this.#transformAnim) (this.#transformAnim.effect as KeyframeEffect).setKeyframes([frame, frame]);
      else {
        this.#transformAnim = this.#newAnim(this.#effect([frame, frame], 'add', 0, 'forwards'), 'hold-t');
        this.#pendingOverrideCheck.add('transform');
      }
    }
    const paint = paintFrame(safe);
    if (hasPaint(safe) || this.#paintAnim) {
      if (this.#paintAnim) (this.#paintAnim.effect as KeyframeEffect).setKeyframes([paint, paint]);
      else {
        this.#paintAnim = this.#newAnim(this.#effect([paint, paint], 'replace', 0, 'forwards'), 'hold-p');
        if (safe.opacity !== undefined) this.#pendingOverrideCheck.add('opacity');
        if (safe.filter !== undefined) this.#pendingOverrideCheck.add('filter');
        if (safe.clipPath !== undefined) this.#pendingOverrideCheck.add('clipPath');
      }
    }
    if (this.#pendingOverrideCheck.size > 0) this.host.wake();
  }

  play(keyframes: ReadonlyArray<PlayFrame>, opts: { readonly durationMs: number; readonly easing?: string | undefined }): Promise<void> {
    if (!this.active || keyframes.length === 0) return Promise.resolve();
    if (!this.#canClip && keyframes.some((k) => k.clipPath !== undefined && k.clipPath !== 'none')) {
      this.revoke('host-override');
      return Promise.resolve();
    }
    const frames = smoothKeyframes(keyframes, opts.durationMs, this.#largeArea);
    const anims: Animation[] = [];
    const tfFrames: Keyframe[] = [];
    const paintFrames: Keyframe[] = [];
    const anyTf = frames.some(hasTransform);
    const anyPaint = frames.some(hasPaint);
    for (const f of frames) {
      const meta: Keyframe = {};
      if (f.offset !== undefined) meta.offset = f.offset;
      if (f.easing !== undefined) meta.easing = f.easing;
      if (anyTf) tfFrames.push({ ...meta, transform: composeTransform(f, this.#origin) });
      if (anyPaint) paintFrames.push({ ...meta, ...paintFrame({ ...pick(this.#hold), ...pick(f) }) });
    }
    const n = String(this.#plays.size);
    if (anyTf) anims.push(this.#newAnim(this.#effect(tfFrames, 'add', opts.durationMs, 'none', opts.easing), `play-t${n}`));
    if (anyPaint) anims.push(this.#newAnim(this.#effect(paintFrames, 'replace', opts.durationMs, 'none', opts.easing), `play-p${n}`));
    this.#offsetCache = null;
    return new Promise<void>((resolve) => {
      const entry = {
        anims,
        done: (): void => {
          this.#plays.delete(entry);
          for (const a of anims) cancelOwn(a, this.#cancelFlag);
          this.#cancelFlag.self = false;
          resolve();
        },
      };
      this.#plays.add(entry);
      let left = anims.length;
      for (const a of anims) {
        a.onfinish = () => {
          if (--left === 0) entry.done();
        };
      }
      if (left === 0) entry.done();
    });
  }

  /** 平台的实时位移（第 4.4 节 effectOffset）：取元素顶边中点在 Pawge 变换下的位移 */
  effectOffset(): { readonly dx: number; readonly dy: number; readonly rotRad: number } | null {
    if (!this.active || (!this.#transformAnim && this.#plays.size === 0)) return null;
    const now = this.host.now();
    if (this.#offsetCache && now - this.#offsetCache.t < 4) return this.#offsetCache.v;
    let v: { dx: number; dy: number; rotRad: number } | null = null;
    const view = this.host.view;
    const computed = matrixOf(view, view.getComputedStyle(this.el).transform);
    if (computed) {
      const ours = this.#hostMatrixInv ? this.#hostMatrixInv.multiply(computed) : computed;
      const rx = this.#origin.width / 2 - this.#origin.hostOriginX;
      const ry = -this.#origin.hostOriginY;
      const p = ours.transformPoint({ x: rx, y: ry });
      v = { dx: p.x - rx, dy: p.y - ry, rotRad: Math.atan2(ours.b, ours.a) };
      if (Math.abs(v.dx) < 0.01 && Math.abs(v.dy) < 0.01 && Math.abs(v.rotRad) < 1e-4) v = null;
    }
    this.#offsetCache = { t: now, v };
    return v;
  }

  protected override check(): boolean {
    if (this.#pendingOverrideCheck.size === 0) return true;
    const view = this.host.view;
    const cs = view.getComputedStyle(this.el);
    const hold = this.#hold;
    for (const prop of this.#pendingOverrideCheck) {
      let overridden: boolean;
      if (prop === 'transform') overridden = composeTransform(hold, this.#origin) !== IDENTITY_TRANSFORM && cs.transform === this.#baseline.transform;
      else if (prop === 'opacity') overridden = hold.opacity !== undefined && Math.abs(Number(cs.opacity) - hold.opacity) > 0.02 && cs.opacity === this.#baseline.opacity;
      else if (prop === 'filter') overridden = hold.filter !== undefined && hold.filter !== 'none' && cs.filter === this.#baseline.filter;
      else overridden = hold.clipPath !== undefined && hold.clipPath !== 'none' && cs.clipPath === this.#baseline.clipPath;
      if (overridden) {
        this.revoke('host-override');
        return false;
      }
    }
    this.#pendingOverrideCheck.clear();
    return true;
  }

  get needsFrame(): boolean {
    return this.#pendingOverrideCheck.size > 0;
  }

  protected teardown(): void {
    for (const p of [...this.#plays]) p.done();
    cancelOwn(this.#transformAnim, this.#cancelFlag);
    cancelOwn(this.#paintAnim, this.#cancelFlag);
    this.#transformAnim = null;
    this.#paintAnim = null;
  }
}

function pick(s: CompositeStyle): CompositeStyle {
  const out: { opacity?: number; filter?: string; clipPath?: string } = {};
  if (s.opacity !== undefined) out.opacity = s.opacity;
  if (s.filter !== undefined) out.filter = s.filter;
  if (s.clipPath !== undefined) out.clipPath = s.clipPath;
  return out;
}
