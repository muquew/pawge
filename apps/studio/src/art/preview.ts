/**
 * 预览引擎：一个 rAF 推进全部预览格子。每格一只独立的躯体实例与一张画布，
 * 脚底放在格子底部中线，按 80 / 120 / 240px 等目标身高设置 viewport.scale。
 */
import type { CharacterSpec, PuppetAdapter } from '@pawge/contracts';
import { cellViewport, createPuppetFor, previewInput, renderModeOf, type BackendAssets, type BackendId } from './backends.js';

export interface CellSpec {
  readonly key: string;
  readonly backend: BackendId;
  readonly pose: string;
  readonly expression: string;
  /** 目标身高（像素） */
  readonly size: number;
  readonly theme: 'light' | 'dark';
  readonly silhouette: boolean;
}

export const CELL_BG = { light: '#f7f8fb', dark: '#1d2230' } as const;

interface Cell {
  spec: CellSpec;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  puppet: PuppetAdapter;
  painted: boolean;
  /** 本机拿不到 WebGL2：3D 格子改画提示，不算作“画出了躯体” */
  unsupported: boolean;
}

/** 格子画布的逻辑尺寸：宽 2.2 倍身高（容得下变色龙这类横向长的角色）、高 1.5 倍身高 */
export function cellSize(size: number): { w: number; h: number } {
  return { w: Math.round(size * 2.2), h: Math.round(size * 1.5) };
}

export class PreviewEngine {
  readonly #cells = new Map<string, Cell>();
  #character: CharacterSpec;
  #assets: BackendAssets;
  #raf = 0;
  #t = 0;
  #last: number | null = null;
  playing = true;

  constructor(character: CharacterSpec, assets: BackendAssets) {
    this.#character = character;
    this.#assets = assets;
  }

  get assets(): BackendAssets {
    return this.#assets;
  }

  /** 预览时间（秒） */
  get time(): number {
    return this.#t;
  }

  /**
   * 时间轴拖动：暂停并把全部格子重放到 t（固定 1/120s 子步，与运行时一致），
   * 时间驱动的片段由躯体自己的片段时钟推进，只改输入里的 t 不够，必须从头重放。
   */
  seek(t: number): void {
    this.playing = false;
    const target = Math.max(0, t);
    const STEP = 1 / 120;
    this.#t = 0;
    for (const cell of this.#cells.values()) this.#rebuild(cell);
    while (this.#t < target - 1e-9) {
      const dt = Math.min(STEP, target - this.#t);
      this.#t += dt;
      for (const cell of this.#cells.values()) this.#advance(cell, dt);
    }
    for (const cell of this.#cells.values()) this.#frame(cell, 0);
  }

  /** 换资产（导入或编辑后）：重建受影响后端的全部格子 */
  setAssets(assets: BackendAssets, backends: ReadonlyArray<BackendId>): void {
    this.#assets = assets;
    for (const cell of this.#cells.values()) if (backends.includes(cell.spec.backend)) this.#rebuild(cell);
  }

  /** 换评审对象（角色与整套资产）：重建全部格子 */
  setSubject(character: CharacterSpec, assets: BackendAssets): void {
    this.#character = character;
    this.#assets = assets;
    for (const cell of this.#cells.values()) this.#rebuild(cell);
  }

  get character(): CharacterSpec {
    return this.#character;
  }

  attach(canvas: HTMLCanvasElement, spec: CellSpec): void {
    const prev = this.#cells.get(spec.key);
    if (prev?.canvas === canvas) {
      const rebuild = prev.spec.backend !== spec.backend || prev.spec.size !== spec.size || prev.spec.theme !== spec.theme;
      prev.spec = spec;
      if (rebuild) this.#rebuild(prev);
      return;
    }
    if (prev) this.detach(spec.key);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cell: Cell = { spec, canvas, ctx, puppet: this.#create(spec, canvas), painted: false, unsupported: false };
    this.#cells.set(spec.key, cell);
    this.#ensure();
  }

  detach(key: string): void {
    const cell = this.#cells.get(key);
    if (!cell) return;
    cell.puppet.dispose();
    this.#cells.delete(key);
  }

  /** 端到端用例：各格是否画出了不透明像素 */
  report(): Array<{ readonly key: string; readonly backend: BackendId; readonly size: number; readonly painted: boolean; readonly unsupported: boolean }> {
    return [...this.#cells.values()].map((c) => ({ key: c.spec.key, backend: c.spec.backend, size: c.spec.size, painted: c.painted, unsupported: c.unsupported }));
  }

  #gl: WebGL2RenderingContext | null | undefined;

  #glContext(): WebGL2RenderingContext | null {
    if (this.#gl === undefined || this.#gl?.isContextLost()) {
      const c = document.createElement('canvas');
      // 保留绘制缓冲：画完拷进各格 2D 画布时，不依赖浏览器在同一任务内尚未呈现（Firefox 与 Chromium 行为不同）
      this.#gl = c.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: true, preserveDrawingBuffer: true });
    }
    return this.#gl;
  }

  dispose(): void {
    cancelAnimationFrame(this.#raf);
    for (const key of [...this.#cells.keys()]) this.detach(key);
  }

  #create(spec: CellSpec, canvas: HTMLCanvasElement): PuppetAdapter {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { w, h } = cellSize(spec.size);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${String(w)}px`;
    canvas.style.height = `${String(h)}px`;
    const puppet = createPuppetFor(spec.backend, this.#character, this.#assets);
    const gl = renderModeOf(spec.backend) === 'webgl2' ? this.#glContext() : null;
    puppet.mount(cellViewport(w, h, spec.size / this.#character.heightPx, dpr, spec.theme), gl ?? undefined);
    return puppet;
  }

  #rebuild(cell: Cell): void {
    cell.puppet.dispose();
    cell.puppet = this.#create(cell.spec, cell.canvas);
    cell.painted = false;
  }

  #ensure(): void {
    if (this.#raf !== 0) return;
    const tick = (now: number): void => {
      this.#raf = requestAnimationFrame(tick);
      const dt = this.#last === null ? 1 / 60 : Math.min(0.1, (now - this.#last) / 1000);
      this.#last = now;
      if (this.playing) this.#t += dt;
      for (const cell of this.#cells.values()) this.#frame(cell, this.playing ? dt : 0);
    };
    this.#raf = requestAnimationFrame(tick);
  }

  #advance(cell: Cell, dt: number): void {
    const { spec, canvas } = cell;
    const { w, h } = cellSize(spec.size);
    const dpr = canvas.width / w;
    // 与渲染管线 Pass 1 一致：脚底原点吸附到整设备像素（像素后端靠它保证像素块无接缝）
    const snap = (v: number): number => Math.round(v * dpr) / dpr;
    cell.puppet.step(dt, previewInput(spec.pose, spec.expression, this.#t, snap(w / 2), snap(h - spec.size * 0.12), 1));
  }

  #frame(cell: Cell, dt: number): void {
    this.#advance(cell, dt);
    const { spec, ctx, canvas, puppet } = cell;
    const { w, h } = cellSize(spec.size);
    const dpr = canvas.width / w;
    const vp = cellViewport(w, h, spec.size / this.#character.heightPx, dpr, spec.theme);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (puppet.renderWebGL2) {
      // 3D 后端：全部格子共用一个离屏 WebGL2 画布，画完立即拷进本格的 2D 画布（同一任务内，无需保留绘制缓冲）
      const gl = this.#glContext();
      if (gl) {
        const glc = gl.canvas as HTMLCanvasElement;
        if (glc.width !== canvas.width || glc.height !== canvas.height) {
          glc.width = canvas.width;
          glc.height = canvas.height;
        }
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clearDepth(1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        puppet.renderWebGL2(gl, { x: 0, y: 0, width: w, height: h }, [], vp);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(glc, 0, 0);
      } else {
        cell.unsupported = true;
        ctx.fillStyle = spec.theme === 'dark' ? '#c9cfdb' : '#5a6070';
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('本机不支持 WebGL2', w / 2, h / 2);
      }
    } else {
      puppet.render2D?.(ctx, vp);
    }
    if (spec.silhouette) {
      // 剪影检查（蓝图 2.4）：只保留轮廓
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = spec.theme === 'dark' ? '#f7f8fb' : '#111';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (!cell.painted) cell.painted = hasInk(ctx, canvas);
  }
}

function hasInk(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): boolean {
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 16) if ((data[i] ?? 0) > 200) return true;
  return false;
}
