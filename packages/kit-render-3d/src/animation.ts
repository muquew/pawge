/** 关键帧采样与姿态交叉淡化（glTF LINEAR / STEP / CUBICSPLINE；旋转用四元数球面插值）。 */
import { normalizeQuat, slerp } from './math.js';
import type { ModelAnimation, ModelChannel, ToonModel } from './model.js';

/** 一组节点局部变换与每个网格的形态键权重 */
export interface PoseBuffer {
  readonly t: Float32Array[];
  readonly r: Float32Array[];
  readonly s: Float32Array[];
  readonly w: Float32Array[];
}

export function createPose(model: ToonModel): PoseBuffer {
  return {
    t: model.restT.map((v) => Float32Array.from(v)),
    r: model.restR.map((v) => Float32Array.from(v)),
    s: model.restS.map((v) => Float32Array.from(v)),
    w: model.meshDefaultWeights.map((v) => Float32Array.from(v)),
  };
}

export function resetPose(model: ToonModel, out: PoseBuffer): void {
  model.restT.forEach((v, i) => out.t[i]?.set(v));
  model.restR.forEach((v, i) => out.r[i]?.set(v));
  model.restS.forEach((v, i) => out.s[i]?.set(v));
  model.meshDefaultWeights.forEach((v, i) => out.w[i]?.set(v));
}

/** 关键帧二分查找：返回 times[k] <= t < times[k+1] 的 k（夹在 [0, n-1]） */
function findKey(times: Float32Array, t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  if (t <= (times[0] ?? 0)) return 0;
  if (t >= (times[hi] ?? 0)) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] ?? 0) <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

const A = new Float32Array(16);
const B = new Float32Array(16);

function sampleChannel(ch: ModelChannel, t: number, out: Float32Array): void {
  const { times, values, width, interp } = ch;
  const n = times.length;
  if (n === 0) return;
  const k = findKey(times, t);
  const t0 = times[k] ?? 0;
  const t1 = times[Math.min(n - 1, k + 1)] ?? t0;
  const span = t1 - t0;
  const u = span > 0 ? Math.min(1, Math.max(0, (t - t0) / span)) : 0;
  const isRot = ch.path === 'rotation';
  if (interp === 'CUBICSPLINE') {
    // 每个关键帧存 [入切线, 值, 出切线]
    const stride = width * 3;
    const k1 = Math.min(n - 1, k + 1);
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    for (let c = 0; c < width; c++) {
      const p0 = values[k * stride + width + c] ?? 0;
      const m0 = (values[k * stride + 2 * width + c] ?? 0) * span;
      const p1 = values[k1 * stride + width + c] ?? 0;
      const m1 = (values[k1 * stride + c] ?? 0) * span;
      out[c] = h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
    }
    if (isRot) normalizeQuat(out);
    return;
  }
  if (interp === 'STEP' || k === n - 1 || span <= 0) {
    for (let c = 0; c < width; c++) out[c] = values[k * width + c] ?? 0;
    return;
  }
  if (isRot) {
    for (let c = 0; c < 4; c++) {
      A[c] = values[k * 4 + c] ?? 0;
      B[c] = values[(k + 1) * 4 + c] ?? 0;
    }
    slerp(out, A.subarray(0, 4), B.subarray(0, 4), u);
    return;
  }
  for (let c = 0; c < width; c++) {
    const a = values[k * width + c] ?? 0;
    const b = values[(k + 1) * width + c] ?? 0;
    out[c] = a + (b - a) * u;
  }
}

/** 把动画在时刻 t 的值写进 out（未被动画驱动的通道保持 out 原值，调用方先 resetPose） */
export function sampleAnimation(anim: ModelAnimation, t: number, out: PoseBuffer, meshOfNode: ReadonlyArray<number>): void {
  for (const ch of anim.channels) {
    switch (ch.path) {
      case 'translation': {
        const o = out.t[ch.node];
        if (o) sampleChannel(ch, t, o);
        break;
      }
      case 'rotation': {
        const o = out.r[ch.node];
        if (o) sampleChannel(ch, t, o);
        break;
      }
      case 'scale': {
        const o = out.s[ch.node];
        if (o) sampleChannel(ch, t, o);
        break;
      }
      case 'weights': {
        const mesh = meshOfNode[ch.node] ?? -1;
        const o = mesh >= 0 ? out.w[mesh] : undefined;
        if (o && o.length === ch.width) sampleChannel(ch, t, o);
        break;
      }
    }
  }
}

/** out = mix(a, b, u)：平移 / 缩放 / 权重线性，旋转球面插值 */
export function blendPose(a: PoseBuffer, b: PoseBuffer, u: number, out: PoseBuffer): void {
  const lerp = (x: Float32Array[], y: Float32Array[], o: Float32Array[]): void => {
    for (let i = 0; i < o.length; i++) {
      const xi = x[i];
      const yi = y[i];
      const oi = o[i];
      if (!xi || !yi || !oi) continue;
      for (let c = 0; c < oi.length; c++) oi[c] = (xi[c] ?? 0) + ((yi[c] ?? 0) - (xi[c] ?? 0)) * u;
    }
  };
  lerp(a.t, b.t, out.t);
  lerp(a.s, b.s, out.s);
  lerp(a.w, b.w, out.w);
  for (let i = 0; i < out.r.length; i++) {
    const ai = a.r[i];
    const bi = b.r[i];
    const oi = out.r[i];
    if (ai && bi && oi) slerp(oi, ai, bi, u);
  }
}

/** 在 out 上盖一层：只动 anim 驱动的通道，按 u 混入时刻 t 的值（scratch 是借来用的缓冲） */
export function layerAnimation(anim: ModelAnimation, t: number, u: number, out: PoseBuffer, scratch: PoseBuffer, meshOfNode: ReadonlyArray<number>): void {
  sampleAnimation(anim, t, scratch, meshOfNode);
  for (const ch of anim.channels) {
    if (ch.path === 'rotation') {
      const o = out.r[ch.node];
      const v = scratch.r[ch.node];
      if (o && v) slerp(o, o, v, u);
      continue;
    }
    const at = ch.path === 'weights' ? (meshOfNode[ch.node] ?? -1) : ch.node;
    const key = ch.path === 'weights' ? 'w' : ch.path === 'scale' ? 's' : 't';
    const o = out[key][at];
    const v = scratch[key][at];
    if (o && v && o.length === v.length) for (let c = 0; c < o.length; c++) o[c] = (o[c] ?? 0) + ((v[c] ?? 0) - (o[c] ?? 0)) * u;
  }
}

export function copyPose(src: PoseBuffer, out: PoseBuffer): void {
  src.t.forEach((v, i) => out.t[i]?.set(v));
  src.r.forEach((v, i) => out.r[i]?.set(v));
  src.s.forEach((v, i) => out.s[i]?.set(v));
  src.w.forEach((v, i) => out.w[i]?.set(v));
}
