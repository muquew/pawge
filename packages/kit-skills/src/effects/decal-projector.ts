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
  /**
   * 荧光笔贴合的文字行（视口坐标，从上到下）。缺省向沙箱要目标的逐行外框（world.domSandbox.textLines），
   * 拿不到时按元素框均分成至多三道
   */
  readonly lines?: ReadonlyArray<Rect2D> | undefined;
  /** 印章落定后的半径（px）；缺省按目标框短边的 0.3、16–46 px。落下那一下会先大到 1.3 倍 */
  readonly radiusPx?: number | undefined;
}

/** 荧光笔一次最多划几行 */
const HIGHLIGHT_MAX_LINES = 3;

const DEFAULT_COLOR: Readonly<Record<DecalKind, string>> = {
  highlight: 'rgba(255, 214, 64, 0.42)',
  stamp: 'rgba(214, 72, 58, 0.86)',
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
export function drawDecal(ctx: CanvasRenderingContext2D, kind: DecalKind, r: Rect2D, rel: Point2D, progress: number, alpha: number, color: string, seed: number, lines?: ReadonlyArray<Rect2D>, radiusPx?: number): void {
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
      // 荧光笔：沿文字行从左往右刷开，笔头是斜切的扁头——两端斜角、上下沿轻微起伏，
      // 行首行尾各多刷出一点，像真人划线一样不完全对齐。给了文字行（相对平台左上角）就只盖住字，
      // 没给时按元素框均分。印记画在页面上面一层，盖住整个字身会像删除线：只刷字的下半身（行框 50%–92%），像半截马克笔
      const bands: Rect2D[] = lines && lines.length > 0
        ? lines.slice(0, HIGHLIGHT_MAX_LINES).map((l) => ({ x: r.x + l.x, y: r.y + l.y + l.height * 0.5, width: l.width, height: l.height * 0.42 }))
        : (() => {
          const n = r.height <= 64 ? 1 : Math.min(HIGHLIGHT_MAX_LINES, Math.floor(r.height / 28));
          const lh = r.height / n;
          return Array.from({ length: n }, (_, i) => ({ x: r.x, y: r.y + lh * i + lh * 0.52, width: r.width, height: Math.max(5, lh * 0.42) }));
        })();
      for (let i = 0; i < bands.length; i++) {
        const b = bands[i];
        if (!b) continue;
        const lk = clamp01(k * bands.length - i);
        if (lk <= 0) continue;
        const h = Math.max(5, b.height);
        const x0 = b.x - 3 + rand() * 3;
        const x1 = x0 + (b.width + 4) * lk;
        const y = b.y + (rand() - 0.5) * 2;
        const tilt = (rand() - 0.5) * 1.6;
        const slant = h * 0.35;
        ctx.beginPath();
        ctx.moveTo(x0 + slant, y);
        const seg = Math.max(1, Math.round((x1 - x0) / 24));
        for (let j = 1; j <= seg; j++) ctx.lineTo(x0 + slant + ((x1 - x0) * j) / seg, y + tilt * (j / seg) + Math.sin(j * 1.7 + seed) * 0.6);
        ctx.lineTo(x1 - slant, y + h + tilt);
        for (let j = seg - 1; j >= 0; j--) ctx.lineTo(x0 - slant + ((x1 - x0) * j) / seg, y + h + tilt * (j / seg) + Math.sin(j * 2.3 + seed) * 0.6);
        ctx.closePath();
        ctx.fill();
        // 笔尾的颜料堆积：收笔处颜色略深
        if (lk >= 1) {
          ctx.globalAlpha = clamp01(alpha) * 0.35;
          ctx.fillRect(x1 - slant - 3, y + 1, 3, h - 1);
          ctx.globalAlpha = clamp01(alpha);
        }
      }
      break;
    }
    case 'stamp': {
      // 印章：落下时从 1.3 倍压到原大并轻微回弹；双圈 + 对勾，印泥边缘有缺墨的断口与零星墨点
      const land = k < 0.7 ? 1.3 - 0.36 * (k / 0.7) : 0.94 + 0.06 * ((k - 0.7) / 0.3);
      const rad = (radiusPx ?? clamp(Math.min(r.width, r.height) * 0.3, 16, 46)) * land;
      ctx.translate(p.x, p.y);
      ctx.rotate(-0.22 + rand() * 0.16);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // 外圈：分段描，随机留出两三道缺墨的断口
      ctx.lineWidth = Math.max(2.2, rad * 0.13);
      const gaps = [rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2];
      const sweep = Math.PI * 2 * Math.min(1, k * 1.4);
      // 同一条路径一次描边：半透明印泥在分段衔接处不会叠出深色珠点
      ctx.beginPath();
      let pen = false;
      for (let a = 0; a < sweep; a += 0.06) {
        const gap = gaps.some((g) => Math.abs(((a - g + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.07);
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad;
        if (gap) pen = false;
        else if (pen) ctx.lineTo(x, y);
        else {
          ctx.moveTo(x, y);
          pen = true;
        }
      }
      ctx.stroke();
      // 内圈
      if (k > 0.35) {
        ctx.lineWidth = Math.max(1, rad * 0.05);
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.8, 0, Math.PI * 2 * clamp01((k - 0.35) / 0.4));
        ctx.stroke();
      }
      // 对勾
      if (k > 0.5) {
        const ck = clamp01((k - 0.5) / 0.35);
        ctx.lineWidth = Math.max(2.4, rad * 0.16);
        ctx.beginPath();
        ctx.moveTo(-rad * 0.42, rad * 0.02);
        const mx = -rad * 0.12;
        const my = rad * 0.32;
        if (ck < 0.4) ctx.lineTo(-rad * 0.42 + (mx + rad * 0.42) * (ck / 0.4), rad * 0.02 + (my - rad * 0.02) * (ck / 0.4));
        else {
          ctx.lineTo(mx, my);
          const t = (ck - 0.4) / 0.6;
          ctx.lineTo(mx + (rad * 0.52 - mx) * t, my + (-rad * 0.36 - my) * t);
        }
        ctx.stroke();
      }
      // 印泥飞溅：外圈附近几粒小墨点
      if (k > 0.7) {
        for (let i = 0; i < 4; i++) {
          const a = rand() * Math.PI * 2;
          const d = rad * (1.12 + rand() * 0.18);
          ctx.beginPath();
          ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 0.8 + rand() * 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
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
    // 文字行换成相对平台左上角的偏移，印记跟着平台滚动；只留落在平台可见框里的行
    const textLines = kind === 'highlight' ? (o.lines ?? fx.ctx.world.domSandbox.textLines?.(id) ?? []) : [];
    const lines = textLines
      .filter((l) => l.y + l.height > r0.y && l.y < r0.y + r0.height && l.x + l.width > r0.x && l.x < r0.x + r0.width)
      .map((l) => ({ x: l.x - r0.x, y: l.y - r0.y, width: l.width, height: l.height }));
    const spec: WorldDecalSpec = {
      platformId: id,
      ttlSec: clamp(o.ttlSec ?? 8, 0.5, 120),
      render: (ctx, platformRect, ageSec, alpha) => drawDecal(ctx, kind, platformRect, rel, ageSec / drawSec, alpha, color, seed, lines, o.radiusPx),
    };
    fx.ctx.spawnDecal(spec);
    fx.sound(kind === 'stamp' ? 'stamp' : resp.sound, 0.35);
    await fx.ctx.waitSeconds(drawSec);
    return fx.outcome('overlay');
  }
}
