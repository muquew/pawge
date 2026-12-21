// @ts-check
/**
 * Packs the Bookmark Sprite's cut-out art (art/parts, art/face) into one WebP atlas and writes it, inlined as
 * base64, to src/art/atlas.ts. The runtime decodes it with createImageBitmap(Blob), so the sprite needs no URL
 * and no img-src. Run after changing any PNG here: `node pets/bookmark/art/pack.mjs`.
 *
 * Every image keeps its own pixels; the packer only scales them to the atlas resolution (ATLAS_SCALE atlas
 * pixels per pixel of the body texture) and lays them out.
 */
/* global document, Image -- the packing runs inside the browser page */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ART = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(ART, '../src/art/atlas.ts');

/** Atlas pixels per body-texture pixel: about 4 device pixels per design unit, enough for 2× screens at 1.5× size. */
const ATLAS_SCALE = 0.55;
const QUALITY = 0.92;
/** Transparent margin around each piece: wider than the outline pass grows them (cutout.ts RIM_MAX), so grown pieces never touch */
const PAD = 7;
const WIDTH = 1024;
/** Alpha below this (of 255) is cleared after scaling */
const FAINT = 40;
/** The outline ink of every piece (character palette outline) */
const INK = [0x3c, 0x36, 0x33];

/** name → [file, body pixels per image pixel across, along] */
/** @type {Record<string, [string, number, number]>} */
const IMAGES = {
  body: ['parts/body.png', 1, 1],
  'body-back': ['parts/body-back.png', 1, 1],
  'arm-l': ['parts/arm-l.png', 1, 1],
  'arm-r': ['parts/arm-r.png', 1, 1],
  'leg-l': ['parts/leg-l.png', 1, 1],
  'leg-r': ['parts/leg-r.png', 1, 1],
  clip: ['parts/clip.png', 1, 1],
  'clip-back': ['parts/clip-back.png', 1, 1],
  // the parts sheet draws the ribbon long and flat; on the figure it hangs about one body height
  ribbon: ['parts/ribbon.png', 0.66, 0.86],
  // a whole figure from the pose sheet (lying asleep); the pose sheet draws the sprite smaller than the parts sheet
  'pose-lie': ['poses/lie.png', 1.5, 1.5],
};
const FACES = ['angry', 'content', 'dizzy', 'happy', 'joy', 'neutral', 'sad', 'sleepy', 'smug', 'surprised'];
/** Face layers come from the expression sheet, drawn at 1 / 0.8 of the body texture's scale */
const FACE_SCALE = 0.8;
for (const f of FACES) for (const layer of ['eyes', 'mouth']) IMAGES[`${layer}-${f}`] = [`face/${layer}-${f}.png`, FACE_SCALE, FACE_SCALE];

/** Where each face layer sits on the expression sheet's card (its top-left, sheet pixels); see face/offsets.json */
/** @type {Record<string, [number, number]>} */
const OFFSETS = JSON.parse(await readFile(join(ART, 'face/offsets.json'), 'utf8'));

const inputs = await Promise.all(
  Object.entries(IMAGES).map(async ([name, [file, sx, sy]]) => ({ name, sx, sy, url: `data:image/png;base64,${(await readFile(join(ART, file))).toString('base64')}` })),
);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const result = await page.evaluate(
    async ({ inputs, scale, pad, width, quality, FAINT, INK }) => {
      /** @type {Array<{ name: string, sx: number, sy: number, c: HTMLCanvasElement, w: number, h: number, nw: number, nh: number }>} */
      const items = [];
      for (const it of inputs) {
        const img = new Image();
        img.src = it.url;
        await img.decode();
        const w = Math.max(1, Math.round(img.naturalWidth * it.sx * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * it.sy * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        items.push({ name: it.name, sx: it.sx, sy: it.sy, c, w, h, nw: img.naturalWidth, nh: img.naturalHeight });
      }
      // shelf packing, tallest first
      const order = [...items].sort((a, b) => b.h - a.h);
      let x = pad;
      let y = pad;
      let row = 0;
      /** @type {Record<string, [number, number, number, number]>} */
      const at = {};
      for (const it of order) {
        if (x + it.w + pad > width) {
          x = pad;
          y += row + pad * 2;
          row = 0;
        }
        at[it.name] = [x, y, it.w, it.h];
        x += it.w + pad * 2;
        row = Math.max(row, it.h);
      }
      const height = y + row + pad;
      const atlas = document.createElement('canvas');
      atlas.width = width;
      atlas.height = height;
      const ctx = atlas.getContext('2d');
      if (!ctx) throw new Error('2d');
      for (const it of items) {
        const r = at[it.name];
        if (r) ctx.drawImage(it.c, r[0], r[1]);
      }
      // the filtered downscale rings a little past each piece's edge: drop those faint specks, they would add up
      // wherever pieces are drawn overlapping (ribbon strips, the outline pass) into a grey fuzz
      const img = ctx.getImageData(0, 0, width, height);
      const d = img.data;
      for (let i = 3; i < d.length; i += 4) if ((d[i] ?? 0) < FAINT) d[i] = 0;
      // The body parts are edged in ink, so their see-through pixels take the ink colour: lossy WebP then smears
      // ink, not whatever colour the empty pixels held, into the edge (no pale fringe on dark pages). Face layers
      // sit on the paper and keep their own colours.
      for (const it of items) {
        const r = at[it.name];
        if (!r || it.name.startsWith('eyes-') || it.name.startsWith('mouth-')) continue;
        for (let y = Math.max(0, r[1] - pad); y < Math.min(height, r[1] + r[3] + pad); y++) {
          for (let x = Math.max(0, r[0] - pad); x < Math.min(width, r[0] + r[2] + pad); x++) {
            const i = (y * width + x) * 4;
            if ((d[i + 3] ?? 0) === 255) continue;
            d[i] = INK[0];
            d[i + 1] = INK[1];
            d[i + 2] = INK[2];
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      const url = atlas.toDataURL('image/webp', quality);
      return {
        width,
        height,
        data: url.slice(url.indexOf(',') + 1),
        regions: Object.fromEntries(items.map((it) => [it.name, { r: at[it.name], native: [it.nw, it.nh], s: [it.sx, it.sy] }])),
      };
    },
    { inputs, scale: ATLAS_SCALE, pad: PAD, width: WIDTH, quality: QUALITY, FAINT, INK },
  );

  const names = Object.keys(result.regions).sort();
  const lines = names.map((n) => {
    const g = result.regions[n];
    if (!g?.r) throw new Error(`region ${n} missing`);
    const o = OFFSETS[n];
    const at = o ? `, ox: ${o[0]}, oy: ${o[1]}` : '';
    return `  '${n}': { x: ${g.r[0]}, y: ${g.r[1]}, w: ${g.r[2]}, h: ${g.r[3]}, nw: ${g.native[0]}, nh: ${g.native[1]}, sx: ${g.s[0]}, sy: ${g.s[1]}${at} },`;
  });
  const src = `/**
 * The Bookmark Sprite's cut-out art in one WebP atlas, inlined as base64 (decoded with createImageBitmap(Blob),
 * so it needs no URL). Generated by art/pack.mjs from the PNGs in art/parts and art/face; do not edit by hand.
 */

export interface AtlasRegion {
  /** Rectangle in the atlas (atlas pixels). */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Size of the source PNG (its own pixels; pivots are given in these). */
  readonly nw: number;
  readonly nh: number;
  /** Body-texture pixels per source pixel, across and along. */
  readonly sx: number;
  readonly sy: number;
  /** Face layers: top-left on the expression sheet's card (sheet pixels). */
  readonly ox?: number;
  readonly oy?: number;
}

/** Atlas pixels per body-texture pixel. */
export const ATLAS_SCALE = ${ATLAS_SCALE};
export const ATLAS_WIDTH = ${result.width};
export const ATLAS_HEIGHT = ${result.height};

export type AtlasPart =
${names.map((n) => `  | '${n}'`).join('\n')};

export const ATLAS_REGIONS: Readonly<Record<AtlasPart, AtlasRegion>> = {
${lines.join('\n')}
};

export const ATLAS_WEBP =
  '${result.data}';
`;
  await writeFile(OUT, src);
  console.log(`${OUT}: ${result.width}×${result.height}, ${Math.round((result.data.length * 3) / 4 / 1024)} KB webp`);
} finally {
  await browser.close();
}
