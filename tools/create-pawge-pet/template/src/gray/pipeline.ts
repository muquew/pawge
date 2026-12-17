import type { PetWorld, Rect2D, RenderPipeline, SlotSurfaces } from '@pawge/contracts';

type Frame = Parameters<RenderPipeline['render']>[0];

function union(a: Rect2D | null, b: Rect2D | null): Rect2D | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

function intersects(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * 灰盒自带的最小 2D 管线（蓝图 2.1、2.4 第 2 条、8.1）：
 * body 层先画接触阴影再画躯体，并按窥视/常前遮挡物擦除；fxUnder 画随页印记（裁剪到平台框）；
 * fxOver 画技能道具。没有效果时不申请效果层，交由槽位回收。
 */
export class BoxPipeline implements RenderPipeline {
  #surfaces: SlotSurfaces | null = null;
  /** 道具的包围盒在绘制后才知道，所以用上一帧的结果准备画布（首帧用整个可见区） */
  #propBounds: Rect2D | null = null;

  mount(surfaces: SlotSurfaces, _viewport: PetWorld['viewport']): { readonly gl: WebGL2RenderingContext | null } {
    this.#surfaces = surfaces;
    return { gl: null };
  }

  render(frame: Frame): void {
    const surfaces = this.#surfaces;
    if (!surfaces) return;
    this.#renderDecals(surfaces, frame);
    this.#renderBody(surfaces, frame);
    this.#renderProps(surfaces, frame);
  }

  dispose(): void {
    this.#surfaces = null;
    this.#propBounds = null;
  }

  #renderBody(surfaces: SlotSurfaces, frame: Frame): void {
    const { puppet, loco, snapshot, viewport } = frame;
    const paint = puppet.getPaintBounds();
    if (!paint || !puppet.render2D) return;
    const body = puppet.getBounds() ?? paint;
    const fade = Math.max(0, 1 - loco.groundDistancePx / 240);
    const rx = (body.width / 2) * (0.6 + 0.4 * fade);
    const ry = Math.max(2, rx * 0.22);
    const sy = loco.y + loco.groundDistancePx;
    const shadow: Rect2D = { x: loco.x - rx, y: sy - ry, width: rx * 2, height: ry * 2 };
    const ctx = surfaces.body.begin(union(paint, shadow) ?? paint) as CanvasRenderingContext2D;
    if (fade > 0) {
      ctx.save();
      ctx.globalAlpha = 0.22 * fade;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(loco.x, sy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    puppet.render2D(ctx, viewport);
    const erase = snapshot.occluders.filter((o) => (o.id === loco.peekOccluderId || o.alwaysFront) && intersects(o.rect, paint));
    if (erase.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      for (const o of erase) {
        ctx.beginPath();
        ctx.roundRect(o.rect.x, o.rect.y, o.rect.width, o.rect.height, o.borderRadius);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  #renderDecals(surfaces: SlotSurfaces, frame: Frame): void {
    const placed: Array<{ readonly item: Frame['decals'][number]; readonly rect: Rect2D }> = [];
    let bounds: Rect2D | null = null;
    for (const item of frame.decals) {
      const rect = frame.snapshot.platforms.find((p) => p.id === item.spec.platformId)?.rect;
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      placed.push({ item, rect });
      bounds = union(bounds, rect);
    }
    if (!bounds) return;
    const ctx = surfaces.acquire('fxUnder').begin(bounds) as CanvasRenderingContext2D;
    for (const { item, rect } of placed) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.width, rect.height);
      ctx.clip();
      item.spec.render(ctx, rect, item.ageSec, item.alpha);
      ctx.restore();
    }
  }

  #renderProps(surfaces: SlotSurfaces, frame: Frame): void {
    const layers = frame.props.filter((p) => p.renderForegroundProps !== undefined);
    if (layers.length === 0) {
      this.#propBounds = null;
      return;
    }
    const vp = frame.viewport.visible;
    const ctx = surfaces.acquire('fxOver').begin(this.#propBounds ?? vp) as CanvasRenderingContext2D;
    let next: Rect2D | null = null;
    for (const layer of layers) {
      ctx.save();
      next = union(next, layer.renderForegroundProps?.(ctx, frame.snapshot, frame.viewport) ?? null);
      ctx.restore();
    }
    this.#propBounds = next;
  }
}
