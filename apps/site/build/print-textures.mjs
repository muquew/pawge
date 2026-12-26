// @ts-check
/**
 * The print on the site's posters: three small stencils, used as CSS masks and coloured by the stylesheet, so one file
 * serves every pet and both colour schemes. Only dots and squares, no picture. Run by hand after changing a number here:
 *
 *   node apps/site/build/print-textures.mjs
 *
 * - halftone.png: one column of a 45° dot screen, dots growing until they close up at the bottom (repeats sideways)
 * - dither.png: the same step from nothing to solid in the squares of a pixel screen (ordered dither)
 * - ink.png: a solid with small specks missing, the way a roller leaves them in large letters
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const out = fileURLToPath(new URL('../public/images/print/', import.meta.url));
mkdirSync(out, { recursive: true });

/** An 8-bit grey-and-alpha PNG, black wherever there is ink @param {string} name @param {number} w @param {number} h @param {(x: number, y: number) => number} ink 0 to 1 */
function stencil(name, w, h, ink) {
  const raw = Buffer.alloc((w * 2 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w * 2 + 1) + 2 + x * 2] = Math.round(ink(x, y) * 255);
  const chunk = (/** @type {string} */ type, /** @type {Buffer} */ data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 4, 0, 0, 0], 8);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  writeFileSync(join(out, name), png);
  console.log(`${name}  ${String(w)}×${String(h)}  ${String(png.length)} B`);
}

/** How much of a pixel is inside, from the signed distance to the edge */
const cover = (/** @type {number} */ d) => Math.min(1, Math.max(0, 0.5 - d));

// Dot screen, drawn at twice its size: 14 px between dots, on 25 rows
const PITCH = 28;
const ROWS = 25;
stencil('halftone.png', PITCH, (ROWS * PITCH) / 2, (x, y) => {
  let most = 0;
  for (let r = -2; r <= ROWS + 2; r++) {
    const cy = (r * PITCH) / 2;
    const radius = Math.max(0, r / (ROWS - 3)) ** 0.8 * PITCH * 0.56;
    if (Math.abs(cy - y) > PITCH || radius <= 0.6) continue;
    for (const cx of r % 2 ? [PITCH / 2] : [0, PITCH]) most = Math.max(most, cover(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - radius));
  }
  return most;
});

// Pixel screen: squares of 8 px, a 4 × 4 Bayer matrix, 20 rows
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const CELL = 8;
const STEPS = 20;
stencil('dither.png', 4 * CELL, STEPS * CELL, (x, y) => {
  const [cx, cy] = [Math.floor(x / CELL), Math.floor(y / CELL)];
  return (cy + 0.5) / STEPS > ((BAYER[(cy % 4) * 4 + cx] ?? 0) + 0.5) / 16 ? 1 : 0;
});

// Specks: a fixed seed, so the file comes out the same every time
const SIZE = 512;
let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const specks = Array.from({ length: 520 }, () => ({ x: random() * SIZE, y: random() * SIZE, r: 0.5 + random() ** 7 * 4.2 }));
/** @type {Float32Array} */
const holes = new Float32Array(SIZE * SIZE);
for (const s of specks) {
  for (let y = Math.floor(s.y - s.r - 1); y <= s.y + s.r + 1; y++) {
    for (let x = Math.floor(s.x - s.r - 1); x <= s.x + s.r + 1; x++) {
      const at = ((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE);
      holes[at] = Math.max(holes[at] ?? 0, cover(Math.hypot(x - s.x, y - s.y) - s.r));
    }
  }
}
stencil('ink.png', SIZE, SIZE, (x, y) => 1 - (holes[y * SIZE + x] ?? 0));
