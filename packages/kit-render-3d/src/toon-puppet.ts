import type {
  CharacterSpec,
  ContactMarker,
  PetWorld,
  PhysicsChain,
  PhysicsChainFactory,
  PuppetAdapter,
  PuppetCapabilities,
  PuppetFrameInput,
  Rect2D,
} from '@pawge/contracts';
import { blendPose, copyPose, createPose, resetPose, sampleAnimation, type PoseBuffer } from './animation.js';
import { ClipClock, type ClipTiming } from './clip-clock.js';
import { createToonProgram, drawOccluders, QuadProgram, VERTEX_FLOATS, type ToonProgram } from './gl.js';
import { axisAngle, fromTRS, mat4, mul, type Mat4 } from './math.js';
import { loadToonModel, type ToonModel } from './model.js';
import { ExpressionBlender } from './shared/expression.js';
import { GazeAndTurnSolver } from './shared/gaze.js';
import { PaletteRemapper } from './shared/palette.js';

/** 低 FOV 相机（蓝图 8.2）：28° 视场，半角正切 */
export const CAMERA_FOV_DEG = 28;
const TAN_HALF_FOV = Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180);
/** 姿态切换的交叉淡化时长（秒） */
export const POSE_MIX_SEC = 0.12;
/** 默认在 Gait 驱动下播放的姿态 */
const GAIT_POSES = new Set<string>(['walk', 'run', 'climb']);
/** 冲量弹簧：与 2D 后端同一手感 */
const IMPULSE: Readonly<Record<'poke' | 'pet' | 'land' | 'startle', number>> = { poke: 2.2, pet: 0.9, land: 3, startle: -2.6 };
const SPRING_K = 220;
const SPRING_C = 14;
const SQUASH_MAX = 0.22;
/** 视空间光照方向（左上前方） */
const LIGHT: readonly [number, number, number] = (() => {
  const v = [-0.45, 0.7, 0.55];
  const l = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
  return [(v[0] ?? 0) / l, (v[1] ?? 0) / l, (v[2] ?? 0) / l] as const;
})();

export interface ToonGltfPuppetOptions {
  readonly character: CharacterSpec;
  /** 构建期内联的 .glb 字节，或已加载的共享模型（同一宠物的多个实例共享一个 ToonModel） */
  readonly model: ToonModel | ArrayBuffer | Uint8Array;
  /** 物理链工厂（宠物包注入 kit-motion 的 createVerletChain）；缺省时链骨骼只播放动画，没有二级运动 */
  readonly chainFactory?: PhysicsChainFactory | undefined;
  readonly random?: (() => number) | undefined;
}

interface PrimState {
  readonly vbo: Float32Array;
  /** 形态键叠加后的位置与法线（模型局部 / 绑定空间） */
  readonly mp: Float32Array;
  readonly mn: Float32Array;
  readonly ms: Float32Array;
  visible: boolean;
  material: number;
}

interface LiveChain {
  readonly bones: ReadonlyArray<number>;
  readonly chain: PhysicsChain;
  started: boolean;
}

interface GpuPrim {
  readonly vao: WebGLVertexArrayObject;
  readonly vbo: WebGLBuffer;
  readonly ibo: WebGLBuffer;
  readonly count: number;
}

interface GpuState {
  readonly gl: WebGL2RenderingContext;
  readonly toon: ToonProgram;
  readonly occluder: QuadProgram;
  readonly prims: ReadonlyArray<GpuPrim>;
  readonly white: WebGLTexture;
  readonly textures: Array<WebGLTexture | null>;
}

function isModel(v: ToonGltfPuppetOptions['model']): v is ToonModel {
  return typeof v === 'object' && 'primitives' in v && 'extras' in v;
}

function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * 3D 平面化躯体后端（蓝图 8.2）：glTF 2.0 模型经 CPU 蒙皮、形态键与低 FOV 像素对齐投影，
 * 在 body 层 WebGL2 上下文里以 2–3 阶 Toon 着色 + 平滑法线背面描边呈现 2D 观感。
 * 转身为连续偏航（turn: 'continuous'），视线驱动头部节点，物理链节映射到骨骼，拾取在投影三角形上做射线判定。
 */
export class ToonGltfPuppet implements PuppetAdapter {
  readonly capabilities: PuppetCapabilities;
  readonly model: ToonModel;
  /** 内联贴图解码完成（没有贴图时立即完成）；之前用材质底色绘制 */
  readonly ready: Promise<void>;

  readonly #character: CharacterSpec;
  readonly #opts: ToonGltfPuppetOptions;
  readonly #supported: ReadonlySet<string>;
  readonly #timings = new Map<string, ClipTiming>();
  readonly #listeners = new Set<(m: ContactMarker) => void>();
  readonly #clock = new ClipClock();
  readonly #gazeSolver: GazeAndTurnSolver;
  readonly #blender: ExpressionBlender;
  readonly #palette: PaletteRemapper;
  readonly #from: PoseBuffer;
  readonly #cur: PoseBuffer;
  readonly #out: PoseBuffer;
  readonly #globals: Mat4[];
  readonly #jointMats: Mat4[][];
  readonly #meshOfNode: number[];
  readonly #targetIndex: Array<ReadonlyMap<string, number>>;
  readonly #weights: Float32Array[];
  readonly #prims: PrimState[];
  readonly #ancestors: Int32Array[];
  readonly #restHeads: Float32Array;
  readonly #bitmaps: Array<ImageBitmap | null>;
  readonly #tmpM = mat4();
  readonly #tmpQ = new Float32Array(4);
  #viewport: PetWorld['viewport'] | null = null;
  #pose = '';
  #mixU = 1;
  #squash = 0;
  #squashVel = 0;
  #chains: LiveChain[] = [];
  #bounds: Rect2D | null = null;
  #paint: Rect2D | null = null;
  #gl: WebGL2RenderingContext | null = null;
  #gpu: GpuState | null = null;
  #disposed = false;
  #facing: -1 | 1 = 1;
  // 本帧投影参数
  #ox = 0;
  #oy = 0;
  #k = 1;
  #cy = 1;
  #dist = 1;
  #yawCos = 1;
  #yawSin = 0;
  #sxz = 1;
  #sy = 1;
  #tiltCos = 1;
  #tiltSin = 0;
  #near = 0;
  #range = 1;

  constructor(opts: ToonGltfPuppetOptions) {
    this.#opts = opts;
    this.#character = opts.character;
    const model = isModel(opts.model) ? opts.model : loadToonModel(opts.model);
    this.model = model;
    const ex = model.extras;
    const specPoses = new Set<string>(opts.character.poses);
    const specExpr = new Set<string>(opts.character.expressions);
    const specMarkers = new Set<string>(opts.character.markers);
    const poses = Object.keys(ex.clips).filter((p) => specPoses.has(p));
    this.#supported = new Set(poses);
    const markers = new Set<ContactMarker>();
    for (const [pose, c] of Object.entries(ex.clips)) {
      const anim = model.animations.get(c.animation);
      const timing: ClipTiming = {
        duration: anim?.duration ?? 0,
        loop: c.loop ?? true,
        drive: c.drive ?? (GAIT_POSES.has(pose) ? 'gait' : 'time'),
        speed: c.speed ?? 1,
        markers: c.markers ?? [],
      };
      this.#timings.set(pose, timing);
      if (specPoses.has(pose)) for (const m of timing.markers) if (specMarkers.has(m.marker)) markers.add(m.marker);
    }
    const expressions = ['neutral', ...Object.keys(ex.expressions ?? {}).filter((e) => e !== 'neutral')].filter((e) => specExpr.has(e));
    this.capabilities = {
      poses,
      expressions,
      markers: [...markers],
      turn: 'continuous',
      paletteOverride: model.materials.some((m) => m.token !== null),
    };
    this.#gazeSolver = new GazeAndTurnSolver({ random: opts.random });
    this.#blender = new ExpressionBlender({ random: opts.random });
    this.#palette = new PaletteRemapper(opts.character.palette);
    this.#from = createPose(model);
    this.#cur = createPose(model);
    this.#out = createPose(model);
    this.#globals = Array.from({ length: model.nodeCount }, () => mat4());
    this.#jointMats = model.skins.map((s) => s.joints.map(() => mat4()));
    this.#meshOfNode = new Array<number>(model.nodeCount).fill(-1);
    for (const p of model.primitives) this.#meshOfNode[p.node] = p.mesh;
    this.#targetIndex = model.meshDefaultWeights.map((_, mesh) => {
      const prim = model.primitives.find((p) => p.mesh === mesh);
      return new Map((prim?.targetNames ?? []).map((n, i) => [n, i] as const));
    });
    this.#weights = model.meshDefaultWeights.map((w) => Float32Array.from(w));
    this.#prims = model.primitives.map((p) => ({
      vbo: new Float32Array(p.vertexCount * VERTEX_FLOATS),
      mp: new Float32Array(p.vertexCount * 3),
      mn: new Float32Array(p.vertexCount * 3),
      ms: new Float32Array(p.vertexCount * 3),
      visible: true,
      material: p.material,
    }));
    this.#ancestors = model.primitives.map((p) => {
      const list: number[] = [];
      for (let k = p.node; k >= 0; k = model.parent[k] ?? -1) list.push(k);
      return Int32Array.from(list);
    });
    // 静止姿态骨骼头部位置（物理链节长度）
    resetPose(model, this.#out);
    this.#computeGlobals();
    this.#restHeads = new Float32Array(model.nodeCount * 3);
    this.#globals.forEach((g, i) => {
      this.#restHeads[i * 3] = g[12] ?? 0;
      this.#restHeads[i * 3 + 1] = g[13] ?? 0;
      this.#restHeads[i * 3 + 2] = g[14] ?? 0;
    });
    // 贴图：经 createImageBitmap(Blob) 解码内联字节，不经 URL
    this.#bitmaps = model.images.map(() => null);
    this.ready = Promise.all(
      model.images.map(async (img, i) => {
        if (typeof createImageBitmap !== 'function') return;
        const bmp = await createImageBitmap(new Blob([img.bytes.slice()], { type: img.mimeType }));
        if (this.#disposed) bmp.close();
        else this.#bitmaps[i] = bmp;
      }),
    ).then(() => undefined);
  }

  // —— PuppetAdapter ——

  mount(viewport: PetWorld['viewport'], gl?: WebGL2RenderingContext): void {
    this.#viewport = viewport;
    this.#disposed = false;
    if (gl && gl !== this.#gl) this.#releaseGpu();
    this.#gl = gl ?? this.#gl;
    this.#buildChains();
  }

  resize(viewport: PetWorld['viewport']): void {
    const rebuild = this.#viewport?.scale !== viewport.scale;
    this.#viewport = viewport;
    if (rebuild) this.#buildChains();
  }

  triggerImpulse(kind: 'poke' | 'pet' | 'land' | 'startle', intensity = 1): void {
    const k = Math.max(0, Math.min(2, intensity));
    this.#squashVel += IMPULSE[kind] * k;
    const s = this.#scale();
    for (const c of this.#chains) c.chain.impulse((kind === 'startle' ? 0 : -this.#facing) * 120 * s * k, (kind === 'land' ? 160 : -140) * s * k);
  }

  step(dt: number, input: PuppetFrameInput): void {
    if (this.#disposed) return;
    this.#facing = input.facing;
    const model = this.model;
    const pose = this.#resolvePose(input.pose);
    if (pose !== this.#pose) {
      copyPose(this.#out, this.#from);
      this.#mixU = this.#pose === '' ? 1 : 0;
      this.#pose = pose;
      this.#clock.start(this.#timings.get(pose) ?? { duration: 0, loop: true, drive: 'time', speed: 1, markers: [] }, input.gaitPhase);
    }
    const t = this.#clock.advance(dt, input.gaitPhase, (m) => {
      this.#emit(m);
    });
    resetPose(model, this.#cur);
    const anim = model.animations.get(model.extras.clips[pose]?.animation ?? '');
    if (anim) sampleAnimation(anim, t, this.#cur, this.#meshOfNode);
    this.#mixU = Math.min(1, this.#mixU + dt / POSE_MIX_SEC);
    if (this.#mixU < 1) blendPose(this.#from, this.#cur, this.#mixU * this.#mixU * (3 - 2 * this.#mixU), this.#out);
    else copyPose(this.#cur, this.#out);

    // 冲量弹簧
    const h = Math.min(dt, 1 / 30);
    this.#squashVel += (-SPRING_K * this.#squash - SPRING_C * this.#squashVel) * h;
    this.#squash = Math.max(-SQUASH_MAX, Math.min(SQUASH_MAX, this.#squash + this.#squashVel * h));

    // 视线、表情、色板
    const s = this.#scale();
    const heightPx = this.#character.heightPx * s;
    const gaze = this.#gazeSolver.step(dt, input, input.y - heightPx * 0.72, heightPx * 2.5, 'continuous');
    const expr = this.#blender.step(dt, this.#resolveExpression(input.expression), input.blinkMode);
    this.#palette.step(dt, this.capabilities.paletteOverride ? input.paletteOverride : null, this.#viewport?.theme ?? 'light');

    // 本帧投影参数
    this.#setupProjection(input, gaze.turn);
    this.#computeGlobals();
    this.#applyGaze(gaze.eyeX, gaze.eyeY);
    this.#stepChains(dt, input);
    this.#applyFace(expr.weights, expr.dominant, expr.eyeOpen);
    this.#skinAndProject();
  }

  renderWebGL2(gl: WebGL2RenderingContext, surfaceRect: Rect2D, activeOccluders: ReadonlyArray<{ readonly rect: Rect2D; readonly borderRadius: number }>, viewport: PetWorld['viewport']): void {
    if (this.#disposed || gl.isContextLost() || surfaceRect.width <= 0 || surfaceRect.height <= 0) return;
    const gpu = this.#ensureGpu(gl);
    drawOccluders(gl, gpu.occluder, surfaceRect, activeOccluders);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const { toon } = gpu;
    gl.useProgram(toon.program);
    gl.uniform4f(toon.u.u_rect, surfaceRect.x, surfaceRect.y, surfaceRect.width, surfaceRect.height);
    gl.uniform3f(toon.u.u_light, LIGHT[0], LIGHT[1], LIGHT[2]);
    gl.uniform1i(toon.u.u_bands, this.model.extras.bands ?? 3);
    gl.uniform1i(toon.u.u_tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    const shade = this.#palette.rgb('shade');
    gl.uniform3f(toon.u.u_shade, shade[0] / 255, shade[1] / 255, shade[2] / 255);

    // 上传本帧顶点
    this.#prims.forEach((p, i) => {
      const g = gpu.prims[i];
      if (!g || !p.visible) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, g.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, p.vbo);
    });

    // 躯体：不透明先画，半透明后画
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.uniform1f(toon.u.u_outline, 0);
    gl.uniform1f(toon.u.u_depthBias, 0);
    for (const pass of [false, true]) {
      this.#prims.forEach((p, i) => {
        const g = gpu.prims[i];
        const mat = this.model.materials[p.material];
        if (!g || !p.visible || !mat || mat.blend !== pass) return;
        if (mat.doubleSided) gl.disable(gl.CULL_FACE);
        else gl.enable(gl.CULL_FACE);
        const c = this.#materialColor(p.material);
        gl.uniform4f(toon.u.u_color, c[0], c[1], c[2], c[3]);
        gl.uniform1f(toon.u.u_shadeMix, mat.token === 'base' || mat.token === 'accent' ? 0.5 : 0);
        gl.uniform1i(toon.u.u_flat, mat.unlit ? 1 : 0);
        gl.bindTexture(gl.TEXTURE_2D, (mat.texture !== null ? gpu.textures[mat.texture] : null) ?? gpu.white);
        gl.depthMask(!mat.blend);
        gl.bindVertexArray(g.vao);
        gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
      });
    }
    gl.depthMask(true);

    // 平滑法线背面描边（倒置外壳）
    const outline = (this.model.extras.outlineWidthPx ?? 1.5) * (viewport.scale || 1);
    if (outline > 0) {
      const oc = this.#palette.rgb('outline');
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT);
      gl.uniform1f(toon.u.u_outline, outline);
      gl.uniform1f(toon.u.u_depthBias, 0.004);
      gl.uniform4f(toon.u.u_color, oc[0] / 255, oc[1] / 255, oc[2] / 255, 1);
      gl.uniform1f(toon.u.u_shadeMix, 0);
      gl.uniform1i(toon.u.u_flat, 1);
      gl.bindTexture(gl.TEXTURE_2D, gpu.white);
      this.#prims.forEach((p, i) => {
        const g = gpu.prims[i];
        const mat = this.model.materials[p.material];
        if (!g || !p.visible || !mat || mat.doubleSided || mat.blend) return;
        gl.bindVertexArray(g.vao);
        gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
      });
      gl.cullFace(gl.BACK);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.CULL_FACE);
  }

  /** 射线拾取：视线方向即屏幕法向，命中任一可见投影三角形即命中（与绘制使用同一组 CPU 顶点） */
  hitTest(x: number, y: number): boolean {
    const paint = this.#paint;
    if (!paint || x < paint.x || y < paint.y || x > paint.x + paint.width || y > paint.y + paint.height) return false;
    for (let i = 0; i < this.#prims.length; i++) {
      const p = this.#prims[i];
      const prim = this.model.primitives[i];
      if (!p || !prim || !p.visible) continue;
      const v = p.vbo;
      const idx = prim.indices;
      for (let t = 0; t + 2 < idx.length; t += 3) {
        const a = (idx[t] ?? 0) * VERTEX_FLOATS;
        const b = (idx[t + 1] ?? 0) * VERTEX_FLOATS;
        const c = (idx[t + 2] ?? 0) * VERTEX_FLOATS;
        if (pointInTriangle(x, y, v[a] ?? 0, v[a + 1] ?? 0, v[b] ?? 0, v[b + 1] ?? 0, v[c] ?? 0, v[c + 1] ?? 0)) return true;
      }
    }
    return false;
  }

  getBounds(): Rect2D | null {
    return this.#bounds;
  }

  getPaintBounds(): Rect2D | null {
    return this.#paint;
  }

  onMarker(cb: (marker: ContactMarker) => void): () => void {
    this.#listeners.add(cb);
    return () => {
      this.#listeners.delete(cb);
    };
  }

  dispose(): void {
    this.#disposed = true;
    this.#releaseGpu();
    this.#gl = null;
    this.#listeners.clear();
    for (const b of this.#bitmaps) b?.close();
    this.#bitmaps.fill(null);
  }

  // —— 诊断 ——

  /** 当前实际播放的姿态 */
  get pose(): string {
    return this.#pose;
  }

  /** 节点当前的屏幕投影位置（Studio 与测试用）；节点不存在时返回 null */
  nodeScreenPosition(name: string): { readonly x: number; readonly y: number } | null {
    const i = this.model.nodeByName.get(name);
    const g = i === undefined ? undefined : this.#globals[i];
    if (!g) return null;
    const out = new Float32Array(3);
    this.#project(g[12] ?? 0, g[13] ?? 0, g[14] ?? 0, out, true);
    return { x: out[0] ?? 0, y: out[1] ?? 0 };
  }

  // —— 内部 ——

  #scale(): number {
    return this.#viewport?.scale ?? 1;
  }

  #emit(m: ContactMarker): void {
    if (!this.capabilities.markers.includes(m)) return;
    for (const l of this.#listeners) l(m);
  }

  #resolvePose(pose: string): string {
    const seen = new Set<string>();
    let cur: string | undefined = pose;
    while (cur !== undefined && !seen.has(cur)) {
      if (this.#supported.has(cur)) return cur;
      seen.add(cur);
      cur = this.#character.fallback[cur];
    }
    return this.#supported.has('idle') ? 'idle' : (this.capabilities.poses[0] ?? '');
  }

  #resolveExpression(expr: string): string {
    const supported = this.capabilities.expressions;
    const seen = new Set<string>();
    let cur: string | undefined = expr;
    while (cur !== undefined && !seen.has(cur)) {
      if (supported.includes(cur)) return cur;
      seen.add(cur);
      cur = this.#character.fallback[cur];
    }
    return 'neutral';
  }

  #setupProjection(input: PuppetFrameInput, turn: number): void {
    const ex = this.model.extras;
    const s = this.#scale();
    const dpr = this.#viewport?.dpr ?? 1;
    // 视口像素对齐：原点吸附到设备像素
    this.#ox = Math.round(input.x * dpr) / dpr;
    this.#oy = Math.round(input.y * dpr) / dpr;
    this.#k = (this.#character.heightPx * s) / ex.heightUnits;
    this.#cy = ex.heightUnits / 2;
    this.#dist = this.#cy / TAN_HALF_FOV;
    const yaw = turn * (Math.PI / 2) * (ex.turnYawScale ?? 1) + (ex.forwardYaw ?? 0);
    this.#yawCos = Math.cos(yaw);
    this.#yawSin = Math.sin(yaw);
    const v = this.#squash;
    this.#sy = input.squashStretch.sy * (1 - v);
    this.#sxz = input.squashStretch.sx * (1 + v * 0.6);
    this.#tiltCos = Math.cos(input.squashStretch.tiltRad);
    this.#tiltSin = Math.sin(input.squashStretch.tiltRad);
    const r = this.model.radius * 1.5 * Math.max(1, this.#sxz, this.#sy);
    this.#near = this.#dist - r;
    this.#range = 2 * r;
  }

  /** 模型空间点 → 屏幕（CSS px）与深度（NDC）；tilt 为 false 时给出不含倾斜的碰撞坐标 */
  #project(x: number, y: number, z: number, out: Float32Array, tilt: boolean): void {
    const px = x * this.#sxz;
    const py = y * this.#sy;
    const pz = z * this.#sxz;
    const X = px * this.#yawCos + pz * this.#yawSin;
    const Z = -px * this.#yawSin + pz * this.#yawCos;
    const zc = Math.max(this.#dist * 0.25, this.#dist - Z);
    const f = (this.#dist / zc) * this.#k;
    // 视线与地面齐平：地面（y = 0）上的点无论前后都恰好投影在输入的地面线上，脚底不会因透视浮起或下沉
    let dx = X * f;
    let dy = -py * f;
    if (tilt) {
      const rx = dx * this.#tiltCos - dy * this.#tiltSin;
      const ry = dx * this.#tiltSin + dy * this.#tiltCos;
      dx = rx;
      dy = ry;
    }
    out[0] = this.#ox + dx;
    out[1] = this.#oy + dy;
    out[2] = Math.max(-0.98, Math.min(0.98, ((zc - this.#near) / this.#range) * 1.96 - 0.98));
  }

  #computeGlobals(): void {
    const m = this.model;
    const local = this.#tmpM;
    for (const i of m.order) {
      fromTRS(local, this.#out.t[i] ?? [0, 0, 0], this.#out.r[i] ?? [0, 0, 0, 1], this.#out.s[i] ?? [1, 1, 1]);
      const g = this.#globals[i];
      if (!g) continue;
      const p = m.parent[i] ?? -1;
      if (p >= 0) mul(g, this.#globals[p] ?? local, local);
      else g.set(local);
    }
  }

  /** 绕模型空间轴、以 pivot 为中心旋转节点及其子树的全局矩阵 */
  #rotateSubtree(node: number, px: number, py: number, pz: number, ax: number, ay: number, az: number, angle: number): void {
    if (Math.abs(angle) < 1e-6) return;
    const q = axisAngle(this.#tmpQ, ax, ay, az, angle);
    const r = fromTRS(this.#tmpM, [0, 0, 0], q, [1, 1, 1]);
    // M = T(p) · R · T(-p)
    r[12] = px - ((r[0] ?? 0) * px + (r[4] ?? 0) * py + (r[8] ?? 0) * pz);
    r[13] = py - ((r[1] ?? 0) * px + (r[5] ?? 0) * py + (r[9] ?? 0) * pz);
    r[14] = pz - ((r[2] ?? 0) * px + (r[6] ?? 0) * py + (r[10] ?? 0) * pz);
    for (const k of this.model.subtree[node] ?? []) {
      const g = this.#globals[k];
      if (g) mul(g, r, g);
    }
  }

  #applyGaze(eyeX: number, eyeY: number): void {
    const gz = this.model.extras.gaze;
    if (!gz) return;
    const node = this.model.nodeByName.get(gz.node);
    const g = node === undefined ? undefined : this.#globals[node];
    if (node === undefined || !g) return;
    const yaw = eyeX * (gz.maxYawRad ?? 0.45);
    const pitch = eyeY * (gz.maxPitchRad ?? 0.3);
    const px = g[12] ?? 0;
    const py = g[13] ?? 0;
    const pz = g[14] ?? 0;
    this.#rotateSubtree(node, px, py, pz, 1, 0, 0, pitch);
    this.#rotateSubtree(node, px, py, pz, 0, 1, 0, yaw);
  }

  #buildChains(): void {
    const factory = this.#opts.chainFactory;
    this.#chains = [];
    if (!factory) return;
    const s = this.#scale();
    const k = (this.#character.heightPx * s) / this.model.extras.heightUnits;
    for (const c of this.model.extras.chains ?? []) {
      const bones = c.bones.map((b) => this.model.nodeByName.get(b) ?? -1);
      if (bones.some((b) => b < 0)) continue;
      let len = 0;
      for (let i = 1; i < bones.length; i++) {
        const a = (bones[i - 1] ?? 0) * 3;
        const b = (bones[i] ?? 0) * 3;
        len += Math.hypot((this.#restHeads[b] ?? 0) - (this.#restHeads[a] ?? 0), (this.#restHeads[b + 1] ?? 0) - (this.#restHeads[a + 1] ?? 0), (this.#restHeads[b + 2] ?? 0) - (this.#restHeads[a + 2] ?? 0));
      }
      const segments = bones.length - 1;
      this.#chains.push({
        bones,
        started: false,
        chain: factory({
          segments,
          segmentLengthPx: Math.max(1, (len / segments) * k),
          restAngleRad: c.restAngleRad ?? 0,
          stiffness: c.stiffness ?? 0.25,
          damping: c.damping ?? 0.9,
          gravityScale: (c.gravityScale ?? 0.35) * s,
          maxBendRad: c.maxBendRad ?? 0.6,
        }),
      });
    }
  }

  #stepChains(dt: number, input: PuppetFrameInput): void {
    if (this.#chains.length === 0) return;
    const a = new Float32Array(3);
    const b = new Float32Array(3);
    // 视线方向（相机 +Z）在模型空间中的轴
    const ax = -this.#yawSin;
    const az = this.#yawCos;
    const head = (node: number, out: Float32Array): void => {
      const g = this.#globals[node];
      this.#project(g?.[12] ?? 0, g?.[13] ?? 0, g?.[14] ?? 0, out, true);
    };
    for (const live of this.#chains) {
      const b0 = live.bones[0] ?? 0;
      const b1 = live.bones[1] ?? 0;
      head(b0, a);
      head(b1, b);
      const root = { x: a[0] ?? 0, y: a[1] ?? 0, angleRad: Math.atan2((b[1] ?? 0) - (a[1] ?? 0), (b[0] ?? 0) - (a[0] ?? 0)) };
      if (!live.started) {
        live.chain.reset(root);
        live.started = true;
      } else live.chain.step(dt, root, input.chainMoodScale);
      for (let i = 0; i + 1 < live.bones.length; i++) {
        const bi = live.bones[i] ?? 0;
        head(bi, a);
        head(live.bones[i + 1] ?? 0, b);
        const current = Math.atan2((b[1] ?? 0) - (a[1] ?? 0), (b[0] ?? 0) - (a[0] ?? 0));
        const target = live.chain.angles[i];
        if (target === undefined) continue;
        const delta = wrapAngle(target - current);
        const g = this.#globals[bi];
        // 屏幕 y 向下：屏幕角增加 Δ 对应绕视线轴旋转 -Δ
        if (g) this.#rotateSubtree(bi, g[12] ?? 0, g[13] ?? 0, g[14] ?? 0, ax, 0, az, -delta);
      }
    }
  }

  #applyFace(weights: ReadonlyMap<string, number>, dominant: string, eyeOpen: number): void {
    const ex = this.model.extras;
    // 形态键：动画权重 + 表情权重 + 眨眼
    this.#weights.forEach((w, mesh) => {
      const src = this.#out.w[mesh];
      if (src) w.set(src);
    });
    const addMorphs = (morphs: Readonly<Record<string, number>> | undefined, amount: number): void => {
      if (!morphs || amount <= 0) return;
      for (const [name, value] of Object.entries(morphs)) {
        this.#targetIndex.forEach((map, mesh) => {
          const ti = map.get(name);
          const w = this.#weights[mesh];
          if (ti !== undefined && w) w[ti] = (w[ti] ?? 0) + value * amount;
        });
      }
    };
    for (const [name, amount] of weights) addMorphs(ex.expressions?.[name]?.morphs, amount);
    // 睡觉姿态始终闭眼（与 2D 后端一致）
    const closed = isSleepPose(this.#character, this.#pose) ? 1 : 1 - eyeOpen;
    addMorphs(ex.blink?.morphs, closed);

    // 显隐与材质替换：按主导表情（以及闭眼过半时的眨眼）
    const hidden = new Set(this.model.defaultHidden);
    const swaps = new Map<number, number>();
    const applyFace = (face: (typeof ex)['blink']): void => {
      if (!face) return;
      for (const nm of face.show ?? []) {
        const i = this.model.nodeByName.get(nm);
        if (i !== undefined) hidden.delete(i);
      }
      for (const nm of face.hide ?? []) {
        const i = this.model.nodeByName.get(nm);
        if (i !== undefined) hidden.add(i);
      }
      for (const [from, to] of Object.entries(face.materials ?? {})) {
        const a = this.model.materialByName.get(from);
        const b = this.model.materialByName.get(to);
        if (a !== undefined && b !== undefined) swaps.set(a, b);
      }
    };
    applyFace(ex.expressions?.[dominant]);
    if (closed >= 0.5) applyFace(ex.blink);
    this.#prims.forEach((p, i) => {
      const anc = this.#ancestors[i] ?? new Int32Array(0);
      p.visible = !anc.some((n) => hidden.has(n));
      const base = this.model.primitives[i]?.material ?? 0;
      p.material = swaps.get(base) ?? base;
    });
  }

  #skinAndProject(): void {
    const m = this.model;
    // 关节矩阵
    m.skins.forEach((skin, si) => {
      const mats = this.#jointMats[si];
      if (!mats) return;
      skin.joints.forEach((j, ji) => {
        const out = mats[ji];
        if (out) mul(out, this.#globals[j] ?? out, skin.inverseBind[ji] ?? out);
      });
    });
    const outlinePad = (m.extras.outlineWidthPx ?? 1.5) * this.#scale() + 1;
    let bx0 = Infinity;
    let by0 = Infinity;
    let bx1 = -Infinity;
    let by1 = -Infinity;
    let px0 = Infinity;
    let py0 = Infinity;
    let px1 = -Infinity;
    let py1 = -Infinity;
    const scr = new Float32Array(3);
    const blend = new Float32Array(12);
    const yc = this.#yawCos;
    const ys = this.#yawSin;

    m.primitives.forEach((prim, pi) => {
      const st = this.#prims[pi];
      if (!st?.visible) return;
      const n = prim.vertexCount;
      const accessory = m.materials[prim.material]?.accessory === true;
      // 形态键
      const w = this.#weights[prim.mesh];
      st.mp.set(prim.positions);
      st.mn.set(prim.normals);
      st.ms.set(prim.smoothNormals);
      if (w) {
        prim.targets.forEach((t, ti) => {
          const wt = w[ti] ?? 0;
          if (wt === 0) return;
          if (t.position) for (let i = 0; i < n * 3; i++) st.mp[i] = (st.mp[i] ?? 0) + (t.position[i] ?? 0) * wt;
          if (t.normal) for (let i = 0; i < n * 3; i++) st.mn[i] = (st.mn[i] ?? 0) + (t.normal[i] ?? 0) * wt;
        });
      }
      const nodeG = this.#globals[prim.node];
      const mats = prim.skin === null ? null : this.#jointMats[prim.skin];
      const vbo = st.vbo;
      for (let v = 0; v < n; v++) {
        // 每顶点的混合矩阵（3×4），非蒙皮时为节点全局矩阵
        if (mats && prim.joints && prim.weights) {
          blend.fill(0);
          for (let k = 0; k < 4; k++) {
            const wk = prim.weights[v * 4 + k] ?? 0;
            if (wk === 0) continue;
            const jm = mats[prim.joints[v * 4 + k] ?? 0];
            if (!jm) continue;
            for (let c = 0; c < 4; c++) {
              blend[c * 3] = (blend[c * 3] ?? 0) + (jm[c * 4] ?? 0) * wk;
              blend[c * 3 + 1] = (blend[c * 3 + 1] ?? 0) + (jm[c * 4 + 1] ?? 0) * wk;
              blend[c * 3 + 2] = (blend[c * 3 + 2] ?? 0) + (jm[c * 4 + 2] ?? 0) * wk;
            }
          }
        } else {
          for (let c = 0; c < 4; c++) {
            blend[c * 3] = nodeG?.[c * 4] ?? 0;
            blend[c * 3 + 1] = nodeG?.[c * 4 + 1] ?? 0;
            blend[c * 3 + 2] = nodeG?.[c * 4 + 2] ?? 0;
          }
        }
        const x = st.mp[v * 3] ?? 0;
        const y = st.mp[v * 3 + 1] ?? 0;
        const z = st.mp[v * 3 + 2] ?? 0;
        const wx = (blend[0] ?? 0) * x + (blend[3] ?? 0) * y + (blend[6] ?? 0) * z + (blend[9] ?? 0);
        const wy = (blend[1] ?? 0) * x + (blend[4] ?? 0) * y + (blend[7] ?? 0) * z + (blend[10] ?? 0);
        const wz = (blend[2] ?? 0) * x + (blend[5] ?? 0) * y + (blend[8] ?? 0) * z + (blend[11] ?? 0);
        const o = v * VERTEX_FLOATS;
        this.#project(wx, wy, wz, scr, true);
        vbo[o] = scr[0] ?? 0;
        vbo[o + 1] = scr[1] ?? 0;
        vbo[o + 2] = scr[2] ?? 0;
        // 法线 → 视空间（偏航）
        const nx0 = st.mn[v * 3] ?? 0;
        const ny0 = st.mn[v * 3 + 1] ?? 0;
        const nz0 = st.mn[v * 3 + 2] ?? 0;
        const nx = (blend[0] ?? 0) * nx0 + (blend[3] ?? 0) * ny0 + (blend[6] ?? 0) * nz0;
        const ny = (blend[1] ?? 0) * nx0 + (blend[4] ?? 0) * ny0 + (blend[7] ?? 0) * nz0;
        const nz = (blend[2] ?? 0) * nx0 + (blend[5] ?? 0) * ny0 + (blend[8] ?? 0) * nz0;
        vbo[o + 3] = nx * yc + nz * ys;
        vbo[o + 4] = ny;
        vbo[o + 5] = -nx * ys + nz * yc;
        // 平滑法线 → 屏幕外扩方向（y 向下，含倾斜）
        const sx0 = st.ms[v * 3] ?? 0;
        const sy0 = st.ms[v * 3 + 1] ?? 0;
        const sz0 = st.ms[v * 3 + 2] ?? 0;
        const snx = (blend[0] ?? 0) * sx0 + (blend[3] ?? 0) * sy0 + (blend[6] ?? 0) * sz0;
        const sny = (blend[1] ?? 0) * sx0 + (blend[4] ?? 0) * sy0 + (blend[7] ?? 0) * sz0;
        const snz = (blend[2] ?? 0) * sx0 + (blend[5] ?? 0) * sy0 + (blend[8] ?? 0) * sz0;
        const ex = snx * yc + snz * ys;
        const ey = -sny;
        const el = Math.hypot(ex, ey);
        const ux = el > 1e-4 ? ex / el : 0;
        const uy = el > 1e-4 ? ey / el : 0;
        vbo[o + 6] = ux * this.#tiltCos - uy * this.#tiltSin;
        vbo[o + 7] = ux * this.#tiltSin + uy * this.#tiltCos;
        vbo[o + 8] = prim.uvs?.[v * 2] ?? 0;
        vbo[o + 9] = prim.uvs?.[v * 2 + 1] ?? 0;
        // 绘制盒（含倾斜）与碰撞盒（不含倾斜、不含物理链）
        const sx = scr[0] ?? 0;
        const sy = scr[1] ?? 0;
        if (sx < px0) px0 = sx;
        if (sx > px1) px1 = sx;
        if (sy < py0) py0 = sy;
        if (sy > py1) py1 = sy;
        if (prim.chainVertex[v] !== 1 && !accessory) {
          this.#project(wx, wy, wz, scr, false);
          const ux2 = scr[0] ?? 0;
          const uy2 = scr[1] ?? 0;
          if (ux2 < bx0) bx0 = ux2;
          if (ux2 > bx1) bx1 = ux2;
          if (uy2 < by0) by0 = uy2;
          if (uy2 > by1) by1 = uy2;
        }
      }
    });
    if (!Number.isFinite(px0)) {
      this.#bounds = null;
      this.#paint = null;
      return;
    }
    const bounds: Rect2D = Number.isFinite(bx0) ? { x: bx0, y: by0, width: bx1 - bx0, height: by1 - by0 } : { x: px0, y: py0, width: px1 - px0, height: py1 - py0 };
    const l = Math.min(px0 - outlinePad, bounds.x);
    const t = Math.min(py0 - outlinePad, bounds.y);
    const r = Math.max(px1 + outlinePad, bounds.x + bounds.width);
    const b = Math.max(py1 + outlinePad, bounds.y + bounds.height);
    this.#bounds = bounds;
    this.#paint = { x: l, y: t, width: r - l, height: b - t };
  }

  #materialColor(index: number): readonly [number, number, number, number] {
    const mat = this.model.materials[index];
    if (!mat) return [1, 1, 1, 1];
    if (mat.token === null) return mat.color;
    const c = this.#palette.rgb(mat.token);
    return [c[0] / 255, c[1] / 255, c[2] / 255, mat.color[3]];
  }

  #ensureGpu(gl: WebGL2RenderingContext): GpuState {
    const cur = this.#gpu;
    // 上下文恢复后旧对象全部失效：isProgram 返回 false 即整体重建
    if (cur?.gl === gl && gl.isProgram(cur.toon.program)) {
      this.#syncTextures(cur);
      return cur;
    }
    this.#gpu = null;
    const toon = createToonProgram(gl);
    const occluder = new QuadProgram(gl, 'occluder');
    const prims = this.model.primitives.map((p, i): GpuPrim => {
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      const ibo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.#prims[i]?.vbo ?? new Float32Array(0), gl.DYNAMIC_DRAW);
      const stride = VERTEX_FLOATS * 4;
      const attr = (loc: number, size: number, offset: number): void => {
        if (loc < 0) return;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset * 4);
      };
      attr(toon.attribs.pos, 3, 0);
      attr(toon.attribs.normal, 3, 3);
      attr(toon.attribs.offset, 2, 6);
      attr(toon.attribs.uv, 2, 8);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, vbo, ibo, count: p.indices.length };
    });
    const white = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.of(255, 255, 255, 255));
    const state: GpuState = { gl, toon, occluder, prims, white, textures: this.model.images.map(() => null) };
    this.#gpu = state;
    this.#gl = gl;
    this.#syncTextures(state);
    return state;
  }

  #syncTextures(state: GpuState): void {
    const gl = state.gl;
    this.#bitmaps.forEach((bmp, i) => {
      if (!bmp || state.textures[i]) return;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      state.textures[i] = tex;
    });
  }

  #releaseGpu(): void {
    const g = this.#gpu;
    this.#gpu = null;
    if (!g || g.gl.isContextLost()) return;
    const gl = g.gl;
    gl.deleteProgram(g.toon.program);
    g.occluder.dispose(gl);
    for (const p of g.prims) {
      gl.deleteVertexArray(p.vao);
      gl.deleteBuffer(p.vbo);
      gl.deleteBuffer(p.ibo);
    }
    gl.deleteTexture(g.white);
    for (const t of g.textures) if (t) gl.deleteTexture(t);
  }
}

function pointInTriangle(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

export function createToonGltfPuppet(opts: ToonGltfPuppetOptions): ToonGltfPuppet {
  return new ToonGltfPuppet(opts);
}

/** 是否为睡眠类姿态：`sleep` 本身或沿 fallback 回退到 `sleep` 的私有姿态（与 kit-render-2d 的同名函数一致） */
function isSleepPose(character: CharacterSpec, pose: string): boolean {
  let p: string | undefined = pose;
  for (let i = 0; i < 4 && p !== undefined; i++) {
    if (p === 'sleep') return true;
    p = character.fallback[p];
  }
  return false;
}
