import type { ContactMarker, PuppetFrameInput } from '@pawge/contracts';
import type { PaletteToken } from '../../palette.js';
import { affine, applyX, applyY, invert, multiply, setTRS, type Affine } from '../affine.js';
import { ClipClock, type ClipTiming } from '../clip-clock.js';
import { flattenPoints, parsePath, tracePath, type PathCommand } from '../path.js';
import { PuppetBase, isSleepPose, type ChainAnchor, type ChainSlot, type LocalBox, type PuppetBaseOptions } from '../puppet-base.js';
import { loadRigPack, type RigBoneTrack, type RigClip, type RigEase, type RigKey1, type RigKey2, type RigColor, type RigPackV1, type RigView, type RigViewTransform } from './rig-pack.js';

export interface RigPuppetOptions extends Pick<PuppetBaseOptions, 'character' | 'chainFactory' | 'random'> {
  /** RigPackV1，或待校验的 JSON（一律先经 loadRigPack 校验） */
  readonly pack: unknown;
}

interface Style {
  readonly fill: RigColor | null;
  readonly stroke: RigColor | null;
  readonly lineWidth: number;
  readonly opacity: number;
}

type CompiledAttachment =
  | (Style & { readonly kind: 'path'; readonly cmds: PathCommand[]; readonly xs: Float64Array; readonly ys: Float64Array })
  | (Style & { readonly kind: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number })
  | (Style & {
      readonly kind: 'skinned';
      readonly cmds: PathCommand[];
      readonly xs: Float64Array;
      readonly ys: Float64Array;
      /** 每个控制点的 [骨骼序号, 权重] 展平：offsets[i] .. offsets[i + 1] */
      readonly bones: Int32Array;
      readonly weights: Float64Array;
      readonly offsets: Int32Array;
      readonly outX: Float64Array;
      readonly outY: Float64Array;
    });

interface CompiledTrack {
  readonly bone: number;
  readonly rotate: ReadonlyArray<RigKey1> | undefined;
  readonly translate: ReadonlyArray<RigKey2> | undefined;
  readonly scale: ReadonlyArray<RigKey2> | undefined;
}

interface CompiledClip {
  readonly name: string;
  readonly source: RigClip;
  readonly timing: ClipTiming;
  readonly tracks: ReadonlyArray<CompiledTrack>;
}

const DEFAULT_MIX = 0.12;
const VIEW_OF: Readonly<Record<number, RigView>> = { 0: 'front', 1: 'threeQuarter', 2: 'side' };

/**
 * 2D 骨骼绑定后端（蓝图 2.3、8.1 第 2 条）：骨骼树 + 插槽 + 刚性 / 蒙皮矢量附件 + 关键帧轨道与交叉淡化
 * + 可按片段切换弯向的两骨 IK + 只旋转不拉伸的物理链（经注入的 PhysicsChainFactory），多视角附件切换实现手绘转身。
 * 全程只用数值几何向 canvas 绘制，零图片、零 URL（CSP 最高级）。
 */
export class RigPuppet extends PuppetBase {
  readonly #pack: RigPackV1;
  readonly #unit: number;
  readonly #boneIndex = new Map<string, number>();
  readonly #parent: Int32Array;
  readonly #setup: Float64Array; // 每骨 5 项：x, y, rot, sx, sy
  readonly #local: Float64Array;
  readonly #from: Float64Array; // 交叉淡化起点
  readonly #world: Affine[];
  readonly #invBind: Affine[];
  readonly #skin: Affine[];
  readonly #attachments = new Map<string, CompiledAttachment>();
  readonly #slotBone: Int32Array;
  readonly #clips = new Map<string, CompiledClip>();
  readonly #clock = new ClipClock();
  readonly #emit = (m: ContactMarker): void => {
    this.emit(m);
  };
  readonly #gazeBone: number;
  readonly #chainBone = new Map<string, number>();
  readonly #mixSec: number;
  #clip: CompiledClip | null = null;
  #mix = 1;
  #box: LocalBox = { left: -10, top: -60, right: 10, bottom: 0 };
  #paint: LocalBox = this.#box;
  /** 正在绘制的插槽的视角变形（render 循环内设置） */
  #vt: RigViewTransform | null = null;
  #scratchX = new Float64Array(0);
  #scratchY = new Float64Array(0);

  constructor(opts: RigPuppetOptions) {
    const pack = loadRigPack(opts.pack);
    const views = pack.slots.some((s) => s.views !== undefined || s.viewTransform !== undefined);
    const markers = new Set<ContactMarker>();
    for (const c of Object.values(pack.clips)) for (const m of Object.keys(c.markers ?? {})) markers.add(m as ContactMarker);
    super({
      ...opts,
      poses: Object.keys(pack.clips),
      expressions: ['neutral', ...Object.keys(pack.expressions ?? {}).filter((e) => e !== 'neutral')],
      markers: [...markers],
      turn: views ? 'views' : 'flip',
      paletteOverride: pack.paletteOverride ?? true,
    });
    this.#pack = pack;
    this.#unit = opts.character.heightPx / pack.heightUnits;
    this.#mixSec = pack.mixSec ?? DEFAULT_MIX;
    const n = pack.bones.length;
    this.#parent = new Int32Array(n);
    this.#setup = new Float64Array(n * 5);
    pack.bones.forEach((b, i) => {
      this.#boneIndex.set(b.id, i);
      this.#parent[i] = b.parent === null ? -1 : (this.#boneIndex.get(b.parent) ?? -1);
      this.#setup.set([b.x, b.y, b.rotation, b.scaleX ?? 1, b.scaleY ?? 1], i * 5);
    });
    this.#local = new Float64Array(this.#setup);
    this.#from = new Float64Array(this.#setup);
    this.#world = Array.from({ length: n }, () => affine());
    this.#skin = Array.from({ length: n }, () => affine());
    // 绑定姿态 = 静止姿态
    this.#computeWorld();
    this.#invBind = this.#world.map((m) => invert(affine(), m));
    this.#slotBone = new Int32Array(pack.slots.map((s) => this.#boneIndex.get(s.bone) ?? 0));
    for (const [id, a] of Object.entries(pack.attachments)) this.#attachments.set(id, this.#compileAttachment(a));
    for (const [name, c] of Object.entries(pack.clips)) this.#clips.set(name, this.#compileClip(name, c));
    this.#gazeBone = pack.gaze ? (this.#boneIndex.get(pack.gaze.bone) ?? -1) : -1;
    for (const c of pack.chains ?? []) this.#chainBone.set(c.id, this.#boneIndex.get(c.bone) ?? 0);
  }

  // —— PuppetBase ——

  protected enterPose(pose: string, input: PuppetFrameInput): void {
    const clip = this.#clips.get(pose) ?? this.#clips.get('idle') ?? null;
    if (this.#clip) {
      this.#from.set(this.#local);
      this.#mix = this.#mixSec > 0 ? 0 : 1;
    } else this.#mix = 1;
    this.#clip = clip;
    if (clip) this.#clock.start(clip.timing, this.#emit, input.gaitPhase);
  }

  protected advance(dt: number, input: PuppetFrameInput): void {
    const clip = this.#clip;
    if (!clip) return;
    if (this.poseTime > 0) this.#clock.step(dt, input.gaitPhase, this.#emit);
    this.#mix = Math.min(1, this.#mix + (this.#mixSec > 0 ? dt / this.#mixSec : 1));
    this.#sample(clip, this.#clock.time);
    if (this.#mix < 1) {
      const t = this.#mix * this.#mix * (3 - 2 * this.#mix);
      for (let i = 0; i < this.#local.length; i++) {
        const a = this.#from[i] ?? 0;
        const b = this.#local[i] ?? 0;
        this.#local[i] = i % 5 === 2 ? a + angleDelta(a, b) * t : a + (b - a) * t;
      }
    }
    this.#computeWorld();
    // 视线：把角色空间的偏移换算到眼珠骨骼父空间再叠加（gaze 在 base.step 中于 advance 之后更新，这里用上一帧的值）
    const gz = this.#pack.gaze;
    if (this.#gazeBone >= 0 && gz) {
      const k = this.#gazeBone * 5;
      const p = this.#parent[this.#gazeBone] ?? -1;
      const pm = p >= 0 ? this.#world[p] : undefined;
      const dx = this.gaze.eyeX * gz.rangeX;
      const dy = this.gaze.eyeY * gz.rangeY;
      let lx = dx;
      let ly = dy;
      if (pm) {
        const a = pm[0] ?? 1;
        const b = pm[1] ?? 0;
        const c = pm[2] ?? 0;
        const d = pm[3] ?? 1;
        const det = a * d - b * c || 1;
        lx = (d * dx - c * dy) / det;
        ly = (-b * dx + a * dy) / det;
      }
      this.#local[k] = (this.#local[k] ?? 0) + lx;
      this.#local[k + 1] = (this.#local[k + 1] ?? 0) + ly;
      this.#computeWorld(this.#gazeBone);
    }
    this.#solveIk(clip, this.#clock.time);
    this.#computeBounds();
  }

  protected localBox(): LocalBox {
    return this.#box;
  }

  protected override localPaintBox(): LocalBox {
    return this.#paint;
  }

  protected override headLocal(): { readonly x: number; readonly y: number } {
    const g = this.#gazeBone >= 0 ? this.#world[this.#gazeBone] : undefined;
    return g ? { x: (g[4] ?? 0) * this.#unit, y: (g[5] ?? 0) * this.#unit } : super.headLocal();
  }

  protected visualKey(): string {
    return `${this.pose}|${String(Math.round(this.#clock.progress * 16))}|${String(Math.round(this.#mix * 4))}|${String(this.gaze.view)}`;
  }

  protected drawLocal(ctx: CanvasRenderingContext2D): void {
    const u = this.#unit;
    ctx.scale(u, u);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const pack = this.#pack;
    const view = VIEW_OF[Math.abs(this.gaze.view)] ?? 'front';
    const closed = this.expression.eyeOpen < 0.5 || isSleepPose(this.character, this.pose);
    const clipSlots = this.#clip?.source.slots;
    const time = this.#clock.time;
    for (let i = 0; i < pack.slots.length; i++) {
      const slot = pack.slots[i];
      if (!slot) continue;
      let base: string | null = slot.attachment;
      if (slot.views && view in slot.views) base = slot.views[view] ?? null;
      const keyed = clipSlots?.[slot.id];
      if (keyed) base = stepKey(keyed, time, base);
      const vt = slot.viewTransform?.[view] ?? null;
      if (vt?.hidden === true) continue;
      this.#vt = vt;
      if (closed && pack.blink && slot.id in pack.blink) {
        this.#drawAttachment(ctx, pack.blink[slot.id] ?? null, this.#slotBone[i] ?? 0, 1);
        continue;
      }
      // 表情交叉淡化：两个权重各画一次
      let drawn = false;
      if (pack.expressions) {
        let differs = false;
        for (const [expr] of this.expression.weights) {
          const map = pack.expressions[expr];
          if (map && slot.id in map && map[slot.id] !== base) differs = true;
        }
        if (differs) {
          for (const [expr, w] of this.expression.weights) {
            const map = pack.expressions[expr];
            const id = map && slot.id in map ? (map[slot.id] ?? null) : base;
            this.#drawAttachment(ctx, id, this.#slotBone[i] ?? 0, w);
          }
          drawn = true;
        }
      }
      if (!drawn) this.#drawAttachment(ctx, base, this.#slotBone[i] ?? 0, 1);
    }
    this.#vt = null;
  }

  protected override chainSlots(): ReadonlyArray<ChainSlot> {
    const u = this.#unit;
    return (this.#pack.chains ?? []).map((c) => ({
      id: c.id,
      spec: {
        segments: c.segments,
        segmentLengthPx: c.segmentLength * u,
        restAngleRad: c.restAngle,
        stiffness: c.stiffness,
        damping: c.damping,
        gravityScale: c.gravityScale,
        maxBendRad: c.maxBend,
        ...(c.wave ? { wave: c.wave } : {}),
      },
      width: [c.width[0] * u, c.width[1] * u] as const,
      token: c.token,
      layer: c.layer,
      ...(c.ribbon ? { ribbon: c.ribbon } : {}),
    }));
  }

  protected override chainAnchor(id: string, out: ChainAnchor): void {
    const c = this.#pack.chains?.find((x) => x.id === id);
    const m = this.#world[this.#chainBone.get(id) ?? 0];
    if (!c || !m) {
      super.chainAnchor(id, out);
      return;
    }
    const u = this.#unit;
    const x = applyX(m, c.x, c.y);
    const y = applyY(m, c.x, c.y);
    const view = VIEW_OF[Math.abs(this.gaze.view)] ?? 'front';
    const ang = c.viewAngle?.[view] ?? c.angle;
    const dx = applyX(m, c.x + Math.cos(ang), c.y + Math.sin(ang)) - x;
    const dy = applyY(m, c.x + Math.cos(ang), c.y + Math.sin(ang)) - y;
    const vt = c.viewTransform?.[view];
    out.x = (x * (vt?.sx ?? 1) + (vt?.dx ?? 0)) * u;
    out.y = y * u;
    out.angle = Math.atan2(dy, dx);
    // 转身后链根朝向越过竖直线（与正面朝向分处两侧）时反卷
    out.curl = c.viewAngle?.[view] !== undefined && Math.sin(ang) * Math.sin(c.angle) < 0 ? -1 : 1;
  }

  /**
   * 骨骼当前在角色空间（资产单位、未镜像）的原点、朝向与末端；Studio 绑骨编辑器与测试用。
   */
  bone(id: string): { readonly x: number; readonly y: number; readonly rotation: number; readonly tipX: number; readonly tipY: number } | null {
    const i = this.#boneIndex.get(id);
    const m = i === undefined ? undefined : this.#world[i];
    const b = i === undefined ? undefined : this.#pack.bones[i];
    if (!m || !b) return null;
    return { x: m[4] ?? 0, y: m[5] ?? 0, rotation: Math.atan2(m[1] ?? 0, m[0] ?? 1), tipX: applyX(m, b.length, 0), tipY: applyY(m, b.length, 0) };
  }

  // —— 内部 ——

  #compileAttachment(a: RigPackV1['attachments'][string]): CompiledAttachment {
    const style: Style = { fill: a.fill ?? null, stroke: a.stroke ?? null, lineWidth: a.lineWidth ?? 2, opacity: a.opacity ?? 1 };
    if (a.type === 'ellipse') return { ...style, kind: 'ellipse', cx: a.cx, cy: a.cy, rx: a.rx, ry: a.ry };
    const cmds = parsePath(a.d);
    const { xs, ys } = flattenPoints(cmds);
    if (a.type === 'path') return { ...style, kind: 'path', cmds, xs, ys };
    const offsets = new Int32Array(xs.length + 1);
    const bones: number[] = [];
    const weights: number[] = [];
    a.weights.forEach((list, i) => {
      offsets[i] = bones.length;
      for (const [b, w] of list) {
        bones.push(this.#boneIndex.get(b) ?? 0);
        weights.push(w);
      }
    });
    offsets[xs.length] = bones.length;
    return { ...style, kind: 'skinned', cmds, xs, ys, bones: Int32Array.from(bones), weights: Float64Array.from(weights), offsets, outX: new Float64Array(xs.length), outY: new Float64Array(xs.length) };
  }

  #compileClip(name: string, c: RigClip): CompiledClip {
    const markers: Array<{ marker: ContactMarker; at: number }> = [];
    for (const [m, at] of Object.entries(c.markers ?? {}) as Array<[ContactMarker, number | ReadonlyArray<number>]>) {
      for (const t of typeof at === 'number' ? [at] : at) markers.push({ marker: m, at: t });
    }
    const tracks: CompiledTrack[] = Object.entries(c.bones ?? {}).map(([b, tr]: [string, RigBoneTrack]) => ({ bone: this.#boneIndex.get(b) ?? 0, rotate: tr.rotate, translate: tr.translate, scale: tr.scale }));
    return { name, source: c, timing: { duration: c.duration, loop: c.loop, drive: c.drive ?? 'time', markers }, tracks };
  }

  #sample(clip: CompiledClip, t: number): void {
    this.#local.set(this.#setup);
    for (const tr of clip.tracks) {
      const k = tr.bone * 5;
      if (tr.translate) {
        this.#local[k] = (this.#local[k] ?? 0) + sample2(tr.translate, t, 0);
        this.#local[k + 1] = (this.#local[k + 1] ?? 0) + sample2(tr.translate, t, 1);
      }
      if (tr.rotate) this.#local[k + 2] = (this.#local[k + 2] ?? 0) + sample1(tr.rotate, t);
      if (tr.scale) {
        this.#local[k + 3] = (this.#local[k + 3] ?? 1) * sample2(tr.scale, t, 0);
        this.#local[k + 4] = (this.#local[k + 4] ?? 1) * sample2(tr.scale, t, 1);
      }
    }
  }

  #computeWorld(from = 0): void {
    const n = this.#parent.length;
    for (let i = from; i < n; i++) {
      const k = i * 5;
      const m = this.#world[i];
      if (!m) continue;
      setTRS(m, this.#local[k] ?? 0, this.#local[k + 1] ?? 0, this.#local[k + 2] ?? 0, this.#local[k + 3] ?? 1, this.#local[k + 4] ?? 1);
      const p = this.#parent[i] ?? -1;
      const pm = p >= 0 ? this.#world[p] : undefined;
      if (pm) multiply(m, pm, m);
    }
  }

  #solveIk(clip: CompiledClip, t: number): void {
    const iks = clip.source.ik;
    if (!iks || iks.length === 0) return;
    let first = Infinity;
    for (const ik of iks) {
      const ui = this.#boneIndex.get(ik.bones[0]);
      const li = this.#boneIndex.get(ik.bones[1]);
      if (ui === undefined || li === undefined) continue;
      const upper = this.#pack.bones[ui];
      const lower = this.#pack.bones[li];
      const um = this.#world[ui];
      if (!upper || !lower || !um) continue;
      const tx = sample2(ik.target, t, 0);
      const ty = sample2(ik.target, t, 1);
      const ax = um[4] ?? 0;
      const ay = um[5] ?? 0;
      const sxU = Math.hypot(um[0] ?? 1, um[1] ?? 0);
      const l1 = Math.hypot(lower.x, lower.y) * sxU || upper.length * sxU;
      const l2 = lower.length * sxU;
      const dx = tx - ax;
      const dy = ty - ay;
      const d = Math.max(Math.abs(l1 - l2) + 1e-6, Math.min(l1 + l2 - 1e-6, Math.hypot(dx, dy)));
      const theta = Math.atan2(dy, dx);
      const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
      const a1 = theta - ik.bend * Math.acos(cosA);
      const ex = ax + Math.cos(a1) * l1;
      const ey = ay + Math.sin(a1) * l1;
      const a2 = Math.atan2(ty - ey, tx - ex);
      const p = this.#parent[ui] ?? -1;
      const pm = p >= 0 ? this.#world[p] : undefined;
      const parentRot = pm ? Math.atan2(pm[1] ?? 0, pm[0] ?? 1) : 0;
      const mix = ik.mix ?? 1;
      const uk = ui * 5;
      const lk = li * 5;
      const fkU = this.#local[uk + 2] ?? 0;
      const fkL = this.#local[lk + 2] ?? 0;
      const lowerOffset = Math.atan2(lower.y, lower.x); // 下臂原点相对上臂轴线的偏角
      const ikU = a1 - parentRot - lowerOffset;
      const ikL = a2 - a1 + lowerOffset;
      this.#local[uk + 2] = fkU + angleDelta(fkU, ikU) * mix;
      this.#local[lk + 2] = fkL + angleDelta(fkL, ikL) * mix;
      first = Math.min(first, ui);
    }
    if (first < Infinity) this.#computeWorld(first);
  }

  #computeBounds(): void {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    // 配饰只扩绘制包围盒
    let px0 = Infinity;
    let py0 = Infinity;
    let px1 = -Infinity;
    let py1 = -Infinity;
    let accessory = false;
    let pad = 0;
    const view = VIEW_OF[Math.abs(this.gaze.view)] ?? 'front';
    const clipSlots = this.#clip?.source.slots;
    const time = this.#clock.time;
    let sx = 1;
    let dx = 0;
    let clipLeft = -Infinity;
    const visit = (rx: number, y: number): void => {
      const x = Math.max(clipLeft, rx * sx + dx);
      if (x < px0) px0 = x;
      if (x > px1) px1 = x;
      if (y < py0) py0 = y;
      if (y > py1) py1 = y;
      if (accessory) return;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    this.#pack.slots.forEach((slot, i) => {
      let id: string | null = slot.attachment;
      if (slot.views && view in slot.views) id = slot.views[view] ?? null;
      const keyed = clipSlots?.[slot.id];
      if (keyed) id = stepKey(keyed, time, id);
      const a = id === null ? undefined : this.#attachments.get(id);
      if (!a) return;
      const m = this.#world[this.#slotBone[i] ?? 0];
      if (!m) return;
      const vt = slot.viewTransform?.[view];
      if (vt?.hidden === true) return;
      sx = vt?.sx ?? 1;
      dx = vt?.dx ?? 0;
      clipLeft = vt?.clipLeft ?? -Infinity;
      accessory = slot.accessory === true;
      if (a.stroke) pad = Math.max(pad, a.lineWidth / 2);
      if (a.kind === 'ellipse') {
        for (const [ux, uy] of [
          [a.cx - a.rx, a.cy - a.ry],
          [a.cx + a.rx, a.cy - a.ry],
          [a.cx - a.rx, a.cy + a.ry],
          [a.cx + a.rx, a.cy + a.ry],
        ] as const)
          visit(applyX(m, ux, uy), applyY(m, ux, uy));
      } else if (a.kind === 'path') {
        for (let j = 0; j < a.xs.length; j++) visit(applyX(m, a.xs[j] ?? 0, a.ys[j] ?? 0), applyY(m, a.xs[j] ?? 0, a.ys[j] ?? 0));
      } else {
        this.#skinPoints(a);
        for (let j = 0; j < a.outX.length; j++) visit(a.outX[j] ?? 0, a.outY[j] ?? 0);
      }
    });
    if (!Number.isFinite(x0)) return;
    const u = this.#unit;
    // 碰撞框以脚底为底：躯体最低点高于原点时（跳跃收腿）底边仍取原点
    this.#box = { left: x0 * u, top: y0 * u, right: x1 * u, bottom: Math.max(y1, 0) * u };
    this.#paint = { left: (px0 - pad) * u, top: (py0 - pad) * u, right: (px1 + pad) * u, bottom: (Math.max(py1, 0) + pad) * u };
  }

  /** 顶点经骨骼矩阵（可无）与视角变形映射到根空间后描路径 */
  #traceMapped(ctx: CanvasRenderingContext2D, cmds: PathCommand[], xs: Float64Array, ys: Float64Array, m: Affine | null, sx: number, dx: number): void {
    if (this.#scratchX.length < xs.length) {
      this.#scratchX = new Float64Array(xs.length);
      this.#scratchY = new Float64Array(xs.length);
    }
    const ox = this.#scratchX;
    const oy = this.#scratchY;
    for (let j = 0; j < xs.length; j++) {
      const x = xs[j] ?? 0;
      const y = ys[j] ?? 0;
      const wx = m ? applyX(m, x, y) : x;
      oy[j] = m ? applyY(m, x, y) : y;
      ox[j] = wx * sx + dx;
    }
    tracePath(ctx, cmds, ox, oy);
  }

  #skinPoints(a: Extract<CompiledAttachment, { kind: 'skinned' }>): void {
    for (let b = 0; b < this.#skin.length; b++) {
      const w = this.#world[b];
      const ib = this.#invBind[b];
      const s = this.#skin[b];
      if (w && ib && s) multiply(s, w, ib);
    }
    for (let j = 0; j < a.xs.length; j++) {
      const x = a.xs[j] ?? 0;
      const y = a.ys[j] ?? 0;
      let ox = 0;
      let oy = 0;
      for (let k = a.offsets[j] ?? 0; k < (a.offsets[j + 1] ?? 0); k++) {
        const m = this.#skin[a.bones[k] ?? 0];
        const w = a.weights[k] ?? 0;
        if (!m) continue;
        ox += applyX(m, x, y) * w;
        oy += applyY(m, x, y) * w;
      }
      a.outX[j] = ox;
      a.outY[j] = oy;
    }
  }

  #drawAttachment(ctx: CanvasRenderingContext2D, id: string | null, bone: number, alpha: number): void {
    if (id === null || alpha <= 0.001) return;
    const a = this.#attachments.get(id);
    if (!a) return;
    ctx.save();
    ctx.globalAlpha *= a.opacity * alpha;
    const vt = this.#vt;
    const sx = vt?.sx ?? 1;
    const dx = vt?.dx ?? 0;
    if (vt?.clipLeft !== undefined) {
      ctx.beginPath();
      ctx.rect(vt.clipLeft, -1e4, 2e4, 2e4);
      ctx.clip();
    }
    ctx.beginPath();
    // 有视角变形时把顶点变换到根空间再描（不缩放画布），描边宽度保持各向一致
    let flat = false;
    if (a.kind === 'skinned') {
      this.#skinPoints(a);
      if (vt) this.#traceMapped(ctx, a.cmds, a.outX, a.outY, null, sx, dx);
      else tracePath(ctx, a.cmds, a.outX, a.outY);
      flat = true;
    } else if (a.kind === 'path' && vt) {
      const m = this.#world[bone];
      this.#traceMapped(ctx, a.cmds, a.xs, a.ys, m ?? null, sx, dx);
      flat = true;
    } else {
      if (vt) ctx.transform(sx, 0, 0, 1, dx, 0);
      const m = this.#world[bone];
      if (m) ctx.transform(m[0] ?? 1, m[1] ?? 0, m[2] ?? 0, m[3] ?? 1, m[4] ?? 0, m[5] ?? 0);
      if (a.kind === 'ellipse') ctx.ellipse(a.cx, a.cy, a.rx, a.ry, 0, 0, Math.PI * 2);
      else tracePath(ctx, a.cmds);
    }
    if (a.fill) {
      ctx.fillStyle = a.fill.startsWith('#') ? a.fill : this.palette.css(a.fill as PaletteToken);
      ctx.fill();
    }
    if (a.stroke) {
      ctx.strokeStyle = a.stroke.startsWith('#') ? a.stroke : this.palette.css(a.stroke as PaletteToken);
      // 刚性附件的描边在骨骼缩放下保持资产单位宽度
      const m = flat ? undefined : this.#world[bone];
      ctx.lineWidth = m ? a.lineWidth / Math.max(1e-6, Math.sqrt(Math.abs((m[0] ?? 1) * (m[3] ?? 1) - (m[1] ?? 0) * (m[2] ?? 0)))) : a.lineWidth;
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function createRigPuppet(opts: RigPuppetOptions): RigPuppet {
  return new RigPuppet(opts);
}

function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function ease(u: number, e: RigEase | undefined): number {
  if (e === 'step') return 0;
  if (e === 'smooth') return u * u * (3 - 2 * u);
  return u;
}

function sample1(keys: ReadonlyArray<RigKey1>, t: number): number {
  const first = keys[0];
  if (!first) return 0;
  if (t <= first[0]) return first[1];
  for (let i = 0; i + 1 < keys.length; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (!a || !b) continue;
    if (t <= b[0]) {
      const span = b[0] - a[0];
      const u = span > 0 ? ease((t - a[0]) / span, a[2]) : 1;
      return a[1] + (b[1] - a[1]) * u;
    }
  }
  return keys[keys.length - 1]?.[1] ?? 0;
}

function sample2(keys: ReadonlyArray<RigKey2>, t: number, axis: 0 | 1): number {
  const first = keys[0];
  if (!first) return 0;
  const v = (k: RigKey2): number => (axis === 0 ? k[1] : k[2]);
  if (t <= first[0]) return v(first);
  for (let i = 0; i + 1 < keys.length; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (!a || !b) continue;
    if (t <= b[0]) {
      const span = b[0] - a[0];
      const u = span > 0 ? ease((t - a[0]) / span, a[3]) : 1;
      return v(a) + (v(b) - v(a)) * u;
    }
  }
  const last = keys[keys.length - 1];
  return last ? v(last) : 0;
}

function stepKey(keys: ReadonlyArray<readonly [number, string | null]>, t: number, fallback: string | null): string | null {
  let out = fallback;
  for (const k of keys) if (k[0] <= t) out = k[1];
  return out;
}
