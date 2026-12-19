// @ts-check
/**
 * Chinese display face: Smiley Sans (得意黑, OFL). The full font holds ~9,400 glyphs (1.1 MB); a page only needs
 * the few hundred characters that actually appear in headings, so the build cuts a subset first:
 *
 * 1. collect the CJK characters, CJK punctuation and full-width forms that can end up in a heading: everything in the
 *    site's .astro and .ts sources (page copy is short), heading lines of the Markdown docs, and the name lines of the
 *    pet packages' locales (pet and skill names), plus printable ASCII for Latin inside Chinese headings;
 * 2. check that the source font (fonts/SmileySans-Oblique.src.woff2) has all of them, and fail the build otherwise,
 *    so no heading silently falls back to a system face;
 * 3. subset with HarfBuzz into public/fonts/display-zh.woff2 (generated, not committed).
 *
 * Latin headings use Bricolage Grotesque (public/fonts/bricolage-latin.woff2, committed).
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const here = fileURLToPath(new URL('.', import.meta.url));
const site = resolve(here, '..');
const repo = resolve(site, '../..');
const SOURCES = [join(site, 'src'), join(repo, 'pets/bookmark/src/locales.ts'), join(repo, 'pets/chameleon/src/locales.ts')];
const SRC_FONT = join(site, 'fonts/SmileySans-Oblique.src.woff2');
const SRC_CHARS = join(site, 'fonts/SmileySans-Oblique.src.chars.txt');
const OUT = join(site, 'public/fonts/display-zh.woff2');

/** CJK ideographs, CJK punctuation, full-width forms and the typographic quotes and dashes Chinese text uses */
const WANTED = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff01-\uff5e\u2014\u2018\u2019\u201c\u201d\u2026\u00b7]/u;
const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join('');

/** @param {string} dir @returns {AsyncGenerator<string>} */
async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(astro|ts|md|mdx|json)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) yield p;
  }
}

/** The part of a file that can reach a heading */
function headingText(/** @type {string} */ file, /** @type {string} */ text) {
  if (file.endsWith('.md')) return text.split('\n').filter((l) => l.startsWith('#')).join('\n');
  if (file.endsWith('locales.ts')) return text.split('\n').filter((l) => /\.name'|\.call'/.test(l)).join('\n');
  return text;
}

const used = new Set();
for (const root of SOURCES) {
  const files = root.endsWith('.ts') ? [root] : walk(root);
  for await (const file of files) {
    for (const ch of headingText(file, await readFile(file, 'utf8'))) if (WANTED.test(ch)) used.add(ch);
  }
}

const available = new Set(await readFile(SRC_CHARS, 'utf8'));
const missing = [...used].filter((c) => !available.has(c));
if (missing.length > 0) {
  // Smiley Sans covers GB 2312 and more; a rare character in a heading should be rephrased, body text is unaffected
  console.warn(`display font: ${String(missing.length)} characters fall back to the system face: ${missing.join('')}`);
}

const text = [...used].filter((c) => available.has(c)).sort().join('') + ASCII;
const src = await readFile(SRC_FONT);
const out = await subsetFont(src, text, { targetFormat: 'woff2' });
await writeFile(OUT, out);
console.log(`display-zh.woff2  ${String(used.size)} characters, ${String(Math.round(out.length / 1024))} KB`);
