/**
 * README 的门面动图和宣传短片（docs/BRAND.md 第 7 节）：真宠物在真网页上跑，鼠标是真的，逐帧截下来再按剪辑表剪。
 *
 *   pnpm --filter @pawge/studio build
 *   PAWGE_FILM_SANS_ZH=<Noto Sans SC 可变字体> node apps/studio/scripts/render-readme.mjs [zh|en] [story|stamp|tongue|film …]
 *
 * 要用到 python3 + Pillow、img2webp（libwebp）；短片还要 ffmpeg，写到 apps/studio/dist/film。PAWGE_KEEP_FILM=1 留下逐帧的图，方便自查。
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLOSE_UP, CUTS } from './readme/cuts.mjs';
import { FPS, openRig, python, REPO, runTake, timeOf } from './readme/rig.mjs';
import { takes } from './readme/takes.mjs';

const args = process.argv.slice(2);
const langs = ['zh', 'en'].filter((l) => args.includes(l) || !args.some((a) => a === 'zh' || a === 'en'));
const names = Object.keys(CUTS).filter((n) => args.includes(n) || !args.some((a) => a in CUTS));
const WORK = join(tmpdir(), 'pawge-readme');
const ASSETS = join(REPO, '.github/assets');

const env = await openRig();
/** 先空跑量出每一步在第几秒，再按剪辑表只拍要用的那几段，最后剪 */
async function render(lang, name) {
  const cut = CUTS[name], all = takes(lang), id = `${name}-${lang}`;
  const [width, height] = cut.size;
  const dir = (take) => join(WORK, `${id}-${take}`), png = (take, f) => join(dir(take), `${String(f).padStart(5, '0')}.png`);
  const shots = cut.shots.map((s) => ({ take: cut.take, ...s }));
  /** @type {Record<string, Record<string, number>>} */
  const marks = {};
  const frame = (take, at) => Math.round(timeOf(at, marks[take]) * FPS);
  await Promise.all([...new Set(shots.map((s) => s.take))].map(async (take) => {
    marks[take] = await runTake(env, `${id} ${take}`, all[take]);
    const keep = shots.filter((s) => s.take === take).map(({ from, to, crop }) => [
      frame(take, from) / FPS, frame(take, to) / FPS,
      crop && { x: crop[0], y: crop[1], width: crop[2], height: crop[2] * height / width },
    ]);
    await runTake(env, `${id} ${take}`, all[take], { outDir: dir(take), keep, dpr: all[take].w ? width / all[take].w : width / CLOSE_UP });
  }));
  const spec = join(WORK, `${id}.json`), film = join(REPO, 'apps/studio/dist/film');
  mkdirSync(film, { recursive: true });
  writeFileSync(spec, JSON.stringify({
    size: cut.size, quality: cut.quality, fade: cut.fade ?? 0,
    frames: shots.flatMap(({ take, from, to }) => Array.from({ length: frame(take, to) - frame(take, from) }, (_, i) => png(take, frame(take, from) + i))),
    ...(cut.out === 'webp' ? { webp: join(ASSETS, `${id}.webp`) } : { mp4: join(film, `pawge-film-${lang}.mp4`) }),
    ...(cut.still ? { still: { src: png(cut.take, frame(cut.take, cut.still)), out: join(ASSETS, `${id}-still.webp`) } } : {}),
  }));
  python('assemble.py', [spec]);
  if (!process.env.PAWGE_KEEP_FILM) for (const take of Object.keys(marks)) rmSync(dir(take), { recursive: true, force: true });
}
mkdirSync(WORK, { recursive: true });
try {
  await Promise.all(langs.flatMap((l) => names.map((n) => render(l, n))));
} finally {
  await env.close();
}
