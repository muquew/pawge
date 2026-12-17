import { describe, expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { zip } from '../build/extension-downloads.mjs';

/** 按中央目录读回 zip（只支持写出器用到的 stored / deflate） */
function unzip(buf: Buffer): Map<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const lname = buf.readUInt16LE(local + 26);
    const lextra = buf.readUInt16LE(local + 28);
    const body = buf.subarray(local + 30 + lname + lextra, local + 30 + lname + lextra + size);
    out.set(name, method === 8 ? inflateRawSync(body) : Buffer.from(body));
    p += 46 + nameLen;
  }
  return out;
}

describe('扩展下载包的 zip 写出器', () => {
  it('读回的内容与写入一致，同样的输入得到同样的字节', () => {
    const files = [
      { name: 'pawge/manifest.json', data: Buffer.from('{"manifest_version":3}') },
      { name: 'pawge/runtime/runtime.js', data: Buffer.from('export const x = 1;\n'.repeat(200)) },
      { name: 'pawge/icons/空.png', data: Buffer.alloc(0) },
    ];
    const a = zip(files);
    const b = zip(files);
    expect(a.equals(b)).toBe(true);
    const back = unzip(a);
    expect([...back.keys()]).toEqual(files.map((f) => f.name));
    for (const f of files) expect(back.get(f.name)?.equals(f.data)).toBe(true);
  });
});
