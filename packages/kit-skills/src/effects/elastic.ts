/**
 * DomElasticReactor（蓝图 8.5 第 1 项；动词 press / tilt / bump）：
 * T1 以 WAAPI 保持型合成效果叠加 translate / scale / rotate，下沉深度与倾角由宠物物理驱动，弹性回位按材质弹簧；
 * 覆盖层画冲击波纹（玻璃画流光）；纯姿态只给躯体冲量。
 */
import type { CompositeLease, CompositeStyle, EntityId, MaterialResponse, Rect2D } from '@pawge/contracts';
import { OVERLAY_DARK, OVERLAY_LIGHT, Spring, clamp01, clampToRect, type EffectOutcome, type Point2D, type SkillEffects, type VerbTier } from './core.js';

export type ElasticVerb = 'press' | 'tilt' | 'bump';

export interface ElasticOptions {
  readonly verb: ElasticVerb;
  readonly targetId?: EntityId | null | undefined;
  /** 接触点（视口坐标）；缺省为宠物脚下或目标顶边中点 */
  readonly contact?: Point2D | undefined;
  /** 力度 0..1（如落地速度 / 900）；与体重系数相乘后缩放材质上限 */
  readonly strength?: number | undefined;
  /** tilt / bump 的方向：1 向右，-1 向左 */
  readonly direction?: 1 | -1 | undefined;
  /** press：回弹时把宠物弹起（反作用力回馈，5.6 第 3 条） */
  readonly rebound?: boolean | undefined;
  /**
   * tilt：不是拽一下就弹回去，而是一直拽着。每帧问一次这会儿拽多紧（0..1），答 null 就松手，弹几下回到原位。
   * 被拽的那一头朝 toward 挪过去、歪下来，另一头不动；最多拽 MAX_HOLD_SEC 秒
   */
  readonly hold?: (() => number | null) | undefined;
  /** hold 时往哪儿拽（视口坐标，例如宠物的嘴）；缺省为宠物头顶 */
  readonly toward?: Point2D | undefined;
  /** hold 时每一帧：被拽着的那一点到了哪（舌尖跟着它走） */
  readonly onMove?: ((p: Point2D) => void) | undefined;
}

/** 最多拽着不放多久（秒） */
const MAX_HOLD_SEC = 6;
/** 拽着的东西跟上来要这么久（秒）：手一紧它不会立刻到位 */
const HOLD_LAG_SEC = 0.06;
/** 松手后来回弹得比材质本身的弹簧久一点，看得见它晃两下 */
const LET_GO_DAMPING = 0.5;
/** 歪下来的那一头最多挪这么多倍的材质位移：很宽的按钮照角度算会甩出去一大截 */
const HOLD_SWING = 2.2;

/** 一头被拽着时的样子：整块朝 toward 挪一点，那一头歪过去，另一头是轴。also：接触点挪到了哪 */
export function heldStyle(v: number, spring: { readonly maxDisplacePx: number; readonly maxTiltRad: number }, contact: Point2D, rect: Rect2D, toward: Point2D): { readonly style: CompositeStyle; readonly contact: Point2D } {
  const dir = toward.x < contact.x ? -1 : 1;
  const down = toward.y < contact.y ? -1 : 1;
  const px = dir < 0 ? rect.width : 0;
  const py = rect.height / 2;
  const angle = v * Math.min(spring.maxTiltRad, (spring.maxDisplacePx * HOLD_SWING) / Math.max(1, rect.width)) * dir * down;
  const shift = v * spring.maxDisplacePx * dir;
  const x = contact.x - rect.x - px;
  const y = contact.y - rect.y - py;
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  return {
    style: { translate: `${shift.toFixed(2)}px 0px`, rotate: `${angle.toFixed(4)}rad`, transformOrigin: `${px.toFixed(1)}px ${py.toFixed(1)}px` },
    contact: { x: rect.x + px + cs * x - sn * y + shift, y: rect.y + py + sn * x + cs * y },
  };
}

/** bump 是短促晃动：比材质弹簧更硬，频率更高 */
const BUMP_STIFFNESS_SCALE = 2.5;
/** press 时的横向微胀与纵向压缩（按位移比例） */
const PRESS_SQUASH = 0.04;

export function elasticStyle(verb: ElasticVerb, v: number, amplitude: number, contact: Point2D, rect: Rect2D, direction: 1 | -1): CompositeStyle {
  const ox = `${(contact.x - rect.x).toFixed(1)}px`;
  const oy = `${(contact.y - rect.y).toFixed(1)}px`;
  switch (verb) {
    case 'press': {
      const d = v * amplitude;
      const k = rect.height > 0 ? (d / rect.height) * PRESS_SQUASH * 10 : 0;
      return { translate: `0px ${d.toFixed(2)}px`, scale: `${(1 + k / 2).toFixed(4)} ${(1 - k).toFixed(4)}`, transformOrigin: `${ox} 100%` };
    }
    case 'tilt':
      return { rotate: `${(v * amplitude * direction).toFixed(4)}rad`, transformOrigin: `${ox} ${oy}` };
    case 'bump':
      return { translate: `${(v * amplitude * direction).toFixed(2)}px 0px` };
  }
}

export class DomElasticReactor {
  readonly #fx: SkillEffects;

  constructor(fx: SkillEffects) {
    this.#fx = fx;
  }

  async play(o: ElasticOptions): Promise<EffectOutcome> {
    const fx = this.#fx;
    const id = o.targetId === undefined ? fx.ctx.targetPlatformId : o.targetId;
    const resp = fx.response(id);
    const rect0 = fx.rectOf(id);
    const strength = clamp01((o.strength ?? 0.7) * fx.massFactor);
    let tier: VerbTier = fx.tierFor(o.verb, id);
    if (tier === 'pose' || !resp || !rect0 || id === null) return fx.poseOnly(strength);

    const sp = resp.spring;
    const spring = new Spring(o.verb === 'bump' ? sp.stiffness * BUMP_STIFFNESS_SCALE : sp.stiffness, sp.damping);
    const amplitude = (o.verb === 'tilt' ? sp.maxTiltRad : sp.maxDisplacePx) * strength;
    const direction = o.direction ?? 1;
    const head = fx.head();
    const contact = clampToRect(o.contact ?? (o.verb === 'press' ? { x: head.x, y: rect0.y } : { x: rect0.x + rect0.width / 2, y: rect0.y }), rect0);
    const rel = { x: contact.x - rect0.x, y: contact.y - rect0.y };
    if (o.hold !== undefined && o.verb === 'tilt') return this.#held(id, tier, o.hold, contact, rect0, o.toward ?? head, strength, resp, o.onMove);
    // 材质不形变（玻璃、地面）时只能在覆盖层表现
    if (amplitude <= 0 || spring.settleSec <= 0) tier = 'overlay';

    let lease: CompositeLease | null = null;
    if (tier !== 'overlay') {
      lease = fx.composite(id, 'composite', Math.ceil((spring.settleSec + 0.5) * 1000));
      if (!lease) tier = 'overlay';
    }
    fx.sound(resp.sound, 0.35 + 0.5 * strength);
    fx.ctx.puppet.triggerImpulse(o.verb === 'press' ? 'land' : 'poke', strength);

    const glass = resp.spring.stiffness <= 0;
    const duration = tier === 'overlay' ? (glass ? 0.7 : 0.55) : spring.settleSec;
    let overlayT = 0;
    let overlayFrom = 0;
    const overlay: { remove: (() => void) | null } = { remove: null };
    const startOverlay = (from: number): void => {
      overlayFrom = from;
      overlay.remove = fx.layer({
        renderForegroundProps: (ctx2d) => {
          const r = fx.rectOf(id);
          if (!r) return null;
          const p = { x: r.x + rel.x, y: r.y + rel.y };
          const k = clamp01((overlayT - overlayFrom) / Math.max(0.01, duration - overlayFrom));
          return glass ? drawShine(ctx2d, r, k) : drawImpact(ctx2d, p, k, strength, o.verb);
        },
      });
    };
    if (tier === 'overlay') startOverlay(0);

    let rebounded = false;
    await fx.frames(Math.max(duration, 0.05) + 0.05, (_dt, t) => {
      overlayT = t;
      const r = fx.rectOf(id) ?? rect0;
      if (lease) {
        if (!lease.active) {
          // 中途让位（用户触碰、宿主改写）：效果已当帧复原，剩余时间改在覆盖层收尾
          lease = null;
          tier = 'overlay';
          startOverlay(t);
        } else lease.set(elasticStyle(o.verb, spring.at(t), amplitude, { x: r.x + rel.x, y: r.y + rel.y }, r, direction));
      }
      if (o.verb === 'press' && o.rebound === true && !rebounded && t >= spring.peakSec) {
        rebounded = true;
        fx.ctx.locomotion.hop(-(180 + 320 * strength));
      }
      return t < duration;
    });
    lease?.release();
    overlay.remove?.();
    return fx.outcome(tier);
  }

  /** 拽着不放，直到 hold 答 null；松手后弹几下回到原位。只有覆盖层可用时不动原物，松手的地方画一下冲击 */
  async #held(
    id: EntityId,
    from: VerbTier,
    hold: () => number | null,
    contact: Point2D,
    rect0: Rect2D,
    toward: Point2D,
    strength: number,
    resp: MaterialResponse,
    onMove: ElasticOptions['onMove'],
  ): Promise<EffectOutcome> {
    const fx = this.#fx;
    const sp = resp.spring;
    const decay = Math.max(1, (sp.damping / 2) * LET_GO_DAMPING);
    const omega = Math.sqrt(Math.max(1, sp.stiffness - decay * decay));
    const settle = Math.min(1.2, 4 / decay);
    let tier: VerbTier = sp.maxTiltRad <= 0 || sp.stiffness <= 0 ? 'overlay' : from;
    let lease = tier === 'overlay' ? null : fx.composite(id, 'composite', Math.ceil((MAX_HOLD_SEC + settle + 0.5) * 1000));
    if (!lease) tier = 'overlay';
    const rel = { x: contact.x - rect0.x, y: contact.y - rect0.y };
    let v = 0;
    let freeAt: number | null = null;
    let freeV = 0;
    let k = 0;
    const removeLayer = fx.layer({
      renderForegroundProps: (ctx2d) => {
        const r = fx.rectOf(id);
        return freeAt === null || !r ? null : drawImpact(ctx2d, { x: r.x + rel.x, y: r.y + rel.y }, k, strength, 'tilt');
      },
    });
    await fx.frames(MAX_HOLD_SEC + settle, (dt, t) => {
      if (freeAt === null) {
        const want = t >= MAX_HOLD_SEC ? null : hold();
        if (want === null) {
          freeAt = t;
          freeV = v;
          fx.sound(resp.sound, 0.35 + 0.5 * strength);
        } else v += (clamp01(want) * strength - v) * (1 - Math.exp(-dt / HOLD_LAG_SEC));
      }
      if (freeAt !== null) {
        const u = t - freeAt;
        k = clamp01(u / 0.5);
        v = freeV * Math.exp(-decay * u) * (Math.cos(omega * u) + (decay / omega) * Math.sin(omega * u));
      }
      const r = fx.rectOf(id) ?? rect0;
      const at = { x: r.x + rel.x, y: r.y + rel.y };
      const pulled = heldStyle(v, sp, at, r, toward);
      if (lease && !lease.active) {
        // 中途让位（访客按了它、宿主改写）：原物已当帧复原
        lease = null;
        tier = 'overlay';
      }
      lease?.set(pulled.style);
      if (freeAt === null) onMove?.(lease ? pulled.contact : at);
      return freeAt === null || t - freeAt < settle;
    });
    lease?.release();
    removeLayer();
    return fx.outcome(tier);
  }
}

/** 冲击：扩散的圆环 + 三道放射短线（press 向上，tilt / bump 向两侧） */
export function drawImpact(ctx: CanvasRenderingContext2D, p: Point2D, k: number, strength: number, verb: ElasticVerb): Rect2D | null {
  if (k >= 1) return null;
  const radius = 6 + 26 * k * (0.6 + 0.4 * strength);
  const alpha = 1 - k;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 3;
  ctx.strokeStyle = OVERLAY_DARK;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, radius + 1, (radius + 1) * 0.45, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = OVERLAY_LIGHT;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, radius, radius * 0.45, 0, 0, Math.PI * 2);
  ctx.stroke();
  const base = verb === 'press' ? -Math.PI / 2 : 0;
  ctx.lineCap = 'round';
  for (const a of verb === 'press' ? [-0.6, 0, 0.6] : [-0.35, 0.35, Math.PI - 0.35, Math.PI + 0.35]) {
    const ang = base + a;
    const r0 = radius * 0.9;
    const r1 = r0 + 8 + 6 * strength;
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(ang) * r0, p.y + Math.sin(ang) * r0 * 0.8);
    ctx.lineTo(p.x + Math.cos(ang) * r1, p.y + Math.sin(ang) * r1 * 0.8);
    ctx.stroke();
  }
  ctx.restore();
  const ext = radius + 20;
  return { x: p.x - ext, y: p.y - ext, width: ext * 2, height: ext * 2 };
}

/** 玻璃被轻敲：一道斜向流光扫过平台（不形变） */
export function drawShine(ctx: CanvasRenderingContext2D, r: Rect2D, k: number): Rect2D | null {
  if (k >= 1) return null;
  const band = Math.max(24, Math.min(80, r.width * 0.15));
  const x = r.x - band + (r.width + band * 2) * k;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.width, r.height);
  ctx.clip();
  const g = ctx.createLinearGradient(x - band / 2, 0, x + band / 2, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, `rgba(255,255,255,${(0.75 * Math.sin(Math.PI * k)).toFixed(3)})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  const skew = r.height * 0.4;
  ctx.beginPath();
  ctx.moveTo(x - band / 2 + skew, r.y);
  ctx.lineTo(x + band / 2 + skew, r.y);
  ctx.lineTo(x + band / 2 - skew, r.y + r.height);
  ctx.lineTo(x - band / 2 - skew, r.y + r.height);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return r;
}
