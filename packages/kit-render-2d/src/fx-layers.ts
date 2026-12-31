import type { PageSnapshot, PetWorld, Rect2D, RenderPipeline, SlotSurface, SlotSurfaces } from '@pawge/contracts';
import { intersects, union } from './geometry.js';
import type { ParticlePool } from './particles.js';

export type RenderFrame = Parameters<RenderPipeline['render']>[0];
export type Occluder = PageSnapshot['occluders'][number];

/**
 * 与本层矩形相交的吸顶遮挡体（alwaysFront，如 fixed 顶栏）做 destination-out 圆角擦除并复位 source-over
 * （蓝图 8.1 Pass 5），使躯体、长舌头、半空字块穿过吸顶栏下方时被真实遮挡。
 * strength 是擦掉几成：1 擦干净，0 不擦。
 */
export function eraseOccluders(ctx: CanvasRenderingContext2D, layerRect: Rect2D, occluders: ReadonlyArray<Occluder>, filter: (o: Occluder) => boolean, strength = 1): void {
  if (strength <= 0) return;
  let opened = false;
  for (const o of occluders) {
    if (!filter(o) || !intersects(o.rect, layerRect)) continue;
    if (!opened) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = strength;
      ctx.fillStyle = '#000';
      opened = true;
    }
    ctx.beginPath();
    ctx.roundRect(o.rect.x, o.rect.y, o.rect.width, o.rect.height, o.borderRadius);
    ctx.fill();
  }
  if (opened) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }
}

export interface FxLayersOptions {
  /** 近景粒子池；由宠物组装时创建并同时交给技能使用 */
  readonly particles?: ParticlePool | undefined;
  /** 粒子步进用的时钟（毫秒），默认 performance.now；RenderPipeline.render 不带 dt */
  readonly now?: (() => number) | undefined;
}

/**
 * fxUnder / fxOver 两层的共享绘制逻辑（蓝图 8.1 Pass 2、Pass 4、Pass 5）。
 * 2D 管线直接使用；3D 管线以构造参数接收它（createWebGLBodyPipeline({ fx: createFxLayers() })），工具包之间因此无需互引。
 */
export interface FxLayers {
  readonly particles: ParticlePool | null;
  /** Pass 2：随页驻留印记（裁剪到目标平台框）；池空时不申请层，上一帧还有的当帧擦掉 */
  renderUnder(surfaces: SlotSurfaces, frame: RenderFrame): void;
  /** Pass 4：技能前景道具与近景粒子；无内容时不申请层，上一帧还有的当帧擦掉 */
  renderOver(surfaces: SlotSurfaces, frame: RenderFrame): void;
  dispose(): void;
}

export function createFxLayers(opts: FxLayersOptions = {}): FxLayers {
  const particles = opts.particles ?? null;
  const now = opts.now ?? ((): number => performance.now());
  /** 道具包围盒在绘制之后才知道：用上一帧的结果准备画布，首帧用整个可见区 */
  let propBounds: Rect2D | null = null;
  let lastMs: number | null = null;
  /** 上一帧画过东西的画布和范围；null：上面什么也没有 */
  const drawn: Record<'fxUnder' | 'fxOver', { readonly surface: SlotSurface; readonly at: Rect2D } | null> = { fxUnder: null, fxOver: null };
  const begin = (surfaces: SlotSurfaces, name: 'fxUnder' | 'fxOver', at: Rect2D): readonly [CanvasRenderingContext2D, SlotSurface] => {
    const surface = surfaces.acquire(name);
    drawn[name] = { surface, at };
    return [surface.begin(at) as CanvasRenderingContext2D, surface];
  };
  /** 没东西可画了，把上一帧的擦掉。画布要过 200 ms 才回收，不擦的话伸出去的丝带、举着的镜子还挂在半空，宠物早被拎走了。不用重新申请：那块画布这就该回收了 */
  const wipe = (name: 'fxUnder' | 'fxOver'): void => {
    const last = drawn[name];
    drawn[name] = null;
    last?.surface.begin(last.at);
  };

  const layerRect = (s: SlotSurface): Rect2D => s.rect;

  return {
    particles,
    renderUnder(surfaces, frame) {
      const placed: Array<{ readonly item: RenderFrame['decals'][number]; readonly rect: Rect2D }> = [];
      let bounds: Rect2D | null = null;
      for (const item of frame.decals) {
        // 上沿歪着的照外框（和印记记位置时同一个），不照宠物脚下的高低：不然它一走动，字上划的线跟着上下跑
        const { platforms, ledges } = frame.snapshot;
        const rect = (ledges?.find((q) => q.id === item.spec.platformId && q.topLine !== undefined) ?? platforms.find((p) => p.id === item.spec.platformId))?.rect;
        if (!rect || rect.width <= 0 || rect.height <= 0) continue;
        placed.push({ item, rect });
        bounds = union(bounds, rect);
      }
      if (!bounds) {
        wipe('fxUnder');
        return;
      }
      const [ctx, layer] = begin(surfaces, 'fxUnder', bounds);
      for (const { item, rect } of placed) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(rect.x, rect.y, rect.width, rect.height);
        ctx.clip();
        item.spec.render(ctx, rect, item.ageSec, item.alpha);
        ctx.restore();
      }
      eraseOccluders(ctx, layerRect(layer), frame.snapshot.occluders, (o) => o.alwaysFront);
    },
    renderOver(surfaces, frame) {
      const t = now();
      const dt = lastMs === null ? 0 : Math.min(1 / 15, Math.max(0, (t - lastMs) / 1000));
      lastMs = t;
      particles?.step(dt);
      const layers = frame.props.filter((p) => p.renderForegroundProps !== undefined);
      const hasParticles = (particles?.alive ?? 0) > 0;
      if (layers.length === 0 && !hasParticles) {
        propBounds = null;
        wipe('fxOver');
        return;
      }
      const vp: PetWorld['viewport']['visible'] = frame.viewport.visible;
      const [ctx, layer] = begin(surfaces, 'fxOver', propBounds ?? vp);
      let next: Rect2D | null = null;
      for (const l of layers) {
        ctx.save();
        next = union(next, l.renderForegroundProps?.(ctx, frame.snapshot, frame.viewport) ?? null);
        ctx.restore();
      }
      if (particles && hasParticles) {
        ctx.save();
        next = union(next, particles.render(ctx));
        ctx.restore();
      }
      propBounds = next;
      eraseOccluders(ctx, layerRect(layer), frame.snapshot.occluders, (o) => o.alwaysFront);
    },
    dispose() {
      propBounds = null;
      drawn.fxUnder = drawn.fxOver = null;
      lastMs = null;
      particles?.clear();
    },
  };
}
