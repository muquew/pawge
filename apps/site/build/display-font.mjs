// @ts-check
/**
 * Chinese display face: Smiley Sans (得意黑, OFL). The full font holds ~9,400 glyphs (1.1 MB); the site needs a few dozen
 * of them, so the build cuts a subset, in two passes:
 *
 * 1. before Astro runs, into public/fonts/display-zh.woff2 (generated, not committed; what `astro dev` serves): every CJK
 *    character, CJK punctuation mark and full-width form in the site's .astro and .ts sources, in the heading lines of the
 *    Markdown docs and in the name lines of the pet packages' locales. More than needed, and never too little;
 * 2. after Astro has run (`--built`), into dist/fonts/display-zh.woff2: only what the built Chinese pages and the not-found page set in it, which is
 *    every h1 and the headings with the class `h2` (styles/site.css; e2e/site.spec.ts checks that nothing else uses it).
 *
 * Both keep printable ASCII for Latin inside Chinese headings, and warn about characters the source font
 * (fonts/SmileySans-Oblique.src.woff2) lacks. Latin headings use Bricolage Grotesque (public/fonts/bricolage-latin.woff2).
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const here = fileURLToPath(new URL('.', import.meta.url));
const site = resolve(here, '..');
const repo = resolve(site, '../..');
const SRC_FONT = join(site, 'fonts/SmileySans-Oblique.src.woff2');
const SRC_CHARS = join(site, 'fonts/SmileySans-Oblique.src.chars.txt');
const built = process.argv.includes('--built');
const SOURCES = built ? [join(site, 'dist/zh'), join(site, 'dist/404.html')] : [join(site, 'src'), join(repo, 'pets/bookmark/src/locales.ts'), join(repo, 'pets/chameleon/src/locales.ts')];
const FILES = built ? /\.html$/ : /\.(astro|ts|md)$/;
const OUT = join(site, built ? 'dist' : 'public', 'fonts/display-zh.woff2');

/** CJK ideographs, CJK punctuation, full-width forms and the typographic quotes and dashes Chinese text uses */
const WANTED = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff01-\uff5e\u2014\u2018\u2019\u201c\u201d\u2026\u00b7]/u;
const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join('');

/** @param {string} dir @returns {AsyncGenerator<string>} */
async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (FILES.test(e.name) && !/\.test\.ts$/.test(e.name)) yield p;
  }
}

/** The part of a file that can reach a heading */
function headingText(/** @type {string} */ file, /** @type {string} */ text) {
  if (file.endsWith('.html')) return (text.match(/<h1\b[\s\S]*?<\/h1>|<h2\b[^>]*\bclass="(?:[^"]* )?h2[ "][\s\S]*?<\/h2>/g) ?? []).join('\n');
  if (file.endsWith('.md')) return text.split('\n').filter((l) => l.startsWith('#')).join('\n');
  if (file.endsWith('locales.ts')) return text.split('\n').filter((l) => /\.name'|\.call'/.test(l)).join('\n');
  return text;
}

const used = new Set();
for (const root of SOURCES) {
  const files = /\.(ts|html)$/.test(root) ? [root] : walk(root);
  for await (const file of files) {
    for (const ch of headingText(file, await readFile(file, 'utf8'))) if (WANTED.test(ch)) used.add(ch);
  }
}
if (used.size === 0) throw new Error(`display font: no Chinese headings found in ${SOURCES.join(', ')}`);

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
console.log(`${built ? 'dist' : 'public'}/fonts/display-zh.woff2  ${String(used.size)} characters, ${String(Math.round(out.length / 1024))} KB`);
