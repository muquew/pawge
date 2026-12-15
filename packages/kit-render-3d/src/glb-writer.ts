/** 最小 .glb 写入器：把 glTF JSON 与若干类型化数组打包成单文件二进制（占位模型生成、Studio 导出与测试共用） */

type Typed = Float32Array | Uint16Array | Uint32Array | Uint8Array;

const COMPONENT: ReadonlyArray<readonly [new (...a: never[]) => Typed, number]> = [
  [Float32Array, 5126],
  [Uint16Array, 5123],
  [Uint32Array, 5125],
  [Uint8Array, 5121],
];

export interface AccessorOptions {
  readonly type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
  readonly minMax?: boolean | undefined;
  readonly normalized?: boolean | undefined;
  /** 34962 顶点 / 34963 索引 */
  readonly target?: number | undefined;
}

const WIDTH: Readonly<Record<AccessorOptions['type'], number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export class GlbWriter {
  readonly bufferViews: Array<Record<string, number>> = [];
  readonly accessors: Array<Record<string, unknown>> = [];
  readonly #chunks: Uint8Array[] = [];
  #length = 0;

  /** 写入原始字节，返回 bufferView 下标 */
  addBytes(bytes: Uint8Array, target?: number): number {
    const pad = (4 - (this.#length % 4)) % 4;
    if (pad) {
      this.#chunks.push(new Uint8Array(pad));
      this.#length += pad;
    }
    const view: Record<string, number> = { buffer: 0, byteOffset: this.#length, byteLength: bytes.byteLength };
    if (target !== undefined) view['target'] = target;
    this.bufferViews.push(view);
    this.#chunks.push(bytes);
    this.#length += bytes.byteLength;
    return this.bufferViews.length - 1;
  }

  addAccessor(data: Typed, opts: AccessorOptions): number {
    const entry = COMPONENT.find(([ctor]) => data instanceof ctor);
    if (!entry) throw new Error('unsupported array');
    const width = WIDTH[opts.type];
    const view = this.addBytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), opts.target);
    const acc: Record<string, unknown> = { bufferView: view, componentType: entry[1], count: data.length / width, type: opts.type };
    if (opts.normalized) acc['normalized'] = true;
    if (opts.minMax) {
      const min = new Array<number>(width).fill(Infinity);
      const max = new Array<number>(width).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const c = i % width;
        const v = data[i] ?? 0;
        min[c] = Math.min(min[c] ?? Infinity, v);
        max[c] = Math.max(max[c] ?? -Infinity, v);
      }
      acc['min'] = min;
      acc['max'] = max;
    }
    this.accessors.push(acc);
    return this.accessors.length - 1;
  }

  /** 生成 .glb；json 中的 accessors / bufferViews / buffers 由写入器填充 */
  build(json: Record<string, unknown>, override: Record<string, unknown> = {}): Uint8Array {
    const bin = new Uint8Array(Math.ceil(this.#length / 4) * 4);
    let o = 0;
    for (const c of this.#chunks) {
      bin.set(c, o);
      o += c.byteLength;
    }
    const full = { ...json, accessors: this.accessors, bufferViews: this.bufferViews, buffers: [{ byteLength: bin.byteLength }], ...override };
    const text = new TextEncoder().encode(JSON.stringify(full));
    const jsonLen = Math.ceil(text.byteLength / 4) * 4;
    const total = 12 + 8 + jsonLen + 8 + bin.byteLength;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, total, true);
    dv.setUint32(12, jsonLen, true);
    dv.setUint32(16, 0x4e4f534a, true);
    out.set(text, 20);
    for (let i = 20 + text.byteLength; i < 20 + jsonLen; i++) out[i] = 0x20;
    const binAt = 20 + jsonLen;
    dv.setUint32(binAt, bin.byteLength, true);
    dv.setUint32(binAt + 4, 0x004e4942, true);
    out.set(bin, binAt + 8);
    return out;
  }
}
