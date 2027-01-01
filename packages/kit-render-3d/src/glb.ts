/**
 * glTF 2.0 二进制容器（.glb）解析与访问器读取（蓝图 8.2）。
 * 只接受构建期内联的单文件 .glb：所有缓冲区与图片都必须在 BIN 块里，外部 URI 与 data: URI 一律拒绝，
 * 因此运行时不发任何网络请求，也不受 img-src / connect-src 约束。
 */

/** glTF JSON 中本包实际读取的字段（其余字段原样保留在 raw 中） */
export interface GltfAccessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly normalized?: boolean;
  readonly count: number;
  readonly type: string;
  readonly min?: ReadonlyArray<number>;
  readonly max?: ReadonlyArray<number>;
  readonly sparse?: {
    readonly count: number;
    readonly indices: { readonly bufferView: number; readonly byteOffset?: number; readonly componentType: number };
    readonly values: { readonly bufferView: number; readonly byteOffset?: number };
  };
}

export interface GltfBufferView {
  readonly buffer: number;
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride?: number;
}

export interface GltfPrimitive {
  readonly attributes: Readonly<Record<string, number>>;
  readonly indices?: number;
  readonly material?: number;
  readonly mode?: number;
  readonly targets?: ReadonlyArray<Readonly<Record<string, number>>>;
}

export interface GltfMesh {
  readonly name?: string;
  readonly primitives: ReadonlyArray<GltfPrimitive>;
  readonly weights?: ReadonlyArray<number>;
  readonly extras?: { readonly targetNames?: ReadonlyArray<string> };
}

export interface GltfNode {
  readonly name?: string;
  readonly children?: ReadonlyArray<number>;
  readonly mesh?: number;
  readonly skin?: number;
  readonly matrix?: ReadonlyArray<number>;
  readonly translation?: ReadonlyArray<number>;
  readonly rotation?: ReadonlyArray<number>;
  readonly scale?: ReadonlyArray<number>;
  readonly weights?: ReadonlyArray<number>;
}

export interface GltfSkin {
  readonly inverseBindMatrices?: number;
  readonly joints: ReadonlyArray<number>;
  readonly skeleton?: number;
}

export interface GltfAnimation {
  readonly name?: string;
  readonly channels: ReadonlyArray<{ readonly sampler: number; readonly target: { readonly node?: number; readonly path: string } }>;
  readonly samplers: ReadonlyArray<{ readonly input: number; readonly output: number; readonly interpolation?: string }>;
}

export interface GltfMaterial {
  readonly name?: string;
  readonly pbrMetallicRoughness?: {
    readonly baseColorFactor?: ReadonlyArray<number>;
    readonly baseColorTexture?: { readonly index: number; readonly texCoord?: number };
  };
  readonly alphaMode?: string;
  readonly alphaCutoff?: number;
  readonly doubleSided?: boolean;
  readonly extras?: Readonly<Record<string, unknown>>;
}

export interface GltfJson {
  readonly asset: { readonly version: string; readonly minVersion?: string };
  readonly scene?: number;
  readonly scenes?: ReadonlyArray<{ readonly name?: string; readonly nodes?: ReadonlyArray<number>; readonly extras?: Readonly<Record<string, unknown>> }>;
  readonly nodes?: ReadonlyArray<GltfNode>;
  readonly meshes?: ReadonlyArray<GltfMesh>;
  readonly skins?: ReadonlyArray<GltfSkin>;
  readonly animations?: ReadonlyArray<GltfAnimation>;
  readonly materials?: ReadonlyArray<GltfMaterial>;
  readonly textures?: ReadonlyArray<{ readonly source?: number; readonly sampler?: number }>;
  readonly samplers?: ReadonlyArray<{ readonly magFilter?: number; readonly minFilter?: number; readonly wrapS?: number; readonly wrapT?: number }>;
  readonly images?: ReadonlyArray<{ readonly uri?: string; readonly bufferView?: number; readonly mimeType?: string; readonly name?: string }>;
  readonly accessors?: ReadonlyArray<GltfAccessor>;
  readonly bufferViews?: ReadonlyArray<GltfBufferView>;
  readonly buffers?: ReadonlyArray<{ readonly byteLength: number; readonly uri?: string }>;
  readonly extensionsUsed?: ReadonlyArray<string>;
  readonly extensionsRequired?: ReadonlyArray<string>;
  readonly extras?: Readonly<Record<string, unknown>>;
}

export interface Glb {
  readonly json: GltfJson;
  /** BIN 块；没有二进制数据的 .glb 为空数组 */
  readonly bin: Uint8Array;
}

export class GlbError extends Error {
  override readonly name = 'GlbError';
}

const MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

/** 解析 .glb 容器（不触碰图片解码，纯同步） */
export function parseGlb(data: ArrayBuffer | Uint8Array): Glb {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength < 20) throw new GlbError('不是 .glb：长度不足 20 字节');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) throw new GlbError('不是 .glb：缺少 glTF 魔数（只接受二进制 .glb，不接受 .gltf + 外部文件）');
  const version = dv.getUint32(4, true);
  if (version !== 2) throw new GlbError(`不支持的 .glb 版本 ${String(version)}（只支持 glTF 2.0）`);
  const total = Math.min(dv.getUint32(8, true), bytes.byteLength);
  let offset = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array = new Uint8Array(0);
  while (offset + 8 <= total) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + len > total) throw new GlbError('.glb 块长度越界');
    const chunk = bytes.subarray(start, start + len);
    if (type === CHUNK_JSON && json === null) {
      try {
        json = JSON.parse(new TextDecoder().decode(chunk)) as GltfJson;
      } catch (e) {
        throw new GlbError(`.glb JSON 块解析失败：${e instanceof Error ? e.message : 'unknown'}`);
      }
    } else if (type === CHUNK_BIN && bin.byteLength === 0) {
      bin = chunk;
    }
    offset = start + len + ((4 - (len % 4)) % 4);
  }
  if (!json) throw new GlbError('.glb 缺少 JSON 块');
  validateJson(json, bin);
  return { json, bin };
}

const SUPPORTED_REQUIRED = new Set<string>(['KHR_materials_unlit', 'KHR_mesh_quantization']);

function validateJson(json: GltfJson, bin: Uint8Array): void {
  if (typeof json.asset !== 'object' || !json.asset.version.startsWith('2.')) throw new GlbError('asset.version 必须是 2.x');
  for (const ext of json.extensionsRequired ?? []) {
    if (!SUPPORTED_REQUIRED.has(ext)) throw new GlbError(`不支持必需扩展 ${ext}（Draco / meshopt 等压缩请在构建期解压）`);
  }
  const buffers = json.buffers ?? [];
  buffers.forEach((b, i) => {
    if (b.uri !== undefined) throw new GlbError(`buffers[${String(i)}] 引用了外部 URI；只接受内联在 .glb BIN 块里的缓冲区（蓝图 2.3 二进制内联级）`);
    if (i > 0) throw new GlbError('只支持单个内联缓冲区');
    if (b.byteLength > bin.byteLength) throw new GlbError('buffers[0].byteLength 超出 BIN 块');
  });
  (json.images ?? []).forEach((img, i) => {
    if (img.uri !== undefined) throw new GlbError(`images[${String(i)}] 引用了 URI；图片必须经 bufferView 内联（不经 URL 加载，不受 img-src 约束）`);
    if (img.bufferView === undefined) throw new GlbError(`images[${String(i)}] 缺少 bufferView`);
  });
  (json.bufferViews ?? []).forEach((v, i) => {
    if (v.buffer !== 0 || (v.byteOffset ?? 0) + v.byteLength > bin.byteLength) throw new GlbError(`bufferViews[${String(i)}] 越界`);
  });
}

const COMPONENTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function componentSize(type: number): number {
  switch (type) {
    case 5120:
    case 5121:
      return 1;
    case 5122:
    case 5123:
      return 2;
    case 5125:
    case 5126:
      return 4;
    default:
      throw new GlbError(`未知 componentType ${String(type)}`);
  }
}

function readComponent(dv: DataView, at: number, type: number, normalized: boolean): number {
  switch (type) {
    case 5126:
      return dv.getFloat32(at, true);
    case 5120: {
      const v = dv.getInt8(at);
      return normalized ? Math.max(v / 127, -1) : v;
    }
    case 5121: {
      const v = dv.getUint8(at);
      return normalized ? v / 255 : v;
    }
    case 5122: {
      const v = dv.getInt16(at, true);
      return normalized ? Math.max(v / 32767, -1) : v;
    }
    case 5123: {
      const v = dv.getUint16(at, true);
      return normalized ? v / 65535 : v;
    }
    case 5125:
      return dv.getUint32(at, true);
    default:
      throw new GlbError(`未知 componentType ${String(type)}`);
  }
}

/** 一个访问器展开后的数据：始终转成 Float32Array（索引用 readIndices） */
export interface AccessorData {
  readonly data: Float32Array;
  readonly components: number;
  readonly count: number;
}

/** 读取访问器为紧凑的 Float32Array（处理 byteStride、normalized 与稀疏访问器） */
export function readAccessor(glb: Glb, index: number): AccessorData {
  const acc = glb.json.accessors?.[index];
  if (!acc) throw new GlbError(`accessors[${String(index)}] 不存在`);
  const components = COMPONENTS[acc.type];
  if (components === undefined) throw new GlbError(`accessors[${String(index)}] 未知 type ${acc.type}`);
  const out = new Float32Array(acc.count * components);
  const size = componentSize(acc.componentType);
  const normalized = acc.normalized === true;
  if (acc.bufferView !== undefined) {
    const view = glb.json.bufferViews?.[acc.bufferView];
    if (!view) throw new GlbError(`accessors[${String(index)}] 的 bufferView 不存在`);
    const stride = view.byteStride ?? components * size;
    const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const last = base + stride * Math.max(0, acc.count - 1) + components * size;
    if (acc.count > 0 && last > (view.byteOffset ?? 0) + view.byteLength) throw new GlbError(`accessors[${String(index)}] 越过 bufferView 末尾`);
    const dv = new DataView(glb.bin.buffer, glb.bin.byteOffset, glb.bin.byteLength);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < components; c++) out[i * components + c] = readComponent(dv, base + i * stride + c * size, acc.componentType, normalized);
    }
  }
  if (acc.sparse) {
    const s = acc.sparse;
    const idx = readRaw(glb, s.indices.bufferView, s.indices.byteOffset ?? 0, s.count, 1, s.indices.componentType, false);
    const val = readRaw(glb, s.values.bufferView, s.values.byteOffset ?? 0, s.count, components, acc.componentType, normalized);
    for (let i = 0; i < s.count; i++) {
      const target = idx[i] ?? 0;
      if (target >= acc.count) throw new GlbError(`accessors[${String(index)}] 稀疏索引越界`);
      for (let c = 0; c < components; c++) out[target * components + c] = val[i * components + c] ?? 0;
    }
  }
  return { data: out, components, count: acc.count };
}

function readRaw(glb: Glb, viewIndex: number, byteOffset: number, count: number, components: number, componentType: number, normalized: boolean): Float32Array {
  const view = glb.json.bufferViews?.[viewIndex];
  if (!view) throw new GlbError(`bufferViews[${String(viewIndex)}] 不存在`);
  const size = componentSize(componentType);
  const base = (view.byteOffset ?? 0) + byteOffset;
  if (base + count * components * size > (view.byteOffset ?? 0) + view.byteLength) throw new GlbError(`bufferViews[${String(viewIndex)}] 读取越界`);
  const dv = new DataView(glb.bin.buffer, glb.bin.byteOffset, glb.bin.byteLength);
  const out = new Float32Array(count * components);
  for (let i = 0; i < count * components; i++) out[i] = readComponent(dv, base + i * size, componentType, normalized);
  return out;
}

/** 读取索引访问器为 Uint32Array */
export function readIndices(glb: Glb, index: number): Uint32Array {
  const { data } = readAccessor(glb, index);
  const out = new Uint32Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ?? 0;
  return out;
}

/** 内联图片的原始字节与 MIME（交给 createImageBitmap(Blob) 解码） */
export function imageBytes(glb: Glb, imageIndex: number): { readonly bytes: Uint8Array; readonly mimeType: string } {
  const img = glb.json.images?.[imageIndex];
  if (img?.bufferView === undefined) throw new GlbError(`images[${String(imageIndex)}] 不存在或未内联`);
  const view = glb.json.bufferViews?.[img.bufferView];
  if (!view) throw new GlbError(`images[${String(imageIndex)}] 的 bufferView 不存在`);
  const mimeType = img.mimeType ?? 'image/png';
  if (mimeType !== 'image/png' && mimeType !== 'image/jpeg' && mimeType !== 'image/webp') throw new GlbError(`images[${String(imageIndex)}] 不支持的 MIME ${mimeType}`);
  const start = view.byteOffset ?? 0;
  return { bytes: glb.bin.subarray(start, start + view.byteLength), mimeType };
}
