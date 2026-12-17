// @ts-check
/**
 * 扩展图标：书签精灵的剪影（米白纸片、燕尾缺口、珊瑚红丝带、两只大圆眼，配色取自旧 main 的书签精灵设定），
 * 构建时按尺寸栅格化为 PNG，不引入图片依赖。
 */
import { deflateSync } from 'node:zlib';

const BODY = [0xff, 0xf3, 0xe8];
const STROKE = [0x3c, 0x36, 0x33];
const ACCENT = [0xea, 0x6b, 0x58];

/** 单位坐标（0..1）下的纸片轮廓：圆角顶、底部燕尾缺口 */
const PAPER = [[0.28, 0.12], [0.72, 0.12], [0.76, 0.16], [0.76, 0.9], [0.5, 0.74], [0.24, 0.9], [0.24, 0.16]];

/** @param {number} x @param {number} y @param {number[][]} poly */
function inside(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = /** @type {[number, number]} */ (poly[i]);
    const [xj, yj] = /** @type {[number, number]} */ (poly[j]);
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** @param {number} x @param {number} y @returns {number[] | null} */
function shade(x, y) {
  const eye = (/** @type {number} */ cx) => Math.hypot(x - cx, y - 0.4) < 0.055;
  if (eye(0.41) || eye(0.59)) return STROKE;
  if (x > 0.66 && x < 0.76 && y > 0.16 && y < 0.62) return ACCENT; // 侧边丝带
  if (inside(x, y, PAPER)) {
    // 描边：向四周探一点，落到外面即为边线
    const d = 0.035;
    const edge = !inside(x + d, y, PAPER) || !inside(x - d, y, PAPER) || !inside(x, y + d, PAPER) || !inside(x, y - d, PAPER);
    return edge ? STROKE : BODY;
  }
  return null;
}

/** @param {number} size */
export function iconPng(size) {
  const ss = 4;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = shade((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
          if (!c) continue;
          r += /** @type {number} */ (c[0]);
          g += /** @type {number} */ (c[1]);
          b += /** @type {number} */ (c[2]);
          a++;
        }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      raw[o] = a ? Math.round(r / a) : 0;
      raw[o + 1] = a ? Math.round(g / a) : 0;
      raw[o + 2] = a ? Math.round(b / a) : 0;
      raw[o + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return png(size, size, raw);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** @param {Buffer} buf */
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = /** @type {number} */ (CRC_TABLE[(c ^ byte) & 0xff]) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** @param {string} type @param {Buffer} data */
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** @param {number} w @param {number} h @param {Buffer} raw */
function png(w, h, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
