/**
 * PlatformDecalProjector（蓝图 8.5 第 6 项；动词 mark）：T0，只画在 fxUnder 层。
 * 印记贴合平台（随局部 / 全局滚动实时裁剪），技能结束后按 ttl 渐隐，池上限 16 个 FIFO。
 * 种类：荧光笔划线、阅读盖章、脚印、像素蜕皮，以及材质表的墨点、擦痕、流光。
 */
import type { EntityId, Rect2D, WorldDecalSpec } from '@pawge/contracts';
import { clamp, clamp01, easeOutCubic, type EffectOutcome, type Point2D, type SkillEffects } from './core.js';

export type DecalKind = 'highlight' | 'stamp' | 'footprint' | 'shed' | 'ink' | 'scuff' | 'shine';

export interface MarkOptions {
  readonly targetId?: EntityId | null | undefined;
  /** 缺省取材质表的印记（paper 为墨点，control 为脚印……） */
  readonly kind?: DecalKind | undefined;
  /** 印记中心（视口坐标）；缺省为宠物脚下或目标中心 */
  readonly at?: Point2D | undefined;
  /** 画出印记的时长 */
  readonly drawSec?: number | undefined;
  /** 技能结束后驻留并渐隐的秒数 */
  readonly ttlSec?: number | undefined;
  /** 主色（CSS 颜色）；缺省按种类 */
  readonly color?: string | undefined;
  readonly seed?: number | undefined;
}

const DEFAULT_COLOR: Readonly<Record<DecalKind, string>> = {
  highlight: 'rgba(255, 221, 64, 0.42)',
  stamp: 'rgba(214, 48, 49, 0.85)',
  footprint: 'rgba(70, 60, 52, 0.38)',
  shed: 'rgba(120, 180, 255, 0.7)',
  ink: 'rgba(28, 32, 48, 0.75)',
  scuff: 'rgba(90, 90, 90, 0.45)',
  shine: 'rgba(255, 255, 255, 0.8)',
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 绘制一枚印记：rel 为印记中心相对平台左上角的偏移（随平台移动），progress 为绘制进度 0..1。
 * ctx 已由管线裁剪到平台矩形。
 */
export function drawDecal(ctx: CanvasRenderingContext2D, kind: DecalKind, r: Rect2D, rel: Point2D, progress: number, alpha: number, color: string, seed: number): void {
  if (alpha <= 0 || progress <= 0) return;
  const k = easeOutCubic(progress);
  const p = { x: r.x + rel.x, y: r.y + rel.y };
  const rand = rng(seed);
  ctx.save();
  ctx.globalAlpha = clamp01(alpha);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  switch (kind) {
    case 'highlight': {
      // 沿文字行画荧光带：行高按矩形估计，至多三行，从左往右刷开
      const lines = r.height <= 64 ? 1 : Math.min(3, Math.floor(r.height / 28));
      const lh = r.height / lines;
      for (let i = 0; i < lines; i++) {
        const w = r.width * clamp01(k * lines - i);
        if (w <= 0) continue;
        const y = r.y + lh * i + lh * 0.55;
        ctx.fillRect(r.x, y, w, Math.max(4, lh * 0.38));
      }
      break;
    }
    case 'stamp': {
      const rad = clamp(Math.min(r.width, r.height) * 0.3, 14, 44) * (1.3 - 0.3 * k);
      ctx.translate(p.x, p.y);
      ctx.rotate(-0.25 + rand() * 0.2);
      ctx.lineWidth = Math.max(2, rad * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2 * k);
      ctx.stroke();
      if (k > 0.5) {
        ctx.beginPath();
        ctx.moveTo(-rad * 0.45, 0);
        ctx.lineTo(-rad * 0.1, rad * 0.35);
        ctx.lineTo(rad * 0.5, -rad * 0.35);
        ctx.stroke();
      }
      break;
    }
    case 'footprint': {
      const steps = 4;
      for (let i = 0; i < steps * k; i++) {
        const x = p.x - 36 + i * 24;
        const y = p.y + (i % 2 === 0 ? -4 : 4);
        ctx.beginPath();
        ctx.ellipse(x, y, 6, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        for (const dx of [-4, 0, 4]) {
          ctx.beginPath();
          ctx.arc(x + dx, y - 7, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'shed': {
      // 像素蜕皮：方块碎屑从中心向四周散开
      const n = 18;
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2;
        const d = (8 + rand() * 30) * k;
        const s = 3 + Math.floor(rand() * 3);
        ctx.fillRect(Math.round(p.x + Math.cos(a) * d), Math.round(p.y + Math.sin(a) * d * 0.5), s, s);
      }
      break;
    }
    case 'ink': {
      const rad = 7 + 5 * rand();
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad * k, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 5; i++) {
        const a = rand() * Math.PI * 2;
        const d = rad * (1.3 + rand()) * k;
        ctx.beginPath();
        ctx.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.5 + rand() * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'scuff': {
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const y = p.y - 6 + i * 4;
        const x = p.x - 14 + rand() * 6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (16 + rand() * 10) * k, y - 2);
        ctx.stroke();
      }
      break;
    }
    case 'shine': {
      const len = Math.min(r.width, 120) * k;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - len / 2, p.y + len * 0.2);
      ctx.lineTo(p.x + len / 2, p.y - len * 0.2);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

export class PlatformDecalProjector {
  readonly #fx: SkillEffects;

  constructor(fx: SkillEffects) {
    this.#fx = fx;
  }

  async play(o: MarkOptions = {}): Promise<EffectOutcome> {
    const fx = this.#fx;
    const id = o.targetId === undefined ? fx.ctx.targetPlatformId : o.targetId;
    const r0 = fx.rectOf(id);
    const resp = fx.response(id);
    if (fx.tierFor('mark', id) === 'pose' || !r0 || !resp || id === null) return fx.poseOnly(0.4);
    const kind: DecalKind = o.kind ?? resp.decal;
    const head = fx.head();
    const at = o.at ?? (kind === 'footprint' || kind === 'scuff' ? { x: head.x, y: r0.y + 6 } : { x: r0.x + r0.width / 2, y: r0.y + r0.height / 2 });
    const rel = { x: clamp(at.x, r0.x, r0.x + r0.width) - r0.x, y: clamp(at.y, r0.y, r0.y + r0.height) - r0.y };
    const drawSec = clamp(o.drawSec ?? 0.6, 0.05, 4);
    const color = o.color ?? DEFAULT_COLOR[kind];
    const seed = o.seed ?? Math.floor(r0.x * 31 + r0.y * 17 + rel.x * 7);
    const spec: WorldDecalSpec = {
      platformId: id,
      ttlSec: clamp(o.ttlSec ?? 8, 0.5, 120),
      render: (ctx, platformRect, ageSec, alpha) => drawDecal(ctx, kind, platformRect, rel, ageSec / drawSec, alpha, color, seed),
    };
    fx.ctx.spawnDecal(spec);
    fx.sound(kind === 'stamp' ? 'stamp' : resp.sound, 0.35);
    await fx.ctx.waitSeconds(drawSec);
    return fx.outcome('overlay');
  }
}
